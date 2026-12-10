import { round2 } from "@/utils/money";

import {
    formatProjectAmount,
    toFiniteAmount,
    UNAVAILABLE_AMOUNT,
} from "./overviewDisplay";

/**
 * Sums financial values only when every input is a valid amount.
 *
 * Returns `null` when any input is missing or invalid so callers keep rendering
 * the existing "unavailable" marker instead of silently substituting zero.
 */
export function sumAvailableAmounts(values: readonly unknown[]): number | null {
    if (values.length === 0) return null;

    let total = 0;
    for (const value of values) {
        const numeric = toFiniteAmount(value);
        if (numeric === null) return null;
        total += numeric;
    }

    return round2(total);
}

/**
 * Project-level approved procurement total built from the two existing
 * GST-inclusive overview aggregates (`poRaised` + `woRaised`).
 *
 * The total is unavailable unless both aggregates are valid amounts.
 */
export function approvedProcurementTotal(
    poRaised: unknown,
    woRaised: unknown,
): number | null {
    return sumAvailableAmounts([poRaised, woRaised]);
}

/* ── Phase 2: category-wise approved procurement contract ── */

export const PROCUREMENT_CATEGORY_KEYS = [
    "supply",
    "service",
    "freight",
    "admin",
    "buybackSale",
    "uncategorised",
] as const;

export type ProcurementCategoryKey = (typeof PROCUREMENT_CATEGORY_KEYS)[number];

/** Amounts are decimal strings from the API; `null` means unavailable. */
export interface ProcurementAmounts {
    preGst: string | null;
    gst: string | null;
    total: string | null;
}

export interface ProcurementCategoryAmounts extends ProcurementAmounts {
    approvedOrderCount: number;
}

export interface ApprovedProcurementBreakdown {
    byCategory: Partial<
        Record<ProcurementCategoryKey, ProcurementCategoryAmounts>
    >;
    totals: ProcurementAmounts;
}

export interface ProjectOverviewFinancials {
    approvedProcurement: ApprovedProcurementBreakdown;
    paymentDone?: PaymentDoneBreakdown;
    invoiceReceived?: InvoiceReceivedBreakdown;
    plannedGp?: PlannedGpBreakdown;
}

/* ── Phase 3: Payment Done contract ── */

export const PAYMENT_DONE_CATEGORY_KEYS = [
    "supply",
    "service",
    "freight",
    "admin",
    "buybackSale",
    "gemCharges",
    "uncategorised",
] as const;

export type PaymentDoneCategoryKey = (typeof PAYMENT_DONE_CATEGORY_KEYS)[number];

export interface PaymentAmounts {
    amount: string | null;
    paymentRequestCount: number;
}

export interface PaymentDoneBreakdown {
    byCategory: Partial<Record<PaymentDoneCategoryKey, PaymentAmounts>>;
    approvedImprests: {
        amount: string | null;
        approvedImprestCount: number;
    };
    totals: {
        includedPaymentRequests: string | null;
        approvedImprests: string | null;
        amount: string | null;
    };
    excluded: {
        nonOrderPayments: PaymentAmounts;
        imprestRelatedPayments: PaymentAmounts;
        unresolvedAssociations: PaymentAmounts;
    };
}

export function getPaymentAmounts(
    financials: ProjectOverviewFinancials | null | undefined,
    category: PaymentDoneCategoryKey,
): PaymentAmounts | null {
    return financials?.paymentDone?.byCategory?.[category] ?? null;
}

export function getPaymentTotals(
    financials: ProjectOverviewFinancials | null | undefined,
): PaymentDoneBreakdown["totals"] | null {
    return financials?.paymentDone?.totals ?? null;
}

export function getApprovedImprestAmounts(
    financials: ProjectOverviewFinancials | null | undefined,
): PaymentDoneBreakdown["approvedImprests"] | null {
    return financials?.paymentDone?.approvedImprests ?? null;
}

export function getExcludedNonOrderPayments(
    financials: ProjectOverviewFinancials | null | undefined,
): PaymentAmounts | null {
    return financials?.paymentDone?.excluded?.nonOrderPayments ?? null;
}

export function getUnresolvedAssociations(
    financials: ProjectOverviewFinancials | null | undefined,
): PaymentAmounts | null {
    return financials?.paymentDone?.excluded?.unresolvedAssociations ?? null;
}

export function getImprestRelatedPayments(
    financials: ProjectOverviewFinancials | null | undefined,
): PaymentAmounts | null {
    return financials?.paymentDone?.excluded?.imprestRelatedPayments ?? null;
}

/** Payment Done is a single amount per cell; it has no GST subline. */
export function formatPaymentAmount(
    amounts: PaymentAmounts | null | undefined,
): string {
    if (!amounts) return UNAVAILABLE_AMOUNT;
    return formatProjectAmount(amounts.amount);
}

export function getPaymentTotalAmount(
    financials: ProjectOverviewFinancials | null | undefined,
): string {
    const totals = getPaymentTotals(financials);
    if (!totals) return UNAVAILABLE_AMOUNT;
    return formatProjectAmount(totals.amount);
}

export function hasUncategorisedPayments(
    financials: ProjectOverviewFinancials | null | undefined,
): boolean {
    const count =
        financials?.paymentDone?.byCategory?.uncategorised
            ?.paymentRequestCount ?? 0;

    return count > 0;
}

export function hasApprovedImprests(
    financials: ProjectOverviewFinancials | null | undefined,
): boolean {
    const count =
        financials?.paymentDone?.approvedImprests?.approvedImprestCount ?? 0;

    return count > 0;
}

/* ── Phase 4: Invoice Received contract ── */

export const INVOICE_CATEGORY_KEYS = [
    "supply",
    "service",
    "freight",
    "admin",
    "buybackSale",
    "uncategorised",
] as const;

export type InvoiceCategoryKey = (typeof INVOICE_CATEGORY_KEYS)[number];

export interface InvoiceAmounts {
    preGst: string | null;
    gst: string | null;
    total: string | null;
    invoiceCount: number;
}

export interface InvoiceReceivedBreakdown {
    byCategory: Partial<Record<InvoiceCategoryKey, InvoiceAmounts>>;
    employeeImprestInvoices:
        | { availability: "available"; amounts: InvoiceAmounts }
        | { availability: "unavailable"; amounts: null };
    totals: InvoiceAmounts;
    excluded: {
        unresolvedAssociations: InvoiceAmounts;
    };
}

export function getInvoiceAmounts(
    financials: ProjectOverviewFinancials | null | undefined,
    category: InvoiceCategoryKey,
): InvoiceAmounts | null {
    return financials?.invoiceReceived?.byCategory?.[category] ?? null;
}

export function getInvoiceTotals(
    financials: ProjectOverviewFinancials | null | undefined,
): InvoiceAmounts | null {
    return financials?.invoiceReceived?.totals ?? null;
}

export function getExcludedInvoiceAmounts(
    financials: ProjectOverviewFinancials | null | undefined,
): InvoiceAmounts | null {
    return (
        financials?.invoiceReceived?.excluded?.unresolvedAssociations ?? null
    );
}

export function getEmployeeImprestInvoiceAmounts(
    financials: ProjectOverviewFinancials | null | undefined,
): InvoiceAmounts | null {
    const imprestInvoices = financials?.invoiceReceived?.employeeImprestInvoices;
    return imprestInvoices?.availability === "available"
        ? imprestInvoices.amounts
        : null;
}

export function hasUncategorisedInvoices(
    financials: ProjectOverviewFinancials | null | undefined,
): boolean {
    const count =
        financials?.invoiceReceived?.byCategory?.uncategorised?.invoiceCount ??
        0;

    return count > 0;
}

/* ── Phase 5: Planned GP contract ── */

export type PlannedGpSource =
    | "approvedCostingSheet"
    | "woBasicDetails"
    | "unavailable";

export type PlannedGpFallbackReason =
    | "multipleApprovedCostingDetails"
    | "noApprovedCostingDetails"
    | "noLinkedTender"
    | null;

export type PlannedGpUnavailableReason =
    | "missingWoBasicDetails"
    | "ambiguousWoAssociation"
    | "missingWoMargin"
    | null;

export interface PlannedGpBreakdown {
    source: PlannedGpSource;
    amount: string | null;
    marginPercentage: string | null;
    revenueBase: string | null;
    approvedCostingDetailCount: number;
    fallbackReason: PlannedGpFallbackReason;
    unavailableReason: PlannedGpUnavailableReason;
}

export function getPlannedGp(
    financials: ProjectOverviewFinancials | null | undefined,
): PlannedGpBreakdown | null {
    return financials?.plannedGp ?? null;
}

/** Display-only rounding; the backend amount already used the full margin. */
export function formatPlannedGpPercentage(
    value: string | null | undefined,
): string {
    if (value === null || value === undefined || value.trim() === "") {
        return UNAVAILABLE_AMOUNT;
    }

    const numeric = Number(value);
    if (!Number.isFinite(numeric)) return UNAVAILABLE_AMOUNT;

    return `${numeric.toFixed(2)}%`;
}

const FALLBACK_REASON_LABELS: Record<string, string> = {
    multipleApprovedCostingDetails: "multiple approved costing details",
    noApprovedCostingDetails: "no approved costing details",
    noLinkedTender: "no linked tender",
};

const UNAVAILABLE_REASON_LABELS: Record<string, string> = {
    missingWoBasicDetails: "WO Basic Details unavailable",
    ambiguousWoAssociation: "ambiguous WO association",
    missingWoMargin: "stored WO margin unavailable",
};

export function getPlannedGpSourceLabel(
    plannedGp: PlannedGpBreakdown | null | undefined,
): string {
    if (!plannedGp) return UNAVAILABLE_AMOUNT;

    if (plannedGp.source === "approvedCostingSheet") {
        return "Approved costing sheet";
    }

    if (plannedGp.source === "woBasicDetails") {
        const reason = plannedGp.fallbackReason
            ? FALLBACK_REASON_LABELS[plannedGp.fallbackReason]
            : null;
        return reason ? `WO Basic Details — ${reason}` : "WO Basic Details";
    }

    const reason = plannedGp.unavailableReason
        ? UNAVAILABLE_REASON_LABELS[plannedGp.unavailableReason]
        : null;
    return reason ? `Unavailable — ${reason}` : "Unavailable";
}

export function getProcurementAmounts(
    financials: ProjectOverviewFinancials | null | undefined,
    category: ProcurementCategoryKey,
): ProcurementAmounts | null {
    return financials?.approvedProcurement?.byCategory?.[category] ?? null;
}

export function getProcurementTotals(
    financials: ProjectOverviewFinancials | null | undefined,
): ProcurementAmounts | null {
    return financials?.approvedProcurement?.totals ?? null;
}

/**
 * The Uncategorised row only exists when the API reports at least one approved
 * order without a recognised category — including orders whose money is zero.
 */
export function hasUncategorisedOrders(
    financials: ProjectOverviewFinancials | null | undefined,
): boolean {
    const count =
        financials?.approvedProcurement?.byCategory?.uncategorised
            ?.approvedOrderCount ?? 0;

    return count > 0;
}

/**
 * Primary procurement value: pre-GST only. Never falls back to the
 * GST-inclusive total, so a missing pre-GST amount stays visibly unavailable.
 */
export function formatProcurementPrimary(
    amounts: ProcurementAmounts | null | undefined,
): string {
    if (!amounts) return UNAVAILABLE_AMOUNT;
    return formatProjectAmount(amounts.preGst);
}

/** Secondary GST line. `null` means the whole financial block is unavailable. */
export function formatProcurementGst(
    amounts: ProcurementAmounts | null | undefined,
): string | null {
    if (!amounts) return null;
    return formatProjectAmount(amounts.gst);
}
