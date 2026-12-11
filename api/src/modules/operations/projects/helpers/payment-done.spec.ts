/// <reference types="jest" />
import type { DbInstance } from "@db";
import type { Pool } from "pg";

import { createVerifiedFinancialTestDatabase, type VerifiedFinancialTestDatabase } from "./financial-test-database";

import { getPaymentDoneBreakdown } from "./payment-done";

/**
 * Database-backed verification of Payment Done classification and totals.
 * Skipped unless PROCUREMENT_TEST_DATABASE_URL points at a disposable test DB.
 */
const TEST_DATABASE_URL = process.env.PROCUREMENT_TEST_DATABASE_URL;
const KEEP_FIXTURES = process.env.PROCUREMENT_TEST_KEEP_FIXTURES === "1";
const describeDb = TEST_DATABASE_URL ? describe : describe.skip;

const PROJECT_ID = 9101;
const OTHER_PROJECT_ID = 9102;
const TENDER_ID = 9101;

describeDb("payment done aggregation (database)", () => {
    let pool: Pool;
    let db: DbInstance;
    let verifiedDatabase: VerifiedFinancialTestDatabase | null = null;

    const command = async (text: string, params: any[] = []) => {
        await pool.query(text, params);
    };

    const cleanup = async () => {
        const projects = [PROJECT_ID, OTHER_PROJECT_ID];

        await command(`DELETE FROM employee_imprests WHERE project_id = ANY($1::bigint[])`, [projects]);
        await command(`DELETE FROM project_payment_requests WHERE project_id = ANY($1::bigint[])`, [projects]);
        await command(`DELETE FROM project_purchase_invoices WHERE project_id = ANY($1::bigint[])`, [projects]);
        await command(`DELETE FROM purchase_orders WHERE project_id = ANY($1::bigint[])`, [projects]);
        await command(`DELETE FROM vendor_work_orders WHERE project_id = ANY($1::bigint[])`, [projects]);
        await command(`DELETE FROM projects WHERE id = ANY($1::bigint[])`, [projects]);
    };

    const seed = async () => {
        await command(
            `INSERT INTO projects (id, team_name, item_id, insurance_required)
             VALUES ($1, 'Payment Test A', 1, false),
                    ($2, 'Payment Test B', 1, false)`,
            [PROJECT_ID, OTHER_PROJECT_ID]
        );

        await command(
            `INSERT INTO purchase_orders
                (id, tender_id, project_id, project_name, po_number, po_date, category, po_approved, closed_at)
             VALUES
                (9101, $1, $2, 'PO Supply', 'PO-9101', '2026-01-01', 'Supply', true, NULL),
                (9102, $1, $2, 'PO Service', 'PO-9102', '2026-01-02', 'Service', true, NULL),
                (9103, $1, $2, 'PO No Category', 'PO-9103', '2026-01-03', NULL, true, NULL),
                (9105, $1, $2, 'PO Buyback', 'PO-9105', '2026-01-05', 'Buyback/Sale', true, NULL),
                (9108, $1, $2, 'PO Parent Unapproved', 'PO-9108', '2026-01-08', 'Supply', false, NULL),
                (9109, $1, $3, 'PO Other Project', 'PO-9109', '2026-01-09', 'Supply', true, NULL),
                (9110, $1, $2, 'PO Closed Supply', 'PO-9110', '2026-01-10', 'Supply', true, now())`,
            [TENDER_ID, PROJECT_ID, OTHER_PROJECT_ID]
        );

        await command(
            `INSERT INTO vendor_work_orders
                (id, tender_id, project_id, project_name, wo_number, wo_date, category, wo_approved)
             VALUES
                (9101, $1, $2, 'VWO Service', 'VWO-9101', '2026-02-01', 'Service', true),
                (9102, $1, $2, 'VWO Freight', 'VWO-9102', '2026-02-02', 'Freight', true)`,
            [TENDER_ID, PROJECT_ID]
        );

        await command(
            `INSERT INTO project_purchase_invoices
                (id, project_id, invoice_no, category, value_pre_gst, gst_amount, purchase_order_id, vendor_work_order_id)
             VALUES
                (9101, $1, 'INV-9101', 'Freight', 2500.00, 450.00, 9101, NULL),
                (9102, $1, 'INV-9102', 'Service', 2500.00, 450.00, NULL, 9101),
                (9103, $1, 'INV-9103', 'Freight', 1200.00, 216.00, NULL, 9101)`,
            [PROJECT_ID]
        );

        await command(
            `INSERT INTO project_payment_requests
                (id, project_id, request_no, party_name, amount, payment_against,
                 purchase_order_id, vendor_work_order_id, purchase_invoice_id, status)
             VALUES
                (9101, $1, 'PR-9101', 'Supply PO payment', 50000.00, 'po', 9101, NULL, NULL, 'payment_done'),
                (9102, $1, 'PR-9102', 'Supply advance', 20000.00, 'po', 9101, NULL, NULL, 'payment_done'),
                (9103, $1, 'PR-9103', 'VWO service payment', 10000.00, 'vwo', NULL, 9101, NULL, 'payment_done'),
                (9104, $1, 'PR-9104', 'Pending service', 8000.00, 'po', 9102, NULL, NULL, 'pending'),
                (9105, $1, 'PR-9105', 'Maker done service', 7000.00, 'po', 9102, NULL, NULL, 'maker_done'),
                (9106, $1, 'PR-9106', 'GeM charges', 9999.00, 'gem_charges', NULL, NULL, NULL, 'payment_done'),
                (9107, $1, 'PR-9107', 'Insurance', 12500.00, 'insurance', NULL, NULL, NULL, 'payment_done'),
                (9108, $1, 'PR-9108', 'Employee imprest payment', 5000.00, 'imprest', NULL, NULL, NULL, 'payment_done'),
                (9109, $1, 'PR-9109', 'Uncategorised order', 6000.00, 'po', 9103, NULL, NULL, 'payment_done'),
                (9110, $1, 'PR-9110', 'Buyback payment', 4000.00, 'po', 9105, NULL, NULL, 'payment_done'),
                (9111, $1, 'PR-9111', 'Rejected request', 2000.00, 'po', 9102, NULL, NULL, 'rejected'),
                (9112, $1, 'PR-9112', 'Missing order', 1500.00, 'po', 9999, NULL, NULL, 'payment_done'),
                (9113, $1, 'PR-9113', 'Unapproved parent order', 3000.00, 'po', 9108, NULL, NULL, 'payment_done'),
                (9114, $1, 'PR-9114', 'Freight VWO payment', 1800.00, 'vwo', NULL, 9102, NULL, 'payment_done'),
                (9115, $1, 'PR-9115', 'Invoice only to PO', 2500.00, 'upload_invoice', NULL, NULL, 9101, 'payment_done'),
                (9116, $1, 'PR-9116', 'Conflicting associations', 2500.00, 'po', 9101, NULL, 9102, 'payment_done'),
                (9117, $1, 'PR-9117', 'Cross project order', 1000.00, 'po', 9109, NULL, NULL, 'payment_done'),
                (9118, $1, 'PR-9118', 'Legacy others payment', 700.00, 'others', NULL, NULL, NULL, 'payment_done'),
                (9119, $1, 'PR-9119', 'Closed PO payment', 1000.00, 'po', 9110, NULL, NULL, 'payment_done'),
                (9120, $1, 'PR-9120', 'Invoice only to VWO', 1200.00, 'upload_invoice', NULL, NULL, 9103, 'payment_done'),
                (9121, $1, 'PR-9121', 'Pending GeM', 7000.00, 'gem_charges', NULL, NULL, NULL, 'pending')`,
            [PROJECT_ID]
        );

        await command(
            `INSERT INTO employee_imprests
                (id, user_id, category_id, team_id, party_name, project_id, project_name, amount, remark, approval_status, date_of_expense)
             VALUES
                (9101, NULL, NULL, NULL, 'Approved imprest', $1, 'Payment Test A', 5000, '', 1, now()),
                (9102, NULL, NULL, NULL, 'Pending imprest', $1, 'Payment Test A', 3000, '', 0, now()),
                (9103, NULL, NULL, NULL, 'Other project imprest', $2, 'Payment Test B', 2000, '', 1, now())`,
            [PROJECT_ID, OTHER_PROJECT_ID]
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
        if (!KEEP_FIXTURES) {
            await cleanup();
        }
        await verifiedDatabase.close();
    });

    it("aggregates completed PO/VWO payments by parent order category", async () => {
        const breakdown = await getPaymentDoneBreakdown(db, PROJECT_ID);

        expect(breakdown.byCategory.supply).toEqual({
            amount: "76500.00",
            paymentRequestCount: 5,
        });
        expect(breakdown.byCategory.service).toEqual({
            amount: "11200.00",
            paymentRequestCount: 2,
        });
        expect(breakdown.byCategory.freight).toEqual({
            amount: "1800.00",
            paymentRequestCount: 1,
        });
        expect(breakdown.byCategory.admin).toEqual({
            amount: "0.00",
            paymentRequestCount: 0,
        });
        expect(breakdown.byCategory.buybackSale).toEqual({
            amount: "4000.00",
            paymentRequestCount: 1,
        });
        expect(breakdown.byCategory.uncategorised).toEqual({
            amount: "6000.00",
            paymentRequestCount: 1,
        });
    });

    it("includes closed and currently unapproved parent orders", async () => {
        const breakdown = await getPaymentDoneBreakdown(db, PROJECT_ID);

        // 9119 (closed PO) and 9113 (parent no longer approved) are in Supply.
        expect(breakdown.byCategory.supply.paymentRequestCount).toBe(5);
        expect(breakdown.byCategory.supply.amount).toBe("76500.00");
    });

    it("excludes pending, maker-done and rejected requests", async () => {
        const breakdown = await getPaymentDoneBreakdown(db, PROJECT_ID);

        // 8000 pending, 7000 maker_done, 2000 rejected and 7000 pending GeM are absent.
        expect(breakdown.byCategory.service.amount).toBe("11200.00");
        expect(breakdown.byCategory.gemCharges.amount).toBe("9999.00");
    });

    it("uses the recorded completed GeM amount without deducting TDS again", async () => {
        const breakdown = await getPaymentDoneBreakdown(db, PROJECT_ID);

        expect(breakdown.byCategory.gemCharges).toEqual({
            amount: "9999.00",
            paymentRequestCount: 1,
        });
    });

    it("does not add approved employee imprests to the payment total", async () => {
        const { rows } = await pool.query<{ total: string }>(
            `SELECT COALESCE(SUM(amount::numeric), 0)::text AS total
             FROM employee_imprests
             WHERE project_id = $1 AND approval_status = 1`,
            [PROJECT_ID]
        );
        const breakdown = await getPaymentDoneBreakdown(db, PROJECT_ID);

        // The approved imprest exists in its own source but is reported under
        // Expenses Done, not as part of the Budget Breakdown payment total.
        expect(Number(rows[0]?.total)).toBe(5000);
        expect(breakdown.totals.amount).toBe("109499.00");
        expect(Number(breakdown.totals.amount)).not.toBe(114499);
        // Imprest-typed completed payment remains separately disclosed.
        expect(breakdown.excluded.imprestRelatedPayments).toEqual({
            amount: "5000.00",
            paymentRequestCount: 1,
        });
    });

    it("discloses non-order payments and unresolved associations separately", async () => {
        const breakdown = await getPaymentDoneBreakdown(db, PROJECT_ID);

        // Insurance 12,500 + standalone legacy 'others' 700.
        expect(breakdown.excluded.nonOrderPayments).toEqual({
            amount: "13200.00",
            paymentRequestCount: 2,
        });
        // Missing order (1500) + conflicting links (2500) + cross-project (1000)
        expect(breakdown.excluded.unresolvedAssociations).toEqual({
            amount: "5000.00",
            paymentRequestCount: 3,
        });
    });

    it("reconciles the bridge against the legacy completed payment total", async () => {
        const { rows } = await pool.query<{ total: string }>(
            `SELECT COALESCE(SUM(amount::numeric), 0)::text AS total
             FROM project_payment_requests
             WHERE project_id = $1 AND status = 'payment_done'`,
            [PROJECT_ID]
        );

        const breakdown = await getPaymentDoneBreakdown(db, PROJECT_ID);

        const existing = Number(rows[0]?.total ?? 0);
        const excludedNonOrder = Number(breakdown.excluded.nonOrderPayments.amount);
        const unresolved = Number(breakdown.excluded.unresolvedAssociations.amount);
        const imprestRelated = Number(breakdown.excluded.imprestRelatedPayments.amount);
        const included = Number(breakdown.totals.includedPaymentRequests);

        expect(existing).toBe(132699);
        expect(included).toBe(existing - excludedNonOrder - unresolved - imprestRelated);
        expect(included).toBe(109499);
        // Payment-only total: no approved imprest addition.
        expect(breakdown.totals.amount).toBe("109499.00");
        expect(Number(breakdown.totals.amount)).toBe(included);
    });

    it("returns a valid zero aggregate for a project without payments", async () => {
        const breakdown = await getPaymentDoneBreakdown(db, 9103);

        expect(breakdown.totals.amount).toBe("0.00");
        expect(breakdown.excluded.nonOrderPayments.paymentRequestCount).toBe(0);
    });
});
