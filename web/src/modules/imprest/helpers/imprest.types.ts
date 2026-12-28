import type { PaginatedResult } from "@/types/api.types";
import type { InsurancePolicyRow } from "@/modules/insurance/helpers/insurance.types";

export interface ImprestProof {
    url: string;
    type: "image" | "file" | "pdf" | "doc" | string;
    name: string;
}

export interface ImprestRow {
    id: number;
    createdAt: string;
    updatedAt?: string;
    approvedDate?: string | null;
    userId: number;
    categoryId: number | null;
    categoryName: string | null;
    teamId: number | null;
    teamName: string | null;
    partyName: string | null;
    projectName: string | null;
    projectId: number | null,
    remark: string | null;
    ip?: string | null;
    dateOfExpense?: string | null;
    amount: number;
    strtotime?: number | null;
    approvalStatus: number;
    tallyStatus: number;
    proofStatus: number;
    status: number;
    accRemark: string | null;
    invoiceProof: ImprestProof[];
    insurancePolicyId: number | null;
    insurancePolicy?: InsurancePolicyRow | null;
}

export type UpdateImprestPayload = Partial<ImprestRow> & { insurance?: string | null };

export type ImprestVoucherRow = {
    id: number;
    voucherCode: string;
    beneficiaryName: string;
    beneficiaryId: string;
    amount: number;
    validFrom: string;
    validTo: string;
    year: number;
    week: number;
    adminApproval: boolean;
    accountantApproval: boolean;
    accountsRemark?: string | null;
    adminRemark?: string | null;
    createdAt: string;
};

export interface ImprestVoucherListResponse extends PaginatedResult<ImprestVoucherRow> {
    fyOptions: number[];
}

export type ImprestVoucherView = {
    voucher: {
        id: number;
        voucherCode: string;
        beneficiaryName: string;
        beneficiaryId: number;
        employeeName: string;
        teamName: string;
        amount: number;
        validFrom: string;
        validTo: string;
        approvalStatus: number;
        accountsSignedBy: string | null;
        accountsSignedAt: string | null;
        adminSignedBy: string | null;
        adminSignedAt: string | null;
        accountsRemark: string | null;
        adminRemark: string | null;
    };
    items: {
        id: number;
        categoryId: number;
        category: string;
        projectCode: string;
        projectName: string;
        remark: string;
        amount: number;
        dateOfExpense: string | null;
    }[];
};

export type VoucherLedgerContext = "default" | "project" | "business_development";

export interface VoucherLedgerInfo {
    id: number;
    name: string;
    parent: string | null;
    isActive: boolean;
}

export interface VoucherLedgerReviewItem {
    id: number;
    categoryId: number | null;
    category: string | null;
    projectId: number | null;
    projectName: string | null;
    projectCode: string | null;
    projectTeam: string | null;
    remark: string | null;
    invoiceProof: (string | ImprestProof)[];
    amount: number;
    dateOfExpense: string | null;
    context: VoucherLedgerContext;
    autoLedger: VoucherLedgerInfo | null;
    overrideLedger: VoucherLedgerInfo | null;
    finalLedger: VoucherLedgerInfo | null;
    candidates: VoucherLedgerInfo[];
    ledgerSource: "auto" | "manual";
    tallyLedgerId: number | null;
    blocked: boolean;
    problem: "BLOCKED" | "UNMAPPED" | "INACTIVE" | null;
    reviewedBy: number | null;
    reviewedAt: string | null;
    ledgerNote: string | null;
}

export interface VoucherLedgerReview {
    voucher: {
        id: number;
        voucherCode: string;
        beneficiaryId: number;
        beneficiaryName: string | null;
        employeeName: string | null;
        teamName: string | null;
        amount: number;
        validFrom: string;
        validTo: string;
        accountsSignedBy: string | null;
        accountsSignedAt: string | null;
        accountsRemark: string | null;
        adminSignedBy: string | null;
        adminSignedAt: string | null;
        adminRemark: string | null;
    };
    items: VoucherLedgerReviewItem[];
    editable: boolean;
    lockReason: string | null;
    summary: {
        total: number;
        auto: number;
        manual: number;
        blocked: number;
        unmapped: number;
        inactive: number;
    };
}

export interface VoucherLedgerSaveEntry {
    imprestId: number;
    ledgerId: number | null;
    note?: string | null;
}

export type TallyJournalSide = "debit" | "credit";

export interface TallyJournalCostCentre {
    name: string;
    amountPaise: number;
}

export interface TallyJournalEntry {
    ledger: string;
    side: TallyJournalSide;
    amountPaise: number;
    costCentres: TallyJournalCostCentre[];
}

export interface TallyJournalPreview {
    voucher: {
        id: number;
        voucherCode: string;
        voucherDate: string | null;
        employeeId: number | null;
        employeeName: string | null;
        validFrom: string | null;
        validTo: string | null;
        creditLedger: string | null;
    };
    entries: TallyJournalEntry[];
    totalDebitPaise: number;
    totalCreditPaise: number;
    balanced: boolean;
    postable: boolean;
    problems: { code: string; message: string; imprestId?: number }[];
    tallyEnabled: boolean;
    queueEnabled: boolean;
    optional: boolean;
    narration: string;
    reference: string;
    syncStatus: "pending" | "queued" | "processing" | "posted" | "posted_optional" | "failed" | "unknown_outcome" | null;
    tallyVoucherNumber: string | null;
    preflight: {
        ready: boolean;
        ledgers: { name: string; status: "ok" | "missing" | "inactive" }[];
    };
}

export interface TallyVoucherPostResult {
    voucherId: number;
    voucherCode: string;
    status: "queued" | "posted" | "posted_optional" | "skipped" | "refused" | "blocked" | "failed" | "unknown_outcome";
    message: string;
    jobId?: string | null;
    problems?: { code: string; message: string; imprestId?: number }[];
    tallyVoucherNumber?: string | null;
    tallyVoucherGuid?: string | null;
    errorCode?: string | null;
}

export interface TallyLedgerSyncResult {
    inserted: number;
    updated: number;
    reactivated: number;
    deactivated: number;
    conflicts: { name: string; reason: string }[];
}

export interface TallyReconcileResult {
    voucherId: number;
    voucherCode: string | null;
    status: "posted" | "posted_optional" | "failed" | "skipped";
    message: string;
    tallyVoucherNumber?: string | null;
    tallyVoucherGuid?: string | null;
}

export interface LedgerOption {
    id: number;
    name: string;
    parent: string | null;
}

export interface LedgerOptionsPage {
    data: LedgerOption[];
    total: number;
    page: number;
    limit: number;
}

export interface EmployeeImprestDashboardSummaryDto {
    userName: string;
    amountSpent: number;
    amountApproved: number;
    amountReceived: number;
    amountLeft: number;
}

export interface EmployeeImprestDashboard {
    summary: EmployeeImprestDashboardSummaryDto;

    imprests: PaginatedResult<ImprestRow>;
}

export interface EmployeeImprestTransactionRow {
    id: number;
    userId: number;
    txnDate: string;
    teamMemberName: string | null;
    projectName: string | null;
    amount: number;
    createdAt: string;
    updatedAt: string;
    categoryName: string | null;
}

export interface ImprestPaymentHistoryRow {
    id: number;
    userId: number;
    teamMemberName: string;
    date: string; // ISO date
    amount: number;
    projectName: string | null;
}

export type ProofItem = {
    type: "image" | "pdf" | "file";
    url: string;
    name: string;
};
