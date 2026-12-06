import type { DbInstance } from "@/db";
import { DRIZZLE } from "@/db/database.module";
import { users } from "@/db/schemas/auth/users.schema";
import { projects } from "@/db/schemas/master/projects.schema";
import { teams } from "@/db/schemas/master/teams.schema";
import { rfqs } from "@/db/schemas/tendering/rfqs.schema";
import type { ValidatedUser } from "@/modules/auth/strategies/jwt.strategy";
import { RfqsService, type ProjectRfqInput } from "@/modules/tendering/rfqs/rfq.service";
import { Inject, Injectable, NotFoundException } from "@nestjs/common";
import { and, asc, desc, eq, ilike, isNotNull, or, sql, type SQL } from "drizzle-orm";
import type { CreateProjectRfqDto, UpdateProjectRfqDto } from "./dto/project-rfq.dto";

export type ProjectRfqTab = "all" | "awaiting" | "responded" | "overdue";

export interface ProjectRfqDashboardFilters {
    tab?: ProjectRfqTab;
    page?: number;
    limit?: number;
    search?: string;
    teamId?: number;
    sortBy?: string;
    sortOrder?: "asc" | "desc";
}

export interface ProjectRfqDashboardRow {
    rfqId: number;
    projectId: number;
    projectCode: string | null;
    projectName: string | null;
    teamName: string | null;
    batchNo: number;
    itemSummary: string | null;
    itemCount: number;
    sentAt: Date | null;
    dueDate: Date | null;
    responseCount: number;
    createdByName: string | null;
    createdBy: number | null;
}

export interface ProjectRfqDashboardCounts {
    all: number;
    awaiting: number;
    responded: number;
    overdue: number;
}

@Injectable()
export class ProjectRfqsService {
    constructor(
        @Inject(DRIZZLE) private readonly db: DbInstance,
        private readonly rfqsService: RfqsService,
    ) {}

    create(data: CreateProjectRfqDto, userId: number) {
        return this.rfqsService.createForProject(data as ProjectRfqInput, userId);
    }

    findAllByProject(projectId: number) {
        return this.rfqsService.findAllByProjectId(projectId);
    }

    /**
     * Single RFQ, restricted to the Operations scope so an ops user can never
     * fetch a Tendering RFQ through this controller.
     */
    async findOne(id: number) {
        const rfq = await this.rfqsService.findById(id);
        if (!rfq || !rfq.projectId) {
            throw new NotFoundException(`Project RFQ with ID ${id} not found`);
        }
        return rfq;
    }

    update(id: number, data: UpdateProjectRfqDto) {
        return this.rfqsService.updateForProject(id, data);
    }

    /**
     * Cross-project Operations RFQ list. Only project-scoped RFQs are returned;
     * tender RFQs are excluded by `project_id IS NOT NULL`.
     */
    async getDashboard(user: ValidatedUser | undefined, filters: ProjectRfqDashboardFilters = {}) {
        const page = filters.page && filters.page > 0 ? filters.page : 1;
        const limit = filters.limit && filters.limit > 0 ? filters.limit : 25;
        const offset = (page - 1) * limit;

        const baseConditions = await this.buildBaseConditions(user, filters);
        if (baseConditions === null) {
            return { data: [], meta: { total: 0, page, limit, totalPages: 0 } };
        }

        const responseCountSql = sql<number>`(SELECT count(*)::int FROM rfq_responses rr WHERE rr.rfq_id = ${rfqs.id})`;
        const itemCountSql = sql<number>`(SELECT count(*)::int FROM rfq_items ri WHERE ri.rfq_id = ${rfqs.id})`;
        const itemSummarySql = sql<string | null>`(SELECT string_agg(ri.requirement, ', ') FROM rfq_items ri WHERE ri.rfq_id = ${rfqs.id})`;
        // Stable per-project batch number: count of that project's RFQs sent up to and
        // including this one. Computed independently of the active tab/pagination.
        const batchNoSql = sql<number>`(SELECT count(*)::int FROM rfqs r2
            WHERE r2.project_id = ${rfqs.projectId}
              AND (r2.created_at < ${rfqs.createdAt}
                   OR (r2.created_at = ${rfqs.createdAt} AND r2.id <= ${rfqs.id})))`;

        const conditions = [...baseConditions];
        const tabCondition = this.buildTabCondition(filters.tab, responseCountSql);
        if (tabCondition) {
            conditions.push(tabCondition);
        }

        const where = and(...conditions);

        const sortColumn = this.resolveSortColumn(filters.sortBy, responseCountSql);
        const orderBy = filters.sortOrder === "asc" ? asc(sortColumn) : desc(sortColumn);

        const [rows, [{ total }]] = await Promise.all([
            this.db
                .select({
                    rfqId: rfqs.id,
                    projectId: projects.id,
                    projectCode: projects.projectCode,
                    projectName: projects.projectName,
                    teamName: projects.teamName,
                    batchNo: batchNoSql,
                    itemSummary: itemSummarySql,
                    itemCount: itemCountSql,
                    sentAt: rfqs.createdAt,
                    dueDate: rfqs.dueDate,
                    responseCount: responseCountSql,
                    createdBy: rfqs.createdBy,
                    createdByName: users.name,
                    totalRows: sql<number>`count(*) OVER ()::int`,
                })
                .from(rfqs)
                .innerJoin(projects, eq(projects.id, rfqs.projectId))
                .leftJoin(users, eq(users.id, rfqs.createdBy))
                .where(where)
                .orderBy(orderBy, desc(rfqs.id))
                .limit(limit)
                .offset(offset),
            this.db
                .select({ total: sql<number>`count(*)::int` })
                .from(rfqs)
                .innerJoin(projects, eq(projects.id, rfqs.projectId))
                .where(where),
        ]);

        const data: ProjectRfqDashboardRow[] = rows.map(row => ({
            rfqId: row.rfqId,
            projectId: row.projectId,
            projectCode: row.projectCode,
            projectName: row.projectName,
            teamName: row.teamName,
            batchNo: Number(row.batchNo),
            itemSummary: row.itemSummary,
            itemCount: Number(row.itemCount),
            sentAt: row.sentAt,
            dueDate: row.dueDate,
            responseCount: Number(row.responseCount),
            createdBy: row.createdBy,
            createdByName: row.createdByName,
        }));

        const totalRows = Number(total ?? 0);

        return {
            data,
            meta: {
                total: totalRows,
                page,
                limit,
                totalPages: limit > 0 ? Math.ceil(totalRows / limit) : 0,
            },
        };
    }

    async getDashboardCounts(
        user: ValidatedUser | undefined,
        teamId?: number,
    ): Promise<ProjectRfqDashboardCounts> {
        const baseConditions = await this.buildBaseConditions(user, { teamId });
        if (baseConditions === null) {
            return { all: 0, awaiting: 0, responded: 0, overdue: 0 };
        }

        const responseCountSql = sql<number>`(SELECT count(*)::int FROM rfq_responses rr WHERE rr.rfq_id = ${rfqs.id})`;

        const countFor = async (tab?: ProjectRfqTab) => {
            const conditions = [...baseConditions];
            const tabCondition = this.buildTabCondition(tab, responseCountSql);
            if (tabCondition) {
                conditions.push(tabCondition);
            }
            const [row] = await this.db
                .select({ count: sql<number>`count(*)::int` })
                .from(rfqs)
                .innerJoin(projects, eq(projects.id, rfqs.projectId))
                .where(and(...conditions));
            return Number(row?.count ?? 0);
        };

        const [all, awaiting, responded, overdue] = await Promise.all([
            countFor("all"),
            countFor("awaiting"),
            countFor("responded"),
            countFor("overdue"),
        ]);

        return { all, awaiting, responded, overdue };
    }

    /**
     * Scope + search conditions shared by the list and the counts.
     * Returns null when the caller is not allowed to see any project.
     */
    private async buildBaseConditions(
        user: ValidatedUser | undefined,
        filters: { search?: string; teamId?: number },
    ): Promise<SQL[] | null> {
        if (!user) {
            return null;
        }

        const conditions: SQL[] = [isNotNull(rfqs.projectId) as SQL];

        const isPrivileged = user.roleId === 1 || user.roleId === 2;

        if (!isPrivileged) {
            const effectiveTeamId = filters.teamId ?? user.teamId ?? null;
            const teamName = await this.resolveTeamName(effectiveTeamId);

            const teamScope = or(
                teamName ? eq(projects.teamName, teamName) : sql`1 = 0`,
                eq(projects.teamName, "IT"),
                eq(projects.teamName, "BD"),
            );
            if (teamScope) {
                conditions.push(teamScope as SQL);
            }
        } else if (filters.teamId) {
            const teamName = await this.resolveTeamName(filters.teamId);
            conditions.push(teamName ? (eq(projects.teamName, teamName) as SQL) : (sql`1 = 0` as SQL));
        }

        if (filters.search) {
            const pattern = `%${filters.search}%`;
            const searchCondition = or(
                ilike(projects.projectName, pattern),
                ilike(projects.projectCode, pattern),
                ilike(projects.teamName, pattern),
                ilike(projects.poNo, pattern),
            );
            if (searchCondition) {
                conditions.push(searchCondition as SQL);
            }
        }

        return conditions;
    }

    private buildTabCondition(tab: ProjectRfqTab | undefined, responseCountSql: SQL<number>): SQL | null {
        switch (tab) {
            case "awaiting":
                return sql`${responseCountSql} = 0 AND (${rfqs.dueDate} IS NULL OR ${rfqs.dueDate} >= now())`;
            case "responded":
                return sql`${responseCountSql} > 0`;
            case "overdue":
                return sql`${responseCountSql} = 0 AND ${rfqs.dueDate} < now()`;
            default:
                return null;
        }
    }

    private resolveSortColumn(sortBy: string | undefined, responseCountSql: SQL<number>) {
        switch (sortBy) {
            case "projectName":
                return projects.projectName;
            case "projectCode":
                return projects.projectCode;
            case "teamName":
                return projects.teamName;
            case "dueDate":
                return rfqs.dueDate;
            case "responseCount":
                return responseCountSql;
            case "sentAt":
            case "createdAt":
            default:
                return rfqs.createdAt;
        }
    }

    private async resolveTeamName(teamId?: number | null): Promise<string | null> {
        if (!teamId) return null;
        const [team] = await this.db
            .select({ name: teams.name })
            .from(teams)
            .where(eq(teams.id, teamId))
            .limit(1);
        return team?.name ?? null;
    }
}
