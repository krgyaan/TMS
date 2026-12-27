import { BadRequestException, Inject, Injectable } from "@nestjs/common";
import { DRIZZLE } from "@/db/database.module";
import type { DbInstance } from "@/db";
import { and, asc, desc, eq, sql } from "drizzle-orm";
import { gst2bReco } from "@/db/schemas/operations/gst2b-reco.schema";
import { projects } from "@/db/schemas/master/projects.schema";
import { purchaseOrders } from "@/db/schemas/operations/purchase-orders.schema";
import { vendorWorkOrders } from "@/db/schemas/operations/vendor-work-orders.schema";
import { purchaseInvoices } from "@/db/schemas/operations/purchase-invoices.schema";
import { fixedExpenses } from "@/db/schemas/accounts/fixed-expense.schema";
import { fixedExpensesHistory } from "@/db/schemas/accounts/fixed-expense-history.schema";
import { paymentRequests } from "@/db/schemas/operations/payment-requests.schema";
import { wrapPaginatedResponse } from "@/utils/responseWrapper";
import type { PaginatedResult } from "@/modules/tendering/types/shared.types";
import { buildDateRange, buildExplicitDateRange } from "@/modules/operations/helpers/checklist-shared";
import type { ChecklistListFilters } from "@/modules/operations/helpers/checklist-shared";

export interface GstChecklistRow {
    id: number;
    projectName: string | null;
    poNumber: string | null;
    invoiceNo: string | null;
    partyName: string | null;
    category: string | null;
    invoiceValue: string | null;
    gstAmount: string;
    invoiceDate: string;
}

export interface GstChecklistSummary {
    totalInvoiceValue: number;
    totalGstAmount: number;
}

export type GstChecklistResult = PaginatedResult<GstChecklistRow> & {
    summary: GstChecklistSummary;
};

@Injectable()
export class GstChecklistService {
    constructor(@Inject(DRIZZLE) private readonly db: DbInstance) {}

    async findAll(filters: ChecklistListFilters = {}): Promise<GstChecklistResult> {
        const page = filters.page || 1;
        const limit = filters.limit || 50;
        const offset = (page - 1) * limit;

        const conditions: any[] = [];

        // Fixed-expense rows have no purchase invoice; party/category/value come
        // from the linked fixed expense and its cycle history instead.
        const partyNameExpr = sql<string | null>`COALESCE(${purchaseInvoices.partyName}, ${paymentRequests.partyName})`;
        const categoryExpr = sql<string | null>`COALESCE(${purchaseInvoices.category}, ${fixedExpenses.type})`;
        const invoiceValueExpr = sql<string | null>`COALESCE(${purchaseInvoices.valuePreGst}, ${fixedExpensesHistory.basicAmount})`;

        if (filters.search) {
            const searchStr = `%${filters.search}%`;
            conditions.push(sql`
                ${projects.projectName} ILIKE ${searchStr} OR
                ${purchaseOrders.poNumber} ILIKE ${searchStr} OR
                ${purchaseOrders.sellerName} ILIKE ${searchStr} OR
                ${vendorWorkOrders.woNumber} ILIKE ${searchStr} OR
                ${purchaseInvoices.invoiceNo} ILIKE ${searchStr} OR
                ${purchaseInvoices.partyName} ILIKE ${searchStr} OR
                ${paymentRequests.partyName} ILIKE ${searchStr} OR
                ${purchaseInvoices.category} ILIKE ${searchStr} OR
                ${fixedExpenses.type} ILIKE ${searchStr} OR
                ${purchaseInvoices.valuePreGst}::text ILIKE ${searchStr} OR
                ${fixedExpensesHistory.basicAmount}::text ILIKE ${searchStr} OR
                ${gst2bReco.gstAmount}::text ILIKE ${searchStr} OR
                ${gst2bReco.invoiceDate}::text ILIKE ${searchStr}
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
                sql`${gst2bReco.invoiceDate} >= ${explicitRange.start} AND ${gst2bReco.invoiceDate} < ${explicitRange.endExclusive}`
            );
        } else {
            const dateRange = buildDateRange(filters.year, filters.month);
            if (dateRange) {
                conditions.push(sql`${gst2bReco.invoiceDate} >= ${dateRange.start} AND ${gst2bReco.invoiceDate} < ${dateRange.end}`);
            }
        }

        const whereClause = conditions.length ? and(...conditions) : undefined;

        const [aggregate] = await this.db
            .select({
                count: sql<number>`count(*)`,
                totalInvoiceValue: sql<number>`coalesce(sum(${invoiceValueExpr}), 0)`,
                totalGstAmount: sql<number>`coalesce(sum(${gst2bReco.gstAmount}), 0)`,
            })
            .from(gst2bReco)
            .leftJoin(projects, eq(projects.id, gst2bReco.projectId))
            .leftJoin(purchaseOrders, and(eq(gst2bReco.source, "po"), eq(purchaseOrders.id, gst2bReco.sourceId)))
            .leftJoin(vendorWorkOrders, and(eq(gst2bReco.source, "vwo"), eq(vendorWorkOrders.id, gst2bReco.sourceId)))
            .leftJoin(purchaseInvoices, eq(purchaseInvoices.id, gst2bReco.invoiceId))
            .leftJoin(fixedExpensesHistory, and(eq(gst2bReco.source, "fixed_expense_history"), eq(fixedExpensesHistory.id, gst2bReco.sourceId)))
            .leftJoin(fixedExpenses, eq(fixedExpenses.id, fixedExpensesHistory.expenseId))
            .leftJoin(paymentRequests, eq(paymentRequests.id, fixedExpensesHistory.makerId))
            .where(whereClause);
        const total = Number(aggregate?.count ?? 0);
        const summary: GstChecklistSummary = {
            totalInvoiceValue: Number(aggregate?.totalInvoiceValue ?? 0),
            totalGstAmount: Number(aggregate?.totalGstAmount ?? 0),
        };

        const sortFn = filters.sortOrder === "desc" ? desc : asc;
        let orderByClause = desc(gst2bReco.id);
        switch (filters.sortBy) {
            case "projectName":
                orderByClause = sortFn(projects.projectName);
                break;
            case "poNumber":
                orderByClause = sortFn(sql`COALESCE(${purchaseOrders.poNumber}, ${vendorWorkOrders.woNumber})`);
                break;
            case "invoiceNo":
                orderByClause = sortFn(purchaseInvoices.invoiceNo);
                break;
            case "partyName":
                orderByClause = sortFn(partyNameExpr);
                break;
            case "category":
                orderByClause = sortFn(categoryExpr);
                break;
            case "invoiceValue":
                orderByClause = sortFn(invoiceValueExpr);
                break;
            case "gstAmount":
                orderByClause = sortFn(gst2bReco.gstAmount);
                break;
            case "invoiceDate":
                orderByClause = sortFn(gst2bReco.invoiceDate);
                break;
        }

        const rows = await this.db
            .select({
                id: gst2bReco.id,
                projectName: projects.projectName,
                poNumber: sql<string | null>`COALESCE(${purchaseOrders.poNumber}, ${vendorWorkOrders.woNumber})`,
                invoiceNo: purchaseInvoices.invoiceNo,
                partyName: partyNameExpr,
                category: categoryExpr,
                invoiceValue: invoiceValueExpr,
                gstAmount: gst2bReco.gstAmount,
                invoiceDate: gst2bReco.invoiceDate,
            })
            .from(gst2bReco)
            .leftJoin(projects, eq(projects.id, gst2bReco.projectId))
            .leftJoin(purchaseOrders, and(eq(gst2bReco.source, "po"), eq(purchaseOrders.id, gst2bReco.sourceId)))
            .leftJoin(vendorWorkOrders, and(eq(gst2bReco.source, "vwo"), eq(vendorWorkOrders.id, gst2bReco.sourceId)))
            .leftJoin(purchaseInvoices, eq(purchaseInvoices.id, gst2bReco.invoiceId))
            .leftJoin(fixedExpensesHistory, and(eq(gst2bReco.source, "fixed_expense_history"), eq(fixedExpensesHistory.id, gst2bReco.sourceId)))
            .leftJoin(fixedExpenses, eq(fixedExpenses.id, fixedExpensesHistory.expenseId))
            .leftJoin(paymentRequests, eq(paymentRequests.id, fixedExpensesHistory.makerId))
            .where(whereClause)
            .orderBy(orderByClause)
            .limit(limit)
            .offset(offset);

        return {
            ...wrapPaginatedResponse(rows as GstChecklistRow[], total, page, limit),
            summary,
        };
    }
}
