import { BadRequestException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import { and, asc, desc, eq, gt, ilike, inArray, isNull, or, sql, type AnyColumn, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { DRIZZLE } from "@db/database.module";
import type { DbInstance } from "@db";
import { users } from "@db/schemas/auth";
import { fixedExpenses, type NewFixedExpense } from "@db/schemas/accounts/fixed-expense.schema";
import { fixedExpensesHistory, type NewFixedExpenseHistory } from "@db/schemas/accounts/fixed-expense-history.schema";
import { paymentRequests } from "@db/schemas/operations/payment-requests.schema";
import { paymentCategory } from "@db/schemas/master/payment-category.schema";
import { MakerRequestService } from "@/modules/operations/maker-requests/maker-request.service";
import { wrapPaginatedResponse } from "@/utils/responseWrapper";
import { getIstDateKey } from "@/utils/ist-date";
import type {
    CreateFixedExpenseDto,
    FixedExpenseAmountType,
    FixedExpenseFrequency,
    FixedExpenseHistoryMakerRequest,
    FixedExpenseHistoryRow,
    FixedExpensePaymentMode,
    FixedExpenseQuery,
    FixedExpenseRejectedCycleRow,
    FixedExpenseResponse,
    RejectedFixedExpenseQuery,
    UpdateFixedExpenseDto,
} from "./dto/fixed-expenses.dto";

const creatorUser = alias(users, "fixed_expense_creator");
const fixedExpenseMakerRequest = alias(paymentRequests, "fixed_expense_maker_request");
const historyMakerRequest = alias(paymentRequests, "history_maker_request");
const rejectedCycleRequest = alias(paymentRequests, "rejected_cycle_request");
const historyUpdatedByUser = alias(users, "history_updated_by_user");
const historyApprovedByUser = alias(users, "history_approved_by_user");

/**
 * Keeps only the current (latest) workflow row per expense. History now holds
 * one row per payment cycle, so list/view/update must look at the newest one.
 */
const currentHistoryJoin = sql`${fixedExpensesHistory.id} = (
    SELECT max(h2.id) FROM fixed_expenses_history h2 WHERE h2.expense_id = ${fixedExpenses.id}
)`;

/** Same as `currentHistoryJoin`, but for a single expense id (update path). */
const currentHistoryForExpense = (expenseId: number) =>
    sql`${fixedExpensesHistory.id} = (
        SELECT max(h2.id) FROM fixed_expenses_history h2 WHERE h2.expense_id = ${expenseId}
    )`;

/** Months added per payment frequency when rolling a paid cycle forward. */
const FREQUENCY_MONTHS: Record<string, number> = {
    monthly: 1,
    quarterly: 3,
    half_yearly: 6,
    annual: 12,
};

/** Fixed-expense payment mode -> project_payment_requests.payment_mode value. */
const FIXED_EXPENSE_PAYMENT_MODE_TO_MR: Record<string, string> = {
    auto_debit: "AUTO_DEBIT",
    bank_transfer: "BANK_TRANSFER",
    pay_on_portal: "PORTAL",
};

/** Payment cycles that actually got a maker request. */
const cyclesTotalExpr = sql<number>`(SELECT count(*)::int FROM fixed_expenses_history h WHERE h.expense_id = ${fixedExpenses.id} AND h.maker_id IS NOT NULL)`;

/** Cycles whose payment is done. */
const cyclesPaidExpr = sql<number>`(SELECT count(*)::int FROM fixed_expenses_history h WHERE h.expense_id = ${fixedExpenses.id} AND h.maker_id IS NOT NULL AND h.status = 'Payment Done')`;

const fixedExpenseSelection = {
    id: fixedExpenses.id,
    partyName: fixedExpenses.partyName,
    amountType: fixedExpenses.amountType,
    amount: fixedExpenses.amount,
    paymentMode: fixedExpenses.paymentMode,
    accountName: fixedExpenses.accountName,
    accountNumber: fixedExpenses.accountNumber,
    ifscCode: fixedExpenses.ifscCode,
    portalLink: fixedExpenses.portalLink,
    type: fixedExpenses.type,
    categoryId: fixedExpenses.categoryId,
    subCategory: fixedExpenses.subCategory,
    dueDate: fixedExpenses.dueDate,
    lastDate: fixedExpenses.lastDate,
    paymentFrequency: fixedExpenses.paymentFrequency,
    deleteStatus: fixedExpenses.deleteStatus,
    makerId: fixedExpenses.makerId,
    status: fixedExpensesHistory.status,
    makerRequestNo: fixedExpenseMakerRequest.requestNo,
    makerRequestStatus: fixedExpenseMakerRequest.status,
    // Cycle counters for the list/view: paid cycles / cycles that got a maker request.
    cyclesTotal: cyclesTotalExpr,
    cyclesPaid: cyclesPaidExpr,
    cycleRequestNos: sql<string[]>`COALESCE((
        SELECT array_agg(pr.request_no ORDER BY h.id)
        FROM fixed_expenses_history h
        JOIN project_payment_requests pr ON pr.id = h.maker_id
        WHERE h.expense_id = ${fixedExpenses.id} AND h.maker_id IS NOT NULL
    ), ARRAY[]::varchar[])`,
    // When the latest cycle's payment was completed.
    lastPaymentDoneAt: sql<Date | null>`(SELECT max(h.updated_at) FROM fixed_expenses_history h WHERE h.expense_id = ${fixedExpenses.id} AND h.status = 'Payment Done')`,
    // Any rejected cycle (current or rolled over) keeps Resubmit available.
    hasRejectedCycle: sql<boolean>`EXISTS (
        SELECT 1 FROM fixed_expenses_history h_rejected
        WHERE h_rejected.expense_id = ${fixedExpenses.id} AND h_rejected.status = 'Maker Rejected'
    )`,
    createdBy: fixedExpenses.createdBy,
    createdByName: creatorUser.name,
    createdAt: fixedExpenses.createdAt,
    updatedAt: fixedExpenses.updatedAt,
};

type FixedExpenseRow = {
    id: number;
    partyName: string;
    amountType: string;
    amount: string;
    paymentMode: string;
    accountName: string | null;
    accountNumber: string | null;
    ifscCode: string | null;
    portalLink: string | null;
    type: string;
    categoryId: number | null;
    subCategory: string | null;
    dueDate: string;
    lastDate: string | null;
    paymentFrequency: string;
    deleteStatus: boolean;
    makerId: number | null;
    status: string | null;
    makerRequestNo: string | null;
    makerRequestStatus: string | null;
    cyclesTotal: number;
    cyclesPaid: number;
    cycleRequestNos: string[];
    hasRejectedCycle: boolean;
    lastPaymentDoneAt: Date | null;
    createdBy: number;
    createdByName: string | null;
    createdAt: Date;
    updatedAt: Date;
};

@Injectable()
export class FixedExpensesService {
    constructor(
        @Inject(DRIZZLE) private readonly db: DbInstance,
        private readonly makerRequests: MakerRequestService
    ) {}

    // ===================== HELPERS =====================

    private mapToResponse(row: FixedExpenseRow): FixedExpenseResponse {
        return {
            id: row.id,
            partyName: row.partyName,
            amountType: row.amountType as FixedExpenseAmountType,
            amount: row.amount,
            paymentMode: row.paymentMode as FixedExpensePaymentMode,
            accountName: row.accountName ?? null,
            accountNumber: row.accountNumber ?? null,
            ifscCode: row.ifscCode ?? null,
            portalLink: row.portalLink ?? null,
            type: row.type,
            categoryId: row.categoryId ?? null,
            subCategory: row.subCategory ?? null,
            dueDate: row.dueDate ?? "",
            lastDate: row.lastDate ?? null,
            paymentFrequency: row.paymentFrequency as FixedExpenseFrequency,
            deleteStatus: row.deleteStatus,
            makerId: row.makerId ?? null,
            status: row.status ?? null,
            makerRequestNo: row.makerRequestNo ?? null,
            makerRequestStatus: row.makerRequestStatus ?? null,
            cyclesTotal: Number(row.cyclesTotal ?? 0),
            cyclesPaid: Number(row.cyclesPaid ?? 0),
            cycleRequestNos: row.cycleRequestNos ?? [],
            hasRejectedCycle: Boolean(row.hasRejectedCycle),
            lastPaymentDoneAt: row.lastPaymentDoneAt ?? null,
            createdBy: row.createdBy,
            createdByName: row.createdByName ?? null,
            createdAt: row.createdAt,
            updatedAt: row.updatedAt,
        };
    }

    /**
     * Bank account details are mandatory when the payment mode is bank transfer.
     */
    private assertBankDetails(
        paymentMode: string | null | undefined,
        accountName: string | null | undefined,
        accountNumber: string | null | undefined,
        ifscCode: string | null | undefined
    ): void {
        if (paymentMode !== "bank_transfer") return;

        const missing: string[] = [];
        if (!accountName?.trim()) missing.push("Account name");
        if (!accountNumber?.trim()) missing.push("Account number");
        if (!ifscCode?.trim()) missing.push("IFSC code");

        if (missing.length > 0) {
            throw new BadRequestException(`${missing.join(", ")} ${missing.length > 1 ? "are" : "is"} required for bank transfer`);
        }
    }

    /** Portal link is mandatory when the payment mode is pay on portal. */
    private assertPortalLink(paymentMode: string | null | undefined, portalLink: string | null | undefined): void {
        if (paymentMode !== "pay_on_portal") return;
        if (!portalLink?.trim()) {
            throw new BadRequestException("Portal link is required for pay on portal");
        }
    }

    private isEmiType(type: string | null | undefined): boolean {
        return (type ?? "").trim().toLowerCase() === "emi";
    }

    /**
     * EMI expenses stop after their last date. Non-EMI expenses never carry a
     * last date. Returns the normalized value to persist.
     */
    private normalizeLastDate(type: string, dueDate: string, lastDate: string | null | undefined): string | null {
        if (!this.isEmiType(type)) return null;
        if (!lastDate) {
            throw new BadRequestException("Last date is required for EMI");
        }
        if (lastDate < dueDate) {
            throw new BadRequestException("Last date cannot be before due date");
        }
        return lastDate;
    }

    /**
     * Resolve the display `type` and `subCategory` from a payment_category row.
     * The row must exist, belong to the fixed-expense purpose and be active.
     * Falls back to a legacy client-supplied `type` when no category is given.
     */
    private async resolveCategory(categoryId: number | null | undefined, fallbackType?: string): Promise<{ type: string; subCategory: string | null }> {
        if (!categoryId) {
            if (fallbackType) return { type: fallbackType, subCategory: null };
            throw new BadRequestException("Category is required");
        }

        const [row] = await this.db
            .select({
                category: paymentCategory.category,
                subCategory: paymentCategory.subCategory,
                purpose: paymentCategory.purpose,
                status: paymentCategory.status,
            })
            .from(paymentCategory)
            .where(eq(paymentCategory.id, categoryId))
            .limit(1);

        if (!row) {
            throw new BadRequestException(`Payment category with ID ${categoryId} not found`);
        }

        if (row.purpose !== "fixed") {
            throw new BadRequestException("Selected category does not belong to fixed expenses");
        }

        if (row.status !== "active") {
            throw new BadRequestException("Selected category is inactive");
        }

        return { type: row.category, subCategory: row.subCategory ?? null };
    }

    private buildWhereClause(filters?: Partial<FixedExpenseQuery>): SQL<unknown> | undefined {
        const conditions: (SQL<unknown> | undefined)[] = [];
        const search = filters?.search?.trim();

        if (search) {
            // Match the search term against every column visible in a row, so typing
            // anything shown on the list (type, status, amount, date, etc.) finds it.
            const term = `%${search}%`;
            // Enum-like columns are stored as slugs ("auto_debit"), so also try a
            // slugified term to make "auto debit" match.
            const slugTerm = `%${search.replace(/\s+/g, "_")}%`;
            // Amounts are displayed with currency formatting, so also match a
            // numeric-only term (e.g. "5,000" / "₹5000" -> 5000).
            const numeric = search.replace(/[^\d.]/g, "");
            const numericTerm = numeric ? `%${numeric}%` : undefined;

            conditions.push(
                or(
                    ilike(fixedExpenses.partyName, term),
                    ilike(fixedExpenses.type, term),
                    ilike(fixedExpenses.subCategory, term),
                    ilike(fixedExpenseMakerRequest.requestNo, term),
                    ilike(fixedExpensesHistory.status, term),
                    ilike(fixedExpensesHistory.status, slugTerm),
                    ilike(fixedExpenses.amountType, term),
                    ilike(fixedExpenses.amountType, slugTerm),
                    ilike(fixedExpenses.paymentMode, term),
                    ilike(fixedExpenses.paymentMode, slugTerm),
                    ilike(fixedExpenses.paymentFrequency, term),
                    ilike(fixedExpenses.paymentFrequency, slugTerm),
                    ilike(fixedExpenses.accountName, term),
                    ilike(fixedExpenses.accountNumber, term),
                    ilike(fixedExpenses.ifscCode, term),
                    sql`${fixedExpenses.amount}::text ilike ${term}`,
                    numericTerm ? sql`${fixedExpenses.amount}::text ilike ${numericTerm}` : undefined,
                    sql`${fixedExpenses.id}::text ilike ${term}`,
                    sql`${fixedExpenses.dueDate}::text ilike ${term}`,
                    ilike(creatorUser.name, term)
                )
            );
        }

        if (filters?.type) {
            conditions.push(eq(fixedExpenses.type, filters.type));
        }

        if (filters?.paymentFrequency) {
            conditions.push(eq(fixedExpenses.paymentFrequency, filters.paymentFrequency));
        }

        if (filters?.paymentMode) {
            conditions.push(eq(fixedExpenses.paymentMode, filters.paymentMode));
        }

        if (filters?.amountType) {
            conditions.push(eq(fixedExpenses.amountType, filters.amountType));
        }

        if (filters?.status === "Rejected") {
            // Any cycle in Maker Rejected keeps the expense in the Rejected tab,
            // even after newer cycles have rolled over.
            conditions.push(sql`EXISTS (
                SELECT 1 FROM fixed_expenses_history h_rejected
                WHERE h_rejected.expense_id = ${fixedExpenses.id} AND h_rejected.status = 'Maker Rejected'
            )`);
        } else if (filters?.status) {
            // Done = at least one payment has happened AND either the current
            // cycle is paid or its due date is more than 30 days away (nothing
            // to act on soon). Everything else stays in Pending, including
            // expenses that have never been paid.
            const doneCondition = sql`${cyclesPaidExpr} > 0 AND (
                COALESCE(${fixedExpensesHistory.status}, '') = 'Payment Done'
                OR ${fixedExpenses.dueDate} > CURRENT_DATE + 30
            )`;
            conditions.push(filters.status === "Done" ? sql`(${doneCondition})` : sql`NOT (${doneCondition})`);
        }

        // Archived rows are hidden unless explicitly requested
        conditions.push(eq(fixedExpenses.deleteStatus, filters?.deleteStatus ?? false));

        return conditions.length > 0 ? and(...conditions.filter(Boolean)) : undefined;
    }

    // ===================== CRUD =====================

    async findAll(filters?: FixedExpenseQuery) {
        const page = filters?.page ?? 1;
        const limit = Math.min(Math.max(filters?.limit ?? 10, 1), 100);
        const offset = (page - 1) * limit;
        const sortOrder = filters?.sortOrder ?? "desc";
        const sortBy = filters?.sortBy ?? "createdAt";

        const whereClause = this.buildWhereClause(filters);

        const sortColumnMap: Record<string, AnyColumn> = {
            partyName: fixedExpenses.partyName,
            amount: fixedExpenses.amount,
            type: fixedExpenses.type,
            dueDate: fixedExpenses.dueDate,
            createdAt: fixedExpenses.createdAt,
        };

        const orderColumn = sortColumnMap[sortBy] ?? fixedExpenses.createdAt;
        const orderFn = sortOrder === "asc" ? asc : desc;

        const [countResult, rows] = await Promise.all([
            this.db
                .select({ count: sql<number>`count(*)::int` })
                .from(fixedExpenses)
                .leftJoin(creatorUser, eq(creatorUser.id, fixedExpenses.createdBy))
                .leftJoin(fixedExpensesHistory, currentHistoryJoin)
                .leftJoin(fixedExpenseMakerRequest, eq(fixedExpenseMakerRequest.id, fixedExpensesHistory.makerId))
                .where(whereClause)
                .then(([r]) => Number(r?.count ?? 0)),
            this.db
                .select(fixedExpenseSelection)
                .from(fixedExpenses)
                .leftJoin(creatorUser, eq(creatorUser.id, fixedExpenses.createdBy))
                .leftJoin(fixedExpensesHistory, currentHistoryJoin)
                .leftJoin(fixedExpenseMakerRequest, eq(fixedExpenseMakerRequest.id, fixedExpensesHistory.makerId))
                .where(whereClause)
                .orderBy(orderFn(orderColumn))
                .limit(limit)
                .offset(offset),
        ]);

        const data = rows.map(row => this.mapToResponse(row));

        return wrapPaginatedResponse(data, countResult, page, limit);
    }

    /** WHERE conditions for the Rejected tab (one row per Maker Rejected cycle). */
    private buildRejectedCycleWhere(search?: string): SQL<unknown> {
        const conditions: (SQL<unknown> | undefined)[] = [
            eq(fixedExpensesHistory.status, "Maker Rejected"),
            eq(fixedExpenses.deleteStatus, false),
        ];

        const term = search?.trim() ? `%${search.trim()}%` : undefined;
        if (term) {
            conditions.push(
                or(
                    ilike(fixedExpenses.partyName, term),
                    ilike(fixedExpenses.type, term),
                    ilike(fixedExpenses.subCategory, term),
                    ilike(rejectedCycleRequest.requestNo, term),
                    ilike(rejectedCycleRequest.rejectionReason, term),
                    ilike(fixedExpenses.amountType, term),
                    ilike(fixedExpenses.paymentMode, term),
                    ilike(fixedExpensesHistory.paymentFrequency, term),
                    sql`${fixedExpensesHistory.amount}::text ilike ${term}`,
                    sql`${fixedExpensesHistory.dueDate}::text ilike ${term}`
                )
            );
        }

        return and(...conditions.filter(Boolean))!;
    }

    /** Rejected history cycles for the Rejected tab, newest first by default. */
    async findRejectedCycles(filters: RejectedFixedExpenseQuery) {
        const page = filters.page;
        const limit = filters.limit;
        const offset = (page - 1) * limit;
        const sortOrder = filters.sortOrder;
        const sortBy = filters.sortBy;

        const whereClause = this.buildRejectedCycleWhere(filters.search);

        const sortColumnMap: Record<string, AnyColumn> = {
            partyName: fixedExpenses.partyName,
            amount: fixedExpensesHistory.amount,
            type: fixedExpenses.type,
            dueDate: fixedExpensesHistory.dueDate,
            createdAt: fixedExpensesHistory.createdAt,
        };
        const orderColumn = sortColumnMap[sortBy] ?? fixedExpensesHistory.createdAt;
        const orderFn = sortOrder === "asc" ? asc : desc;

        const [countRow, rows] = await Promise.all([
            this.db
                .select({ count: sql<number>`count(*)::int` })
                .from(fixedExpensesHistory)
                .innerJoin(fixedExpenses, eq(fixedExpenses.id, fixedExpensesHistory.expenseId))
                .leftJoin(rejectedCycleRequest, eq(rejectedCycleRequest.id, fixedExpensesHistory.makerId))
                .where(whereClause)
                .then(([row]) => Number(row?.count ?? 0)),
            this.db
                .select({
                    historyId: fixedExpensesHistory.id,
                    expenseId: fixedExpenses.id,
                    partyName: fixedExpenses.partyName,
                    type: fixedExpenses.type,
                    subCategory: fixedExpenses.subCategory,
                    amountType: fixedExpensesHistory.amountType,
                    amount: fixedExpensesHistory.amount,
                    dueDate: fixedExpensesHistory.dueDate,
                    lastDate: fixedExpenses.lastDate,
                    paymentFrequency: fixedExpensesHistory.paymentFrequency,
                    paymentMode: fixedExpenses.paymentMode,
                    accountName: fixedExpenses.accountName,
                    accountNumber: fixedExpenses.accountNumber,
                    ifscCode: fixedExpenses.ifscCode,
                    portalLink: fixedExpenses.portalLink,
                    makerRequestId: fixedExpensesHistory.makerId,
                    makerRequestNo: rejectedCycleRequest.requestNo,
                    rejectionReason: rejectedCycleRequest.rejectionReason,
                    createdAt: fixedExpensesHistory.createdAt,
                    updatedAt: fixedExpensesHistory.updatedAt,
                })
                .from(fixedExpensesHistory)
                .innerJoin(fixedExpenses, eq(fixedExpenses.id, fixedExpensesHistory.expenseId))
                .leftJoin(rejectedCycleRequest, eq(rejectedCycleRequest.id, fixedExpensesHistory.makerId))
                .where(whereClause)
                .orderBy(orderFn(orderColumn), desc(fixedExpensesHistory.id))
                .limit(limit)
                .offset(offset),
        ]);

        const data: FixedExpenseRejectedCycleRow[] = rows.map(row => ({
            historyId: row.historyId,
            expenseId: row.expenseId,
            partyName: row.partyName,
            type: row.type,
            subCategory: row.subCategory ?? null,
            amountType: row.amountType as FixedExpenseAmountType,
            amount: row.amount,
            dueDate: row.dueDate,
            lastDate: row.lastDate ?? null,
            paymentFrequency: row.paymentFrequency as FixedExpenseFrequency,
            paymentMode: row.paymentMode as FixedExpensePaymentMode,
            accountName: row.accountName ?? null,
            accountNumber: row.accountNumber ?? null,
            ifscCode: row.ifscCode ?? null,
            portalLink: row.portalLink ?? null,
            makerRequestId: row.makerRequestId ?? null,
            makerRequestNo: row.makerRequestNo ?? null,
            rejectionReason: row.rejectionReason ?? null,
            createdAt: row.createdAt,
            updatedAt: row.updatedAt,
        }));

        return wrapPaginatedResponse(data, countRow, page, limit);
    }

    /** Counts for the Pending / Done / Rejected / Archived tabs (optionally filtered by search). */
    async getTabCounts(search?: string): Promise<{ pending: number; done: number; rejected: number; archived: number }> {
        const countFor = (filters: Partial<FixedExpenseQuery>) =>
            this.db
                .select({ count: sql<number>`count(*)::int` })
                .from(fixedExpenses)
                .leftJoin(creatorUser, eq(creatorUser.id, fixedExpenses.createdBy))
                .leftJoin(fixedExpensesHistory, currentHistoryJoin)
                .leftJoin(fixedExpenseMakerRequest, eq(fixedExpenseMakerRequest.id, fixedExpensesHistory.makerId))
                .where(this.buildWhereClause({ search, ...filters }))
                .then(([row]) => Number(row?.count ?? 0));

        const countRejectedCycles = () =>
            this.db
                .select({ count: sql<number>`count(*)::int` })
                .from(fixedExpensesHistory)
                .innerJoin(fixedExpenses, eq(fixedExpenses.id, fixedExpensesHistory.expenseId))
                .leftJoin(rejectedCycleRequest, eq(rejectedCycleRequest.id, fixedExpensesHistory.makerId))
                .where(this.buildRejectedCycleWhere(search))
                .then(([row]) => Number(row?.count ?? 0));

        const [pending, done, rejected, archived] = await Promise.all([
            countFor({ status: "Pending", deleteStatus: false }),
            countFor({ status: "Done", deleteStatus: false }),
            countRejectedCycles(),
            countFor({ deleteStatus: true }),
        ]);

        return { pending, done, rejected, archived };
    }

    async findById(id: number): Promise<FixedExpenseResponse> {
        const [row] = await this.db
            .select(fixedExpenseSelection)
            .from(fixedExpenses)
            .leftJoin(creatorUser, eq(creatorUser.id, fixedExpenses.createdBy))
            .leftJoin(fixedExpensesHistory, currentHistoryJoin)
            .leftJoin(fixedExpenseMakerRequest, eq(fixedExpenseMakerRequest.id, fixedExpensesHistory.makerId))
            .where(eq(fixedExpenses.id, id))
            .limit(1);

        if (!row) {
            throw new NotFoundException(`Fixed expense with ID ${id} not found`);
        }

        return this.mapToResponse(row);
    }

    /** Full payment-cycle history for one expense, oldest cycle first. */
    async getHistory(id: number): Promise<FixedExpenseHistoryRow[]> {
        // Throws NotFound when the expense doesn't exist.
        await this.findById(id);

        const rows = await this.db
            .select({
                id: fixedExpensesHistory.id,
                dueDate: fixedExpensesHistory.dueDate,
                amount: fixedExpensesHistory.amount,
                amountType: fixedExpensesHistory.amountType,
                paymentFrequency: fixedExpensesHistory.paymentFrequency,
                portalLink: fixedExpensesHistory.portalLink,
                status: fixedExpensesHistory.status,
                makerId: fixedExpensesHistory.makerId,
                makerRequestNo: historyMakerRequest.requestNo,
                makerRequestStatus: historyMakerRequest.status,
                makerRequestAmount: historyMakerRequest.amount,
                makerRequestTdsPercentage: historyMakerRequest.tdsPercentage,
                makerRequestTdsAmount: historyMakerRequest.actualTdsDeducted,
                makerRequestInvoiceFiles: historyMakerRequest.uploadInvoice,
                makerRequestInvoiceAfterPaymentFiles: historyMakerRequest.uploadInvoiceAfterPayment,
                utrNumber: historyMakerRequest.utrNumber,
                basicAmount: fixedExpensesHistory.basicAmount,
                gstPercentage: fixedExpensesHistory.gstPercentage,
                gstAmount: fixedExpensesHistory.gstAmount,
                principalAmount: fixedExpensesHistory.principalAmount,
                interestAmount: fixedExpensesHistory.interestAmount,
                updatedAt: fixedExpensesHistory.updatedAt,
                approvedBy: fixedExpensesHistory.approvedBy,
                approvedByName: historyApprovedByUser.name,
                updatedBy: fixedExpensesHistory.updatedBy,
                updatedByName: historyUpdatedByUser.name,
                createdAt: fixedExpensesHistory.createdAt,
            })
            .from(fixedExpensesHistory)
            .leftJoin(historyMakerRequest, eq(historyMakerRequest.id, fixedExpensesHistory.makerId))
            .leftJoin(historyUpdatedByUser, eq(historyUpdatedByUser.id, fixedExpensesHistory.updatedBy))
            .leftJoin(historyApprovedByUser, eq(historyApprovedByUser.id, fixedExpensesHistory.approvedBy))
            .where(eq(fixedExpensesHistory.expenseId, id))
            .orderBy(asc(fixedExpensesHistory.id));

        const historyIds = rows.map(row => row.id);
        const linkedRequests =
            historyIds.length > 0
                ? await this.db
                      .select({
                          id: paymentRequests.id,
                          requestNo: paymentRequests.requestNo,
                          status: paymentRequests.status,
                          rejectionReason: paymentRequests.rejectionReason,
                          uploadInvoice: paymentRequests.uploadInvoice,
                          uploadInvoiceAfterPayment: paymentRequests.uploadInvoiceAfterPayment,
                          fixedExpenseHistoryId: paymentRequests.sourceId,
                      })
                      .from(paymentRequests)
                      .where(and(eq(paymentRequests.source, "fixed_expense_history"), inArray(paymentRequests.sourceId, historyIds)))
                      .orderBy(asc(paymentRequests.id))
                : [];

        const requestsByHistoryId = new Map<number, FixedExpenseHistoryMakerRequest[]>();
        for (const request of linkedRequests) {
            if (request.fixedExpenseHistoryId == null) continue;
            const list = requestsByHistoryId.get(request.fixedExpenseHistoryId) ?? [];
            list.push({
                id: request.id,
                requestNo: request.requestNo ?? null,
                status: request.status ?? null,
                rejectionReason: request.rejectionReason ?? null,
                invoiceFiles: Array.isArray(request.uploadInvoice) ? request.uploadInvoice.filter((f): f is string => typeof f === "string") : [],
                invoiceAfterPaymentFiles: Array.isArray(request.uploadInvoiceAfterPayment)
                    ? request.uploadInvoiceAfterPayment.filter((f): f is string => typeof f === "string")
                    : [],
            });
            requestsByHistoryId.set(request.fixedExpenseHistoryId, list);
        }

        return rows.map((row, index) => {
            let makerRequests = requestsByHistoryId.get(row.id) ?? [];
            // Older cycles linked before the backfill fall back to the active MR.
            if (makerRequests.length === 0 && row.makerId != null) {
                makerRequests = [
                    {
                        id: row.makerId,
                        requestNo: row.makerRequestNo ?? null,
                        status: row.makerRequestStatus ?? null,
                        rejectionReason: null,
                        invoiceFiles: Array.isArray(row.makerRequestInvoiceFiles) ? row.makerRequestInvoiceFiles.filter((f): f is string => typeof f === "string") : [],
                        invoiceAfterPaymentFiles: Array.isArray(row.makerRequestInvoiceAfterPaymentFiles)
                            ? row.makerRequestInvoiceAfterPaymentFiles.filter((f): f is string => typeof f === "string")
                            : [],
                    },
                ];
            }

            return {
                id: row.id,
                cycle: index + 1,
                dueDate: row.dueDate,
                amount: row.amount,
                amountType: row.amountType as FixedExpenseAmountType,
                paymentFrequency: row.paymentFrequency as FixedExpenseFrequency,
                portalLink: row.portalLink ?? null,
                status: row.status,
                makerId: row.makerId ?? null,
                makerRequestNo: row.makerRequestNo ?? null,
                makerRequestStatus: row.makerRequestStatus ?? null,
                makerRequestAmount: row.makerRequestAmount ?? null,
                makerRequestTdsPercentage: row.makerRequestTdsPercentage ?? null,
                makerRequestTdsAmount: row.makerRequestTdsAmount ?? null,
                makerRequestInvoiceFiles: Array.isArray(row.makerRequestInvoiceFiles) ? row.makerRequestInvoiceFiles.filter((f): f is string => typeof f === "string") : [],
                makerRequestInvoiceAfterPaymentFiles: Array.isArray(row.makerRequestInvoiceAfterPaymentFiles)
                    ? row.makerRequestInvoiceAfterPaymentFiles.filter((f): f is string => typeof f === "string")
                    : [],
                makerRequests,
                utrNumber: row.utrNumber ?? null,
                basicAmount: row.basicAmount ?? null,
                gstPercentage: row.gstPercentage ?? null,
                gstAmount: row.gstAmount ?? null,
                principalAmount: row.principalAmount ?? null,
                interestAmount: row.interestAmount ?? null,
                updatedAt: row.updatedAt,
                approvedBy: row.approvedBy ?? null,
                approvedByName: row.approvedByName ?? null,
                updatedBy: row.updatedBy ?? null,
                updatedByName: row.updatedByName ?? null,
                createdAt: row.createdAt,
            };
        });
    }

    async create(data: CreateFixedExpenseDto, createdBy: number): Promise<FixedExpenseResponse> {
        this.assertBankDetails(data.paymentMode, data.accountName, data.accountNumber, data.ifscCode);
        this.assertPortalLink(data.paymentMode, data.portalLink);
        if (data.dueDate < getIstDateKey()) {
            throw new BadRequestException("Due date cannot be in the past");
        }

        const { type, subCategory } = await this.resolveCategory(data.categoryId, data.type);
        const lastDate = this.normalizeLastDate(type, data.dueDate, data.lastDate);
        const now = new Date();

        const snapshot = {
            partyName: data.partyName,
            amountType: data.amountType,
            amount: data.amount,
            paymentMode: data.paymentMode,
            accountName: data.accountName ?? null,
            accountNumber: data.accountNumber ?? null,
            ifscCode: data.ifscCode ?? null,
            portalLink: data.portalLink ?? null,
            categoryId: data.categoryId ?? null,
            dueDate: data.dueDate,
            lastDate,
            paymentFrequency: data.paymentFrequency,
            deleteStatus: false,
            makerId: data.makerId ?? null,
        };

        // The expense and its workflow row are created together.
        const inserted = await this.db.transaction(async tx => {
            const [expense] = await tx
                .insert(fixedExpenses)
                .values({
                    ...snapshot,
                    type,
                    subCategory,
                    createdBy,
                    createdAt: now,
                    updatedAt: now,
                })
                .returning({ id: fixedExpenses.id });

            await tx.insert(fixedExpensesHistory).values({
                expenseId: expense.id,
                partyName: snapshot.partyName,
                amountType: snapshot.amountType,
                amount: snapshot.amount,
                paymentMode: snapshot.paymentMode,
                accountName: snapshot.accountName,
                accountNumber: snapshot.accountNumber,
                ifscCode: snapshot.ifscCode,
                portalLink: snapshot.portalLink,
                categoryId: snapshot.categoryId,
                dueDate: snapshot.dueDate,
                paymentFrequency: snapshot.paymentFrequency,
                makerId: snapshot.makerId,
                status: "Awaited Maker",
                // Left NULL at creation; set only when someone edits/changes status.
                updatedBy: null,
                createdAt: now,
                updatedAt: now,
            });

            return expense;
        });

        return this.findById(inserted.id);
    }

    async update(id: number, data: UpdateFixedExpenseDto, updatedBy?: number): Promise<FixedExpenseResponse> {
        const existing = await this.findById(id);

        // Allow keeping an already-overdue due date unchanged, but never let a
        // new past due date be set.
        if (data.dueDate !== undefined && data.dueDate !== existing.dueDate && data.dueDate < getIstDateKey()) {
            throw new BadRequestException("Due date cannot be in the past");
        }

        const paymentMode = data.paymentMode ?? existing.paymentMode;
        this.assertBankDetails(
            paymentMode,
            data.accountName !== undefined ? data.accountName : existing.accountName,
            data.accountNumber !== undefined ? data.accountNumber : existing.accountNumber,
            data.ifscCode !== undefined ? data.ifscCode : existing.ifscCode
        );
        this.assertPortalLink(
            paymentMode,
            data.portalLink !== undefined ? data.portalLink : existing.portalLink
        );

        const resolvedCategory = data.categoryId ? await this.resolveCategory(data.categoryId) : null;
        const nextType = resolvedCategory?.type ?? data.type ?? existing.type;
        const nextDueDate = data.dueDate ?? existing.dueDate;
        const nextLastDate = this.normalizeLastDate(
            nextType,
            nextDueDate,
            data.lastDate !== undefined ? data.lastDate : existing.lastDate
        );

        const updateData: Partial<NewFixedExpense> = { updatedAt: new Date() };

        if (data.partyName !== undefined) updateData.partyName = data.partyName;
        if (data.amountType !== undefined) updateData.amountType = data.amountType;
        if (data.amount !== undefined) updateData.amount = data.amount;
        if (data.paymentMode !== undefined) updateData.paymentMode = data.paymentMode;
        if (data.accountName !== undefined) updateData.accountName = data.accountName;
        if (data.accountNumber !== undefined) updateData.accountNumber = data.accountNumber;
        if (data.ifscCode !== undefined) updateData.ifscCode = data.ifscCode;
        if (data.portalLink !== undefined) updateData.portalLink = data.portalLink;
        if (resolvedCategory) {
            updateData.categoryId = data.categoryId;
            updateData.type = resolvedCategory.type;
            updateData.subCategory = resolvedCategory.subCategory;
        } else if (data.type !== undefined) {
            updateData.type = data.type;
        }
        if (data.dueDate !== undefined) updateData.dueDate = data.dueDate;
        updateData.lastDate = nextLastDate;
        if (data.paymentFrequency !== undefined) updateData.paymentFrequency = data.paymentFrequency;
        if (data.makerId !== undefined) updateData.makerId = data.makerId;
        if (data.deleteStatus !== undefined) updateData.deleteStatus = data.deleteStatus;

        await this.db.update(fixedExpenses).set(updateData).where(eq(fixedExpenses.id, id));

        // Keep the workflow row's snapshot in step with the expense. The history
        // row only stores category_id (type/sub_category are derived from it).
        const historyUpdate: Partial<NewFixedExpenseHistory> = { updatedAt: updateData.updatedAt, updatedBy: updatedBy ?? null };
        if (data.partyName !== undefined) historyUpdate.partyName = data.partyName;
        if (data.amountType !== undefined) historyUpdate.amountType = data.amountType;
        if (data.amount !== undefined) historyUpdate.amount = data.amount;
        if (data.paymentMode !== undefined) historyUpdate.paymentMode = data.paymentMode;
        if (data.accountName !== undefined) historyUpdate.accountName = data.accountName;
        if (data.accountNumber !== undefined) historyUpdate.accountNumber = data.accountNumber;
        if (data.ifscCode !== undefined) historyUpdate.ifscCode = data.ifscCode;
        if (data.portalLink !== undefined) historyUpdate.portalLink = data.portalLink;
        if (data.categoryId) historyUpdate.categoryId = data.categoryId;
        if (data.dueDate !== undefined) historyUpdate.dueDate = data.dueDate;
        if (data.paymentFrequency !== undefined) historyUpdate.paymentFrequency = data.paymentFrequency;
        if (data.makerId !== undefined) historyUpdate.makerId = data.makerId;

        // Only the current cycle's row is refreshed; completed cycles keep their
        // historical snapshot.
        await this.db
            .update(fixedExpensesHistory)
            .set(historyUpdate)
            .where(and(eq(fixedExpensesHistory.expenseId, id), currentHistoryForExpense(id)));

        return this.findById(id);
    }

    async setArchiveStatus(id: number, deleteStatus: boolean): Promise<FixedExpenseResponse> {
        await this.findById(id);

        await this.db.update(fixedExpenses).set({ deleteStatus, updatedAt: new Date() }).where(eq(fixedExpenses.id, id));

        return this.findById(id);
    }

    async delete(id: number): Promise<void> {
        await this.findById(id);

        await this.db.delete(fixedExpenses).where(eq(fixedExpenses.id, id));
    }

    /**
     * Re-creates the maker request for the latest rejected cycle, for the same
     * due date and with the same details as the rejected request (new MR
     * number). The rejected request stays as rejected for audit; that cycle row
     * is linked to the new request and returns to "Maker Created". Works even
     * after the rejected cycle rolled over and newer cycles exist.
     */
    async resubmit(id: number, actorId: number, cycleId?: number): Promise<FixedExpenseResponse> {
        const [expense] = await this.db
            .select({ id: fixedExpenses.id, deleteStatus: fixedExpenses.deleteStatus, createdBy: fixedExpenses.createdBy })
            .from(fixedExpenses)
            .where(eq(fixedExpenses.id, id))
            .limit(1);

        if (!expense) {
            throw new NotFoundException(`Fixed expense with ID ${id} not found`);
        }
        if (expense.deleteStatus) {
            throw new BadRequestException("Archived fixed expenses cannot be resubmitted");
        }

        // Resubmit a specific rejected cycle when cycleId is supplied (Rejected
        // tab), otherwise the latest rejected cycle (list action on other tabs).
        // Works even after newer cycles have rolled over.
        const [cycle] = await this.db
            .select({
                id: fixedExpensesHistory.id,
                status: fixedExpensesHistory.status,
                makerId: fixedExpensesHistory.makerId,
                dueDate: fixedExpensesHistory.dueDate,
                portalLink: fixedExpensesHistory.portalLink,
            })
            .from(fixedExpensesHistory)
            .where(
                and(
                    eq(fixedExpensesHistory.expenseId, id),
                    eq(fixedExpensesHistory.status, "Maker Rejected"),
                    cycleId != null ? eq(fixedExpensesHistory.id, cycleId) : undefined
                )
            )
            .orderBy(desc(fixedExpensesHistory.id))
            .limit(1);

        if (!cycle) {
            throw new BadRequestException("Only a rejected maker request can be resubmitted");
        }
        if (!cycle.makerId) {
            throw new BadRequestException("Rejected maker request is not linked to this cycle");
        }

        // Only update fixed_expenses.maker_id when this rejected cycle is still
        // the current one; an older cycle must not overwrite the newer cycle's link.
        const [newerCycle] = await this.db
            .select({ id: fixedExpensesHistory.id })
            .from(fixedExpensesHistory)
            .where(and(eq(fixedExpensesHistory.expenseId, id), gt(fixedExpensesHistory.id, cycle.id)))
            .limit(1);

        const [rejected] = await this.db.select().from(paymentRequests).where(eq(paymentRequests.id, cycle.makerId)).limit(1);

        if (!rejected || rejected.status !== "rejected") {
            throw new BadRequestException("The linked maker request is not rejected");
        }

        const newRequest = await this.makerRequests.create(
            {
                partyName: rejected.partyName ?? undefined,
                beneficiaryId: rejected.beneficiaryId ?? undefined,
                accountNumber: rejected.accountNumber ?? undefined,
                bankName: rejected.bankName ?? undefined,
                ifsc: rejected.ifsc ?? undefined,
                amount: rejected.amount ?? undefined,
                category: rejected.paymentAgainst ?? "",
                paymentMode: rejected.paymentMode ?? "BANK_TRANSFER",
                portalLink: rejected.portalLink ?? cycle.portalLink ?? undefined,
                billFiles: rejected.billFiles ?? [],
                uploadInvoice: rejected.uploadInvoice ?? [],
                uploadPI: rejected.uploadPI ?? [],
                uploadInvoiceAfterPayment: rejected.uploadInvoiceAfterPayment ?? [],
                remark: `Resubmitted from fixed expense #${expense.id} (replaces rejected request ${rejected.requestNo ?? `#${rejected.id}`}), due ${cycle.dueDate}`,
            },
            rejected.requestedBy ?? expense.createdBy
        );

        const now = new Date();
        await this.db.transaction(async tx => {
            // Link the replacement request to the same cycle; the rejected
            // request keeps its own fixed_expense_history_id link.
            await tx.update(paymentRequests).set({ source: "fixed_expense_history", sourceId: cycle.id }).where(eq(paymentRequests.id, newRequest.id));

            const updated = await tx
                .update(fixedExpensesHistory)
                .set({ status: "Maker Created", makerId: newRequest.id, approvedBy: actorId, updatedAt: now })
                .where(and(eq(fixedExpensesHistory.id, cycle.id), eq(fixedExpensesHistory.status, "Maker Rejected"), eq(fixedExpensesHistory.makerId, rejected.id)))
                .returning({ id: fixedExpensesHistory.id });

            if (updated.length === 0) {
                throw new BadRequestException("This maker request was already resubmitted or the cycle changed");
            }

            if (!newerCycle) {
                await tx.update(fixedExpenses).set({ makerId: newRequest.id, updatedAt: now }).where(eq(fixedExpenses.id, expense.id));
            }
        });

        return this.findById(id);
    }

    // ===================== MAKER REQUEST CRON =====================

    /** "Printing & Stationary" -> "printing_stationary" (matches maker-request category slugs). */
    private slugifyCategory(value: string): string {
        return value
            .trim()
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, "_")
            .replace(/^_+|_+$/g, "");
    }

    /**
     * Daily cron: for every fixed expense whose workflow status is "Awaited
     * Maker" and whose workflow row (`fixed_expenses_history`) is due within the
     * next 3 days (including today), create a maker request and store its id in
     * fixed_expenses.maker_id / fixed_expenses_history.maker_id. The history
     * status and maker id act as idempotency keys, so re-running the job never
     * duplicates requests.
     *
     * The due date, status and maker link are read from the history snapshot,
     * which is refreshed whenever the expense is edited.
     *
     * Concurrency is handled by the scheduler, which holds a Postgres advisory
     * lock for the duration of the run.
     */
    async createMakerRequestsForUpcomingDueDates(): Promise<{
        created: string[];
        failed: Array<{ id: number; error: string }>;
    }> {
        const candidates = await this.db
            .select({
                id: fixedExpenses.id,
                partyName: fixedExpenses.partyName,
                amount: fixedExpenses.amount,
                accountNumber: fixedExpenses.accountNumber,
                ifscCode: fixedExpenses.ifscCode,
                portalLink: fixedExpenses.portalLink,
                type: fixedExpenses.type,
                paymentMode: fixedExpenses.paymentMode,
                dueDate: fixedExpensesHistory.dueDate,
                historyId: fixedExpensesHistory.id,
                createdBy: fixedExpenses.createdBy,
            })
            .from(fixedExpenses)
            .innerJoin(fixedExpensesHistory, eq(fixedExpensesHistory.expenseId, fixedExpenses.id))
            .where(
                and(
                    eq(fixedExpensesHistory.status, "Awaited Maker"),
                    eq(fixedExpenses.deleteStatus, false),
                    isNull(fixedExpensesHistory.makerId),
                    currentHistoryJoin,
                    sql`${fixedExpensesHistory.dueDate} BETWEEN CURRENT_DATE AND CURRENT_DATE + 3`
                )
            )
            .orderBy(asc(fixedExpensesHistory.dueDate));

        const created: string[] = [];
        const failed: Array<{ id: number; error: string }> = [];

        for (const expense of candidates) {
            try {
                const makerRequest = await this.makerRequests.create(
                    {
                        partyName: expense.partyName,
                        accountNumber: expense.accountNumber ?? undefined,
                        ifsc: expense.ifscCode ?? undefined,
                        amount: expense.amount,
                        category: this.slugifyCategory(expense.type),
                        paymentMode: FIXED_EXPENSE_PAYMENT_MODE_TO_MR[expense.paymentMode] ?? "BANK_TRANSFER",
                        portalLink: expense.portalLink ?? undefined,
                        remark: `Auto-created from fixed expense #${expense.id}, due ${expense.dueDate}`,
                    },
                    expense.createdBy
                );

                await this.db.update(paymentRequests).set({ source: "fixed_expense_history", sourceId: expense.historyId }).where(eq(paymentRequests.id, makerRequest.id));

                await this.db.update(fixedExpenses).set({ makerId: makerRequest.id, updatedAt: new Date() }).where(eq(fixedExpenses.id, expense.id));
                await this.db
                    .update(fixedExpensesHistory)
                    .set({ status: "Maker Created", makerId: makerRequest.id, updatedAt: new Date() })
                    .where(and(eq(fixedExpensesHistory.expenseId, expense.id), currentHistoryForExpense(expense.id)));

                created.push(makerRequest.requestNo ?? `#${makerRequest.id}`);
            } catch (error) {
                failed.push({
                    id: expense.id,
                    error: error instanceof Error ? error.message : String(error),
                });
            }
        }

        return { created, failed };
    }

    // ===================== PAYMENT DONE ROLLOVER CRON =====================

    /** Adds `months` to an ISO date, clipping to the last day of the month. */
    private addMonths(isoDate: string, months: number): string {
        const [year, month, day] = isoDate.split("-").map(Number);
        const target = new Date(Date.UTC(year, month - 1 + months, 1));
        const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
        target.setUTCDate(Math.min(day, lastDay));
        return target.toISOString().slice(0, 10);
    }

    /** Next due date at or after today for the given payment frequency. */
    private nextDueDate(from: string, frequency: string): string {
        const months = FREQUENCY_MONTHS[frequency] ?? FREQUENCY_MONTHS.monthly;
        const today = new Date().toISOString().slice(0, 10);
        let next = this.addMonths(from, months);
        // If the paid cycle was overdue, keep stepping so the new cycle is never
        // created with a due date in the past.
        for (let i = 0; next < today && i < 120; i += 1) {
            next = this.addMonths(next, months);
        }
        return next;
    }

    /**
     * Cron (every 30 minutes): start the next cycle for every expense whose
     * current workflow row is "Maker Created", "Maker Done", "Maker Rejected"
     * or "Payment Done" AND whose due date has passed. Inserts a new history
     * row with the same snapshot, the next due date derived from
     * payment_frequency (stepping forward to at least today), and status
     * "Awaited Maker". The maker-request cron then picks the new row up and
     * creates its request.
     *
     * Earlier cycles stay in history with their original status and linked
     * maker request, so an unpaid cycle can still be completed later.
     * "Awaited Maker" is excluded because no maker request exists yet.
     *
     * Idempotent: after the insert the latest row is "Awaited Maker", so the
     * next run no longer sees the rolled row as current.
     */
    async rolloverPaidFixedExpenses(): Promise<{
        rolled: number[];
        failed: Array<{ id: number; error: string }>;
    }> {
        const completedRows = await this.db
            .select({
                expenseId: fixedExpensesHistory.expenseId,
                partyName: fixedExpensesHistory.partyName,
                amountType: fixedExpensesHistory.amountType,
                amount: fixedExpensesHistory.amount,
                paymentMode: fixedExpensesHistory.paymentMode,
                accountName: fixedExpensesHistory.accountName,
                accountNumber: fixedExpensesHistory.accountNumber,
                ifscCode: fixedExpensesHistory.ifscCode,
                portalLink: fixedExpensesHistory.portalLink,
                categoryId: fixedExpensesHistory.categoryId,
                dueDate: fixedExpensesHistory.dueDate,
                lastDate: fixedExpenses.lastDate,
                paymentFrequency: fixedExpensesHistory.paymentFrequency,
            })
            .from(fixedExpensesHistory)
            .innerJoin(fixedExpenses, eq(fixedExpenses.id, fixedExpensesHistory.expenseId))
            .where(
                and(
                    // Every cycle waits until its due date has passed before the
                    // next one opens, regardless of whether it was paid. Unfinished
                    // cycles roll too so missed payments do not block future cycles.
                    // "Awaited Maker" is excluded because no maker request exists
                    // yet; the maker-request cron still owns that row.
                    inArray(fixedExpensesHistory.status, [
                        "Maker Created",
                        "Maker Done",
                        "Maker Rejected",
                        "Payment Done",
                    ]),
                    sql`${fixedExpensesHistory.dueDate} < CURRENT_DATE`,
                    eq(fixedExpenses.deleteStatus, false),
                    currentHistoryJoin
                )
            );

        const rolled: number[] = [];
        const failed: Array<{ id: number; error: string }> = [];

        for (const row of completedRows) {
            try {
                const dueDate = this.nextDueDate(row.dueDate, row.paymentFrequency);

                // EMI expenses stop after their last date: do not create a new
                // cycle once the next due date would fall past it.
                if (row.lastDate && dueDate > row.lastDate) {
                    continue;
                }

                const now = new Date();

                await this.db.transaction(async tx => {
                    await tx.insert(fixedExpensesHistory).values({
                        expenseId: row.expenseId,
                        partyName: row.partyName,
                        amountType: row.amountType,
                        amount: row.amount,
                        paymentMode: row.paymentMode,
                        accountName: row.accountName,
                        accountNumber: row.accountNumber,
                        ifscCode: row.ifscCode,
                        portalLink: row.portalLink,
                        categoryId: row.categoryId,
                        dueDate,
                        paymentFrequency: row.paymentFrequency,
                        status: "Awaited Maker",
                        makerId: null,
                        updatedBy: null,
                        createdAt: now,
                        updatedAt: now,
                    });

                    // Keep the expense's own due date in step with the new cycle.
                    // maker_id keeps pointing at the completed request so payment
                    // history links stay intact until the next request is created.
                    await tx.update(fixedExpenses).set({ dueDate, updatedAt: now }).where(eq(fixedExpenses.id, row.expenseId));
                });

                rolled.push(row.expenseId);
            } catch (error) {
                failed.push({
                    id: row.expenseId,
                    error: error instanceof Error ? error.message : String(error),
                });
            }
        }

        return { rolled, failed };
    }
}
