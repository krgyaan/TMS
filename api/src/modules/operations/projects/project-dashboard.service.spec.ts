/// <reference types="jest" />
/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-argument */
import { ForbiddenException, NotFoundException } from "@nestjs/common";

import type { ValidatedUser } from "@/modules/auth/strategies/jwt.strategy";
import { ProjectAccessService } from "./project-access.service";
import { ProjectDashboardService } from "./project-dashboard.service";

function createDbMock(selectResponses: unknown[][], onWhere?: (condition: unknown) => void) {
    let selectIndex = 0;
    const execute = jest.fn().mockResolvedValue({ rows: [] });

    const db = {
        select: jest.fn(() => {
            const rows = selectResponses[selectIndex++] ?? [];
            const chain: any = {
                from: jest.fn(() => chain),
                innerJoin: jest.fn(() => chain),
                where: jest.fn((condition: unknown) => {
                    onWhere?.(condition);
                    return chain;
                }),
                limit: jest.fn(() => Promise.resolve(rows)),
                then: (resolve: (value: unknown[]) => unknown, reject?: (reason: unknown) => unknown) => Promise.resolve(rows).then(resolve, reject),
            };
            return chain;
        }),
        execute,
    };

    return { db: db as any, execute, select: db.select };
}

const logger = {
    log: jest.fn(),
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
} as any;

const makeService = (db: any) => new ProjectDashboardService(db, logger, new ProjectAccessService(db));

const projectRow = {
    id: 1,
    projectCode: "P-1",
    projectName: "Project One",
    teamName: "Team A",
    poNo: null,
    tenderId: null,
    insuranceRequired: false,
    insuranceRequiredRemark: null,
    woBasicDetailId: null,
};

const teamARow = { id: 7, name: "Team A" };
const teamAHasProjects = [{ id: 1 }];

function makeUser(overrides: Partial<ValidatedUser> = {}): ValidatedUser {
    return {
        id: 1,
        sub: 1,
        name: "User",
        email: "user@example.com",
        role: "Team Leader",
        roleId: 3,
        teamId: 7,
        dataScope: "team" as ValidatedUser["dataScope"],
        canSwitchTeams: false,
        isActive: true,
        permissions: [],
        ...overrides,
    };
}

describe("ProjectDashboardService.getOverview authorization", () => {
    it("allows privileged roles without a team lookup and returns financials", async () => {
        for (const roleId of [1, 2, 4]) {
            const { db, execute, select } = createDbMock([[projectRow]]);
            const service = makeService(db);

            const result = await service.getOverview(1, makeUser({ roleId }));

            expect(select).toHaveBeenCalledTimes(1);
            expect(execute).toHaveBeenCalledTimes(4);
            expect(result.financials.invoiceReceived.totals).toEqual({
                preGst: "0.00",
                gst: "0.00",
                total: "0.00",
                invoiceCount: 0,
            });
            expect(result.financials.plannedGp).toEqual({
                source: "unavailable",
                amount: null,
                marginPercentage: null,
                revenueBase: null,
                approvedCostingDetailCount: 0,
                fallbackReason: "noLinkedTender",
                unavailableReason: "missingWoBasicDetails",
            });
            expect(result.financials.approvedProcurement.totals).toEqual({
                preGst: "0.00",
                gst: "0.00",
                total: "0.00",
            });
            expect(result.financials.paymentDone.totals).toEqual({
                includedPaymentRequests: "0.00",
                amount: "0.00",
            });
        }
    });

    it("allows a user whose team owns the project", async () => {
        const { db, execute } = createDbMock([[projectRow], [teamARow], teamAHasProjects]);
        const service = makeService(db);

        await expect(service.getOverview(1, makeUser())).resolves.toBeDefined();
        expect(execute).toHaveBeenCalledTimes(4);
    });

    it("rejects a cross-team user before any financial aggregation", async () => {
        const { db, execute } = createDbMock([[{ ...projectRow, teamName: "Team B" }], [teamARow], teamAHasProjects]);
        const service = makeService(db);

        await expect(service.getOverview(1, makeUser())).rejects.toThrow(ForbiddenException);
        // No financial aggregate (imprests, procurement, payments, invoices) ran.
        expect(execute).not.toHaveBeenCalled();
    });

    it("no longer shares IT and BD projects implicitly", async () => {
        for (const teamName of ["IT", "BD"]) {
            const { db } = createDbMock([[{ ...projectRow, teamName }], [teamARow], teamAHasProjects]);
            const service = makeService(db);

            await expect(service.getOverview(1, makeUser())).rejects.toThrow(ForbiddenException);
        }
    });

    it("fails safely when the user's team cannot be resolved", async () => {
        const { db, execute } = createDbMock([[projectRow], []]);
        const service = makeService(db);

        await expect(service.getOverview(1, makeUser())).rejects.toThrow(ForbiddenException);
        expect(execute).not.toHaveBeenCalled();
    });

    it("returns 404 conventions for a nonexistent project without aggregation", async () => {
        const { db, execute } = createDbMock([[]]);
        const service = makeService(db);

        await expect(service.getOverview(999, makeUser({ roleId: 1 }))).rejects.toThrow(NotFoundException);
        expect(execute).not.toHaveBeenCalled();
    });

    it("allows the Accounts team to open the fixed project ids", async () => {
        for (const id of [254, 151, 197]) {
            const { db, execute } = createDbMock([[{ ...projectRow, id, teamName: "Operations" }], [{ id: 5, name: "Accounts" }]]);
            const service = makeService(db);

            await expect(service.getOverview(id, makeUser({ teamId: 5 }))).resolves.toBeDefined();
            expect(execute).toHaveBeenCalledTimes(4);
        }
    });

    it("denies the Accounts team outside the fixed project ids", async () => {
        const { db, execute } = createDbMock([[projectRow], [{ id: 5, name: "Accounts" }]]);
        const service = makeService(db);

        await expect(service.getOverview(1, makeUser({ teamId: 5 }))).rejects.toThrow(ForbiddenException);
        expect(execute).not.toHaveBeenCalled();
    });

    it("falls back to project 151 for a team that owns no projects", async () => {
        const { db } = createDbMock([[{ ...projectRow, id: 151, teamName: "AC" }], [{ id: 8, name: "HR" }], []]);
        const service = makeService(db);

        await expect(service.getOverview(151, makeUser({ teamId: 8 }))).resolves.toBeDefined();
    });

    it("denies other projects to a team that owns no projects", async () => {
        const { db } = createDbMock([[projectRow], [{ id: 8, name: "HR" }], []]);
        const service = makeService(db);

        await expect(service.getOverview(1, makeUser({ teamId: 8 }))).rejects.toThrow(ForbiddenException);
    });

    it("honors a team switch only for users allowed to switch teams", async () => {
        const switched = createDbMock([[{ ...projectRow, id: 254, teamName: "Operations" }], [{ id: 5, name: "Accounts" }]]);
        const switchedService = makeService(switched.db);

        await expect(switchedService.getOverview(254, makeUser({ teamId: 7, canSwitchTeams: true }), 5)).resolves.toBeDefined();

        const ownTeam = createDbMock([[projectRow], [teamARow], teamAHasProjects]);
        const ownTeamService = makeService(ownTeam.db);

        await expect(ownTeamService.getOverview(1, makeUser({ teamId: 7, canSwitchTeams: false }), 5)).resolves.toBeDefined();
    });
});

describe("ProjectDashboardService.getWorkOrders authorization", () => {
    const workOrderRow = { id: 11, poNumber: "PO-11", createdAt: new Date(), sellerName: "Vendor" };

    it("allows privileged roles 1, 2 and 4", async () => {
        for (const roleId of [1, 2, 4]) {
            const { db, select } = createDbMock([[projectRow], [workOrderRow]]);
            const service = makeService(db);

            const result = await service.getWorkOrders(1, makeUser({ roleId }));

            expect(result.woBasicDetail).toEqual([workOrderRow]);
            expect(select).toHaveBeenCalledTimes(2);
        }
    });

    it("allows a same-team user", async () => {
        const { db, select } = createDbMock([[projectRow], [teamARow], teamAHasProjects, [workOrderRow]]);
        const service = makeService(db);

        const result = await service.getWorkOrders(1, makeUser());

        expect(result.woBasicDetail).toEqual([workOrderRow]);
        expect(select).toHaveBeenCalledTimes(4);
    });

    it("denies a cross-team user before the work-order query", async () => {
        const { db, select } = createDbMock([[{ ...projectRow, teamName: "Team B" }], [teamARow], teamAHasProjects]);
        const service = makeService(db);

        await expect(service.getWorkOrders(1, makeUser())).rejects.toThrow(ForbiddenException);
        // Only the project lookup, team lookup and team-project check ran.
        expect(select).toHaveBeenCalledTimes(3);
    });

    it("no longer shares IT and BD project teams", async () => {
        for (const teamName of ["IT", "BD"]) {
            const { db } = createDbMock([[{ ...projectRow, teamName }], [teamARow], teamAHasProjects]);
            const service = makeService(db);

            await expect(service.getWorkOrders(1, makeUser())).rejects.toThrow(ForbiddenException);
        }
    });

    it("denies when the user's team cannot be resolved", async () => {
        const { db, select } = createDbMock([[projectRow], []]);
        const service = makeService(db);

        await expect(service.getWorkOrders(1, makeUser())).rejects.toThrow(ForbiddenException);
        expect(select).toHaveBeenCalledTimes(2);
    });

    it("returns 404 for a nonexistent project without a work-order query", async () => {
        const { db, select } = createDbMock([[]]);
        const service = makeService(db);

        await expect(service.getWorkOrders(999, makeUser({ roleId: 1 }))).rejects.toThrow(NotFoundException);
        expect(select).toHaveBeenCalledTimes(1);
    });
});

describe("ProjectDashboardService.getImprests authorization", () => {
    const imprestRow = { userName: "Employee", partyName: "Party", amount: "150.50", category: "Travel", remark: null, approvalStatus: 1, approvalDate: null, proof: null };

    it("allows privileged roles 1, 2 and 4", async () => {
        for (const roleId of [1, 2, 4]) {
            const { db, select } = createDbMock([[projectRow], [imprestRow]]);
            const service = makeService(db);

            const result = await service.getImprests(1, makeUser({ roleId }));

            expect(result.imprests).toEqual([imprestRow]);
            expect(result.imprestSum).toBe(150.5);
            expect(select).toHaveBeenCalledTimes(2);
        }
    });

    it("allows a same-team user", async () => {
        const { db, select } = createDbMock([[projectRow], [teamARow], teamAHasProjects, [imprestRow]]);
        const service = makeService(db);

        const result = await service.getImprests(1, makeUser());

        expect(result.imprests).toEqual([imprestRow]);
        expect(select).toHaveBeenCalledTimes(4);
    });

    it("denies a cross-team user before employee records are read", async () => {
        const { db, select } = createDbMock([[{ ...projectRow, teamName: "Team B" }], [teamARow], teamAHasProjects]);
        const service = makeService(db);

        await expect(service.getImprests(1, makeUser())).rejects.toThrow(ForbiddenException);
        expect(select).toHaveBeenCalledTimes(3);
    });

    it("no longer shares IT and BD project teams", async () => {
        for (const teamName of ["IT", "BD"]) {
            const { db } = createDbMock([[{ ...projectRow, teamName }], [teamARow], teamAHasProjects]);
            const service = makeService(db);

            await expect(service.getImprests(1, makeUser())).rejects.toThrow(ForbiddenException);
        }
    });

    it("denies when the user's team cannot be resolved", async () => {
        const { db, select } = createDbMock([[projectRow], []]);
        const service = makeService(db);

        await expect(service.getImprests(1, makeUser())).rejects.toThrow(ForbiddenException);
        expect(select).toHaveBeenCalledTimes(2);
    });

    it("returns 404 for a nonexistent project without an imprest query", async () => {
        const { db, select } = createDbMock([[]]);
        const service = makeService(db);

        await expect(service.getImprests(999, makeUser({ roleId: 1 }))).rejects.toThrow(NotFoundException);
        expect(select).toHaveBeenCalledTimes(1);
    });

    it("filters employee imprests by project_id, never by project name", async () => {
        const conditions: unknown[] = [];
        const { db } = createDbMock([[projectRow], [imprestRow]], c => conditions.push(c));
        const service = makeService(db);

        await service.getImprests(1, makeUser({ roleId: 1 }));

        const imprestCondition = conditions[conditions.length - 1];
        const columns = sqlColumnNames(imprestCondition);
        expect(columns).toContain("project_id");
        expect(columns).not.toContain("project_name");
    });
});

/** Collects column names referenced by a Drizzle SQL condition (test helper). */
function sqlColumnNames(condition: unknown): string {
    const chunks = ((condition as { queryChunks?: unknown[] } | null)?.queryChunks ?? []) as Array<string | { name?: string; value?: unknown }>;

    return chunks
        .flatMap(chunk => {
            if (typeof chunk === "string") return [chunk];
            if (typeof chunk?.name === "string") return [chunk.name];
            if (Array.isArray(chunk?.value)) return chunk.value.filter((v): v is string => typeof v === "string");
            return [];
        })
        .join(",");
}
