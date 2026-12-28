import type {
    SuretyBondDashboardCounts,
    SuretyBondDashboardRow,
} from '@/modules/bi-dashboard/surety-bond/helpers/suretyBond.types';
import type { PaginatedResult } from '@/modules/tendering/types/shared.types';
import { wrapPaginatedResponse } from '@/utils/responseWrapper';
import type { DbInstance } from '@db';
import { DRIZZLE } from '@db/database.module';
import { users } from '@db/schemas/auth/users.schema';
import { statuses } from '@db/schemas/master/statuses.schema';
import { instrumentSuretyBondDetails } from '@db/schemas/tendering/instrument-surety-bond-details.schema';
import {
    instrumentStatusHistory,
    paymentInstruments,
    paymentRequests,
} from '@db/schemas/tendering/payment-requests.schema';
import { tenderInfos } from '@db/schemas/tendering/tenders.schema';
import { paymentRequests as opsPaymentRequests } from '@db/schemas/operations/payment-requests.schema';
import { BadRequestException, Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { PaymentRequestsNotificationService } from '@/modules/tendering/payment-requests/services/payment-requests-notification.service';
import { OperationNotificationService } from '@/modules/operations/operation-notification.service';
import { and, asc, desc, eq, ne, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';

const teamMemberUser = alias(users, 'surety_bond_team_member');

@Injectable()
export class SuretyBondService {
    private readonly logger = new Logger(SuretyBondService.name);

    constructor(
        @Inject(DRIZZLE) private readonly db: DbInstance,
        private readonly notificationService: PaymentRequestsNotificationService,
        private readonly operationNotification: OperationNotificationService,
    ) {}

    private deriveExpiry(bondEndDate: Date | string | null): string {
        if (!bondEndDate) return 'No date';
        const end = new Date(bondEndDate);
        if (Number.isNaN(end.getTime())) return 'No date';
        return end.getTime() < Date.now() ? 'Expired' : 'Valid';
    }

    private buildConditions(tab?: string, teamId?: number) {
        const conditions: any[] = [
            eq(paymentInstruments.instrumentType, 'Surety Bond'),
            eq(paymentInstruments.isActive, true),
            sql`${paymentRequests.purpose} NOT IN ('Tender Fee', 'Processing Fee')`,
        ];

        if (tab === 'pending') {
            conditions.push(sql`${paymentInstruments.status} IN ('PENDING', 'ACCOUNTS_FORM_ACCEPTED')`);
        } else if (tab === 'created') {
            conditions.push(eq(paymentInstruments.status, 'BOND_CREATED'));
        } else if (tab === 'rejected') {
            conditions.push(eq(paymentInstruments.status, 'ACCOUNTS_FORM_REJECTED'));
        } else if (tab === 'expired') {
            conditions.push(
                sql`${instrumentSuretyBondDetails.bondEndDate} IS NOT NULL AND ${instrumentSuretyBondDetails.bondEndDate} < CURRENT_DATE`,
            );
        } else if (tab === 'refunded') {
            // Placeholder: no Surety Bond refund source is defined yet.
            conditions.push(sql`false`);
        }

        if (teamId) {
            conditions.push(sql`COALESCE(${tenderInfos.team}, ${users.team}) = ${teamId}`);
        }

        return conditions;
    }

    private applyCommonFilters(conditions: any[], options?: { search?: string }) {
        const searchTerm = options?.search?.trim();

        if (searchTerm) {
            const searchStr = `%${searchTerm}%`;
            const searchConditions: any[] = [
                sql`${tenderInfos.tenderName} ILIKE ${searchStr}`,
                sql`${tenderInfos.tenderNo} ILIKE ${searchStr}`,
                sql`${paymentRequests.tenderNo} ILIKE ${searchStr}`,
                sql`${paymentRequests.projectName} ILIKE ${searchStr}`,
                sql`${instrumentSuretyBondDetails.bondNo} ILIKE ${searchStr}`,
                sql`${instrumentSuretyBondDetails.applicationNo} ILIKE ${searchStr}`,
                sql`${instrumentSuretyBondDetails.paymentLink} ILIKE ${searchStr}`,
                sql`${paymentInstruments.amount}::text ILIKE ${searchStr}`,
                sql`${paymentInstruments.status} ILIKE ${searchStr}`,
                sql`${users.name} ILIKE ${searchStr}`,
            ];
            conditions.push(sql`(${sql.join(searchConditions, sql` OR `)})`);
        }
    }

    private rowSelect() {
        return {
            id: paymentInstruments.id,
            requestId: paymentRequests.id,
            requestType: paymentRequests.type,
            purpose: paymentRequests.purpose,
            requestTenderNo: paymentRequests.tenderNo,
            projectName: paymentRequests.projectName,
            requestCreatedAt: paymentRequests.createdAt,
            amount: paymentInstruments.amount,
            status: paymentInstruments.status,
            utr: paymentInstruments.utr,
            makerStatus: opsPaymentRequests.status,
            elapsedSeconds: sql<number>`extract(epoch from (now() - ${paymentRequests.createdAt}))`,
            createdAt: paymentInstruments.createdAt,
            tenderName: tenderInfos.tenderName,
            tenderNo: tenderInfos.tenderNo,
            tenderEmd: tenderInfos.emd,
            tenderStatus: statuses.name,
            teamMember: teamMemberUser.name,
            requestedBy: users.name,
            bondType: instrumentSuretyBondDetails.bondType,
            paymentLink: instrumentSuretyBondDetails.paymentLink,
            bondStartDate: instrumentSuretyBondDetails.bondStartDate,
            bondEndDate: instrumentSuretyBondDetails.bondEndDate,
            bondValidity: instrumentSuretyBondDetails.bondValidity,
            totalCharges: instrumentSuretyBondDetails.totalCharges,
        };
    }

    private buildTimer(row: any): SuretyBondDashboardRow['timer'] {
        const elapsedSeconds = Number(row.elapsedSeconds ?? 0);
        if (!Number.isFinite(elapsedSeconds)) return null;

        const remainingSeconds = Math.floor(24 * 60 * 60 - elapsedSeconds);
        const accountsSaved =
            row.status === 'ACCOUNTS_FORM_ACCEPTED' ||
            row.status === 'ACCOUNTS_FORM_REJECTED' ||
            row.status === 'BOND_CREATED';

        if (accountsSaved) {
            return {
                remainingSeconds: Math.max(remainingSeconds, 0),
                status: 'COMPLETED',
                deadline: null,
            };
        }

        return {
            remainingSeconds,
            status: remainingSeconds < 0 ? 'OVERDUE' : 'RUNNING',
            deadline: new Date(Date.now() + remainingSeconds * 1000),
        };
    }

    private mapRow(row: any): SuretyBondDashboardRow {
        const requestCreatedAt = row.requestCreatedAt ? new Date(row.requestCreatedAt) : null;
        const paymentLink = row.paymentLink || null;
        const paymentLinkExpired = Boolean(
            paymentLink &&
                requestCreatedAt &&
                Date.now() > requestCreatedAt.getTime() + 24 * 60 * 60 * 1000,
        );

        return {
            id: row.id,
            requestId: row.requestId,
            requestType: row.requestType || null,
            purpose: row.purpose,
            requestDate: requestCreatedAt,
            tenderNo: row.tenderNo || row.requestTenderNo || null,
            tenderName: row.projectName || row.tenderName || 'Accounts/Admin',
            tenderStatus: row.tenderStatus || null,
            teamMember: row.teamMember || null,
            requestedBy: row.requestedBy || null,
            emd: row.tenderEmd != null ? Number(row.tenderEmd) : null,
            amount: row.amount != null ? Number(row.amount) : null,
            bondAmount: row.totalCharges != null ? Number(row.totalCharges) : null,
            bondType: row.bondType || null,
            paymentLink,
            paymentLinkExpired,
            utr: row.utr || null,
            paymentStatus: row.makerStatus || null,
            bondStartDate: row.bondStartDate ? new Date(row.bondStartDate) : null,
            bondEndDate: row.bondEndDate ? new Date(row.bondEndDate) : null,
            bondValidity: row.bondValidity != null ? Number(row.bondValidity) : null,
            totalCharges: row.totalCharges != null ? Number(row.totalCharges) : null,
            expiry: this.deriveExpiry(row.bondEndDate),
            status: row.status || null,
            timer: this.buildTimer(row),
            createdAt: row.createdAt ? new Date(row.createdAt) : null,
        };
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
    ): Promise<PaginatedResult<SuretyBondDashboardRow>> {
        const page = options?.page || 1;
        const limit = options?.limit || 50;
        const offset = (page - 1) * limit;

        const conditions = this.buildConditions(tab, options?.teamId);
        this.applyCommonFilters(conditions, options);
        const whereClause = and(...conditions);

        let orderClause: any = desc(paymentInstruments.createdAt);
        if (options?.sortBy) {
            const direction = options.sortOrder === 'desc' ? desc : asc;
            switch (options.sortBy) {
                case 'tenderNo':
                    orderClause = direction(tenderInfos.tenderNo);
                    break;
                case 'amount':
                    orderClause = direction(paymentInstruments.amount);
                    break;
                case 'bondType':
                    orderClause = direction(instrumentSuretyBondDetails.bondType);
                    break;
                case 'bondEndDate':
                    orderClause = direction(instrumentSuretyBondDetails.bondEndDate);
                    break;
                case 'bondValidity':
                    orderClause = direction(instrumentSuretyBondDetails.bondValidity);
                    break;
                case 'totalCharges':
                    orderClause = direction(instrumentSuretyBondDetails.totalCharges);
                    break;
                case 'tenderStatus':
                    orderClause = direction(statuses.name);
                    break;
                case 'requestDate':
                    orderClause = direction(paymentRequests.createdAt);
                    break;
                case 'teamMember':
                    orderClause = direction(teamMemberUser.name);
                    break;
                case 'paymentStatus':
                    orderClause = direction(opsPaymentRequests.status);
                    break;
                default:
                    orderClause = direction(paymentInstruments.createdAt);
            }
        }

        const rows = await this.db
            .select(this.rowSelect())
            .from(paymentInstruments)
            .innerJoin(paymentRequests, eq(paymentRequests.id, paymentInstruments.requestId))
            .leftJoin(tenderInfos, eq(tenderInfos.id, paymentRequests.tenderId))
            .leftJoin(instrumentSuretyBondDetails, eq(instrumentSuretyBondDetails.instrumentId, paymentInstruments.id))
            .leftJoin(statuses, eq(statuses.id, tenderInfos.status))
            .leftJoin(users, eq(users.id, paymentRequests.requestedBy))
            .leftJoin(teamMemberUser, eq(teamMemberUser.id, tenderInfos.teamMember))
            .leftJoin(
                opsPaymentRequests,
                sql`${opsPaymentRequests.id} = ANY(string_to_array(NULLIF(${paymentInstruments.makerRequestId}, ''), ',')::bigint[])`,
            )
            .where(whereClause)
            .orderBy(orderClause)
            .limit(limit)
            .offset(offset);

        let countQueryBuilder = this.db
            .select({ count: sql<number>`count(distinct ${paymentInstruments.id})` })
            .from(paymentInstruments)
            .innerJoin(paymentRequests, eq(paymentRequests.id, paymentInstruments.requestId))
            .leftJoin(tenderInfos, eq(tenderInfos.id, paymentRequests.tenderId))
            .leftJoin(instrumentSuretyBondDetails, eq(instrumentSuretyBondDetails.instrumentId, paymentInstruments.id));

        if (options?.search?.trim() || options?.teamId) {
            countQueryBuilder = countQueryBuilder
                .leftJoin(statuses, eq(statuses.id, tenderInfos.status))
                .leftJoin(users, eq(users.id, paymentRequests.requestedBy));
        }

        const [countResult] = await countQueryBuilder.where(whereClause);
        const total = Number(countResult?.count || 0);

        return wrapPaginatedResponse(rows.map((row) => this.mapRow(row)), total, page, limit);
    }

    async getExportData(tab?: string, options?: { teamId?: number }): Promise<{ data: any[] }> {
        const conditions = this.buildConditions(tab, options?.teamId);
        this.applyCommonFilters(conditions);

        const rows = await this.db
            .select(this.rowSelect())
            .from(paymentInstruments)
            .innerJoin(paymentRequests, eq(paymentRequests.id, paymentInstruments.requestId))
            .leftJoin(tenderInfos, eq(tenderInfos.id, paymentRequests.tenderId))
            .leftJoin(instrumentSuretyBondDetails, eq(instrumentSuretyBondDetails.instrumentId, paymentInstruments.id))
            .leftJoin(statuses, eq(statuses.id, tenderInfos.status))
            .leftJoin(users, eq(users.id, paymentRequests.requestedBy))
            .leftJoin(teamMemberUser, eq(teamMemberUser.id, tenderInfos.teamMember))
            .leftJoin(
                opsPaymentRequests,
                sql`${opsPaymentRequests.id} = ANY(string_to_array(NULLIF(${paymentInstruments.makerRequestId}, ''), ',')::bigint[])`,
            )
            .where(and(...conditions))
            .orderBy(desc(paymentInstruments.createdAt));

        return { data: rows.map((row) => this.mapRow(row)) };
    }

    async getDashboardCounts(teamId?: number): Promise<SuretyBondDashboardCounts> {
        const baseWhere = and(...this.buildConditions(undefined, teamId));

        const [counts] = await this.db
            .select({
                pending: sql<number>`count(distinct ${paymentInstruments.id}) filter (where ${paymentInstruments.status} IN ('PENDING', 'ACCOUNTS_FORM_ACCEPTED'))`,
                created: sql<number>`count(distinct ${paymentInstruments.id}) filter (where ${paymentInstruments.status} = 'BOND_CREATED')`,
                rejected: sql<number>`count(distinct ${paymentInstruments.id}) filter (where ${paymentInstruments.status} = 'ACCOUNTS_FORM_REJECTED')`,
                expired: sql<number>`count(distinct ${paymentInstruments.id}) filter (where ${instrumentSuretyBondDetails.bondEndDate} IS NOT NULL AND ${instrumentSuretyBondDetails.bondEndDate} < CURRENT_DATE)`,
            })
            .from(paymentInstruments)
            .innerJoin(paymentRequests, eq(paymentRequests.id, paymentInstruments.requestId))
            .leftJoin(tenderInfos, eq(tenderInfos.id, paymentRequests.tenderId))
            .leftJoin(instrumentSuretyBondDetails, eq(instrumentSuretyBondDetails.instrumentId, paymentInstruments.id))
            .leftJoin(users, eq(users.id, paymentRequests.requestedBy))
            .where(baseWhere);

        return {
            pending: Number(counts?.pending ?? 0),
            created: Number(counts?.created ?? 0),
            rejected: Number(counts?.rejected ?? 0),
            expired: Number(counts?.expired ?? 0),
            refunded: 0,
        };
    }

    async createOldEntry(payload: Record<string, any>, user?: any) {
        const tenderId = Number(payload?.tenderId);
        if (!Number.isInteger(tenderId) || tenderId <= 0) {
            throw new BadRequestException('Tender is required');
        }

        const [tender] = await this.db
            .select()
            .from(tenderInfos)
            .where(eq(tenderInfos.id, tenderId))
            .limit(1);

        if (!tender) {
            throw new NotFoundException(`Tender with ID ${tenderId} not found`);
        }

        const toDate = (value: any): string | null => {
            const text = typeof value === 'string' ? value.trim() : '';
            if (!/^\d{4}-\d{2}-\d{2}/.test(text)) return null;
            return text.slice(0, 10);
        };
        const toNumber = (value: any): number | null => {
            if (value === '' || value === null || value === undefined) return null;
            const parsed = Number(value);
            return Number.isFinite(parsed) ? parsed : null;
        };
        const toDecimal = (value: any): string | null => {
            const parsed = toNumber(value);
            return parsed === null ? null : parsed.toString();
        };
        const toText = (value: any): string | null => {
            const text = typeof value === 'string' ? value.trim() : '';
            return text.length > 0 ? text : null;
        };
        const toPathArray = (value: any): string[] => {
            if (Array.isArray(value)) {
                return value.filter((item): item is string => typeof item === 'string' && item.trim().length > 0);
            }
            return [];
        };

        const amount = toNumber(payload?.amount) ?? toNumber(tender.emd) ?? 0;
        if (amount <= 0) {
            throw new BadRequestException('Amount must be greater than 0');
        }

        const bondType = String(payload?.bondType || '').trim().toUpperCase();
        if (bondType !== 'OFFLINE' && bondType !== 'ONLINE') {
            throw new BadRequestException('Bond Type must be OFFLINE or ONLINE');
        }

        const paymentLink = bondType === 'ONLINE' ? toText(payload?.paymentLink) : null;

        // Dates are optional for old entries: the bond may have been issued long ago.
        const validityDays = toNumber(payload?.bondValidity);
        const bondValidity = validityDays != null ? Math.trunc(validityDays) : null;
        const bondStartDate = toDate(payload?.bondStartDate);
        const bondEndDate = toDate(payload?.bondEndDate);

        const totalCharges = toDecimal(payload?.totalCharges);
        if (totalCharges === null) {
            throw new BadRequestException('Net Premium Amount is required');
        }

        const userId = Number(user?.id ?? user?.sub ?? 0) || null;
        const bondNo = toText(payload?.bondNo);
        if (!bondNo) {
            throw new BadRequestException('Bond No. is required');
        }

        const suretyBondDocuments = toPathArray(payload?.suretyBond);
        if (suretyBondDocuments.length === 0) {
            throw new BadRequestException('Surety Bond Copy is required');
        }

        return this.db.transaction(async (tx) => {
            const [request] = await tx
                .insert(paymentRequests)
                .values({
                    tenderId,
                    type: 'Old Entries',
                    team: tender.team ?? null,
                    tenderNo: tender.tenderNo ?? 'NA',
                    projectName: tender.tenderName ?? null,
                    dueDate: tender.dueDate ?? null,
                    requestedBy: userId,
                    purpose: 'EMD',
                    amountRequired: amount.toString(),
                    status: 'Pending',
                    remarks: 'Old Surety Bond entry',
                })
                .returning();

            const [instrument] = await tx
                .insert(paymentInstruments)
                .values({
                    requestId: request.id,
                    instrumentType: 'Surety Bond',
                    purpose: 'EMD',
                    amount: amount.toString(),
                    issueDate: bondStartDate,
                    expiryDate: bondEndDate,
                    action: 2,
                    status: 'BOND_CREATED',
                    isActive: true,
                })
                .returning();

            await tx.insert(instrumentSuretyBondDetails).values({
                instrumentId: instrument.id,
                applicationNo: toText(payload?.applicationNo),
                bondNo,
                bondType,
                paymentLink,
                totalCharges,
                stampCharges: toDecimal(payload?.stampCharges),
                premiumCharges: toDecimal(payload?.premiumCharges),
                processingCharges: toDecimal(payload?.processingCharges),
                bondDate: toDate(payload?.bondDate),
                bondStartDate,
                bondEndDate,
                bondValidity,
                nbiDocument: toPathArray(payload?.nbiDocument),
                indemnityAgreement: toPathArray(payload?.indemnityAgreement),
                suretyAuthorizationLetter: toPathArray(payload?.suretyAuthorizationLetter),
                suretyProposal: toPathArray(payload?.suretyProposal),
                suretyBond: suretyBondDocuments,
            });

            return { requestId: request.id, instrumentId: instrument.id };
        });
    }

    async getActionFormData(instrumentId: number) {
        const [row] = await this.db
            .select({
                instrumentId: paymentInstruments.id,
                requestId: paymentRequests.id,
                requestType: paymentRequests.type,
                tenderNo: tenderInfos.tenderNo,
                tenderName: tenderInfos.tenderName,
                requestTenderNo: paymentRequests.tenderNo,
                requestProjectName: paymentRequests.projectName,
                amount: paymentInstruments.amount,
                status: paymentInstruments.status,
                action: paymentInstruments.action,
                utr: paymentInstruments.utr,
                rejectionReason: paymentInstruments.rejectionReason,
                bondType: instrumentSuretyBondDetails.bondType,
                bondNo: instrumentSuretyBondDetails.bondNo,
                paymentDateTime: instrumentSuretyBondDetails.paymentDateTime,
            })
            .from(paymentInstruments)
            .innerJoin(paymentRequests, eq(paymentRequests.id, paymentInstruments.requestId))
            .leftJoin(tenderInfos, eq(tenderInfos.id, paymentRequests.tenderId))
            .leftJoin(instrumentSuretyBondDetails, eq(instrumentSuretyBondDetails.instrumentId, paymentInstruments.id))
            .where(
                and(
                    eq(paymentInstruments.id, instrumentId),
                    eq(paymentInstruments.instrumentType, 'Surety Bond'),
                ),
            )
            .limit(1);

        if (!row) {
            throw new NotFoundException(`Surety Bond instrument ${instrumentId} not found`);
        }

        const [history] = await this.db
            .select({
                changedByName: instrumentStatusHistory.changedByName,
                createdAt: instrumentStatusHistory.createdAt,
                toStatus: instrumentStatusHistory.toStatus,
            })
            .from(instrumentStatusHistory)
            .where(eq(instrumentStatusHistory.instrumentId, instrumentId))
            .orderBy(desc(instrumentStatusHistory.createdAt))
            .limit(1);

        const decision =
            row.status === 'ACCOUNTS_FORM_ACCEPTED'
                ? 'Accepted'
                : row.status === 'ACCOUNTS_FORM_REJECTED'
                    ? 'Rejected'
                    : null;

        return {
            instrumentId: row.instrumentId,
            requestId: row.requestId,
            requestType: row.requestType,
            tenderNo: row.tenderNo || row.requestTenderNo || null,
            tenderName: row.requestProjectName || row.tenderName || null,
            amount: row.amount != null ? Number(row.amount) : null,
            status: row.status,
            action: row.action ?? 0,
            decision,
            utr: row.utr || null,
            reason: row.rejectionReason || null,
            bondType: row.bondType || null,
            bondNo: row.bondNo || null,
            paymentDateTime: row.paymentDateTime ? new Date(row.paymentDateTime) : null,
            processedByName: history?.changedByName || null,
            processedAt: history?.createdAt ? new Date(history.createdAt) : null,
        };
    }

    async submitAccountsForm(instrumentId: number, body: Record<string, any>, user?: any) {
        const [row] = await this.db
            .select({
                instrument: paymentInstruments,
                requestType: paymentRequests.type,
            })
            .from(paymentInstruments)
            .innerJoin(paymentRequests, eq(paymentRequests.id, paymentInstruments.requestId))
            .where(eq(paymentInstruments.id, instrumentId))
            .limit(1);

        if (!row || row.instrument.instrumentType !== 'Surety Bond') {
            throw new NotFoundException(`Surety Bond instrument ${instrumentId} not found`);
        }

        if (row.requestType === 'Old Entries') {
            throw new BadRequestException('Accounts action is not available for old entries');
        }

        if (
            row.instrument.status === 'ACCOUNTS_FORM_ACCEPTED' ||
            row.instrument.status === 'ACCOUNTS_FORM_REJECTED' ||
            row.instrument.status === 'BOND_CREATED'
        ) {
            throw new BadRequestException('Accounts form has already been processed');
        }

        const decision = String(body?.decision || '').trim();
        if (decision !== 'Accepted' && decision !== 'Rejected') {
            throw new BadRequestException('Decision must be Accepted or Rejected');
        }

        const userId = Number(user?.id ?? user?.sub ?? 0) || null;
        const fromStatus = row.instrument.status || 'PENDING';
        const fromAction = row.instrument.action ?? 0;
        const toStatus = decision === 'Accepted' ? 'ACCOUNTS_FORM_ACCEPTED' : 'ACCOUNTS_FORM_REJECTED';
        const toAction = 1;

        let paymentDateTime: Date | null = null;
        let utr: string | null = null;
        let reason: string | null = null;
        let remarks: string | null = null;

        if (decision === 'Accepted') {
            utr = typeof body?.utr === 'string' ? body.utr.trim() : '';
            if (!utr) {
                throw new BadRequestException('UTR is required');
            }

            remarks = typeof body?.remarks === 'string' ? body.remarks.trim() || null : null;

            const rawDateTime = typeof body?.paymentDateTime === 'string' ? body.paymentDateTime.trim() : '';
            paymentDateTime = rawDateTime ? new Date(rawDateTime) : null;
            if (!paymentDateTime || Number.isNaN(paymentDateTime.getTime())) {
                throw new BadRequestException('Date and time of payment is required');
            }
        } else {
            reason = typeof body?.reason === 'string' ? body.reason.trim() : '';
            if (!reason) {
                throw new BadRequestException('Reason for rejection is required');
            }
        }

        await this.db.transaction(async (tx) => {
            await tx
                .update(paymentInstruments)
                .set({
                    status: toStatus,
                    action: toAction,
                    utr: decision === 'Accepted' ? utr : null,
                    rejectionReason: decision === 'Rejected' ? reason : null,
                    updatedAt: new Date(),
                })
                .where(eq(paymentInstruments.id, instrumentId));

            await tx
                .update(instrumentSuretyBondDetails)
                .set({
                    paymentDateTime,
                    updatedAt: new Date(),
                })
                .where(eq(instrumentSuretyBondDetails.instrumentId, instrumentId));

            await tx.insert(instrumentStatusHistory).values({
                instrumentId,
                fromStatus,
                toStatus,
                fromAction,
                toAction,
                fromStage: 0,
                toStage: 0,
                formData: {
                    decision,
                    paymentDateTime: paymentDateTime ? paymentDateTime.toISOString() : null,
                    utr,
                    reason,
                    remarks,
                },
                remarks,
                rejectionReason: reason,
                changedBy: userId || 0,
                changedByName: user?.name ?? '',
                changedByRole: String(user?.roleId ?? 0),
                ipAddress: '',
                userAgent: '',
            });

            // Mirror a rejection onto the linked maker request so both sides
            // stay in sync (maker -> Surety Bond is already handled by
            // syncLinkedInstruments on the operations side).
            if (decision === 'Rejected' && row.instrument.makerRequestId) {
                const firstMakerRequestId = Number(String(row.instrument.makerRequestId).split(',')[0].trim());
                if (Number.isFinite(firstMakerRequestId) && firstMakerRequestId > 0) {
                    await tx
                        .update(opsPaymentRequests)
                        .set({
                            status: 'rejected',
                            rejectionReason: reason,
                            updatedAt: new Date(),
                        })
                        .where(and(
                            eq(opsPaymentRequests.id, firstMakerRequestId),
                            ne(opsPaymentRequests.status, 'rejected'),
                        ));
                }
            }
        });

        void this.notificationService
            .sendSuretyBondAccountsActionEmail(instrumentId, decision, {
                utr,
                reason,
                remarks,
                paymentDateTime,
            })
            .catch((error) =>
                this.logger.error(
                    `Failed to send Surety Bond accounts ${decision} email for instrument ${instrumentId}: ${error instanceof Error ? error.message : String(error)}`,
                ),
            );

        if (decision === 'Accepted') {
            void this.operationNotification
                .notifySuretyBondAccountsApproved(instrumentId, {
                    actorName: user?.name ?? null,
                })
                .catch((error) =>
                    this.logger.error(
                        `Failed to send Surety Bond accepted WhatsApp for instrument ${instrumentId}: ${error instanceof Error ? error.message : String(error)}`,
                    ),
                );
        } else {
            void this.operationNotification
                .notifySuretyBondAccountsRejected(instrumentId, {
                    actorName: user?.name ?? null,
                    remarks: reason,
                })
                .catch((error) =>
                    this.logger.error(
                        `Failed to send Surety Bond rejected WhatsApp for instrument ${instrumentId}: ${error instanceof Error ? error.message : String(error)}`,
                    ),
                );
        }

        return { status: toStatus };
    }

    async getById(id: number) {
        const [result] = await this.db
            .select({
                instrumentId: paymentInstruments.id,
                instrumentType: paymentInstruments.instrumentType,
                amount: paymentInstruments.amount,
                issueDate: paymentInstruments.issueDate,
                expiryDate: paymentInstruments.expiryDate,
                status: paymentInstruments.status,
                utr: paymentInstruments.utr,
                createdAt: paymentInstruments.createdAt,

                requestId: paymentRequests.id,
                tenderId: paymentRequests.tenderId,
                requestType: paymentRequests.type,
                requestTenderNo: paymentRequests.tenderNo,
                projectName: paymentRequests.projectName,
                requestDueDate: paymentRequests.dueDate,
                requestPurpose: paymentRequests.purpose,
                requestStatus: paymentRequests.status,
                requestCreatedAt: paymentRequests.createdAt,
                requestedByName: users.name,

                bondType: instrumentSuretyBondDetails.bondType,
                paymentLink: instrumentSuretyBondDetails.paymentLink,
                applicationNo: instrumentSuretyBondDetails.applicationNo,
                bondNo: instrumentSuretyBondDetails.bondNo,
                totalCharges: instrumentSuretyBondDetails.totalCharges,
                stampCharges: instrumentSuretyBondDetails.stampCharges,
                premiumCharges: instrumentSuretyBondDetails.premiumCharges,
                processingCharges: instrumentSuretyBondDetails.processingCharges,
                bondDate: instrumentSuretyBondDetails.bondDate,
                bondStartDate: instrumentSuretyBondDetails.bondStartDate,
                bondEndDate: instrumentSuretyBondDetails.bondEndDate,
                bondValidity: instrumentSuretyBondDetails.bondValidity,
                paymentDateTime: instrumentSuretyBondDetails.paymentDateTime,
                nbiDocument: instrumentSuretyBondDetails.nbiDocument,
                indemnityAgreement: instrumentSuretyBondDetails.indemnityAgreement,
                suretyAuthorizationLetter: instrumentSuretyBondDetails.suretyAuthorizationLetter,
                suretyProposal: instrumentSuretyBondDetails.suretyProposal,
                suretyBond: instrumentSuretyBondDetails.suretyBond,

                tenderName: tenderInfos.tenderName,
                tenderNo: tenderInfos.tenderNo,
                tenderStatusName: statuses.name,
            })
            .from(paymentInstruments)
            .innerJoin(paymentRequests, eq(paymentRequests.id, paymentInstruments.requestId))
            .leftJoin(tenderInfos, eq(tenderInfos.id, paymentRequests.tenderId))
            .leftJoin(instrumentSuretyBondDetails, eq(instrumentSuretyBondDetails.instrumentId, paymentInstruments.id))
            .leftJoin(statuses, eq(statuses.id, tenderInfos.status))
            .leftJoin(users, eq(users.id, paymentRequests.requestedBy))
            .where(and(
                eq(paymentRequests.id, id),
                eq(paymentInstruments.instrumentType, 'Surety Bond'),
                eq(paymentInstruments.isActive, true),
            ))
            .limit(1);

        if (!result) {
            throw new NotFoundException(`Surety Bond request with ID ${id} not found`);
        }

        const [history] = await this.db
            .select({
                changedByName: instrumentStatusHistory.changedByName,
                createdAt: instrumentStatusHistory.createdAt,
            })
            .from(instrumentStatusHistory)
            .where(eq(instrumentStatusHistory.instrumentId, result.instrumentId))
            .orderBy(desc(instrumentStatusHistory.createdAt))
            .limit(1);

        return {
            requestId: result.requestId,
            instrumentId: result.instrumentId,
            instrumentType: result.instrumentType,
            tenderId: result.tenderId,
            requestType: result.requestType,
            tenderNo: result.tenderNo || result.requestTenderNo || null,
            tenderName: result.projectName || result.tenderName || 'Accounts/Admin',
            requestDueDate: result.requestDueDate ? new Date(result.requestDueDate) : null,
            requestPurpose: result.requestPurpose,
            requestStatus: result.requestStatus,
            requestCreatedAt: result.requestCreatedAt ? new Date(result.requestCreatedAt) : null,
            requestedByName: result.requestedByName || null,
            tenderStatusName: result.tenderStatusName || null,
            amount: result.amount != null ? Number(result.amount) : null,
            issueDate: result.issueDate ? new Date(result.issueDate) : null,
            expiryDate: result.expiryDate ? new Date(result.expiryDate) : null,
            status: result.status || null,
            bondType: result.bondType || null,
            paymentLink: result.paymentLink || null,
            applicationNo: result.applicationNo || null,
            bondNo: result.bondNo || null,
            totalCharges: result.totalCharges != null ? Number(result.totalCharges) : null,
            stampCharges: result.stampCharges != null ? Number(result.stampCharges) : null,
            premiumCharges: result.premiumCharges != null ? Number(result.premiumCharges) : null,
            processingCharges: result.processingCharges != null ? Number(result.processingCharges) : null,
            bondDate: result.bondDate || null,
            bondStartDate: result.bondStartDate || null,
            bondEndDate: result.bondEndDate || null,
            bondValidity: result.bondValidity != null ? Number(result.bondValidity) : null,
            utr: result.utr || null,
            paymentDateTime: result.paymentDateTime ? new Date(result.paymentDateTime) : null,
            processedByName: history?.changedByName || null,
            processedAt: history?.createdAt ? new Date(history.createdAt) : null,
            nbiDocument: result.nbiDocument ?? [],
            indemnityAgreement: result.indemnityAgreement ?? [],
            suretyAuthorizationLetter: result.suretyAuthorizationLetter ?? [],
            suretyProposal: result.suretyProposal ?? [],
            suretyBond: result.suretyBond ?? [],
        };
    }
}
