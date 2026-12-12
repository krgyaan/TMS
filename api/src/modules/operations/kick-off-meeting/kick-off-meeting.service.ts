import { BadRequestException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import { DRIZZLE } from "@db/database.module";
import type { DbInstance } from "@db";
import { woKickoffMeetings } from "@db/schemas/operations/kick-off-meetings.schema";
import { and, asc, desc, eq, isNotNull, isNull, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { KickOffMeetingDashboardRow, SaveKickOffMeetingDto, UpdateKickOffMeetingMomDto } from "./dto/kick-off-meeting.dto";
import { ValidatedUser } from "@/modules/auth/strategies/jwt.strategy";
import { wrapPaginatedResponse } from "@/utils/responseWrapper";
import { PaginatedResult } from "@/modules/tendering/types/shared.types";
import { users } from "@/db/schemas";
import { woAcceptance, woBasicDetails, woDetails } from "@/db/schemas/operations";
import { recomputeWorkflowStage } from "@/modules/operations/wo-details/helpers/workflow-stage.helper";

const oeSiteVisitUser = alias(users, "oeSiteVisitUser");
const oeDocsPrepUser = alias(users, "oeDocsPrepUser");

@Injectable()
export class KickOffMeetingService {
    constructor(@Inject(DRIZZLE) private readonly db: DbInstance) {}

    async getDashboardData(
        tab?: "not_scheduled" | "scheduled",
        filters?: { page?: number; limit?: number; sortBy?: string; sortOrder?: "asc" | "desc"; search?: string },
        user?: ValidatedUser,
        teamId?: number
    ): Promise<PaginatedResult<KickOffMeetingDashboardRow>> {
        const page = filters?.page ?? 1;
        const limit = filters?.limit ?? 50;
        const offset = (page - 1) * limit;
        const activeTab = tab ?? "not_scheduled";

        const conditions: any[] = [or(eq(woAcceptance.decision, "accepted"), eq(woAcceptance.status, "completed"))];
        conditions.push(...this.buildRoleFilterConditions(user, teamId));
        // Tab filter
        if (activeTab === "not_scheduled") {
            conditions.push(isNull(sql`latest_kickoff.id`));
        } else if (activeTab === "scheduled") {
            conditions.push(isNotNull(sql`latest_kickoff.id`));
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

        // Latest Kickoff Subquery
        const latestKickoff = this.db
            .select({
                id: woKickoffMeetings.id,
                woDetailId: woKickoffMeetings.woDetailId,
                meetingDate: woKickoffMeetings.meetingDate,
                meetingLink: woKickoffMeetings.meetingLink,
                momFilePath: woKickoffMeetings.momFilePath,
            })
            .from(woKickoffMeetings)
            .where(
                eq(
                    woKickoffMeetings.id,
                    sql`(
                SELECT km.id
                FROM wo_kickoff_meetings km
                WHERE km.wo_detail_id = ${woKickoffMeetings.woDetailId}
                ORDER BY km.meeting_date DESC
                LIMIT 1
                )`
                )
            )
            .as("latest_kickoff");

        // Sorting
        const sortBy = filters?.sortBy;
        const sortOrder = filters?.sortOrder === "desc" ? desc : asc;

        let orderByClause: any = sql`latest_kickoff.meeting_date IS NULL, latest_kickoff.meeting_date ASC`;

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
                case "meetingDate":
                    orderByClause = sortOrder(sql`latest_kickoff.meeting_date`);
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
            .select({
                count: sql<number>`count(distinct ${woDetails.id})`,
            })
            .from(woDetails)
            .leftJoin(woBasicDetails, eq(woBasicDetails.id, woDetails.woBasicDetailId))
            .leftJoin(users, eq(users.id, woBasicDetails.oeFirst))
            .leftJoin(oeSiteVisitUser, eq(oeSiteVisitUser.id, woBasicDetails.oeSiteVisit))
            .leftJoin(oeDocsPrepUser, eq(oeDocsPrepUser.id, woBasicDetails.oeDocsPrep))
            .leftJoin(latestKickoff, eq(latestKickoff.woDetailId, woDetails.id))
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

                meetingDate: sql<Date | null>`latest_kickoff.meeting_date`,
                meetingLink: sql<string | null>`latest_kickoff.meeting_link`,
                momFilePath: sql<string | null>`latest_kickoff.mom_file_path`,
                kickOffMeetingId: sql<number | null>`latest_kickoff.id`,
            })
            .from(woDetails)
            .leftJoin(woBasicDetails, eq(woBasicDetails.id, woDetails.woBasicDetailId))
            .leftJoin(users, eq(users.id, woBasicDetails.oeFirst))
            .leftJoin(oeSiteVisitUser, eq(oeSiteVisitUser.id, woBasicDetails.oeSiteVisit))
            .leftJoin(oeDocsPrepUser, eq(oeDocsPrepUser.id, woBasicDetails.oeDocsPrep))
            .leftJoin(latestKickoff, eq(latestKickoff.woDetailId, woDetails.id))
            .leftJoin(woAcceptance, eq(woAcceptance.woDetailId, woDetails.id))
            .where(whereClause)
            .orderBy(orderByClause)
            .limit(limit)
            .offset(offset);

        // Mapping
        const data = rows.map(row => ({
            id: row.kickOffMeetingId,
            woDetailId: row.woDetailId,
            projectName: row.projectName,
            woNumber: row.woNumber,
            woDate: row.woDate ? new Date(row.woDate) : null,
            woValuePreGst: row.woValuePreGst ? Number(row.woValuePreGst) : null,
            woValueGstAmt: row.woValueGstAmt ? Number(row.woValueGstAmt) : null,
            woStatus: row.woStatus,
            meetingDate: row.meetingDate ?? null,
            meetingLink: row.meetingLink,
            momFilePath: row.momFilePath,
            teamMemberName: row.teamMemberName,
            oeFirstName: row.oeFirstName,
            oeSiteVisitName: row.oeSiteVisitName,
            oeDocsPrepName: row.oeDocsPrepName,
        }));

        return wrapPaginatedResponse(data, total, page, limit);
    }

    async getDashboardCounts(user?: ValidatedUser, teamId?: number): Promise<{ scheduled: number; not_scheduled: number; total: number }> {
        // Apply role-based filtering
        const roleFilterConditions: any[] = this.buildRoleFilterConditions(user, teamId);

        // Latest Kickoff Subquery (same as in getDashboardData)
        const latestKickoff = this.db
            .select({
                id: woKickoffMeetings.id,
                woDetailId: woKickoffMeetings.woDetailId,
            })
            .from(woKickoffMeetings)
            .where(
                eq(
                    woKickoffMeetings.id,
                    sql`(
                        SELECT km.id
                        FROM wo_kickoff_meetings km
                        WHERE km.wo_detail_id = ${woKickoffMeetings.woDetailId}
                        ORDER BY km.meeting_date DESC
                        LIMIT 1
                    )`
                )
            )
            .as("latest_kickoff");

        const baseConditions = [...roleFilterConditions, or(eq(woAcceptance.decision, "accepted"), eq(woAcceptance.status, "completed"))];

        // Count not_scheduled: kickoff IS NULL
        const notScheduledConditions = [...baseConditions, isNull(sql`latest_kickoff.id`)];

        // Count scheduled: kickoff IS NOT NULL
        const scheduledConditions = [...baseConditions, isNotNull(sql`latest_kickoff.id`)];

        const [result] = await this.db
            .select({
                scheduled: sql<number>`count(distinct ${woDetails.id}) filter (where ${isNotNull(sql`latest_kickoff.id`)})`,
                notScheduled: sql<number>`count(distinct ${woDetails.id}) filter (where ${isNull(sql`latest_kickoff.id`)})`,
            })
            .from(woDetails)
            .leftJoin(woBasicDetails, eq(woBasicDetails.id, woDetails.woBasicDetailId))
            .leftJoin(users, eq(users.id, woBasicDetails.oeFirst))
            .leftJoin(oeSiteVisitUser, eq(oeSiteVisitUser.id, woBasicDetails.oeSiteVisit))
            .leftJoin(oeDocsPrepUser, eq(oeDocsPrepUser.id, woBasicDetails.oeDocsPrep))
            .leftJoin(latestKickoff, eq(latestKickoff.woDetailId, woDetails.id))
            .leftJoin(woAcceptance, eq(woAcceptance.woDetailId, woDetails.id))
            .where(baseConditions.length ? and(...baseConditions) : undefined);

        const scheduled = Number(result?.scheduled ?? 0);
        const not_scheduled = Number(result?.notScheduled ?? 0);

        return { scheduled, not_scheduled, total: scheduled + not_scheduled };
    }

    async getByWoDetailId(woDetailId: number) {
        const [meeting] = await this.db.select().from(woKickoffMeetings).where(eq(woKickoffMeetings.woDetailId, woDetailId)).limit(1);
        return meeting || null;
    }

    private async assertApproved(woDetailId: number) {
        const [acceptance] = await this.db
            .select({
                decision: woAcceptance.decision,
                status: woAcceptance.status,
            })
            .from(woAcceptance)
            .where(eq(woAcceptance.woDetailId, woDetailId))
            .limit(1);

        const isApproved = acceptance?.decision === "accepted" || acceptance?.status === "completed";

        if (!isApproved) {
            throw new BadRequestException("WO must be approved by TL before kick-off can be scheduled");
        }
    }

    async saveKickOffMeeting(userId: number, dto: SaveKickOffMeetingDto) {
        await this.assertApproved(dto.woDetailId);

        const existing = await this.getByWoDetailId(dto.woDetailId);

        if (existing) {
            const [updated] = await this.db
                .update(woKickoffMeetings)
                .set({
                    meetingDate: dto.meetingDate ? new Date(dto.meetingDate) : null,
                    meetingLink: dto.meetingLink || null,
                    updatedBy: userId,
                    updatedAt: new Date(),
                })
                .where(eq(woKickoffMeetings.id, existing.id))
                .returning();
            await recomputeWorkflowStage(this.db, dto.woDetailId);
            return updated;
        }

        const [created] = await this.db
            .insert(woKickoffMeetings)
            .values({
                woDetailId: dto.woDetailId,
                meetingDate: dto.meetingDate ? new Date(dto.meetingDate) : null,
                meetingLink: dto.meetingLink || null,
                createdBy: userId,
            })
            .returning();

        await recomputeWorkflowStage(this.db, dto.woDetailId);
        return created;
    }

    async updateMomFilePath(id: number, userId: number, dto: UpdateKickOffMeetingMomDto) {
        const [meeting] = await this.db
            .select({
                id: woKickoffMeetings.id,
                woDetailId: woKickoffMeetings.woDetailId,
            })
            .from(woKickoffMeetings)
            .where(eq(woKickoffMeetings.id, id))
            .limit(1);

        if (!meeting) {
            throw new NotFoundException(`Kick-off meeting with ID ${id} not found`);
        }

        await this.assertApproved(meeting.woDetailId);

        const [updated] = await this.db
            .update(woKickoffMeetings)
            .set({
                momFilePath: dto.momFilePath,
                momUploadedAt: new Date(),
                momUploadedBy: userId,
                status: "mom_uploaded",
                updatedBy: userId,
                updatedAt: new Date(),
            })
            .where(eq(woKickoffMeetings.id, id))
            .returning();

        await recomputeWorkflowStage(this.db, meeting.woDetailId);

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
