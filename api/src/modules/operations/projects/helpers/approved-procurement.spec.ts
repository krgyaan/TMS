/// <reference types="jest" />
import type { DbInstance } from "@db";
import type { Pool } from "pg";

import { getApprovedProcurementBreakdown } from "./approved-procurement";
import { createVerifiedFinancialTestDatabase, type VerifiedFinancialTestDatabase } from "./financial-test-database";

/**
 * Database-backed verification of the aggregation SQL (join correctness,
 * approval filtering, project isolation, reconciliation).
 *
 * Skipped unless PROCUREMENT_TEST_DATABASE_URL points at a disposable test
 * database. Without it, this file proves nothing about SQL behaviour and the
 * completion report must say so.
 */
const TEST_DATABASE_URL = process.env.PROCUREMENT_TEST_DATABASE_URL;
const KEEP_FIXTURES = process.env.PROCUREMENT_TEST_KEEP_FIXTURES === "1";
const describeDb = TEST_DATABASE_URL ? describe : describe.skip;

const PROJECT_ID = 9001;
const OTHER_PROJECT_ID = 9002;
const TENDER_ID = 9001;

describeDb("approved procurement aggregation (database)", () => {
    let pool: Pool;
    let db: DbInstance;
    let verifiedDatabase: VerifiedFinancialTestDatabase | null = null;

    const command = async (text: string, params: any[] = []) => {
        await pool.query(text, params);
    };

    const cleanup = async () => {
        const projects = [PROJECT_ID, OTHER_PROJECT_ID];

        await command(`DELETE FROM project_payment_requests WHERE project_id = ANY($1::bigint[])`, [projects]);
        await command(`DELETE FROM order_extra_charges WHERE project_id = ANY($1::bigint[])`, [projects]);
        await command(
            `DELETE FROM purchase_order_products
             WHERE purchase_order_id IN (
                 SELECT id FROM purchase_orders WHERE project_id = ANY($1::bigint[])
             )`,
            [projects]
        );
        await command(
            `DELETE FROM vendor_work_order_items
             WHERE vendor_work_order_id IN (
                 SELECT id FROM vendor_work_orders WHERE project_id = ANY($1::bigint[])
             )`,
            [projects]
        );
        await command(`DELETE FROM purchase_orders WHERE project_id = ANY($1::bigint[])`, [projects]);
        await command(`DELETE FROM vendor_work_orders WHERE project_id = ANY($1::bigint[])`, [projects]);
        await command(`DELETE FROM projects WHERE id = ANY($1::bigint[])`, [projects]);
    };

    const seed = async () => {
        await command(
            `INSERT INTO projects (id, team_name, item_id, insurance_required)
             VALUES ($1, 'Procurement Test A', 1, false),
                    ($2, 'Procurement Test B', 1, false)`,
            [PROJECT_ID, OTHER_PROJECT_ID]
        );

        await command(
            `INSERT INTO purchase_orders
                (id, tender_id, project_id, project_name, po_number, po_date, category, po_approved, closed_at)
             VALUES
                (9001, $1, $2, 'PO Supply', 'PO-9001', '2026-01-01', 'Supply', true, NULL),
                (9002, $1, $2, 'PO Uncategorised', 'PO-9002', '2026-01-02', NULL, true, NULL),
                (9003, $1, $2, 'PO Pending', 'PO-9003', '2026-01-03', 'Service', NULL, NULL),
                (9004, $1, $2, 'PO Rejected', 'PO-9004', '2026-01-04', 'Freight', false, NULL),
                (9005, $1, $2, 'PO Closed Admin', 'PO-9005', '2026-01-05', 'Admin/Misc.', true, now()),
                (9006, $1, $3, 'PO Other Project', 'PO-9006', '2026-01-06', 'Supply', true, NULL),
                (9007, $1, $2, 'PO Legacy Gem', 'PO-9007', '2026-01-07', 'GEM Charges', true, NULL),
                (9008, $1, $2, 'PO Buyback', 'PO-9008', '2026-01-08', 'Buyback/Sale', true, NULL)`,
            [TENDER_ID, PROJECT_ID, OTHER_PROJECT_ID]
        );

        await command(
            `INSERT INTO vendor_work_orders
                (id, tender_id, project_id, project_name, wo_number, wo_date, category, wo_approved)
             VALUES
                (9001, $1, $2, 'VWO Service', 'VWO-9001', '2026-02-01', 'Service', true),
                (9002, $1, $2, 'VWO Supply', 'VWO-9002', '2026-02-02', 'Supply', true),
                (9003, $1, $2, 'VWO Unknown Zero', 'VWO-9003', '2026-02-03', 'Unknown Category', true)`,
            [TENDER_ID, PROJECT_ID]
        );

        await command(
            `INSERT INTO purchase_order_products
                (purchase_order_id, description, qty, rate, taxable_amount, gst_rate, gst_amount, total_amount)
             VALUES
                (9001, 'Supply item A', 1, 100000.00, 100000.00, 18.00, 18000.00, 118000.00),
                (9001, 'Supply item B', 1, 2000.00, 2000.00, 18.00, 360.00, 2360.00),
                (9002, 'Uncategorised item', 1, 1000.00, 1000.00, 18.00, 180.00, 1180.00),
                (9003, 'Pending item', 1, 7777.00, 7777.00, 18.00, 1399.86, 9176.86),
                (9004, 'Rejected item', 1, 8888.00, 8888.00, 18.00, 1599.84, 10487.84),
                (9005, 'Closed admin item', 1, 2000.00, 2000.00, 18.00, 360.00, 2360.00),
                (9006, 'Other project item', 1, 999999.00, 999999.00, 18.00, 179999.82, 1179998.82),
                (9007, 'Legacy gem item', 1, 500.00, 500.00, 18.00, 90.00, 590.00),
                (9008, 'Buyback item', 1, 2500.00, 2500.00, 18.00, 450.00, 2950.00)`
        );

        await command(
            `INSERT INTO vendor_work_order_items
                (vendor_work_order_id, description, qty, rate, taxable_amount, gst_rate, gst_amount, total_amount)
             VALUES
                (9001, 'Service item A', 1, 3000.00, 3000.00, 18.00, 540.00, 3540.00),
                (9001, 'Service item B', 1, 2000.00, 2000.00, 18.00, 360.00, 2360.00),
                (9002, 'Supply item', 1, 1000.00, 1000.00, 18.00, 180.00, 1180.00)`
        );

        await command(
            `INSERT INTO order_extra_charges
                (project_id, purchase_order_id, vendor_work_order_id, label, gst_rate, taxable_amount, gst_amount, total_amount)
             VALUES
                ($1, 9001, NULL, 'Freight', 18.00, 5000.00, 900.00, 5900.00),
                ($1, 9001, NULL, 'Packing', 18.00, 1000.00, 180.00, 1180.00),
                ($1, NULL, 9001, 'Installation', 18.00, 100.00, 18.00, 118.00),
                ($1, NULL, 9001, 'Packing', 18.00, 50.00, 9.00, 59.00)`,
            [PROJECT_ID]
        );

        // GeM charges settle through payment requests, never through PO/VWO
        // procurement. This row must not influence the procurement breakdown.
        await command(
            `INSERT INTO project_payment_requests
                (project_id, request_no, party_name, amount, payment_against, status)
             VALUES ($1, 'PR-GEM-9001', 'GeM', 9999.00, 'gem_charges', 'payment_done')`,
            [PROJECT_ID]
        );
    };

    beforeAll(async () => {
        verifiedDatabase = await createVerifiedFinancialTestDatabase();
        if (!verifiedDatabase) {
            throw new Error("Financial test database configuration is required for this suite");
        }
        pool = verifiedDatabase.pool;
        db = verifiedDatabase.db;
        await cleanup();
        await seed();
    });

    afterAll(async () => {
        // If verification failed, verifiedDatabase is null and no destructive
        // teardown may run.
        if (!verifiedDatabase) return;
        // Keeping fixtures is only used to capture an EXPLAIN plan against rows
        // on the disposable test database; the container is destroyed afterwards.
        if (!KEEP_FIXTURES) {
            await cleanup();
        }
        await verifiedDatabase.close();
    });

    it("groups approved PO and VWO amounts by parent category with no duplication", async () => {
        const breakdown = await getApprovedProcurementBreakdown(db, PROJECT_ID);

        // Supply = PO 9001 (two products + two extra charges) + VWO 9002.
        // If either one-to-many join duplicated rows this value would inflate.
        expect(breakdown.byCategory.supply).toEqual({
            preGst: "109000.00",
            gst: "19620.00",
            total: "128620.00",
            approvedOrderCount: 2,
        });
        // Service = VWO 9001 (two items + two extra charges).
        expect(breakdown.byCategory.service).toEqual({
            preGst: "5150.00",
            gst: "927.00",
            total: "6077.00",
            approvedOrderCount: 1,
        });
        expect(breakdown.byCategory.freight).toEqual({
            preGst: "0.00",
            gst: "0.00",
            total: "0.00",
            approvedOrderCount: 0,
        });
    });

    it("includes approved closed orders and keeps freight extra charges in the parent category", async () => {
        const breakdown = await getApprovedProcurementBreakdown(db, PROJECT_ID);

        expect(breakdown.byCategory.admin).toEqual({
            preGst: "2000.00",
            gst: "360.00",
            total: "2360.00",
            approvedOrderCount: 1,
        });
        // Extra charges labelled Freight on a Supply PO stay in Supply.
        expect(breakdown.byCategory.supply.total).toBe("128620.00");
        expect(breakdown.byCategory.freight.total).toBe("0.00");
    });

    it("excludes pending and rejected orders and other projects", async () => {
        const breakdown = await getApprovedProcurementBreakdown(db, PROJECT_ID);

        // Pending Service PO (7777) and rejected Freight PO (8888) are absent.
        expect(breakdown.byCategory.service.preGst).toBe("5150.00");
        expect(breakdown.byCategory.freight.preGst).toBe("0.00");
        // Other-project Supply PO (999999) is absent.
        expect(breakdown.byCategory.supply.preGst).toBe("109000.00");
    });

    it("routes null, empty and legacy GeM categories to uncategorised without losing money", async () => {
        const breakdown = await getApprovedProcurementBreakdown(db, PROJECT_ID);

        expect(breakdown.byCategory.uncategorised).toEqual({
            preGst: "1500.00",
            gst: "270.00",
            total: "1770.00",
            approvedOrderCount: 3,
        });
    });

    it("counts eligible orders with no items or charges and keeps zero amounts", async () => {
        const breakdown = await getApprovedProcurementBreakdown(db, PROJECT_ID);

        // VWO 9003 has no items/charges but must still be counted once.
        expect(breakdown.byCategory.uncategorised.approvedOrderCount).toBe(3);
        expect(breakdown.byCategory.supply.approvedOrderCount).toBe(2);
    });

    it("keeps Buyback/Sales positive and excludes GeM payment requests", async () => {
        const breakdown = await getApprovedProcurementBreakdown(db, PROJECT_ID);

        expect(breakdown.byCategory.buybackSale).toEqual({
            preGst: "2500.00",
            gst: "450.00",
            total: "2950.00",
            approvedOrderCount: 1,
        });

        const { rows } = await pool.query<{ total: string }>(
            `SELECT COALESCE(SUM(amount::numeric), 0)::text AS total
             FROM project_payment_requests
             WHERE project_id = $1 AND payment_against = 'gem_charges'`,
            [PROJECT_ID]
        );
        expect(rows[0]?.total).toBe("9999.00");

        // The GeM payment request is real, but contributes nothing to procurement.
        expect(Number(breakdown.totals.total)).toBe(141777.0);
    });

    it("reconciles category totals with the existing approved PO + VWO aggregates", async () => {
        const { rows } = await pool.query<{
            po_raised: string;
            wo_raised: string;
        }>(
            `SELECT
                COALESCE((SELECT SUM(pop.total_amount::numeric)
                          FROM purchase_order_products pop
                          JOIN purchase_orders po ON po.id = pop.purchase_order_id
                          WHERE po.project_id = $1 AND po.po_approved = true), 0)
                + COALESCE((SELECT SUM(oec.total_amount::numeric)
                            FROM order_extra_charges oec
                            JOIN purchase_orders po ON po.id = oec.purchase_order_id
                            WHERE po.project_id = $1 AND po.po_approved = true), 0) AS po_raised,
                COALESCE((SELECT SUM(vwoi.total_amount::numeric)
                          FROM vendor_work_order_items vwoi
                          JOIN vendor_work_orders vwo ON vwo.id = vwoi.vendor_work_order_id
                          WHERE vwo.project_id = $1 AND vwo.wo_approved = true), 0)
                + COALESCE((SELECT SUM(oec.total_amount::numeric)
                            FROM order_extra_charges oec
                            JOIN vendor_work_orders vwo ON vwo.id = oec.vendor_work_order_id
                            WHERE vwo.project_id = $1 AND vwo.wo_approved = true), 0) AS wo_raised`,
            [PROJECT_ID]
        );

        const breakdown = await getApprovedProcurementBreakdown(db, PROJECT_ID);
        const poRaised = Number(rows[0]?.po_raised ?? 0);
        const woRaised = Number(rows[0]?.wo_raised ?? 0);

        expect(poRaised).toBe(134520.0);
        expect(woRaised).toBe(7257.0);
        expect(Number(breakdown.totals.total)).toBe(poRaised + woRaised);
        expect(Number(breakdown.totals.preGst) + Number(breakdown.totals.gst)).toBe(Number(breakdown.totals.total));
        expect(breakdown.totals).toEqual({
            preGst: "120150.00",
            gst: "21627.00",
            total: "141777.00",
        });
    });
});
