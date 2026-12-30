export type CreditCardExpenseType = "PROJECT_EXPENSE" | "VOUCHER_PURCHASE";

export interface CreditCardRow {
    id: number;
    name: string;
    last4: string;
    isActive: boolean;
    createdAt: string;
}

export interface CreditCardExpenseRow {
    id: number;
    creditCardId: number;
    creditCardName: string;
    creditCardLast4: string;
    expenseType: CreditCardExpenseType;
    expenseDate: string;
    amount: number;
    projectId: number | null;
    projectCode: string | null;
    projectName: string | null;
    invoiceFile: string | null;
    remarks: string | null;
    voucherId: number | null;
    voucherName: string | null;
    voucherRemainingBalance: number | null;
    createdBy: number | null;
    createdByName: string | null;
    createdAt: string;
}

export interface CreditCardVoucherRow {
    id: number;
    sourceExpenseId: number;
    voucherName: string;
    purchaseAmount: number;
    remainingBalance: number;
    usedAmount: number;
    purchaseDate: string | null;
    creditCardId: number | null;
    creditCardName: string | null;
    creditCardLast4: string | null;
    usageCount: number;
    createdAt: string;
}

export interface CreditCardVoucherUsageRow {
    id: number;
    voucherId: number;
    voucherName: string;
    usageDate: string;
    amountUsed: number;
    projectId: number;
    projectCode: string | null;
    projectName: string | null;
    invoiceFile: string;
    remarks: string | null;
    createdBy: number | null;
    createdByName: string | null;
    createdAt: string;
}

export interface CardSpendReportRow {
    creditCardId: number;
    creditCardName: string;
    creditCardLast4: string;
    projectExpenseTotal: number;
    voucherPurchaseTotal: number;
    totalCardSpend: number;
    transactionCount: number;
}

export interface CardSpendReportResult {
    data: CardSpendReportRow[];
    summary: {
        totalProjectExpenses: number;
        totalVoucherPurchases: number;
        totalCardSpend: number;
    };
}

export interface ProjectCostReportRow {
    projectId: number;
    projectCode: string | null;
    projectName: string | null;
    directCardExpenseTotal: number;
    voucherUsageTotal: number;
    totalProjectCost: number;
    directExpenseCount: number;
    voucherUsageCount: number;
}

export interface ProjectCostReportResult {
    data: ProjectCostReportRow[];
    summary: {
        totalDirectCardExpenses: number;
        totalVoucherUsages: number;
        totalProjectCost: number;
    };
}

export interface CreateCreditCardPayload {
    name: string;
    last4: string;
}

export interface CreateCreditCardExpensePayload {
    creditCardId: number;
    expenseType: CreditCardExpenseType;
    expenseDate: string;
    amount: number;
    projectId?: number | null;
    invoiceFile?: string | null;
    voucherName?: string | null;
    remarks?: string | null;
}

export interface CreateVoucherUsagePayload {
    voucherId: number;
    usageDate: string;
    amountUsed: number;
    projectId: number;
    invoiceFile: string;
    remarks?: string | null;
}

export interface UpdateCreditCardExpensePayload {
    creditCardId?: number;
    expenseDate?: string;
    amount?: number;
    projectId?: number | null;
    invoiceFile?: string | null;
    voucherName?: string;
    remarks?: string | null;
}

export interface UpdateVoucherUsagePayload {
    usageDate?: string;
    amountUsed?: number;
    projectId?: number;
    invoiceFile?: string;
    remarks?: string | null;
}

export interface CreditCardExpenseListParams {
    page?: number;
    limit?: number;
    expenseType?: CreditCardExpenseType;
    creditCardId?: number;
    projectId?: number;
    search?: string;
}

export interface VoucherUsageListParams {
    page?: number;
    limit?: number;
    voucherId?: number;
    projectId?: number;
    search?: string;
}
