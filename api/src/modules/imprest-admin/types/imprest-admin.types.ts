import type { DbInstance } from "@/db";
import type { TallySyncLedgerStatus } from "@/db/schemas/integrations/tally-sync.schema";
import type { CategoryLedgerContext } from "@/modules/integrations/tally/ledgers/category-ledger-resolver";
import type { PreflightLedgerCheck, PreflightProblem } from "@/modules/integrations/tally/preflight/preflight.plan";
import type { TallyVoucherPostResult } from "@/modules/integrations/tally/posting/tally-voucher-posting.service";
import type { JournalEntry } from "@/modules/integrations/tally/xml/voucher-xml.builder";

/** A Drizzle db handle or an in-flight transaction handle. */
type Tx = Parameters<Parameters<DbInstance["transaction"]>[0]>[0];
export type DbOrTx = DbInstance | Tx;

export interface TallyLedgerInfo {
    id: number;
    name: string;
    parent: string | null;
    isActive: boolean;
}

export type VoucherLedgerReviewProof = string | { url: string; type?: string; name?: string };

export interface VoucherLedgerReviewItem {
    id: number;
    categoryId: number | null;
    category: string | null;
    projectId: number | null;
    projectName: string | null;
    projectCode: string | null;
    projectTeam: string | null;
    remark: string | null;
    invoiceProof: VoucherLedgerReviewProof[];
    amount: number;
    dateOfExpense: Date | null;
    context: CategoryLedgerContext;
    autoLedger: TallyLedgerInfo | null;
    overrideLedger: TallyLedgerInfo | null;
    finalLedger: TallyLedgerInfo | null;
    candidates: TallyLedgerInfo[];
    ledgerSource: "auto" | "manual";
    tallyLedgerId: number | null;
    blocked: boolean;
    problem: "BLOCKED" | "UNMAPPED" | "INACTIVE" | null;
    reviewedBy: number | null;
    reviewedAt: Date | null;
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
        validFrom: Date;
        validTo: Date;
        accountsSignedBy: string | null;
        accountsSignedAt: Date | null;
        accountsRemark: string | null;
        adminSignedBy: string | null;
        adminSignedAt: Date | null;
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

export interface VoucherJournalPreview {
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
    entries: JournalEntry[];
    totalDebitPaise: number;
    totalCreditPaise: number;
    balanced: boolean;
    postable: boolean;
    problems: PreflightProblem[];
    tallyEnabled: boolean;
    queueEnabled: boolean;
    optional: boolean;
    narration: string;
    reference: string;
    syncStatus: TallySyncLedgerStatus | null;
    tallyVoucherNumber: string | null;
    preflight: {
        ready: boolean;
        ledgers: PreflightLedgerCheck[];
    };
}

export interface TallyQueuedPostResult {
    voucherId: number;
    voucherCode: string;
    status: "queued";
    message: string;
    jobId: string | null;
}

export type TallyPostVoucherResponse = TallyVoucherPostResult | TallyQueuedPostResult;
