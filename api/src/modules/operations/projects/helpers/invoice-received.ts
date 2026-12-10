import type { DbInstance } from "@/db";
import { sql } from "drizzle-orm";

import { addDecimalAmounts, normaliseProcurementCategory } from "./procurement-category";

export const INVOICE_CATEGORY_KEYS = ["supply", "service", "freight", "admin", "buybackSale", "uncategorised"] as const;

export type InvoiceCategoryKey = (typeof INVOICE_CATEGORY_KEYS)[number];

export interface InvoiceAmounts {
    preGst: string | null;
    gst: string | null;
    total: string | null;
    invoiceCount: number;
}

export interface InvoiceReceivedBreakdown {
    byCategory: Record<InvoiceCategoryKey, InvoiceAmounts>;
    /**
     * No authoritative structured employee-imprest invoice amounts exist in
     * the repository: `invoice_proof` stores file paths only and imprest
     * vouchers store funding amounts. Reporting is explicitly unavailable.
     */
    employeeImprestInvoices: {
        availability: "unavailable";
        amounts: null;
    };
    totals: InvoiceAmounts;
    excluded: {
        unresolvedAssociations: InvoiceAmounts;
    };
}

export type InvoiceBucket = "valid" | "unresolved";

export interface InvoiceClassificationRow {
    bucket: InvoiceBucket;
    category: string | null;
    preGst: string | null;
    gst: string | null;
    invoiceCount: number;
    missingPreGst: number;
    missingGst: number;
}

function emptyInvoiceAmounts(): InvoiceAmounts {
    return { preGst: "0.00", gst: "0.00", total: "0.00", invoiceCount: 0 };
}

function finalise(invoice: InvoiceAmounts): InvoiceAmounts {
    return {
        ...invoice,
        total: invoice.preGst !== null && invoice.gst !== null ? addDecimalAmounts([invoice.preGst, invoice.gst]) : null,
    };
}

function mergeInvoiceRow(target: InvoiceAmounts, row: InvoiceClassificationRow): void {
    target.invoiceCount += row.invoiceCount;

    target.preGst = target.preGst === null || row.missingPreGst > 0 ? null : addDecimalAmounts([target.preGst, row.preGst ?? "0"]);

    target.gst = target.gst === null || row.missingGst > 0 ? null : addDecimalAmounts([target.gst, row.gst ?? "0"]);
}

/**
 * Groups recorded invoices by parent-order category. Each invoice database
 * row contributes exactly once; invalid associations are reported separately
 * and never attributed to an arbitrary category.
 */
export function buildInvoiceReceivedBreakdown(rows: readonly InvoiceClassificationRow[]): InvoiceReceivedBreakdown {
    const byCategory = INVOICE_CATEGORY_KEYS.reduce(
        (accumulator, key) => {
            accumulator[key] = emptyInvoiceAmounts();
            return accumulator;
        },
        {} as Record<InvoiceCategoryKey, InvoiceAmounts>
    );

    const unresolved = emptyInvoiceAmounts();

    for (const row of rows) {
        if (row.bucket === "unresolved") {
            mergeInvoiceRow(unresolved, row);
            continue;
        }

        mergeInvoiceRow(byCategory[normaliseProcurementCategory(row.category)], row);
    }

    INVOICE_CATEGORY_KEYS.forEach(key => {
        byCategory[key] = finalise(byCategory[key]);
    });

    const categoryAmounts = INVOICE_CATEGORY_KEYS.map(key => byCategory[key]);
    const totals: InvoiceAmounts = {
        preGst: categoryAmounts.some(category => category.preGst === null) ? null : addDecimalAmounts(categoryAmounts.map(category => category.preGst as string)),
        gst: categoryAmounts.some(category => category.gst === null) ? null : addDecimalAmounts(categoryAmounts.map(category => category.gst as string)),
        total: null,
        invoiceCount: categoryAmounts.reduce((sum, category) => sum + category.invoiceCount, 0),
    };

    totals.total = totals.preGst !== null && totals.gst !== null ? addDecimalAmounts([totals.preGst, totals.gst]) : null;

    return {
        byCategory,
        employeeImprestInvoices: {
            availability: "unavailable",
            amounts: null,
        },
        totals,
        excluded: {
            unresolvedAssociations: finalise(unresolved),
        },
    };
}

interface InvoiceQueryRow {
    bucket: string;
    category: string | null;
    pre_gst: string | null;
    gst: string | null;
    invoice_count: number | string;
    missing_pre_gst: number | string;
    missing_gst: number | string;
}

/**
 * Invoice Received aggregation.
 *
 * Invoices are filtered by project first, then their parent PO/VWO is resolved
 * by primary key. A row is eligible only when exactly one parent exists, it is
 * found, and it belongs to the same project. No order-item, payment or GST2B
 * joins are used: invoice values are the recorded invoice amounts.
 */
export async function getInvoiceReceivedBreakdown(db: DbInstance, projectId: number): Promise<InvoiceReceivedBreakdown> {
    const result = await db.execute(sql`
        WITH inv AS (
            SELECT id,
                   value_pre_gst,
                   gst_amount,
                   purchase_order_id,
                   vendor_work_order_id
            FROM project_purchase_invoices
            WHERE project_id = ${projectId}
        ),
        resolved AS (
            SELECT inv.*,
                   po.id AS po_id,
                   po.category AS po_category,
                   po.project_id AS po_project,
                   vwo.id AS vwo_id,
                   vwo.category AS vwo_category,
                   vwo.project_id AS vwo_project
            FROM inv
            LEFT JOIN purchase_orders po ON po.id = inv.purchase_order_id
            LEFT JOIN vendor_work_orders vwo ON vwo.id = inv.vendor_work_order_id
        )
        SELECT
            CASE
                WHEN purchase_order_id IS NOT NULL AND vendor_work_order_id IS NOT NULL THEN 'unresolved'
                WHEN purchase_order_id IS NULL AND vendor_work_order_id IS NULL THEN 'unresolved'
                WHEN purchase_order_id IS NOT NULL AND po_id IS NULL THEN 'unresolved'
                WHEN vendor_work_order_id IS NOT NULL AND vwo_id IS NULL THEN 'unresolved'
                WHEN po_id IS NOT NULL AND po_project <> ${projectId} THEN 'unresolved'
                WHEN vwo_id IS NOT NULL AND vwo_project <> ${projectId} THEN 'unresolved'
                ELSE 'valid'
            END AS bucket,
            COALESCE(po_category, vwo_category) AS category,
            SUM(value_pre_gst::numeric)::text AS pre_gst,
            SUM(gst_amount::numeric)::text AS gst,
            COUNT(*)::int AS invoice_count,
            COUNT(*) FILTER (WHERE value_pre_gst IS NULL)::int AS missing_pre_gst,
            COUNT(*) FILTER (WHERE gst_amount IS NULL)::int AS missing_gst
        FROM resolved
        GROUP BY bucket, category
    `);

    const rows = (result.rows ?? []) as unknown as InvoiceQueryRow[];

    return buildInvoiceReceivedBreakdown(
        rows.map(row => ({
            bucket: row.bucket as InvoiceBucket,
            category: row.category,
            preGst: row.pre_gst,
            gst: row.gst,
            invoiceCount: Number(row.invoice_count ?? 0),
            missingPreGst: Number(row.missing_pre_gst ?? 0),
            missingGst: Number(row.missing_gst ?? 0),
        }))
    );
}
