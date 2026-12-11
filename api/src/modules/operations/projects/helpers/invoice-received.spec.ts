/// <reference types="jest" />
import type { DbInstance } from "@db";
import type { Pool } from "pg";

import { createVerifiedFinancialTestDatabase, type VerifiedFinancialTestDatabase } from "./financial-test-database";
import { getInvoiceReceivedBreakdown } from "./invoice-received";

/**
 * Database-backed verification of Invoice Received classification and totals.
 * Skipped unless PROCUREMENT_TEST_DATABASE_URL points at a disposable test DB.
 */
const TEST_DATABASE_URL = process.env.PROCUREMENT_TEST_DATABASE_URL;
const KEEP_FIXTURES = process.env.PROCUREMENT_TEST_KEEP_FIXTURES === "1";
const describeDb = TEST_DATABASE_URL ? describe : describe.skip;

const PROJECT_ID = 9301;
const OTHER_PROJECT_ID = 9302;
const INCOMPLETE_PROJECT_ID = 9303;
const TENDER_ID = 9301;

describeDb("invoice received aggregation (database)", () => {
    let pool: Pool;
    let db: DbInstance;
    let verifiedDatabase: VerifiedFinancialTestDatabase | null = null;

    const command = async (text: string, params: any[] = []) => {
        await pool.query(text, params);
    };

    const cleanup = async () => {
        const projects = [PROJECT_ID, OTHER_PROJECT_ID, INCOMPLETE_PROJECT_ID];

        await command(`DELETE FROM project_purchase_invoices WHERE project_id = ANY($1::bigint[])`, [projects]);
        await command(`DELETE FROM purchase_orders WHERE project_id = ANY($1::bigint[])`, [projects]);
        await command(`DELETE FROM vendor_work_orders WHERE project_id = ANY($1::bigint[])`, [projects]);
        await command(`DELETE FROM projects WHERE id = ANY($1::bigint[])`, [projects]);
    };

    const seed = async () => {
        await command(
            `INSERT INTO projects (id, team_name, item_id, insurance_required)
             VALUES ($1, 'Invoice Test A', 1, false),
                    ($2, 'Invoice Test B', 1, false),
                    ($3, 'Invoice Test Incomplete', 1, false)`,
            [PROJECT_ID, OTHER_PROJECT_ID, INCOMPLETE_PROJECT_ID]
        );

        await command(
            `INSERT INTO purchase_orders
                (id, tender_id, project_id, project_name, po_number, po_date, category, po_approved, closed_at)
             VALUES
                (9301, $1, $2, 'PO Supply', 'PO-9301', '2026-04-01', 'Supply', true, NULL),
                (9302, $1, $2, 'PO Service', 'PO-9302', '2026-04-02', 'Service', true, NULL),
                (9303, $1, $2, 'PO No Category', 'PO-9303', '2026-04-03', NULL, true, NULL),
                (9304, $1, $2, 'PO Buyback', 'PO-9304', '2026-04-04', 'Buyback/Sale', true, NULL),
                (9305, $1, $2, 'PO Closed Supply', 'PO-9305', '2026-04-05', 'Supply', true, now()),
                (9306, $1, $2, 'PO Unapproved Supply', 'PO-9306', '2026-04-06', 'Supply', false, NULL),
                (9307, $1, $2, 'PO Admin', 'PO-9307', '2026-04-07', 'Admin/Misc.', true, NULL),
                (9310, $1, $3, 'PO Other Project', 'PO-9310', '2026-04-10', 'Supply', true, NULL),
                (9320, $1, $4, 'PO Incomplete', 'PO-9320', '2026-04-20', 'Supply', true, NULL)`,
            [TENDER_ID, PROJECT_ID, OTHER_PROJECT_ID, INCOMPLETE_PROJECT_ID]
        );

        await command(
            `INSERT INTO vendor_work_orders
                (id, tender_id, project_id, project_name, wo_number, wo_date, category, wo_approved)
             VALUES
                (9301, $1, $2, 'VWO Service', 'VWO-9301', '2026-04-15', 'Service', true),
                (9302, $1, $2, 'VWO Freight', 'VWO-9302', '2026-04-16', 'Freight', true)`,
            [TENDER_ID, PROJECT_ID]
        );

        await command(
            `INSERT INTO project_purchase_invoices
                (id, project_id, invoice_no, category, value_pre_gst, gst_amount, purchase_order_id, vendor_work_order_id)
             VALUES
                (9301, $1, 'INV-9301', 'Supply', 30000.00, 5400.00, 9301, NULL),
                (9302, $1, 'INV-9302', 'Supply', 20000.00, 3600.00, 9301, NULL),
                (9303, $1, 'INV-9303', 'Freight', 10000.00, 1800.00, 9301, NULL),
                (9304, $1, 'INV-9304', 'Freight', 5000.00, 900.00, NULL, 9301),
                (9305, $1, 'INV-9305', 'Service', 7000.00, 1260.00, 9302, NULL),
                (9306, $1, 'INV-9306', 'Service', 2000.00, 360.00, NULL, 9302),
                (9307, $1, 'INV-9307', 'Admin/Misc.', 1000.00, 180.00, 9303, NULL),
                (9308, $1, 'INV-9308', 'Buyback/Sale', 2500.00, 450.00, 9304, NULL),
                (9309, $1, 'INV-9309', 'Supply', 1500.00, 270.00, 9305, NULL),
                (9310, $1, 'INV-9310', 'Supply', 800.00, 144.00, 9306, NULL),
                (9311, $1, 'INV-9311', 'Admin/Misc.', 4000.00, 720.00, 9307, NULL),
                (9312, $1, 'INV-9312', 'Supply', 1200.00, 216.00, 9301, 9301),
                (9313, $1, 'INV-9313', 'Supply', 800.00, 144.00, NULL, NULL),
                (9314, $1, 'INV-9314', 'Supply', 600.00, 108.00, 9999, NULL),
                (9315, $1, 'INV-9315', 'Supply', 900.00, 162.00, 9310, NULL),
                (9316, $1, 'INV-9316', 'Supply', 500.00, 0.00, 9301, NULL),
                (9317, $2, 'INV-9317', 'Supply', 7777.00, 1399.86, 9310, NULL),
                (9320, $3, 'INV-9320', 'Supply', 1000.00, NULL, 9320, NULL),
                (9321, $3, 'INV-9321', 'Supply', NULL, 180.00, 9320, NULL),
                (9322, $3, 'INV-9322', 'Supply', NULL, NULL, 9320, 9301)`,
            [PROJECT_ID, OTHER_PROJECT_ID, INCOMPLETE_PROJECT_ID]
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
        if (!verifiedDatabase) return;
        if (!KEEP_FIXTURES) await cleanup();
        await verifiedDatabase.close();
    });

    it("groups valid invoices by parent order category", async () => {
        const breakdown = await getInvoiceReceivedBreakdown(db, PROJECT_ID);

        expect(breakdown.byCategory.supply).toEqual({
            preGst: "62800.00",
            gst: "11214.00",
            total: "74014.00",
            invoiceCount: 6,
        });
        expect(breakdown.byCategory.service).toEqual({
            preGst: "12000.00",
            gst: "2160.00",
            total: "14160.00",
            invoiceCount: 2,
        });
        expect(breakdown.byCategory.freight).toEqual({
            preGst: "2000.00",
            gst: "360.00",
            total: "2360.00",
            invoiceCount: 1,
        });
        expect(breakdown.byCategory.admin.total).toBe("4720.00");
        expect(breakdown.byCategory.buybackSale).toEqual({
            preGst: "2500.00",
            gst: "450.00",
            total: "2950.00",
            invoiceCount: 1,
        });
        expect(breakdown.byCategory.uncategorised).toEqual({
            preGst: "1000.00",
            gst: "180.00",
            total: "1180.00",
            invoiceCount: 1,
        });
    });

    it("uses the parent order category rather than the invoice category", async () => {
        const breakdown = await getInvoiceReceivedBreakdown(db, PROJECT_ID);

        // INV-9303 is categorised Freight but belongs to a Supply PO.
        // INV-9304 is categorised Freight but belongs to a Service VWO.
        expect(breakdown.byCategory.supply.preGst).toBe("62800.00");
        expect(breakdown.byCategory.service.preGst).toBe("12000.00");
        expect(breakdown.byCategory.freight.preGst).toBe("2000.00");
    });

    it("includes invoices for closed and currently unapproved parents", async () => {
        const breakdown = await getInvoiceReceivedBreakdown(db, PROJECT_ID);

        // Closed PO (1500) and unapproved PO (800) are inside Supply.
        expect(breakdown.byCategory.supply.invoiceCount).toBe(6);
        expect(breakdown.byCategory.supply.preGst).toBe("62800.00");
    });

    it("counts multiple partial invoices once each without capping at order value", async () => {
        const breakdown = await getInvoiceReceivedBreakdown(db, PROJECT_ID);

        // Three partial invoices on PO 9301 total 60,000 pre-GST.
        expect(breakdown.byCategory.supply.preGst).toBe("62800.00");
        expect(breakdown.byCategory.supply.invoiceCount).toBe(6);
    });

    it("excludes invalid and conflicting associations and discloses them", async () => {
        const breakdown = await getInvoiceReceivedBreakdown(db, PROJECT_ID);

        // both links (1200) + neither (800) + missing PO (600) + cross-project (900)
        expect(breakdown.excluded.unresolvedAssociations).toEqual({
            preGst: "3500.00",
            gst: "630.00",
            total: "4130.00",
            invoiceCount: 4,
        });
    });

    it("isolates other projects' invoices", async () => {
        const breakdown = await getInvoiceReceivedBreakdown(db, PROJECT_ID);
        const other = await getInvoiceReceivedBreakdown(db, OTHER_PROJECT_ID);

        expect(breakdown.totals.preGst).toBe("84300.00");
        expect(breakdown.totals.invoiceCount).toBe(12);
        expect(other.totals).toEqual({
            preGst: "7777.00",
            gst: "1399.86",
            total: "9176.86",
            invoiceCount: 1,
        });
    });

    it("reconciles category totals with the existing project invoice aggregate", async () => {
        const { rows } = await pool.query<{ pre_gst: string; gst: string }>(
            `SELECT COALESCE(SUM(value_pre_gst::numeric), 0)::text AS pre_gst,
                    COALESCE(SUM(gst_amount::numeric), 0)::text AS gst
             FROM project_purchase_invoices
             WHERE project_id = $1`,
            [PROJECT_ID]
        );

        const breakdown = await getInvoiceReceivedBreakdown(db, PROJECT_ID);
        const existingPreGst = Number(rows[0]?.pre_gst ?? 0);
        const existingGst = Number(rows[0]?.gst ?? 0);
        const excludedPreGst = Number(breakdown.excluded.unresolvedAssociations.preGst);
        const excludedGst = Number(breakdown.excluded.unresolvedAssociations.gst);

        expect(existingPreGst).toBe(87800);
        expect(existingGst).toBe(15714);
        expect(Number(breakdown.totals.preGst)).toBe(existingPreGst - excludedPreGst);
        expect(Number(breakdown.totals.gst)).toBe(existingGst - excludedGst);
        expect(breakdown.totals).toEqual({
            preGst: "84300.00",
            gst: "15084.00",
            total: "99384.00",
            invoiceCount: 12,
        });
        expect(Number(breakdown.totals.preGst) + Number(breakdown.totals.gst)).toBe(Number(breakdown.totals.total));
    });

    it("does not silently understate invoices with missing monetary components", async () => {
        const breakdown = await getInvoiceReceivedBreakdown(db, INCOMPLETE_PROJECT_ID);

        expect(breakdown.byCategory.supply.preGst).toBeNull();
        expect(breakdown.byCategory.supply.gst).toBeNull();
        expect(breakdown.byCategory.supply.total).toBeNull();
        expect(breakdown.byCategory.supply.invoiceCount).toBe(2);
        expect(breakdown.totals.preGst).toBeNull();
        expect(breakdown.totals.gst).toBeNull();
        expect(breakdown.totals.total).toBeNull();
        expect(breakdown.excluded.unresolvedAssociations.invoiceCount).toBe(1);
        expect(breakdown.excluded.unresolvedAssociations.total).toBeNull();
    });

    it("returns a valid zero aggregate for a project without invoices", async () => {
        const breakdown = await getInvoiceReceivedBreakdown(db, 9304);

        expect(breakdown.totals).toEqual({
            preGst: "0.00",
            gst: "0.00",
            total: "0.00",
            invoiceCount: 0,
        });
    });
});
