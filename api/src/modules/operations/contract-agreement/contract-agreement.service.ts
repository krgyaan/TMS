import { BadRequestException, Inject, Injectable } from "@nestjs/common";
import { DRIZZLE } from "@db/database.module";
import type { DbInstance } from "@db";
import { and, asc, desc, eq, isNotNull, isNull, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { ContractAgreementDashboardRow, SaveContractAgreementDto } from "./dto/contract-agreement.dto";
import { ValidatedUser } from "@/modules/auth/strategies/jwt.strategy";
import { wrapPaginatedResponse } from "@/utils/responseWrapper";
import { PaginatedResult } from "@/modules/tendering/types/shared.types";
import { users } from "@/db/schemas";
import { woAcceptance, woBasicDetails, woDetails } from "@/db/schemas/operations";
import { recomputeWorkflowStage } from "@/modules/operations/wo-details/helpers/workflow-stage.helper";

const oeSiteVisitUser = alias(users, "oeSiteVisitUser");
const oeDocsPrepUser = alias(users, "oeDocsPrepUser");

@Injectable()
export class ContractAgreementService {
    constructor(@Inject(DRIZZLE) private readonly db: DbInstance) {}

    async getDashboardData(
        tab?: "not_uploaded" | "uploaded",
        filters?: { page?: number; limit?: number; sortBy?: string; sortOrder?: "asc" | "desc"; search?: string },
        user?: ValidatedUser,
        teamId?: number
    ): Promise<PaginatedResult<ContractAgreementDashboardRow>> {
        const page = filters?.page ?? 1;
        const limit = filters?.limit ?? 50;
        const offset = (page - 1) * limit;
        const activeTab = tab ?? "not_uploaded";

        const conditions: any[] = [eq(woDetails.isContractAgreement, true), or(eq(woAcceptance.decision, "accepted"), eq(woAcceptance.status, "completed"))];
        conditions.push(...this.buildRoleFilterConditions(user, teamId));
        // Tab filter
        if (activeTab === "not_uploaded") {
            conditions.push(or(isNull(woDetails.veSigned), isNull(woDetails.clientAndVeSigned)));
        } else if (activeTab === "uploaded") {
            conditions.push(and(isNotNull(woDetails.veSigned), isNotNull(woDetails.clientAndVeSigned)));
        }

        // Search (optimized)
        if (filters?.search) {
            const searchStr = `%${filters.search}%`;
            conditions.push(sql`(
            ${woBasicDetails.projectName} ILIKE ${searchStr} OR
            ${woBasicDetails.woNumber} ILIKE ${searchStr} OR
            ${woBasicDetails.woValuePreGst}::text ILIKE ${searchStr} OR
            ${woBasicDetails.woValueGstAmt}::text ILIKE ${searchStr} OR
            ${users.name} ILIKE ${searchStr} OR
            ${oeSiteVisitUser.name} ILIKE ${searchStr} OR
            ${oeDocsPrepUser.name} ILIKE ${searchStr}
            )`);
        }

        const whereClause = conditions.length ? and(...conditions) : undefined;

        // Sorting
        const sortBy = filters?.sortBy;
        const sortOrder = filters?.sortOrder === "desc" ? desc : asc;
        let orderByClause: any = desc(woDetails.id);

        if (sortBy) {
            switch (sortBy) {
                case "woNumber":
                    orderByClause = sortOrder(woBasicDetails.woNumber);
                    break;
                case "projectName":
                    orderByClause = sortOrder(woBasicDetails.projectName);
                    break;
                case "teamMemberName":
                    orderByClause = sortOrder(users.name);
                    break;
                case "woDate":
                    orderByClause = sortOrder(woBasicDetails.woDate);
                    break;
                case "woValuePreGst":
                    orderByClause = sortOrder(woBasicDetails.woValuePreGst);
                    break;
                case "woValueGstAmt":
                    orderByClause = sortOrder(woBasicDetails.woValueGstAmt);
                    break;
                case "woStatus":
                    orderByClause = sortOrder(woDetails.status);
                    break;
                case "oeSiteVisitName":
                    orderByClause = sortOrder(oeSiteVisitUser.name);
                    break;
                case "oeDocsPrepName":
                    orderByClause = sortOrder(oeDocsPrepUser.name);
                    break;
            }
        }

        // Count Query (consistent)
        const [countResult] = await this.db
            .select({ count: sql<number>`count(distinct ${woDetails.id})` })
            .from(woDetails)
            .leftJoin(woBasicDetails, eq(woBasicDetails.id, woDetails.woBasicDetailId))
            .leftJoin(users, eq(users.id, woBasicDetails.oeFirst))
            .leftJoin(oeSiteVisitUser, eq(oeSiteVisitUser.id, woBasicDetails.oeSiteVisit))
            .leftJoin(oeDocsPrepUser, eq(oeDocsPrepUser.id, woBasicDetails.oeDocsPrep))
            .leftJoin(woAcceptance, eq(woAcceptance.woDetailId, woDetails.id))
            .where(whereClause);

        const total = Number(countResult?.count || 0);

        // Data Query
        const rows = await this.db
            .select({
                woBasicDetailId: woBasicDetails.id,
                projectName: woBasicDetails.projectName,
                woNumber: woBasicDetails.woNumber,
                teamMemberName: users.name,
                oeFirstName: users.name,
                oeSiteVisitName: oeSiteVisitUser.name,
                oeDocsPrepName: oeDocsPrepUser.name,
                woDate: woBasicDetails.woDate,
                woValuePreGst: woBasicDetails.woValuePreGst,
                woValueGstAmt: woBasicDetails.woValueGstAmt,
                woDetailId: woDetails.id,
                woStatus: woDetails.status,

                veSigned: woDetails.veSigned,
                veSignedDate: woDetails.veSignedDate,
                clientAndVeSigned: woDetails.clientAndVeSigned,
                clientAndVeSignedDate: woDetails.clientAndVeSignedDate,
            })
            .from(woDetails)
            .leftJoin(woBasicDetails, eq(woBasicDetails.id, woDetails.woBasicDetailId))
            .leftJoin(users, eq(users.id, woBasicDetails.oeFirst))
            .leftJoin(oeSiteVisitUser, eq(oeSiteVisitUser.id, woBasicDetails.oeSiteVisit))
            .leftJoin(oeDocsPrepUser, eq(oeDocsPrepUser.id, woBasicDetails.oeDocsPrep))
            .leftJoin(woAcceptance, eq(woAcceptance.woDetailId, woDetails.id))
            .where(whereClause)
            .orderBy(orderByClause)
            .limit(limit)
            .offset(offset);

        // Mapping
        const data = rows.map(row => ({
            id: row.woDetailId,
            woDetailId: row.woDetailId,
            projectName: row.projectName,
            woNumber: row.woNumber,
            woDate: row.woDate ? new Date(row.woDate) : null,
            woValuePreGst: row.woValuePreGst ? Number(row.woValuePreGst) : null,
            woValueGstAmt: row.woValueGstAmt ? Number(row.woValueGstAmt) : null,
            woStatus: row.woStatus,
            veSigned: row.veSigned,
            veSignedDate: row.veSignedDate ? new Date(row.veSignedDate) : null,
            clientAndVeSigned: row.clientAndVeSigned,
            clientAndVeSignedDate: row.clientAndVeSignedDate ? new Date(row.clientAndVeSignedDate) : null,
            teamMemberName: row.teamMemberName,
            oeFirstName: row.oeFirstName,
            oeSiteVisitName: row.oeSiteVisitName,
            oeDocsPrepName: row.oeDocsPrepName,
        }));

        return wrapPaginatedResponse(data, total, page, limit);
    }

    async getDashboardCounts(user?: ValidatedUser, teamId?: number): Promise<{ uploaded: number; not_uploaded: number; total: number }> {
        const baseConditions = [
            eq(woDetails.isContractAgreement, true),
            or(eq(woAcceptance.decision, "accepted"), eq(woAcceptance.status, "completed")),
            ...this.buildRoleFilterConditions(user, teamId),
        ];
        const baseWhere = baseConditions.length ? and(...baseConditions) : undefined;

        const notUploadedFilter = or(isNull(woDetails.veSigned), isNull(woDetails.clientAndVeSigned));
        const uploadedFilter = and(isNotNull(woDetails.veSigned), isNotNull(woDetails.clientAndVeSigned));

        const [result] = await this.db
            .select({
                uploaded: sql<number>`count(distinct ${woDetails.id}) filter (where ${uploadedFilter})`,
                notUploaded: sql<number>`count(distinct ${woDetails.id}) filter (where ${notUploadedFilter})`,
            })
            .from(woDetails)
            .leftJoin(woBasicDetails, eq(woBasicDetails.id, woDetails.woBasicDetailId))
            .leftJoin(users, eq(users.id, woBasicDetails.oeFirst))
            .leftJoin(oeSiteVisitUser, eq(oeSiteVisitUser.id, woBasicDetails.oeSiteVisit))
            .leftJoin(oeDocsPrepUser, eq(oeDocsPrepUser.id, woBasicDetails.oeDocsPrep))
            .leftJoin(woAcceptance, eq(woAcceptance.woDetailId, woDetails.id))
            .where(baseWhere);

        const uploaded = Number(result?.uploaded ?? 0);
        const not_uploaded = Number(result?.notUploaded ?? 0);

        return { uploaded, not_uploaded, total: uploaded + not_uploaded };
    }

    async getByWoDetailId(woDetailId: number) {
        const [woDetail] = await this.db.select().from(woDetails).where(eq(woDetails.id, woDetailId)).limit(1);
        return woDetail || null;
    }

    async saveContractAgreement(userId: number, dto: SaveContractAgreementDto) {
        const [acceptance] = await this.db
            .select({
                decision: woAcceptance.decision,
                status: woAcceptance.status,
            })
            .from(woAcceptance)
            .where(eq(woAcceptance.woDetailId, dto.woDetailId))
            .limit(1);

        const isApproved = acceptance?.decision === "accepted" || acceptance?.status === "completed";

        if (!isApproved) {
            throw new BadRequestException("WO must be approved by TL before the contract agreement can be updated");
        }

        const updateData: any = {
            updatedBy: userId,
            updatedAt: new Date(),
        };
        if (dto.veSigned !== undefined) {
            updateData.veSigned = dto.veSigned;
        }
        if (dto.veSignedDate !== undefined) {
            updateData.veSignedDate = dto.veSignedDate;
        }
        if (dto.clientAndVeSigned !== undefined) {
            updateData.clientAndVeSigned = dto.clientAndVeSigned;
        }
        if (dto.clientAndVeSignedDate !== undefined) {
            updateData.clientAndVeSignedDate = dto.clientAndVeSignedDate;
        }
        const [updated] = await this.db.update(woDetails).set(updateData).where(eq(woDetails.id, dto.woDetailId)).returning();

        await recomputeWorkflowStage(this.db, dto.woDetailId);

        return updated;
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
                        eq(woBasicDetails.oeDocsPrep, user.sub)
                    )
                );
            } else {
                conditions.push(sql`1 = 0`);
            }
        }

        return conditions;
    }
}
