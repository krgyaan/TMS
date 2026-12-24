/// <reference types="jest" />
import type { DbInstance } from "@db";
import type { Pool } from "pg";

import type { ValidatedUser } from "@/modules/auth/strategies/jwt.strategy";
import { createVerifiedFinancialTestDatabase, type VerifiedFinancialTestDatabase } from "./financial-test-database";
import { ProjectAccessService } from "../project-access.service";
import { ProjectDashboardService } from "../project-dashboard.service";

/**
 * Database-backed verification of the Expenses Done ownership rule:
 * approved employee imprests are attributed by project_id only. Name matches,
 * other project ids, null project ids and unapproved rows must not contribute.
 *
 * Skipped unless PROCUREMENT_TEST_DATABASE_URL points at a disposable test DB.
 */
const TEST_DATABASE_URL = process.env.PROCUREMENT_TEST_DATABASE_URL;
const KEEP_FIXTURES = process.env.PROCUREMENT_TEST_KEEP_FIXTURES === "1";
const describeDb = TEST_DATABASE_URL ? describe : describe.skip;

const PROJECT_IDS = [9501, 9502, 9503];
const IMPREST_IDS = [9501, 9502, 9503, 9504, 9505, 9506];

const logger = { log: jest.fn(), info: jest.fn(), warn: jest.fn(), error: jest.fn() } as never;

const privilegedUser: ValidatedUser = {
    id: 1,
    sub: 1,
    name: "Admin",
    email: "admin@example.com",
    role: "Super User",
    roleId: 1,
    teamId: null,
    dataScope: "all" as ValidatedUser["dataScope"],
    canSwitchTeams: true,
    isActive: true,
    permissions: [],
};

describeDb("expenses done ownership (database)", () => {
    let pool: Pool;
    let db: DbInstance;
    let verifiedDatabase: VerifiedFinancialTestDatabase | null = null;

    const command = async (text: string, params: any[] = []) => {
        await pool.query(text, params);
    };

    const cleanup = async () => {
        await command(`DELETE FROM employee_imprests WHERE id = ANY($1::int[])`, [IMPREST_IDS]);
        await command(`DELETE FROM projects WHERE id = ANY($1::bigint[])`, [PROJECT_IDS]);
    };

    const seed = async () => {
        await command(
            `INSERT INTO projects (id, team_name, item_id, insurance_required, tender_id, wo_basic_detail_id)
             VALUES
                (9501, 'FIN Test', 1, false, NULL, NULL),
                (9502, 'FIN Test', 1, false, NULL, NULL),
                (9503, 'FIN Test', 1, false, NULL, NULL)`
        );

        await command(
            `INSERT INTO employee_imprests
                (id, user_id, category_id, project_id, project_name, amount, remark, approval_status, date_of_expense)
             VALUES
                (9501, NULL, NULL, 9501, 'Dup Name', 100, 'matching id and name', 1, now()),
                (9502, NULL, NULL, 9502, 'Dup Name', 200, 'other project, same name', 1, now()),
                (9503, NULL, NULL, NULL, 'Dup Name', 400, 'legacy null project id', 1, now()),
                (9504, NULL, NULL, 9501, 'Renamed Project', 800, 'matching id, changed name', 1, now()),
                (9505, NULL, NULL, 9501, 'Dup Name', 1600, 'unapproved', 0, now()),
                (9506, NULL, NULL, 9501, 'Dup Name', 0, 'approved zero', 1, now())`
        );
    };

    const service = () => new ProjectDashboardService(db, logger, new ProjectAccessService(db));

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

    it("sums only approved imprests whose project_id matches the project", async () => {
        const result = await service().getOverview(9501, privilegedUser);

        // 100 (id+name) + 800 (changed name) + 0 (approved zero).
        // Excluded: 200 (other project), 400 (null project id), 1600 (unapproved).
        expect(result.woBasicDetail.expenses_done).toBe(900);
    });

    it("isolates a project that shares the same name", async () => {
        const result = await service().getOverview(9502, privilegedUser);

        expect(result.woBasicDetail.expenses_done).toBe(200);
    });

    it("does not attribute null-project legacy rows by name", async () => {
        const result = await service().getOverview(9503, privilegedUser);

        expect(result.woBasicDetail.expenses_done).toBe(0);
    });

    it("returns zero for a project without imprests", async () => {
        await command(
            `INSERT INTO projects (id, team_name, item_id, insurance_required, tender_id, wo_basic_detail_id)
             VALUES (9510, 'FIN Test', 1, false, NULL, NULL)`
        );
        try {
            const result = await service().getOverview(9510, privilegedUser);
            expect(result.woBasicDetail.expenses_done).toBe(0);
        } finally {
            await command(`DELETE FROM projects WHERE id = 9510`);
        }
    });
});
