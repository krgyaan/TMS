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
        unresolvedAssociations: PaymentAmounts;
    };
    alreadyRepresented: {
        imprestSettlementPayments: PaymentAmounts;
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

export function getImprestSettlementPayments(
    financials: ProjectOverviewFinancials | null | undefined,
): PaymentAmounts | null {
    return (
        financials?.paymentDone?.alreadyRepresented
            ?.imprestSettlementPayments ?? null
    );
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
