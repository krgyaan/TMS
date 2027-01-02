import { Inject, Injectable, NotFoundException } from "@nestjs/common";
import { and, asc, count, desc, eq, gte, ilike, like, lte, or, sql, type SQLWrapper } from "drizzle-orm";

import { DRIZZLE } from "@/db/database.module";
import type { DbInstance } from "@/db";

import { projects } from "@/db/schemas/master/projects.schema";
import { woBasicDetails } from "@/db/schemas/operations/work-order.schema";
import { organizations } from "@/db/schemas/master/organizations.schema";
import { items } from "@/db/schemas/master/items.schema";
import { locations } from "@/db/schemas/master/locations.schema";
import { tenderInfos } from "@/db/schemas/tendering/tenders.schema";
import { tenderInformation } from "@/db/schemas/tendering/tender-info-sheet.schema";
import { users } from "@/db/schemas/auth/users.schema";
import { CashFlowService } from "@/modules/operations/cash-flows/cash-flow.service";

import type { CreateProjectDto, ListProjectsFilters, UpdateProjectDto } from "./dto/projects-master.dto";

type ProjectRow = typeof projects.$inferSelect;

type ProjectListRow = ProjectRow & {
    organizationName?: string | null;
    itemName?: string | null;
    locationName?: string | null;
    tenderName?: string | null;
    tenderNo?: string | null;
    teamMemberName?: string | null;
};

@Injectable()
export class ProjectsMasterService {
    constructor(
        @Inject(DRIZZLE) private readonly db: DbInstance,
        private readonly cashFlowService: CashFlowService
    ) {}

    private async generateProjectCodeAndName(input: {
        teamName: string;
        organisationId?: number | null;
        itemId: number;
        locationId?: number | null;
    }): Promise<{ projectCode: string; projectName: string }> {
        const [org] = input.organisationId ? await this.db.select().from(organizations).where(eq(organizations.id, input.organisationId)) : [undefined];
        const [itemRow] = await this.db.select().from(items).where(eq(items.id, input.itemId));
        const [location] = input.locationId ? await this.db.select().from(locations).where(eq(locations.id, input.locationId)) : [undefined];

        const teamCode = input.teamName.toUpperCase();
        const orgCode = (org as any)?.acronym?.toUpperCase?.() ?? "ORG";
        const itemCode = itemRow?.name?.toUpperCase() ?? "ITEM";
        const locCode = (location as any)?.acronym?.toUpperCase?.() ?? "LOC";

        const now = new Date();
        const year = now.getFullYear();
        const month = now.getMonth() + 1;
        const from = month >= 4 ? year.toString().slice(-2) : (year - 1).toString().slice(-2);
        const to = ((parseInt(from, 10) + 1) % 100).toString().padStart(2, "0");
        const fy = `${from}${to}`;

        const prefix = `${teamCode}/${fy}/${orgCode}/${itemCode}/${locCode}`;

        const last = await this.db
            .select()
            .from(projects)
            .where(like(projects.projectCode, `${prefix}/%`))
            .orderBy(desc(projects.id))
            .limit(1);

        let next = 1;
        if (last[0]?.projectCode) {
            const match = last[0].projectCode.match(/(\d{4})$/);
            if (match) next = parseInt(match[1], 10) + 1;
        }

        const projectCode = `${prefix}/${next.toString().padStart(4, "0")}`;

        const organizationName = (org as any)?.name ?? "ORG";
        const itemName = itemRow?.name ?? "ITEM";
        const locationName = (location as any)?.name ?? "LOC";

        const projectName = `${organizationName} - ${itemName} - ${locationName}`;

        return { projectCode, projectName };
    }

    private normalizeFilePaths(value: string[] | string | null | undefined): string[] | null {
        if (!value) return null;

        let paths: string[] = [];

        if (Array.isArray(value)) {
            paths = value;
        } else if (typeof value === "string") {
            paths = [value];
        }

        // Normalize each path
        const normalized = paths
            .filter(p => p && typeof p === "string" && p.trim() !== "")
            .map(
                p =>
                    p
                        .trim()
                        .replace(/\\/g, "/") // Replace backslashes
                        .replace(/\/+/g, "/") // Remove duplicate slashes
            );

        return normalized.length > 0 ? normalized : null;
    }

    private getSortColumn(field?: string): SQLWrapper | undefined {
        const mapping: Record<string, SQLWrapper> = {
            id: projects.id,
            teamName: projects.teamName,
            projectName: projects.projectName,
            projectCode: projects.projectCode,
            poNo: projects.poNo,
            poDate: projects.poDate,
            orderNature: projects.orderNature,
            poReceivedStatus: projects.poReceivedStatus,
            sapPoDate: projects.sapPoDate,
            sapPoNo: projects.sapPoNo,
            performanceDate: projects.performanceDate,
            completionDate: projects.completionDate,
            createdAt: projects.createdAt,
            updatedAt: projects.updatedAt,
            organizationName: organizations.name,
            itemName: items.name,
            locationName: locations.name,
            tenderName: tenderInfos.tenderName,
            tenderNo: tenderInfos.tenderNo,
            teamMemberName: users.name,
        };
        return field ? mapping[field] : undefined;
    }

    async findAll(filters: ListProjectsFilters) {
        const page = filters.page && filters.page > 0 ? filters.page : 1;
        const limit = filters.limit && filters.limit > 0 ? filters.limit : 50;
        const offset = (page - 1) * limit;

        const whereConditions: any[] = [];

        if (filters.search) {
            const pattern = `%${filters.search}%`;
            whereConditions.push(or(ilike(projects.projectName, pattern), ilike(projects.projectCode, pattern), ilike(projects.teamName, pattern), ilike(projects.poNo, pattern)));
        }

        if (filters.teamName) {
            whereConditions.push(ilike(projects.teamName, `%${filters.teamName}%`));
        }
        if (filters.organisationId) {
            whereConditions.push(eq(projects.organisationId, filters.organisationId));
        }
        if (filters.itemId) {
            whereConditions.push(eq(projects.itemId, filters.itemId));
        }
        if (filters.locationId) {
            whereConditions.push(eq(projects.locationId, filters.locationId));
        }

        if (filters.fromDate) {
            whereConditions.push(gte(projects.poDate, sql`${filters.fromDate}::date`));
        }
        if (filters.toDate) {
            whereConditions.push(lte(projects.poDate, sql`${filters.toDate}::date`));
        }

        const where = whereConditions.length > 0 ? and(...whereConditions) : undefined;

        const sortColumn = this.getSortColumn(filters.sortBy);
        const orderByClause = sortColumn ? (filters.sortOrder === "desc" ? desc(sortColumn) : asc(sortColumn)) : desc(projects.createdAt);

        const [rows, [{ total }]] = await Promise.all([
            this.db
                .select({
                    id: projects.id,
                    teamName: projects.teamName,
                    organisationId: projects.organisationId,
                    itemId: projects.itemId,
                    locationId: projects.locationId,
                    poNo: projects.poNo,
                    projectCode: projects.projectCode,
                    projectName: projects.projectName,
                    poUpload: projects.poUpload,
                    poDate: projects.poDate,
                    orderNature: projects.orderNature,
                    poReceivedStatus: projects.poReceivedStatus,
                    sapPoUpload: projects.sapPoUpload,
                    performanceProof: projects.performanceProof,
                    performanceDate: projects.performanceDate,
                    completionProof: projects.completionProof,
                    completionDate: projects.completionDate,
                    createdAt: projects.createdAt,
                    updatedAt: projects.updatedAt,
                    sapPoDate: projects.sapPoDate,
                    sapPoNo: projects.sapPoNo,
                    tenderId: projects.tenderId,
                    enquiryId: projects.enquiryId,
                    insuranceRequired: projects.insuranceRequired,
                    insuranceRequiredRemark: projects.insuranceRequiredRemark,
                    woBasicDetailId: projects.woBasicDetailId,
                    dashboardStatus: projects.dashboardStatus,
                    organizationName: organizations.name,
                    itemName: items.name,
                    locationName: locations.name,
                    tenderName: tenderInfos.tenderName,
                    tenderNo: tenderInfos.tenderNo,
                    teamMemberName: users.name,
                })
                .from(projects)
                .leftJoin(organizations, eq(organizations.id, projects.organisationId as any))
                .leftJoin(items, eq(items.id, projects.itemId))
                .leftJoin(locations, eq(locations.id, projects.locationId as any))
                .leftJoin(tenderInfos, eq(tenderInfos.id, projects.tenderId as any))
                .leftJoin(users, eq(users.id, tenderInfos.teamMember as any))
                .where(where as any)
                .orderBy(orderByClause)
                .limit(limit)
                .offset(offset),
            this.db.select({ total: count() }).from(projects).where(where),
        ]);

        const data: ProjectListRow[] = rows.map(row => ({
            id: row.id,
            teamName: row.teamName,
            organisationId: row.organisationId,
            itemId: row.itemId,
            locationId: row.locationId,
            poNo: row.poNo,
            projectCode: row.projectCode,
            projectName: row.projectName,
            poUpload: row.poUpload,
            poDate: row.poDate,
            orderNature: row.orderNature,
            poReceivedStatus: row.poReceivedStatus,
            sapPoUpload: row.sapPoUpload,
            performanceProof: row.performanceProof,
            performanceDate: row.performanceDate,
            completionProof: row.completionProof,
            completionDate: row.completionDate,
            createdAt: row.createdAt,
            updatedAt: row.updatedAt,
            sapPoDate: row.sapPoDate,
            sapPoNo: row.sapPoNo,
            tenderId: row.tenderId,
            enquiryId: row.enquiryId,
            insuranceRequired: row.insuranceRequired,
            insuranceRequiredRemark: row.insuranceRequiredRemark,
            woBasicDetailId: row.woBasicDetailId,
            dashboardStatus: row.dashboardStatus,
            organizationName: row.organizationName,
            itemName: row.itemName,
            locationName: row.locationName,
            tenderName: row.tenderName,
            tenderNo: row.tenderNo,
            teamMemberName: row.teamMemberName,
        }));

        return {
            data,
            meta: {
                total: Number(total ?? 0),
                page,
                limit,
            },
        };
    }

    async findById(id: number): Promise<ProjectRow> {
        const result = await this.db.select().from(projects).where(eq(projects.id, id)).limit(1);

        if (!result[0]) {
            throw new NotFoundException("Project not found");
        }

        return result[0];
    }

    async create(input: CreateProjectDto): Promise<ProjectRow> {
        const now = new Date();

        const rows = await this.db
            .insert(projects)
            .values({
                teamName: input.teamName,
                organisationId: input.organisationId ?? null,
                itemId: input.itemId,
                locationId: input.locationId ?? null,
                poNo: input.poNo ?? null,
                projectCode: input.projectCode,
                projectName: input.projectName,
                poUpload: this.normalizeFilePaths(input.poUpload) ?? null,
                poDate: input.poDate ? new Date(input.poDate) : null,
                performanceProof: this.normalizeFilePaths(input.performanceProof) ?? null,
                performanceDate: input.performanceDate ? new Date(input.performanceDate) : null,
                completionProof: this.normalizeFilePaths(input.completionProof) ?? null,
                completionDate: input.completionDate ? new Date(input.completionDate) : null,
                sapPoDate: input.sapPoDate ? new Date(input.sapPoDate) : null,
                sapPoNo: input.sapPoNo ?? null,
                tenderId: input.tenderId ?? null,
                enquiryId: input.enquiryId ?? null,
                createdAt: now,
                updatedAt: now,
            } as typeof projects.$inferInsert)
            .returning();

        // Create EMD cash flow if tenderId is present and has valid EMD
        if (rows[0].tenderId && input.tenderId) {
            try {
                const [tender] = await this.db
                    .select({
                        emd: tenderInfos.emd,
                        teamMember: tenderInfos.teamMember,
                        tenderNo: tenderInfos.tenderNo,
                    })
                    .from(tenderInfos)
                    .where(eq(tenderInfos.id, input.tenderId))
                    .limit(1);

                if (tender && tender.emd && Number(tender.emd) > 0) {
                    // Check if EMD is exempt
                    const [ti] = await this.db
                        .select({ emdRequired: tenderInformation.emdRequired })
                        .from(tenderInformation)
                        .where(eq(tenderInformation.tenderId, input.tenderId))
                        .limit(1);

                    const isExempt = ti?.emdRequired === "EXEMPT";
                    if (!isExempt && tender.teamMember) {
                        await this.cashFlowService.createEmdCashFlow(rows[0].id, input.tenderId, Number(tender.emd), tender.teamMember, tender.tenderNo);
                    }
                }
            } catch (error) {
                // Log error but don't fail project creation
                console.warn(`Failed to create EMD cash flow for project ${rows[0].id}: ${error instanceof Error ? error.message : String(error)}`);
            }
        }

        // Propagate insurance values from linked wo_basic_details order_nature
        if (rows[0].woBasicDetailId) {
            const [woBasic] = await this.db.select({ orderNature: woBasicDetails.orderNature }).from(woBasicDetails).where(eq(woBasicDetails.id, rows[0].woBasicDetailId)).limit(1);

            if (woBasic?.orderNature === "supply") {
                await this.db
                    .update(projects)
                    .set({
                        insuranceRequired: false,
                        insuranceRequiredRemark: "Supply only selected in Basic Details",
                    })
                    .where(eq(projects.id, rows[0].id));
            }
        }

        return rows[0];
    }

    async update(id: number, input: UpdateProjectDto): Promise<ProjectRow> {
        const existing = await this.findById(id);

        const oldTenderId = existing.tenderId;
        const newTenderId = input.tenderId !== undefined ? input.tenderId : existing.tenderId;

        // Check if order_nature changed (via woBasicDetailId) and propagate insurance
        if (existing.woBasicDetailId) {
            const [newWoBasic] = await this.db
                .select({ orderNature: woBasicDetails.orderNature })
                .from(woBasicDetails)
                .where(eq(woBasicDetails.id, existing.woBasicDetailId))
                .limit(1);

            if (newWoBasic?.orderNature === "supply") {
                await this.db
                    .update(projects)
                    .set({
                        insuranceRequired: false,
                        insuranceRequiredRemark: "Supply only selected in Basic Details",
                    })
                    .where(eq(projects.id, id));
            }
        }

        const rows = await this.db
            .update(projects)
            .set({
                teamName: input.teamName ?? existing.teamName,
                organisationId: input.organisationId !== undefined ? input.organisationId : existing.organisationId,
                itemId: input.itemId ?? existing.itemId,
                locationId: input.locationId !== undefined ? input.locationId : existing.locationId,
                poNo: input.poNo ?? existing.poNo,
                projectCode: input.projectCode ?? existing.projectCode,
                projectName: input.projectName ?? existing.projectName,
                poUpload: this.normalizeFilePaths(input.poUpload ?? existing.poUpload),
                poDate: input.poDate ?? existing.poDate,
                performanceProof: this.normalizeFilePaths(input.performanceProof ?? existing.performanceProof),
                performanceDate: input.performanceDate ?? existing.performanceDate,
                completionProof: this.normalizeFilePaths(input.completionProof ?? existing.completionProof),
                completionDate: input.completionDate ?? existing.completionDate,
                sapPoDate: input.sapPoDate ?? existing.sapPoDate,
                sapPoNo: input.sapPoNo ?? existing.sapPoNo,
                tenderId: input.tenderId !== undefined ? input.tenderId : existing.tenderId,
                enquiryId: input.enquiryId !== undefined ? input.enquiryId : existing.enquiryId,
                insuranceRequired: input.insuranceRequired ?? existing.insuranceRequired,
                insuranceRequiredRemark: input.insuranceRequiredRemark !== undefined ? input.insuranceRequiredRemark : existing.insuranceRequiredRemark,
                updatedAt: new Date(),
            })
            .where(eq(projects.id, id))
            .returning();

        if (!rows[0]) {
            throw new NotFoundException("Project not found");
        }

        // Handle EMD cash flow if tenderId changed
        if (oldTenderId !== newTenderId) {
            try {
                // Zero out old EMD if it existed
                if (oldTenderId) {
                    await this.cashFlowService.updateEmdCashFlowAmount(oldTenderId, 0);
                }

                // Create new EMD if new tender has valid EMD
                if (newTenderId) {
                    const [tender] = await this.db
                        .select({
                            emd: tenderInfos.emd,
                            teamMember: tenderInfos.teamMember,
                            tenderNo: tenderInfos.tenderNo,
                        })
                        .from(tenderInfos)
                        .where(eq(tenderInfos.id, newTenderId))
                        .limit(1);

                    if (tender && tender.emd && Number(tender.emd) > 0) {
                        // Check if EMD is exempt
                        const [ti] = await this.db
                            .select({ emdRequired: tenderInformation.emdRequired })
                            .from(tenderInformation)
                            .where(eq(tenderInformation.tenderId, newTenderId))
                            .limit(1);

                        const isExempt = ti?.emdRequired === "EXEMPT";
                        if (!isExempt && tender.teamMember) {
                            await this.cashFlowService.createEmdCashFlow(id, newTenderId, Number(tender.emd), tender.teamMember, tender.tenderNo);
                        }
                    }
                }
            } catch (error) {
                // Log error but don't fail project update
                console.warn(`Failed to handle EMD cash flow for project ${id}: ${error instanceof Error ? error.message : String(error)}`);
            }
        }

        return rows[0];
    }

    async delete(id: number): Promise<void> {
        const result = await this.db.delete(projects).where(eq(projects.id, id)).returning();

        if (!result[0]) {
            throw new NotFoundException("Project not found");
        }
    }
}
