import { followUps } from '@/db/schemas/shared/follow-ups.schema';
import { followUpPersons } from '@/db/schemas/shared/follow-up-persons.schema';
import { couriers } from '@/db/schemas/shared/couriers.schema';
import { AppLogger } from '@/logger/app-logger.service';
import { PaymentRequestsNotificationService } from '@/modules/tendering/payment-requests/services/payment-requests-notification.service';
import { OperationNotificationService } from '@/modules/operations/operation-notification.service';
import type { BankGuaranteeDashboardCounts, BankGuaranteeDashboardRow } from '@/modules/bi-dashboard/bank-guarantee/helpers/bankGuarantee.types';
import { FollowUpService } from '@/modules/follow-up/follow-up.service';
import type { CreateFollowUpDto } from '@/modules/follow-up/dto';
import { BG_STATUSES, FDR_STATUSES } from '@/modules/tendering/payment-requests/constants/payment-request-statuses';
import { extractProjectBgPurpose } from '@/modules/tendering/payment-requests/services/payment-requests.shared';
import type { PaginatedResult } from '@/modules/tendering/types/shared.types';
import { wrapPaginatedResponse } from '@/utils/responseWrapper';
import type { DbInstance } from '@db';
import { DRIZZLE } from '@db/database.module';
import { users } from '@db/schemas/auth/users.schema';
import { roles } from '@db/schemas/auth/roles.schema';
import { statuses } from '@db/schemas/master/statuses.schema';
import { teams } from '@db/schemas/master/teams.schema';
import { projects } from '@db/schemas/master/projects.schema';
import {
    instrumentBgDetails,
    instrumentFdrDetails,
    instrumentStatusHistory,
    paymentInstruments,
    paymentRequests,
} from '@db/schemas/tendering/payment-requests.schema';
import { tenderInfos } from '@db/schemas/tendering/tenders.schema';
import { beneficiaries } from '@db/schemas/operations/beneficiaries.schema';
import { woBasicDetails } from '@db/schemas/operations/work-order.schema';
import { paymentRequests as makerPaymentRequests } from '@db/schemas/operations/payment-requests.schema';
import { MakerRequestService } from '@/modules/operations/maker-requests/maker-request.service';
import { normalizeBgDocumentPath, parseBgDocumentPaths, resolveBgDocumentOnDisk } from './utils/bg-document-path.util';
import { BadRequestException, ForbiddenException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { alias } from 'drizzle-orm/pg-core';
import { and, asc, desc, eq, inArray, isNull, like, ne, or, sql } from 'drizzle-orm';

@Injectable()
export class BankGuaranteeService {
    private readonly logger;

    constructor(
        private readonly appLogger: AppLogger,
        @Inject(DRIZZLE) private readonly db: DbInstance,
        private readonly followUpService: FollowUpService,
        private readonly paymentRequestsNotificationService: PaymentRequestsNotificationService,
        private readonly operationNotification: OperationNotificationService,
        private readonly makerRequestService: MakerRequestService,
    ) {
        this.logger = this.appLogger.withContext(BankGuaranteeService.name);
    }

    private statusMap() {
        return {
            [BG_STATUSES.PENDING]: 'Pending',
            [BG_STATUSES.ACCOUNTS_FORM_ACCEPTED]: 'Format Accepted',
            [BG_STATUSES.ACCOUNTS_FORM_REJECTED]: 'Rejected',
            [BG_STATUSES.BG_CREATED]: 'Created',
            // Accounts Form 3 now captures the SFMS confirmation + charges.
            [BG_STATUSES.FDR_DETAILS_CAPTURED]: 'SFMS Submitted',
            [BG_STATUSES.FOLLOWUP_INITIATED]: 'Followup Initiated',
            [BG_STATUSES.EXTENSION_REQUESTED]: 'Extension Request',
            [BG_STATUSES.RETURN_VIA_COURIER]: 'Returned via courier',
            [BG_STATUSES.CANCELLATION_REQUESTED]: 'Cancellation Request',
            [BG_STATUSES.BG_CANCELLATION_CONFIRMED]: 'BG Cancelled',
            [BG_STATUSES.FDR_CANCELLED_CONFIRMED]: 'FDR released',
            // Legacy rows written with pre-migration status strings.
            RETURNED_VIA_COURIER: 'Returned via courier',
            BG_CANCELLED: 'BG Cancelled',
            FDR_CANCELLED: 'FDR released',
        };
    }

    private buildDashboardConditions(tab?: string) {
        const conditions: any[] = [
            eq(paymentInstruments.instrumentType, 'BG'),
            eq(paymentInstruments.isActive, true),
            or(
                eq(instrumentBgDetails.tlApprovalStatus, 'APPROVED'),
                isNull(instrumentBgDetails.tlApprovalStatus),
            ),
        ];

        if (tab === 'new-requests') {
            conditions.push(
                and(
                    inArray(paymentInstruments.action, [0, 1]),
                    inArray(paymentInstruments.status, [BG_STATUSES.PENDING, BG_STATUSES.ACCOUNTS_FORM_ACCEPTED]),
                )
            );
        } else if (tab === 'live-pnb') {
            conditions.push(
                inArray(paymentInstruments.action, [2, 3, 4, 5, 6, 7]),
                eq(instrumentBgDetails.bankName, 'PNB_6011')
            );
        } else if (tab === 'live-bg-limit') {
            conditions.push(
                inArray(paymentInstruments.action, [2, 3, 4, 5, 6, 7]),
                eq(instrumentBgDetails.bankName, 'BGLIMIT_0771')
            );
        } else if (tab === 'live-sbi') {
            conditions.push(
                inArray(paymentInstruments.action, [2, 3, 4, 5, 6, 7]),
                eq(instrumentBgDetails.bankName, 'SBI')
            );
        } else if (tab === 'live-yes') {
            conditions.push(
                inArray(paymentInstruments.action, [2, 3, 4, 5, 6, 7]),
                inArray(instrumentBgDetails.bankName, ['YESBANK_2011', 'YESBANK_0771'])
            );
        } else if (tab === 'live-au') {
            // AU Small Finance Bank — bank names are stored as AU_<branch code>
            // (AU_8316, AU_5190, AU_5180, AU_5242, …).
            conditions.push(
                inArray(paymentInstruments.action, [2, 3, 4, 5, 6, 7]),
                like(instrumentBgDetails.bankName, 'AU_%')
            );
        } else if (tab === 'cancelled') {
            conditions.push(
                inArray(paymentInstruments.action, [8, 9])
            );
        } else if (tab === 'rejected') {
            conditions.push(
                and(
                    inArray(paymentInstruments.action, [1, 2]),
                    eq(paymentInstruments.status, BG_STATUSES.ACCOUNTS_FORM_REJECTED)
                )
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
        },
    ): Promise<PaginatedResult<BankGuaranteeDashboardRow>> {
        const page = options?.page || 1;
        const limit = options?.limit || 50;
        const offset = (page - 1) * limit;

        const conditions = this.buildDashboardConditions(tab);

        const searchTerm = options?.search?.trim();

        // Search filter - search across all rendered columns
        if (searchTerm) {
            const searchStr = `%${searchTerm}%`;
            const searchConditions: any[] = [
                sql`${paymentRequests.projectName} ILIKE ${searchStr}`,
                sql`${paymentRequests.tenderNo} ILIKE ${searchStr}`,
                sql`${tenderInfos.tenderName} ILIKE ${searchStr}`,
                sql`${tenderInfos.dueDate}::text ILIKE ${searchStr}`,
                sql`${instrumentBgDetails.bgNo} ILIKE ${searchStr}`,
                sql`${instrumentBgDetails.beneficiaryName} ILIKE ${searchStr}`,
                sql`${paymentInstruments.amount}::text ILIKE ${searchStr}`,
                sql`${instrumentBgDetails.bgDate}::text ILIKE ${searchStr}`,
                sql`${instrumentBgDetails.validityDate}::text ILIKE ${searchStr}`,
                sql`${paymentInstruments.expiryDate}::text ILIKE ${searchStr}`,
                sql`${instrumentBgDetails.bgExpiryDate}::text ILIKE ${searchStr}`,
                sql`${instrumentBgDetails.claimExpiryDate}::text ILIKE ${searchStr}`,
                sql`${instrumentBgDetails.bgClaim}::text ILIKE ${searchStr}`,
                sql`${instrumentBgDetails.fdrNo} ILIKE ${searchStr}`,
                sql`${instrumentBgDetails.fdrAmt}::text ILIKE ${searchStr}`,
                sql`${statuses.name} ILIKE ${searchStr}`,
                sql`${paymentInstruments.status} ILIKE ${searchStr}`,
                // Search by BG status display label (table shows "Pending", "Accepted", etc.)
                sql`(CASE ${paymentInstruments.status} WHEN 'PENDING' THEN 'Pending' WHEN 'ACCOUNTS_FORM_ACCEPTED' THEN 'Format Accepted' WHEN 'ACCOUNTS_FORM_REJECTED' THEN 'Rejected' WHEN 'BG_CREATED' THEN 'Created' WHEN 'FDR_DETAILS_CAPTURED' THEN 'SFMS Submitted' WHEN 'FOLLOWUP_INITIATED' THEN 'Followup Initiated' WHEN 'EXTENSION_REQUESTED' THEN 'Extension Request' WHEN 'RETURN_VIA_COURIER' THEN 'Returned via courier' WHEN 'CANCELLATION_REQUESTED' THEN 'Cancellation Request' WHEN 'BG_CANCELLATION_CONFIRMED' THEN 'BG Cancelled' WHEN 'FDR_CANCELLED_CONFIRMED' THEN 'FDR released' ELSE ${paymentInstruments.status}::text END)::text ILIKE ${searchStr}`,
            ];
            conditions.push(sql`(${sql.join(searchConditions, sql` OR `)})`);
        }

        const whereClause = and(...conditions);

        // Build order clause - default to coalesced BG expiry date desc, fallback to createdAt
        const defaultOrder = sql`coalesce(${paymentInstruments.expiryDate}, ${instrumentBgDetails.bgExpiryDate}) DESC NULLS LAST, ${paymentInstruments.createdAt} DESC`;
        let orderClause: any = defaultOrder;
        if (options?.sortBy) {
            const direction = options.sortOrder === 'desc' ? desc : asc;
            switch (options.sortBy) {
                case 'bgDate':
                    orderClause = direction(instrumentBgDetails.bgDate);
                    break;
                case 'bgNo':
                    orderClause = direction(instrumentBgDetails.bgNo);
                    break;
                case 'tenderNo':
                    orderClause = direction(paymentRequests.tenderNo);
                    break;
                case 'amount':
                    orderClause = direction(paymentInstruments.amount);
                    break;
                case 'bgExpiryDateCoalesced':
                    orderClause = direction(sql`coalesce(${paymentInstruments.expiryDate}, ${instrumentBgDetails.bgExpiryDate})`);
                    break;
                case 'bgClaimExpiryDate':
                    orderClause = direction(instrumentBgDetails.claimExpiryDate);
                    break;
                default:
                    orderClause = defaultOrder;
            }
        }

        // Data query - fetch raw column data only
        const rows = await this.db
            .select({
                id: paymentInstruments.id,
                requestId: paymentRequests.id,
                action: paymentInstruments.action,
                createdAt: paymentInstruments.createdAt,
                // Elapsed time is computed in SQL: `created_at` is a
                // `timestamp without time zone` written in IST, so parsing it
                // in Node (UTC) would shift it by 5h30m. Postgres compares it
                // against `now()` in the session timezone, which is correct.
                elapsedSeconds: sql<number>`extract(epoch from (now() - ${paymentInstruments.createdAt}))`,
                tenderId: paymentRequests.tenderId,
                projectId: paymentRequests.projectId,
                bgNeeds: instrumentBgDetails.bgNeeds,
                bgDate: instrumentBgDetails.bgDate,
                bgNo: instrumentBgDetails.bgNo,
                beneficiaryName: instrumentBgDetails.beneficiaryName,
                tenderName: tenderInfos.tenderName,
                tenderNo: tenderInfos.tenderNo,
                tenderDueDate: tenderInfos.dueDate,
                requestDueDate: paymentRequests.dueDate,
                form1At: sql<string | null>`(SELECT MIN(created_at) FROM instrument_status_history WHERE instrument_id = ${paymentInstruments.id} AND to_status IN ('ACCOUNTS_FORM_ACCEPTED', 'ACCOUNTS_FORM_REJECTED'))`,
                projectName: paymentRequests.projectName,
                projectNo: paymentRequests.tenderNo,
                requestType: paymentRequests.type,
                amount: paymentInstruments.amount,
                bgExpiryDate: paymentInstruments.expiryDate,
                claimExpiryDate: instrumentBgDetails.claimExpiryDate,
                validityDate: instrumentBgDetails.validityDate,
                bgClaim: instrumentBgDetails.bgClaim,
                bgExpiryDateBg: sql<string | null>`coalesce(${paymentInstruments.expiryDate}, ${instrumentBgDetails.bgExpiryDate})`,
                stampCharges: instrumentBgDetails.stampCharges,
                sfmsCharges: instrumentBgDetails.sfmsCharges,
                stampChargesDeducted: instrumentBgDetails.stampChargesDeducted,
                sfmsChargesDeducted: instrumentBgDetails.sfmsChargesDeducted,
                otherChargesDeducted: instrumentBgDetails.otherChargesDeducted,
                bgChargeDeducted: instrumentBgDetails.bgChargeDeducted,
                fdrNo: instrumentBgDetails.fdrNo,
                fdrValue: instrumentBgDetails.fdrAmt,
                tenderStatusFromTender: statuses.name,
                bgStatus: paymentInstruments.status,
            })
            .from(paymentInstruments)
            .innerJoin(paymentRequests, eq(paymentRequests.id, paymentInstruments.requestId))
            .leftJoin(instrumentBgDetails, eq(instrumentBgDetails.instrumentId, paymentInstruments.id))
            .leftJoin(tenderInfos, and(
                eq(tenderInfos.id, paymentRequests.tenderId),
                ne(paymentRequests.tenderId, 0)
            ))
            .leftJoin(statuses, eq(statuses.id, tenderInfos.status))
            .where(whereClause)
            .orderBy(orderClause)
            .limit(limit)
            .offset(offset);

        // Count query (join tenderInfos and statuses when search is used so WHERE can reference them)
        let countQueryBuilder = this.db
            .select({ count: sql<number>`count(distinct ${paymentInstruments.id})` })
            .from(paymentInstruments)
            .innerJoin(paymentRequests, eq(paymentRequests.id, paymentInstruments.requestId))
            .leftJoin(instrumentBgDetails, eq(instrumentBgDetails.instrumentId, paymentInstruments.id));
        if (searchTerm) {
            countQueryBuilder = countQueryBuilder
                .leftJoin(tenderInfos, and(
                    eq(tenderInfos.id, paymentRequests.tenderId),
                    ne(paymentRequests.tenderId, 0)
                ))
                .leftJoin(statuses, eq(statuses.id, tenderInfos.status));
        }
        const [countResult] = await countQueryBuilder.where(whereClause);

        const total = Number(countResult?.count || 0);

        // Follow-ups that have been stopped: used to show "Followup Stopped"
        // instead of "Followup Initiated" on the dashboard.
        const stoppedFollowupIds = new Set<number>();
        const instrumentIds = rows.map((row) => row.id);
        if (instrumentIds.length > 0) {
            const stoppedRows = await this.db
                .select({ emdId: followUps.emdId })
                .from(followUps)
                .where(and(
                    inArray(followUps.emdId, instrumentIds),
                    isNull(followUps.deletedAt),
                    sql`(${followUps.stopReason} is not null or ${followUps.stopRemarks} is not null)`,
                ));
            for (const stopped of stoppedRows) {
                if (stopped.emdId != null) stoppedFollowupIds.add(Number(stopped.emdId));
            }
        }

        // Map rows and apply calculations using helper functions
        const data: BankGuaranteeDashboardRow[] = rows.map((row) => {
            const bgDate = row.bgDate ? new Date(row.bgDate) : null;
            const bgExpiryDate = row.bgExpiryDate ? new Date(row.bgExpiryDate) : null;
            const claimExpiryDate = row.claimExpiryDate ? new Date(row.claimExpiryDate) : null;
            const effectiveClaimDate = claimExpiryDate ?? (row.bgClaim ? new Date(row.bgClaim) : null);
            const effectiveValidityDate = (row.validityDate ? new Date(row.validityDate) : null)
                ?? (row.bgExpiryDateBg ? new Date(row.bgExpiryDateBg) : null);
            const amount = row.amount ? Number(row.amount) : null;

            // Show the real project/tender name whenever one exists; only fall
            // back to "Accounts/Admin" when no name was captured at all.
            const projectLabel = this.resolveProjectLabel(row.projectName, row.tenderName);

            const bgStatusLabel = row.bgStatus === BG_STATUSES.FOLLOWUP_INITIATED
                && stoppedFollowupIds.has(row.id)
                ? 'Followup Stopped'
                : this.statusMap()[row.bgStatus] ?? null;

            // Stage 1 gets a fixed 12h window; once Stage 1 is accepted (action
            // 1) Stage 2 counts down the "BG Needed In" hours. Both are measured
            // from the request creation time.
            const bgNeedsHours = Number.parseInt(String(row.bgNeeds ?? '').replace(/[^0-9]/g, ''), 10);
            const timerHours = row.action === 0
                ? 12
                : row.action === 1
                    && row.bgStatus === BG_STATUSES.ACCOUNTS_FORM_ACCEPTED
                    && Number.isFinite(bgNeedsHours)
                    && bgNeedsHours > 0
                    ? bgNeedsHours
                    : null;
            const elapsedSeconds = Number(row.elapsedSeconds ?? 0);
            const timer: BankGuaranteeDashboardRow['timer'] = timerHours && Number.isFinite(elapsedSeconds)
                ? (() => {
                    const remainingSeconds = Math.floor(timerHours * 60 * 60 - elapsedSeconds);
                    return {
                        remainingSeconds,
                        status: remainingSeconds < 0 ? 'OVERDUE' : 'RUNNING',
                        // Absolute instant, so the client can tick against it.
                        deadline: new Date(Date.now() + remainingSeconds * 1000),
                    };
                })()
                : null;

            return {
                id: row.id,
                requestId: row.requestId,
                bgDate,
                bgNo: row.bgNo,
                beneficiaryName: row.beneficiaryName,
                tenderName: row.tenderName || row.projectName,
                projectLabel,
                tenderNo: row.tenderNo || row.projectNo,
                amount,
                bgExpiryDate,
                bgExpiryDateCoalesced: row.bgExpiryDateBg ? new Date(row.bgExpiryDateBg) : null,
                bgClaimExpiryDate: claimExpiryDate,
                bgClaimPeriod: this.calculateBgClaimPeriod(effectiveValidityDate, effectiveClaimDate),
                bgChargesPaid: this.calculateBgChargesPaid(
                    row.bgChargeDeducted ? Number(row.bgChargeDeducted) : null,
                    row.stampChargesDeducted ? Number(row.stampChargesDeducted) : null,
                    row.sfmsChargesDeducted ? Number(row.sfmsChargesDeducted) : null,
                    row.otherChargesDeducted ? Number(row.otherChargesDeducted) : null
                ),
                bgChargesCalculated: this.calculateBgChargesCalculated(
                    amount,
                    row.form1At ? new Date(row.form1At) : bgDate,
                    effectiveClaimDate,
                    row.stampCharges ? Number(row.stampCharges) : null
                ),
                fdrNo: row.fdrNo,
                fdrValue: row.fdrValue ? Number(row.fdrValue) : null,
                tenderStatus: row.tenderStatusFromTender,
                bidValidity: row.tenderDueDate || row.requestDueDate,
                bgStatus: bgStatusLabel,
                timer,
                expiryStatus: this.calculateExpiryStatus(
                    row.bgExpiryDateBg ? new Date(row.bgExpiryDateBg) : null,
                    claimExpiryDate,
                ),
                expiryDate: effectiveClaimDate,
                isOldEntry: row.requestType === 'Old Entries',
            };
        });

        return wrapPaginatedResponse(data, total, page, limit);
    }

    async getExportData(
        tab?: string,
    ): Promise<{ data: any[] }> {
        const conditions = this.buildDashboardConditions(tab);
        const whereClause = and(...conditions);

        const rows = await this.db
            .select({
                id: paymentInstruments.id,
                requestId: paymentRequests.id,
                bgDate: instrumentBgDetails.bgDate,
                bgNo: instrumentBgDetails.bgNo,
                beneficiaryName: instrumentBgDetails.beneficiaryName,
                tenderId: paymentRequests.tenderId,
                projectId: paymentRequests.projectId,
                tenderDueDate: tenderInfos.dueDate,
                requestDueDate: paymentRequests.dueDate,
                form1At: sql<string | null>`(SELECT MIN(created_at) FROM instrument_status_history WHERE instrument_id = ${paymentInstruments.id} AND to_status IN ('ACCOUNTS_FORM_ACCEPTED', 'ACCOUNTS_FORM_REJECTED'))`,
                projectName: paymentRequests.projectName,
                projectNo: paymentRequests.tenderNo,
                requestType: paymentRequests.type,
                amount: paymentInstruments.amount,
                bgExpiryDate: paymentInstruments.expiryDate,
                claimExpiryDate: instrumentBgDetails.claimExpiryDate,
                validityDate: instrumentBgDetails.validityDate,
                bgClaim: instrumentBgDetails.bgClaim,
                bgExpiryDateBg: sql<string | null>`coalesce(${paymentInstruments.expiryDate}, ${instrumentBgDetails.bgExpiryDate})`,
                stampCharges: instrumentBgDetails.stampCharges,
                sfmsCharges: instrumentBgDetails.sfmsCharges,
                stampChargesDeducted: instrumentBgDetails.stampChargesDeducted,
                sfmsChargesDeducted: instrumentBgDetails.sfmsChargesDeducted,
                otherChargesDeducted: instrumentBgDetails.otherChargesDeducted,
                bgChargeDeducted: instrumentBgDetails.bgChargeDeducted,
                fdrNo: instrumentBgDetails.fdrNo,
                fdrValue: instrumentBgDetails.fdrAmt,
                tenderStatusFromTender: statuses.name,
                bgStatus: paymentInstruments.status,
                bgPurpose: instrumentBgDetails.bgPurpose,
                bgNeeds: instrumentBgDetails.bgNeeds,
                bankName: instrumentBgDetails.bankName,
                issueDate: paymentInstruments.issueDate,
                expiryDate: paymentInstruments.expiryDate,
                payableAt: paymentInstruments.payableAt,
                favouring: paymentInstruments.favouring,
            })
            .from(paymentInstruments)
            .innerJoin(paymentRequests, eq(paymentRequests.id, paymentInstruments.requestId))
            .leftJoin(instrumentBgDetails, eq(instrumentBgDetails.instrumentId, paymentInstruments.id))
            .leftJoin(tenderInfos, and(
                eq(tenderInfos.id, paymentRequests.tenderId),
                ne(paymentRequests.tenderId, 0)
            ))
            .leftJoin(statuses, eq(statuses.id, tenderInfos.status))
            .where(whereClause)
            .orderBy(sql`coalesce(${paymentInstruments.expiryDate}, ${instrumentBgDetails.bgExpiryDate}) DESC NULLS LAST, ${paymentInstruments.createdAt} DESC`);

        const data = rows.map((row) => {
            const bgDate = row.bgDate ? new Date(row.bgDate) : null;
            const bgExpiryDate = row.bgExpiryDate ? new Date(row.bgExpiryDate) : null;
            const claimExpiryDate = row.claimExpiryDate ? new Date(row.claimExpiryDate) : null;
            const effectiveClaimDate = claimExpiryDate ?? (row.bgClaim ? new Date(row.bgClaim) : null);
            const effectiveValidityDate = (row.validityDate ? new Date(row.validityDate) : null)
                ?? (row.bgExpiryDateBg ? new Date(row.bgExpiryDateBg) : null);
            const amount = row.amount ? Number(row.amount) : null;

            const projectLabel = this.resolveProjectLabel(row.projectName, null);

            return {
                id: row.id,
                requestId: row.requestId,
                bgDate,
                bgNo: row.bgNo,
                beneficiaryName: row.beneficiaryName,
                projectName: row.projectName,
                projectLabel,
                projectNo: row.projectNo,
                amount,
                bgExpiryDate,
                bgExpiryDateCoalesced: row.bgExpiryDateBg ? new Date(row.bgExpiryDateBg) : null,
                bgClaimExpiryDate: claimExpiryDate,
                bgClaimPeriod: this.calculateBgClaimPeriod(effectiveValidityDate, effectiveClaimDate),
                bgChargesPaid: this.calculateBgChargesPaid(
                    row.bgChargeDeducted ? Number(row.bgChargeDeducted) : null,
                    row.stampChargesDeducted ? Number(row.stampChargesDeducted) : null,
                    row.sfmsChargesDeducted ? Number(row.sfmsChargesDeducted) : null,
                    row.otherChargesDeducted ? Number(row.otherChargesDeducted) : null
                ),
                bgChargesCalculated: this.calculateBgChargesCalculated(
                    amount,
                    row.form1At ? new Date(row.form1At) : bgDate,
                    effectiveClaimDate,
                    row.stampCharges ? Number(row.stampCharges) : null
                ),
                fdrNo: row.fdrNo,
                fdrValue: row.fdrValue ? Number(row.fdrValue) : null,
                tenderStatus: row.tenderStatusFromTender,
                bidValidity: row.tenderDueDate || row.requestDueDate,
                bgStatus: this.statusMap()[row.bgStatus],
                expiryStatus: this.calculateExpiryStatus(
                    row.bgExpiryDateBg ? new Date(row.bgExpiryDateBg) : null,
                    claimExpiryDate,
                ),
                expiryDate: effectiveValidityDate,
                bgPurpose: row.bgPurpose,
                bgNeeds: row.bgNeeds,
                bankName: row.bankName,
                issueDate: row.issueDate ? new Date(row.issueDate) : null,
                payableAt: row.payableAt,
                favouring: row.favouring,
            };
        });

        return { data };
    }

    async getDashboardCounts(): Promise<BankGuaranteeDashboardCounts> {
        const baseWhere = and(
            eq(paymentInstruments.instrumentType, 'BG'),
            eq(paymentInstruments.isActive, true),
            or(
                eq(instrumentBgDetails.tlApprovalStatus, 'APPROVED'),
                isNull(instrumentBgDetails.tlApprovalStatus),
            ),
        );

        const newRequestsFilter = and(
            inArray(paymentInstruments.action, [0, 1]),
            inArray(paymentInstruments.status, [BG_STATUSES.PENDING, BG_STATUSES.ACCOUNTS_FORM_ACCEPTED]),
        );

        const livePnbFilter = and(
            inArray(paymentInstruments.action, [2, 3, 4, 5, 6, 7]),
            eq(instrumentBgDetails.bankName, 'PNB_6011'),
        );

        const liveBgLimitFilter = and(
            inArray(paymentInstruments.action, [2, 3, 4, 5, 6, 7]),
            eq(instrumentBgDetails.bankName, 'BGLIMIT_0771'),
        );

        const liveSbiFilter = and(
            inArray(paymentInstruments.action, [2, 3, 4, 5, 6, 7]),
            eq(instrumentBgDetails.bankName, 'SBI'),
        );

        const liveYesFilter = and(
            inArray(paymentInstruments.action, [2, 3, 4, 5, 6, 7]),
            inArray(instrumentBgDetails.bankName, ['YESBANK_2011', 'YESBANK_0771']),
        );

        const liveAuFilter = and(
            inArray(paymentInstruments.action, [2, 3, 4, 5, 6, 7]),
            like(instrumentBgDetails.bankName, 'AU_%'),
        );

        const cancelledFilter = inArray(paymentInstruments.action, [8, 9]);

        const rejectedFilter = and(
            inArray(paymentInstruments.action, [1, 2]),
            eq(paymentInstruments.status, BG_STATUSES.ACCOUNTS_FORM_REJECTED),
        );

        const [counts] = await this.db.select({
            newRequests: sql<number>`count(distinct ${paymentInstruments.id}) filter (where ${newRequestsFilter})`,
            livePnb: sql<number>`count(distinct ${paymentInstruments.id}) filter (where ${livePnbFilter})`,
            liveBgLimit: sql<number>`count(distinct ${paymentInstruments.id}) filter (where ${liveBgLimitFilter})`,
            liveSbi: sql<number>`count(distinct ${paymentInstruments.id}) filter (where ${liveSbiFilter})`,
            liveYes: sql<number>`count(distinct ${paymentInstruments.id}) filter (where ${liveYesFilter})`,
            liveAu: sql<number>`count(distinct ${paymentInstruments.id}) filter (where ${liveAuFilter})`,
            cancelled: sql<number>`count(distinct ${paymentInstruments.id}) filter (where ${cancelledFilter})`,
            rejected: sql<number>`count(distinct ${paymentInstruments.id}) filter (where ${rejectedFilter})`,
        })
            .from(paymentInstruments)
            .innerJoin(paymentRequests, eq(paymentRequests.id, paymentInstruments.requestId))
            .leftJoin(
                instrumentBgDetails,
                eq(instrumentBgDetails.instrumentId, paymentInstruments.id),
            )
            .where(baseWhere);

        const newRequests = Number(counts?.newRequests ?? 0);
        const livePnb = Number(counts?.livePnb ?? 0);
        const liveBgLimit = Number(counts?.liveBgLimit ?? 0);
        const liveSbi = Number(counts?.liveSbi ?? 0);
        const liveYes = Number(counts?.liveYes ?? 0);
        const liveAu = Number(counts?.liveAu ?? 0);
        const cancelled = Number(counts?.cancelled ?? 0);
        const rejected = Number(counts?.rejected ?? 0);

        return {
            'new-requests': newRequests,
            'live-pnb': livePnb,
            'live-bg-limit': liveBgLimit,
            'live-sbi': liveSbi,
            'live-yes': liveYes,
            'live-au': liveAu,
            cancelled,
            rejected,
            total: newRequests + livePnb + liveBgLimit + liveSbi + liveYes + liveAu + cancelled + rejected,
        };
    }

    async getDashboardCardStats(): Promise<{
        bankStats: Record<string, {
            count: number;
            percentage: number;
            amount: number;
            fdrAmount10: number;
            fdrAmount15: number;
            fdrAmount100: number;
        }>;
        totalBgCount: number;
        totalBgAmount: number;
    }> {
        const conditions = [
            eq(paymentInstruments.instrumentType, 'BG'),
            eq(paymentInstruments.isActive, true),
            inArray(paymentInstruments.action, [1, 2, 3, 4, 5, 6, 7]),
            or(
                eq(instrumentBgDetails.tlApprovalStatus, 'APPROVED'),
                isNull(instrumentBgDetails.tlApprovalStatus),
            ),
        ];

        const rows = await this.db
            .select({
                bankName: instrumentBgDetails.bankName,
                bgNo: instrumentBgDetails.bgNo,
                amount: paymentInstruments.amount,
                fdrPer: instrumentBgDetails.fdrPer,
                fdrAmt: instrumentBgDetails.fdrAmt,
            })
            .from(paymentInstruments)
            .innerJoin(paymentRequests, eq(paymentRequests.id, paymentInstruments.requestId))
            .leftJoin(instrumentBgDetails, eq(instrumentBgDetails.instrumentId, paymentInstruments.id))
            .where(and(...conditions));

        // Group by bank name
        const groupedByBank: Record<string, typeof rows> = {};
        for (const row of rows) {
            const bankName = row.bankName || 'UNKNOWN';
            if (!groupedByBank[bankName]) {
                groupedByBank[bankName] = [];
            }
            groupedByBank[bankName].push(row);
        }

        // Calculate totals
        const totalBgCount = rows.length;
        const totalBgAmount = rows.reduce((sum, row) => sum + (row.amount ? Number(row.amount) : 0), 0);

        // Calculate stats for each bank
        const bankStats: Record<string, {
            count: number;
            percentage: number;
            amount: number;
            fdrAmount10: number;
            fdrAmount15: number;
            fdrAmount100: number;
        }> = {};

        for (const [bankName, bgs] of Object.entries(groupedByBank)) {
            // Count BGs with bg_no not null
            const bankCount = bgs.filter(bg => bg.bgNo !== null && bg.bgNo !== '').length;

            // 👉 Skip banks with 0 count
            if (bankCount === 0) {
                continue;
            }

            const bankAmount = bgs
                .filter(bg => bg.bgNo !== null && bg.bgNo !== '')
                .reduce((sum, bg) => sum + (bg.amount ? Number(bg.amount) : 0), 0);

            const fdrAmount10 = bgs
                .filter(bg => bg.bgNo && Number(bg.fdrPer) === 10)
                .reduce((sum, bg) => sum + (bg.fdrAmt ? Number(bg.fdrAmt) : 0), 0);

            const fdrAmount15 = bgs
                .filter(bg => bg.bgNo && Number(bg.fdrPer) === 15)
                .reduce((sum, bg) => sum + (bg.fdrAmt ? Number(bg.fdrAmt) : 0), 0);

            const fdrAmount100 = bgs
                .filter(bg => bg.bgNo && Number(bg.fdrPer) === 100)
                .reduce((sum, bg) => sum + (bg.fdrAmt ? Number(bg.fdrAmt) : 0), 0);

            const percentage = totalBgCount > 0 ? (bankCount / totalBgCount) * 100 : 0;

            bankStats[bankName] = {
                count: bankCount,
                percentage,
                amount: bankAmount,
                fdrAmount10,
                fdrAmount15,
                fdrAmount100,
            };
        }

        // 👉 Filter out banks with 0 count
        const filteredBankStats = Object.fromEntries(
            Object.entries(bankStats).filter(([_, stats]) => stats.count > 0)
        );

        return {
            bankStats: filteredBankStats,
            totalBgCount,
            totalBgAmount,
        };
    }

    /**
     * Calculate BG charges calculated with interest
     * Formula: stamp paper (300) + SFMS (590) + interest component
     * Interest: bgValue * (0.01/365) * monthsDifference * 1.18 (GST)
     * Note: Laravel uses diffInMonths which returns integer months, then multiplies by daily rate
     */
    /**
     * Resolve the display label for the "Project Name" column.
     *
     * The request's `project_name` is authoritative whenever it holds a real
     * value; the joined tender name is the fallback. "Accounts/Admin" is only
     * used when no name was captured at all (tender/project id presence is not
     * a reliable signal — most Accounts/Admin rows still carry a real name).
     */
    private resolveProjectLabel(
        projectName: string | null | undefined,
        tenderName: string | null | undefined,
    ): string {
        const isRealName = (value: string | null | undefined) => {
            const trimmed = value?.trim();
            return trimmed && trimmed.toUpperCase() !== 'NA' ? trimmed : null;
        };

        return isRealName(projectName) ?? isRealName(tenderName) ?? 'Accounts/Admin';
    }

    /**
     * Calculate the charges the bank should charge for a BG:
     *   BG value × (0.65% / 365) × quarter-wise days × 1.18 (GST)
     *   + BG stamp paper value captured on the request form
     *   + fixed SFMS charge (590)
     *
     * Days are counted quarter-wise: the quarter containing the issue date
     * contributes the actual days from issue date to quarter end (inclusive),
     * and every later quarter counts as a full quarter. The quarter that
     * contains the claim date is therefore counted in full.
     */
    private calculateBgChargesCalculated(
        bgValue: number | null,
        issueDate: Date | null,
        claimExpiryDate: Date | null,
        bgStampPaperValue: number | null
    ): number | null {
        if (!bgValue || !issueDate || !claimExpiryDate) {
            return null;
        }

        const days = this.countBgQuarterDays(issueDate, claimExpiryDate);
        if (days <= 0) {
            return null;
        }

        const stampPaperValue = bgStampPaperValue ?? 0;
        const sfmsFixedCharges = 590;

        // Interest at 0.65% per annum, plus 18% GST.
        const interestWithGST = bgValue * (0.0065 / 365) * days * 1.18;

        return interestWithGST + stampPaperValue + sfmsFixedCharges;
    }

    /**
     * Count BG charge days quarter-wise.
     * - First quarter: issue date → quarter end (inclusive).
     * - Every later quarter, including the last one: full quarter days.
     */
    private countBgQuarterDays(issueDate: Date, claimDate: Date): number {
        const dayMs = 1000 * 60 * 60 * 24;
        const start = new Date(issueDate);
        start.setHours(0, 0, 0, 0);
        const end = new Date(claimDate);
        end.setHours(0, 0, 0, 0);

        if (end.getTime() <= start.getTime()) {
            return 0;
        }

        let days = 0;
        let quarterStart = new Date(start.getFullYear(), Math.floor(start.getMonth() / 3) * 3, 1);

        while (quarterStart.getTime() <= end.getTime()) {
            const quarterEnd = new Date(quarterStart.getFullYear(), quarterStart.getMonth() + 3, 0);
            const isFirstQuarter = quarterStart.getTime() <= start.getTime()
                && start.getTime() < new Date(quarterStart.getFullYear(), quarterStart.getMonth() + 3, 1).getTime();

            if (isFirstQuarter) {
                const lastDay = end.getTime() <= quarterEnd.getTime() ? end : quarterEnd;
                days += Math.round((lastDay.getTime() - start.getTime()) / dayMs) + 1;
            } else {
                days += Math.round((quarterEnd.getTime() - quarterStart.getTime()) / dayMs) + 1;
            }

            if (end.getTime() <= quarterEnd.getTime()) {
                break;
            }

            quarterStart = new Date(quarterStart.getFullYear(), quarterStart.getMonth() + 3, 1);
        }

        return days;
    }

    /**
     * Calculate BG charges paid (sum of all deducted charges)
     */
    private calculateBgChargesPaid(
        bgChargeDeducted: number | null,
        stampChargesDeducted: number | null,
        sfmsChargesDeducted: number | null,
        otherChargesDeducted: number | null
    ): number | null {
        const total = (bgChargeDeducted ?? 0) +
            (stampChargesDeducted ?? 0) +
            (sfmsChargesDeducted ?? 0) +
            (otherChargesDeducted ?? 0);

        return total > 0 ? total : null;
    }

    /**
     * Calculate expiry status based on current date
     * Returns: "Valid", "Claim Period", "Expired", or "N/A"
     */
    private calculateExpiryStatus(
        bgExpiryDate: Date | null,
        claimExpiryDate: Date | null
    ): string | null {
        if (!bgExpiryDate || !claimExpiryDate) {
            return '-';
        }

        const now = new Date();
        const bgExpiry = new Date(bgExpiryDate);
        const claimExpiry = new Date(claimExpiryDate);

        if (now <= bgExpiry) {
            return 'Valid';
        } else if (now <= claimExpiry) {
            return 'Claim Period';
        } else {
            return 'Expired';
        }
    }

    /**
     * Calculate BG claim period in days
     */
    private calculateBgClaimPeriod(
        validityDate: Date | null,
        claimExpiryDate: Date | null
    ): number | null {
        if (!validityDate || !claimExpiryDate) {
            return null;
        }

        const validity = new Date(validityDate);
        const claimExpiry = new Date(claimExpiryDate);
        const diffTime = claimExpiry.getTime() - validity.getTime();
        const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));

        return diffDays;
    }

    /**
     * Map action string to action number
     */
    private mapActionToNumber(action: string): number {
        const actionMap: Record<string, number> = {
            'accounts-form-1': 1, // Request to Bank
            'accounts-form-2': 2, // After BG Creation
            'accounts-form-3': 3, // FDR Details Captured
            'initiate-followup': 4,
            'request-extension': 5,
            'returned-courier': 6,
            'request-cancellation': 7,
            'bg-cancellation-confirmation': 8,
            'fdr-cancellation-confirmation': 9,
        };
        return actionMap[action] || 1;
    }

    /**
     * Get single file for a field by checking if body field exists
     * Files are processed in order as they appear in the files array
     */
    private getFileForField(
        fieldname: string,
        files: Express.Multer.File[],
        body: any,
        fileIndexTracker: { current: number }
    ): Express.Multer.File | null {
        // Check if body has this field (indicating a file was uploaded)
        if (body[fieldname] !== undefined && files.length > fileIndexTracker.current) {
            const file = files[fileIndexTracker.current];
            fileIndexTracker.current++;
            return file;
        }
        return null;
    }

    /**
     * Get multiple files for a field (like prefilled_signed_bg)
     * Takes remaining files from current index
     */
    private getMultipleFilesForField(
        fieldname: string,
        files: Express.Multer.File[],
        body: any,
        fileIndexTracker: { current: number }
    ): Express.Multer.File[] {
        if (body[fieldname] !== undefined && files.length > fileIndexTracker.current) {
            // For multiple files, take all remaining files
            // This works because prefilled_signed_bg is typically the last file field in accounts-form-1
            const startIndex = fileIndexTracker.current;
            const extractedFiles = files.slice(startIndex);
            fileIndexTracker.current = files.length;
            return extractedFiles;
        }
        return [];
    }

    /**
     * Stored path for a raw multer file, mirroring the FileUploader layout
     * `bi-dashboard/bank-guarantee/<context>/<fileName>` (the web UI uploads
     * through /files/upload, which already returns this shape).
     */
    private bgFileStoredPath(context: string, filename: string): string {
        return `bi-dashboard/bank-guarantee/${context}/${filename}`;
    }

/**
 * Parse a repeatable string field sent from a form as a JSON string.
 * Tolerates a bare string too, and returns null when absent so an omitted field
 * leaves the column alone (an emptied list arrives as "[]" and clears it).
 */
private parseStringArray(v: unknown): string[] | null {
    if (v === undefined || v === null) return null;
    const arr = typeof v === 'string'
        ? (() => { try { return JSON.parse(v); } catch { return [v]; } })()
        : v;
    if (!Array.isArray(arr)) return null;
    return arr.map((x) => String(x).trim()).filter(Boolean);
}

private parseAuthorizationPersons(v: unknown): Array<{ name: string; aadharNo: string }> | null {
    if (v === undefined || v === null) return null;
    let arr: unknown = v;
    if (typeof v === 'string') {
        try {
            arr = JSON.parse(v);
        } catch {
            return null;
        }
    }
    if (!Array.isArray(arr)) return null;
    return arr
        .map((item: any) => ({
            name: String(item?.name ?? '').trim(),
            aadharNo: String(item?.aadharNo ?? item?.aadhar_no ?? '').trim(),
        }))
        .filter((person) => person.name.length > 0);
}

private hasFileValue(v: unknown): boolean {
    return (this.parseStringArray(v)?.length ?? 0) > 0;
}

private isEmptyFileValue(v: unknown): boolean {
    if (Array.isArray(v)) return v.length === 0;
    return typeof v === 'string' && v.trim() === '[]';
}

private readBodyFileValue(body: unknown, field: string): unknown {
    if (body === null || typeof body !== 'object') return undefined;
    return (body as Record<string, unknown>)[field];
}

/**
 * Get file path from body if it's a string (from FileUploader)
 */
    private getFilePathFromBody(fieldname: string, body: any): string | null {
        if (body[fieldname] && typeof body[fieldname] === 'string') {
            return body[fieldname];
        }
        return null;
    }

    /**
     * Update instrument with form data (general edit)
     */
    async update(
        instrumentId: number,
        body: any,
        files: Express.Multer.File[],
        user: any,
    ) {
        // Get instrument
        const [instrument] = await this.db
            .select()
            .from(paymentInstruments)
            .where(eq(paymentInstruments.id, instrumentId))
            .limit(1);

        if (!instrument) {
            throw new NotFoundException(`Instrument ${instrumentId} not found`);
        }

        if (instrument.instrumentType !== 'BG') {
            throw new BadRequestException('Instrument is not a Bank Guarantee');
        }

        // Parse contacts if provided
        let contacts: any[] = [];
        if (body.contacts) {
            try {
                contacts = typeof body.contacts === 'string' ? JSON.parse(body.contacts) : body.contacts;
            } catch (e) {
                this.logger.warn('Failed to parse contacts', e);
            }
        }

        // Track file index for processing files in order
        const fileIndexTracker = { current: 0 };

        // Update payment_instruments
        const updateData: any = {
            updatedAt: new Date(),
        };

        // Common instrument fields (partial list based on what might be edited)
        if (body.amount !== undefined) updateData.amount = body.amount;
        if (body.favouring !== undefined) updateData.favouring = body.favouring;
        if (body.payableAt !== undefined) updateData.payableAt = body.payableAt;
        if (body.issueDate !== undefined) updateData.issueDate = body.issueDate;
        if (body.expiryDate !== undefined) updateData.expiryDate = body.expiryDate;
        if (body.status !== undefined) updateData.status = body.status;
        if (body.action !== undefined) updateData.action = body.action;
        if (body.docketNo !== undefined) updateData.docketNo = body.docketNo;
        if (body.courierAddress !== undefined) updateData.courierAddress = body.courierAddress;
        if (body.courierDeadline !== undefined) updateData.courierDeadline = body.courierDeadline;
        if (body.req_no !== undefined && body.req_no !== null && body.req_no !== '') {
            updateData.reqNo = String(body.req_no);
        }
        if (body.courier_address_json) {
            try {
                updateData.courierAddressJson = typeof body.courier_address_json === 'string'
                    ? JSON.parse(body.courier_address_json)
                    : body.courier_address_json;
            } catch {
                updateData.courierAddressJson = null;
            }
        }

        // Handle files for payment_instruments (if any were uploaded)
        const docketSlipFile = this.getFileForField('docket_slip', files, body, fileIndexTracker);
        if (docketSlipFile) {
            updateData.docketSlip = this.bgFileStoredPath('bg-docket-slip', docketSlipFile.filename);
        } else if (this.isEmptyFileValue(this.readBodyFileValue(body, 'docket_slip'))) {
            updateData.docketSlip = null;
        } else if (body.docket_slip && typeof body.docket_slip === 'string' && !body.docket_slip.includes('[object File]')) {
            updateData.docketSlip = body.docket_slip;
        }

        const coveringLetterFile = this.getFileForField('covering_letter', files, body, fileIndexTracker);
        if (coveringLetterFile) {
            updateData.coveringLetter = this.bgFileStoredPath('bg-stamp-covering-letter', coveringLetterFile.filename);
        } else if (body.covering_letter && typeof body.covering_letter === 'string' && !body.covering_letter.includes('[object File]')) {
            updateData.coveringLetter = body.covering_letter;
        }

        const cancelPdfFile = this.getFileForField('cancel_pdf', files, body, fileIndexTracker);
        if (cancelPdfFile) {
            updateData.cancelPdf = this.bgFileStoredPath('bg-cancell-confirm', cancelPdfFile.filename);
        } else if (body.cancel_pdf && typeof body.cancel_pdf === 'string' && !body.cancel_pdf.includes('[object File]')) {
            updateData.cancelPdf = body.cancel_pdf;
        }

        await this.db
            .update(paymentInstruments)
            .set(updateData)
            .where(eq(paymentInstruments.id, instrumentId));

        // Update instrument_bg_details
        const bgDetailsUpdate: any = {};

        // All possible BG details fields
        const directFields = [
            'bgNo', 'bgDate', 'bgExpiryDate', 'bgClaim',
            'validityDate', 'claimExpiryDate',
            'beneficiaryName', 'beneficiaryAddress', 'bankName',
            'cashMarginPercent', 'fdrMarginPercent',
            'stampCharges', 'sfmsCharges',
            'stampChargesDeducted', 'sfmsChargesDeducted', 'otherChargesDeducted',
            'extendedAmount', 'extendedValidityDate', 'extendedClaimExpiryDate',
            'extendedBankName', 'bgNeeds', 'bgPurpose', 'bgSoftCopy',
            'bgPo', 'bgClientUser', 'bgClientCp', 'bgClientFin',
            'bgBankAcc', 'bgBankIfsc', 'bgBankAccName', 'courierNo',
            'extensionLetter', 'newBgClaim', 'approveBg',
            'fdrAmt', 'fdrPer', 'fdrNo', 'fdrValidity', 'fdrRoi',
            'bankMailIds', 'bankMailIdsCc',
            'bgChargeDeducted', 'newStampChargeDeducted', 'cancelRemark',
            'bgFdrCancelDate', 'bgFdrCancelAmount', 'bgFdrCancelRefNo',
            'bg2Remark', 'reasonReq'
        ];

        directFields.forEach(field => {
            if (body[field] !== undefined) {
                bgDetailsUpdate[field] = body[field] === '' ? null : body[field];
            }
        });

        // Handle file fields for BG details
        const fileFields = [
            { body: 'extension_letter_path', db: 'extensionLetterPath', ctx: 'bg-ext-letter' },
            { body: 'cancellation_letter_path', db: 'cancellationLetterPath', ctx: 'bg-stamp-covering-letter' },
            { body: 'bg_format_te', db: 'bgFormatTe', ctx: 'bg-format-imran' },
            { body: 'bg_format_tl', db: 'bgFormatTl', ctx: 'bg-format-imran' },
            { body: 'sfms_conf', db: 'sfmsConf', ctx: 'bg-sfms-conf' },
            { body: 'fdr_copy', db: 'fdrCopy', ctx: 'bg-fdr-copy' },
            { body: 'stamp_covering_letter', db: 'stampCoveringLetter', ctx: 'bg-stamp-covering-letter' },
            { body: 'cancell_confirm', db: 'cancellConfirm', ctx: 'bg-cancell-confirm' },
        ];

        fileFields.forEach(f => {
            const uploadedFile = this.getFileForField(f.body, files, body, fileIndexTracker);
            if (uploadedFile) {
                bgDetailsUpdate[f.db] = this.bgFileStoredPath(f.ctx, uploadedFile.filename);
            } else if (this.isEmptyFileValue(this.readBodyFileValue(body, f.body))) {
                bgDetailsUpdate[f.db] = null;
            } else if (body[f.body] && typeof body[f.body] === 'string') {
                // If it's a string path, keep it if it's not a dummy marker
                if (!body[f.body].includes('[object File]')) {
                    bgDetailsUpdate[f.db] = body[f.body];
                }
            }
        });

        // Handle prefilledSignedBg separately (it's often JSON or multiple files)
        const prefilledFiles = this.getMultipleFilesForField('prefilled_signed_bg', files, body, fileIndexTracker);
        if (prefilledFiles.length > 0) {
            const filePaths = prefilledFiles.map(f => this.bgFileStoredPath('bg-prefilled-signed', f.filename));
            bgDetailsUpdate.prefilledSignedBg = JSON.stringify(filePaths);
        } else if (body.prefilled_signed_bg && typeof body.prefilled_signed_bg === 'string') {
            if (!body.prefilled_signed_bg.includes('[object File]')) {
                bgDetailsUpdate.prefilledSignedBg = body.prefilled_signed_bg;
            }
        }

        if (Object.keys(bgDetailsUpdate).length > 0) {
            bgDetailsUpdate.updatedAt = new Date();

            const [existingBgDetails] = await this.db
                .select()
                .from(instrumentBgDetails)
                .where(eq(instrumentBgDetails.instrumentId, instrumentId))
                .limit(1);

            if (existingBgDetails) {
                await this.db
                    .update(instrumentBgDetails)
                    .set(bgDetailsUpdate)
                    .where(eq(instrumentBgDetails.instrumentId, instrumentId));
            } else {
                await this.db.insert(instrumentBgDetails).values({
                    instrumentId,
                    ...bgDetailsUpdate,
                    tlApprovalStatus: 'APPROVED',
                    createdAt: new Date(),
                });
            }
        }

        return {
            success: true,
            instrumentId,
        };
    }

    private getBgCourierReadiness = async (instrument: {
        reqNo?: string | null;
        docketNo?: string | null;
        docketSlip?: string | null;
    }): Promise<{ linked: boolean; missing: string[] }> => {
        const reqNo = instrument.reqNo?.trim() || '';
        if (!reqNo) {
            return { linked: false, missing: [] };
        }

        const courierId = Number(reqNo);
        const [courier] = isNaN(courierId)
            ? []
            : await this.db
                .select({
                    courierProvider: couriers.courierProvider,
                    docketNo: couriers.docketNo,
                    docketSlip: couriers.docketSlip,
                })
                .from(couriers)
                .where(eq(couriers.id, courierId))
                .limit(1);

        const provider = courier?.courierProvider?.trim() || '';
        const docketNo = courier?.docketNo?.trim() || instrument.docketNo?.trim() || '';
        const docketSlip = courier?.docketSlip?.trim() || instrument.docketSlip?.trim() || '';

        const missing: string[] = [];
        if (!provider) missing.push('Courier Provider');
        if (!docketNo) missing.push('Docket No.');
        if (!docketSlip) missing.push('Docket Slip');

        return { linked: true, missing };
    };

    private async createBgCourierDispatch(instrument: {
        id: number;
        reqNo?: string | null;
        courierAddressJson?: unknown;
        courierAddress?: string | null;
    }, userId: number): Promise<void> {
        if (instrument.reqNo?.trim()) {
            return;
        }

        let rawJson: any = instrument.courierAddressJson;
        if (typeof rawJson === 'string') {
            try {
                rawJson = JSON.parse(rawJson);
            } catch {
                rawJson = null;
            }
        }
        const json = rawJson !== null && typeof rawJson === 'object' && !Array.isArray(rawJson)
            ? rawJson as Record<string, any>
            : {};

        const org = String(json.org ?? '').trim();
        if (!org) {
            return;
        }

        const toAddr = [
            json.line1,
            json.line2,
            json.city,
            json.state,
        ].filter(Boolean).join(', ') || (instrument.courierAddress ?? '');

        await this.db.transaction(async (tx) => {
            const [row] = await tx
                .insert(couriers)
                .values({
                    userId: userId || 0,
                    toOrg: org,
                    toName: String(json.name ?? '').trim(),
                    toAddr,
                    toPin: String(json.pincode ?? '').trim(),
                    toMobile: String(json.phone ?? '').trim(),
                    empFrom: Number(json.empFrom) || userId || 0,
                    delDate: json.delDate ? new Date(json.delDate) : new Date(),
                    urgency: Number(json.urgency) || 1,
                    courierDocs: Array.isArray(json.docs) ? json.docs : [],
                    status: 0,
                })
                .returning();

            if (!row) {
                return;
            }

            await tx
                .update(paymentInstruments)
                .set({ reqNo: String(row.id), updatedAt: new Date() })
                .where(eq(paymentInstruments.id, instrument.id));
        });
    }

    async getMailPreview(instrumentId: number, body: { stage?: number | string; files?: Record<string, string[]> } = {}) {
        const stage = Number(body.stage);
        if (![1, 2, 3].includes(stage)) {
            throw new BadRequestException('mail-preview stage must be 1, 2 or 3');
        }
        return this.paymentRequestsNotificationService.getBgMailPreview(instrumentId, stage, body.files ?? {});
    }

    async generatePrefilledFormat(instrumentId: number, fdrNo?: string) {
        return this.paymentRequestsNotificationService.generateBgPrefilledApplication(instrumentId, fdrNo);
    }

    async generateCoveringLetter(
        instrumentId: number,
        overrides: { bgNo?: string; bgDate?: string } = {},
    ) {
        return this.paymentRequestsNotificationService.generateBgCoveringLetter(instrumentId, overrides);
    }

    async generateAuthorizationLetter(
        instrumentId: number,
        persons?: Array<{ name: string; aadharNo: string }>,
    ) {
        return this.paymentRequestsNotificationService.generateBgAuthorizationLetter(instrumentId, persons);
    }

    private async syncBgFdrInstrument(instrumentId: number, user: any): Promise<void> {
        const [bg] = await this.db
            .select({
                requestId: paymentInstruments.requestId,
                amount: paymentInstruments.amount,
                bgNo: instrumentBgDetails.bgNo,
                beneficiaryName: instrumentBgDetails.beneficiaryName,
                fdrNo: instrumentBgDetails.fdrNo,
                fdrValidity: instrumentBgDetails.fdrValidity,
                fdrRoi: instrumentBgDetails.fdrRoi,
                fdrPer: instrumentBgDetails.fdrPer,
                fdrAmt: instrumentBgDetails.fdrAmt,
                fdrCopy: instrumentBgDetails.fdrCopy,
            })
            .from(paymentInstruments)
            .leftJoin(instrumentBgDetails, eq(instrumentBgDetails.instrumentId, paymentInstruments.id))
            .where(eq(paymentInstruments.id, instrumentId))
            .limit(1);

        if (!bg || !bg.fdrNo?.trim()) {
            return;
        }

        const fdrNo = bg.fdrNo.trim();
        const fdrAmount = bg.fdrAmt != null ? bg.fdrAmt : bg.amount;
        const userId = Number(user?.id ?? user?.sub ?? 0);

        await this.db.transaction(async (tx) => {
            const [sameRequest] = await tx
                .select({ id: paymentInstruments.id })
                .from(paymentInstruments)
                .where(and(
                    eq(paymentInstruments.requestId, bg.requestId),
                    eq(paymentInstruments.instrumentType, 'FDR'),
                ))
                .limit(1);

            let existing = sameRequest;
            if (!existing) {
                const [sameNumber] = await tx
                    .select({ id: paymentInstruments.id })
                    .from(paymentInstruments)
                    .innerJoin(instrumentFdrDetails, eq(instrumentFdrDetails.instrumentId, paymentInstruments.id))
                    .where(and(
                        eq(paymentInstruments.instrumentType, 'FDR'),
                        eq(instrumentFdrDetails.fdrNo, fdrNo),
                    ))
                    .limit(1);
                existing = sameNumber;
            }

            if (existing) {
                await tx
                    .update(paymentInstruments)
                    .set({
                        amount: fdrAmount != null ? String(fdrAmount) : '0',
                        favouring: bg.beneficiaryName ?? null,
                        expiryDate: bg.fdrValidity ?? null,
                        updatedAt: new Date(),
                    })
                    .where(eq(paymentInstruments.id, existing.id));

                await tx
                    .update(instrumentFdrDetails)
                    .set({
                        fdrNo: fdrNo,
                        fdrValidity: bg.fdrValidity ?? null,
                        roi: bg.fdrRoi ?? null,
                        marginPercent: bg.fdrPer ?? null,
                        fdrCopy: bg.fdrCopy ?? null,
                        updatedAt: new Date(),
                    })
                    .where(eq(instrumentFdrDetails.instrumentId, existing.id));
                return;
            }

            const [fdrInstrument] = await tx
                .insert(paymentInstruments)
                .values({
                    requestId: bg.requestId,
                    instrumentType: 'FDR',
                    amount: fdrAmount != null ? String(fdrAmount) : '0',
                    favouring: bg.beneficiaryName ?? null,
                    expiryDate: bg.fdrValidity ?? null,
                    status: FDR_STATUSES.ACCOUNTS_FORM_ACCEPTED,
                    action: 1,
                    isActive: true,
                })
                .returning();

            await tx
                .insert(instrumentFdrDetails)
                .values({
                    instrumentId: fdrInstrument.id,
                    fdrNo: fdrNo,
                    fdrValidity: bg.fdrValidity ?? null,
                    roi: bg.fdrRoi ?? null,
                    marginPercent: bg.fdrPer ?? null,
                    fdrPurpose: 'BANK_GUARANTEE',
                    fdrCopy: bg.fdrCopy ?? null,
                    fdrRemark: `Auto-created from BG ${bg.bgNo || bg.requestId}`,
                });

            await tx
                .insert(instrumentStatusHistory)
                .values({
                    instrumentId: fdrInstrument.id,
                    fromStatus: 'PENDING',
                    toStatus: FDR_STATUSES.ACCOUNTS_FORM_ACCEPTED,
                    fromAction: 0,
                    toAction: 1,
                    fromStage: 0,
                    toStage: 0,
                    formData: { source: 'BG', bgInstrumentId: instrumentId },
                    changedBy: userId,
                    changedByName: user?.name ?? '',
                    changedByRole: String(user?.roleId ?? 0),
                    ipAddress: '',
                    userAgent: '',
                });
        });
    }

    private async cancelBgFdrInstrument(
        instrumentId: number,
        user: any,
        details?: { date?: string | null; amount?: string | number | null; referenceNo?: string | null },
    ): Promise<void> {
        const [bg] = await this.db
            .select({ requestId: paymentInstruments.requestId })
            .from(paymentInstruments)
            .where(eq(paymentInstruments.id, instrumentId))
            .limit(1);

        if (!bg) {
            return;
        }

        const [fdr] = await this.db
            .select({
                id: paymentInstruments.id,
                status: paymentInstruments.status,
                action: paymentInstruments.action,
                legacyData: paymentInstruments.legacyData,
            })
            .from(paymentInstruments)
            .where(and(
                eq(paymentInstruments.requestId, bg.requestId),
                eq(paymentInstruments.instrumentType, 'FDR'),
            ))
            .limit(1);

        if (!fdr || fdr.status === FDR_STATUSES.CANCELLED) {
            return;
        }

        const cancelledDate = details?.date || new Date().toISOString().split('T')[0];
        const legacyData: Record<string, any> = {
            ...((fdr.legacyData as Record<string, any> | null) ?? {}),
            fdr_cancellation_date: details?.date ?? cancelledDate,
            fdr_cancellation_amount: details?.amount ?? null,
            fdr_cancellation_reference_no: details?.referenceNo ?? null,
        };
        const userId = Number(user?.id ?? user?.sub ?? 0);

        await this.db.transaction(async (tx) => {
            await tx
                .update(paymentInstruments)
                .set({
                    status: FDR_STATUSES.CANCELLED,
                    action: 7,
                    cancelledDate,
                    amountCredited: details?.amount != null ? String(details.amount) : null,
                    legacyData,
                    updatedAt: new Date(),
                })
                .where(eq(paymentInstruments.id, fdr.id));

            await tx
                .insert(instrumentStatusHistory)
                .values({
                    instrumentId: fdr.id,
                    fromStatus: fdr.status,
                    toStatus: FDR_STATUSES.CANCELLED,
                    fromAction: fdr.action ?? 0,
                    toAction: 7,
                    fromStage: 0,
                    toStage: 0,
                    formData: { source: 'BG', bgInstrumentId: instrumentId },
                    changedBy: userId,
                    changedByName: user?.name ?? '',
                    changedByRole: String(user?.roleId ?? 0),
                    ipAddress: '',
                    userAgent: '',
                });
        });
    }

    async updateAction(
        instrumentId: number,
        body: any,
        files: Express.Multer.File[],
        user: any,
    ) {
        // Get instrument
        const [instrument] = await this.db
            .select()
            .from(paymentInstruments)
            .where(eq(paymentInstruments.id, instrumentId))
            .limit(1);

        if (!instrument) {
            throw new NotFoundException(`Instrument ${instrumentId} not found`);
        }

        if (instrument.instrumentType !== 'BG') {
            throw new BadRequestException('Instrument is not a Bank Guarantee');
        }

        if (body.action === 'accounts-form-3') {
            const courierReadiness = await this.getBgCourierReadiness(instrument);
            if (courierReadiness.linked && courierReadiness.missing.length > 0) {
                throw new BadRequestException(
                    `Courier details are incomplete for courier request ${instrument.reqNo}: ${courierReadiness.missing.join(', ')}. Update the courier request before submitting stage 3.`,
                );
            }
        }

        // Map action string to number
        const actionNumber = this.mapActionToNumber(body.action);
        const fromStatus = instrument.status;
        const fromAction = instrument.action ?? 0;
        const toAction = actionNumber;

        // Parse contacts if provided
        let contacts: any[] = [];
        if (body.contacts) {
            try {
                contacts = typeof body.contacts === 'string' ? JSON.parse(body.contacts) : body.contacts;
            } catch (e) {
                this.logger.warn('Failed to parse contacts', e);
            }
        }

        // Track file index for processing files in order
        const fileIndexTracker = { current: 0 };

        // Update payment_instruments
        const updateData: any = {
            action: actionNumber,
            updatedAt: new Date(),
        };

        // Update status based on action
        let nextStatus: string | undefined;
        if (body.action === 'accounts-form-1') {
            if (body.bg_req === 'Accepted') {
                nextStatus = 'ACCOUNTS_FORM_ACCEPTED';
            } else if (body.bg_req === 'Rejected') {
                nextStatus = 'ACCOUNTS_FORM_REJECTED';
                updateData.rejectionReason = body.reason_req || null;
            }
        } else if (body.action === 'accounts-form-2') {
            nextStatus = 'BG_CREATED';
        } else if (body.action === 'accounts-form-3') {
            nextStatus = 'FDR_DETAILS_CAPTURED';
        } else if (body.action === 'initiate-followup') {
            nextStatus = 'FOLLOWUP_INITIATED';
        } else if (body.action === 'request-extension') {
            nextStatus = 'EXTENSION_REQUESTED';
        } else if (body.action === 'returned-courier') {
            nextStatus = BG_STATUSES.RETURN_VIA_COURIER;
            const docketSlipFile = this.getFileForField('docket_slip', files, body, fileIndexTracker);
            const docketSlipPath = this.getFilePathFromBody('docket_slip', body);
            if (docketSlipFile) {
                updateData.docketSlip = this.bgFileStoredPath('bg-docket-slip', docketSlipFile.filename);
            } else if (docketSlipPath) {
                updateData.docketSlip = docketSlipPath;
            }
        } else if (body.action === 'request-cancellation') {
            nextStatus = 'CANCELLATION_REQUESTED';
            const coveringLetterFile = this.getFileForField('stamp_covering_letter', files, body, fileIndexTracker);
            const coveringLetterPath = this.getFilePathFromBody('stamp_covering_letter', body);
            if (coveringLetterFile) {
                updateData.coveringLetter = this.bgFileStoredPath('bg-stamp-covering-letter', coveringLetterFile.filename);
            } else if (coveringLetterPath) {
                updateData.coveringLetter = coveringLetterPath;
            }
        } else if (body.action === 'bg-cancellation-confirmation') {
            nextStatus = BG_STATUSES.BG_CANCELLATION_CONFIRMED;
            const cancellConfirmFile = this.getFileForField('cancell_confirm', files, body, fileIndexTracker);
            const cancellConfirmPath = this.getFilePathFromBody('cancell_confirm', body);
            if (cancellConfirmFile) {
                updateData.cancelPdf = this.bgFileStoredPath('bg-cancell-confirm', cancellConfirmFile.filename);
            } else if (cancellConfirmPath) {
                updateData.cancelPdf = cancellConfirmPath;
            }
        } else if (body.action === 'fdr-cancellation-confirmation') {
            nextStatus = BG_STATUSES.FDR_CANCELLED_CONFIRMED;
        }

        const toStatus = nextStatus ?? fromStatus;
        if (nextStatus) updateData.status = nextStatus;

        await this.db
            .update(paymentInstruments)
            .set(updateData)
            .where(eq(paymentInstruments.id, instrumentId));

        // Update instrument_bg_details
        const bgDetailsUpdate: any = {};

        if (body.action === 'accounts-form-1') {
            if (body.approve_bg) bgDetailsUpdate.approveBg = body.approve_bg;

            if (body.bg_req === 'Rejected' && body.reason_req) {
                bgDetailsUpdate.reasonReq = body.reason_req;
                // Send BG rejection email to Tender Executive
                try {
                    await this.paymentRequestsNotificationService.sendBgRejectedEmail(instrumentId);
                } catch (error) {
                    this.logger.error(`BG rejection email failed for instrument ${instrumentId}:`, error);
                }
            }

            if (body.bg_req === 'Accepted') {
                nextStatus = 'ACCOUNTS_FORM_ACCEPTED';
            } else if (body.bg_req === 'Rejected') {
                nextStatus = 'ACCOUNTS_FORM_REJECTED';
            }

            // FDR % agreed at approval time. Accounts Form 1 and Form 3 share the
            // single `fdr_per` column, so a later Form 3 submission overwrites
            // the value captured here.
            if (body.bg_approved_fdr_per) {
                bgDetailsUpdate.fdrPer = Number(body.bg_approved_fdr_per);
            }

            // Bank mail ids / CC -- capture only for now; nothing reads these yet.
            const mailIds = this.parseStringArray(body.bank_mail_ids);
            if (mailIds !== null) bgDetailsUpdate.bankMailIds = mailIds;
            const mailIdsCc = this.parseStringArray(body.bank_mail_ids_cc);
            if (mailIdsCc !== null) bgDetailsUpdate.bankMailIdsCc = mailIdsCc;

            const authorizationPersons = this.parseAuthorizationPersons(body.authorization_persons);
            if (authorizationPersons !== null) bgDetailsUpdate.authorizationPersons = authorizationPersons;

            // FDR details are captured up-front in Form 1 as well. They share the
            // same columns as Accounts Form 3, so a later Form 3 submission
            // refines/overwrites these values.
            if (body.fdr_no) bgDetailsUpdate.fdrNo = body.fdr_no;
            if (body.fdr_validity) bgDetailsUpdate.fdrValidity = body.fdr_validity;
            if (body.fdr_roi) bgDetailsUpdate.fdrRoi = body.fdr_roi;
            if (body.fdr_amt !== undefined && body.fdr_amt !== null && body.fdr_amt !== '') {
                bgDetailsUpdate.fdrAmt = body.fdr_amt;
            }

            const fdrCopyFile = this.getFileForField('fdr_copy', files, body, fileIndexTracker);
            const fdrCopyPath = this.getFilePathFromBody('fdr_copy', body);
            if (fdrCopyFile) {
                bgDetailsUpdate.fdrCopy = this.bgFileStoredPath('bg-fdr-copy', fdrCopyFile.filename);
            } else if (fdrCopyPath) {
                bgDetailsUpdate.fdrCopy = fdrCopyPath;
            }

            // Handle bg_format_imran file (single file)
            const bgFormatImranFile = this.getFileForField('bg_format_imran', files, body, fileIndexTracker);
            const bgFormatImranPath = this.getFilePathFromBody('bg_format_imran', body);
            if (bgFormatImranFile) {
                bgDetailsUpdate.bgFormatTe = this.bgFileStoredPath('bg-format-imran', bgFormatImranFile.filename);
            } else if (bgFormatImranPath) {
                bgDetailsUpdate.bgFormatTe = bgFormatImranPath;
            }

            // Handle prefilled_signed_bg files (multiple files)
            const prefilledFiles = this.getMultipleFilesForField('prefilled_signed_bg', files, body, fileIndexTracker);
            const prefilledPath = this.getFilePathFromBody('prefilled_signed_bg', body);
            if (prefilledFiles.length > 0) {
                const filePaths = prefilledFiles.map(f => this.bgFileStoredPath('bg-prefilled-signed', f.filename));
                bgDetailsUpdate.prefilledSignedBg = JSON.stringify(filePaths);
            } else if (prefilledPath) {
                // If it's a string path (from FileUploader), parse it if it's JSON array or use as single path
                try {
                    const parsed = JSON.parse(prefilledPath);
                    if (Array.isArray(parsed)) {
                        bgDetailsUpdate.prefilledSignedBg = JSON.stringify(parsed);
                    } else {
                        bgDetailsUpdate.prefilledSignedBg = JSON.stringify([prefilledPath]);
                    }
                } catch {
                    bgDetailsUpdate.prefilledSignedBg = JSON.stringify([prefilledPath]);
                }
            }
        } else if (body.action === 'accounts-form-2') {
            if (body.bg_no) bgDetailsUpdate.bgNo = body.bg_no;
            if (body.bg_date) bgDetailsUpdate.bgDate = body.bg_date;
            if (body.bg_validity) bgDetailsUpdate.validityDate = body.bg_validity;
            if (body.bg_claim_period) bgDetailsUpdate.claimExpiryDate = body.bg_claim_period;
            if (body.bg2_remark) bgDetailsUpdate.bg2Remark = body.bg2_remark;

            // The issued BG document uploaded with the form.
            const bgUploadFile = this.getFileForField('bg_upload', files, body, fileIndexTracker);
            const bgUploadPath = this.getFilePathFromBody('bg_upload', body);
            if (bgUploadFile) {
                bgDetailsUpdate.bgUpload = this.bgFileStoredPath('bg-upload', bgUploadFile.filename);
            } else if (bgUploadPath) {
                bgDetailsUpdate.bgUpload = bgUploadPath;
            }

            // The signed covering letter received back from the bank/client.
            const signedCoveringFile = this.getFileForField('bg_signed_covering_letter', files, body, fileIndexTracker);
            const signedCoveringPath = this.getFilePathFromBody('bg_signed_covering_letter', body);
            if (signedCoveringFile) {
                bgDetailsUpdate.bgSignedCoveringLetter = this.bgFileStoredPath('bg-signed-covering-letter', signedCoveringFile.filename);
            } else if (signedCoveringPath) {
                bgDetailsUpdate.bgSignedCoveringLetter = signedCoveringPath;
            }
        } else if (body.action === 'accounts-form-3') {
            if (body.fdr_no) bgDetailsUpdate.fdrNo = body.fdr_no;
            if (body.fdr_amt) bgDetailsUpdate.fdrAmt = body.fdr_amt;
            if (body.fdr_per) bgDetailsUpdate.fdrPer = body.fdr_per;
            if (body.fdr_validity) bgDetailsUpdate.fdrValidity = body.fdr_validity;
            if (body.fdr_roi) bgDetailsUpdate.fdrRoi = body.fdr_roi;
            if (body.bg_charge_deducted) bgDetailsUpdate.bgChargeDeducted = body.bg_charge_deducted;
            if (body.sfms_charge_deducted) bgDetailsUpdate.sfmsChargesDeducted = body.sfms_charge_deducted;
            if (body.stamp_charge_deducted) bgDetailsUpdate.stampChargesDeducted = body.stamp_charge_deducted;
            if (body.other_charge_deducted) bgDetailsUpdate.otherChargesDeducted = body.other_charge_deducted;

            // Handle sfms_conf file
            const sfmsConfFile = this.getFileForField('sfms_conf', files, body, fileIndexTracker);
            const sfmsConfPath = this.getFilePathFromBody('sfms_conf', body);
            if (sfmsConfFile) {
                bgDetailsUpdate.sfmsConf = this.bgFileStoredPath('bg-sfms-conf', sfmsConfFile.filename);
            } else if (sfmsConfPath) {
                bgDetailsUpdate.sfmsConf = sfmsConfPath;
            }

            // Handle fdr_copy file
            const fdrCopyFile = this.getFileForField('fdr_copy', files, body, fileIndexTracker);
            const fdrCopyPath = this.getFilePathFromBody('fdr_copy', body);
            if (fdrCopyFile) {
                bgDetailsUpdate.fdrCopy = this.bgFileStoredPath('bg-fdr-copy', fdrCopyFile.filename);
            } else if (fdrCopyPath) {
                bgDetailsUpdate.fdrCopy = fdrCopyPath;
            }
        } else if (body.action === 'request-extension') {
            // Handle modification fields only if modification_required is 'Yes'
            if (body.modification_required === 'Yes') {
                if (body.new_bg_amt) bgDetailsUpdate.extendedAmount = body.new_bg_amt;
                if (body.new_bg_expiry) bgDetailsUpdate.extendedValidityDate = body.new_bg_expiry;
                if (body.new_bg_claim) bgDetailsUpdate.extendedClaimExpiryDate = body.new_bg_claim;
                if (body.new_bg_bank_name) bgDetailsUpdate.extendedBankName = body.new_bg_bank_name;
                if (body.new_stamp_charge_deducted) bgDetailsUpdate.newStampChargeDeducted = body.new_stamp_charge_deducted;
            }

            // Handle extension letter file
            const extLetterFile = this.getFileForField('ext_letter', files, body, fileIndexTracker);
            const extLetterPath = this.getFilePathFromBody('ext_letter', body);
            if (extLetterFile) {
                bgDetailsUpdate.extensionLetterPath = this.bgFileStoredPath('bg-ext-letter', extLetterFile.filename);
            } else if (extLetterPath) {
                bgDetailsUpdate.extensionLetterPath = extLetterPath;
            }
        } else if (body.action === 'returned-courier') {
            if (body.docket_no) bgDetailsUpdate.courierNo = body.docket_no;
            // Note: docket_slip file is already handled in updateData section (paymentInstruments.docketSlip)
        } else if (body.action === 'request-cancellation') {
            if (body.cancel_remark) bgDetailsUpdate.cancelRemark = body.cancel_remark;
            const coveringLetterFile = this.getFileForField('stamp_covering_letter', files, body, fileIndexTracker);
            const coveringLetterPath = this.getFilePathFromBody('stamp_covering_letter', body);
            if (coveringLetterFile) {
                bgDetailsUpdate.stampCoveringLetter = this.bgFileStoredPath('bg-stamp-covering-letter', coveringLetterFile.filename);
            } else if (coveringLetterPath) {
                bgDetailsUpdate.stampCoveringLetter = coveringLetterPath;
            }
        } else if (body.action === 'bg-cancellation-confirmation') {
            const cancellConfirmFile = this.getFileForField('cancell_confirm', files, body, fileIndexTracker);
            const cancellConfirmPath = this.getFilePathFromBody('cancell_confirm', body);
            if (cancellConfirmFile) {
                bgDetailsUpdate.cancellConfirm = this.bgFileStoredPath('bg-cancell-confirm', cancellConfirmFile.filename);
            } else if (cancellConfirmPath) {
                bgDetailsUpdate.cancellConfirm = cancellConfirmPath;
            }
        } else if (body.action === 'fdr-cancellation-confirmation') {
            if (body.bg_fdr_cancel_date) bgDetailsUpdate.bgFdrCancelDate = body.bg_fdr_cancel_date;
            if (body.bg_fdr_cancel_amount) bgDetailsUpdate.bgFdrCancelAmount = body.bg_fdr_cancel_amount;
            if (body.bg_fdr_cancel_ref_no) bgDetailsUpdate.bgFdrCancelRefNo = body.bg_fdr_cancel_ref_no;
        }

        // Ensure bgDetails record exists before updating
        if (Object.keys(bgDetailsUpdate).length > 0) {
            bgDetailsUpdate.updatedAt = new Date();

            // Check if bgDetails record exists
            const [existingBgDetails] = await this.db
                .select()
                .from(instrumentBgDetails)
                .where(eq(instrumentBgDetails.instrumentId, instrumentId))
                .limit(1);

            if (existingBgDetails) {
                await this.db
                    .update(instrumentBgDetails)
                    .set(bgDetailsUpdate)
                    .where(eq(instrumentBgDetails.instrumentId, instrumentId));
            } else {
                // Create new bgDetails record
                await this.db.insert(instrumentBgDetails).values({
                    instrumentId,
                    ...bgDetailsUpdate,
                    tlApprovalStatus: 'APPROVED',
                    createdAt: new Date(),
                });
            }
        }

        if ((body.action === 'accounts-form-1' && body.bg_req === 'Accepted') || body.action === 'accounts-form-3') {
            try {
                await this.syncBgFdrInstrument(instrumentId, user);
            } catch (error) {
                this.logger.error(`BG FDR sync failed for instrument ${instrumentId}:`, error);
            }
        }

        if (body.action === 'fdr-cancellation-confirmation') {
            try {
                await this.cancelBgFdrInstrument(instrumentId, user, {
                    date: body.bg_fdr_cancel_date ?? null,
                    amount: body.bg_fdr_cancel_amount ?? null,
                    referenceNo: body.bg_fdr_cancel_ref_no ?? null,
                });
            } catch (error) {
                this.logger.error(`BG FDR cancellation sync failed for instrument ${instrumentId}:`, error);
            }
        }

        if (body.action === 'bg-cancellation-confirmation') {
            try {
                await this.cancelBgFdrInstrument(instrumentId, user);
            } catch (error) {
                this.logger.error(`BG FDR cancellation sync failed for instrument ${instrumentId}:`, error);
            }
        }

        if (body.action === 'accounts-form-1' && body.bg_req === 'Accepted') {
            this.paymentRequestsNotificationService
                .sendBgBankRequestEmail(instrumentId)
                .catch((error) =>
                    this.logger.error(`BG bank request email failed for instrument ${instrumentId}:`, error),
                );
            await this.createBgMakerRequests(instrumentId, user?.id ?? user?.sub);
            void this.operationNotification.notifyBgAccountsApproved(instrumentId, {
                actorName: user?.name ?? null,
            });
        }

        if (body.action === 'accounts-form-1' && body.bg_req === 'Rejected') {
            void this.operationNotification.notifyBgAccountsRejected(instrumentId, {
                actorName: user?.name ?? null,
                remarks: body.reason_req || null,
            });
        }

        if (body.action === 'accounts-form-2') {
            await this.createBgCourierDispatch(instrument, user?.id ?? user?.sub ?? 0);
            this.paymentRequestsNotificationService
                .sendBgCreatedCourieredEmail(instrumentId)
                .catch((error) =>
                    this.logger.error(`BG creation couriered email failed for instrument ${instrumentId}:`, error),
                );
        }

        // NEW: Send BG submitted email to client department after Form 3 data is persisted
        if (body.action === 'accounts-form-3') {
            this.paymentRequestsNotificationService
                .sendBgSubmittedEmail(instrumentId)
                .catch((error) =>
                    this.logger.error(`BG submitted email failed for instrument ${instrumentId}:`, error),
                );
        }

        // initiate-followup: no immediate email here. The follow-up is persisted below
        // via FollowUpService.create(), and the follow-up module handles all mail
        // (assigned mail on create + scheduled reminder mails using its followup templates).

        // NEW: Send BG cancellation request email to the bank after request-cancellation data is persisted
        if (body.action === 'request-cancellation') {
            this.paymentRequestsNotificationService
                .sendBgCancellationRequestEmail(instrumentId)
                .catch((error) =>
                    this.logger.error(`BG cancellation request email failed for instrument ${instrumentId}:`, error),
                );
        }

        // NEW: Send BG extension/modification request email to the bank after request-extension data is persisted
        if (body.action === 'request-extension') {
            this.paymentRequestsNotificationService
                .sendBgExtensionRequestEmail(instrumentId)
                .catch((error) =>
                    this.logger.error(`BG extension request email failed for instrument ${instrumentId}:`, error),
                );
        }

        try {
            await this.db.insert(instrumentStatusHistory).values({
                instrumentId,
                fromStatus,
                toStatus,
                fromAction,
                toAction,
                fromStage: 0,
                toStage: 0,
                formData: body,
                remarks: null,
                rejectionReason: body.action === 'accounts-form-1' && body.bg_req === 'Rejected'
                    ? body.reason_req || null
                    : null,
                isResubmission: false,
                previousInstrumentId: null,
                changedBy: user?.id ?? user?.sub ?? 0,
                changedByName: user?.name ?? '',
                changedByRole: String(user?.roleId ?? 0),
                ipAddress: '',
                userAgent: '',
            });
        } catch (error) {
            this.logger.warn(`Status history write failed for BG instrument ${instrumentId}: ${error}`);
        }

        if (body.action === 'initiate-followup') {
            try {
                const mappedContacts = contacts
                    .filter((c: any) => c?.name && String(c.name).trim().length > 0)
                    .map((c: any) => ({
                        name: String(c.name).trim(),
                        email: c.email || null,
                        phone: c.phone || null,
                        org: body.organisation_name || null,
                    }));

                if (mappedContacts.length === 0) {
                    throw new BadRequestException('At least one contact with a name is required');
                }

                const followUpDto: CreateFollowUpDto = {
                    emdId: instrumentId,
                    area: body.area || 'Accounts',
                    partyName: body.organisation_name || 'Unknown',
                    followupFor: 'Bank Guarantee',
                    amount: instrument.amount ? Number(instrument.amount) : 0,
                    contacts: mappedContacts,
                    frequency: body.frequency ? Number(body.frequency) : 1,
                    startFrom: body.followup_start_date || undefined,
                    stopReason: body.stop_reason ? Number(body.stop_reason) : null,
                    proofText: body.proof_text || null,
                    proofImagePath: body.proof_image || null,
                    stopRemarks: body.stop_remarks || null,
                    details: body.emailBody || null,
                    attachments: this.parseStringArray(body.attachments) ?? [],
                    assignedToId: null,
                    createdById: null,
                    followUpHistory: [],
                };

                await this.followUpService.create(followUpDto, user?.id || user?.sub);
            } catch (error) {
                this.logger.warn(`Follow-up creation failed for BG instrument ${instrumentId}: ${error}`);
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
     * Auto-create the BG maker requests when Accounts Form 1 is accepted.
     *
     * Source account category:
     *   - Project dashboard (projectId > 0) -> AU_8316
     *   - EMD / tender (tenderId > 0)       -> AU_9589
     *   - Accounts / Admin                  -> AU_5190
     *
     * Makers created (in order):
     *   1. BANK_TRANSFER: source -> AU_5242 beneficiary, amount = FDR value (fdr_amt)
     *   2. PORTAL:        AU_5242 -> fixed deposit portal link, amount = FDR value
     *   3. BANK_TRANSFER: source -> AU_5242 beneficiary, amount = calculated BG charges
     *
     * The created maker ids are stored comma-separated in
     * payment_instruments.maker_request_id (e.g. "9,56,16"). Idempotent: skipped
     * when the instrument already has a maker request linked. On partial
     * failure any makers created in this run are removed.
     */
    private async createBgMakerRequests(instrumentId: number, requestedBy?: number): Promise<void> {
        const createdIds: number[] = [];
        const FDR_PORTAL_LINK = 'https://cib.au.bank.in/iCashProGUI/#/paypro/master/fixeddeposit/initiate';
        try {
            const [instrument] = await this.db
                .select({
                    id: paymentInstruments.id,
                    makerRequestId: paymentInstruments.makerRequestId,
                    amount: paymentInstruments.amount,
                    requestId: paymentRequests.id,
                    projectId: paymentRequests.projectId,
                    tenderId: paymentRequests.tenderId,
                })
                .from(paymentInstruments)
                .innerJoin(paymentRequests, eq(paymentRequests.id, paymentInstruments.requestId))
                .where(eq(paymentInstruments.id, instrumentId))
                .limit(1);

            if (!instrument || (instrument.makerRequestId && instrument.makerRequestId.trim() !== '')) {
                return;
            }

            if (!requestedBy) {
                this.logger.warn(
                    `BG maker requests skipped for instrument ${instrumentId}: requestedBy missing`,
                );
                return;
            }

            const [bgDetails] = await this.db
                .select({
                    bgClaim: instrumentBgDetails.bgClaim,
                    stampCharges: instrumentBgDetails.stampCharges,
                    fdrAmt: instrumentBgDetails.fdrAmt,
                })
                .from(instrumentBgDetails)
                .where(eq(instrumentBgDetails.instrumentId, instrumentId))
                .limit(1);

            const [beneficiary] = await this.db
                .select()
                .from(beneficiaries)
                .where(eq(beneficiaries.accountNumber, '2502245699295242'))
                .limit(1);

            const isProject = Number(instrument.projectId) > 0;
            const isEmd = !isProject && Number(instrument.tenderId) > 0;
            const sourceCategory = isProject ? 'AU_8316' : isEmd ? 'AU_9589' : 'AU_5190';

            const fdrValue = bgDetails?.fdrAmt != null ? Number(bgDetails.fdrAmt) : 0;
            const hasFdrValue = Number.isFinite(fdrValue) && fdrValue > 0;

            const bgValue = Number(instrument.amount) || 0;
            const claimDate = bgDetails?.bgClaim ? new Date(bgDetails.bgClaim) : null;
            const days = claimDate ? this.countBgQuarterDays(new Date(), claimDate) : 0;
            const interestWithGST = bgValue > 0 && days > 0 ? bgValue * (0.0065 / 365) * days * 1.18 : 0;
            const stampPaperValue = bgDetails?.stampCharges != null ? Number(bgDetails.stampCharges) : 0;
            const sfmsFixedCharges = 590;
            const bankCharges = interestWithGST + stampPaperValue + sfmsFixedCharges;
            const hasBankCharges = bgValue > 0 && days > 0;

            const money = (value: number) =>
                value.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

            const chargesBreakdown =
                `BG charges: ₹${money(interestWithGST)}; `
                + `Stamp charges: ₹${money(stampPaperValue)}; `
                + `SFMS charges: ₹${money(sfmsFixedCharges)}; `
                + `Total: ₹${money(bankCharges)}`;

            const createMaker = async (payload: Record<string, any>) => {
                const created = await this.makerRequestService.create(payload, requestedBy);
                createdIds.push(created.id);
                return created;
            };

            if (!beneficiary) {
                this.logger.warn(
                    `BG transfer maker requests skipped for instrument ${instrumentId}: AU_5242 beneficiary not found`,
                );
            }

            if (hasFdrValue && beneficiary) {
                // 1. Source account -> AU_5242, FDR value
                await createMaker({
                    paymentMode: 'BANK_TRANSFER',
                    amount: fdrValue.toFixed(2),
                    category: sourceCategory,
                    beneficiaryId: beneficiary.id,
                    partyName: beneficiary.name,
                    accountNumber: beneficiary.accountNumber,
                    bankName: beneficiary.bankName,
                    ifsc: beneficiary.ifsc,
                    billFiles: [],
                    remark: `Auto-created from BG request #${instrument.requestId} — FDR value transfer ${sourceCategory} → AU_5242`,
                });

                // 2. AU_5242 -> fixed deposit portal link, FDR value
                await createMaker({
                    paymentMode: 'PORTAL',
                    amount: fdrValue.toFixed(2),
                    category: 'AU_5242',
                    portalLink: FDR_PORTAL_LINK,
                    billFiles: [],
                    remark: `Auto-created from BG request #${instrument.requestId} — FDR value portal payment AU_5242`,
                });
            } else if (!hasFdrValue) {
                this.logger.warn(
                    `BG FDR-value maker requests skipped for instrument ${instrumentId}: FDR value missing`,
                );
            }

            if (hasBankCharges && beneficiary) {
                // 3. Source account -> AU_5242, calculated BG charges
                await createMaker({
                    paymentMode: 'BANK_TRANSFER',
                    amount: bankCharges.toFixed(2),
                    category: sourceCategory,
                    beneficiaryId: beneficiary.id,
                    partyName: beneficiary.name,
                    accountNumber: beneficiary.accountNumber,
                    bankName: beneficiary.bankName,
                    ifsc: beneficiary.ifsc,
                    billFiles: [],
                    remark: `Auto-created from BG request #${instrument.requestId} — ${chargesBreakdown} (${sourceCategory} → AU_5242)`,
                });
            } else if (!hasBankCharges) {
                this.logger.warn(
                    `BG charges maker request skipped for instrument ${instrumentId}: amount or claim date missing`,
                );
            }

            if (createdIds.length === 0) {
                return;
            }

            await this.db
                .update(paymentInstruments)
                .set({ makerRequestId: createdIds.join(',') })
                .where(eq(paymentInstruments.id, instrumentId));

            this.logger.log(
                `BG maker requests [${createdIds.join(',')}] created for instrument ${instrumentId} (${sourceCategory})`,
            );
        } catch (error) {
            if (createdIds.length > 0) {
                try {
                    await this.db
                        .delete(makerPaymentRequests)
                        .where(inArray(makerPaymentRequests.id, createdIds));
                } catch (cleanupError) {
                    this.logger.error(
                        `BG maker request cleanup failed for instrument ${instrumentId}: ${cleanupError instanceof Error ? cleanupError.message : String(cleanupError)}`,
                    );
                }
            }
            this.logger.warn(
                `BG maker request creation failed for instrument ${instrumentId}: ${error instanceof Error ? error.message : String(error)}`,
            );
        }
    }

    async createOldBg(payload: Record<string, any>, user?: any) {
        const purposeCode = String(payload?.purpose || '').trim();
        const bgNo = String(payload?.bgNo || '').trim();
        const bankName = String(payload?.bankName || '').trim();
        const amount = Number(payload?.amount);

        if (!purposeCode) {
            throw new BadRequestException('Purpose is required');
        }
        if (!bgNo) {
            throw new BadRequestException('BG No. is required');
        }
        if (!bankName) {
            throw new BadRequestException('Bank is required');
        }
        if (!Number.isFinite(amount) || amount <= 0) {
            throw new BadRequestException('BG Amount must be greater than 0');
        }

        const toDate = (value: any): string | null => {
            const text = typeof value === 'string' ? value.trim() : '';
            return /^\d{4}-\d{2}-\d{2}$/.test(text) ? text : null;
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

        const toFirstPath = (value: any): string | null => {
            if (Array.isArray(value)) {
                const first = value.find((item) => typeof item === 'string' && item.trim().length > 0);
                return first ? first.trim() : null;
            }
            if (typeof value === 'string' && value.trim().length > 0) {
                return value.trim();
            }
            return null;
        };

        const toText = (value: any): string | null => {
            const text = typeof value === 'string' ? value.trim() : '';
            return text.length > 0 ? text : null;
        };

        const tenderId = Number(payload?.tenderId) > 0 ? Number(payload.tenderId) : 0;
        const projectId = tenderId === 0 && Number(payload?.projectId) > 0 ? Number(payload.projectId) : null;
        const tenderNo = toText(payload?.tenderNo) ?? 'NA';
        const projectName = toText(payload?.projectName) ?? 'Accounts/Admin';
        const purpose = extractProjectBgPurpose({ bgPurpose: purposeCode });
        const remarks = toText(payload?.remarks);
        const courierId = Number(payload?.courierId) > 0 ? Number(payload.courierId) : null;
        const bgExpiryDate = toDate(payload?.bgExpiryDate);
        const bgClaimDate = toDate(payload?.bgClaimPeriod);
        const bgDate = toDate(payload?.bgDate);
        const userId = Number(user?.id ?? user?.sub ?? 0);

        const result = await this.db.transaction(async (tx) => {
            const [request] = await tx
                .insert(paymentRequests)
                .values({
                    tenderId,
                    projectId,
                    type: 'Old Entries',
                    tenderNo,
                    projectName,
                    requestedBy: userId || null,
                    purpose,
                    amountRequired: amount.toString(),
                    remarks,
                })
                .returning();

            const [instrument] = await tx
                .insert(paymentInstruments)
                .values({
                    requestId: request.id,
                    instrumentType: 'BG',
                    purpose: purposeCode,
                    amount: amount.toString(),
                    favouring: toText(payload?.bgFavour),
                    payableAt: toText(payload?.bgAddress),
                    issueDate: bgDate,
                    expiryDate: bgExpiryDate,
                    claimExpiryDate: bgClaimDate,
                    reqNo: courierId ? String(courierId) : null,
                    action: 2,
                    status: 'BG_CREATED',
                    isActive: true,
                })
                .returning();

            await tx.insert(instrumentBgDetails).values({
                instrumentId: instrument.id,
                bgNo,
                bgDate,
                bgExpiryDate,
                bgClaim: bgClaimDate,
                claimExpiryDate: bgClaimDate,
                beneficiaryName: toText(payload?.bgFavour),
                beneficiaryAddress: toText(payload?.bgAddress),
                bankName,
                bgBankAccName: toText(payload?.accountName),
                bgBankAcc: toText(payload?.accountNo),
                bgBankIfsc: toText(payload?.ifsc),
                bgPurpose: purposeCode,
                bgClientUser: toText(payload?.clientUserEmail),
                bgClientCp: toText(payload?.clientCpEmail),
                bgClientFin: toText(payload?.clientFinanceEmail),
                stampCharges: toDecimal(payload?.stampValue),
                fdrPer: toDecimal(payload?.fdrPer),
                fdrAmt: toDecimal(payload?.fdrAmt),
                fdrNo: toText(payload?.fdrNo),
                fdrValidity: toDate(payload?.fdrValidity),
                fdrRoi: toDecimal(payload?.fdrRoi),
                bgChargeDeducted: toDecimal(payload?.bgChargeDeducted),
                sfmsChargesDeducted: toDecimal(payload?.sfmsChargeDeducted),
                stampChargesDeducted: toDecimal(payload?.stampChargeDeducted),
                otherChargesDeducted: toDecimal(payload?.otherChargeDeducted),
                bgPo: toFirstPath(payload?.bgPoFiles),
                bgUpload: toFirstPath(payload?.bgUpload),
                sfmsConf: toFirstPath(payload?.sfmsConf),
                fdrCopy: toFirstPath(payload?.fdrCopy),
                bg2Remark: remarks,
                tlApprovalStatus: 'APPROVED',
            });

            const [changedBy] = userId
                ? await tx
                    .select({ name: users.name, roleId: users.roleId })
                    .from(users)
                    .where(eq(users.id, userId))
                    .limit(1)
                : [];

            await tx.insert(instrumentStatusHistory).values({
                instrumentId: instrument.id,
                fromStatus: '',
                toStatus: 'BG_CREATED',
                fromAction: 0,
                toAction: 2,
                fromStage: 0,
                toStage: 2,
                formData: { source: 'Old BG' },
                remarks,
                changedBy: userId,
                changedByName: changedBy?.name || '',
                changedByRole: String(changedBy?.roleId ?? ''),
                ipAddress: '',
                userAgent: '',
            });

            return { requestId: request.id, instrumentId: instrument.id };
        });

        this.logger.log(
            `Old BG created: request ${result.requestId}, instrument ${result.instrumentId} (BG No. ${bgNo})`,
        );

        return result;
    }

    async getOldBgForEdit(requestId: number) {
        const [request] = await this.db
            .select()
            .from(paymentRequests)
            .where(eq(paymentRequests.id, requestId))
            .limit(1);

        if (!request) {
            throw new NotFoundException(`Payment request ${requestId} not found`);
        }
        if (request.type !== 'Old Entries') {
            throw new BadRequestException('Only old BG entries can be edited here');
        }

        const [instrument] = await this.db
            .select()
            .from(paymentInstruments)
            .where(and(eq(paymentInstruments.requestId, requestId), eq(paymentInstruments.isActive, true)))
            .limit(1);

        if (!instrument) {
            throw new NotFoundException(`No instrument found for payment request ${requestId}`);
        }

        const [bg] = await this.db
            .select()
            .from(instrumentBgDetails)
            .where(eq(instrumentBgDetails.instrumentId, instrument.id))
            .limit(1);

        const toArray = (value: string | null) => (value ? [value] : []);
        const toNumber = (value: any) =>
            value === null || value === undefined || value === '' ? null : Number(value);

        return {
            id: request.id,
            type: request.type,
            instrumentId: instrument.id,
            tenderId: request.tenderId ?? 0,
            projectId: request.projectId ?? null,
            tenderNo: request.tenderNo ?? '',
            projectName: request.projectName ?? '',
            purpose: bg?.bgPurpose ?? instrument.purpose ?? '',
            bgFavour: bg?.beneficiaryName ?? instrument.favouring ?? '',
            bgAddress: bg?.beneficiaryAddress ?? instrument.payableAt ?? '',
            bgExpiryDate: bg?.bgExpiryDate ?? instrument.expiryDate ?? '',
            bgClaimPeriod: bg?.bgClaim ?? instrument.claimExpiryDate ?? '',
            amount: instrument.amount ? Number(instrument.amount) : null,
            stampValue: toNumber(bg?.stampCharges),
            bgPoFiles: toArray(bg?.bgPo ?? null),
            clientUserEmail: bg?.bgClientUser ?? '',
            clientCpEmail: bg?.bgClientCp ?? '',
            clientFinanceEmail: bg?.bgClientFin ?? '',
            accountName: bg?.bgBankAccName ?? '',
            accountNo: bg?.bgBankAcc ?? '',
            ifsc: bg?.bgBankIfsc ?? '',
            bankName: bg?.bankName ?? '',
            bgNo: bg?.bgNo ?? '',
            bgDate: bg?.bgDate ?? instrument.issueDate ?? '',
            remarks: request.remarks ?? bg?.bg2Remark ?? '',
            fdrPer: toNumber(bg?.fdrPer),
            fdrAmt: toNumber(bg?.fdrAmt),
            fdrNo: bg?.fdrNo ?? '',
            fdrValidity: bg?.fdrValidity ?? '',
            fdrRoi: toNumber(bg?.fdrRoi),
            bgChargeDeducted: toNumber(bg?.bgChargeDeducted),
            sfmsChargeDeducted: toNumber(bg?.sfmsChargesDeducted),
            stampChargeDeducted: toNumber(bg?.stampChargesDeducted),
            otherChargeDeducted: toNumber(bg?.otherChargesDeducted),
            courierId: instrument.reqNo ?? '',
            bgUpload: toArray(bg?.bgUpload ?? null),
            sfmsConf: toArray(bg?.sfmsConf ?? null),
            fdrCopy: toArray(bg?.fdrCopy ?? null),
        };
    }

    async updateOldBg(requestId: number, payload: Record<string, any>, user?: any) {
        const purposeCode = String(payload?.purpose || '').trim();
        const bgNo = String(payload?.bgNo || '').trim();
        const bankName = String(payload?.bankName || '').trim();
        const amount = Number(payload?.amount);

        if (!purposeCode) {
            throw new BadRequestException('Purpose is required');
        }
        if (!bgNo) {
            throw new BadRequestException('BG No. is required');
        }
        if (!bankName) {
            throw new BadRequestException('Bank is required');
        }
        if (!Number.isFinite(amount) || amount <= 0) {
            throw new BadRequestException('BG Amount must be greater than 0');
        }

        const toDate = (value: any): string | null => {
            const text = typeof value === 'string' ? value.trim() : '';
            return /^\d{4}-\d{2}-\d{2}$/.test(text) ? text : null;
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

        const toFirstPath = (value: any): string | null => {
            if (Array.isArray(value)) {
                const first = value.find((item) => typeof item === 'string' && item.trim().length > 0);
                return first ? first.trim() : null;
            }
            if (typeof value === 'string' && value.trim().length > 0) {
                return value.trim();
            }
            return null;
        };

        const toText = (value: any): string | null => {
            const text = typeof value === 'string' ? value.trim() : '';
            return text.length > 0 ? text : null;
        };

        const [request] = await this.db
            .select()
            .from(paymentRequests)
            .where(eq(paymentRequests.id, requestId))
            .limit(1);

        if (!request) {
            throw new NotFoundException(`Payment request ${requestId} not found`);
        }
        if (request.type !== 'Old Entries') {
            throw new BadRequestException('Only old BG entries can be edited here');
        }

        const [instrument] = await this.db
            .select()
            .from(paymentInstruments)
            .where(and(eq(paymentInstruments.requestId, requestId), eq(paymentInstruments.isActive, true)))
            .limit(1);

        if (!instrument) {
            throw new NotFoundException(`No instrument found for payment request ${requestId}`);
        }

        const tenderId = Number(payload?.tenderId) > 0 ? Number(payload.tenderId) : 0;
        const projectId = tenderId === 0 && Number(payload?.projectId) > 0 ? Number(payload.projectId) : null;
        const tenderNo = toText(payload?.tenderNo) ?? 'NA';
        const projectName = toText(payload?.projectName) ?? 'Accounts/Admin';
        const purpose = extractProjectBgPurpose({ bgPurpose: purposeCode });
        const remarks = toText(payload?.remarks);
        const courierId = Number(payload?.courierId) > 0 ? Number(payload.courierId) : null;
        const bgExpiryDate = toDate(payload?.bgExpiryDate);
        const bgClaimDate = toDate(payload?.bgClaimPeriod);
        const bgDate = toDate(payload?.bgDate);

        await this.db.transaction(async (tx) => {
            await tx
                .update(paymentRequests)
                .set({
                    tenderId,
                    projectId,
                    tenderNo,
                    projectName,
                    purpose,
                    amountRequired: amount.toString(),
                    remarks,
                    updatedAt: new Date(),
                })
                .where(eq(paymentRequests.id, requestId));

            await tx
                .update(paymentInstruments)
                .set({
                    purpose: purposeCode,
                    amount: amount.toString(),
                    favouring: toText(payload?.bgFavour),
                    payableAt: toText(payload?.bgAddress),
                    issueDate: bgDate,
                    expiryDate: bgExpiryDate,
                    claimExpiryDate: bgClaimDate,
                    reqNo: courierId ? String(courierId) : null,
                    updatedAt: new Date(),
                })
                .where(eq(paymentInstruments.id, instrument.id));

            await tx
                .update(instrumentBgDetails)
                .set({
                    bgNo,
                    bgDate,
                    bgExpiryDate,
                    bgClaim: bgClaimDate,
                    claimExpiryDate: bgClaimDate,
                    beneficiaryName: toText(payload?.bgFavour),
                    beneficiaryAddress: toText(payload?.bgAddress),
                    bankName,
                    bgBankAccName: toText(payload?.accountName),
                    bgBankAcc: toText(payload?.accountNo),
                    bgBankIfsc: toText(payload?.ifsc),
                    bgPurpose: purposeCode,
                    bgClientUser: toText(payload?.clientUserEmail),
                    bgClientCp: toText(payload?.clientCpEmail),
                    bgClientFin: toText(payload?.clientFinanceEmail),
                    stampCharges: toDecimal(payload?.stampValue),
                    fdrPer: toDecimal(payload?.fdrPer),
                    fdrAmt: toDecimal(payload?.fdrAmt),
                    fdrNo: toText(payload?.fdrNo),
                    fdrValidity: toDate(payload?.fdrValidity),
                    fdrRoi: toDecimal(payload?.fdrRoi),
                    bgChargeDeducted: toDecimal(payload?.bgChargeDeducted),
                    sfmsChargesDeducted: toDecimal(payload?.sfmsChargeDeducted),
                    stampChargesDeducted: toDecimal(payload?.stampChargeDeducted),
                    otherChargesDeducted: toDecimal(payload?.otherChargeDeducted),
                    bgPo: toFirstPath(payload?.bgPoFiles),
                    bgUpload: toFirstPath(payload?.bgUpload),
                    sfmsConf: toFirstPath(payload?.sfmsConf),
                    fdrCopy: toFirstPath(payload?.fdrCopy),
                    bg2Remark: remarks,
                    updatedBy: Number(user?.id ?? user?.sub ?? 0) || null,
                    updatedAt: new Date(),
                })
                .where(eq(instrumentBgDetails.instrumentId, instrument.id));
        });

        this.logger.log(`Old BG updated: request ${requestId}, instrument ${instrument.id} (BG No. ${bgNo})`);

        return { requestId, instrumentId: instrument.id };
    }

    private async getApprovalActor(user: any) {
        const userId = Number(user?.id ?? user?.sub ?? 0);
        if (!userId) {
            throw new ForbiddenException('User not identified');
        }
        const [actor] = await this.db
            .select({ id: users.id, name: users.name, team: users.primaryTeamId, roleName: roles.name })
            .from(users)
            .leftJoin(roles, eq(roles.id, users.roleId))
            .where(eq(users.id, userId))
            .limit(1);
        if (!actor) {
            throw new ForbiddenException('User not found');
        }
        return actor;
    }

    private isApprovalAdmin(roleName: string | null) {
        return roleName === 'Admin' || roleName === 'Super User';
    }

    private async resolveBgApprovalTeam(request: {
        projectId?: number | null;
        tenderId?: number | null;
        requestedBy?: number | null;
    }): Promise<number | null> {
        if (request.projectId) {
            const [project] = await this.db
                .select({ teamName: projects.teamName })
                .from(projects)
                .where(eq(projects.id, Number(request.projectId)))
                .limit(1);
            if (project?.teamName) {
                const [team] = await this.db
                    .select({ id: teams.id })
                    .from(teams)
                    .where(eq(teams.name, project.teamName))
                    .limit(1);
                if (team) {
                    return team.id;
                }
            }
        }
        if (request.tenderId) {
            const [tender] = await this.db
                .select({ team: tenderInfos.team })
                .from(tenderInfos)
                .where(eq(tenderInfos.id, Number(request.tenderId)))
                .limit(1);
            if (tender?.team) {
                return tender.team;
            }
        }
        if (request.requestedBy) {
            const [requester] = await this.db
                .select({ team: users.team })
                .from(users)
                .where(eq(users.id, Number(request.requestedBy)))
                .limit(1);
            if (requester?.team) {
                return requester.team;
            }
        }
        return null;
    }

    async getBgApprovals(
        user: any,
        options: { status?: string; page?: number; limit?: number; search?: string } = {},
    ) {
        const actor = await this.getApprovalActor(user);
        const isAdmin = this.isApprovalAdmin(actor.roleName);
        if (!isAdmin && actor.roleName !== 'Team Leader') {
            throw new ForbiddenException('Only Team Leaders can view BG approvals');
        }

        const status = options.status && options.status !== 'ALL' ? options.status : 'PENDING';
        const page = options.page && options.page > 0 ? options.page : 1;
        const limit = options.limit && options.limit > 0 ? options.limit : 50;

        const conditions: any[] = [
            eq(paymentInstruments.instrumentType, 'BG'),
            eq(paymentInstruments.isActive, true),
            eq(instrumentBgDetails.tlApprovalStatus, status),
        ];

        const searchTerm = options.search?.trim();
        if (searchTerm) {
            const searchStr = `%${searchTerm}%`;
            conditions.push(sql`(
                ${paymentRequests.projectName} ILIKE ${searchStr}
                OR ${paymentRequests.tenderNo} ILIKE ${searchStr}
                OR ${tenderInfos.tenderName} ILIKE ${searchStr}
                OR ${instrumentBgDetails.bgNo} ILIKE ${searchStr}
                OR ${instrumentBgDetails.beneficiaryName} ILIKE ${searchStr}
                OR ${paymentInstruments.amount}::text ILIKE ${searchStr}
            )`);
        }

        const rows = await this.db
            .select({
                instrumentId: paymentInstruments.id,
                requestId: paymentRequests.id,
                projectId: paymentRequests.projectId,
                tenderId: paymentRequests.tenderId,
                projectName: paymentRequests.projectName,
                tenderName: tenderInfos.tenderName,
                tenderNo: paymentRequests.tenderNo,
                purpose: paymentRequests.purpose,
                amount: paymentInstruments.amount,
                requestedBy: paymentRequests.requestedBy,
                requestedByName: users.name,
                createdAt: paymentInstruments.createdAt,
                bgNo: instrumentBgDetails.bgNo,
                beneficiaryName: instrumentBgDetails.beneficiaryName,
                bgNeeds: instrumentBgDetails.bgNeeds,
                tlApprovalStatus: instrumentBgDetails.tlApprovalStatus,
                tlApprovalRemarks: instrumentBgDetails.tlApprovalRemarks,
                tlRejectedRemarks: instrumentBgDetails.tlRejectedRemarks,
                tlIncompleteRemarks: instrumentBgDetails.tlIncompleteRemarks,
                tlApprovedBy: instrumentBgDetails.tlApprovedBy,
                tlApprovedAt: instrumentBgDetails.tlApprovedAt,
            })
            .from(paymentInstruments)
            .innerJoin(paymentRequests, eq(paymentRequests.id, paymentInstruments.requestId))
            .leftJoin(instrumentBgDetails, eq(instrumentBgDetails.instrumentId, paymentInstruments.id))
            .leftJoin(tenderInfos, and(
                eq(tenderInfos.id, paymentRequests.tenderId),
                ne(paymentRequests.tenderId, 0),
            ))
            .leftJoin(users, eq(users.id, paymentRequests.requestedBy))
            .where(and(...conditions))
            .orderBy(desc(paymentInstruments.createdAt));

        const projectIds = [...new Set(rows.map((row) => Number(row.projectId)).filter((id) => id > 0))];
        const tenderIds = [...new Set(rows.map((row) => Number(row.tenderId)).filter((id) => id > 0))];
        const requesterIds = [...new Set(rows.map((row) => Number(row.requestedBy)).filter((id) => id > 0))];

        const projectTeamNameById = new Map<number, string>();
        if (projectIds.length > 0) {
            const projectRows = await this.db
                .select({ id: projects.id, teamName: projects.teamName })
                .from(projects)
                .where(inArray(projects.id, projectIds));
            projectRows.forEach((project) => {
                if (project.teamName) {
                    projectTeamNameById.set(project.id, project.teamName);
                }
            });
        }

        const teamIdByName = new Map<string, number>();
        const teamNames = [...new Set(Array.from(projectTeamNameById.values()))];
        if (teamNames.length > 0) {
            const teamRows = await this.db
                .select({ id: teams.id, name: teams.name })
                .from(teams)
                .where(inArray(teams.name, teamNames));
            teamRows.forEach((team) => teamIdByName.set(team.name, team.id));
        }

        const tenderTeamById = new Map<number, number>();
        if (tenderIds.length > 0) {
            const tenderRows = await this.db
                .select({ id: tenderInfos.id, team: tenderInfos.team })
                .from(tenderInfos)
                .where(inArray(tenderInfos.id, tenderIds));
            tenderRows.forEach((tender) => {
                if (tender.team) {
                    tenderTeamById.set(tender.id, tender.team);
                }
            });
        }

        const requesterTeamById = new Map<number, number>();
        if (requesterIds.length > 0) {
            const requesterRows = await this.db
                .select({ id: users.id, team: users.team })
                .from(users)
                .where(inArray(users.id, requesterIds));
            requesterRows.forEach((requester) => {
                if (requester.team) {
                    requesterTeamById.set(requester.id, requester.team);
                }
            });
        }

        const resolveTeam = (row: typeof rows[number]): number | null => {
            if (row.projectId) {
                const teamName = projectTeamNameById.get(Number(row.projectId));
                const teamId = teamName ? teamIdByName.get(teamName) : undefined;
                if (teamId) {
                    return teamId;
                }
            }
            if (row.tenderId) {
                const teamId = tenderTeamById.get(Number(row.tenderId));
                if (teamId) {
                    return teamId;
                }
            }
            if (row.requestedBy) {
                const teamId = requesterTeamById.get(Number(row.requestedBy));
                if (teamId) {
                    return teamId;
                }
            }
            return null;
        };

        const visibleRows = isAdmin
            ? rows
            : rows.filter((row) => Number(resolveTeam(row)) === Number(actor.team));

        const total = visibleRows.length;
        const pagedRows = visibleRows.slice((page - 1) * limit, page * limit);

        const data = pagedRows.map((row) => ({
            instrumentId: row.instrumentId,
            requestId: row.requestId,
            projectId: row.projectId,
            tenderId: row.tenderId,
            projectName: row.projectName,
            tenderName: row.tenderName,
            tenderNo: row.tenderNo,
            purpose: row.purpose,
            amount: row.amount ? Number(row.amount) : null,
            requestedBy: row.requestedBy,
            requestedByName: row.requestedByName,
            createdAt: row.createdAt,
            bgNo: row.bgNo,
            beneficiaryName: row.beneficiaryName,
            bgNeeds: row.bgNeeds,
            approvalTeam: resolveTeam(row),
            tlApprovalStatus: row.tlApprovalStatus,
            tlApprovalRemarks: row.tlApprovalRemarks,
            tlRejectedRemarks: row.tlRejectedRemarks,
            tlIncompleteRemarks: row.tlIncompleteRemarks,
            tlApprovedBy: row.tlApprovedBy,
            tlApprovedAt: row.tlApprovedAt,
        }));

        return wrapPaginatedResponse(data, total, page, limit);
    }

    private toBgDocumentPaths(value?: unknown): string[] {
        const result: string[] = [];
        const seen = new Set<string>();

        for (const rawPath of parseBgDocumentPaths(value)) {
            const normalized = normalizeBgDocumentPath(rawPath);
            if (normalized && !seen.has(normalized)) {
                seen.add(normalized);
                result.push(normalized);
            }
        }

        return result;
    }

    private filterExistingBgDocuments(paths: string[]): string[] {
        const result: string[] = [];
        const seen = new Set<string>();

        for (const documentPath of paths) {
            const resolved = resolveBgDocumentOnDisk(documentPath);
            if (resolved && !seen.has(resolved.servePath)) {
                seen.add(resolved.servePath);
                result.push(resolved.servePath);
            }
        }

        return result;
    }

    private parseBgTenderMainDoc(raw?: string | null): string | null {
        if (!raw || !raw.trim()) return null;
        const trimmed = raw.trim();
        try {
            const parsed = JSON.parse(trimmed);
            if (Array.isArray(parsed)) {
                const first = parsed.find((path) => typeof path === 'string' && path.trim().length > 0);
                return typeof first === 'string' ? first.trim() : null;
            }
            if (parsed && typeof parsed === 'object') {
                const main = (parsed as Record<string, any>).mainTender;
                return typeof main === 'string' && main.trim().length > 0 ? main.trim() : null;
            }
        } catch {
            return trimmed;
        }
        return trimmed;
    }

    private async resolveBgSupportingDocuments(request: {
        projectId?: number | null;
        tenderId?: number | null;
        bgPo?: string | null;
    }) {
        const uploaded = this.filterExistingBgDocuments(this.toBgDocumentPaths(request.bgPo));

        if (request.projectId) {
            const [project] = await this.db
                .select({ poUpload: projects.poUpload, woBasicDetailId: projects.woBasicDetailId })
                .from(projects)
                .where(eq(projects.id, Number(request.projectId)))
                .limit(1);

            let poPaths = this.filterExistingBgDocuments(this.toBgDocumentPaths(project?.poUpload));

            // Older projects created from WO Basic Details may have the PO
            // document only on the linked WO draft row.
            if (poPaths.length === 0 && project?.woBasicDetailId) {
                const [woBasic] = await this.db
                    .select({ woDraft: woBasicDetails.woDraft })
                    .from(woBasicDetails)
                    .where(eq(woBasicDetails.id, Number(project.woBasicDetailId)))
                    .limit(1);
                poPaths = this.filterExistingBgDocuments(this.toBgDocumentPaths(woBasic?.woDraft));
            }

            return {
                supportingDocuments: poPaths.length > 0 ? poPaths : uploaded,
                supportingDocumentLabel: 'PO Document',
            };
        }

        if (request.tenderId) {
            const [tender] = await this.db
                .select({ documents: tenderInfos.documents })
                .from(tenderInfos)
                .where(eq(tenderInfos.id, Number(request.tenderId)))
                .limit(1);
            const mainDoc = this.parseBgTenderMainDoc(tender?.documents);
            const tenderPaths = mainDoc
                ? this.filterExistingBgDocuments(this.toBgDocumentPaths(mainDoc))
                : [];
            return {
                supportingDocuments: tenderPaths.length > 0 ? tenderPaths : uploaded,
                supportingDocumentLabel: 'Tender Document',
            };
        }

        return {
            supportingDocuments: uploaded,
            supportingDocumentLabel: 'Supporting Document',
        };
    }

    async getBgApprovalDetail(instrumentId: number) {
        const [row] = await this.db
            .select({
                instrumentId: paymentInstruments.id,
                requestId: paymentRequests.id,
                projectId: paymentRequests.projectId,
                tenderId: paymentRequests.tenderId,
                projectName: paymentRequests.projectName,
                tenderName: tenderInfos.tenderName,
                tenderNo: paymentRequests.tenderNo,
                purpose: paymentRequests.purpose,
                amount: paymentInstruments.amount,
                requestedBy: paymentRequests.requestedBy,
                requestedByName: users.name,
                createdAt: paymentInstruments.createdAt,
                bgNo: instrumentBgDetails.bgNo,
                beneficiaryName: instrumentBgDetails.beneficiaryName,
                beneficiaryAddress: instrumentBgDetails.beneficiaryAddress,
                bgNeeds: instrumentBgDetails.bgNeeds,
                bgPurpose: instrumentBgDetails.bgPurpose,
                bgExpiryDate: instrumentBgDetails.bgExpiryDate,
                bgClaim: instrumentBgDetails.bgClaim,
                stampCharges: instrumentBgDetails.stampCharges,
                bgPo: instrumentBgDetails.bgPo,
                tlApprovalStatus: instrumentBgDetails.tlApprovalStatus,
                tlApprovalRemarks: instrumentBgDetails.tlApprovalRemarks,
                tlRejectedRemarks: instrumentBgDetails.tlRejectedRemarks,
                tlIncompleteRemarks: instrumentBgDetails.tlIncompleteRemarks,
                tlApprovedBy: instrumentBgDetails.tlApprovedBy,
                tlApprovedAt: instrumentBgDetails.tlApprovedAt,
            })
            .from(paymentInstruments)
            .innerJoin(paymentRequests, eq(paymentRequests.id, paymentInstruments.requestId))
            .leftJoin(instrumentBgDetails, eq(instrumentBgDetails.instrumentId, paymentInstruments.id))
            .leftJoin(tenderInfos, and(
                eq(tenderInfos.id, paymentRequests.tenderId),
                ne(paymentRequests.tenderId, 0),
            ))
            .leftJoin(users, eq(users.id, paymentRequests.requestedBy))
            .where(and(
                eq(paymentInstruments.id, instrumentId),
                eq(paymentInstruments.instrumentType, 'BG'),
            ))
            .limit(1);

        if (!row) {
            throw new NotFoundException(`BG instrument ${instrumentId} not found`);
        }

        const approvalTeam = await this.resolveBgApprovalTeam({
            projectId: row.projectId,
            tenderId: row.tenderId,
            requestedBy: row.requestedBy,
        });
        const supporting = await this.resolveBgSupportingDocuments({
            projectId: row.projectId,
            tenderId: row.tenderId,
            bgPo: row.bgPo,
        });

        const [stage1] = await this.db
            .select({
                toStatus: instrumentStatusHistory.toStatus,
                rejectionReason: instrumentStatusHistory.rejectionReason,
                remarks: instrumentStatusHistory.remarks,
                changedByName: instrumentStatusHistory.changedByName,
                changedAt: instrumentStatusHistory.createdAt,
            })
            .from(instrumentStatusHistory)
            .where(and(
                eq(instrumentStatusHistory.instrumentId, instrumentId),
                inArray(instrumentStatusHistory.toStatus, [
                    'ACCOUNTS_FORM_ACCEPTED',
                    'ACCOUNTS_FORM_REJECTED',
                ]),
            ))
            .orderBy(desc(instrumentStatusHistory.id))
            .limit(1);

        return {
            ...row,
            amount: row.amount ? Number(row.amount) : null,
            approvalTeam,
            ...supporting,
            stage1: stage1
                ? {
                    status: stage1.toStatus === 'ACCOUNTS_FORM_ACCEPTED' ? 'ACCEPTED' : 'REJECTED',
                    name: stage1.changedByName || null,
                    at: stage1.changedAt,
                    remarks: stage1.rejectionReason || stage1.remarks || null,
                }
                : null,
        };
    }

    async actOnBgApproval(instrumentId: number, user: any, body: { status?: string; remarks?: string }) {
        const action = String(body?.status || '').toUpperCase();
        if (!['APPROVED', 'REJECTED', 'INCOMPLETE'].includes(action)) {
            throw new BadRequestException('status must be APPROVED, REJECTED or INCOMPLETE');
        }

        const remarks = String(body?.remarks ?? '').trim();

        const [result] = await this.db
            .select({
                instrument: paymentInstruments,
                request: paymentRequests,
                bgDetails: instrumentBgDetails,
            })
            .from(paymentInstruments)
            .innerJoin(paymentRequests, eq(paymentRequests.id, paymentInstruments.requestId))
            .leftJoin(instrumentBgDetails, eq(instrumentBgDetails.instrumentId, paymentInstruments.id))
            .where(and(
                eq(paymentInstruments.id, instrumentId),
                eq(paymentInstruments.instrumentType, 'BG'),
            ))
            .limit(1);

        if (!result?.instrument || !result.request) {
            throw new NotFoundException(`BG instrument ${instrumentId} not found`);
        }

        const actor = await this.getApprovalActor(user);
        const approvalTeam = await this.resolveBgApprovalTeam(result.request);
        const isAdmin = this.isApprovalAdmin(actor.roleName);
        const isTeamLeader = actor.roleName === 'Team Leader'
            && approvalTeam !== null
            && Number(actor.team) === Number(approvalTeam);

        if (!isAdmin && !isTeamLeader) {
            throw new ForbiddenException('Only the Team Leader of this request can approve it');
        }

        const decidedAt = new Date();
        const update: Record<string, any> = {
            tlApprovalStatus: action,
            tlApprovedBy: actor.id,
            tlApprovedAt: decidedAt,
            tlApprovalRemarks: action === 'APPROVED' ? (remarks || null) : null,
            tlRejectedRemarks: action === 'REJECTED' ? remarks : null,
            tlIncompleteRemarks: action === 'INCOMPLETE' ? remarks : null,
            updatedAt: decidedAt,
        };

        await this.db
            .update(instrumentBgDetails)
            .set(update)
            .where(eq(instrumentBgDetails.instrumentId, instrumentId));

        if (action === 'APPROVED') {
            try {
                await this.paymentRequestsNotificationService.sendPaymentInstrumentEmail(
                    instrumentId,
                    'BG',
                    result.request.purpose,
                    result.request.tenderId,
                    null,
                    result.request.requestedBy ?? 0,
                );
            } catch (error) {
                this.logger.error(
                    `Failed to send BG request mail after approval for instrument ${instrumentId}: ${error instanceof Error ? error.message : String(error)}`,
                );
            }
            await this.operationNotification.notifyBgApproved(instrumentId, {
                actorName: actor.name,
                remarks,
            });
        } else if (action === 'REJECTED') {
            await this.operationNotification.notifyBgRejected(instrumentId, {
                actorName: actor.name,
                remarks,
            });
        }

        return {
            instrumentId,
            requestId: result.request.id,
            tlApprovalStatus: action,
            tlApprovalRemarks: update.tlApprovalRemarks,
            tlRejectedRemarks: update.tlRejectedRemarks,
            tlIncompleteRemarks: update.tlIncompleteRemarks,
            tlApprovedBy: actor.id,
            tlApprovedAt: decidedAt,
        };
    }

    async resubmitBgApproval(instrumentId: number, user: any) {
        const [result] = await this.db
            .select({
                instrument: paymentInstruments,
                request: paymentRequests,
            })
            .from(paymentInstruments)
            .innerJoin(paymentRequests, eq(paymentRequests.id, paymentInstruments.requestId))
            .where(and(
                eq(paymentInstruments.id, instrumentId),
                eq(paymentInstruments.instrumentType, 'BG'),
            ))
            .limit(1);

        if (!result?.instrument || !result.request) {
            throw new NotFoundException(`BG instrument ${instrumentId} not found`);
        }

        const actor = await this.getApprovalActor(user);
        const approvalTeam = await this.resolveBgApprovalTeam(result.request);
        const isAdmin = this.isApprovalAdmin(actor.roleName);
        const isRequester = Number(result.request.requestedBy) === Number(actor.id);
        const isTeamLeader = actor.roleName === 'Team Leader'
            && approvalTeam !== null
            && Number(actor.team) === Number(approvalTeam);

        if (!isAdmin && !isRequester && !isTeamLeader) {
            throw new ForbiddenException('Only the requester or Team Leader can resubmit this request');
        }

        await this.db
            .update(instrumentBgDetails)
            .set({
                tlApprovalStatus: 'PENDING',
                tlApprovalRemarks: null,
                tlRejectedRemarks: null,
                tlIncompleteRemarks: null,
                tlApprovedBy: null,
                tlApprovedAt: null,
                updatedAt: new Date(),
            })
            .where(eq(instrumentBgDetails.instrumentId, instrumentId));

        await this.operationNotification.notifyBgCreated(instrumentId);

        return { instrumentId, requestId: result.request.id, tlApprovalStatus: 'PENDING' };
    }

    /**
     * Enriches the stored `courier_address_json` with the sender's display
     * name at read time. Storage keeps only the user ID in `empFrom`.
     */
    private async resolveCourierAddressJsonSender(
        rawJson: unknown,
        fallback?: { empFrom?: number | null; empFromName?: string | null },
    ): Promise<Record<string, any> | null> {
        if (!rawJson || typeof rawJson !== 'object' || Array.isArray(rawJson)) {
            return null;
        }

        const json = rawJson as Record<string, any>;
        if (json.empFromName) {
            return json;
        }

        const jsonEmpFrom = Number(json.empFrom);
        if (!Number.isFinite(jsonEmpFrom) || jsonEmpFrom <= 0) {
            return json;
        }

        if (fallback?.empFromName && Number(fallback.empFrom) === jsonEmpFrom) {
            return { ...json, empFromName: fallback.empFromName };
        }

        const [sender] = await this.db
            .select({ name: users.name })
            .from(users)
            .where(eq(users.id, jsonEmpFrom))
            .limit(1);

        return sender?.name ? { ...json, empFromName: sender.name } : json;
    }

    async getById(id: number) {
        const tlApprover = alias(users, 'bg_tl_approver');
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
                bgExpiryDate: sql<string | null>`coalesce(${paymentInstruments.expiryDate}, ${instrumentBgDetails.bgExpiryDate})`,
                // Validity / claim expiry are written by Accounts Form 2 to
                // instrument_bg_details (see updateAction), not to payment_instruments.
                validityDate: instrumentBgDetails.validityDate,
                claimExpiryDate: instrumentBgDetails.claimExpiryDate,
                bgClaim: instrumentBgDetails.bgClaim,
                docketNo: paymentInstruments.docketNo,
                courierAddress: paymentInstruments.courierAddress,
                courierAddressJson: paymentInstruments.courierAddressJson,
                reqNo: paymentInstruments.reqNo,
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
                projectId: paymentRequests.projectId,
                requestType: paymentRequests.type,
                tenderNo: paymentRequests.tenderNo,
                projectName: paymentRequests.projectName,
                requestDueDate: paymentRequests.dueDate,
                requestedBy: paymentRequests.requestedBy,
                requestPurpose: paymentRequests.purpose,
                amountRequired: paymentRequests.amountRequired,
                requestStatus: paymentRequests.status,
                requestRemarks: paymentRequests.remarks,
                requestCreatedAt: sql<string | null>`to_char(${paymentRequests.createdAt}, 'YYYY-MM-DD"T"HH24:MI:SS')`,
                requestUpdatedAt: sql<string | null>`to_char(${paymentRequests.updatedAt}, 'YYYY-MM-DD"T"HH24:MI:SS')`,

                // BG Details - all fields
                bgDetailsId: instrumentBgDetails.id,
                bgNo: instrumentBgDetails.bgNo,
                bgDate: instrumentBgDetails.bgDate,
                claimExpiryDateBg: instrumentBgDetails.claimExpiryDate,
                beneficiaryName: instrumentBgDetails.beneficiaryName,
                beneficiaryAddress: instrumentBgDetails.beneficiaryAddress,
                bankName: instrumentBgDetails.bankName,
                cashMarginPercent: instrumentBgDetails.cashMarginPercent,
                fdrMarginPercent: instrumentBgDetails.fdrMarginPercent,
                stampCharges: instrumentBgDetails.stampCharges,
                sfmsCharges: instrumentBgDetails.sfmsCharges,
                stampChargesDeducted: instrumentBgDetails.stampChargesDeducted,
                sfmsChargesDeducted: instrumentBgDetails.sfmsChargesDeducted,
                otherChargesDeducted: instrumentBgDetails.otherChargesDeducted,
                extendedAmount: instrumentBgDetails.extendedAmount,
                extendedValidityDate: instrumentBgDetails.extendedValidityDate,
                extendedClaimExpiryDate: instrumentBgDetails.extendedClaimExpiryDate,
                extendedBankName: instrumentBgDetails.extendedBankName,
                extensionLetterPath: instrumentBgDetails.extensionLetterPath,
                cancellationLetterPath: instrumentBgDetails.cancellationLetterPath,
                prefilledSignedBg: instrumentBgDetails.prefilledSignedBg,
                coverLetterDocx: instrumentBgDetails.coverLetterDocx,
                prefilledAppDocx: instrumentBgDetails.prefilledAppDocx,
                authorizationLetterDocx: instrumentBgDetails.authorizationLetterDocx,
                envelopeSlip: instrumentBgDetails.envelopeSlip,
                bgUpload: instrumentBgDetails.bgUpload,
                bgSignedCoveringLetter: instrumentBgDetails.bgSignedCoveringLetter,
                bgNeeds: instrumentBgDetails.bgNeeds,
                bgPurpose: instrumentBgDetails.bgPurpose,
                bgSoftCopy: instrumentBgDetails.bgSoftCopy,
                bgPo: instrumentBgDetails.bgPo,
                bankMailIds: instrumentBgDetails.bankMailIds,
                bankMailIdsCc: instrumentBgDetails.bankMailIdsCc,
                authorizationPersons: instrumentBgDetails.authorizationPersons,
                uniqueCode: instrumentBgDetails.uniqueCode,
                uniqueAdviceMessage: instrumentBgDetails.uniqueAdviceMessage,
                bgClientUser: instrumentBgDetails.bgClientUser,
                bgClientCp: instrumentBgDetails.bgClientCp,
                bgClientFin: instrumentBgDetails.bgClientFin,
                bgBankAcc: instrumentBgDetails.bgBankAcc,
                bgBankIfsc: instrumentBgDetails.bgBankIfsc,
                bgBankAccName: instrumentBgDetails.bgBankAccName,
                courierNo: instrumentBgDetails.courierNo,
                extensionLetter: instrumentBgDetails.extensionLetter,
                newBgClaim: instrumentBgDetails.newBgClaim,
                approveBg: instrumentBgDetails.approveBg,
                bgFormatTe: instrumentBgDetails.bgFormatTe,
                bgFormatTl: instrumentBgDetails.bgFormatTl,
                sfmsConf: instrumentBgDetails.sfmsConf,
                fdrAmt: instrumentBgDetails.fdrAmt,
                fdrPer: instrumentBgDetails.fdrPer,
                fdrCopy: instrumentBgDetails.fdrCopy,
                fdrNo: instrumentBgDetails.fdrNo,
                fdrValidity: instrumentBgDetails.fdrValidity,
                fdrRoi: instrumentBgDetails.fdrRoi,
                bgChargeDeducted: instrumentBgDetails.bgChargeDeducted,
                newStampChargeDeducted: instrumentBgDetails.newStampChargeDeducted,
                stampCoveringLetter: instrumentBgDetails.stampCoveringLetter,
                cancelRemark: instrumentBgDetails.cancelRemark,
                cancellConfirm: instrumentBgDetails.cancellConfirm,
                bgFdrCancelDate: instrumentBgDetails.bgFdrCancelDate,
                bgFdrCancelAmount: instrumentBgDetails.bgFdrCancelAmount,
                bgFdrCancelRefNo: instrumentBgDetails.bgFdrCancelRefNo,
                bg2Remark: instrumentBgDetails.bg2Remark,
                reasonReq: instrumentBgDetails.reasonReq,
                tlApprovalStatus: instrumentBgDetails.tlApprovalStatus,
                tlApprovalRemarks: instrumentBgDetails.tlApprovalRemarks,
                tlRejectedRemarks: instrumentBgDetails.tlRejectedRemarks,
                tlIncompleteRemarks: instrumentBgDetails.tlIncompleteRemarks,
                tlApprovedBy: instrumentBgDetails.tlApprovedBy,
                tlApprovedAt: instrumentBgDetails.tlApprovedAt,
                bgDetailsCreatedAt: instrumentBgDetails.createdAt,
                bgDetailsUpdatedAt: instrumentBgDetails.updatedAt,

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
                tlApprovedByName: tlApprover.name,
            })
            .from(paymentInstruments)
            .innerJoin(paymentRequests, eq(paymentRequests.id, paymentInstruments.requestId))
            .leftJoin(instrumentBgDetails, eq(instrumentBgDetails.instrumentId, paymentInstruments.id))
            .leftJoin(tenderInfos, and(
                eq(tenderInfos.id, paymentRequests.tenderId),
                ne(paymentRequests.tenderId, 0)
            ))
            .leftJoin(statuses, eq(statuses.id, tenderInfos.status))
            .leftJoin(users, eq(users.id, paymentRequests.requestedBy))
            .leftJoin(tlApprover, eq(tlApprover.id, instrumentBgDetails.tlApprovedBy))
            .where(and(
                eq(paymentRequests.id, id),
                eq(paymentInstruments.instrumentType, 'BG'),
                eq(paymentInstruments.isActive, true)
            ))
            .limit(1);

        if (!result) {
            throw new NotFoundException(`Payment Request with ID ${id} not found`);
        }

        const supporting = await this.resolveBgSupportingDocuments({
            projectId: result.projectId,
            tenderId: result.tenderId,
            bgPo: result.bgPo,
        });
        const courierAddressJson = await this.resolveCourierAddressJsonSender(
            result.courierAddressJson,
        );

        return {
            ...result,
            courierAddressJson,
            ...supporting,
        };
    }

    async getActionFormData(id: number) {
        const [result] = await this.db
            .select({
                id: paymentInstruments.id,
                action: paymentInstruments.action,
                status: paymentInstruments.status,
                amount: paymentInstruments.amount,
                favouring: paymentInstruments.favouring,
                payableAt: paymentInstruments.payableAt,
                issueDate: paymentInstruments.issueDate,
                expiryDate: paymentInstruments.expiryDate,
                validityDate: sql<Date | null>`coalesce(${instrumentBgDetails.validityDate}, ${paymentInstruments.validityDate})`,
                claimExpiryDate: sql<Date | null>`coalesce(${instrumentBgDetails.claimExpiryDate}, ${paymentInstruments.claimExpiryDate})`,
                bgClaim: instrumentBgDetails.bgClaim,
                bgExpiryDateBg: sql<string | null>`coalesce(${paymentInstruments.expiryDate}, ${instrumentBgDetails.bgExpiryDate})`,
                docketNo: paymentInstruments.docketNo,
                courierAddress: paymentInstruments.courierAddress,
                courierAddressJson: paymentInstruments.courierAddressJson,
                reqNo: paymentInstruments.reqNo,
                courierDeadline: paymentInstruments.courierDeadline,
                generatedPdf: paymentInstruments.generatedPdf,
                cancelPdf: paymentInstruments.cancelPdf,
                docketSlip: paymentInstruments.docketSlip,
                coveringLetter: paymentInstruments.coveringLetter,
                extensionRequestPdf: paymentInstruments.extensionRequestPdf,
                cancellationRequestPdf: paymentInstruments.cancellationRequestPdf,
                tenderNo: paymentRequests.tenderNo,
                tenderName: paymentRequests.projectName,
                tenderId: paymentRequests.tenderId,
                projectId: paymentRequests.projectId,
                requestId: paymentRequests.id,
                requestType: paymentRequests.type,
                requestDueDate: paymentRequests.dueDate,
                requestedByName: users.name,
                requestCreatedAt: sql<string | null>`to_char(${paymentRequests.createdAt}, 'YYYY-MM-DD"T"HH24:MI:SS')`,
                tenderDueDate: tenderInfos.dueDate,
                tenderStatusName: statuses.name,
                bgNo: instrumentBgDetails.bgNo,
                bgDate: instrumentBgDetails.bgDate,
                beneficiaryName: instrumentBgDetails.beneficiaryName,
                beneficiaryAddress: instrumentBgDetails.beneficiaryAddress,
                bankName: instrumentBgDetails.bankName,
                bgNeeds: instrumentBgDetails.bgNeeds,
                bgPurpose: instrumentBgDetails.bgPurpose,
                bgSoftCopy: instrumentBgDetails.bgSoftCopy,
                bgPo: instrumentBgDetails.bgPo,
                bgClientUser: instrumentBgDetails.bgClientUser,
                bgClientCp: instrumentBgDetails.bgClientCp,
                bgClientFin: instrumentBgDetails.bgClientFin,
                bgBankAcc: instrumentBgDetails.bgBankAcc,
                bgBankIfsc: instrumentBgDetails.bgBankIfsc,
                bgBankAccName: instrumentBgDetails.bgBankAccName,
                bankMailIds: instrumentBgDetails.bankMailIds,
                bankMailIdsCc: instrumentBgDetails.bankMailIdsCc,
                uniqueCode: instrumentBgDetails.uniqueCode,
                uniqueAdviceMessage: instrumentBgDetails.uniqueAdviceMessage,
                courierNo: instrumentBgDetails.courierNo,
                stampCharges: instrumentBgDetails.stampCharges,
                // Accounts Form 1 (request to bank)
                approveBg: instrumentBgDetails.approveBg,
                reasonReq: instrumentBgDetails.reasonReq,
                tlApprovalStatus: instrumentBgDetails.tlApprovalStatus,
                tlApprovalRemarks: instrumentBgDetails.tlApprovalRemarks,
                tlRejectedRemarks: instrumentBgDetails.tlRejectedRemarks,
                tlIncompleteRemarks: instrumentBgDetails.tlIncompleteRemarks,
                tlApprovedBy: instrumentBgDetails.tlApprovedBy,
                tlApprovedAt: instrumentBgDetails.tlApprovedAt,
                prefilledSignedBg: instrumentBgDetails.prefilledSignedBg,
                bgFormatTe: instrumentBgDetails.bgFormatTe,
                bgFormatTl: instrumentBgDetails.bgFormatTl,
                // Accounts Form 2 (after BG creation)
                bg2Remark: instrumentBgDetails.bg2Remark,
                bgUpload: instrumentBgDetails.bgUpload,
                bgSignedCoveringLetter: instrumentBgDetails.bgSignedCoveringLetter,
                prefilledAppDocx: instrumentBgDetails.prefilledAppDocx,
                coverLetterDocx: instrumentBgDetails.coverLetterDocx,
                envelopeSlip: instrumentBgDetails.envelopeSlip,
                authorizationLetterDocx: instrumentBgDetails.authorizationLetterDocx,
                authorizationPersons: instrumentBgDetails.authorizationPersons,
                // Accounts Form 3 (capture FDR details)
                fdrPer: instrumentBgDetails.fdrPer,
                fdrCopy: instrumentBgDetails.fdrCopy,
                sfmsConf: instrumentBgDetails.sfmsConf,
                sfmsCharges: instrumentBgDetails.sfmsCharges,
                bgChargeDeducted: instrumentBgDetails.bgChargeDeducted,
                sfmsChargesDeducted: instrumentBgDetails.sfmsChargesDeducted,
                stampChargesDeducted: instrumentBgDetails.stampChargesDeducted,
                otherChargesDeducted: instrumentBgDetails.otherChargesDeducted,
                extendedAmount: instrumentBgDetails.extendedAmount,
                extendedValidityDate: instrumentBgDetails.extendedValidityDate,
                extendedClaimExpiryDate: instrumentBgDetails.extendedClaimExpiryDate,
                extendedBankName: instrumentBgDetails.extendedBankName,
                extensionLetterPath: instrumentBgDetails.extensionLetterPath,
                cancellationLetterPath: instrumentBgDetails.cancellationLetterPath,
                newStampChargeDeducted: instrumentBgDetails.newStampChargeDeducted,
                fdrNo: instrumentBgDetails.fdrNo,
                fdrAmt: instrumentBgDetails.fdrAmt,
                fdrValidity: instrumentBgDetails.fdrValidity,
                fdrRoi: instrumentBgDetails.fdrRoi,
                cancelRemark: instrumentBgDetails.cancelRemark,
                stampCoveringLetter: instrumentBgDetails.stampCoveringLetter,
                cancellConfirm: instrumentBgDetails.cancellConfirm,
                bgFdrCancelDate: instrumentBgDetails.bgFdrCancelDate,
                bgFdrCancelAmount: instrumentBgDetails.bgFdrCancelAmount,
                bgFdrCancelRefNo: instrumentBgDetails.bgFdrCancelRefNo,
            })
            .from(paymentInstruments)
            .innerJoin(paymentRequests, eq(paymentRequests.id, paymentInstruments.requestId))
            .leftJoin(instrumentBgDetails, eq(instrumentBgDetails.instrumentId, paymentInstruments.id))
            .leftJoin(tenderInfos, and(
                eq(tenderInfos.id, paymentRequests.tenderId),
                ne(paymentRequests.tenderId, 0)
            ))
            .leftJoin(statuses, eq(statuses.id, tenderInfos.status))
            .leftJoin(users, eq(users.id, paymentRequests.requestedBy))
            .where(and(
                eq(paymentInstruments.id, id),
                eq(paymentInstruments.instrumentType, 'BG'),
                eq(paymentInstruments.isActive, true)
            ))
            .limit(1);

        if (!result) {
            throw new NotFoundException(`Payment Instrument with ID ${id} not found`);
        }

        let courierDetails: {
            id: number;
            toOrg: string;
            toName: string;
            toAddr: string;
            toPin: string;
            toMobile: string;
            empFrom: number;
            empFromName: string | null;
            delDate: unknown;
            urgency: number;
            courierDocs: unknown;
            courierProvider: string | null;
            docketNo: string | null;
            docketSlip: string | null;
            status: number | null;
        } | null = null;
        let courierDocs: string[] = [];
        if (result.reqNo) {
            const courierId = Number(result.reqNo);
            if (!isNaN(courierId)) {
                const [courier] = await this.db
                    .select()
                    .from(couriers)
                    .where(eq(couriers.id, courierId))
                    .limit(1);
                if (courier) {
                    let empFromName: string | null = null;
                    if (courier.empFrom) {
                        const [sender] = await this.db
                            .select({ name: users.name })
                            .from(users)
                            .where(eq(users.id, courier.empFrom))
                            .limit(1);
                        empFromName = sender?.name ?? null;
                    }
                    courierDetails = {
                        id: courier.id,
                        toOrg: courier.toOrg,
                        toName: courier.toName,
                        toAddr: courier.toAddr,
                        toPin: courier.toPin,
                        toMobile: courier.toMobile,
                        empFrom: courier.empFrom,
                        empFromName,
                        delDate: courier.delDate,
                        urgency: courier.urgency,
                        courierDocs: courier.courierDocs,
                        courierProvider: courier.courierProvider,
                        docketNo: courier.docketNo,
                        docketSlip: courier.docketSlip,
                        status: courier.status,
                    };
                }
            }
        }

        // Documents uploaded with the Accounts Form 2 courier dispatch live in
        // payment_instruments.courier_address_json; the shared couriers row is
        // only a fallback for older records.
        const rawJson = result.courierAddressJson;
        const jsonDocs = rawJson !== null && typeof rawJson === 'object' && 'docs' in rawJson
            ? (rawJson as { docs?: unknown }).docs
            : undefined;
        const fallbackDocs = this.parseStringArray(
            courierDetails?.courierDocs ?? null
        );
        courierDocs = Array.isArray(jsonDocs) && jsonDocs.length > 0
            ? jsonDocs.filter((d): d is string => typeof d === 'string')
            : (fallbackDocs ?? []);

        // Resolve the courier sender name from `courier_address_json.empFrom`
        // even when no shared `couriers` row is linked yet (e.g. req_no is
        // empty), so the UI can display the name instead of the raw user ID.
        const courierAddressJson = await this.resolveCourierAddressJsonSender(
            result.courierAddressJson,
            courierDetails ?? undefined,
        );

        const currentStep = Number(result.action ?? 0);
        const hasAccountsForm1Data = currentStep >= 1;
        const hasAccountsForm2Data = currentStep >= 2;
        const hasAccountsForm3Data = currentStep >= 3;
        const hasExtensionData = !!(result.extendedAmount || result.extendedValidityDate
            || result.extendedClaimExpiryDate || result.extendedBankName
            || result.newStampChargeDeducted) || this.hasFileValue(result.extensionLetterPath);
        const hasExtensionModification = !!(result.extendedAmount || result.extendedValidityDate
            || result.extendedClaimExpiryDate || result.extendedBankName || result.newStampChargeDeducted);
        const hasReturnedData = !!(result.docketNo || result.courierNo)
            || this.hasFileValue(result.docketSlip);
        const hasRequestCancellationData = !!(result.coveringLetter || result.cancelRemark)
            || this.hasFileValue(result.stampCoveringLetter)
            || this.hasFileValue(result.cancellationLetterPath);
        const hasBgCancellationData = this.hasFileValue(result.cancellConfirm);
        const hasFdrCancellationData = !!(result.bgFdrCancelDate || result.bgFdrCancelAmount);

        const supporting = await this.resolveBgSupportingDocuments({
            projectId: result.projectId,
            tenderId: result.tenderId,
            bgPo: result.bgPo,
        });

        return {
            id: result.id,
            action: result.action,
            status: result.status,
            bgStatus: this.statusMap()[result.status] || result.status,
            tenderNo: result.tenderNo,
            tenderName: result.tenderName,
            tenderId: result.tenderId,
            projectId: result.projectId,
            requestId: result.requestId,
            requestType: result.requestType,
            requestDueDate: result.requestDueDate ? new Date(result.requestDueDate) : null,
            requestedByName: result.requestedByName,
            tenderDueDate: result.tenderDueDate ? new Date(result.tenderDueDate) : null,
            tenderStatusName: result.tenderStatusName,
            requestCreatedAt: result.requestCreatedAt ?? null,
            amount: result.amount ? Number(result.amount) : null,
            favouring: result.favouring,
            payableAt: result.payableAt,
            issueDate: result.issueDate ? new Date(result.issueDate) : null,
            expiryDate: result.expiryDate ? new Date(result.expiryDate) : null,
            validityDate: result.validityDate ? new Date(result.validityDate) : null,
            claimExpiryDate: result.claimExpiryDate ? new Date(result.claimExpiryDate) : null,
            claimExpiryDateBg: result.claimExpiryDate ? new Date(result.claimExpiryDate) : null,
            bgExpiryDate: result.bgExpiryDateBg ? new Date(result.bgExpiryDateBg) : null,
            bgClaim: result.bgClaim ? new Date(result.bgClaim) : null,
            bgNo: result.bgNo,
            bgDate: result.bgDate ? new Date(result.bgDate) : null,
            beneficiaryName: result.beneficiaryName,
            beneficiaryAddress: result.beneficiaryAddress,
            bankName: result.bankName,
            bgNeeds: result.bgNeeds,
            bgPurpose: result.bgPurpose,
            bgSoftCopy: result.bgSoftCopy,
            bgPo: result.bgPo,
            bgClientUser: result.bgClientUser,
            bgClientCp: result.bgClientCp,
            bgClientFin: result.bgClientFin,
            bgBankAcc: result.bgBankAcc,
            bgBankIfsc: result.bgBankIfsc,
            bgBankAccName: result.bgBankAccName,
            bankMailIds: result.bankMailIds ?? [],
            bankMailIdsCc: result.bankMailIdsCc ?? [],
            uniqueCode: result.uniqueCode,
            uniqueAdviceMessage: result.uniqueAdviceMessage,
            courierNo: result.courierNo,
            courierAddress: result.courierAddress,
            courierAddressJson,
            courierDocs,
            reqNo: result.reqNo,
            courierDetails,
            courierDeadline: result.courierDeadline ? Number(result.courierDeadline) : null,
            stampCharges: result.stampCharges ? Number(result.stampCharges) : null,
            sfmsCharges: result.sfmsCharges ? Number(result.sfmsCharges) : null,
            // Accounts Form 1 (request to bank)
            approveBg: result.approveBg,
            reasonReq: result.reasonReq,
            tlApprovalStatus: result.tlApprovalStatus,
            tlApprovalRemarks: result.tlApprovalRemarks,
            tlRejectedRemarks: result.tlRejectedRemarks,
            tlIncompleteRemarks: result.tlIncompleteRemarks,
            tlApprovedBy: result.tlApprovedBy,
            tlApprovedAt: result.tlApprovedAt,
            prefilledSignedBg: result.prefilledSignedBg,
            bgFormatTe: result.bgFormatTe,
            bgFormatTl: result.bgFormatTl,
            // Accounts Form 2 (after BG creation)
            bg2Remark: result.bg2Remark,
            bgUpload: result.bgUpload,
            bgSignedCoveringLetter: result.bgSignedCoveringLetter,
            prefilledAppDocx: result.prefilledAppDocx,
            coverLetterDocx: result.coverLetterDocx,
            envelopeSlip: result.envelopeSlip,
            authorizationLetterDocx: result.authorizationLetterDocx,
            authorizationPersons: result.authorizationPersons ?? [],
            // Accounts Form 3 (capture FDR details). fdrPer is returned as a
            // string because the form field is z.enum(['10','15','100']) and the
            // SelectField emits strings for it.
            fdrPer: result.fdrPer != null ? String(result.fdrPer) : null,
            fdrCopy: result.fdrCopy,
            sfmsConf: result.sfmsConf,
            bgChargeDeducted: result.bgChargeDeducted ? Number(result.bgChargeDeducted) : null,
            sfmsChargesDeducted: result.sfmsChargesDeducted ? Number(result.sfmsChargesDeducted) : null,
            stampChargesDeducted: result.stampChargesDeducted ? Number(result.stampChargesDeducted) : null,
            otherChargesDeducted: result.otherChargesDeducted ? Number(result.otherChargesDeducted) : null,
            docketNo: result.docketNo,
            generatedPdf: result.generatedPdf,
            cancelPdf: result.cancelPdf,
            docketSlip: result.docketSlip,
            coveringLetter: result.coveringLetter,
            extensionRequestPdf: result.extensionRequestPdf,
            cancellationRequestPdf: result.cancellationRequestPdf,
            extendedAmount: result.extendedAmount ? Number(result.extendedAmount) : null,
            extendedValidityDate: result.extendedValidityDate ? new Date(result.extendedValidityDate) : null,
            extendedClaimExpiryDate: result.extendedClaimExpiryDate ? new Date(result.extendedClaimExpiryDate) : null,
            extendedBankName: result.extendedBankName,
            extensionLetterPath: result.extensionLetterPath,
            cancellationLetterPath: result.cancellationLetterPath,
            newStampChargeDeducted: result.newStampChargeDeducted ? Number(result.newStampChargeDeducted) : null,
            fdrNo: result.fdrNo,
            fdrAmt: result.fdrAmt ? Number(result.fdrAmt) : null,
            fdrValidity: result.fdrValidity ? new Date(result.fdrValidity) : null,
            fdrRoi: result.fdrRoi ? Number(result.fdrRoi) : null,
            cancelRemark: result.cancelRemark,
            stampCoveringLetter: result.stampCoveringLetter,
            cancellConfirm: result.cancellConfirm,
            bgFdrCancelDate: result.bgFdrCancelDate,
            bgFdrCancelAmount: result.bgFdrCancelAmount ? Number(result.bgFdrCancelAmount) : null,
            bgFdrCancelRefNo: result.bgFdrCancelRefNo,
            hasAccountsForm1Data,
            hasAccountsForm2Data,
            hasAccountsForm3Data,
            hasExtensionData,
            hasExtensionModification,
            hasReturnedData,
            hasRequestCancellationData,
            hasBgCancellationData,
            hasFdrCancellationData,
            ...supporting,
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
                frequency: followUps.frequency,
                startFrom: followUps.startFrom,
                nextFollowUpDate: followUps.nextFollowUpDate,
                stopReason: followUps.stopReason,
                proofText: followUps.proofText,
                stopRemarks: followUps.stopRemarks,
                proofImagePath: followUps.proofImagePath,
                attachments: followUps.attachments,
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

        const contactRows = await this.db
            .select({
                name: followUpPersons.name,
                email: followUpPersons.email,
                phone: followUpPersons.phone,
                organisation: followUpPersons.organization,
            })
            .from(followUpPersons)
            .where(eq(followUpPersons.followUpId, result.id))
            .orderBy(asc(followUpPersons.createdAt));

        return {
            id: result.id,
            organisationName: result.partyName,
            area: result.area,
            amount: result.amount ? Number(result.amount) : null,
            contacts: contactRows.map((contact) => ({
                name: contact.name,
                email: contact.email,
                phone: contact.phone,
                org: contact.organisation,
            })),
            frequency: result.frequency,
            followupStartDate: result.startFrom ? new Date(result.startFrom) : null,
            nextFollowUpDate: result.nextFollowUpDate ? new Date(result.nextFollowUpDate) : null,
            stopReason: result.stopReason,
            proofText: result.proofText,
            stopRemarks: result.stopRemarks,
            proofImagePath: result.proofImagePath,
            attachments: result.attachments || [],
            assignmentStatus: result.assignmentStatus,
            createdAt: result.createdAt,
        };
    }
}
