import type { DbInstance } from "@/db";
import { DRIZZLE } from "@/db/database.module";
import { projects } from "@/db/schemas/master/projects.schema";
import { paymentRequests } from "@/db/schemas/operations/payment-requests.schema";
import { purchaseOrders } from "@/db/schemas/operations/purchase-orders.schema";
import { tdsReturns } from "@/db/schemas/operations/tds-returns.schema";
import { vendorWorkOrders } from "@/db/schemas/operations/vendor-work-orders.schema";
import type { ChecklistListFilters } from "@/modules/operations/helpers/checklist-shared";
import { buildDateRange, buildExplicitDateRange } from "@/modules/operations/helpers/checklist-shared";
import { wrapPaginatedResponse } from "@/utils/responseWrapper";
import { BadRequestException, Inject, Injectable } from "@nestjs/common";
import { and, asc, desc, eq, isNull, sql } from "drizzle-orm";

export interface TdsReturnRow {
    id: number;
    projectName: string | null;
    poNumber: string | null;
    tdsSection: string | null;
    tdsPercentage: string | null;
    partyName: string | null;
    sellerName: string | null;
    amount: string | null;
    tdsAmount: string;
    tdsReturnDate: string;
    invoiceDate: string | null;
}

export interface TdsReturnSummary {
    totalAmount: number;
    totalTdsAmount: number;
    sectionWise: Array<{ section: string; percentage: number; count: number; totalAmount: number; totalTdsAmount: number }>;
}

export type TdsReturnListResponse = {
    data: TdsReturnRow[];
    meta: { total: number; page: number; limit: number; totalPages: number };
    summary: TdsReturnSummary;
};

@Injectable()
export class TdsReturnService {
    constructor(@Inject(DRIZZLE) private readonly db: DbInstance) {}

    async findAll(filters: ChecklistListFilters & { tdsSection?: string } = {}): Promise<TdsReturnListResponse> {
        // Defensive clamping: query params arrive as raw strings and may be NaN
        // (e.g. ?page=abc), which would otherwise reach PostgreSQL as invalid SQL.
        const page = Number.isFinite(filters.page) && (filters.page as number) > 0 ? Math.floor(filters.page as number) : 1;
        const requestedLimit = Number.isFinite(filters.limit) ? Math.floor(filters.limit as number) : 50;
        const limit = Math.min(Math.max(requestedLimit, 1), 200);
        const offset = (page - 1) * limit;

        const conditions: any[] = [];

        if (filters.search) {
            const searchStr = `%${filters.search}%`;
            conditions.push(sql`
                ${projects.projectName} ILIKE ${searchStr} OR
                ${purchaseOrders.poNumber} ILIKE ${searchStr} OR
                ${purchaseOrders.sellerName} ILIKE ${searchStr} OR
                ${vendorWorkOrders.woNumber} ILIKE ${searchStr} OR
                ${vendorWorkOrders.sellerName} ILIKE ${searchStr} OR
                ${paymentRequests.partyName} ILIKE ${searchStr} OR
                ${paymentRequests.amount}::text ILIKE ${searchStr} OR
                ${tdsReturns.tdsAmount}::text ILIKE ${searchStr} OR
                ${tdsReturns.tdsReturnDate}::text ILIKE ${searchStr} OR
                ${tdsReturns.invoiceDate}::text ILIKE ${searchStr} OR
                ${sql`COALESCE(${purchaseOrders.tdsSection}, ${vendorWorkOrders.tdsSection})`} ILIKE ${searchStr}
            `);
        }

        if (filters.fromDate !== undefined || filters.toDate !== undefined) {
            const explicitRange = buildExplicitDateRange(filters.fromDate, filters.toDate);
            if (!explicitRange) {
                throw new BadRequestException(
                    "Invalid date range. Provide valid fromDate and toDate in YYYY-MM-DD format with fromDate <= toDate."
                );
            }
            conditions.push(
                sql`${tdsReturns.tdsReturnDate} >= ${explicitRange.start} AND ${tdsReturns.tdsReturnDate} < ${explicitRange.endExclusive}`
            );
        } else {
            const dateRange = buildDateRange(filters.year, filters.month);
            if (dateRange) {
                conditions.push(sql`${tdsReturns.tdsReturnDate} >= ${dateRange.start} AND ${tdsReturns.tdsReturnDate} < ${dateRange.end}`);
            }
        }

        if (filters.tdsSection) {
            if (filters.tdsSection === "__unspecified__") {
                conditions.push(isNull(sql`COALESCE(${purchaseOrders.tdsSection}, ${vendorWorkOrders.tdsSection})`));
            } else {
                conditions.push(sql`COALESCE(${purchaseOrders.tdsSection}, ${vendorWorkOrders.tdsSection}) = ${filters.tdsSection}`);
            }
        }

        const whereClause = conditions.length ? and(...conditions) : undefined;

        // Shared expressions: PO and VWO are mutually exclusive per row, so the
        // checklist attributes always come from one of them.
        const sectionExpr = sql`COALESCE(${purchaseOrders.tdsSection}, ${vendorWorkOrders.tdsSection})`;
        const percentageExpr = sql`COALESCE(${purchaseOrders.tdsPercentage}, ${vendorWorkOrders.tdsPercentage})`;
        const percentageTextExpr = sql`${percentageExpr}::text`;

        // --- Aggregation / summary ---
        const [aggregate] = await this.db
            .select({
                count: sql<number>`count(*)`,
                totalAmount: sql<number>`coalesce(sum(${paymentRequests.amount}), 0)`,
                totalTdsAmount: sql<number>`coalesce(sum(${tdsReturns.tdsAmount}), 0)`,
            })
            .from(tdsReturns)
            .leftJoin(projects, eq(projects.id, tdsReturns.projectId))
            .leftJoin(purchaseOrders, and(eq(tdsReturns.source, "po"), eq(purchaseOrders.id, tdsReturns.sourceId)))
            .leftJoin(vendorWorkOrders, and(eq(tdsReturns.source, "vwo"), eq(vendorWorkOrders.id, tdsReturns.sourceId)))
            .leftJoin(paymentRequests, eq(paymentRequests.id, tdsReturns.prId))
            .where(whereClause);

        const total = Number(aggregate?.count ?? 0);
        const summary: TdsReturnSummary = {
            totalAmount: Number(aggregate?.totalAmount ?? 0),
            totalTdsAmount: Number(aggregate?.totalTdsAmount ?? 0),
            sectionWise: [],
        };

        // --- section-wise summary ---
        const sectionAgg = await this.db
            .select({
                section: sectionExpr,
                percentage: percentageTextExpr,
                count: sql<number>`count(*)`,
                totalAmount: sql<number>`coalesce(sum(${paymentRequests.amount}), 0)`,
                totalTdsAmount: sql<number>`coalesce(sum(${tdsReturns.tdsAmount}), 0)`,
            })
            .from(tdsReturns)
            .leftJoin(projects, eq(projects.id, tdsReturns.projectId))
            .leftJoin(purchaseOrders, and(eq(tdsReturns.source, "po"), eq(purchaseOrders.id, tdsReturns.sourceId)))
            .leftJoin(vendorWorkOrders, and(eq(tdsReturns.source, "vwo"), eq(vendorWorkOrders.id, tdsReturns.sourceId)))
            .leftJoin(paymentRequests, eq(paymentRequests.id, tdsReturns.prId))
            .where(whereClause)
            .groupBy(sectionExpr, percentageTextExpr)
            .orderBy(sectionExpr, percentageTextExpr);

        summary.sectionWise = sectionAgg.map((s: any) => ({
            section: s.section ?? "Unspecified",
            percentage: s.percentage ? Number(s.percentage) : 0,
            count: Number(s.count),
            totalAmount: Number(s.totalAmount ?? 0),
            totalTdsAmount: Number(s.totalTdsAmount ?? 0),
        }));

        // --- Rows ---
        const sortFn = filters.sortOrder === "asc" ? asc : desc;
        let orderByClause = desc(tdsReturns.id);
        switch (filters.sortBy) {
            case "projectName":
                orderByClause = sortFn(projects.projectName);
                break;
            case "poNumber":
                orderByClause = sortFn(sql`COALESCE(${purchaseOrders.poNumber}, ${vendorWorkOrders.woNumber})`);
                break;
            case "tdsSection":
                orderByClause = sortFn(sectionExpr);
                break;
            case "partyName":
                orderByClause = sortFn(paymentRequests.partyName);
                break;
            case "sellerName":
                orderByClause = sortFn(sql`COALESCE(${purchaseOrders.sellerName}, ${vendorWorkOrders.sellerName})`);
                break;
            case "amount":
                orderByClause = sortFn(paymentRequests.amount);
                break;
            case "tdsAmount":
                orderByClause = sortFn(tdsReturns.tdsAmount);
                break;
            case "tdsReturnDate":
                orderByClause = sortFn(tdsReturns.tdsReturnDate);
                break;
            case "invoiceDate":
                orderByClause = sortFn(tdsReturns.invoiceDate);
                break;
            case "id":
                orderByClause = sortFn(tdsReturns.id);
                break;
        }

        const rows = await this.db
            .select({
                id: tdsReturns.id,
                projectName: projects.projectName,
                poNumber: sql<string | null>`COALESCE(${purchaseOrders.poNumber}, ${vendorWorkOrders.woNumber})`,
                tdsSection: sql<string | null>`COALESCE(${purchaseOrders.tdsSection}, ${vendorWorkOrders.tdsSection})`,
                tdsPercentage: sql<string | null>`COALESCE(${purchaseOrders.tdsPercentage}, ${vendorWorkOrders.tdsPercentage})`,
                partyName: paymentRequests.partyName,
                sellerName: sql<string | null>`COALESCE(${purchaseOrders.sellerName}, ${vendorWorkOrders.sellerName})`,
                amount: paymentRequests.amount,
                tdsAmount: tdsReturns.tdsAmount,
                tdsReturnDate: tdsReturns.tdsReturnDate,
                invoiceDate: tdsReturns.invoiceDate,
            })
            .from(tdsReturns)
            .leftJoin(projects, eq(projects.id, tdsReturns.projectId))
            .leftJoin(purchaseOrders, and(eq(tdsReturns.source, "po"), eq(purchaseOrders.id, tdsReturns.sourceId)))
            .leftJoin(vendorWorkOrders, and(eq(tdsReturns.source, "vwo"), eq(vendorWorkOrders.id, tdsReturns.sourceId)))
            .leftJoin(paymentRequests, eq(paymentRequests.id, tdsReturns.prId))
            .where(whereClause)
            .orderBy(orderByClause)
            .limit(limit)
            .offset(offset);

        return {
            ...wrapPaginatedResponse(rows, total, page, limit),
            summary,
        };
    }
}
