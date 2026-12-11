/// <reference types="jest" />
/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access */
import type { DbInstance } from "@db";
import type { Pool } from "pg";

import { createVerifiedFinancialTestDatabase, type VerifiedFinancialTestDatabase } from "./financial-test-database";
import { getPlannedGp } from "./planned-gp";

/**
 * Database-backed verification of Planned GP source selection and amount
 * derivation against the actual production lookup function.
 *
 * Skipped unless PROCUREMENT_TEST_DATABASE_URL points at a disposable test DB.
 */
const TEST_DATABASE_URL = process.env.PROCUREMENT_TEST_DATABASE_URL;
const KEEP_FIXTURES = process.env.PROCUREMENT_TEST_KEEP_FIXTURES === "1";
const describeDb = TEST_DATABASE_URL ? describe : describe.skip;

const PROJECT_IDS = [9401, 9402, 9403, 9404, 9405, 9406, 9407, 9408, 9409, 9410, 9411, 9412, 9413, 9414, 9415];

describeDb("planned gp source selection (database)", () => {
    let pool: Pool;
    let db: DbInstance;
    let verifiedDatabase: VerifiedFinancialTestDatabase | null = null;

    const command = async (text: string, params: any[] = []) => {
        await pool.query(text, params);
    };

    const cleanup = async () => {
        await command(`DELETE FROM tender_costing_details WHERE id BETWEEN 9401 AND 9420`);
        await command(`DELETE FROM tender_costing_sheets WHERE id BETWEEN 9401 AND 9420`);
        await command(`DELETE FROM wo_basic_details WHERE id BETWEEN 9401 AND 9420`);
        await command(`DELETE FROM projects WHERE id = ANY($1::bigint[])`, [PROJECT_IDS]);
    };

    const seed = async () => {
        await command(
            `INSERT INTO projects (id, team_name, item_id, insurance_required, tender_id, wo_basic_detail_id)
             VALUES
                (9401, 'GP Test', 1, false, 9401, 9401),
                (9402, 'GP Test', 1, false, 9402, 9402),
                (9403, 'GP Test', 1, false, 9403, 9403),
                (9404, 'GP Test', 1, false, NULL, 9404),
                (9405, 'GP Test', 1, false, NULL, 9405),
                (9406, 'GP Test', 1, false, NULL, 9406),
                (9407, 'GP Test', 1, false, NULL, 9407),
                (9408, 'GP Test', 1, false, 9408, 9408),
                (9409, 'GP Test', 1, false, NULL, 9409),
                (9410, 'GP Test', 1, false, 9410, 9410),
                (9411, 'GP Test', 1, false, 9410, 9411),
                (9412, 'GP Test', 1, false, 9412, NULL),
                (9413, 'GP Test', 1, false, NULL, NULL),
                (9414, 'GP Test', 1, false, 9414, 9414),
                (9415, 'GP Test', 1, false, 9403, NULL)`
        );

        await command(
            `INSERT INTO wo_basic_details
                (id, tender_id, project_code, project_name, gross_margin, receipt_pre_gst)
             VALUES
                (9401, 9401, 'GP-9401', 'GP 9401', 5.00, 4000000.00),
                (9402, 9402, 'GP-9402', 'GP 9402', 14.00, 4000000.00),
                (9403, 9403, 'GP-9403', 'GP 9403', 12.50, 4000000.00),
                (9404, NULL, 'GP-9404', 'GP 9404', 10.00, 2000000.00),
                (9405, NULL, 'GP-9405', 'GP 9405', NULL, 1000000.00),
                (9406, NULL, 'GP-9406', 'GP 9406', 0.00, 1000000.00),
                (9407, NULL, 'GP-9407', 'GP 9407', -5.00, 1000000.00),
                (9408, 9408, 'GP-9408', 'GP 9408', 20.00, 1000000.00),
                (9409, NULL, 'GP-9409', 'GP 9409', 10.00, 0.00),
                (9410, 9410, 'GP-9410', 'GP 9410', 12.00, 1000000.00),
                (9411, 9410, 'GP-9411', 'GP 9411', 18.00, 2000000.00),
                (9412, 9412, 'GP-9412', 'GP 9412', 7.00, 1000000.00),
                (9413, 9412, 'GP-9413', 'GP 9413', 9.00, 1000000.00),
                (9414, 9414, 'GP-9414', 'GP 9414', 3.00, 1000000.00)`
        );

        await command(
            `INSERT INTO tender_costing_sheets (id, tender_id)
             VALUES (9401, 9401), (9402, 9402), (9403, 9403), (9404, 9408), (9405, 9414)`
        );

        await command(
            `INSERT INTO tender_costing_details
                (id, tender_costing_sheets_id, status, gross_margin, receipt_price, budget_price, final_price)
             VALUES
                (9401, 9401, 'Approved', 16.0000, 5000000.00, 4200000.00, 5000000.00),
                (9402, 9402, 'Approved', 10.0000, 100000.00, 90000.00, 100000.00),
                (9403, 9402, 'Approved', 30.0000, 200000.00, 140000.00, 200000.00),
                (9404, 9403, 'Submitted', 20.0000, 100000.00, 80000.00, 100000.00),
                (9405, 9404, 'Approved', 15.0000, NULL, 85000.00, 100000.00),
                (9407, 9405, 'Approved', 12.3456, 1234567.89, 1080000.00, 1234567.89)`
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

    /** Mirrors the context the Overview service builds for the lookup. */
    const plannedFor = async (projectId: number) => {
        const { rows } = await pool.query<{
            tender_id: number | null;
            wo_basic_detail_id: number | null;
        }>(`SELECT tender_id, wo_basic_detail_id FROM projects WHERE id = $1`, [projectId]);

        const project = rows[0];
        if (!project) throw new Error(`Missing fixture project ${projectId}`);

        const detailQuery = project.wo_basic_detail_id
            ? pool.query(
                  `SELECT id, tender_id, gross_margin, receipt_pre_gst
                   FROM wo_basic_details WHERE id = $1`,
                  [project.wo_basic_detail_id]
              )
            : project.tender_id
              ? pool.query(
                    `SELECT id, tender_id, gross_margin, receipt_pre_gst
                     FROM wo_basic_details WHERE tender_id = $1`,
                    [project.tender_id]
                )
              : Promise.resolve({ rows: [] as any[] });

        const { rows: details } = await detailQuery;
        const basicDetail = details[0]
            ? {
                  id: Number(details[0].id),
                  tenderId: details[0].tender_id === null ? null : Number(details[0].tender_id),
                  grossMargin: details[0].gross_margin,
                  receiptPreGst: details[0].receipt_pre_gst,
              }
            : null;

        return getPlannedGp(db, {
            projectTenderId: project.tender_id === null ? null : Number(project.tender_id),
            projectWoBasicDetailId: project.wo_basic_detail_id === null ? null : Number(project.wo_basic_detail_id),
            basicDetail,
        });
    };

    it("uses the single approved costing detail margin over the stored WO margin", async () => {
        const result = await plannedFor(9401);

        expect(result).toEqual({
            source: "approvedCostingSheet",
            amount: "800000.00",
            marginPercentage: "16.0000",
            revenueBase: "5000000.00",
            approvedCostingDetailCount: 1,
            fallbackReason: null,
            unavailableReason: null,
        });
    });

    it("falls back to the stored WO margin when two details are approved", async () => {
        const result = await plannedFor(9402);

        expect(result.source).toBe("woBasicDetails");
        expect(result.marginPercentage).toBe("14.00");
        expect(result.amount).toBe("560000.00");
        expect(result.approvedCostingDetailCount).toBe(2);
        expect(result.fallbackReason).toBe("multipleApprovedCostingDetails");
    });

    it("ignores submitted (unapproved) details and falls back", async () => {
        const result = await plannedFor(9403);

        expect(result.source).toBe("woBasicDetails");
        expect(result.marginPercentage).toBe("12.50");
        expect(result.amount).toBe("500000.00");
        expect(result.approvedCostingDetailCount).toBe(0);
        expect(result.fallbackReason).toBe("noApprovedCostingDetails");
    });

    it("uses the WO fallback for a directly created project", async () => {
        const result = await plannedFor(9404);

        expect(result.source).toBe("woBasicDetails");
        expect(result.amount).toBe("200000.00");
        expect(result.fallbackReason).toBe("noLinkedTender");
    });

    it("returns unavailable when the stored fallback margin is missing", async () => {
        const result = await plannedFor(9405);

        expect(result.source).toBe("unavailable");
        expect(result.amount).toBeNull();
        expect(result.marginPercentage).toBeNull();
        expect(result.unavailableReason).toBe("missingWoMargin");
    });

    it("keeps zero and negative stored margins valid", async () => {
        const zero = await plannedFor(9406);
        const negative = await plannedFor(9407);

        expect(zero.amount).toBe("0.00");
        expect(zero.marginPercentage).toBe("0.00");
        expect(negative.amount).toBe("-50000.00");
        expect(negative.marginPercentage).toBe("-5.00");
    });

    it("keeps an approved margin when its revenue basis is missing", async () => {
        const result = await plannedFor(9408);

        expect(result.source).toBe("approvedCostingSheet");
        expect(result.marginPercentage).toBe("15.0000");
        expect(result.amount).toBeNull();
        expect(result.revenueBase).toBeNull();
    });

    it("marks a non-zero margin on zero revenue as unavailable", async () => {
        const result = await plannedFor(9409);

        expect(result.source).toBe("woBasicDetails");
        expect(result.marginPercentage).toBe("10.00");
        expect(result.amount).toBeNull();
    });

    it("keeps fallback margins isolated between projects sharing a tender", async () => {
        const first = await plannedFor(9410);
        const second = await plannedFor(9411);

        expect(first.marginPercentage).toBe("12.00");
        expect(first.amount).toBe("120000.00");
        expect(second.marginPercentage).toBe("18.00");
        expect(second.amount).toBe("360000.00");
    });

    it("refuses an ambiguous tender-to-WO fallback association", async () => {
        const result = await plannedFor(9412);

        expect(result.source).toBe("unavailable");
        expect(result.unavailableReason).toBe("ambiguousWoAssociation");
    });

    it("never borrows a single tender-linked WO without a direct project link", async () => {
        // Project 9415 shares tender 9403, which has exactly one WO (9403) but
        // no approved costing detail. The WO is not proof of ownership, so no
        // margin may be taken from it.
        const result = await plannedFor(9415);

        expect(result.source).toBe("unavailable");
        expect(result.amount).toBeNull();
        expect(result.marginPercentage).toBeNull();
        expect(result.unavailableReason).toBe("ambiguousWoAssociation");
    });

    it("returns unavailable when no fallback WO record exists", async () => {
        const result = await plannedFor(9413);

        expect(result.source).toBe("unavailable");
        expect(result.unavailableReason).toBe("missingWoBasicDetails");
    });

    it("retains the full stored margin precision for the amount", async () => {
        const result = await plannedFor(9414);

        expect(result.source).toBe("approvedCostingSheet");
        expect(result.marginPercentage).toBe("12.3456");
        expect(result.amount).toBe("152414.81");
    });
});
