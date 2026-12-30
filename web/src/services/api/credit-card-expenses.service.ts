import { BaseApiService } from "./base.service";
import type { PaginatedResult } from "@/types/api.types";
import type {
    CardSpendReportResult,
    CreateCreditCardExpensePayload,
    CreateCreditCardPayload,
    CreateVoucherUsagePayload,
    CreditCardExpenseListParams,
    CreditCardExpenseRow,
    CreditCardRow,
    CreditCardVoucherRow,
    CreditCardVoucherUsageRow,
    ProjectCostReportResult,
    VoucherUsageListParams,
} from "@/modules/accounts/credit-card-expenses/helpers/creditCardExpenses.types";

class CreditCardExpensesApiService extends BaseApiService {
    constructor() {
        super("/accounts/credit-card-expenses");
    }

    async listCards(): Promise<CreditCardRow[]> {
        return this.get<CreditCardRow[]>("/cards");
    }

    async createCard(payload: CreateCreditCardPayload): Promise<CreditCardRow> {
        return this.post<CreditCardRow>("/cards", payload);
    }

    async listExpenses(params?: CreditCardExpenseListParams): Promise<PaginatedResult<CreditCardExpenseRow>> {
        const search = new URLSearchParams();
        if (params?.page) search.set("page", String(params.page));
        if (params?.limit) search.set("limit", String(params.limit));
        if (params?.expenseType) search.set("expenseType", params.expenseType);
        if (params?.creditCardId) search.set("creditCardId", String(params.creditCardId));
        if (params?.projectId) search.set("projectId", String(params.projectId));
        if (params?.search) search.set("search", params.search);
        const qs = search.toString();
        return this.get<PaginatedResult<CreditCardExpenseRow>>(`/expenses${qs ? `?${qs}` : ""}`);
    }

    async createExpense(payload: CreateCreditCardExpensePayload) {
        return this.post<{ id: number; voucher?: { id: number; voucherName: string; remainingBalance: number } | null }>("/expenses", payload);
    }

    async listVouchers(availableOnly = false): Promise<CreditCardVoucherRow[]> {
        const qs = availableOnly ? "?availableOnly=true" : "";
        return this.get<CreditCardVoucherRow[]>(`/vouchers${qs}`);
    }

    async listVoucherUsages(params?: VoucherUsageListParams): Promise<PaginatedResult<CreditCardVoucherUsageRow>> {
        const search = new URLSearchParams();
        if (params?.page) search.set("page", String(params.page));
        if (params?.limit) search.set("limit", String(params.limit));
        if (params?.voucherId) search.set("voucherId", String(params.voucherId));
        if (params?.projectId) search.set("projectId", String(params.projectId));
        if (params?.search) search.set("search", params.search);
        const qs = search.toString();
        return this.get<PaginatedResult<CreditCardVoucherUsageRow>>(`/voucher-usages${qs ? `?${qs}` : ""}`);
    }

    async useVoucher(payload: CreateVoucherUsagePayload) {
        return this.post<{ id: number; voucherId: number; voucherName: string; amountUsed: number; remainingBalance: number }>(
            "/voucher-usages",
            payload,
        );
    }

    async getCardSpendReport(): Promise<CardSpendReportResult> {
        return this.get<CardSpendReportResult>("/reports/card-spend");
    }

    async getProjectCostReport(): Promise<ProjectCostReportResult> {
        return this.get<ProjectCostReportResult>("/reports/project-cost");
    }
}

export const creditCardExpensesService = new CreditCardExpensesApiService();
