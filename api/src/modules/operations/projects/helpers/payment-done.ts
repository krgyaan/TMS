import type { DbInstance } from "@/db";
import { sql } from "drizzle-orm";

import { addDecimalAmounts, normaliseProcurementCategory } from "./procurement-category";

/**
 * Payment Done reporting categories. `gemCharges` and `employeeImprests` are
 * reporting-only categories; they are not procurement categories.
 */
export const PAYMENT_DONE_CATEGORY_KEYS = ["supply", "service", "freight", "admin", "buybackSale", "gemCharges", "uncategorised"] as const;

export type PaymentDoneCategoryKey = (typeof PAYMENT_DONE_CATEGORY_KEYS)[number];

export interface PaymentAmounts {
    amount: string | null;
    paymentRequestCount: number;
}

export interface ApprovedImprestAmounts {
    amount: string | null;
    approvedImprestCount: number;
}

export interface PaymentDoneBreakdown {
    byCategory: Record<PaymentDoneCategoryKey, PaymentAmounts>;
    approvedImprests: ApprovedImprestAmounts;
    totals: {
        includedPaymentRequests: string | null;
        approvedImprests: string | null;
        amount: string | null;
    };
    excluded: {
        nonOrderPayments: PaymentAmounts;
        /** Completed imprest-type payments with no verified settlement link. */
        imprestRelatedPayments: PaymentAmounts;
        unresolvedAssociations: PaymentAmounts;
    };
}

export type PaymentBucket = "order" | "gem" | "imprestRelated" | "nonOrder" | "unresolved";

export interface PaymentClassificationRow {
    bucket: PaymentBucket;
    category: string | null;
    amount: string;
    paymentRequestCount: number;
    missingAmounts: number;
}

export interface ImprestAggregateRow {
    amount: string;
    approvedImprestCount: number;
    missingAmounts: number;
}

function emptyPaymentAmounts(): PaymentAmounts {
    return { amount: "0.00", paymentRequestCount: 0 };
}

function emptyPaymentBreakdown(): PaymentDoneBreakdown {
    const byCategory = PAYMENT_DONE_CATEGORY_KEYS.reduce(
        (accumulator, key) => {
            accumulator[key] = emptyPaymentAmounts();
            return accumulator;
        },
        {} as Record<PaymentDoneCategoryKey, PaymentAmounts>
    );

    return {
        byCategory,
        approvedImprests: { amount: "0.00", approvedImprestCount: 0 },
        totals: {
            includedPaymentRequests: "0.00",
            approvedImprests: "0.00",
            amount: "0.00",
        },
        excluded: {
            nonOrderPayments: emptyPaymentAmounts(),
            imprestRelatedPayments: emptyPaymentAmounts(),
            unresolvedAssociations: emptyPaymentAmounts(),
        },
    };
}

function mergeRowAmount(target: PaymentAmounts, row: PaymentClassificationRow) {
    target.paymentRequestCount += row.paymentRequestCount;

    if (target.amount === null || row.missingAmounts > 0) {
        target.amount = null;
        return;
    }

    target.amount = addDecimalAmounts([target.amount, row.amount]);
}

function mapCategoryToPaymentKey(category: string | null): PaymentDoneCategoryKey {
    // Reuses the Phase 2 normalisation so payment and procurement can never
    // disagree about what "Supply", "Buyback/Sale" or an unknown value means.
    return normaliseProcurementCategory(category);
}

/**
 * Builds the Payment Done breakdown from already-grouped SQL rows.
 * Every row must represent exactly one classification bucket, so a payment
 * request can never be counted in two places.
 */
export function buildPaymentDoneBreakdown(rows: readonly PaymentClassificationRow[], imprest: ImprestAggregateRow): PaymentDoneBreakdown {
    const breakdown = emptyPaymentBreakdown();

    for (const row of rows) {
        switch (row.bucket) {
            case "order":
                mergeRowAmount(breakdown.byCategory[mapCategoryToPaymentKey(row.category)], row);
                break;
            case "gem":
                mergeRowAmount(breakdown.byCategory.gemCharges, row);
                break;
            case "imprestRelated":
                mergeRowAmount(breakdown.excluded.imprestRelatedPayments, row);
                break;
            case "nonOrder":
                mergeRowAmount(breakdown.excluded.nonOrderPayments, row);
                break;
            case "unresolved":
                mergeRowAmount(breakdown.excluded.unresolvedAssociations, row);
                break;
        }
    }

    breakdown.approvedImprests = {
        amount: imprest.missingAmounts > 0 ? null : addDecimalAmounts([imprest.amount]),
        approvedImprestCount: imprest.approvedImprestCount,
    };

    const includedCategoryKeys: PaymentDoneCategoryKey[] = ["supply", "service", "freight", "admin", "buybackSale", "gemCharges", "uncategorised"];

    const categoryAmounts = includedCategoryKeys.map(key => breakdown.byCategory[key].amount);

    breakdown.totals.includedPaymentRequests = categoryAmounts.some(amount => amount === null) ? null : addDecimalAmounts(categoryAmounts as string[]);

    breakdown.totals.approvedImprests = breakdown.approvedImprests.amount;

    breakdown.totals.amount =
        breakdown.totals.includedPaymentRequests === null || breakdown.totals.approvedImprests === null
            ? null
            : addDecimalAmounts([breakdown.totals.includedPaymentRequests, breakdown.totals.approvedImprests]);

    return breakdown;
}

interface PaymentClassificationQueryRow {
    bucket: string;
    category: string | null;
    amount: string;
    payment_request_count: number | string;
    missing_amounts: number | string;
}

interface ImprestAggregateQueryRow {
    amount: string;
    approved_imprest_count: number | string;
    missing_amounts: number | string;
}

/**
 * Category-wise completed payment aggregation.
 *
 * Each completed payment request is classified exactly once:
 * order category, GeM, employee-imprest (excluded from the total), non-order
 * (disclosed) or unresolved (disclosed). Classification happens in SQL so no
 * payment row is multiplied by joins and no per-payment query is needed.
 */
export async function getPaymentDoneBreakdown(db: DbInstance, projectId: number): Promise<PaymentDoneBreakdown> {
    const paymentResult = await db.execute(sql`
        WITH pr AS (
            SELECT id,
                   amount,
                   lower(btrim(payment_against)) AS payment_against,
                   purchase_order_id,
                   vendor_work_order_id,
                   purchase_invoice_id
            FROM project_payment_requests
            WHERE project_id = ${projectId}
              AND status = 'payment_done'
        ),
        links AS (
            SELECT pr.id,
                   pr.amount,
                   pr.payment_against,
                   pr.purchase_order_id,
                   pr.vendor_work_order_id,
                   pr.purchase_invoice_id,
                   po.id AS direct_po_id,
                   po.category AS direct_po_category,
                   po.project_id AS direct_po_project,
                   vwo.id AS direct_vwo_id,
                   vwo.category AS direct_vwo_category,
                   vwo.project_id AS direct_vwo_project,
                   inv.id AS invoice_id,
                   inv.project_id AS invoice_project,
                   inv.purchase_order_id AS invoice_po_id,
                   inv.vendor_work_order_id AS invoice_vwo_id,
                   inv_po.id AS invoice_po_resolved_id,
                   inv_po.category AS invoice_po_category,
                   inv_po.project_id AS invoice_po_project,
                   inv_vwo.id AS invoice_vwo_resolved_id,
                   inv_vwo.category AS invoice_vwo_category,
                   inv_vwo.project_id AS invoice_vwo_project
            FROM pr
            LEFT JOIN purchase_orders po ON po.id = pr.purchase_order_id
            LEFT JOIN vendor_work_orders vwo ON vwo.id = pr.vendor_work_order_id
            LEFT JOIN project_purchase_invoices inv ON inv.id = pr.purchase_invoice_id
            LEFT JOIN purchase_orders inv_po ON inv_po.id = inv.purchase_order_id
            LEFT JOIN vendor_work_orders inv_vwo ON inv_vwo.id = inv.vendor_work_order_id
        ),
        classified AS (
            SELECT links.*,
                   CASE
                       WHEN payment_against = 'gem_charges'
                            AND (purchase_order_id IS NOT NULL OR vendor_work_order_id IS NOT NULL OR purchase_invoice_id IS NOT NULL)
                           THEN 'unresolved'
                       WHEN payment_against = 'gem_charges'
                           THEN 'gem'
                       WHEN payment_against = 'imprest'
                            AND (purchase_order_id IS NOT NULL OR vendor_work_order_id IS NOT NULL OR purchase_invoice_id IS NOT NULL)
                           THEN 'unresolved'
                       WHEN payment_against = 'imprest'
                           THEN 'imprestRelated'
                       WHEN (purchase_order_id IS NOT NULL OR vendor_work_order_id IS NOT NULL OR purchase_invoice_id IS NOT NULL)
                            AND (
                                (purchase_order_id IS NOT NULL AND vendor_work_order_id IS NOT NULL)
                                OR (purchase_order_id IS NOT NULL AND direct_po_id IS NULL)
                                OR (vendor_work_order_id IS NOT NULL AND direct_vwo_id IS NULL)
                                OR (purchase_invoice_id IS NOT NULL AND invoice_id IS NULL)
                                OR (invoice_id IS NOT NULL AND invoice_po_id IS NULL AND invoice_vwo_id IS NULL)
                                OR (invoice_po_id IS NOT NULL AND invoice_po_resolved_id IS NULL)
                                OR (invoice_vwo_id IS NOT NULL AND invoice_vwo_resolved_id IS NULL)
                                OR (invoice_id IS NOT NULL AND invoice_po_id IS NOT NULL AND invoice_vwo_id IS NOT NULL)
                                OR (direct_po_id IS NOT NULL AND direct_po_project <> ${projectId})
                                OR (direct_vwo_id IS NOT NULL AND direct_vwo_project <> ${projectId})
                                OR (invoice_id IS NOT NULL AND invoice_project <> ${projectId})
                                OR (invoice_po_resolved_id IS NOT NULL AND invoice_po_project <> ${projectId})
                                OR (invoice_vwo_resolved_id IS NOT NULL AND invoice_vwo_project <> ${projectId})
                                OR (direct_po_id IS NOT NULL AND invoice_po_id IS NOT NULL AND direct_po_id <> invoice_po_id)
                                OR (direct_vwo_id IS NOT NULL AND invoice_vwo_id IS NOT NULL AND direct_vwo_id <> invoice_vwo_id)
                                OR (direct_po_id IS NOT NULL AND invoice_vwo_id IS NOT NULL)
                                OR (direct_vwo_id IS NOT NULL AND invoice_po_id IS NOT NULL)
                            )
                           THEN 'unresolved'
                       WHEN direct_po_id IS NOT NULL
                            OR direct_vwo_id IS NOT NULL
                            OR invoice_po_resolved_id IS NOT NULL
                            OR invoice_vwo_resolved_id IS NOT NULL
                           THEN 'order'
                       ELSE 'nonOrder'
                   END AS bucket,
                   COALESCE(
                       direct_po_category,
                       direct_vwo_category,
                       invoice_po_category,
                       invoice_vwo_category
                   ) AS category
            FROM links
        )
        SELECT bucket,
               category,
               COALESCE(SUM(amount::numeric), 0)::text AS amount,
               COUNT(*)::int AS payment_request_count,
               COUNT(*) FILTER (WHERE amount IS NULL)::int AS missing_amounts
        FROM classified
        GROUP BY bucket, category
    `);

    const imprestResult = await db.execute(sql`
        SELECT COALESCE(SUM(amount::numeric), 0)::text AS amount,
               COUNT(*)::int AS approved_imprest_count,
               COUNT(*) FILTER (WHERE amount IS NULL)::int AS missing_amounts
        FROM employee_imprests
        WHERE project_id = ${projectId}
          AND approval_status = 1
    `);

    const paymentRows = (paymentResult.rows ?? []) as unknown as PaymentClassificationQueryRow[];
    const imprestRows = (imprestResult.rows ?? []) as unknown as ImprestAggregateQueryRow[];
    const imprest = imprestRows[0];

    return buildPaymentDoneBreakdown(
        paymentRows.map(row => ({
            bucket: row.bucket as PaymentBucket,
            category: row.category,
            amount: row.amount,
            paymentRequestCount: Number(row.payment_request_count ?? 0),
            missingAmounts: Number(row.missing_amounts ?? 0),
        })),
        {
            amount: imprest?.amount ?? "0.00",
            approvedImprestCount: Number(imprest?.approved_imprest_count ?? 0),
            missingAmounts: Number(imprest?.missing_amounts ?? 0),
        }
    );
}
