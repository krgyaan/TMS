import { followUps } from '@/db/schemas/shared/follow-ups.schema';
import { AppLogger } from '@/logger/app-logger.service';
import type { ChequeDashboardCounts, ChequeDashboardRow } from '@/modules/bi-dashboard/cheque/helpers/cheque.types';
import { FollowUpService } from '@/modules/follow-up/follow-up.service';
import type { CreateFollowUpDto } from '@/modules/follow-up/dto';
import { CHEQUE_STATUSES, DD_STATUSES, FDR_STATUSES } from '@/modules/tendering/payment-requests/constants/payment-request-statuses';
import { PaymentRequestsNotificationService } from '@/modules/tendering/payment-requests/services/payment-requests-notification.service';
import type { PaginatedResult } from '@/modules/tendering/types/shared.types';
import { wrapPaginatedResponse } from '@/utils/responseWrapper';
import type { DbInstance } from '@db';
import { DRIZZLE } from '@db/database.module';
import { users } from '@db/schemas/auth/users.schema';
import { projects } from '@db/schemas/master/projects.schema';
import { statuses } from '@db/schemas/master/statuses.schema';
import { purchaseOrders } from '@db/schemas/operations/purchase-orders.schema';
import { vendorWorkOrders } from '@db/schemas/operations/vendor-work-orders.schema';
import { GROUPS } from '@/config/groups';
import { OpenwaService } from '@/openwa/openwa.service';
import {
    buildChequeActionMessage,
    buildChequeDetailsAppUrl,
} from '@/modules/operations/operation-notification.service';
import {
    instrumentChequeDetails,
    instrumentDdDetails,
    instrumentFdrDetails,
    paymentInstruments,
    paymentRequests,
} from '@db/schemas/tendering/payment-requests.schema';
import { tenderInfos } from '@db/schemas/tendering/tenders.schema';
import { BadRequestException, forwardRef, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, asc, desc, eq, ilike, inArray, isNotNull, isNull, ne, or, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';

// DB `timestamp without time zone` columns store IST wall-clock values.
// Serialize naive timestamps with an explicit IST offset so they display
// correctly regardless of the API process timezone.
const toIstIso = (column: any) =>
    sql<string | null>`to_char(${column}, 'YYYY-MM-DD"T"HH24:MI:SS.MS') || '+05:30'`;

@Injectable()
export class ChequeService {
    private readonly logger;
    private readonly requestedByUser = alias(users, 'requested_by_user');
    private readonly linkedDdInstrument = alias(paymentInstruments, 'linked_dd_instrument');

    constructor(
        private readonly appLogger: AppLogger,
        @Inject(DRIZZLE) private readonly db: DbInstance,
        @Inject(forwardRef(() => PaymentRequestsNotificationService)) private readonly notificationService: PaymentRequestsNotificationService,
        private readonly followUpService: FollowUpService,
        private readonly openwa: OpenwaService,
    ) {
        this.logger = this.appLogger.withContext(ChequeService.name);
    }

    private isDdCreated(linkedDdStatus: string | null | undefined): boolean {
        return !!linkedDdStatus &&
            linkedDdStatus !== DD_STATUSES.PENDING &&
            linkedDdStatus !== DD_STATUSES.ACCOUNTS_FORM_REJECTED;
    }

    private deriveChequeStatus(status: string | null): string {
        if (status === CHEQUE_STATUSES.ACCOUNTS_FORM_ACCEPTED) {
            return 'Cheque Created';
        }
        const map: Record<string, string> = {
            [CHEQUE_STATUSES.PENDING]: 'Pending',
            [CHEQUE_STATUSES.ACCOUNTS_FORM_REJECTED]: 'Cheque Rejected',
            [CHEQUE_STATUSES.FOLLOWUP_INITIATED]: 'Followup Initiated',
            [CHEQUE_STATUSES.STOP_REQUESTED]: 'Cheque Stopped via Bank',
            [CHEQUE_STATUSES.DEPOSITED_IN_BANK]: 'Deposited in Bank',
            [CHEQUE_STATUSES.PAID_VIA_BANK_TRANSFER]: 'Paid via Bank Transfer',
            [CHEQUE_STATUSES.CANCELLED_TORN]: 'Returned/Cancelled/Torn by Party',
        };
        return map[status as string] || status || 'Pending';
    }

    private deriveExpiryStatus(dueDate: Date | null, chequeReason: string | null, status: string | null, linkedDdStatus?: string | null): string | null {
        const isAccepted = status === CHEQUE_STATUSES.ACCOUNTS_FORM_ACCEPTED;
        if (isAccepted && chequeReason === 'DD') return this.isDdCreated(linkedDdStatus) ? 'DD Created' : 'DD Requested';
        if (isAccepted && chequeReason === 'FDR') return 'FDR Created';
        if (!dueDate) return 'No date';
        const expiryDate = new Date(dueDate.getTime() + 3 * 30 * 24 * 60 * 60 * 1000);
        return expiryDate < new Date() ? 'Expired' : 'Valid';
    }

    private getNotExpiredCondition() {
        return or(
            isNull(instrumentChequeDetails.dueDate),
            sql`${instrumentChequeDetails.dueDate} + INTERVAL '3 months' >= CURRENT_DATE`
        );
    }

    private getExpiredConditionSQL() {
        return and(
            isNotNull(instrumentChequeDetails.dueDate),
            sql`${instrumentChequeDetails.dueDate} + INTERVAL '3 months' < CURRENT_DATE`
        );
    }

    private buildChequeDashboardConditions(tab?: string) {
        const conditions: any[] = [
            eq(paymentInstruments.instrumentType, 'Cheque'),
            eq(paymentInstruments.isActive, true),
        ];

        if (tab === 'cheque-pending') {
            conditions.push(
                eq(paymentInstruments.action, 0),
                eq(paymentInstruments.status, CHEQUE_STATUSES.PENDING),
                this.getNotExpiredCondition(),
            );
        } else if (tab === 'cheque-payable') {
            conditions.push(
                ne(paymentInstruments.action, 6), // not cancelled
                eq(paymentInstruments.action, 1),
                eq(paymentInstruments.status, CHEQUE_STATUSES.ACCOUNTS_FORM_ACCEPTED),
                or(
                    ilike(instrumentChequeDetails.chequeReason, '%Payable%'),
                    ilike(instrumentChequeDetails.chequeReason, '%other_payment%')
                ),
                this.getNotExpiredCondition(),
            );
        } else if (tab === 'cheque-paid-stop') {
            conditions.push(
                inArray(paymentInstruments.action, [3, 4, 5]),
                ne(paymentInstruments.action, 6), // not cancelled
                this.getNotExpiredCondition(),
            );
        } else if (tab === 'cheque-for-security') {
            conditions.push(
                ne(paymentInstruments.action, 6), // not cancelled
                inArray(instrumentChequeDetails.chequeReason, ['Security', 'SECURITY']),
                eq(paymentInstruments.status, CHEQUE_STATUSES.ACCOUNTS_FORM_ACCEPTED),
                this.getNotExpiredCondition(),
            );
        } else if (tab === 'cheque-for-dd-fdr') {
            conditions.push(
                ne(paymentInstruments.action, 6), // not cancelled
                inArray(instrumentChequeDetails.chequeReason, ['DD', 'FDR', 'EMD']),
                eq(paymentInstruments.status, CHEQUE_STATUSES.ACCOUNTS_FORM_ACCEPTED),
                this.getNotExpiredCondition(),
            );
        } else if (tab === 'rejected') {
            conditions.push(
                eq(paymentInstruments.action, 1),
                eq(paymentInstruments.status, CHEQUE_STATUSES.ACCOUNTS_FORM_REJECTED),
                this.getNotExpiredCondition(),
            );
        } else if (tab === 'cancelled') {
            conditions.push(
                eq(paymentInstruments.action, 6),
                this.getNotExpiredCondition(),
            );
        } else if (tab === 'expired') {
            conditions.push(
                this.getExpiredConditionSQL()
            );
        }

        return conditions;
    }

    async getDashboardData(
        tab?: string,
        options?: {
            page?: number;
            limit?: number;
            sortBy?: string;
            sortOrder?: 'asc' | 'desc';
            search?: string;
            teamId?: number;
        },
    ): Promise<PaginatedResult<ChequeDashboardRow>> {
        const page = options?.page || 1;
        const limit = options?.limit || 50;
        const offset = (page - 1) * limit;

        const conditions = this.buildChequeDashboardConditions(tab);

        const searchTerm = options?.search?.trim();

        // Team filter
        const teamId = options?.teamId;
        if (teamId) {
            conditions.push(sql`COALESCE(${tenderInfos.team}, ${this.requestedByUser.team}) = ${teamId}`);
        }

        // Search filter - search across all rendered columns
        if (searchTerm) {
            const searchStr = `%${searchTerm}%`;
            conditions.push(or(
                ilike(tenderInfos.tenderName, searchStr),
                ilike(tenderInfos.tenderNo, searchStr),
                ilike(projects.projectName, searchStr),
                ilike(projects.projectCode, searchStr),
                ilike(instrumentChequeDetails.chequeNo, searchStr),
                ilike(instrumentChequeDetails.chequeReason, searchStr),
                ilike(paymentInstruments.favouring, searchStr),
                ilike(sql`${paymentInstruments.amount}::text`, searchStr),
                ilike(sql`${instrumentChequeDetails.chequeDate}::text`, searchStr),
                ilike(sql`${tenderInfos.dueDate}::text`, searchStr),
                ilike(sql`${instrumentChequeDetails.dueDate}::text`, searchStr),
                ilike(paymentInstruments.status, searchStr),
            ));
        }

        const whereClause = and(...conditions);

        // Build order clause
        let orderClause: any = desc(paymentInstruments.createdAt);
        if (options?.sortBy) {
            const direction = options.sortOrder === 'desc' ? desc : asc;
            switch (options.sortBy) {
                case 'date':
                    orderClause = direction(instrumentChequeDetails.chequeDate);
                    break;
                case 'chequeNo':
                    orderClause = direction(instrumentChequeDetails.chequeNo);
                    break;
                case 'amount':
                    orderClause = direction(paymentInstruments.amount);
                    break;
                default:
                    orderClause = direction(paymentInstruments.createdAt);
            }
        }

        // Data query
        const rows = await this.db
            .select({
                id: paymentInstruments.id,
                requestId: paymentRequests.id,
                purpose: paymentRequests.purpose,
                requestType: paymentRequests.type,
                tenderNo: sql<string | null>`COALESCE(${tenderInfos.tenderNo}, ${projects.projectCode})`,
                tenderName: sql<string | null>`COALESCE(${tenderInfos.tenderName}, ${projects.projectName})`,
                tenderStatus: statuses.name,
                chequeNo: instrumentChequeDetails.chequeNo,
                payeeName: paymentInstruments.favouring,
                bidValidity: tenderInfos.dueDate,
                amount: paymentInstruments.amount,
                type: instrumentChequeDetails.chequeReason,
                cheque: instrumentChequeDetails.chequeDate,
                dueDate: instrumentChequeDetails.dueDate,
                chequeStatus: paymentInstruments.status,
                linkedDdStatus: this.linkedDdInstrument.status,
                requestedBy: this.requestedByUser.name,
            })
            .from(paymentInstruments)
            .innerJoin(paymentRequests, eq(paymentRequests.id, paymentInstruments.requestId))
            .leftJoin(tenderInfos, eq(tenderInfos.id, paymentRequests.tenderId))
            .leftJoin(projects, eq(projects.id, paymentRequests.projectId))
            .leftJoin(instrumentChequeDetails, eq(instrumentChequeDetails.instrumentId, paymentInstruments.id))
            .leftJoin(this.linkedDdInstrument, eq(this.linkedDdInstrument.id, instrumentChequeDetails.linkedDdId))
            .leftJoin(users, eq(users.id, tenderInfos.teamMember))
            .leftJoin(this.requestedByUser, eq(this.requestedByUser.id, paymentRequests.requestedBy))
            .leftJoin(statuses, eq(statuses.id, tenderInfos.status))
            .where(whereClause)
            .orderBy(orderClause)
            .limit(limit)
            .offset(offset);

        // Count query for pagination
        // Using same joins to ensure Search works on Tender Name etc
        let countQueryBuilder = this.db
            .select({ count: sql<number>`count(distinct ${paymentInstruments.id})` })
            .from(paymentInstruments)
            .innerJoin(paymentRequests, eq(paymentRequests.id, paymentInstruments.requestId))
            .leftJoin(tenderInfos, eq(tenderInfos.id, paymentRequests.tenderId))
            .leftJoin(projects, eq(projects.id, paymentRequests.projectId))
            .leftJoin(instrumentChequeDetails, eq(instrumentChequeDetails.instrumentId, paymentInstruments.id));
        if (teamId) {
            countQueryBuilder = countQueryBuilder
                .leftJoin(this.requestedByUser, eq(this.requestedByUser.id, paymentRequests.requestedBy));
        }
        const [countResult] = await countQueryBuilder.where(whereClause);

        const total = Number(countResult?.count || 0);

        const data: ChequeDashboardRow[] = rows.map((row) => ({
            id: row.id,
            requestId: row.requestId,
            purpose: row.purpose,
            requestType: row.requestType?.toString() ?? null,
            tenderNo: row.tenderNo?.toString() ?? null,
            tenderName: row.tenderName?.toString() ?? null,
            tenderStatus: row.tenderStatus?.toString() ?? null,
            requestedBy: row.requestedBy,
            chequeNo: row.chequeNo,
            payeeName: row.payeeName,
            bidValidity: row.bidValidity ? new Date(row.bidValidity) : null,
            amount: row.amount ? Number(row.amount) : null,
            type: row.type,
            cheque: row.cheque,
            dueDate: row.dueDate ? new Date(row.dueDate) : null,
            expiry: this.deriveExpiryStatus(row.dueDate ? new Date(row.dueDate) : null, row.type, row.chequeStatus, row.linkedDdStatus),
            chequeStatus: this.deriveChequeStatus(row.chequeStatus),
        }));

        return wrapPaginatedResponse(data, total, page, limit);
    }

    async getExportData(
        tab?: string,
        options?: {
            teamId?: number;
        },
    ): Promise<{ data: any[] }> {
        const conditions = this.buildChequeDashboardConditions(tab);

        const teamId = options?.teamId;
        if (teamId) {
            conditions.push(sql`COALESCE(${tenderInfos.team}, ${this.requestedByUser.team}) = ${teamId}`);
        }

        const whereClause = and(...conditions);

        const rows = await this.db
            .select({
                id: paymentInstruments.id,
                requestId: paymentRequests.id,
                purpose: paymentRequests.purpose,
                requestType: paymentRequests.type,
                projectName: sql<string | null>`COALESCE(${tenderInfos.tenderName}, ${projects.projectName})`,
                projectNo: sql<string | null>`COALESCE(${tenderInfos.tenderNo}, ${projects.projectCode})`,
                tenderStatus: statuses.name,
                chequeNo: instrumentChequeDetails.chequeNo,
                payeeName: paymentInstruments.favouring,
                bidValidity: tenderInfos.dueDate,
                amount: paymentInstruments.amount,
                type: instrumentChequeDetails.chequeReason,
                cheque: instrumentChequeDetails.chequeDate,
                dueDate: instrumentChequeDetails.dueDate,
                chequeStatus: paymentInstruments.status,
                linkedDdStatus: this.linkedDdInstrument.status,
                requestedBy: this.requestedByUser.name,
                utr: paymentInstruments.utr,
                rejectionReason: paymentInstruments.rejectionReason,
                issueDate: paymentInstruments.issueDate,
                expiryDate: paymentInstruments.expiryDate,
                chequeDate: instrumentChequeDetails.chequeDate,
            })
            .from(paymentInstruments)
            .innerJoin(paymentRequests, eq(paymentRequests.id, paymentInstruments.requestId))
            .leftJoin(tenderInfos, eq(tenderInfos.id, paymentRequests.tenderId))
            .leftJoin(projects, eq(projects.id, paymentRequests.projectId))
            .leftJoin(instrumentChequeDetails, eq(instrumentChequeDetails.instrumentId, paymentInstruments.id))
            .leftJoin(this.linkedDdInstrument, eq(this.linkedDdInstrument.id, instrumentChequeDetails.linkedDdId))
            .leftJoin(this.requestedByUser, eq(this.requestedByUser.id, paymentRequests.requestedBy))
            .leftJoin(statuses, eq(statuses.id, tenderInfos.status))
            .where(whereClause)
            .orderBy(desc(paymentInstruments.createdAt));

        const data = rows.map((row) => ({
            id: row.id,
            requestId: row.requestId,
            purpose: row.purpose,
            requestType: row.requestType?.toString() ?? null,
            projectName: row.projectName?.toString() ?? null,
            projectNo: row.projectNo?.toString() ?? null,
            tenderStatus: row.tenderStatus?.toString() ?? null,
            requestedBy: row.requestedBy,
            chequeNo: row.chequeNo,
            payeeName: row.payeeName,
            bidValidity: row.bidValidity ? new Date(row.bidValidity) : null,
            amount: row.amount ? Number(row.amount) : null,
            type: row.type,
            cheque: row.cheque,
            dueDate: row.dueDate ? new Date(row.dueDate) : null,
            expiry: this.deriveExpiryStatus(row.dueDate ? new Date(row.dueDate) : null, row.type, row.chequeStatus, row.linkedDdStatus),
            chequeStatus: this.deriveChequeStatus(row.chequeStatus),
            utr: row.utr,
            rejectionReason: row.rejectionReason,
            issueDate: row.issueDate ? new Date(row.issueDate) : null,
            expiryDate: row.expiryDate ? new Date(row.expiryDate) : null,
            chequeDate: row.chequeDate,
        }));

        return { data };
    }

    async getDashboardCounts(): Promise<ChequeDashboardCounts> {
        const baseWhere = and(
            eq(paymentInstruments.instrumentType, 'Cheque'),
            eq(paymentInstruments.isActive, true),
        );

        const notExpired = or(
            isNull(instrumentChequeDetails.dueDate),
            sql`${instrumentChequeDetails.dueDate} + INTERVAL '3 months' >= CURRENT_DATE`,
        );

        const expiredFilter = and(
            isNotNull(instrumentChequeDetails.dueDate),
            sql`${instrumentChequeDetails.dueDate} + INTERVAL '3 months' < CURRENT_DATE`,
        );

        const chequePendingFilter = and(
            eq(paymentInstruments.action, 0),
            eq(paymentInstruments.status, CHEQUE_STATUSES.PENDING),
            notExpired,
        );

        const chequePayableFilter = and(
            ne(paymentInstruments.action, 6),
            eq(paymentInstruments.action, 1),
            eq(paymentInstruments.status, CHEQUE_STATUSES.ACCOUNTS_FORM_ACCEPTED),
            or(
                ilike(instrumentChequeDetails.chequeReason, '%Payable%'),
                ilike(instrumentChequeDetails.chequeReason, '%other_payment%'),
            ),
            notExpired,
        );

        const chequePaidStopFilter = and(
            inArray(paymentInstruments.action, [3, 4, 5]),
            ne(paymentInstruments.action, 6),
            notExpired,
        );

        const chequeForSecurityFilter = and(
            ne(paymentInstruments.action, 6),
            inArray(instrumentChequeDetails.chequeReason, ['Security', 'SECURITY']),
            eq(paymentInstruments.status, CHEQUE_STATUSES.ACCOUNTS_FORM_ACCEPTED),
            notExpired,
        );

        const chequeForDdFdrFilter = and(
            ne(paymentInstruments.action, 6),
            inArray(instrumentChequeDetails.chequeReason, ['DD', 'FDR', 'EMD']),
            eq(paymentInstruments.status, CHEQUE_STATUSES.ACCOUNTS_FORM_ACCEPTED),
            notExpired,
        );

        const rejectedFilter = and(
            eq(paymentInstruments.action, 1),
            eq(paymentInstruments.status, CHEQUE_STATUSES.ACCOUNTS_FORM_REJECTED),
            notExpired,
        );

        const cancelledFilter = and(
            eq(paymentInstruments.action, 6),
            notExpired,
        );

        const [counts] = await this.db.select({
            chequePending: sql<number>`count(distinct ${paymentInstruments.id}) filter (where ${chequePendingFilter})`,
            chequePayable: sql<number>`count(distinct ${paymentInstruments.id}) filter (where ${chequePayableFilter})`,
            chequePaidStop: sql<number>`count(distinct ${paymentInstruments.id}) filter (where ${chequePaidStopFilter})`,
            chequeForSecurity: sql<number>`count(distinct ${paymentInstruments.id}) filter (where ${chequeForSecurityFilter})`,
            chequeForDdFdr: sql<number>`count(distinct ${paymentInstruments.id}) filter (where ${chequeForDdFdrFilter})`,
            rejected: sql<number>`count(distinct ${paymentInstruments.id}) filter (where ${rejectedFilter})`,
            cancelled: sql<number>`count(distinct ${paymentInstruments.id}) filter (where ${cancelledFilter})`,
            expired: sql<number>`count(distinct ${paymentInstruments.id}) filter (where ${expiredFilter})`,
        })
            .from(paymentInstruments)
            .innerJoin(paymentRequests, eq(paymentRequests.id, paymentInstruments.requestId))
            .leftJoin(
                instrumentChequeDetails,
                eq(instrumentChequeDetails.instrumentId, paymentInstruments.id),
            )
            .where(baseWhere);

        const chequePending = Number(counts?.chequePending ?? 0);
        const chequePayable = Number(counts?.chequePayable ?? 0);
        const chequePaidStop = Number(counts?.chequePaidStop ?? 0);
        const chequeForSecurity = Number(counts?.chequeForSecurity ?? 0);
        const chequeForDdFdr = Number(counts?.chequeForDdFdr ?? 0);
        const rejected = Number(counts?.rejected ?? 0);
        const cancelled = Number(counts?.cancelled ?? 0);
        const expired = Number(counts?.expired ?? 0);

        return {
            'cheque-pending': chequePending,
            'cheque-payable': chequePayable,
            'cheque-paid-stop': chequePaidStop,
            'cheque-for-security': chequeForSecurity,
            'cheque-for-dd-fdr': chequeForDdFdr,
            rejected,
            cancelled,
            expired,
            total: chequePending + chequePayable + chequePaidStop +
                chequeForSecurity + chequeForDdFdr + rejected + cancelled + expired,
        };
    }

    private mapActionToNumber(action: string): number {
        const actionMap: Record<string, number> = {
            'accounts-form': 1,
            'initiate-followup': 2,
            'stop-cheque': 3,
            'paid-via-bank-transfer': 4,
            'deposited-in-bank': 5,
            'cancelled-torn': 6,
        };
        return actionMap[action] || 1;
    }

    async updateAction(
        instrumentId: number,
        body: any,
        user: any,
    ) {
        this.logger.debug("Printing the id ", instrumentId);
        this.logger.debug("Printing the body of action update", body);

        const [instrument] = await this.db
            .select()
            .from(paymentInstruments)
            .where(eq(paymentInstruments.id, instrumentId))
            .limit(1);

        if (!instrument) {
            throw new NotFoundException(`Instrument ${instrumentId} not found`);
        }

        if (instrument.instrumentType !== 'Cheque') {
            throw new BadRequestException('Instrument is not a Cheque');
        }

        const actionNumber = this.mapActionToNumber(body.action);

        // Get file path from body (set by FileUploader prior to form submission)
        const getFilePathFromBody = (fieldname: string, body: any): string | null => {
            const val = body[fieldname];
            if (!val) return null;
            if (typeof val === 'string') return val;
            return null;
        };

        const updateData: any = {
            action: actionNumber,
            updatedAt: new Date(),
        };

        if (body.action === 'accounts-form') {
            if (body.cheque_req === 'Accepted') {
                updateData.status = CHEQUE_STATUSES.ACCOUNTS_FORM_ACCEPTED;
            } else if (body.cheque_req === 'Rejected') {
                updateData.status = CHEQUE_STATUSES.ACCOUNTS_FORM_REJECTED;
                updateData.rejectionReason = body.reason_req || null;
            }
        } else if (body.action === 'initiate-followup') {
            updateData.status = CHEQUE_STATUSES.FOLLOWUP_INITIATED;
        } else if (body.action === 'stop-cheque') {
            updateData.status = CHEQUE_STATUSES.STOP_REQUESTED;
        } else if (body.action === 'paid-via-bank-transfer') {
            updateData.status = CHEQUE_STATUSES.PAID_VIA_BANK_TRANSFER;
            if (body.transfer_date) updateData.transferDate = body.transfer_date;
            if (body.utr) updateData.utr = body.utr;
        } else if (body.action === 'deposited-in-bank') {
            updateData.status = CHEQUE_STATUSES.DEPOSITED_IN_BANK;
        } else if (body.action === 'cancelled-torn') {
            updateData.status = CHEQUE_STATUSES.CANCELLED_TORN;
        }

        await this.db
            .update(paymentInstruments)
            .set(updateData)
            .where(eq(paymentInstruments.id, instrumentId));

        const chequeDetailsUpdate: any = {};
        if (body.action === 'accounts-form') {
            if (body.cheque_no) chequeDetailsUpdate.chequeNo = body.cheque_no;
            if (body.due_date) chequeDetailsUpdate.dueDate = body.due_date;

            if (Object.prototype.hasOwnProperty.call(body, 'receiving_cheque_handed_over')) {
                chequeDetailsUpdate.handover = getFilePathFromBody('receiving_cheque_handed_over', body);
            }

            if (Object.prototype.hasOwnProperty.call(body, 'positive_pay_confirmation')) {
                chequeDetailsUpdate.confirmation = getFilePathFromBody('positive_pay_confirmation', body);
            }

            if (body.remarks) {
                chequeDetailsUpdate.remarks = body.remarks;
            }

            if (body.cheque_given_from_account) {
                chequeDetailsUpdate.chequeGivenFromAccount = body.cheque_given_from_account;
            }

            // Handle cheque_images - can be array (JSON) or string (form-data fallback)
            const chequeImages = body.cheque_images;
            if (chequeImages) {
                if (Array.isArray(chequeImages)) {
                    chequeDetailsUpdate.chequeImagePath = chequeImages.join(',');
                } else if (typeof chequeImages === 'string') {
                    try {
                        const parsed = JSON.parse(chequeImages);
                        if (Array.isArray(parsed)) {
                            chequeDetailsUpdate.chequeImagePath = parsed.join(',');
                        } else {
                            chequeDetailsUpdate.chequeImagePath = chequeImages;
                        }
                    } catch {
                        chequeDetailsUpdate.chequeImagePath = chequeImages;
                    }
                }
            }
        } else if (body.action === 'stop-cheque') {
            if (body.stop_reason_text) chequeDetailsUpdate.stopReasonText = body.stop_reason_text;

            const proofImagePath = getFilePathFromBody('proof_image', body);
            if (proofImagePath) {
                chequeDetailsUpdate.proofImage = proofImagePath;
            }
        } else if (body.action === 'paid-via-bank-transfer') {
            if (body.transfer_date) chequeDetailsUpdate.transferDate = body.transfer_date;
            if (body.utr) chequeDetailsUpdate.reference = body.utr;
            if (body.amount) chequeDetailsUpdate.amount = body.amount;
        } else if (body.action === 'deposited-in-bank') {
            if (body.bt_transfer_date) chequeDetailsUpdate.btTransferDate = body.bt_transfer_date;
            if (body.reference) chequeDetailsUpdate.reference = body.reference;
        } else if (body.action === 'cancelled-torn') {
            const cancelledImagePath = getFilePathFromBody('cancelled_image_path', body);
            if (cancelledImagePath) {
                chequeDetailsUpdate.cancelledImagePath = cancelledImagePath;
            }
        }

        if (Object.keys(chequeDetailsUpdate).length > 0) {
            chequeDetailsUpdate.updatedAt = new Date();

            const [existing] = await this.db
                .select({ id: instrumentChequeDetails.id })
                .from(instrumentChequeDetails)
                .where(eq(instrumentChequeDetails.instrumentId, instrumentId))
                .limit(1);

            if (existing) {
                await this.db
                    .update(instrumentChequeDetails)
                    .set(chequeDetailsUpdate)
                    .where(eq(instrumentChequeDetails.instrumentId, instrumentId));
            } else {
                await this.db
                    .insert(instrumentChequeDetails)
                    .values({
                        instrumentId,
                        ...chequeDetailsUpdate,
                    });
            }
        }

        // Send emails after cheque action accounts-form
        if (body.action === 'accounts-form') {
            this.logger.debug(`Email trigger condition met for cheque ${instrumentId}`);
            try {
                const [chequeDetails] = await this.db
                    .select()
                    .from(instrumentChequeDetails)
                    .where(eq(instrumentChequeDetails.instrumentId, instrumentId))
                    .limit(1);

                this.logger.debug(`Cheque details for ${instrumentId}: linkedDdId=${chequeDetails?.linkedDdId}, linkedFdrId=${chequeDetails?.linkedFdrId}`);

                if (body.cheque_req === 'Rejected') {
                    await this.notificationService.sendChequeCreatedMail(
                        instrumentId,
                        'Rejected',
                        body.reason_req || '',
                        user.id,
                    );
                    this.logger.log(`Cheque rejection mail sent for cheque ${instrumentId}`);

                    if (chequeDetails?.linkedDdId) {
                        await this.db
                            .update(paymentInstruments)
                            .set({
                                status: DD_STATUSES.ACCOUNTS_FORM_REJECTED,
                                rejectionReason: body.reason_req || 'Linked Cheque was rejected',
                                updatedAt: new Date(),
                            })
                            .where(eq(paymentInstruments.id, chequeDetails.linkedDdId));
                        this.logger.log(`Auto-rejected DD instrument ${chequeDetails.linkedDdId} due to cheque ${instrumentId} rejection`);

                        // Send DD rejection email
                        const ddBody = { dd_req: 'Rejected', reason_req: body.reason_req || 'Linked Cheque was rejected' };
                        await this.notificationService.sendDdCreatedMail(chequeDetails.linkedDdId, ddBody, user);
                        this.logger.log(`DD rejection mail sent for instrument ${chequeDetails.linkedDdId}`);
                    }

                    if (chequeDetails?.linkedFdrId) {
                        await this.db
                            .update(paymentInstruments)
                            .set({
                                status: FDR_STATUSES.ACCOUNTS_FORM_REJECTED,
                                rejectionReason: body.reason_req || 'Linked Cheque was rejected',
                                updatedAt: new Date(),
                            })
                            .where(eq(paymentInstruments.id, chequeDetails.linkedFdrId));
                        this.logger.log(`Auto-rejected FDR instrument ${chequeDetails.linkedFdrId} due to cheque ${instrumentId} rejection`);

                        // Send FDR rejection email
                        const fdrBody = { fdr_req: 'Rejected', reason_req: body.reason_req || 'Linked Cheque was rejected' };
                        await this.notificationService.sendFdrCreatedMail(chequeDetails.linkedFdrId, fdrBody, user);
                        this.logger.log(`FDR rejection mail sent for instrument ${chequeDetails.linkedFdrId}`);
                    }
                } else if (body.cheque_req === 'Accepted') {
                    if (chequeDetails?.linkedDdId) {
                        const [ddInstrument] = await this.db
                            .select()
                            .from(paymentInstruments)
                            .where(eq(paymentInstruments.id, chequeDetails.linkedDdId))
                            .limit(1);
                            
                        if (ddInstrument) {
                            const requestId = ddInstrument.requestId;
                            const [request] = await this.db
                                .select()
                                .from(paymentRequests)
                                .where(eq(paymentRequests.id, requestId))
                                .limit(1);
                            const tenderId = request?.tenderId || 0;

                            const result = await this.notificationService.sendDdMailAfterChequeAction(
                                instrument,
                                chequeDetails,
                                ddInstrument.id,
                                tenderId,
                                requestId,
                            );

                            if (result?.success) {
                                this.logger.log(`DD mail sent after cheque action for cheque ${instrumentId}, DD instrument ${ddInstrument.id}`);
                            } else {
                                this.logger.warn(`DD mail not sent for cheque ${instrumentId} (DD instrument ${ddInstrument.id}): ${result?.success || 'unknown'}`);
                            }
                        }
                    } else if (chequeDetails?.linkedFdrId) {
                        const [fdrDetail] = await this.db
                            .select()
                            .from(instrumentFdrDetails)
                            .where(eq(instrumentFdrDetails.id, chequeDetails.linkedFdrId))
                            .limit(1);

                        if (fdrDetail) {
                            const [fdrInstrument] = await this.db
                                .select()
                                .from(paymentInstruments)
                                .where(eq(paymentInstruments.id, fdrDetail.instrumentId))
                                .limit(1);

                            if (fdrInstrument) {
                                const requestId = fdrInstrument.requestId;
                                const [request] = await this.db
                                    .select()
                                    .from(paymentRequests)
                                    .where(eq(paymentRequests.id, requestId))
                                    .limit(1);
                                const tenderId = request?.tenderId || 0;

                                const result = await this.notificationService.sendFdrMailAfterChequeAction(
                                    instrument,
                                    chequeDetails,
                                    fdrInstrument.id,
                                    tenderId,
                                    requestId,
                                );

                                if (result?.success) {
                                    this.logger.log(`FDR mail sent after cheque action for cheque ${instrumentId}, FDR instrument ${fdrInstrument.id}`);
                                } else {
                                    this.logger.warn(`FDR mail not sent for cheque ${instrumentId} (FDR instrument ${fdrInstrument.id}): ${result?.success || 'unknown'}`);
                                }
                            }
                        }
                    } else {
                        await this.notificationService.sendChequeCreatedMail(
                            instrumentId,
                            'Accepted',
                            undefined,
                            user.id,
                        );

                        this.logger.log(`Cheque created mail triggered after cheque action for cheque ${instrumentId}`);
                    }
                }
            } catch (error) {
                this.logger.error(`Failed to send mail after cheque action for cheque ${instrumentId}:`, error);
            }

            await this.sendChequeActionWhatsAppDirect(instrumentId, body, user);
        }

        if (body.action === 'initiate-followup' && body.emailBody) {
            try {
                let contacts: any[] = [];
                if (body.contacts) {
                    if (Array.isArray(body.contacts)) {
                        contacts = body.contacts;
                    } else if (typeof body.contacts === 'string') {
                        try {
                            contacts = JSON.parse(body.contacts);
                        } catch {
                            this.logger.warn('Failed to parse contacts string', body.contacts);
                        }
                    }
                }
                const followupDto: CreateFollowUpDto = {
                    area: 'Accounts',
                    partyName: body.organisation_name || 'Unknown',
                    details: body.emailBody,
                    contacts: contacts.map((c: any) => ({
                        name: c.name,
                        email: c.email || null,
                        phone: c.phone || null,
                        org: body.organisation_name || null,
                    })),
                    frequency: body.frequency || null,
                    startFrom: body.followup_start_date || undefined,
                    emdId: instrumentId,
                    followupFor: 'Cheque Followup',
                    assignedToId: null,
                    createdById: null,
                    amount: instrument.amount ? Number(instrument.amount) : 0,
                    attachments: body.attachments || [],
                    followUpHistory: []
                };
                await this.followUpService.create(followupDto, user.id || user.sub);
            } catch (error) {
                this.logger.warn(`Failed to create followup for Cheque instrument ${instrumentId}: ${error}`);
            }
        }

        return {
            success: true,
            instrumentId,
            action: body.action,
            actionNumber,
        };
    }

    /**
     * Temporary testing path: send Cheque Created / Cheque Rejected WhatsApp
     * directly from the API process using the shared message builders.
     */
    private async sendChequeActionWhatsAppDirect(
        instrumentId: number,
        body: any,
        user: any,
    ): Promise<void> {
        try {
            if (body.cheque_req !== 'Accepted' && body.cheque_req !== 'Rejected') {
                return;
            }

            const [row] = await this.db
                .select({
                    amount: paymentInstruments.amount,
                    requestId: paymentRequests.id,
                    projectId: paymentRequests.projectId,
                    projectName: projects.projectName,
                    requestProjectName: paymentRequests.projectName,
                    requestedByName: users.name,
                    chequeNeededIn: instrumentChequeDetails.chequeNeeds,
                    chequeNo: instrumentChequeDetails.chequeNo,
                    paymentAgainst: instrumentChequeDetails.paymentAgainst,
                    poNumber: purchaseOrders.poNumber,
                    woNumber: vendorWorkOrders.woNumber,
                    linkedDdId: instrumentChequeDetails.linkedDdId,
                    linkedFdrId: instrumentChequeDetails.linkedFdrId,
                })
                .from(paymentInstruments)
                .innerJoin(paymentRequests, eq(paymentRequests.id, paymentInstruments.requestId))
                .leftJoin(instrumentChequeDetails, eq(instrumentChequeDetails.instrumentId, paymentInstruments.id))
                .leftJoin(projects, eq(projects.id, paymentRequests.projectId))
                .leftJoin(purchaseOrders, eq(purchaseOrders.id, instrumentChequeDetails.purchaseOrderId))
                .leftJoin(vendorWorkOrders, eq(vendorWorkOrders.id, instrumentChequeDetails.vendorWorkOrderId))
                .leftJoin(users, eq(users.id, paymentRequests.requestedBy))
                .where(and(
                    eq(paymentInstruments.id, instrumentId),
                    eq(paymentInstruments.instrumentType, 'Cheque'),
                ))
                .limit(1);

            if (!row) {
                return;
            }
            if (!row.projectId) {
                return;
            }
            if (row.linkedDdId || row.linkedFdrId) {
                return;
            }

            const isAccepted = body.cheque_req === 'Accepted';
            const kind = isAccepted ? 'accepted' : 'rejected';
            const actorName = user?.name || user?.sub || 'Unknown';
            const reason = isAccepted ? undefined : (body.reason_req || '');
            const detailsUrl = buildChequeDetailsAppUrl(row.requestId);
            const text = buildChequeActionMessage(kind, row, actorName, detailsUrl, reason);

            await this.openwa.sendText(GROUPS.PAYMENTS, text, undefined, {
                eventType: isAccepted ? 'cheque_created' : 'cheque_rejected',
                referenceType: 'payment_instrument',
                referenceId: instrumentId,
                sentBy: user?.id ?? user?.sub ?? null,
            });
        } catch {
            // WhatsApp failures must not fail the cheque action.
        }
    }

    async getById(id: number) {
        const [result] = await this.db
            .select({
                // Payment Instrument fields
                instrumentId: paymentInstruments.id,
                instrumentType: paymentInstruments.instrumentType,
                purpose: paymentInstruments.purpose,
                amount: paymentInstruments.amount,
                favouring: paymentInstruments.favouring,
                payableAt: paymentInstruments.payableAt,
                issueDate: paymentInstruments.issueDate,
                expiryDate: paymentInstruments.expiryDate,
                validityDate: paymentInstruments.validityDate,
                claimExpiryDate: paymentInstruments.claimExpiryDate,
                utr: paymentInstruments.utr,
                docketNo: paymentInstruments.docketNo,
                courierAddress: paymentInstruments.courierAddress,
                courierDeadline: paymentInstruments.courierDeadline,
                action: paymentInstruments.action,
                status: paymentInstruments.status,
                isActive: paymentInstruments.isActive,
                generatedPdf: paymentInstruments.generatedPdf,
                cancelPdf: paymentInstruments.cancelPdf,
                docketSlip: paymentInstruments.docketSlip,
                coveringLetter: paymentInstruments.coveringLetter,
                extraPdfPaths: paymentInstruments.extraPdfPaths,
                createdAt: paymentInstruments.createdAt,
                updatedAt: paymentInstruments.updatedAt,

                // Payment Request fields
                requestId: paymentRequests.id,
                tenderId: paymentRequests.tenderId,
                requestType: paymentRequests.type,
                projectId: paymentRequests.projectId,
                projectCode: projects.projectCode,
                projectMasterName: projects.projectName,
                tenderNo: paymentRequests.tenderNo,
                projectName: paymentRequests.projectName,
                requestDueDate: paymentRequests.dueDate,
                requestedBy: paymentRequests.requestedBy,
                requestPurpose: paymentRequests.purpose,
                amountRequired: paymentRequests.amountRequired,
                requestStatus: paymentRequests.status,
                requestRemarks: paymentRequests.remarks,
                requestCreatedAt: toIstIso(paymentRequests.createdAt),
                requestUpdatedAt: paymentRequests.updatedAt,

                // Cheque Details - all fields
                chequeDetailsId: instrumentChequeDetails.id,
                chequeNo: instrumentChequeDetails.chequeNo,
                chequeDate: instrumentChequeDetails.chequeDate,
                bankName: instrumentChequeDetails.bankName,
                chequeImagePath: instrumentChequeDetails.chequeImagePath,
                cancelledImagePath: instrumentChequeDetails.cancelledImagePath,
                linkedDdId: instrumentChequeDetails.linkedDdId,
                linkedDdStatus: this.linkedDdInstrument.status,
                linkedFdrId: instrumentChequeDetails.linkedFdrId,
                reqType: instrumentChequeDetails.reqType,
                chequeNeeds: instrumentChequeDetails.chequeNeeds,
                chequeReason: instrumentChequeDetails.chequeReason,
                dueDate: instrumentChequeDetails.dueDate,
                transferDate: instrumentChequeDetails.transferDate,
                btTransferDate: instrumentChequeDetails.btTransferDate,
                handover: instrumentChequeDetails.handover,
                confirmation: instrumentChequeDetails.confirmation,
                reference: instrumentChequeDetails.reference,
                stopReasonText: instrumentChequeDetails.stopReasonText,
                chequeAmount: instrumentChequeDetails.amount,
                paymentAgainst: instrumentChequeDetails.paymentAgainst,
                purchaseOrderId: instrumentChequeDetails.purchaseOrderId,
                vendorWorkOrderId: instrumentChequeDetails.vendorWorkOrderId,
                poNumber: purchaseOrders.poNumber,
                woNumber: vendorWorkOrders.woNumber,
                handoverTo: instrumentChequeDetails.handoverTo,
                deliveryMethod: instrumentChequeDetails.deliveryMethod,
                chequeRemarks: instrumentChequeDetails.remarks,
                rejectionReason: paymentInstruments.rejectionReason,
                chequeDetailsCreatedAt: instrumentChequeDetails.createdAt,
                chequeDetailsUpdatedAt: instrumentChequeDetails.updatedAt,

                // Tender Info fields
                tenderName: tenderInfos.tenderName,
                tenderDueDate: tenderInfos.dueDate,
                tenderStatusId: tenderInfos.status,
                tenderOrganizationId: tenderInfos.organization,
                tenderItemId: tenderInfos.item,
                tenderTeamMember: tenderInfos.teamMember,

                // Status fields
                tenderStatusName: statuses.name,

                // User fields
                requestedByName: users.name,
            })
            .from(paymentInstruments)
            .innerJoin(paymentRequests, eq(paymentRequests.id, paymentInstruments.requestId))
            .leftJoin(instrumentChequeDetails, eq(instrumentChequeDetails.instrumentId, paymentInstruments.id))
            .leftJoin(this.linkedDdInstrument, eq(this.linkedDdInstrument.id, instrumentChequeDetails.linkedDdId))
            .leftJoin(tenderInfos, eq(tenderInfos.id, paymentRequests.tenderId))
            .leftJoin(projects, eq(projects.id, paymentRequests.projectId))
            .leftJoin(purchaseOrders, eq(purchaseOrders.id, instrumentChequeDetails.purchaseOrderId))
            .leftJoin(vendorWorkOrders, eq(vendorWorkOrders.id, instrumentChequeDetails.vendorWorkOrderId))
            .leftJoin(statuses, eq(statuses.id, tenderInfos.status))
            .leftJoin(users, eq(users.id, paymentRequests.requestedBy))
            .where(and(
                eq(paymentRequests.id, id),
                eq(paymentInstruments.instrumentType, 'Cheque'),
                eq(paymentInstruments.isActive, true)
            ))
            .limit(1);

        if (!result) {
            throw new NotFoundException(`Payment Request with ID ${id} not found`);
        }

        let linkedDd: {
            requestId: number;
            ddNo: string | null;
            ddDate: Date | null;
            amount: string | null;
            status: string | null;
            favouring: string | null;
            payableAt: string | null;
        } | null = null;
        let linkedFdr: {
            requestId: number;
            fdrNo: string | null;
            fdrDate: Date | null;
            amount: string | null;
            status: string | null;
            favouring: string | null;
            payableAt: string | null;
        } | null = null;

        if (result.linkedDdId) {
            const [ddRow] = await this.db
                .select({
                    requestId: paymentRequests.id,
                    ddNo: instrumentDdDetails.ddNo,
                    ddDate: instrumentDdDetails.ddDate,
                    amount: paymentInstruments.amount,
                    status: paymentInstruments.status,
                    favouring: paymentInstruments.favouring,
                    payableAt: paymentInstruments.payableAt,
                })
                .from(instrumentDdDetails)
                .innerJoin(paymentInstruments, eq(paymentInstruments.id, instrumentDdDetails.instrumentId))
                .innerJoin(paymentRequests, eq(paymentRequests.id, paymentInstruments.requestId))
                .where(eq(instrumentDdDetails.id, result.linkedDdId))
                .limit(1);
            if (ddRow) {
                // Fix: Convert ddDate from string to Date if necessary
                linkedDd = {
                    ...ddRow,
                    ddDate: ddRow.ddDate ? new Date(ddRow.ddDate) : null,
                };
            }
        }

        if (result.linkedFdrId) {
            const [fdrRow] = await this.db
                .select({
                    requestId: paymentRequests.id,
                    fdrNo: instrumentFdrDetails.fdrNo,
                    fdrDate: instrumentFdrDetails.fdrDate,
                    amount: paymentInstruments.amount,
                    status: paymentInstruments.status,
                    favouring: paymentInstruments.favouring,
                    payableAt: paymentInstruments.payableAt,
                })
                .from(instrumentFdrDetails)
                .innerJoin(paymentInstruments, eq(paymentInstruments.id, instrumentFdrDetails.instrumentId))
                .innerJoin(paymentRequests, eq(paymentRequests.id, paymentInstruments.requestId))
                .where(eq(instrumentFdrDetails.instrumentId, result.linkedFdrId))
                .limit(1);
            if (fdrRow) {
                // Fix: Convert fdrDate from string to Date if necessary
                linkedFdr = {
                    ...fdrRow,
                    fdrDate: fdrRow.fdrDate ? new Date(fdrRow.fdrDate) : null,
                };
            }

            return { ...result, linkedDd, linkedFdr };
        }
        return { ...result, linkedDd, linkedFdr };
    }

    async getActionFormData(id: number) {
        const [result] = await this.db
            .select({
                id: paymentInstruments.id,
                action: paymentInstruments.action,
                status: paymentInstruments.status,
                rejectionReason: paymentInstruments.rejectionReason,
                amount: paymentInstruments.amount,
                favouring: paymentInstruments.favouring,
                payableAt: paymentInstruments.payableAt,
                issueDate: paymentInstruments.issueDate,
                expiryDate: paymentInstruments.expiryDate,
                purpose: paymentInstruments.purpose,
                utr: paymentInstruments.utr,
                docketNo: paymentInstruments.docketNo,
                courierAddress: paymentInstruments.courierAddress,
                courierDeadline: paymentInstruments.courierDeadline,
                generatedPdf: paymentInstruments.generatedPdf,
                cancelPdf: paymentInstruments.cancelPdf,
                docketSlip: paymentInstruments.docketSlip,
                tenderNo: paymentRequests.tenderNo,
                tenderName: paymentRequests.projectName,
                tenderId: paymentRequests.tenderId,
                requestPurpose: paymentRequests.purpose,
                requestCreatedAt: toIstIso(paymentRequests.createdAt),
                requestedByName: users.name,
                chequeNo: instrumentChequeDetails.chequeNo,
                chequeDate: instrumentChequeDetails.chequeDate,
                dueDate: instrumentChequeDetails.dueDate,
                bankName: instrumentChequeDetails.bankName,
                chequeNeeds: instrumentChequeDetails.chequeNeeds,
                chequeReason: instrumentChequeDetails.chequeReason,
                chequeImagePath: instrumentChequeDetails.chequeImagePath,
                handover: instrumentChequeDetails.handover,
                confirmation: instrumentChequeDetails.confirmation,
                reference: instrumentChequeDetails.reference,
                btTransferDate: instrumentChequeDetails.btTransferDate,
                linkedDdId: instrumentChequeDetails.linkedDdId,
                linkedDdStatus: this.linkedDdInstrument.status,
                linkedFdrId: instrumentChequeDetails.linkedFdrId,
                stopReasonText: instrumentChequeDetails.stopReasonText,
                chequeGivenFromAccount: instrumentChequeDetails.chequeGivenFromAccount,
                proofImage: instrumentChequeDetails.proofImage,
                cancelledImagePath: instrumentChequeDetails.cancelledImagePath,
                chequeRemarks: instrumentChequeDetails.remarks,
            })
            .from(paymentInstruments)
            .innerJoin(paymentRequests, eq(paymentRequests.id, paymentInstruments.requestId))
            .leftJoin(instrumentChequeDetails, eq(instrumentChequeDetails.instrumentId, paymentInstruments.id))
            .leftJoin(this.linkedDdInstrument, eq(this.linkedDdInstrument.id, instrumentChequeDetails.linkedDdId))
            .leftJoin(users, eq(users.id, paymentRequests.requestedBy))
            .where(and(
                eq(paymentInstruments.id, id),
                eq(paymentInstruments.instrumentType, 'Cheque'),
                eq(paymentInstruments.isActive, true)
            ))
            .limit(1);

        if (!result) {
            throw new NotFoundException(`Payment Instrument with ID ${id} not found`);
        }

        const hasAccountsFormData = result.action != null && result.action >= 1;
        const hasReturnedData = result.action != null && [3, 4].includes(result.action);
        const hasSettledData = result.action != null && [5, 6].includes(result.action);

        return {
            id: result.id,
            action: result.action,
            status: result.status,
            rejectionReason: result.rejectionReason,
            chequeStatus: this.deriveChequeStatus(result.status),
            linkedDdStatus: result.linkedDdStatus,
            tenderNo: result.tenderNo,
            tenderName: result.tenderName,
            tenderId: result.tenderId,
            amount: result.amount ? Number(result.amount) : null,
            favouring: result.favouring,
            payableAt: result.payableAt,
            issueDate: result.issueDate ? new Date(result.issueDate) : null,
            expiryDate: result.expiryDate ? new Date(result.expiryDate) : null,
            purpose: result.purpose,
            requestPurpose: result.requestPurpose,
            requestedByName: result.requestedByName?.toString() || null,
            requestCreatedAt: result.requestCreatedAt ?? null,
            chequeNo: result.chequeNo,
            chequeDate: result.chequeDate ? new Date(result.chequeDate) : null,
            dueDate: result.dueDate ? new Date(result.dueDate) : null,
            bankName: result.bankName,
            chequeNeeds: result.chequeNeeds,
            chequeReason: result.chequeReason,
            chequeImagePath: result.chequeImagePath,
            handover: result.handover,
            confirmation: result.confirmation,
            reference: result.reference,
            btTransferDate: result.btTransferDate ? new Date(result.btTransferDate) : null,
            linkedDdId: result.linkedDdId,
            linkedFdrId: result.linkedFdrId,
            stopReasonText: result.stopReasonText,
            chequeGivenFromAccount: result.chequeGivenFromAccount,
            proofImage: result.proofImage,
            cancelledImagePath: result.cancelledImagePath,
            chequeRemarks: result.chequeRemarks,
            courierAddress: result.courierAddress,
            courierDeadline: result.courierDeadline ? Number(result.courierDeadline) : null,
            utr: result.utr,
            docketNo: result.docketNo,
            generatedPdf: result.generatedPdf,
            cancelPdf: result.cancelPdf,
            docketSlip: result.docketSlip,
            hasAccountsFormData,
            hasReturnedData,
            hasSettledData,
        };
    }

    async getFollowupData(instrumentId: number) {
        const [result] = await this.db
            .select({
                id: followUps.id,
                emdId: followUps.emdId,
                partyName: followUps.partyName,
                area: followUps.area,
                amount: followUps.amount,
                contacts: followUps.contacts,
                frequency: followUps.frequency,
                startFrom: followUps.startFrom,
                nextFollowUpDate: followUps.nextFollowUpDate,
                stopReason: followUps.stopReason,
                proofText: followUps.proofText,
                stopRemarks: followUps.stopRemarks,
                proofImagePath: followUps.proofImagePath,
                assignmentStatus: followUps.assignmentStatus,
                createdAt: followUps.createdAt,
            })
            .from(followUps)
            .where(and(
                eq(followUps.emdId, instrumentId),
                isNull(followUps.deletedAt)
            ))
            .orderBy(desc(followUps.createdAt))
            .limit(1);

        if (!result) {
            return null;
        }

        return {
            id: result.id,
            organisationName: result.partyName,
            area: result.area,
            amount: result.amount ? Number(result.amount) : null,
            contacts: result.contacts || [],
            frequency: result.frequency,
            followupStartDate: result.startFrom ? new Date(result.startFrom) : null,
            nextFollowUpDate: result.nextFollowUpDate ? new Date(result.nextFollowUpDate) : null,
            stopReason: result.stopReason,
            proofText: result.proofText,
            stopRemarks: result.stopRemarks,
            proofImagePath: result.proofImagePath,
            assignmentStatus: result.assignmentStatus,
            createdAt: result.createdAt,
        };
    }
}
