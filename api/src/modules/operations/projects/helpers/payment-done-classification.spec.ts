/// <reference types="jest" />
import type { DbInstance } from "@db";
import type { Pool } from "pg";

import { createVerifiedFinancialTestDatabase, type VerifiedFinancialTestDatabase } from "./financial-test-database";
import { getPaymentDoneBreakdown } from "./payment-done";

/**
 * Focused database verification of the Phase 3.1 precedence correction:
 * a valid order/invoice association wins for a generic ('others') payment,
 * while a verified imprest-purpose payment with an order link is unresolved.
 */
const TEST_DATABASE_URL = process.env.PROCUREMENT_TEST_DATABASE_URL;
const KEEP_FIXTURES = process.env.PROCUREMENT_TEST_KEEP_FIXTURES === "1";
const describeDb = TEST_DATABASE_URL ? describe : describe.skip;

const PROJECT_ID = 9201;
const TENDER_ID = 9201;

describeDb("payment done classification precedence (database)", () => {
    let pool: Pool;
    let db: DbInstance;
    let verifiedDatabase: VerifiedFinancialTestDatabase | null = null;

    const command = async (text: string, params: any[] = []) => {
        await pool.query(text, params);
    };

    const cleanup = async () => {
        await command(`DELETE FROM employee_imprests WHERE project_id = $1`, [PROJECT_ID]);
        await command(`DELETE FROM project_payment_requests WHERE project_id = $1`, [PROJECT_ID]);
        await command(`DELETE FROM project_purchase_invoices WHERE project_id = $1`, [PROJECT_ID]);
        await command(`DELETE FROM purchase_orders WHERE project_id = $1`, [PROJECT_ID]);
        await command(`DELETE FROM projects WHERE id = $1`, [PROJECT_ID]);
    };

    const seed = async () => {
        await command(
            `INSERT INTO projects (id, team_name, item_id, insurance_required)
             VALUES ($1, 'Classification Test', 1, false)`,
            [PROJECT_ID]
        );

        await command(
            `INSERT INTO purchase_orders
                (id, tender_id, project_id, project_name, po_number, po_date, category, po_approved)
             VALUES (9201, $1, $2, 'PO Supply', 'PO-9201', '2026-03-01', 'Supply', true)`,
            [TENDER_ID, PROJECT_ID]
        );

        await command(
            `INSERT INTO project_purchase_invoices
                (id, project_id, invoice_no, category, value_pre_gst, gst_amount, purchase_order_id)
             VALUES (9201, $1, 'INV-9201', 'Freight', 1000.00, 180.00, 9201)`,
            [PROJECT_ID]
        );

        await command(
            `INSERT INTO project_payment_requests
                (id, project_id, request_no, party_name, amount, payment_against,
                 purchase_order_id, vendor_work_order_id, purchase_invoice_id, status)
             VALUES
                (9201, $1, 'PR-9201', 'Others with direct PO', 1000.00, 'others', 9201, NULL, NULL, 'payment_done'),
                (9202, $1, 'PR-9202', 'Imprest with direct PO', 2000.00, 'imprest', 9201, NULL, NULL, 'payment_done'),
                (9203, $1, 'PR-9203', 'Others with invoice only', 3000.00, 'others', NULL, NULL, 9201, 'payment_done'),
                (9204, $1, 'PR-9204', 'Standalone others', 400.00, 'others', NULL, NULL, NULL, 'payment_done'),
                (9205, $1, 'PR-9205', 'Standalone imprest', 500.00, 'imprest', NULL, NULL, NULL, 'payment_done'),
                (9206, $1, 'PR-9206', 'Imprest with invoice', 600.00, 'imprest', NULL, NULL, 9201, 'payment_done')`,
            [PROJECT_ID]
        );

        await command(
            `INSERT INTO employee_imprests
                (id, project_id, project_name, amount, remark, approval_status, date_of_expense)
             VALUES (9201, $1, 'Classification Test', 600, '', 1, now())`,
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
        if (!verifiedDatabase) return;
        if (!KEEP_FIXTURES) await cleanup();
        await verifiedDatabase.close();
    });

    it("includes valid order-linked generic payments under the parent category", async () => {
        const breakdown = await getPaymentDoneBreakdown(db, PROJECT_ID);

        // Direct PO (1000) + invoice-only to the same PO (3000).
        expect(breakdown.byCategory.supply).toEqual({
            amount: "4000.00",
            paymentRequestCount: 2,
        });
    });

    it("excludes standalone 'others' as a non-order payment", async () => {
        const breakdown = await getPaymentDoneBreakdown(db, PROJECT_ID);

        expect(breakdown.excluded.nonOrderPayments).toEqual({
            amount: "400.00",
            paymentRequestCount: 1,
        });
    });

    it("discloses standalone 'imprest' separately without claiming verified settlement", async () => {
        const breakdown = await getPaymentDoneBreakdown(db, PROJECT_ID);

        expect(breakdown.excluded.imprestRelatedPayments).toEqual({
            amount: "500.00",
            paymentRequestCount: 1,
        });
    });

    it("classifies imprest-purpose payments with order links as unresolved", async () => {
        const breakdown = await getPaymentDoneBreakdown(db, PROJECT_ID);

        // Direct PO (2000) + invoice (600): verified imprest purpose conflicts.
        expect(breakdown.excluded.unresolvedAssociations).toEqual({
            amount: "2600.00",
            paymentRequestCount: 2,
        });
    });

    it("keeps excluded buckets mutually exclusive and out of the total", async () => {
        const breakdown = await getPaymentDoneBreakdown(db, PROJECT_ID);

        const excludedTotal =
            Number(breakdown.excluded.nonOrderPayments.amount) +
            Number(breakdown.excluded.imprestRelatedPayments.amount) +
            Number(breakdown.excluded.unresolvedAssociations.amount);

        expect(excludedTotal).toBe(3500);
        expect(breakdown.totals.includedPaymentRequests).toBe("4000.00");
        // The approved 600 imprest fixture is reported under Expenses Done,
        // not added to the Budget Breakdown payment total.
        expect(breakdown.totals.amount).toBe("4000.00");
    });
});
