import type { DbInstance } from "@/db";
import { sql } from "drizzle-orm";

import { buildApprovedProcurementBreakdown, type ApprovedProcurementBreakdown } from "./procurement-category";

interface ApprovedProcurementQueryRow {
    category: string | null;
    pre_gst: string;
    gst: string;
    total: string;
    approved_order_count: number | string;
}

/**
 * Approved PO/VWO procurement grouped by the parent order category.
 *
 * Order items and extra charges are pre-aggregated per order before being
 * joined to the order header, so a one-to-many join can never duplicate an
 * order's financial value. Each eligible order contributes exactly one row.
 *
 * Amounts are summed as PostgreSQL `numeric`; only the pre-aggregated values
 * are summed again in the database, never in application memory. Closed
 * approved orders are included because approval is the only eligibility rule.
 */
export async function getApprovedProcurementBreakdown(db: DbInstance, projectId: number): Promise<ApprovedProcurementBreakdown> {
    const result = await db.execute(sql`
        WITH po_item_totals AS (
            SELECT purchase_order_id AS order_id,
                   SUM(taxable_amount::numeric) AS pre_gst,
                   SUM(gst_amount::numeric) AS gst,
                   SUM(total_amount::numeric) AS total
            FROM purchase_order_products
            GROUP BY purchase_order_id
        ),
        po_charge_totals AS (
            SELECT purchase_order_id AS order_id,
                   SUM(taxable_amount::numeric) AS pre_gst,
                   SUM(gst_amount::numeric) AS gst,
                   SUM(total_amount::numeric) AS total
            FROM order_extra_charges
            WHERE purchase_order_id IS NOT NULL
            GROUP BY purchase_order_id
        ),
        vwo_item_totals AS (
            SELECT vendor_work_order_id AS order_id,
                   SUM(taxable_amount::numeric) AS pre_gst,
                   SUM(gst_amount::numeric) AS gst,
                   SUM(total_amount::numeric) AS total
            FROM vendor_work_order_items
            GROUP BY vendor_work_order_id
        ),
        vwo_charge_totals AS (
            SELECT vendor_work_order_id AS order_id,
                   SUM(taxable_amount::numeric) AS pre_gst,
                   SUM(gst_amount::numeric) AS gst,
                   SUM(total_amount::numeric) AS total
            FROM order_extra_charges
            WHERE vendor_work_order_id IS NOT NULL
            GROUP BY vendor_work_order_id
        ),
        eligible_orders AS (
            SELECT po.category AS category,
                   COALESCE(items.pre_gst, 0) + COALESCE(charges.pre_gst, 0) AS pre_gst,
                   COALESCE(items.gst, 0) + COALESCE(charges.gst, 0) AS gst,
                   COALESCE(items.total, 0) + COALESCE(charges.total, 0) AS total
            FROM purchase_orders po
            LEFT JOIN po_item_totals items ON items.order_id = po.id
            LEFT JOIN po_charge_totals charges ON charges.order_id = po.id
            WHERE po.project_id = ${projectId}
              AND po.po_approved = true

            UNION ALL

            SELECT vwo.category AS category,
                   COALESCE(items.pre_gst, 0) + COALESCE(charges.pre_gst, 0) AS pre_gst,
                   COALESCE(items.gst, 0) + COALESCE(charges.gst, 0) AS gst,
                   COALESCE(items.total, 0) + COALESCE(charges.total, 0) AS total
            FROM vendor_work_orders vwo
            LEFT JOIN vwo_item_totals items ON items.order_id = vwo.id
            LEFT JOIN vwo_charge_totals charges ON charges.order_id = vwo.id
            WHERE vwo.project_id = ${projectId}
              AND vwo.wo_approved = true
        )
        SELECT category,
               COUNT(*)::int AS approved_order_count,
               COALESCE(SUM(pre_gst), 0)::text AS pre_gst,
               COALESCE(SUM(gst), 0)::text AS gst,
               COALESCE(SUM(total), 0)::text AS total
        FROM eligible_orders
        GROUP BY category
    `);

    const rows = (result.rows ?? []) as unknown as ApprovedProcurementQueryRow[];

    return buildApprovedProcurementBreakdown(
        rows.map(row => ({
            category: row.category,
            preGst: row.pre_gst,
            gst: row.gst,
            total: row.total,
            approvedOrderCount: Number(row.approved_order_count ?? 0),
        }))
    );
}
