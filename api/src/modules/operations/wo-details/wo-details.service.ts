import { projects } from "@/db/schemas/master/projects.schema";
import { users } from "@/db/schemas/auth/users.schema";
import { inventoryItems } from "@/db/schemas/accounts/inventory-items.schema";
import { AppLogger } from "@/logger/app-logger.service";
import type { ValidatedUser } from "@/modules/auth/strategies/jwt.strategy";
import { ClientDirectorySyncService } from "@/modules/shared/client-directory/client-directory-sync.service";
import type { DbInstance } from "@db";
import { DRIZZLE } from "@db/database.module";
import {
    woAcceptance,
    woAmendments,
    woBasicDetails,
    woBillingAddresses,
    woBillingBoq,
    woBuybackBoq,
    woContacts,
    woDetails,
    woDetailsHistory,
    woDocuments,
    woKickoffMeetings,
    woQueries,
    woShippingAddresses,
} from "@db/schemas/operations";
import { rfqResponseDocuments, rfqResponses, rfqs, tenderCostingSheets, tenderInfos } from "@db/schemas/tendering";
import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import { and, asc, desc, eq, ilike, inArray, isNull, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { Page1ContactDto, SavePage1Dto, SubmitPage1Dto } from "./dto/page1-handover.dto";
import type { SavePage2Dto, SubmitPage2Dto } from "./dto/page2-compliance.dto";
import type { SavePage3Dto, SubmitPage3Dto } from "./dto/page3-swot.dto";
import type { SavePage4Dto, SubmitPage4Dto } from "./dto/page4-billing.dto";
import type { SavePage5Dto, SubmitPage5Dto } from "./dto/page5-execution.dto";
import type { SavePage6Dto, SubmitPage6Dto } from "./dto/page6-profitability.dto";
import type { SavePage7Dto, SubmitPage7Dto } from "./dto/page7-acceptance.dto";
import type {
    CreateWoDetailDto,
    ImportContactsResponse,
    TenderDocumentsChecklist,
    UpdateWoDetailDto,
    WizardValidationResult,
    WoDetailsListResponseDto,
    WoDetailsQueryDto,
    WoDetailsStatus,
} from "./dto/wo-details.dto";
import { recomputeWorkflowStage } from "./helpers/workflow-stage.helper";

const oeFirstUser = alias(users, "oeFirstUser");
const oeSiteVisitUser = alias(users, "oeSiteVisitUser");
const oeDocsPrepUser = alias(users, "oeDocsPrepUser");

export type WoDetailRow = typeof woDetails.$inferSelect;

const TENDER_CHECKLIST_ITEMS = [
    "completeTenderDocuments",
    "tenderInfo",
    "emdInformation",
    "physicalDocumentsSubmission",
    "rfq",
    "quotation",
    "tqDocument",
    "priceBreakup",
    "documentChecklist",
    "costingSheet",
    "result",
] as const;

const TOTAL_PAGES = 7;
const ALL_PAGES = [1, 2, 3, 4, 5, 6, 7];

// Type union for page data
type PageData =
    | SavePage1Dto
    | SubmitPage1Dto
    | SavePage2Dto
    | SubmitPage2Dto
    | SavePage3Dto
    | SubmitPage3Dto
    | SavePage4Dto
    | SubmitPage4Dto
    | SavePage5Dto
    | SubmitPage5Dto
    | SavePage6Dto
    | SubmitPage6Dto
    | SavePage7Dto
    | SubmitPage7Dto;

@Injectable()
export class WoDetailsService {
    private readonly logger;
    constructor(
        private readonly appLogger: AppLogger,
        @Inject(DRIZZLE) private readonly db: DbInstance,
        private readonly clientDirectorySyncService: ClientDirectorySyncService
    ) {
        this.logger = this.appLogger.withContext(WoDetailsService.name);
    }

    private mapRowToResponse(row: WoDetailRow) {
        return {
            id: row.id,
            woBasicDetailId: row.woBasicDetailId,

            // Page 1
            tenderDocumentsChecklist: row.tenderDocumentsChecklist,
            checklistCompletedAt: row.checklistCompletedAt?.toISOString() ?? null,
            checklistIncompleteNotifiedAt: row.checklistIncompleteNotifiedAt?.toISOString() ?? null,

            // Page 2
            ldApplicable: row.ldApplicable ?? false,
            maxLd: row.maxLd,
            ldStartDate: row.ldStartDate,
            maxLdDate: row.maxLdDate,
            isPbgApplicable: row.isPbgApplicable ?? false,
            filledBgFormat: row.filledBgFormat,
            pbgBgId: row.pbgBgId,
            isContractAgreement: row.isContractAgreement ?? false,
            contractAgreementFormat: row.contractAgreementFormat,
            detailedPoApplicable: row.detailedPoApplicable ?? false,
            detailedPoFollowupId: row.detailedPoFollowupId,

            // Page 3
            swotStrengths: row.swotStrengths,
            swotWeaknesses: row.swotWeaknesses,
            swotOpportunities: row.swotOpportunities,
            swotThreats: row.swotThreats,
            swotCompletedAt: row.swotCompletedAt?.toISOString() ?? null,

            // Page 4
            buybackBoqApplicable: row.buybackBoqApplicable ?? false,

            // Page 5
            siteVisitNeeded: row.siteVisitNeeded ?? false,
            siteVisitPerson: row.siteVisitPerson,
            documentsFromTendering: row.documentsFromTendering,
            documentsNeeded: row.documentsNeeded,
            documentsInHouse: row.documentsInHouse,

            // Page 6
            costingSheetLink: row.costingSheetLink,
            hasDiscrepancies: row.hasDiscrepancies ?? false,
            discrepancyComments: row.discrepancyComments,
            discrepancyNotifiedAt: row.discrepancyNotifiedAt?.toISOString() ?? null,

            // Page 7
            oeWoAmendmentNeeded: row.oeWoAmendmentNeeded,
            oeAmendmentSubmittedAt: row.oeAmendmentSubmittedAt?.toISOString() ?? null,
            oeSignaturePrepared: row.oeSignaturePrepared ?? false,
            courierRequestPrepared: row.courierRequestPrepared ?? false,
            courierRequestPreparedAt: row.courierRequestPreparedAt?.toISOString() ?? null,

            // Wizard Progress
            currentPage: row.currentPage ?? 1,
            completedPages: (row.completedPages as number[]) ?? [],
            skippedPages: (row.skippedPages as number[]) ?? [],
            startedAt: row.startedAt?.toISOString() ?? null,
            completedAt: row.completedAt?.toISOString() ?? null,

            // Status
            status: row.status ?? "draft",
            createdAt: row.createdAt.toISOString(),
            updatedAt: row.updatedAt.toISOString(),
            createdBy: row.createdBy,
            updatedBy: row.updatedBy,
        };
    }

    private async logHistory(entry: {
        woDetailId: number;
        pageNo?: number | null;
        action: string;
        statusAfter?: string | null;
        remarks?: string | null;
        metadata?: {
            currentPage?: number | null;
            completedPages?: number[];
            skippedPages?: number[];
        };
        userId?: number;
    }) {
        await this.db.insert(woDetailsHistory).values({
            woDetailId: entry.woDetailId,
            pageNo: entry.pageNo ?? null,
            action: entry.action,
            statusAfter: entry.statusAfter ?? null,
            remarks: entry.remarks ?? null,
            metadata: entry.metadata ?? null,
            actorId: entry.userId ?? null,
        });
    }

    mapRowToResponseList(row: any): WoDetailsListResponseDto {
        return {
            id: row.id,
            woBasicDetailId: row.woBasicDetailId,
            projectName: row.projectName ?? "",
            woNumber: row.woNumber ?? "",
            woDate: row.woDate ?? "",
            woValuePreGst: row.woValuePreGst ?? "0",
            woValueGstAmt: row.woValueGstAmt ?? "0",
            ldApplicable: !!row.ldApplicable,
            isContractAgreement: !!row.isContractAgreement,
            oeWoAmendmentNeeded: !!row.oeWoAmendmentNeeded,
            oeFirstName: row.oeFirstName ?? null,
            oeSiteVisitName: row.oeSiteVisitName ?? null,
            oeDocsPrepName: row.oeDocsPrepName ?? null,
            status: (row.status as WoDetailsStatus) || "draft",
            woAcceptanceId: row.woAcceptanceId ?? null,
            woAcceptanceStatus: row.woAcceptanceStatus ?? null,
            woAcceptanceDecision: row.woAcceptanceDecision ?? null,
        };
    }

    private buildRoleFilterConditions(user?: ValidatedUser, teamId?: number) {
        const conditions: any[] = [];

        if (!user) return conditions;

        if (user.dataScope === "all") {
            if (teamId !== undefined && teamId !== null) {
                conditions.push(eq(woBasicDetails.team, teamId));
            }
        } else if (user.canSwitchTeams && teamId !== undefined && teamId !== null) {
            conditions.push(eq(woBasicDetails.team, teamId));
        } else if (user.dataScope === "team") {
            if (user.teamId) {
                conditions.push(eq(woBasicDetails.team, user.teamId));
            } else {
                conditions.push(sql`1 = 0`);
            }
        } else {
            if (user.sub) {
                conditions.push(
                    or(
                        eq(woBasicDetails.createdBy, user.sub),
                        eq(woBasicDetails.oeFirst, user.sub),
                        eq(woBasicDetails.oeSiteVisit, user.sub),
                        eq(woBasicDetails.oeDocsPrep, user.sub),
                        eq(woDetails.createdBy, user.sub)
                    )
                );
            } else {
                conditions.push(sql`1 = 0`);
            }
        }

        return conditions;
    }

    // CRUD OPERATIONS
    async findAll(filters?: WoDetailsQueryDto & { user?: ValidatedUser }) {
        const page = filters?.page ?? 1;
        const limit = Math.min(Math.max(filters?.limit ?? 50, 1), 100);
        const offset = (page - 1) * limit;
        const sortOrder = filters?.sortOrder ?? "desc";
        const sortBy = filters?.sortBy ?? "createdAt";
        const search = filters?.search?.trim();

        const orderFn = sortOrder === "desc" ? desc : asc;
        const conditions: any[] = [eq(woDetails.status, "wo_details_filled")];

        if (filters?.user) {
            conditions.push(...this.buildRoleFilterConditions(filters.user, filters.teamId));
        }

        if (filters?.woBasicDetailId) {
            conditions.push(eq(woDetails.woBasicDetailId, filters.woBasicDetailId));
        }
        if (filters?.status) {
            conditions.push(eq(woDetails.status, filters.status));
        }
        if (filters?.ldApplicable !== undefined) {
            conditions.push(eq(woDetails.ldApplicable, filters.ldApplicable));
        }
        if (filters?.isContractAgreement !== undefined) {
            conditions.push(eq(woDetails.isContractAgreement, filters.isContractAgreement));
        }

        if (filters?.woAmendmentNeeded === true) {
            conditions.push(or(eq(woDetails.oeWoAmendmentNeeded, true), eq(woAcceptance.status, "awaiting_amendment"), eq(woAcceptance.decision, "amendment_needed")));
        } else if (filters?.woAcceptance === true) {
            conditions.push(or(eq(woAcceptance.decision, "accepted"), eq(woAcceptance.status, "completed")));
        } else if (filters?.woAcceptance === false && filters?.woAmendmentNeeded === false) {
            conditions.push(
                and(
                    sql`${woAcceptance.decision} is distinct from 'accepted'`,
                    sql`${woAcceptance.status} is distinct from 'completed'`,
                    sql`${woAcceptance.decision} is distinct from 'amendment_needed'`,
                    sql`${woAcceptance.status} is distinct from 'awaiting_amendment'`,
                    or(isNull(woDetails.oeWoAmendmentNeeded), eq(woDetails.oeWoAmendmentNeeded, false))
                )
            );
        }

        if (search) {
            const searchStr = `%${search}%`;
            conditions.push(
                or(
                    ilike(woBasicDetails.projectName, searchStr),
                    ilike(woBasicDetails.woNumber, searchStr),
                    ilike(woBasicDetails.projectCode, searchStr),
                    ilike(oeFirstUser.name, searchStr),
                    ilike(oeSiteVisitUser.name, searchStr),
                    ilike(oeDocsPrepUser.name, searchStr)
                )
            );
        }

        const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

        let orderByClause: any;
        switch (sortBy) {
            case "woNumber":
                orderByClause = orderFn(woBasicDetails.woNumber);
                break;
            case "woDate":
                orderByClause = orderFn(woBasicDetails.woDate);
                break;
            case "projectName":
                orderByClause = orderFn(woBasicDetails.projectName);
                break;
            case "woValuePreGst":
                orderByClause = orderFn(woBasicDetails.woValuePreGst);
                break;
            case "woValueGstAmt":
                orderByClause = orderFn(woBasicDetails.woValueGstAmt);
                break;
            case "status":
                orderByClause = orderFn(woDetails.status);
                break;
            case "updatedAt":
                orderByClause = orderFn(woDetails.updatedAt);
                break;
            case "currentPage":
                orderByClause = orderFn(woDetails.currentPage);
                break;
            case "oeFirstName":
                orderByClause = orderFn(oeFirstUser.name);
                break;
            case "oeSiteVisitName":
                orderByClause = orderFn(oeSiteVisitUser.name);
                break;
            case "oeDocsPrepName":
                orderByClause = orderFn(oeDocsPrepUser.name);
                break;
            default:
                orderByClause = orderFn(woDetails.createdAt);
        }

        const [countResult, rows] = await Promise.all([
            this.db
                .select({ count: sql<number>`count(distinct ${woDetails.id})::int` })
                .from(woDetails)
                .leftJoin(woBasicDetails, eq(woDetails.woBasicDetailId, woBasicDetails.id))
                .leftJoin(oeFirstUser, eq(oeFirstUser.id, woBasicDetails.oeFirst))
                .leftJoin(oeSiteVisitUser, eq(oeSiteVisitUser.id, woBasicDetails.oeSiteVisit))
                .leftJoin(oeDocsPrepUser, eq(oeDocsPrepUser.id, woBasicDetails.oeDocsPrep))
                .leftJoin(woAcceptance, eq(woDetails.id, woAcceptance.woDetailId))
                .where(whereClause)
                .then(([r]) => Number(r?.count ?? 0)),
            this.db
                .select({
                    id: woDetails.id,
                    woBasicDetailId: woDetails.woBasicDetailId,
                    projectName: woBasicDetails.projectName,
                    woNumber: woBasicDetails.woNumber,
                    woDate: woBasicDetails.woDate,
                    woValuePreGst: woBasicDetails.woValuePreGst,
                    woValueGstAmt: woBasicDetails.woValueGstAmt,
                    ldApplicable: woDetails.ldApplicable,
                    isContractAgreement: woDetails.isContractAgreement,
                    oeWoAmendmentNeeded: woDetails.oeWoAmendmentNeeded,
                    oeFirstName: oeFirstUser.name,
                    oeSiteVisitName: oeSiteVisitUser.name,
                    oeDocsPrepName: oeDocsPrepUser.name,
                    status: woDetails.status,
                    woAcceptanceId: woAcceptance?.id,
                    woAcceptanceStatus: woAcceptance?.status,
                    woAcceptanceDecision: woAcceptance?.decision,
                })
                .from(woDetails)
                .leftJoin(woBasicDetails, eq(woDetails.woBasicDetailId, woBasicDetails.id))
                .leftJoin(oeFirstUser, eq(oeFirstUser.id, woBasicDetails.oeFirst))
                .leftJoin(oeSiteVisitUser, eq(oeSiteVisitUser.id, woBasicDetails.oeSiteVisit))
                .leftJoin(oeDocsPrepUser, eq(oeDocsPrepUser.id, woBasicDetails.oeDocsPrep))
                .leftJoin(woAcceptance, eq(woDetails.id, woAcceptance.woDetailId))
                .where(whereClause)
                .orderBy(orderByClause)
                .limit(limit)
                .offset(offset),
        ]);

        return {
            data: rows.map(r => this.mapRowToResponseList(r)),
            meta: {
                total: countResult,
                page,
                limit,
                totalPages: Math.ceil(countResult / limit) || 1,
            },
        };
    }

    async findById(id: number) {
        const [row] = await this.db.select().from(woDetails).where(eq(woDetails.id, id)).limit(1);

        if (!row) {
            throw new NotFoundException(`WO Detail with ID ${id} not found`);
        }

        const contacts = await this.db.select().from(woContacts).where(eq(woContacts.woBasicDetailId, row.woBasicDetailId));

        return {
            ...this.mapRowToResponse(row),
            contacts,
        };
    }

    async findByIdWithRelations(id: number) {
        this.logger.log(`findByIdWithRelations: fetching woDetail id=${id} with all relations`);

        const [row] = await this.db.select().from(woDetails).where(eq(woDetails.id, id)).limit(1);

        if (!row) {
            this.logger.warn(`findByIdWithRelations: woDetail id=${id} not found`);
            throw new NotFoundException(`WO Detail with ID ${id} not found`);
        }

        const [basicDetail, contacts, billingBoqItems, buybackBoqItems, billingAddrs, shippingAddrs, amendments, queries, documents, acceptance] = await Promise.all([
            this.db.select().from(woBasicDetails).where(eq(woBasicDetails.id, row.woBasicDetailId)).limit(1),
            this.db.select().from(woContacts).where(eq(woContacts.woBasicDetailId, row.woBasicDetailId)),
            this.db.select().from(woBillingBoq).where(eq(woBillingBoq.woDetailId, id)).orderBy(asc(woBillingBoq.sortOrder), asc(woBillingBoq.srNo)),
            this.db.select().from(woBuybackBoq).where(eq(woBuybackBoq.woDetailId, id)).orderBy(asc(woBuybackBoq.sortOrder), asc(woBuybackBoq.srNo)),
            this.db.select().from(woBillingAddresses).where(eq(woBillingAddresses.woDetailId, id)),
            this.db.select().from(woShippingAddresses).where(eq(woShippingAddresses.woDetailId, id)),
            this.db.select().from(woAmendments).where(eq(woAmendments.woDetailId, id)).orderBy(desc(woAmendments.createdAt)),
            this.db.select().from(woQueries).where(eq(woQueries.woDetailsId, id)).orderBy(desc(woQueries.queryRaisedAt)),
            this.db.select().from(woDocuments).where(eq(woDocuments.woDetailId, id)).orderBy(desc(woDocuments.uploadedAt)),
            this.db.select().from(woAcceptance).where(eq(woAcceptance.woDetailId, id)).limit(1),
        ]);

        const tenderId = basicDetail[0]?.tenderId ?? null;
        this.logger.log(`findByIdWithRelations: woDetail id=${id} loaded — tenderId=${tenderId}`);

        return {
            ...this.mapRowToResponse(row),
            woBasicDetail: basicDetail[0] ?? null,
            contacts,
            billingBoq: billingBoqItems,
            buybackBoq: buybackBoqItems,
            billingAddresses: billingAddrs,
            shippingAddresses: shippingAddrs,
            amendments,
            queries,
            documents,
            acceptance: acceptance[0] ?? null,
        };
    }

    async findByWoBasicDetailId(woBasicDetailId: number) {
        this.logger.log(`findByWoBasicDetailId: looking up woDetail for woBasicDetailId=${woBasicDetailId}`);

        const [row] = await this.db.select().from(woDetails).where(eq(woDetails.woBasicDetailId, woBasicDetailId)).limit(1);

        if (!row) {
            this.logger.warn(`findByWoBasicDetailId: no woDetail found for woBasicDetailId=${woBasicDetailId}`);
            return null;
        }

        this.logger.log(`findByWoBasicDetailId: woDetail found id=${row.id} for woBasicDetailId=${woBasicDetailId}`);
        return this.mapRowToResponse(row);
    }

    async create(data: CreateWoDetailDto, userId?: number) {
        const existing = await this.db.select({ id: woDetails.id }).from(woDetails).where(eq(woDetails.woBasicDetailId, data.woBasicDetailId)).limit(1);

        if (existing.length > 0) {
            throw new ConflictException(`WO Detail already exists for Basic Detail ID ${data.woBasicDetailId}`);
        }

        const [basicDetail] = await this.db.select({ id: woBasicDetails.id }).from(woBasicDetails).where(eq(woBasicDetails.id, data.woBasicDetailId)).limit(1);

        if (!basicDetail) {
            throw new NotFoundException(`WO Basic Detail with ID ${data.woBasicDetailId} not found`);
        }

        const now = new Date();

        const [row] = await this.db
            .insert(woDetails)
            .values({
                woBasicDetailId: data.woBasicDetailId,
                currentPage: 1,
                completedPages: [],
                skippedPages: [],
                status: "draft",
                startedAt: now,
                createdAt: now,
                updatedAt: now,
                createdBy: userId ?? null,
            })
            .returning();

        await this.db.update(woBasicDetails).set({ currentStage: "wo_details", updatedAt: now }).where(eq(woBasicDetails.id, data.woBasicDetailId));

        await this.logHistory({
            woDetailId: row!.id,
            action: "created",
            statusAfter: row!.status,
            metadata: {
                currentPage: row!.currentPage,
                completedPages: (row!.completedPages as number[]) ?? [],
                skippedPages: (row!.skippedPages as number[]) ?? [],
            },
            userId,
        });

        return this.mapRowToResponse(row!);
    }

    async update(id: number, data: UpdateWoDetailDto, userId?: number) {
        await this.findById(id);

        const updateValues: Record<string, unknown> = {
            updatedAt: new Date(),
            updatedBy: userId ?? null,
        };

        // Map all fields from UpdateWoDetailDto
        if (data.tenderDocumentsChecklist !== undefined) {
            updateValues.tenderDocumentsChecklist = data.tenderDocumentsChecklist;
        }
        if (data.ldApplicable !== undefined) updateValues.ldApplicable = data.ldApplicable;
        if (data.maxLd !== undefined) updateValues.maxLd = data.maxLd;
        if (data.ldStartDate !== undefined) updateValues.ldStartDate = data.ldStartDate;
        if (data.maxLdDate !== undefined) updateValues.maxLdDate = data.maxLdDate;
        if (data.isPbgApplicable !== undefined) updateValues.isPbgApplicable = data.isPbgApplicable;
        if (data.filledBgFormat !== undefined) updateValues.filledBgFormat = data.filledBgFormat;
        if (data.pbgBgId !== undefined) updateValues.pbgBgId = data.pbgBgId;
        if (data.isContractAgreement !== undefined) updateValues.isContractAgreement = data.isContractAgreement;
        if (data.contractAgreementFormat !== undefined) updateValues.contractAgreementFormat = data.contractAgreementFormat;
        if (data.detailedPoApplicable !== undefined) updateValues.detailedPoApplicable = data.detailedPoApplicable;
        if (data.detailedPoFollowupId !== undefined) updateValues.detailedPoFollowupId = data.detailedPoFollowupId;
        if (data.buybackBoqApplicable !== undefined) updateValues.buybackBoqApplicable = data.buybackBoqApplicable;
        if (data.swotStrengths !== undefined) updateValues.swotStrengths = data.swotStrengths;
        if (data.swotWeaknesses !== undefined) updateValues.swotWeaknesses = data.swotWeaknesses;
        if (data.swotOpportunities !== undefined) updateValues.swotOpportunities = data.swotOpportunities;
        if (data.swotThreats !== undefined) updateValues.swotThreats = data.swotThreats;
        if (data.siteVisitNeeded !== undefined) updateValues.siteVisitNeeded = data.siteVisitNeeded;
        if (data.siteVisitPerson !== undefined) updateValues.siteVisitPerson = data.siteVisitPerson;
        if (data.documentsFromTendering !== undefined) updateValues.documentsFromTendering = data.documentsFromTendering;
        if (data.documentsNeeded !== undefined) updateValues.documentsNeeded = data.documentsNeeded;
        if (data.documentsInHouse !== undefined) updateValues.documentsInHouse = data.documentsInHouse;
        if (data.costingSheetLink !== undefined) updateValues.costingSheetLink = data.costingSheetLink || null;
        if (data.hasDiscrepancies !== undefined) updateValues.hasDiscrepancies = data.hasDiscrepancies;
        if (data.discrepancyComments !== undefined) updateValues.discrepancyComments = data.discrepancyComments;
        if (data.oeWoAmendmentNeeded !== undefined) updateValues.oeWoAmendmentNeeded = data.oeWoAmendmentNeeded;
        if (data.oeSignaturePrepared !== undefined) updateValues.oeSignaturePrepared = data.oeSignaturePrepared;
        if (data.courierRequestPrepared !== undefined) updateValues.courierRequestPrepared = data.courierRequestPrepared;
        if (data.currentPage !== undefined) updateValues.currentPage = data.currentPage;
        if (data.status !== undefined) updateValues.status = data.status;

        const [row] = await this.db
            .update(woDetails)
            .set(updateValues as Partial<typeof woDetails.$inferInsert>)
            .where(eq(woDetails.id, id))
            .returning();

        return this.mapRowToResponse(row!);
    }

    async delete(id: number): Promise<void> {
        const detail = await this.findById(id);

        // Delete all related data
        await Promise.all([
            this.db.delete(woBillingBoq).where(eq(woBillingBoq.woDetailId, id)),
            this.db.delete(woBuybackBoq).where(eq(woBuybackBoq.woDetailId, id)),
            this.db.delete(woBillingAddresses).where(eq(woBillingAddresses.woDetailId, id)),
            this.db.delete(woShippingAddresses).where(eq(woShippingAddresses.woDetailId, id)),
            this.db.delete(woAmendments).where(eq(woAmendments.woDetailId, id)),
            this.db.delete(woQueries).where(eq(woQueries.woDetailsId, id)),
            this.db.delete(woDocuments).where(eq(woDocuments.woDetailId, id)),
            this.db.delete(woAcceptance).where(eq(woAcceptance.woDetailId, id)),
            // Delete contacts associated with the WO Basic Detail
            this.db.delete(woContacts).where(eq(woContacts.woBasicDetailId, detail.woBasicDetailId)),
        ]);

        await this.db.delete(woDetails).where(eq(woDetails.id, id));
    }
    // WIZARD OPERATIONS
    async getWizardProgress(id: number) {
        const detail = await this.findById(id);

        const completedCount = ((detail.completedPages as number[]) ?? []).length;
        const percentComplete = Math.round((completedCount / TOTAL_PAGES) * 100);

        const blockers = this.getSubmissionBlockers(detail);

        return {
            currentPage: detail.currentPage,
            completedPages: detail.completedPages,
            skippedPages: detail.skippedPages,
            startedAt: detail.startedAt,
            completedAt: detail.completedAt,
            status: detail.status,
            percentComplete,
            canSubmitForReview: blockers.length === 0,
            blockers,
        };
    }

    async validateWizard(id: number): Promise<WizardValidationResult> {
        const detail = await this.findByIdWithRelations(id);
        const completedPages = detail.completedPages as number[];

        const incompletePages: number[] = [];
        const errors: Record<number, string[]> = {};

        // Validate Page 1
        if (completedPages.includes(1)) {
            const page1Errors: string[] = [];

            if (!detail.contacts || detail.contacts.length === 0) {
                page1Errors.push("At least one contact is required");
            } else {
                const contactsWithoutName = detail.contacts.filter(c => !c.name || !c.name.trim());
                if (contactsWithoutName.length > 0) {
                    page1Errors.push("All contacts must have a name");
                }
            }

            if (!this.isChecklistComplete(detail.tenderDocumentsChecklist)) {
                // Warning only - doesn't block submission
                page1Errors.push("Tender documents checklist is incomplete (notification will be sent)");
            }

            // Only mark as incomplete if contacts are missing/invalid
            if (!detail.contacts || detail.contacts.length === 0) {
                incompletePages.push(1);
                errors[1] = page1Errors.filter(e => !e.includes("notification"));
            }
        }

        // Validate Page 2
        if (completedPages.includes(2)) {
            const page2Errors: string[] = [];

            if (detail.ldApplicable && !detail.maxLd) {
                page2Errors.push("LD details are incomplete");
            }

            if (detail.isPbgApplicable && !(detail.filledBgFormat as string[] | null)?.length && !detail.pbgBgId) {
                page2Errors.push("PBG details are incomplete");
            }

            if (detail.isContractAgreement && !(detail.contractAgreementFormat as string[] | null)?.length) {
                page2Errors.push("Contract agreement file is required");
            }

            if (page2Errors.length > 0) {
                incompletePages.push(2);
                errors[2] = page2Errors;
            }
        }

        // Validate Page 4
        if (completedPages.includes(4)) {
            const page4Errors: string[] = [];

            if (!detail.billingBoq || detail.billingBoq.length === 0) {
                page4Errors.push("At least one billing BOQ item is required");
            }

            if (!detail.billingAddresses || detail.billingAddresses.length === 0) {
                page4Errors.push("At least one billing address is required");
            }

            if (!detail.shippingAddresses || detail.shippingAddresses.length === 0) {
                page4Errors.push("At least one shipping address is required");
            }

            if (page4Errors.length > 0) {
                incompletePages.push(4);
                errors[4] = page4Errors;
            }
        }

        // Validate Page 5
        if (completedPages.includes(5)) {
            const page5Errors: string[] = [];

            if (detail.siteVisitNeeded && (!detail.siteVisitPerson || !(detail.siteVisitPerson as any)?.name?.trim())) {
                page5Errors.push("Site visit person details are required");
            }

            if (page5Errors.length > 0) {
                incompletePages.push(5);
                errors[5] = page5Errors;
            }
        }

        // Validate Page 6
        if (completedPages.includes(6)) {
            const page6Errors: string[] = [];

            if (detail.hasDiscrepancies && !detail.discrepancyComments?.trim()) {
                page6Errors.push("Discrepancy comments are required");
            }

            if (page6Errors.length > 0) {
                incompletePages.push(6);
                errors[6] = page6Errors;
            }
        }

        // Validate Page 7
        if (completedPages.includes(7)) {
            const page7Errors: string[] = [];

            if (detail.oeWoAmendmentNeeded === null || detail.oeWoAmendmentNeeded === undefined) {
                page7Errors.push("Amendment decision is required");
            }

            if (detail.oeWoAmendmentNeeded === false) {
                if (!detail.oeSignaturePrepared) {
                    page7Errors.push("OE signature must be prepared");
                }
                if (!detail.courierRequestPrepared) {
                    page7Errors.push("Courier request must be prepared");
                }
            }

            if (page7Errors.length > 0) {
                incompletePages.push(7);
                errors[7] = page7Errors;
            }
        }

        const missingRequiredPages = this.getMissingPages(detail);
        const isValid = incompletePages.length === 0 && missingRequiredPages.length === 0;

        return {
            isValid,
            missingRequiredPages,
            incompletePages,
            errors,
        };
    }

    private getMissingPages(detail: any): number[] {
        const completed = new Set<number>((detail.completedPages as number[]) ?? []);
        return ALL_PAGES.filter(page => !completed.has(page));
    }

    private getSubmissionBlockers(detail: any): string[] {
        const blockers: string[] = [];

        const missingPages = this.getMissingPages(detail);
        if (missingPages.length > 0) {
            blockers.push(`Steps ${missingPages.join(", ")} must be completed before submission`);
        }

        if (detail.oeWoAmendmentNeeded === true) {
            blockers.push("WO Amendment is pending");
        }

        if (detail.oeWoAmendmentNeeded === false) {
            if (!detail.oeSignaturePrepared) {
                blockers.push("OE Signature must be prepared");
            }
            if (!detail.courierRequestPrepared) {
                blockers.push("Courier request must be prepared");
            }
        }

        return blockers;
    }
    // PAGE SAVE/SUBMIT OPERATIONS
    async savePageDraft(id: number, pageNum: number, data: PageData, userId?: number) {
        const detail = await this.findById(id);

        const updateValues: Record<string, unknown> = {
            updatedAt: new Date(),
            updatedBy: userId ?? null,
        };

        // Map page-specific data to update values
        this.mapPageDataToUpdate(pageNum, data, updateValues);

        const [row] = await this.db
            .update(woDetails)
            .set(updateValues as Partial<typeof woDetails.$inferInsert>)
            .where(eq(woDetails.id, id))
            .returning();

        // Handle page-specific related data
        await this.savePageRelatedData(id, detail.woBasicDetailId, pageNum, data);

        await this.logHistory({
            woDetailId: id,
            pageNo: pageNum,
            action: "draft_saved",
            statusAfter: row!.status,
            metadata: {
                currentPage: row!.currentPage,
                completedPages: (row!.completedPages as number[]) ?? [],
                skippedPages: (row!.skippedPages as number[]) ?? [],
            },
            userId,
        });

        return this.mapRowToResponse(row!);
    }

    async savePage(id: number, pageNum: number, data: PageData, userId?: number) {
        const detail = await this.findById(id);

        const updateValues: Record<string, unknown> = {
            updatedAt: new Date(),
            updatedBy: userId ?? null,
        };

        // Update status if draft
        if (detail.status === "draft") {
            updateValues.status = "in_progress";
        }

        // Map page-specific data
        this.mapPageDataToUpdate(pageNum, data, updateValues);

        const [row] = await this.db
            .update(woDetails)
            .set(updateValues as Partial<typeof woDetails.$inferInsert>)
            .where(eq(woDetails.id, id))
            .returning();

        // Handle page-specific related data
        await this.savePageRelatedData(id, detail.woBasicDetailId, pageNum, data);

        await this.logHistory({
            woDetailId: id,
            pageNo: pageNum,
            action: "page_saved",
            statusAfter: row!.status,
            metadata: {
                currentPage: row!.currentPage,
                completedPages: (row!.completedPages as number[]) ?? [],
                skippedPages: (row!.skippedPages as number[]) ?? [],
            },
            userId,
        });

        return this.mapRowToResponse(row!);
    }

    async submitPage(id: number, pageNum: number, data: PageData, userId?: number) {
        const detail = await this.findById(id);

        const now = new Date();
        const updateValues: Record<string, unknown> = {
            updatedAt: now,
            updatedBy: userId ?? null,
        };

        // Update status
        if (detail.status === "draft") {
            updateValues.status = "in_progress";
        }

        // Map page-specific data
        this.mapPageDataToUpdate(pageNum, data, updateValues);

        // Mark page as completed
        const completedPages = [...((detail.completedPages as number[]) || [])];
        if (!completedPages.includes(pageNum)) {
            completedPages.push(pageNum);
        }
        updateValues.completedPages = completedPages;

        // Remove from skipped if was skipped
        const skippedPages = ((detail.skippedPages as number[]) || []).filter((p: number) => p !== pageNum);
        updateValues.skippedPages = skippedPages;

        // Move to next page if not on last
        if (pageNum < TOTAL_PAGES) {
            updateValues.currentPage = pageNum + 1;
        }

        // Page-specific timestamps
        this.setPageTimestamps(pageNum, data, updateValues, now);

        const [row] = await this.db
            .update(woDetails)
            .set(updateValues as Partial<typeof woDetails.$inferInsert>)
            .where(eq(woDetails.id, id))
            .returning();

        // Handle page-specific related data
        await this.savePageRelatedData(id, detail.woBasicDetailId, pageNum, data);

        await this.logHistory({
            woDetailId: id,
            pageNo: pageNum,
            action: "page_submitted",
            statusAfter: row!.status,
            metadata: {
                currentPage: row!.currentPage,
                completedPages: (row!.completedPages as number[]) ?? [],
                skippedPages: (row!.skippedPages as number[]) ?? [],
            },
            userId,
        });

        return {
            ...this.mapRowToResponse(row!),
            message: `Page ${pageNum} submitted successfully`,
            nextPage: pageNum < TOTAL_PAGES ? pageNum + 1 : null,
        };
    }

    async skipPage(id: number, pageNum: number, data?: { reason?: string }, userId?: number) {
        const detail = await this.findById(id);

        const now = new Date();
        const updateValues: Record<string, unknown> = {
            updatedAt: now,
            updatedBy: userId ?? null,
        };

        // Update status
        if (detail.status === "draft") {
            updateValues.status = "in_progress";
        }

        // Mark page as skipped
        const skippedPages = [...((detail.skippedPages as number[]) || [])];
        if (!skippedPages.includes(pageNum)) {
            skippedPages.push(pageNum);
        }
        updateValues.skippedPages = skippedPages;

        // Remove from completed if was completed
        const completedPages = ((detail.completedPages as number[]) || []).filter((p: number) => p !== pageNum);
        updateValues.completedPages = completedPages;

        // Move to next page
        if (pageNum < TOTAL_PAGES) {
            updateValues.currentPage = pageNum + 1;
        }

        const [row] = await this.db
            .update(woDetails)
            .set(updateValues as Partial<typeof woDetails.$inferInsert>)
            .where(eq(woDetails.id, id))
            .returning();

        await this.logHistory({
            woDetailId: id,
            pageNo: pageNum,
            action: "page_skipped",
            statusAfter: row!.status,
            remarks: data?.reason ?? null,
            metadata: {
                currentPage: row!.currentPage,
                completedPages: (row!.completedPages as number[]) ?? [],
                skippedPages: (row!.skippedPages as number[]) ?? [],
            },
            userId,
        });

        return {
            ...this.mapRowToResponse(row!),
            message: `Page ${pageNum} skipped`,
            nextPage: pageNum < TOTAL_PAGES ? pageNum + 1 : null,
        };
    }

    private async resetAcceptanceDecision(woDetailId: number, userId?: number) {
        const [existing] = await this.db.select().from(woAcceptance).where(eq(woAcceptance.woDetailId, woDetailId)).limit(1);

        if (!existing) return;
        if (existing.decision !== "amendment_needed" && existing.status !== "awaiting_amendment") {
            return;
        }

        const now = new Date();
        await this.db
            .update(woAcceptance)
            .set({
                status: "pending_review",
                decision: null,
                decisionRemarks: null,
                finalDecisionAt: null,
                acceptedAt: null,
                queryRaisedAt: null,
                queryRespondedAt: null,
                updatedAt: now,
                updatedBy: userId ?? null,
            })
            .where(eq(woAcceptance.woDetailId, woDetailId));
    }

    async submitForReview(id: number, userId?: number) {
        const detail = await this.findById(id);

        const blockers = this.getSubmissionBlockers(detail);
        if (blockers.length > 0) {
            throw new BadRequestException({
                message: "Cannot submit for review",
                blockers,
            });
        }

        const now = new Date();

        const [row] = await this.db
            .update(woDetails)
            .set({
                status: "wo_details_filled",
                completedAt: now,
                updatedAt: now,
                updatedBy: userId ?? null,
            })
            .where(eq(woDetails.id, id))
            .returning();

        // Create or reset WO Acceptance record
        await this.db
            .insert(woAcceptance)
            .values({
                woDetailId: id,
                status: "pending_review",
                createdAt: now,
                updatedAt: now,
                createdBy: userId ?? null,
            })
            .onConflictDoUpdate({
                target: woAcceptance.woDetailId,
                set: {
                    updatedAt: now,
                    updatedBy: userId ?? null,
                },
            });

        await this.resetAcceptanceDecision(id, userId);
        await recomputeWorkflowStage(this.db, id);

        await this.logHistory({
            woDetailId: id,
            action: "submitted_for_review",
            statusAfter: row!.status,
            metadata: {
                currentPage: row!.currentPage,
                completedPages: (row!.completedPages as number[]) ?? [],
                skippedPages: (row!.skippedPages as number[]) ?? [],
            },
            userId,
        });

        return {
            ...this.mapRowToResponse(row!),
            message: "WO Details submitted for TL review",
        };
    }

    async submitAllPages(id: number, userId?: number) {
        const detail = await this.findByIdWithRelations(id);
        const missingRequiredPages = this.getMissingPages(detail);
        const blockers = this.getSubmissionBlockers(detail);

        if (blockers.length > 0) {
            throw new BadRequestException({
                message: "Cannot submit WO Details",
                blockers,
                missingRequiredPages,
            });
        }

        const now = new Date();
        const completedPages = [...new Set((detail.completedPages as number[]) ?? [])].filter(page => ALL_PAGES.includes(page)).sort((a, b) => a - b);

        const [row] = await this.db
            .update(woDetails)
            .set({
                status: "wo_details_filled",
                currentPage: TOTAL_PAGES,
                completedPages,
                skippedPages: [],
                completedAt: now,
                updatedAt: now,
                updatedBy: userId ?? null,
            })
            .where(eq(woDetails.id, id))
            .returning();

        await this.db
            .insert(woAcceptance)
            .values({
                woDetailId: id,
                status: "pending_review",
                createdAt: now,
                updatedAt: now,
                createdBy: userId ?? null,
            })
            .onConflictDoUpdate({
                target: woAcceptance.woDetailId,
                set: {
                    updatedAt: now,
                    updatedBy: userId ?? null,
                },
            });

        await this.resetAcceptanceDecision(id, userId);
        await recomputeWorkflowStage(this.db, id);

        await this.logHistory({
            woDetailId: id,
            action: "all_pages_submitted",
            statusAfter: row!.status,
            metadata: {
                currentPage: row!.currentPage,
                completedPages: (row!.completedPages as number[]) ?? [],
                skippedPages: (row!.skippedPages as number[]) ?? [],
            },
            userId,
        });

        return {
            valid: true,
            pageErrors: {},
            message: "WO Details submitted for TL review",
            data: this.mapRowToResponse(row!),
        };
    }
    async completeUpload(id: number, userId?: number) {
        const [detail] = await this.db
            .select({
                id: woDetails.id,
                woBasicDetailId: woDetails.woBasicDetailId,
            })
            .from(woDetails)
            .where(eq(woDetails.id, id))
            .limit(1);

        if (!detail) {
            throw new NotFoundException(`WO Detail with ID ${id} not found`);
        }

        const [acceptance] = await this.db
            .select({
                id: woAcceptance.id,
                status: woAcceptance.status,
                decision: woAcceptance.decision,
            })
            .from(woAcceptance)
            .where(eq(woAcceptance.woDetailId, id))
            .limit(1);

        if (!acceptance) {
            throw new BadRequestException("WO acceptance record not found");
        }

        const isApproved = acceptance.decision === "accepted" || acceptance.status === "completed";

        if (!isApproved) {
            throw new BadRequestException("WO must be accepted by TL before the upload can be completed");
        }

        const now = new Date();

        await this.db.transaction(async tx => {
            await tx
                .update(woDetails)
                .set({
                    status: "wo_details_filled",
                    completedAt: now,
                    updatedAt: now,
                    updatedBy: userId ?? null,
                })
                .where(eq(woDetails.id, id));

            await tx
                .update(woAcceptance)
                .set({
                    status: "completed",
                    isCompleted: true,
                    completedAt: now,
                    updatedAt: now,
                    updatedBy: userId ?? null,
                })
                .where(eq(woAcceptance.woDetailId, id));
        });

        await recomputeWorkflowStage(this.db, id);

        return { message: "WO upload completed successfully" };
    }

    // GET PAGE DATA
    async getPageData(id: number, pageNum: number) {
        const detail = await this.findByIdWithRelations(id);

        switch (pageNum) {
            case 1:
                return {
                    contacts: detail.contacts.map(c => ({
                        id: c.id,
                        organization: c.organization,
                        departments: c.departments,
                        name: c.name,
                        designation: c.designation,
                        phone: c.phone,
                        email: c.email,
                        createdAt: c.createdAt.toISOString(),
                        updatedAt: c.updatedAt.toISOString(),
                    })),
                    tenderDocumentsChecklist: detail.tenderDocumentsChecklist,
                    checklistCompletedAt: detail.checklistCompletedAt,
                    checklistIncompleteNotifiedAt: detail.checklistIncompleteNotifiedAt,
                    isChecklistComplete: this.isChecklistComplete(detail.tenderDocumentsChecklist),
                    incompleteItems: this.getIncompleteChecklistItems(detail.tenderDocumentsChecklist),
                };

            case 2:
                return {
                    ldApplicable: detail.ldApplicable,
                    maxLd: detail.maxLd,
                    ldStartDate: detail.ldStartDate,
                    maxLdDate: detail.maxLdDate,
                    isPbgApplicable: detail.isPbgApplicable,
                    filledBgFormat: detail.filledBgFormat,
                    pbgBgId: detail.pbgBgId,
                    isContractAgreement: detail.isContractAgreement,
                    contractAgreementFormat: detail.contractAgreementFormat,
                    detailedPoApplicable: detail.detailedPoApplicable,
                    detailedPoFollowupId: detail.detailedPoFollowupId,
                };

            case 3:
                return {
                    swotStrengths: detail.swotStrengths,
                    swotWeaknesses: detail.swotWeaknesses,
                    swotOpportunities: detail.swotOpportunities,
                    swotThreats: detail.swotThreats,
                    swotCompletedAt: detail.swotCompletedAt,
                    hasContent: !!(detail.swotStrengths || detail.swotWeaknesses || detail.swotOpportunities || detail.swotThreats),
                };

            case 4:
                const billingTotal = this.calculateTotal(detail.billingBoq);
                const buybackTotal = this.calculateTotal(detail.buybackBoq);
                return {
                    buybackBoqApplicable: detail.buybackBoqApplicable,
                    billingBoq: detail.billingBoq.map(item => ({
                        id: item.id,
                        srNo: item.srNo,
                        itemDescription: item.itemDescription,
                        quantity: item.quantity,
                        rate: item.rate,
                        amount: item.amount,
                        gstRate: item.gstRate,
                        gstAmount: item.gstAmount,
                        totalAmount: item.totalAmount,
                        sortOrder: item.sortOrder,
                        createdAt: item.createdAt.toISOString(),
                        updatedAt: item.updatedAt.toISOString(),
                    })),
                    buybackBoq: detail.buybackBoq.map(item => ({
                        id: item.id,
                        srNo: item.srNo,
                        itemDescription: item.itemDescription,
                        quantity: item.quantity,
                        rate: item.rate,
                        amount: item.amount,
                        gstRate: item.gstRate,
                        gstAmount: item.gstAmount,
                        totalAmount: item.totalAmount,
                        sortOrder: item.sortOrder,
                        createdAt: item.createdAt.toISOString(),
                        updatedAt: item.updatedAt.toISOString(),
                    })),
                    billingAddresses: detail.billingAddresses.map(addr => ({
                        id: addr.id,
                        srNos: addr.srNos,
                        customerName: addr.customerName,
                        address: addr.address,
                        gst: addr.gst,
                        createdAt: addr.createdAt.toISOString(),
                        updatedAt: addr.updatedAt.toISOString(),
                    })),
                    shippingAddresses: detail.shippingAddresses.map(addr => ({
                        id: addr.id,
                        srNos: addr.srNos,
                        customerName: addr.customerName,
                        address: addr.address,
                        gst: addr.gst,
                        createdAt: addr.createdAt.toISOString(),
                        updatedAt: addr.updatedAt.toISOString(),
                    })),
                    billingTotal,
                    buybackTotal,
                };

            case 5:
                return {
                    siteVisitNeeded: detail.siteVisitNeeded,
                    siteVisitPerson: detail.siteVisitPerson,
                    documentsFromTendering: detail.documentsFromTendering,
                    documentsNeeded: detail.documentsNeeded,
                    documentsInHouse: detail.documentsInHouse,
                    totalDocuments: (detail.documentsFromTendering?.length ?? 0) + (detail.documentsNeeded?.length ?? 0) + (detail.documentsInHouse?.length ?? 0),
                };

            case 6:
                return {
                    costingSheetLink: detail.costingSheetLink,
                    hasDiscrepancies: detail.hasDiscrepancies,
                    discrepancyComments: detail.discrepancyComments,
                    discrepancyNotifiedAt: detail.discrepancyNotifiedAt,
                };

            case 7:
                return {
                    oeWoAmendmentNeeded: detail.oeWoAmendmentNeeded,
                    oeAmendmentSubmittedAt: detail.oeAmendmentSubmittedAt,
                    oeSignaturePrepared: detail.oeSignaturePrepared,
                    courierRequestPrepared: detail.courierRequestPrepared,
                    courierRequestPreparedAt: detail.courierRequestPreparedAt,
                    canSubmitForReview: this.getSubmissionBlockers(detail).length === 0,
                    blockers: this.getSubmissionBlockers(detail),
                };

            default:
                throw new BadRequestException("Invalid page number");
        }
    }
    // IMPORT OPERATIONS
    async importTenderContacts(woBasicDetailId: number, woDetailId: number): Promise<ImportContactsResponse> {
        // Verify WO Detail exists
        await this.findById(woDetailId);

        // Get contacts from wo_contacts table
        const contacts = await this.db.select().from(woContacts).where(eq(woContacts.woBasicDetailId, woBasicDetailId));

        return {
            contacts: contacts.map(contact => ({
                id: contact.id,
                name: contact.name ?? "",
                designation: contact.designation ?? "",
                phone: contact.phone ?? "",
                email: contact.email ?? "",
                organization: contact.organization ?? "",
                departments: contact.departments ?? undefined,
            })),
            importedCount: contacts.length,
        };
    }
    // PRIVATE HELPER METHODS
    private mapPageDataToUpdate(pageNum: number, data: any, updateValues: Record<string, unknown>) {
        switch (pageNum) {
            case 1:
                if (data.tenderDocumentsChecklist !== undefined) {
                    updateValues.tenderDocumentsChecklist = data.tenderDocumentsChecklist;
                }
                // Contacts are handled separately in savePageRelatedData
                break;

            case 2:
                if (data.ldApplicable !== undefined) updateValues.ldApplicable = data.ldApplicable;
                if (data.maxLd !== undefined) updateValues.maxLd = data.maxLd;
                if (data.ldStartDate !== undefined) updateValues.ldStartDate = data.ldStartDate;
                if (data.maxLdDate !== undefined) updateValues.maxLdDate = data.maxLdDate;
                if (data.isPbgApplicable !== undefined) updateValues.isPbgApplicable = data.isPbgApplicable;
                if (data.filledBgFormat !== undefined) updateValues.filledBgFormat = data.filledBgFormat;
                if (data.pbgBgId !== undefined) updateValues.pbgBgId = data.pbgBgId;
                if (data.isContractAgreement !== undefined) updateValues.isContractAgreement = data.isContractAgreement;
                if (data.contractAgreementFormat !== undefined) updateValues.contractAgreementFormat = data.contractAgreementFormat;
                if (data.detailedPoApplicable !== undefined) updateValues.detailedPoApplicable = data.detailedPoApplicable;
                if (data.detailedPoFollowupId !== undefined) updateValues.detailedPoFollowupId = data.detailedPoFollowupId;
                break;

            case 3:
                if (data.swotStrengths !== undefined) updateValues.swotStrengths = data.swotStrengths;
                if (data.swotWeaknesses !== undefined) updateValues.swotWeaknesses = data.swotWeaknesses;
                if (data.swotOpportunities !== undefined) updateValues.swotOpportunities = data.swotOpportunities;
                if (data.swotThreats !== undefined) updateValues.swotThreats = data.swotThreats;
                break;

            case 4:
                if (data.buybackBoqApplicable !== undefined) updateValues.buybackBoqApplicable = data.buybackBoqApplicable;
                // BOQ and Addresses are handled separately in savePageRelatedData
                break;

            case 5:
                if (data.siteVisitNeeded !== undefined) updateValues.siteVisitNeeded = data.siteVisitNeeded;
                if (data.siteVisitPerson !== undefined) updateValues.siteVisitPerson = data.siteVisitPerson;
                if (data.documentsFromTendering !== undefined) updateValues.documentsFromTendering = data.documentsFromTendering;
                if (data.documentsNeeded !== undefined) updateValues.documentsNeeded = data.documentsNeeded;
                if (data.documentsInHouse !== undefined) updateValues.documentsInHouse = data.documentsInHouse;
                break;

            case 6:
                if (data.costingSheetLink !== undefined) updateValues.costingSheetLink = data.costingSheetLink || null;
                if (data.hasDiscrepancies !== undefined) updateValues.hasDiscrepancies = data.hasDiscrepancies;
                if (data.discrepancyComments !== undefined) updateValues.discrepancyComments = data.discrepancyComments;
                break;

            case 7:
                if (data.oeWoAmendmentNeeded !== undefined) updateValues.oeWoAmendmentNeeded = data.oeWoAmendmentNeeded;
                if (data.oeSignaturePrepared !== undefined) updateValues.oeSignaturePrepared = data.oeSignaturePrepared;
                if (data.courierRequestPrepared !== undefined) updateValues.courierRequestPrepared = data.courierRequestPrepared;
                break;
        }
    }

    private setPageTimestamps(pageNum: number, data: any, updateValues: Record<string, unknown>, now: Date) {
        switch (pageNum) {
            case 1:
                if (data.tenderDocumentsChecklist) {
                    const checklist = data.tenderDocumentsChecklist as TenderDocumentsChecklist;
                    const allComplete = TENDER_CHECKLIST_ITEMS.every(key => checklist[key] === true);
                    if (allComplete) {
                        updateValues.checklistCompletedAt = now;
                    } else {
                        updateValues.checklistIncompleteNotifiedAt = now;
                    }
                }
                break;

            case 3:
                updateValues.swotCompletedAt = now;
                break;

            case 6:
                if (data.hasDiscrepancies) {
                    updateValues.discrepancyNotifiedAt = now;
                }
                break;

            case 7:
                if (data.oeWoAmendmentNeeded) {
                    updateValues.oeAmendmentSubmittedAt = now;
                }
                if (data.courierRequestPrepared) {
                    updateValues.courierRequestPreparedAt = now;
                }
                break;
        }
    }

    private async savePageRelatedData(woDetailId: number, woBasicDetailId: number, pageNum: number, data: any) {
        switch (pageNum) {
            case 1:
                if (data.contacts !== undefined) {
                    await this.savePage1Contacts(woBasicDetailId, data.contacts);
                }
                break;

            case 4:
                await this.savePage4Data(woDetailId, woBasicDetailId, data);
                break;

            // Page 7 amendments are handled by WoAmendmentsModule
            // If you need to save amendments inline, add that logic here
        }
    }

    private async savePage1Contacts(woBasicDetailId: number, contacts: Page1ContactDto[]) {
        const now = new Date();

        // Delete existing contacts for this WO Basic Detail
        await this.db.delete(woContacts).where(eq(woContacts.woBasicDetailId, woBasicDetailId));

        // Insert new contacts
        if (contacts && contacts.length > 0) {
            const contactRows = contacts
                .filter(contact => contact.name?.trim()) // Filter out empty contacts
                .map(contact => ({
                    woBasicDetailId,
                    organization: contact.organization || null,
                    departments: contact.departments || null,
                    name: contact.name || null,
                    designation: contact.designation || null,
                    phone: contact.phone || null,
                    email: contact.email || null,
                    createdAt: now,
                    updatedAt: now,
                }));

            if (contactRows.length > 0) {
                await this.db.insert(woContacts).values(contactRows);
            }

            await this.clientDirectorySyncService.syncToClientDirectory(
                contactRows.map(c => ({
                    name: c.name ?? "",
                    email: c.email,
                    phone: c.phone,
                    org: c.organization,
                }))
            );
        }
    }

    private buildBoqRows(items: NonNullable<SavePage4Dto["billingBoq"]>, woDetailId: number, now: Date, inventoryMeta: Map<number, { itemCode: string; hsnCode: string | null }>) {
        return items.map((item, index) => {
            const basicAmount = parseFloat(item.quantity) * parseFloat(item.rate);
            const gstRate = item.gstRate ? parseFloat(item.gstRate) : 0;
            const gstAmount = (basicAmount * gstRate) / 100;
            const meta = item.inventoryItemId ? inventoryMeta.get(item.inventoryItemId) : undefined;

            return {
                woDetailId,
                srNo: item.srNo,
                inventoryItemId: item.inventoryItemId ?? null,
                itemCode: meta?.itemCode ?? item.itemCode?.trim() ?? null,
                itemDescription: item.itemDescription,
                hsnSac: item.hsnSac?.trim() || meta?.hsnCode || null,
                quantity: item.quantity,
                rate: item.rate,
                amount: basicAmount.toFixed(2),
                gstRate: gstRate.toFixed(2),
                gstAmount: gstAmount.toFixed(2),
                totalAmount: (basicAmount + gstAmount).toFixed(2),
                sortOrder: item.sortOrder ?? index + 1,
                createdAt: now,
                updatedAt: now,
            };
        });
    }

    private async savePage4Data(woDetailId: number, woBasicDetailId: number, data: SavePage4Dto) {
        const now = new Date();

        const inventoryItemIds = [...(data.billingBoq ?? []), ...(data.buybackBoq ?? [])].map(item => item.inventoryItemId).filter((id): id is number => typeof id === "number");

        const inventoryMeta = new Map<number, { itemCode: string; hsnCode: string | null }>();

        if (inventoryItemIds.length > 0) {
            const uniqueIds = [...new Set(inventoryItemIds)];
            const rows = await this.db
                .select({
                    id: inventoryItems.id,
                    itemCode: inventoryItems.itemCode,
                    hsnCode: inventoryItems.hsnCode,
                })
                .from(inventoryItems)
                .where(inArray(inventoryItems.id, uniqueIds));

            const foundIds = new Set(rows.map(row => row.id));
            const missingIds = uniqueIds.filter(id => !foundIds.has(id));
            if (missingIds.length > 0) {
                throw new BadRequestException(`Invalid inventory item id(s): ${missingIds.join(", ")}`);
            }

            for (const row of rows) {
                inventoryMeta.set(row.id, {
                    itemCode: row.itemCode,
                    hsnCode: row.hsnCode,
                });
            }
        }

        // Order Nature lives on the Basic Detail and is mirrored to the project
        if (data.orderNature !== undefined) {
            await this.db.update(woBasicDetails).set({ orderNature: data.orderNature, updatedAt: now }).where(eq(woBasicDetails.id, woBasicDetailId));

            await this.db.update(projects).set({ orderNature: data.orderNature, updatedAt: now }).where(eq(projects.woBasicDetailId, woBasicDetailId));
        }

        // Handle Billing BOQ
        if (data.billingBoq !== undefined) {
            await this.db.delete(woBillingBoq).where(eq(woBillingBoq.woDetailId, woDetailId));

            if (data.billingBoq.length > 0) {
                const billingItems = this.buildBoqRows(data.billingBoq, woDetailId, now, inventoryMeta);
                await this.db.insert(woBillingBoq).values(billingItems);
            }
        }

        // Handle Buyback BOQ
        if (data.buybackBoq !== undefined) {
            await this.db.delete(woBuybackBoq).where(eq(woBuybackBoq.woDetailId, woDetailId));

            if (data.buybackBoq.length > 0) {
                const buybackItems = this.buildBoqRows(data.buybackBoq, woDetailId, now, inventoryMeta);
                await this.db.insert(woBuybackBoq).values(buybackItems);
            }
        }

        // Handle Billing Addresses
        if (data.billingAddresses !== undefined) {
            await this.db.delete(woBillingAddresses).where(eq(woBillingAddresses.woDetailId, woDetailId));

            if (data.billingAddresses.length > 0) {
                const billingAddrs = data.billingAddresses.map(addr => ({
                    woDetailId,
                    srNos: addr.srNos,
                    customerName: addr.customerName,
                    address: addr.address,
                    gst: addr.gst?.trim() || null,
                    createdAt: now,
                    updatedAt: now,
                }));
                await this.db.insert(woBillingAddresses).values(billingAddrs);
            }
        }

        // Handle Shipping Addresses
        if (data.shippingAddresses !== undefined) {
            await this.db.delete(woShippingAddresses).where(eq(woShippingAddresses.woDetailId, woDetailId));

            if (data.shippingAddresses.length > 0) {
                const shippingAddrs = data.shippingAddresses.map(addr => ({
                    woDetailId,
                    srNos: addr.srNos,
                    customerName: addr.customerName,
                    address: addr.address,
                    gst: addr.gst?.trim() || null,
                    createdAt: now,
                    updatedAt: now,
                }));
                await this.db.insert(woShippingAddresses).values(shippingAddrs);
            }
        }
    }

    private isChecklistComplete(checklist: TenderDocumentsChecklist | null): boolean {
        if (!checklist) return false;
        return TENDER_CHECKLIST_ITEMS.every(key => checklist[key] === true);
    }

    private getIncompleteChecklistItems(checklist: TenderDocumentsChecklist | null): string[] {
        if (!checklist) return [...TENDER_CHECKLIST_ITEMS];
        return TENDER_CHECKLIST_ITEMS.filter(key => checklist[key] !== true);
    }

    private calculateTotal(items: any[]): string {
        if (!items || items.length === 0) return "0.00";
        const total = items.reduce((sum, item) => {
            const amount = parseFloat(item.totalAmount ?? item.amount ?? "0");
            return sum + (isNaN(amount) ? 0 : amount);
        }, 0);
        return total.toFixed(2);
    }

    // HISTORY
    async getHistory(woDetailId: number) {
        return this.db
            .select({
                id: woDetailsHistory.id,
                woDetailId: woDetailsHistory.woDetailId,
                pageNo: woDetailsHistory.pageNo,
                action: woDetailsHistory.action,
                statusAfter: woDetailsHistory.statusAfter,
                remarks: woDetailsHistory.remarks,
                metadata: woDetailsHistory.metadata,
                actorId: woDetailsHistory.actorId,
                actorName: users.name,
                createdAt: woDetailsHistory.createdAt,
            })
            .from(woDetailsHistory)
            .leftJoin(users, eq(users.id, woDetailsHistory.actorId))
            .where(eq(woDetailsHistory.woDetailId, woDetailId))
            .orderBy(desc(woDetailsHistory.createdAt), desc(woDetailsHistory.id));
    }

    // STEP STATUSES
    async getStepStatuses(woDetailId: number) {
        this.logger.log(`getStepStatuses: computing step statuses for woDetailId=${woDetailId}`);

        const [detail] = await this.db
            .select({
                id: woDetails.id,
                woBasicDetailId: woDetails.woBasicDetailId,
                status: woDetails.status,
                isContractAgreement: woDetails.isContractAgreement,
                veSigned: woDetails.veSigned,
                clientAndVeSigned: woDetails.clientAndVeSigned,
            })
            .from(woDetails)
            .where(eq(woDetails.id, woDetailId))
            .limit(1);

        if (!detail) {
            this.logger.warn(`getStepStatuses: woDetail id=${woDetailId} not found — all steps false`);
            return {
                "basic-details": false,
                "wo-details": false,
                "kick-off": false,
                "contract-agreement": false,
                "po-dashboard": false,
            };
        }

        const [kickoff, acceptance] = await Promise.all([
            this.db
                .select({ id: woKickoffMeetings.id, momFilePath: woKickoffMeetings.momFilePath })
                .from(woKickoffMeetings)
                .where(eq(woKickoffMeetings.woDetailId, woDetailId))
                .limit(1),
            this.db
                .select({
                    id: woAcceptance.id,
                    status: woAcceptance.status,
                    decision: woAcceptance.decision,
                    isCompleted: woAcceptance.isCompleted,
                })
                .from(woAcceptance)
                .where(eq(woAcceptance.woDetailId, woDetailId))
                .limit(1),
        ]);

        const acceptanceRecord = acceptance[0];
        const isApproved = acceptanceRecord?.decision === "accepted" || acceptanceRecord?.status === "completed";
        const isAmendmentPending = acceptanceRecord?.decision === "amendment_needed" || acceptanceRecord?.status === "awaiting_amendment";
        const kickoffDone = Boolean(kickoff[0]?.momFilePath);
        const contractDone = !detail.isContractAgreement || (Boolean(detail.veSigned) && Boolean(detail.clientAndVeSigned));

        const result = {
            "basic-details": true,
            "wo-details": detail.status === "wo_details_filled" && !isAmendmentPending,
            "kick-off": isApproved && kickoffDone,
            "contract-agreement": isApproved && contractDone,
            "po-dashboard": false,
        };

        this.logger.log(`getStepStatuses: woDetailId=${woDetailId} → ${JSON.stringify(result)}`);
        return result;
    }

    // CONSOLIDATED DATA
    async getTenderConsolidatedData(tenderId: number) {
        const { rows } = await this.db.execute(sql`
      SELECT
        ti.documents,
        (SELECT tcs.google_sheet_url
         FROM ${tenderCostingSheets} tcs
         WHERE tcs.tender_id = ti.id
         LIMIT 1) AS costing_sheet_url,
        (SELECT COALESCE(json_agg(json_build_object('path', rrd.path)), '[]'::json)
         FROM ${rfqs} r
         JOIN ${rfqResponses} rr ON rr.rfq_id = r.id
         JOIN ${rfqResponseDocuments} rrd ON rrd.rfq_response_id = rr.id
         WHERE r.tender_id = ti.id) AS rfq_response_documents
      FROM ${tenderInfos} ti
      WHERE ti.id = ${tenderId}
    `);

        const row = rows?.[0];
        if (!row) {
            throw new NotFoundException(`Tender with ID ${tenderId} not found`);
        }

        let tenderDocuments: string[] = [];
        if (row.documents) {
            try {
                const parsed = JSON.parse(row.documents as string);
                tenderDocuments = Array.isArray(parsed) ? parsed.filter(Boolean).map(String) : [];
            } catch {
                tenderDocuments = [];
            }
        }

        let rfqDocs: { path: string }[] = [];
        if (row.rfq_response_documents) {
            try {
                const raw = typeof row.rfq_response_documents === "string" ? JSON.parse(row.rfq_response_documents as string) : row.rfq_response_documents;
                rfqDocs = Array.isArray(raw) ? raw : [];
            } catch {
                rfqDocs = [];
            }
        }

        return {
            tenderDocuments,
            costingSheetUrl: (row.costing_sheet_url as string) ?? null,
            rfqResponseDocuments: rfqDocs,
        };
    }

    // DASHBOARD
    async getDashboardSummary(user: ValidatedUser, teamId?: number) {
        const conditions: any[] = [eq(woDetails.status, "wo_details_filled")];
        if (user) {
            conditions.push(...this.buildRoleFilterConditions(user, teamId));
        }
        const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

        const [summary] = await this.db
            .select({
                accepted: sql<number>`count(*) filter (where ${woAcceptance.decision} = 'accepted' or ${woAcceptance.status} = 'completed')::int`,
                amendmentNeeded: sql<number>`count(*) filter (where ${woDetails.oeWoAmendmentNeeded} = true or ${woAcceptance.status} = 'awaiting_amendment' or ${woAcceptance.decision} = 'amendment_needed')::int`,
                total: sql<number>`count(*)::int`,
            })
            .from(woDetails)
            .leftJoin(woAcceptance, eq(woDetails.id, woAcceptance.woDetailId))
            .leftJoin(woBasicDetails, eq(woDetails.woBasicDetailId, woBasicDetails.id))
            .where(whereClause);

        const acceptedCount = summary?.accepted ?? 0;
        const amendmentNeededCount = summary?.amendmentNeeded ?? 0;
        const totalCount = summary?.total ?? 0;
        const pendingCount = Math.max(0, totalCount - acceptedCount - amendmentNeededCount);

        return {
            summary: {
                pending: pendingCount,
                accepted: acceptedCount,
                amendmentNeeded: amendmentNeededCount,
            },
            generatedAt: new Date().toISOString(),
        };
    }
}
