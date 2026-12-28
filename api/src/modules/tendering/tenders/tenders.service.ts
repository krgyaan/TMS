import { bidSubmissions, emailLogs, tenderResultDetails, tenderResults, timerTrackers, tenderExtractions, biddingRequirementsJobs } from '@/db/schemas';
import { tenderInformation } from '@/db/schemas/tendering/tender-info-sheet.schema';
import { AppLogger } from '@/logger/app-logger.service';
import type { ValidatedUser } from '@/modules/auth/strategies/jwt.strategy';
import type { RecipientSource } from '@/modules/email/dto/send-email.dto';
import { EmailService } from '@/modules/email/email.service';
import { RecipientResolver } from '@/modules/email/recipient.resolver';
import { TenderNotificationService } from '@/modules/tendering/tender-notification.service';
import { TenderStatusHistoryService } from '@/modules/tendering/tender-status-history/tender-status-history.service';
import type { PaginatedResult, TenderForApproval, TenderForPayment, TenderForPhysicalDocs, TenderForRfq, TenderInfoWithNames, TenderReference } from '@/modules/tendering/types/shared.types';
import { TimersService } from '@/modules/timers/timers.service';
import { StatusCache } from '@/utils/status-cache';
import type { DbInstance } from '@db';
import { DRIZZLE } from '@db/database.module';
import { users } from '@db/schemas/auth/users.schema';
import { items } from '@db/schemas/master/items.schema';
import { locations } from '@db/schemas/master/locations.schema';
import { organizations } from '@db/schemas/master/organizations.schema';
import { statuses } from '@db/schemas/master/statuses.schema';
import { websites } from '@db/schemas/master/websites.schema';
import { tenderInfos, type NewTenderInfo, type TenderInfo } from '@db/schemas/tendering/tenders.schema';
import { leadEnquiries } from '@db/schemas/crm/lead-enquiries.schema';
import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { FileUploadService } from '@/modules/file-upload/file-upload.service';
import { buildFileServeUrl, resolveTenderDocumentPaths } from '@/utils/tender-documents.util';
import * as fs from 'fs';
import * as path from 'path';
import { and, asc, desc, eq, ilike, inArray, isNull, not, notInArray, or, sql, SQL } from 'drizzle-orm';

export type TenderListFilters = {
    statusIds?: number[];
    category?: string;
    unallocated?: boolean;
    page?: number;
    limit?: number;
    search?: string;
    teamId?: number;
    assignedTo?: number;
    sortBy?: string;
    sortOrder?: 'asc' | 'desc';
    user?: ValidatedUser;
};

@Injectable()
export class TenderInfosService {
    private readonly logger;

    constructor(
        private readonly appLogger: AppLogger,
        @Inject(DRIZZLE) private readonly db: DbInstance,
        private readonly tenderStatusHistoryService: TenderStatusHistoryService,
        private readonly emailService: EmailService,
        private readonly recipientResolver: RecipientResolver,
        private readonly timersService: TimersService,
        private readonly configService: ConfigService,
        private readonly fileUploadService: FileUploadService,
        private readonly tenderNotification: TenderNotificationService,
    ) {
        this.logger = this.appLogger.withContext(TenderInfosService.name);
    }

    static getExcludeStatusCondition(categories: string[]) {
        const statusIds = categories
            .flatMap((cat) => StatusCache.getIds(cat))
            .filter(Boolean);

        return notInArray(tenderInfos.status, statusIds);
    }

    static getIncludeStatusCondition(categories: string[]) {
        const statusIds = categories
            .flatMap((cat) => StatusCache.getIds(cat))
            .filter(Boolean);
        return inArray(tenderInfos.status, statusIds);
    }

    static getActiveCondition() {
        return eq(tenderInfos.deleteStatus, 0);
    }

    /**
     * A tender is unallocated when it has no team member yet (default/unread
     * status). These tenders have their own dashboard tab and must be kept out
     * of the preparation list, otherwise they appear in both tabs.
     */
    static getUnallocatedCondition() {
        return or(
            and(isNull(tenderInfos.teamMember), eq(tenderInfos.status, 1)),
            eq(tenderInfos.status, 0)
        )! as SQL;
    }

    static getApprovedCondition() {
        return eq(tenderInfos.tlStatus, 1);
    }

    static getRaApplicableCondition() {
        return eq(tenderInformation.reverseAuctionApplicable, 'Yes');
    }

    static getBaseFilters() {
        return and(
            this.getActiveCondition(),
            this.getApprovedCondition(),
            this.getExcludeStatusCondition(['lost'])
        );
    }

    private mapJoinedRow = (row: {
        tenderInfos: typeof tenderInfos.$inferSelect;
        users: { name: string | null; username: string | null } | null;
        statuses: { name: string | null } | null;
        items: { name: string | null } | null;
        organizations: { name: string | null; acronym: string | null } | null;
        locations: { name: string | null; state: string | null } | null;
        websites: { name: string | null; url: string | null } | null;
        bidSubmissionsDate?: Date | null;
        resultDate?: Date | null;
        enquiryId?: number | null;
    }): TenderInfoWithNames => {
        const t = row.tenderInfos;
        return {
            ...t,
            organizationName: row.organizations?.name ?? null,
            organizationAcronym: row.organizations?.acronym ?? null,
            itemName: row.items?.name ?? null,
            teamMemberName: row.users?.name ?? null,
            teamMemberUsername: row.users?.username ?? null,
            statusName: row.statuses?.name ?? null,
            locationName: row.locations?.name ?? null,
            locationState: row.locations?.state ?? null,
            websiteName: row.websites?.name ?? null,
            websiteLink: row.websites?.url ?? null,
            bidSubmissionDate: row.bidSubmissionsDate ? new Date(row.bidSubmissionsDate) : null,
            resultDate: row.resultDate ? new Date(row.resultDate) : null,
            enquiryId: row.enquiryId ?? null,
        };
    };

    private getDefaultSortByCategory(category?: string): SQL<unknown> {
        switch (category) {
            case 'did-not-bid':
                return sql`${tenderInfos.dueDate} DESC NULLS LAST`;

            case 'tenders-bid':
                return sql`${bidSubmissions.submissionDatetime} DESC NULLS LAST`;

            case 'tender-won':
                return sql`(SELECT MAX(${tenderResultDetails.resultUploadedAt}) FROM ${tenderResultDetails} WHERE ${tenderResultDetails.tenderResultId} = ${tenderResults.id}) DESC NULLS LAST`;

            case 'tender-lost':
                return sql`(SELECT MAX(${tenderResultDetails.resultUploadedAt}) FROM ${tenderResultDetails} WHERE ${tenderResultDetails.tenderResultId} = ${tenderResults.id}) DESC NULLS LAST`;

            default:
                return sql`${tenderInfos.dueDate} ASC NULLS LAST`;
        }
    }

    async exists(id: number): Promise<boolean> {
        const [result] = await this.db
            .select({ id: tenderInfos.id })
            .from(tenderInfos)
            .where(eq(tenderInfos.id, id))
            .limit(1);

        return !!result;
    }

    async validateExists(id: number): Promise<TenderInfo> {
        const [tender] = await this.db
            .select()
            .from(tenderInfos)
            .where(and(eq(tenderInfos.id, id), eq(tenderInfos.deleteStatus, 0)))
            .limit(1);

        if (!tender) {
            throw new NotFoundException(`Tender with ID ${id} not found`);
        }

        return tender;
    }

    async validateApproved(id: number): Promise<TenderInfo> {
        const [tender] = await this.db
            .select()
            .from(tenderInfos)
            .where(
                and(
                    eq(tenderInfos.id, id),
                    eq(tenderInfos.deleteStatus, 0),
                    eq(tenderInfos.tlStatus, 1)
                )
            )
            .limit(1);

        if (!tender) {
            throw new NotFoundException(
                `Tender with ID ${id} not found or not approved`
            );
        }

        return tender;
    }

    async getReference(id: number): Promise<TenderReference> {
        const [row] = await this.db
            .select({
                id: tenderInfos.id,
                tenderNo: tenderInfos.tenderNo,
                tenderName: tenderInfos.tenderName,
                dueDate: tenderInfos.dueDate,
                organizationName: organizations.name,
                organizationAcronym: organizations.acronym,
                teamMemberName: users.name,
                statusName: statuses.name,
            })
            .from(tenderInfos)
            .leftJoin(organizations, eq(organizations.id, tenderInfos.organization))
            .leftJoin(users, eq(users.id, tenderInfos.teamMember))
            .leftJoin(statuses, eq(statuses.id, tenderInfos.status))
            .where(eq(tenderInfos.id, id))
            .limit(1);

        if (!row) {
            throw new NotFoundException(`Tender with ID ${id} not found`);
        }

        return row as TenderReference;
    }

    async getTenderForPayment(id: number): Promise<TenderForPayment> {
        const [row] = await this.db
            .select({
                id: tenderInfos.id,
                tenderNo: tenderInfos.tenderNo,
                tenderName: tenderInfos.tenderName,
                gstValues: tenderInfos.gstValues,
                tenderFees: tenderInfos.tenderFees,
                emd: tenderInfos.emd,
                dueDate: tenderInfos.dueDate,
                organizationName: organizations.name,
                teamMemberName: users.name,
            })
            .from(tenderInfos)
            .leftJoin(organizations, eq(organizations.id, tenderInfos.organization))
            .leftJoin(users, eq(users.id, tenderInfos.teamMember))
            .where(and(eq(tenderInfos.id, id), eq(tenderInfos.deleteStatus, 0)))
            .limit(1);

        if (!row) {
            throw new NotFoundException(`Tender with ID ${id} not found`);
        }

        return row as TenderForPayment;
    }

    async getTenderForRfq(id: number): Promise<TenderForRfq> {
        const [row] = await this.db
            .select({
                id: tenderInfos.id,
                tenderNo: tenderInfos.tenderNo,
                tenderName: tenderInfos.tenderName,
                teamMember: tenderInfos.teamMember,
                teamMemberName: users.name,
                status: tenderInfos.status,
                statusName: statuses.name,
                itemName: items.name,
                rfqTo: tenderInfos.rfqTo,
                dueDate: tenderInfos.dueDate,
            })
            .from(tenderInfos)
            .leftJoin(users, eq(users.id, tenderInfos.teamMember))
            .leftJoin(statuses, eq(statuses.id, tenderInfos.status))
            .leftJoin(items, eq(items.id, tenderInfos.item))
            .where(and(eq(tenderInfos.id, id), eq(tenderInfos.deleteStatus, 0)))
            .limit(1);

        if (!row) {
            throw new NotFoundException(`Tender with ID ${id} not found`);
        }

        return row as TenderForRfq;
    }

    async getTenderForPhysicalDocs(id: number): Promise<TenderForPhysicalDocs> {
        const [row] = await this.db
            .select({
                id: tenderInfos.id,
                tenderNo: tenderInfos.tenderNo,
                tenderName: tenderInfos.tenderName,
                courierAddress: tenderInfos.courierAddress,
                teamMemberName: users.name,
                statusName: statuses.name,
                dueDate: tenderInfos.dueDate,
            })
            .from(tenderInfos)
            .leftJoin(users, eq(users.id, tenderInfos.teamMember))
            .leftJoin(statuses, eq(statuses.id, tenderInfos.status))
            .where(and(eq(tenderInfos.id, id), eq(tenderInfos.deleteStatus, 0)))
            .limit(1);

        if (!row) {
            throw new NotFoundException(`Tender with ID ${id} not found`);
        }

        return row as TenderForPhysicalDocs;
    }

    async getTenderForApproval(id: number): Promise<TenderForApproval> {
        const [row] = await this.db
            .select({
                id: tenderInfos.id,
                tenderNo: tenderInfos.tenderNo,
                tenderName: tenderInfos.tenderName,
                item: tenderInfos.item,
                itemName: items.name,
                gstValues: tenderInfos.gstValues,
                tenderFees: tenderInfos.tenderFees,
                emd: tenderInfos.emd,
                teamMember: tenderInfos.teamMember,
                teamMemberName: users.name,
                dueDate: tenderInfos.dueDate,
                status: tenderInfos.status,
                statusName: statuses.name,
                tlStatus: tenderInfos.tlStatus,
            })
            .from(tenderInfos)
            .leftJoin(users, eq(users.id, tenderInfos.teamMember))
            .leftJoin(statuses, eq(statuses.id, tenderInfos.status))
            .leftJoin(items, eq(items.id, tenderInfos.item))
            .where(and(eq(tenderInfos.id, id), eq(tenderInfos.deleteStatus, 0)))
            .limit(1);

        if (!row) {
            throw new NotFoundException(`Tender with ID ${id} not found`);
        }

        return row as TenderForApproval;
    }

    async findByIds(ids: number[]): Promise<TenderInfoWithNames[]> {
        if (ids.length === 0) return [];

        const rows = await this.getBaseQueryBuilder().where(
            and(inArray(tenderInfos.id, ids), eq(tenderInfos.deleteStatus, 0))
        );

        return rows.map((row) =>
            this.mapJoinedRow({
                tenderInfos: row.tenderInfos,
                users: row.users,
                statuses: row.statuses,
                items: row.items,
                organizations: row.organizations,
                locations: row.locations,
                websites: row.websites,
                enquiryId: row.enquiryId,
            })
        );
    }

    private getTenderBaseSelect() {
        return {
            tenderInfos,
            users: {
                name: users.name,
                username: users.username,
                isActive: users.isActive,
            },
            statuses: {
                id: statuses.id,
                name: statuses.name,
            },
            items: {
                id: items.id,
                name: items.name,
            },
            organizations: {
                acronym: organizations.acronym,
                name: organizations.name,
            },
            locations: {
                state: locations.state,
                name: locations.name,
            },
            websites: {
                name: websites.name,
                url: websites.url,
            },
            bidSubmissionDate: bidSubmissions.submissionDatetime,
            resultDate: sql<Date | null>`(SELECT MAX(${tenderResultDetails.resultUploadedAt}) FROM ${tenderResultDetails} WHERE ${tenderResultDetails.tenderResultId} = ${tenderResults.id})`,
            enquiryId: sql<number | null>`(SELECT le.id FROM lead_enquiries le WHERE le.tender_id = ${tenderInfos.id} LIMIT 1)`,
        };
    }

    private getBaseQueryBuilder() {
        return this.db
            .select(this.getTenderBaseSelect())
            .from(tenderInfos)
            .leftJoin(users, eq(users.id, tenderInfos.teamMember))
            .leftJoin(statuses, eq(statuses.id, tenderInfos.status))
            .leftJoin(items, eq(items.id, tenderInfos.item))
            .leftJoin(organizations, eq(organizations.id, tenderInfos.organization))
            .leftJoin(locations, eq(locations.id, tenderInfos.location))
            .leftJoin(bidSubmissions, eq(bidSubmissions.tenderId, tenderInfos.id))
            .leftJoin(tenderResults, eq(tenderResults.tenderId, tenderInfos.id))
            .leftJoin(websites, eq(websites.id, tenderInfos.website));
    }

    async findAll(filters?: TenderListFilters): Promise<PaginatedResult<TenderInfoWithNames>> {
        const page = filters?.page || 1;
        const limit = filters?.limit || 50;
        const offset = (page - 1) * limit;

        // 1. Build Where Conditions
        const conditions = [eq(tenderInfos.deleteStatus, 0)];

        if (filters?.unallocated) {
            conditions.push(TenderInfosService.getUnallocatedCondition());
        } else {
            let statusIdsToUse: number[] = [];
            if (filters?.category) {
                statusIdsToUse = StatusCache.getIds(filters.category);
            } else if (filters?.statusIds?.length) {
                statusIdsToUse = filters.statusIds;
            }

            if (statusIdsToUse.length > 0) {
                conditions.push(inArray(tenderInfos.status, statusIdsToUse));
            }

            // Unallocated tenders live in their own tab; don't also show them
            // under preparation (status 0 is categorised as 'prep').
            if (filters?.category === 'prep') {
                conditions.push(not(TenderInfosService.getUnallocatedCondition()));
            }
        }

        // Apply role and team-based filtering
        // Uses canSwitchTeams and dataScope instead of hardcoded role IDs so
        // any role configured with canSwitchTeams: true gets team-switching access.
        if (filters?.user) {
            const user = filters.user;
            if (user.canSwitchTeams && !filters?.unallocated && filters?.teamId !== undefined && filters?.teamId !== null) {
                // User switched to a specific team via the sidebar team switcher
                conditions.push(eq(tenderInfos.team, filters.teamId));
            } else if (user.dataScope === 'all') {
                // Super User or Admin without a specific team selected: show all
            } else if (user.dataScope === 'team') {
                // Team-scoped roles: filter by primary team
                if (user.teamId) {
                    conditions.push(eq(tenderInfos.team, user.teamId));
                }
            } else {
                // Self-scoped roles: show only own records
                conditions.push(eq(tenderInfos.teamMember, user.sub));
            }
        }

        if (filters?.search) {
            const searchStr = `%${filters.search}%`;
            conditions.push(
                sql`(
                    ${tenderInfos.tenderNo} ILIKE ${searchStr} OR
                    ${tenderInfos.tenderName} ILIKE ${searchStr} OR
                    ${tenderInfos.gstValues}::text ILIKE ${searchStr} OR
                    ${tenderInfos.emd}::text ILIKE ${searchStr} OR
                    ${tenderInfos.dueDate}::text ILIKE ${searchStr} OR
                    ${users.name} ILIKE ${searchStr} OR
                    ${organizations.name} ILIKE ${searchStr} OR
                    ${statuses.name} ILIKE ${searchStr}
                )`
            );
        }

        // assignedTo filter (for explicit user filtering, typically not used with role-based filtering)
        if (!filters?.unallocated && filters?.assignedTo !== undefined && filters?.assignedTo !== null) {
            conditions.push(eq(tenderInfos.teamMember, filters.assignedTo));
        }

        const whereClause = and(...conditions);

        // 2. Get Total Count
        // Use same joins as data query when searching joined table fields
        let countQuery: any = this.db
            .select({ count: sql<number>`count(distinct ${tenderInfos.id})` })
            .from(tenderInfos);

        // Add joins if search is being used (searches in joined tables)
        if (filters?.search) {
            countQuery = countQuery
                .leftJoin(users, eq(users.id, tenderInfos.teamMember))
                .leftJoin(organizations, eq(organizations.id, tenderInfos.organization))
                .leftJoin(statuses, eq(statuses.id, tenderInfos.status));
        }

        const [countResult] = await countQuery.where(whereClause);
        const total = Number(countResult?.count || 0);

        // 3. Determine sorting
        let orderByClause: SQL<unknown>;

        if (filters?.sortBy) {
            const sortFn = filters.sortOrder === 'desc' ? desc : asc;

            switch (filters.sortBy) {
                case 'dueDate':
                    orderByClause = sortFn(tenderInfos.dueDate);
                    break;
                case 'gstValues':
                    orderByClause = sortFn(tenderInfos.gstValues);
                    break;
                case 'tenderFees':
                    orderByClause = sortFn(tenderInfos.tenderFees);
                    break;
                case 'emd':
                    orderByClause = sortFn(tenderInfos.emd);
                    break;
                case 'tenderNo':
                    orderByClause = sortFn(tenderInfos.tenderNo);
                    break;
                case 'tenderName':
                    orderByClause = sortFn(tenderInfos.tenderName);
                    break;
                case 'teamMemberName':
                    orderByClause = sortFn(users.name);
                    break;
                case 'statusName':
                    orderByClause = sortFn(statuses.name);
                    break;
                case 'itemName':
                    orderByClause = sortFn(items.name);
                    break;
                case 'organizationName':
                    orderByClause = sortFn(organizations.name);
                    break;
                case 'resultDate':
                    orderByClause = sortFn(sql`(SELECT MAX(${tenderResultDetails.resultUploadedAt}) FROM ${tenderResultDetails} WHERE ${tenderResultDetails.tenderResultId} = ${tenderResults.id})`);
                    break;
                case 'submissionDate':
                    orderByClause = sortFn(bidSubmissions.submissionDatetime);
                    break;
                default:
                    orderByClause = this.getDefaultSortByCategory(filters?.sortBy);
            }
        } else {
            // Default sorting based on category
            orderByClause = this.getDefaultSortByCategory(filters?.sortBy);
        }

        // 4. Get Data (Paginated) - Sort BEFORE pagination
        const rows = await this.getBaseQueryBuilder()
            .where(whereClause)
            .orderBy(orderByClause)
            .limit(limit)
            .offset(offset);

        // 5. Map Data
        const data = rows.map((row) =>
            this.mapJoinedRow({
                tenderInfos: row.tenderInfos,
                users: row.users,
                statuses: row.statuses,
                items: row.items,
                organizations: row.organizations,
                locations: row.locations,
                websites: row.websites,
                bidSubmissionsDate: row.bidSubmissionDate,
                resultDate: row.resultDate,
                enquiryId: row.enquiryId,
            })
        );

        return {
            data,
            meta: {
                total,
                page,
                limit,
                totalPages: Math.ceil(total / limit),
            },
        };
    }

    async findById(id: number): Promise<TenderInfoWithNames | null> {
        const rows = await this.getBaseQueryBuilder()
            .where(eq(tenderInfos.id, id))
            .limit(1);

        const row = rows[0];
        if (!row) return null;

        return this.mapJoinedRow({
            tenderInfos: row.tenderInfos,
            users: row.users,
            statuses: row.statuses,
            items: row.items,
            organizations: row.organizations,
            locations: row.locations,
            websites: row.websites,
            enquiryId: row.enquiryId,
        });
    }

    async findPaymentDetails(id: number) {
        const tender = await this.db
            .select({
                id: tenderInfos.id,
                tenderNo: tenderInfos.tenderNo,
                tenderName: tenderInfos.tenderName,
                teamMemberName: users.name,
                dueDate: tenderInfos.dueDate,
                emd: tenderInfos.emd,
                emdMode: tenderInfos.emdMode,
                tenderFees: tenderInfos.tenderFees,
                tenderFeeMode: tenderInfos.tenderFeeMode,
                processingFeeMode: tenderInfos.processingFeeMode,
            })
            .from(tenderInfos)
            .leftJoin(users, eq(tenderInfos.teamMember, users.id))
            .where(eq(tenderInfos.id, id))
            .limit(1);

        if (tender.length === 0) {
            return null;
        }

        const infoSheet = await this.db
            .select({
                processingFeeAmount: tenderInformation.processingFeeAmount,
                courierName: tenderInformation.courierName,
                courierPhone: tenderInformation.courierPhone,
                courierAddress: tenderInformation.courierAddress,
                courierAddressLine1: tenderInformation.courierAddressLine1,
                courierAddressLine2: tenderInformation.courierAddressLine2,
                courierCity: tenderInformation.courierCity,
                courierState: tenderInformation.courierState,
                courierPincode: tenderInformation.courierPincode,
            })
            .from(tenderInformation)
            .where(eq(tenderInformation.tenderId, id))
            .limit(1);

        return {
            ...tender[0],
            ...(infoSheet.length > 0 ? infoSheet[0] : {}),
        };
    }

    async create(data: NewTenderInfo, createdBy: number): Promise<TenderInfo> {
        const rows = await this.db.insert(tenderInfos).values(data).returning();
        const newTender = rows[0];
        this.logger.log(`New tender created: ${newTender.id}`);

        // Track initial status (status = 1) automatically
        const initialStatus = data.status ?? 1;
        await this.tenderStatusHistoryService.trackStatusChange(
            newTender.id as number, initialStatus, createdBy, null, 'Tender created'
        );

        // Send WhatsApp notification to the allocated team's group
        if (newTender.teamMember) {
            this.notifyTenderAllocatedWhatsapp(newTender, newTender.teamMember);
        }

        // Send email notification
        try {
            await this.sendTenderCreatedEmail(newTender.id as number, data, createdBy);
        } catch (error) {
            this.logger.error(`Failed to send tender created email for tender ${newTender.id}: ${error instanceof Error ? error.message : String(error)}`);
        }

        // START TIMER: Start the initial tender_info_sheet timer
        try {
            this.logger.log(`Starting timer for tender ${newTender.id}`);
            await this.timersService.startTimer({
                entityType: 'TENDER',
                entityId: newTender.id as number,
                stage: 'tender_info_sheet',
                userId: createdBy,
                assignedUserId: newTender.teamMember ?? createdBy,
                timerConfig: {
                    type: 'FIXED_DURATION',
                    durationHours: 72
                },
                metadata: {
                    createdBy,
                    tenderNo: newTender.tenderNo,
                    dueDate: newTender.dueDate
                }
            });
            this.logger.log(`Started timer for tender ${newTender.id}`);
        } catch (error) {
            if (error instanceof ConflictException) {
                this.logger.warn(`Timer already running for tender ${newTender.id} — skipping`);
            } else {
                this.logger.error(`Failed to start timer for tender ${newTender.id}:`, error);
            }
        }

        return newTender;
    }

    async update(id: number, data: Partial<NewTenderInfo>, updatedBy: number): Promise<TenderInfo> {
        // Get current tender before update
        const currentTender = await this.findById(id);
        if (!currentTender) {
            throw new NotFoundException(`Tender with ID ${id} not found`);
        }

        const rows = await this.db
            .update(tenderInfos)
            .set({ ...data, updatedAt: new Date() })
            .where(eq(tenderInfos.id, id))
            .returning();

        if (!rows[0]) {
            throw new NotFoundException(`Tender with ID ${id} not found`);
        }

        // Invalidate extractions and bidding requirements if documents changed without deleting user-edited values
        const documentsChanged = data.documents !== undefined && data.documents !== currentTender.documents;
        if (documentsChanged) {
            this.logger.log(`Tender ${id} documents updated. Invalidating extractions and bidding requirements.`);
            try {
                await this.db
                    .update(tenderExtractions)
                    .set({
                        extractionVersion: 'stale',
                        updatedAt: new Date(),
                    })
                    .where(eq(tenderExtractions.tenderId, id));

                await this.db
                    .update(biddingRequirementsJobs)
                    .set({
                        status: 'stale',
                        updatedAt: new Date(),
                    })
                    .where(eq(biddingRequirementsJobs.tenderId, id));
            } catch (invalErr: any) {
                this.logger.error(`Failed to mark extractions/jobs stale for tender ${id}: ${invalErr?.message}`);
            }
        }

        // Keep the linked enquiry's connected fields in sync
        if (currentTender.enquiryId) {
            const enquirySync: {
                enqName?: string;
                enquiryNumber?: string;
                organisationId?: number | null;
                organizationName?: string | null;
                itemId?: number;
                locationCode?: string;
                approxValue?: number;
                dueDate?: Date | null;
                enquiryFile?: string | null;
                updatedAt: Date;
            } = { updatedAt: new Date() };

            if (data.tenderName !== undefined) enquirySync.enqName = data.tenderName;
            if (data.tenderNo !== undefined) enquirySync.enquiryNumber = data.tenderNo;
            if (data.item !== undefined) enquirySync.itemId = data.item;
            if (data.location !== undefined) enquirySync.locationCode = data.location != null ? String(data.location) : undefined;
            if (data.gstValues !== undefined) {
                const numeric = Number(data.gstValues);
                enquirySync.approxValue = Number.isNaN(numeric) ? 0 : numeric;
            }
            if (data.dueDate !== undefined) enquirySync.dueDate = data.dueDate ? new Date(data.dueDate) : null;
            if (data.documents !== undefined) enquirySync.enquiryFile = data.documents;
            if (data.organization !== undefined) {
                enquirySync.organisationId = data.organization;
                if (data.organization != null) {
                    const [orgRow] = await this.db
                        .select({ name: organizations.name })
                        .from(organizations)
                        .where(eq(organizations.id, data.organization))
                        .limit(1);
                    enquirySync.organizationName = orgRow?.name ?? null;
                } else {
                    enquirySync.organizationName = null;
                }
            }

            await this.db
                .update(leadEnquiries)
                .set(enquirySync)
                .where(eq(leadEnquiries.id, currentTender.enquiryId));
        }

        // Get updated tender with names
        const updatedTender = await this.findById(id);
        if (updatedTender) {
            // Send email notification for major updates
            await this.sendTenderUpdateEmail(currentTender, updatedTender, data, updatedBy);
        }

        // If a team member is being assigned, reassign the existing info-sheet timer
        // (keeping its original timing) ONLY when the info sheet has not been filled yet.
        if (data.teamMember && currentTender.teamMember !== data.teamMember) {
            // Send WhatsApp notification to the (re)allocated team's group
            this.notifyTenderAllocatedWhatsapp(updatedTender ?? rows[0], data.teamMember);

            try {
                const infoSheetFilled = await this.isInfoSheetFilled(id);
                if (infoSheetFilled) {
                    this.logger.log(`Info sheet already filled for tender ${id} — skipping timer start/reassign`);
                } else {
                    const existingTimer = await this.timersService.getTimer('TENDER', id, 'tender_info_sheet');
                    if (existingTimer && ['running', 'paused'].includes(existingTimer.status)) {
                        this.logger.log(`Assigning team member — reassigning existing timer for tender ${id}`);
                        await this.timersService.reassignTimer({
                            entityType: 'TENDER',
                            entityId: id,
                            stage: 'tender_info_sheet',
                            assignedUserId: data.teamMember,
                            userId: updatedBy,
                            reason: 'Tender reassigned to another team member',
                        });
                        this.logger.log(`Reassigned timer for tender ${id}`);
                    } else {
                        this.logger.log(`Assigning team member — starting info-sheet timer for tender ${id}`);
                        await this.timersService.startTimer({
                            entityType: 'TENDER',
                            entityId: id,
                            stage: 'tender_info_sheet',
                            userId: updatedBy,
                            assignedUserId: data.teamMember,
                            timerConfig: {
                                type: 'FIXED_DURATION',
                                durationHours: 72,
                            },
                            metadata: {
                                createdBy: updatedBy,
                                tenderNo: rows[0].tenderNo,
                                dueDate: rows[0].dueDate,
                            },
                        });
                        this.logger.log(`Started timer for tender ${id}`);
                    }
                }
            } catch (error) {
                if (error instanceof ConflictException) {
                    this.logger.warn(`Timer already running for tender ${id} — skipping`);
                } else {
                    this.logger.error(`Failed to reassign/start timer for tender ${id}:`, error);
                }
            }
        }

        return rows[0];
    }

    private async isInfoSheetFilled(tenderId: number): Promise<boolean> {
        const [row] = await this.db
            .select({ id: tenderInformation.id })
            .from(tenderInformation)
            .where(eq(tenderInformation.tenderId, tenderId))
            .limit(1);
        return Boolean(row);
    }

    async delete(id: number): Promise<void> {
        const now = new Date();

        // Soft delete tender
        const result = await this.db
            .update(tenderInfos)
            .set({
                deleteStatus: 1,
            })
            .where(eq(tenderInfos.id, id))
            .returning();

        if (!result[0]) {
            throw new NotFoundException(`Tender with ID ${id} not found`);
        }

        // Cancel all running timers for this tender
        await this.db
            .update(timerTrackers)
            .set({
                status: 'cancelled',
                endedAt: now,
                pausedAt: null,
                updatedAt: now,
            })
            .where(
                and(
                    eq(timerTrackers.entityType, 'TENDER'),
                    eq(timerTrackers.entityId, id),
                    eq(timerTrackers.status, 'running')
                )
            );
    }

    /**
     * Update tender status manually with comment
     */
    async updateStatus(
        tenderId: number,
        newStatus: number,
        changedBy: number,
        comment: string
    ): Promise<TenderInfo> {
        const currentTender = await this.validateExists(tenderId);
        const prevStatus = currentTender.status;

        if (prevStatus === newStatus) {
            throw new BadRequestException('Status is already set to this value');
        }

        // Get status names
        const [oldStatusRow, newStatusRow] = await Promise.all([
            this.db.select({ name: statuses.name }).from(statuses).where(eq(statuses.id, prevStatus)).limit(1),
            this.db.select({ name: statuses.name }).from(statuses).where(eq(statuses.id, newStatus)).limit(1),
        ]);

        // Update status in transaction
        const updated = await this.db.transaction(async (tx) => {
            // Update tender status
            const [updatedTender] = await tx
                .update(tenderInfos)
                .set({ status: newStatus, updatedAt: new Date() })
                .where(eq(tenderInfos.id, tenderId))
                .returning();

            if (!updatedTender) {
                throw new NotFoundException(`Tender with ID ${tenderId} not found`);
            }

            // Track status change
            await this.tenderStatusHistoryService.trackStatusChange(
                tenderId,
                newStatus,
                changedBy,
                prevStatus,
                comment
            );

            return updatedTender;
        });

        // Send email notification for status update
        // await this.sendTenderStatusUpdateEmail(tenderId, oldStatusName, newStatusName, comment, changedBy);

        return updated;
    }

    /**
     * Helper method to send email notifications
     */
    private async sendEmail(
        eventType: string,
        tenderId: number,
        fromUserId: number,
        subject: string,
        template: string,
        data: Record<string, any>,
        recipients: { to?: RecipientSource[]; cc?: RecipientSource[] }
    ) {
        try {
            await this.emailService.sendTenderEmail({
                tenderId,
                eventType,
                fromUserId,
                to: recipients.to || [],
                cc: recipients.cc,
                subject,
                template,
                data,
            });
        } catch (error) {
            this.logger.error(`Failed to send email for tender ${tenderId}: ${error instanceof Error ? error.message : String(error)}`);
        }
    }

    /**
     * Notify the allocated team's WhatsApp group about a tender allocation.
     * Fire-and-forget — never blocks or throws into the caller.
     */
    private notifyTenderAllocatedWhatsapp(tender: { id: number; team: number; teamMember: number | null; tenderName: string | null; tenderNo: string | null; dueDate: Date | null; gstValues: string | null }, teamMemberId: number): void {
        if (!tender || !tender.team || !teamMemberId) return;

        const due = tender.dueDate ? new Date(tender.dueDate) : null;
        const pad = (n: number) => String(n).padStart(2, '0');
        const dueDate = due
            ? `${pad(due.getDate())}-${pad(due.getMonth() + 1)}-${due.getFullYear()} ${pad(due.getHours())}:${pad(due.getMinutes())}`
            : 'Not specified';

        const tenderValue = tender.gstValues ? `₹${Number(tender.gstValues).toLocaleString('en-IN')}` : 'Not specified';

        void this.recipientResolver
            .getUserById(teamMemberId)
            .then(async (member) => {
                if (!member) return;
                await this.tenderNotification.notifyTenderAllocated({
                    teamId: tender.team,
                    teamMemberId,
                    teName: member.name,
                    tenderName: tender.tenderName,
                    tenderNo: tender.tenderNo,
                    dueDate,
                    tenderValue,
                    tenderId: tender.id,
                });
            })
            .catch((error) => {
                this.logger.error(`Tender allocation WhatsApp notification failed for tender ${tender.id}: ${error instanceof Error ? error.message : String(error)}`);
            });
    }

    /**
     * Get coordinator name for a team
     */
    private async getCoordinatorName(teamId: number): Promise<string> {
        const coordinatorEmails = await this.recipientResolver.getEmailsByRole('Coordinator', teamId);
        if (coordinatorEmails.length > 0) {
            const [coordinatorUser] = await this.db
                .select({ name: users.name })
                .from(users)
                .where(eq(users.email, coordinatorEmails[0]))
                .limit(1);
            return coordinatorUser?.name || 'Coordinator';
        }
        return 'Coordinator';
    }

    /**
     * Get coordinator user ID for a team
     */
    private async getCoordinatorUserId(teamId: number): Promise<number | null> {
        const coordinatorEmails = await this.recipientResolver.getEmailsByRole('Coordinator', teamId);
        if (coordinatorEmails.length > 0) {
            const [coordinatorUser] = await this.db
                .select({ id: users.id })
                .from(users)
                .where(eq(users.email, coordinatorEmails[0]))
                .limit(1);
            return coordinatorUser?.id || null;
        }
        return null;
    }

    /**
     * Send tender created email (assigned or unallocated)
     */
    private async sendTenderCreatedEmail(tenderId: number, data: NewTenderInfo, createdBy: number) {
        const tender = await this.findById(tenderId);
        if (!tender) return;

        const teamId = tender.team;
        const coordinatorName = await this.getCoordinatorName(teamId);

        // Format date
        const dueDate = tender.dueDate ? new Date(tender.dueDate).toLocaleString('en-IN', {
            year: 'numeric',
            month: 'long',
            day: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
        }) : 'Not specified';

        const apiUrl = this.configService.get<string>('app.apiUrl') || '';

        const documentUrls = resolveTenderDocumentPaths(tender.documents ?? data.documents).map((filePath) =>
            buildFileServeUrl(apiUrl, filePath)
        );

        const emailData = {
            tenderName: tender.tenderName,
            tenderNo: tender.tenderNo,
            website: tender.websiteName || tender.websiteLink || 'Not specified',
            dueDate,
            tenderValue: tender.gstValues ? `₹${Number(tender.gstValues).toLocaleString('en-IN')}` : 'Not specified',
            tenderFees: tender.tenderFees ? `₹${Number(tender.tenderFees).toLocaleString('en-IN')}` : 'Not specified',
            emd: tender.emd ? `₹${Number(tender.emd).toLocaleString('en-IN')}` : 'Not specified',
            remarks: tender.remarks || 'None',
            coordinator: coordinatorName,
            documentUrls,
        };

        if (tender.teamMember) {
            // Tender assigned - send to team member, from coordinator
            const assignee = await this.recipientResolver.getUserById(tender.teamMember);
            const coordinatorUserId = await this.getCoordinatorUserId(teamId) || 8;

            if (assignee && coordinatorUserId) {
                await this.sendEmail(
                    'tender.created',
                    tenderId,
                    coordinatorUserId,
                    `New Tender allocated - ${tender.tenderName}`,
                    'tender-created',
                    {
                        ...emailData,
                        assignee: assignee.name,
                        tenderInfoSheet: `${this.configService.get<string>('app.publicAppUrl')}/tendering/info-sheet/${tender.id}`,
                    },
                    {
                        to: [{ type: 'user', userId: tender.teamMember }],
                        cc: [
                            { type: 'role', role: 'Team Leader', teamId },
                            { type: 'role', role: 'Admin', teamId },
                        ],
                    }
                );
            }
        } else {
            // Tender unallocated - send to team leader, from coordinator
            const coordinatorUserId = await this.getCoordinatorUserId(teamId)  || 8;

            if (coordinatorUserId) {
                await this.sendEmail(
                    'tender.created.unallocated',
                    tenderId,
                    coordinatorUserId,
                    `New Tender Identified - Pending Allocation - ${tender.tenderName}`,
                    'tender-created-unallocated',
                    emailData,
                    {
                        to: [{ type: 'role', role: 'Team Leader', teamId }],
                        cc: [
                            { type: 'role', role: 'Admin', teamId },
                        ],
                    }
                );
            }
        }
    }

    /**
     * Send tender update email for major changes
     */
    private async sendTenderUpdateEmail(
        oldTender: TenderInfoWithNames,
        newTender: TenderInfoWithNames,
        changedData: Partial<NewTenderInfo>,
        updatedBy: number
    ) {
        if (!newTender.teamMember) return; // Skip if unallocated

        const teamId = newTender.team;
        const coordinatorName = await this.getCoordinatorName(teamId);

        // Detect major changes
        const changedFields: string[] = [];
        let isTeamMemberChange = false;
        let isTeamChange = false;
        let isTenderNoChange = false;

        if (changedData.teamMember !== undefined && changedData.teamMember !== oldTender.teamMember) {
            isTeamMemberChange = true;
            changedFields.push('Team Member');
        }
        if (changedData.team !== undefined && changedData.team !== oldTender.team) {
            isTeamChange = true;
            changedFields.push('Team');
        }
        if (changedData.tenderNo !== undefined && changedData.tenderNo !== oldTender.tenderNo) {
            isTenderNoChange = true;
            changedFields.push('Tender Number');
        }
        if (changedData.dueDate !== undefined && changedData.dueDate !== oldTender.dueDate) {
            changedFields.push('Due Date');
        }
        if (changedData.tenderName !== undefined && changedData.tenderName !== oldTender.tenderName) {
            changedFields.push('Tender Name');
        }
        if (changedData.gstValues !== undefined && changedData.gstValues !== oldTender.gstValues) {
            changedFields.push('Tender Value');
        }
        if (changedData.tenderFees !== undefined && changedData.tenderFees !== oldTender.tenderFees) {
            changedFields.push('Tender Fees');
        }
        if (changedData.emd !== undefined && changedData.emd !== oldTender.emd) {
            changedFields.push('EMD');
        }
        if (changedData.documents !== undefined && changedData.documents !== oldTender.documents) {
            changedFields.push('Tender Documents');
        }

        // Only send email if there are significant changes
        if (changedFields.length === 0 && !isTeamMemberChange && !isTeamChange && !isTenderNoChange) {
            return;
        }

        const dueDate = newTender.dueDate ? new Date(newTender.dueDate).toLocaleString('en-IN', {
            year: 'numeric',
            month: 'long',
            day: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
        }) : 'Not specified';

        const assignee = await this.recipientResolver.getUserById(newTender.teamMember);
        if (!assignee) return;

        const coordinatorUserId = await this.getCoordinatorUserId(teamId)  || 8;
        if (!coordinatorUserId) return;

        const apiUrl = this.configService.get<string>('app.apiUrl') || '';

        const documentUrls = resolveTenderDocumentPaths(newTender.documents).map((filePath) =>
            buildFileServeUrl(apiUrl, filePath)
        );

        await this.sendEmail(
            'tender.updated',
            newTender.id as number,
            coordinatorUserId,
            `Tender Updated: ${newTender.tenderName}`,
            'tender-major-update',
            {
                assignee: assignee.name,
                tenderName: newTender.tenderName,
                tenderNo: newTender.tenderNo,
                website: newTender.websiteName || newTender.websiteLink || 'Not specified',
                dueDate,
                tenderValue: newTender.gstValues ? `₹${Number(newTender.gstValues).toLocaleString('en-IN')}` : 'Not specified',
                tenderFees: newTender.tenderFees ? `₹${Number(newTender.tenderFees).toLocaleString('en-IN')}` : 'Not specified',
                emd: newTender.emd ? `₹${Number(newTender.emd).toLocaleString('en-IN')}` : 'Not specified',
                status_remark: newTender.remarks || '',
                coordinator: coordinatorName,
                changed: changedFields.length > 0 || isTeamMemberChange || isTeamChange || isTenderNoChange,
                changedFields,
                isTeamMemberChange,
                isTeamChange,
                isTenderNoChange,
                documentUrls,
            },
            {
                to: [{ type: 'user', userId: newTender.teamMember }],
                cc: [
                    { type: 'role', role: 'Team Leader', teamId },
                    { type: 'role', role: 'Admin', teamId },
                ],
            }
        );
    }

    /**
     * Send tender status update email
     */
    private async sendTenderStatusUpdateEmail(
        tenderId: number,
        oldStatus: string,
        newStatus: string,
        comment: string,
        changedBy: number
    ) {
        const tender = await this.findById(tenderId);
        if (!tender || !tender.teamMember) return;

        const assignee = await this.recipientResolver.getUserById(tender.teamMember);
        if (!assignee) return;

        // Get coordinator name and user ID
        const coordinatorName = await this.getCoordinatorName(tender.team);
        const coordinatorUserId = await this.getCoordinatorUserId(tender.team)  || 8;
        if (!coordinatorUserId) return;

        // Format due date
        const dueDate = tender.dueDate ? new Date(tender.dueDate).toLocaleString('en-IN', {
            year: 'numeric',
            month: 'long',
            day: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
        }) : 'Not specified';

        await this.sendEmail(
            'tender.status-updated',
            tenderId,
            coordinatorUserId,
            `Tender Status Updated: ${tender.tenderNo}`,
            'tender-major-update',
            {
                assignee: assignee.name || 'Team Member',
                tenderName: tender.tenderName || 'Not specified',
                tenderNo: tender.tenderNo || 'Not specified',
                website: tender.websiteName || tender.websiteLink || 'Not specified',
                dueDate,
                tenderValue: tender.gstValues ? `₹${Number(tender.gstValues).toLocaleString('en-IN')}` : 'Not specified',
                tenderFees: tender.tenderFees ? `₹${Number(tender.tenderFees).toLocaleString('en-IN')}` : 'Not specified',
                emd: tender.emd ? `₹${Number(tender.emd).toLocaleString('en-IN')}` : 'Not specified',
                status_remark: comment || tender.remarks || '',
                coordinator: coordinatorName || 'Coordinator',
                changed: false,
                oldStatus: oldStatus || 'Not specified',
                newStatus: newStatus || 'Not specified',
                changedFields: [],
                isTeamMemberChange: false,
                isTeamChange: false,
                isTenderNoChange: false,
            },
            {
                to: [{ type: 'user', userId: tender.teamMember }],
                cc: [
                    { type: 'role', role: 'Team Leader', teamId: tender.team },
                    { type: 'role', role: 'Admin', teamId: tender.team },
                ],
            }
        );
    }

    /**
     * Generate a unique tender name based on organization, item, and location
     */
    async generateTenderName(
        organizationId: number,
        itemId: number,
        locationId?: number
    ): Promise<{ tenderName: string }> {
        // Fetch organization acronym
        const [organization] = await this.db
            .select({ acronym: organizations.acronym })
            .from(organizations)
            .where(eq(organizations.id, organizationId))
            .limit(1);

        if (!organization?.acronym) {
            throw new NotFoundException(`Organization with ID ${organizationId} not found or has no acronym`);
        }

        // Fetch item name
        const [item] = await this.db
            .select({ name: items.name })
            .from(items)
            .where(eq(items.id, itemId))
            .limit(1);

        if (!item?.name) {
            throw new NotFoundException(`Item with ID ${itemId} not found`);
        }

        // Build base name parts: org loc item
        const nameParts = [organization.acronym.trim()];

        // Add location name if provided
        if (locationId) {
            const [location] = await this.db
                .select({ name: locations.name })
                .from(locations)
                .where(eq(locations.id, locationId))
                .limit(1);

            if (location?.name) {
                nameParts.push(location.name.trim());
            }
        }

        // Add item name last
        nameParts.push(item.name.trim());

        // Build base name
        const baseName = nameParts.join(' ');

        // Query existing tenders with names starting with baseName
        const existingTenders = await this.db
            .select({ tenderName: tenderInfos.tenderName })
            .from(tenderInfos)
            .where(sql`${tenderInfos.tenderName} LIKE ${`${baseName}%`}`)
            .limit(100); // Reasonable limit to check duplicates

        // Count how many tenders start with this base name
        const existingCount = existingTenders.length;

        // Generate unique name
        let uniqueName = baseName;
        if (existingCount > 0) {
            uniqueName = `${baseName} (${existingCount + 1})`;
        }
        console.log("Tender Name: ", uniqueName);
        return { tenderName: uniqueName };
    }

    async checkTenderNameExists(tenderName: string, organization?: number, item?: number) {
        if (!tenderName || !tenderName.trim()) {
            return { exists: false, count: 0, tenderName: '', existingTenderNames: [], suggestion: null };
        }

        const trimmed = tenderName.trim();
        // Strip any trailing " (number)" to get the base name
        const baseName = trimmed.replace(/\s+\(\d+\)$/, '');
        const suffixPattern = `${baseName} (%)`;

        const conditions: any[] = [
            or(
                eq(tenderInfos.tenderName, baseName),
                ilike(tenderInfos.tenderName, suffixPattern),
            ),
            eq(tenderInfos.deleteStatus, 0),
        ];

        if (organization) {
            conditions.push(eq(tenderInfos.organization, organization));
        }
        if (item) {
            conditions.push(eq(tenderInfos.item, item));
        }

        const rows = await this.db
            .select({ tenderName: tenderInfos.tenderName })
            .from(tenderInfos)
            .where(and(...conditions));

        const count = rows.length;
        const exists = count > 0;

        let suggestion: string | null = null;
        if (exists) {
            suggestion = `${baseName} (${count + 1})`;
        }

        return {
            exists,
            count,
            tenderName: trimmed,
            existingTenderNames: rows.map(r => r.tenderName),
            suggestion,
        };
    }

    async checkTenderNoExists(tenderNo: string, organization?: number, item?: number) {
        if (!tenderNo || !tenderNo.trim()) {
            return { exists: false, count: 0, tenderNo: '', existingTenders: [] };
        }

        const trimmed = tenderNo.trim();

        const conditions: any[] = [
            eq(tenderInfos.tenderNo, trimmed),
            eq(tenderInfos.deleteStatus, 0),
        ];

        if (organization) {
            conditions.push(eq(tenderInfos.organization, organization));
        }
        if (item) {
            conditions.push(eq(tenderInfos.item, item));
        }

        const rows = await this.db
            .select({
                tenderNo: tenderInfos.tenderNo,
                tenderName: tenderInfos.tenderName,
                teamMemberName: users.name,
            })
            .from(tenderInfos)
            .leftJoin(users, eq(users.id, tenderInfos.teamMember))
            .where(and(...conditions));

        const count = rows.length;
        const exists = count > 0;

        return {
            exists,
            count,
            tenderNo: trimmed,
            existingTenders: rows.map(r => ({
                tenderNo: r.tenderNo,
                tenderName: r.tenderName,
                teamMemberName: r.teamMemberName ?? 'Unassigned',
            })),
        };
    }

    async getDashboardCounts(user?: ValidatedUser, teamId?: number): Promise<{
        'under-preparation': number;
        'did-not-bid': number;
        'tenders-bid': number;
        'tender-won': number;
        'tender-lost': number;
        'unallocated': number;
        total: number;
    }> {
        // Base condition
        const baseCondition = TenderInfosService.getActiveCondition();

        // Apply role-based filtering
        // Uses canSwitchTeams and dataScope instead of hardcoded role IDs so
        // any role configured with canSwitchTeams: true gets team-switching access.
        const roleFilterConditions: any[] = [];
        if (user?.roleId) {
            if (user.dataScope === 'all') {
                // Super User or Admin: Show all, respect teamId filter if provided
                if (teamId !== undefined && teamId !== null) {
                    roleFilterConditions.push(eq(tenderInfos.team, teamId));
                }
                // If no teamId filter, show all (no additional condition added)
            } else if (user.canSwitchTeams && teamId !== undefined && teamId !== null) {
                // Role can switch teams and selected a specific team
                roleFilterConditions.push(eq(tenderInfos.team, teamId));
            } else if (user.dataScope === 'team') {
                // Team-scoped roles: Filter by primary team
                if (user.teamId) {
                    roleFilterConditions.push(eq(tenderInfos.team, user.teamId));
                } else {
                    // If no teamId, return empty results (user has no team assigned)
                    roleFilterConditions.push(sql`1 = 0`); // Always false condition
                }
            } else {
                // Self-scoped roles: Show only own records
                if (user.sub) {
                    roleFilterConditions.push(eq(tenderInfos.teamMember, user.sub));
                } else {
                    // If no user ID, return empty results
                    roleFilterConditions.push(sql`1 = 0`); // Always false condition
                }
            }
        } else {
            // No user provided - return empty results for security
            roleFilterConditions.push(sql`1 = 0`); // Always false condition
        }

        const baseConditions = roleFilterConditions.length > 0
            ? and(baseCondition, ...roleFilterConditions)
            : baseCondition;

        // Tab-specific status IDs using StatusCache
        const underPreparationStatusIds = StatusCache.getIds('prep');
        const didNotBidStatusIds = StatusCache.getIds('dnb');
        const tendersBidStatusIds = StatusCache.getIds('bid');
        const tenderWonStatusIds = StatusCache.getIds('won');
        const tenderLostStatusIds = StatusCache.getIds('lost');

        // Single aggregated query using FILTER (WHERE ...) for each tab
        const unallocatedCondition = TenderInfosService.getUnallocatedCondition();
        const [counts] = await this.db
            .select({
                underPreparation: sql<number>`count(distinct ${tenderInfos.id}) filter (where ${and(
                    inArray(tenderInfos.status, underPreparationStatusIds),
                    not(unallocatedCondition)
                )})`,
                didNotBid: sql<number>`count(distinct ${tenderInfos.id}) filter (where ${inArray(tenderInfos.status, didNotBidStatusIds)})`,
                tendersBid: sql<number>`count(distinct ${tenderInfos.id}) filter (where ${inArray(tenderInfos.status, tendersBidStatusIds)})`,
                tenderWon: sql<number>`count(distinct ${tenderInfos.id}) filter (where ${inArray(tenderInfos.status, tenderWonStatusIds)})`,
                tenderLost: sql<number>`count(distinct ${tenderInfos.id}) filter (where ${inArray(tenderInfos.status, tenderLostStatusIds)})`,
                unallocated: sql<number>`count(distinct ${tenderInfos.id}) filter (where ${unallocatedCondition})`,
            })
            .from(tenderInfos)
            .where(baseConditions);

        return {
            'under-preparation': counts?.underPreparation ?? 0,
            'did-not-bid': counts?.didNotBid ?? 0,
            'tenders-bid': counts?.tendersBid ?? 0,
            'tender-won': counts?.tenderWon ?? 0,
            'tender-lost': counts?.tenderLost ?? 0,
            'unallocated': counts?.unallocated ?? 0,
            total: (counts?.underPreparation ?? 0)
                 + (counts?.didNotBid ?? 0)
                 + (counts?.tendersBid ?? 0)
                 + (counts?.tenderWon ?? 0)
                 + (counts?.tenderLost ?? 0),
        };
    }

    async getMailingLogs(tenderId: number) {
        return this.db
            .select({
                id: emailLogs.id,
                from: emailLogs.fromEmail,
                to: emailLogs.toEmails,
                cc: emailLogs.ccEmails,
                eventType: emailLogs.eventType,
                subject: emailLogs.subject,
                bodyHtml: emailLogs.bodyHtml,
                status: emailLogs.status,
                errorMessage: emailLogs.errorMessage,
                attempts: emailLogs.attempts,
                createdAt: emailLogs.createdAt,
                sentAt: emailLogs.sentAt,
                lastAttemptAt: emailLogs.lastAttemptAt,
                referenceType: emailLogs.referenceType,
                referenceId: emailLogs.referenceId,
            })
            .from(emailLogs)
            .where(
                and(
                    eq(emailLogs.referenceType, 'tender'),
                    eq(emailLogs.referenceId, tenderId)
                )
            )
            .orderBy(desc(emailLogs.createdAt));
    }

    /**
     * Deterministic document classifier: sends the first 5 pages of the uploaded PDF
     * to VolksAI /classify-document endpoint. If VolksAI is unavailable or file is not a PDF,
     * falls back gracefully to deterministic keyword classification without failing.
     */
    async classifyDocument(filePath: string): Promise<{
        suggestedType: 'mainTender' | 'atc' | 'boq' | 'other';
        confidence: number;
        needsConfirmation: boolean;
        reason: string;
        scores?: Record<string, number>;
    }> {
        const volksAiUrl =
            this.configService.get<string>('volksAi.serviceUrl') ||
            this.configService.get<string>('volksAi.VOLKS_AI_SERVICE_URL') ||
            'http://localhost:8000';

        try {
            let resolvedPath = filePath;
            if (this.fileUploadService) {
                try {
                    resolvedPath = this.fileUploadService.getAbsolutePath(filePath);
                } catch {
                    resolvedPath = path.resolve(filePath);
                }
            }

            if (!fs.existsSync(resolvedPath)) {
                return this.fallbackFilenameClassify(filePath);
            }

            const ext = path.extname(resolvedPath).toLowerCase();
            if (ext !== '.pdf') {
                return this.fallbackFilenameClassify(filePath);
            }

            const fileBuffer = await fs.promises.readFile(resolvedPath);
            const fileName = path.basename(resolvedPath);
            const blob = new Blob([fileBuffer], { type: 'application/pdf' });

            const formData = new FormData();
            formData.append('pdf_file', blob, fileName);

            const response = await fetch(`${volksAiUrl}/classify-document`, {
                method: 'POST',
                body: formData,
                signal: AbortSignal.timeout(10000),
            });

            if (!response.ok) {
                const errText = await response.text();
                this.logger.warn(`VolksAI /classify-document returned ${response.status}: ${errText}`);
                return this.fallbackFilenameClassify(filePath);
            }

            const data = (await response.json()) as {
                suggestedType: 'mainTender' | 'atc' | 'boq' | 'other';
                confidence: number;
                needsConfirmation: boolean;
                reason: string;
                scores?: Record<string, number>;
            };

            return {
                suggestedType: data.suggestedType || 'other',
                confidence: Number(data.confidence ?? 0),
                needsConfirmation: Boolean(data.needsConfirmation),
                reason: data.reason || 'confident',
                scores: data.scores || {},
            };
        } catch (err: unknown) {
            this.logger.warn(`Classification error via VolksAI: ${(err as Error).message}. Using deterministic fallback.`);
            return this.fallbackFilenameClassify(filePath);
        }
    }

    /**
     * Fallback deterministic classifier based on keyword lists matching document_classifier.py
     */
    fallbackFilenameClassify(filePath: string): {
        suggestedType: 'mainTender' | 'atc' | 'boq' | 'other';
        confidence: number;
        needsConfirmation: boolean;
        reason: string;
        scores: Record<string, number>;
    } {
        const lowerName = path.basename(filePath).toLowerCase();

        // 1. BOQ (Bill of Quantities) keywords
        const boqKeywords = [
            'boq', 'bill of quantities', 'billofquantities', 'bill_of_quantities',
            'price schedule', 'priceschedule', 'price_schedule',
            'schedule of rates', 'scheduleofrates', 'schedule_of_rates',
        ];
        const isBoq = boqKeywords.some((kw) => lowerName.includes(kw));

        // 2. ATC (Additional Terms & Conditions) keywords & exclusion terms
        const atcExcludingTerms = [
            'mse', 'mii', 'gtc', 'rules', 'list-of-categories', 'catalog',
            'specification', 'spec', 'drawing', 'schedule', 'boq',
        ];
        const atcHighPriority = ['atc', 'tendoc', 'buyer1', 'buyer_uploaded'];
        const atcFallback = ['upload', 'shared', 'doc', 'buyer', 'resource'];

        const hasAtcExclusion = atcExcludingTerms.some((term) => lowerName.includes(term));
        const isHighAtc = !hasAtcExclusion && atcHighPriority.some((kw) => lowerName.includes(kw));
        const isFallbackAtc = !hasAtcExclusion && atcFallback.some((kw) => lowerName.includes(kw));

        // 3. Main Tender (NIT) hints
        const mainTenderHints = ['nit', 'tender', 'rfp', 'invitation', 'bid_document', 'biddocument'];
        const isMainTender = !isBoq && !isHighAtc && mainTenderHints.some((kw) => lowerName.includes(kw));

        const scores: Record<string, number> = {
            mainTender: isMainTender ? 85.0 : 0.0,
            atc: isHighAtc ? 95.0 : isFallbackAtc ? 60.0 : 0.0,
            boq: isBoq ? 90.0 : 0.0,
        };

        if (isHighAtc) {
            return {
                suggestedType: 'atc',
                confidence: 95.0,
                needsConfirmation: false,
                reason: 'confident',
                scores,
            };
        }

        if (isBoq) {
            return {
                suggestedType: 'boq',
                confidence: 90.0,
                needsConfirmation: false,
                reason: 'confident',
                scores,
            };
        }

        if (isMainTender) {
            return {
                suggestedType: 'mainTender',
                confidence: 85.0,
                needsConfirmation: false,
                reason: 'confident',
                scores,
            };
        }

        if (isFallbackAtc) {
            return {
                suggestedType: 'atc',
                confidence: 60.0,
                needsConfirmation: true,
                reason: 'low_confidence',
                scores,
            };
        }

        return {
            suggestedType: 'other',
            confidence: 0.0,
            needsConfirmation: true,
            reason: 'low_confidence',
            scores,
        };
    }
}
