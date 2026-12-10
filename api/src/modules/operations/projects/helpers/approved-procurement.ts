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
 * The eligible order ids are narrowed first (project + approval), then items
 * and extra charges are pre-aggregated per order using the existing parent-id
 * indexes. A one-to-many join can therefore never duplicate an order's value,
 * and the full historical item/charge tables are not grouped on every request.
 *
 * Amounts are summed as PostgreSQL `numeric`; only the pre-aggregated per-order
 * values are summed again in the database. Closed approved orders are included
 * because approval is the only eligibility rule.
 */
export async function getApprovedProcurementBreakdown(db: DbInstance, projectId: number): Promise<ApprovedProcurementBreakdown> {
    const result = await db.execute(sql`
        WITH po_orders AS (
            SELECT id, category
            FROM purchase_orders
            WHERE project_id = ${projectId}
              AND po_approved = true
        ),
        po_item_totals AS (
            SELECT items.purchase_order_id AS order_id,
                   SUM(items.taxable_amount::numeric) AS pre_gst,
                   SUM(items.gst_amount::numeric) AS gst,
                   SUM(items.total_amount::numeric) AS total
            FROM purchase_order_products items
            INNER JOIN po_orders po ON po.id = items.purchase_order_id
            GROUP BY items.purchase_order_id
        ),
        po_charge_totals AS (
            SELECT charges.purchase_order_id AS order_id,
                   SUM(charges.taxable_amount::numeric) AS pre_gst,
                   SUM(charges.gst_amount::numeric) AS gst,
                   SUM(charges.total_amount::numeric) AS total
            FROM order_extra_charges charges
            INNER JOIN po_orders po ON po.id = charges.purchase_order_id
            GROUP BY charges.purchase_order_id
        ),
        vwo_orders AS (
            SELECT id, category
            FROM vendor_work_orders
            WHERE project_id = ${projectId}
              AND wo_approved = true
        ),
        vwo_item_totals AS (
            SELECT items.vendor_work_order_id AS order_id,
                   SUM(items.taxable_amount::numeric) AS pre_gst,
                   SUM(items.gst_amount::numeric) AS gst,
                   SUM(items.total_amount::numeric) AS total
            FROM vendor_work_order_items items
            INNER JOIN vwo_orders vwo ON vwo.id = items.vendor_work_order_id
            GROUP BY items.vendor_work_order_id
        ),
        vwo_charge_totals AS (
            SELECT charges.vendor_work_order_id AS order_id,
                   SUM(charges.taxable_amount::numeric) AS pre_gst,
                   SUM(charges.gst_amount::numeric) AS gst,
                   SUM(charges.total_amount::numeric) AS total
            FROM order_extra_charges charges
            INNER JOIN vwo_orders vwo ON vwo.id = charges.vendor_work_order_id
            GROUP BY charges.vendor_work_order_id
        ),
        eligible_orders AS (
            SELECT po.category AS category,
                   COALESCE(items.pre_gst, 0) + COALESCE(charges.pre_gst, 0) AS pre_gst,
                   COALESCE(items.gst, 0) + COALESCE(charges.gst, 0) AS gst,
                   COALESCE(items.total, 0) + COALESCE(charges.total, 0) AS total
            FROM po_orders po
            LEFT JOIN po_item_totals items ON items.order_id = po.id
            LEFT JOIN po_charge_totals charges ON charges.order_id = po.id

            UNION ALL

            SELECT vwo.category AS category,
                   COALESCE(items.pre_gst, 0) + COALESCE(charges.pre_gst, 0) AS pre_gst,
                   COALESCE(items.gst, 0) + COALESCE(charges.gst, 0) AS gst,
                   COALESCE(items.total, 0) + COALESCE(charges.total, 0) AS total
            FROM vwo_orders vwo
            LEFT JOIN vwo_item_totals items ON items.order_id = vwo.id
            LEFT JOIN vwo_charge_totals charges ON charges.order_id = vwo.id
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
