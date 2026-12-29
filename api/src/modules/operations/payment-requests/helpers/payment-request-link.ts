import type { PaymentRequestSource } from "@/db/schemas/operations/payment-requests.schema";
import { PAYMENT_REQUEST_SOURCES } from "@/db/schemas/operations/payment-requests.schema";

export interface PaymentRequestLink {
    source: PaymentRequestSource | null;
    sourceId: number | null;
}

function toId(value: unknown): number | null {
    if (value === undefined || value === null || value === "") return null;
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
}

function isPaymentRequestSource(value: unknown): value is PaymentRequestSource {
    return typeof value === "string" && (PAYMENT_REQUEST_SOURCES as readonly string[]).includes(value);
}

/**
 * Translates legacy PO/VWO/fixed-expense-history request fields into the generic
 * (source, source_id) link. Returns undefined when the body carries none of the
 * link fields so partial updates leave the existing link untouched.
 */
export function resolvePaymentRequestLinkFromBody(body: Record<string, unknown>): PaymentRequestLink | undefined {
    const has = (key: string): boolean => Object.prototype.hasOwnProperty.call(body, key) === true;
    const hasLinkField = ["source", "sourceId", "purchaseOrderId", "vendorWorkOrderId", "fixedExpenseHistoryId"].some(has);
    if (!hasLinkField) return undefined;

    if (has("source") || has("sourceId")) {
        const source = body.source;
        const sourceId = toId(body.sourceId);
        if (source === null && sourceId === null) return { source: null, sourceId: null };
        if (isPaymentRequestSource(source) && sourceId != null) {
            return { source, sourceId };
        }
    }

    const purchaseOrderId = toId(body.purchaseOrderId);
    if (purchaseOrderId != null) return { source: "po", sourceId: purchaseOrderId };

    const vendorWorkOrderId = toId(body.vendorWorkOrderId);
    if (vendorWorkOrderId != null) return { source: "vwo", sourceId: vendorWorkOrderId };

    const fixedExpenseHistoryId = toId(body.fixedExpenseHistoryId);
    if (fixedExpenseHistoryId != null) return { source: "fixed_expense_history", sourceId: fixedExpenseHistoryId };

    return { source: null, sourceId: null };
}

/** Restores the legacy per-source id fields on a payment-request response row. */
export function withLegacyPaymentRequestLinks<T extends { source?: string | null; sourceId?: number | null }>(row: T) {
    const source = row.source ?? null;
    const sourceId = row.sourceId ?? null;
    return {
        ...row,
        purchaseOrderId: source === "po" ? sourceId : null,
        vendorWorkOrderId: source === "vwo" ? sourceId : null,
        fixedExpenseHistoryId: source === "fixed_expense_history" ? sourceId : null,
    };
}

export function withLegacyPaymentRequestLinksList<T extends { source?: string | null; sourceId?: number | null }>(rows: T[]) {
    return rows.map(withLegacyPaymentRequestLinks);
}
