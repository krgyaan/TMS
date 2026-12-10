/// <reference types="jest" />
/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-argument */
import { ForbiddenException, NotFoundException } from "@nestjs/common";

import type { ValidatedUser } from "@/modules/auth/strategies/jwt.strategy";
import { ProjectDashboardService } from "./project-dashboard.service";

function createDbMock(selectResponses: unknown[][]) {
    let selectIndex = 0;
    const execute = jest.fn().mockResolvedValue({ rows: [] });

    const db = {
        select: jest.fn(() => {
            const rows = selectResponses[selectIndex++] ?? [];
            const chain: any = {
                from: jest.fn(() => chain),
                where: jest.fn(() => chain),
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
        const { db, execute, select } = createDbMock([[projectRow]]);
        const service = new ProjectDashboardService(db, logger);

        const result = await service.getOverview(1, makeUser({ roleId: 1 }));

        expect(select).toHaveBeenCalledTimes(1);
        expect(execute).toHaveBeenCalledTimes(5);
        expect(result.financials.invoiceReceived.totals).toEqual({
            preGst: "0.00",
            gst: "0.00",
            total: "0.00",
            invoiceCount: 0,
        });
        expect(result.financials.invoiceReceived.employeeImprestInvoices).toEqual({
            availability: "unavailable",
            amounts: null,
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
            approvedImprests: "0.00",
            amount: "0.00",
        });
    });

    it("allows a user whose team owns the project", async () => {
        const { db, execute } = createDbMock([[projectRow], [{ name: "Team A" }]]);
        const service = new ProjectDashboardService(db, logger);

        await expect(service.getOverview(1, makeUser())).resolves.toBeDefined();
        expect(execute).toHaveBeenCalledTimes(5);
    });

    it("rejects a cross-team user before any financial aggregation", async () => {
        const { db, execute } = createDbMock([[{ ...projectRow, teamName: "Team B" }], [{ name: "Team A" }]]);
        const service = new ProjectDashboardService(db, logger);

        await expect(service.getOverview(1, makeUser())).rejects.toThrow(ForbiddenException);
        // No financial aggregate (imprests, procurement, payments, invoices) ran.
        expect(execute).not.toHaveBeenCalled();
    });

    it("allows the shared IT and BD project teams", async () => {
        for (const teamName of ["IT", "BD"]) {
            const { db } = createDbMock([[{ ...projectRow, teamName }], [{ name: "Team A" }]]);
            const service = new ProjectDashboardService(db, logger);

            await expect(service.getOverview(1, makeUser())).resolves.toBeDefined();
        }
    });

    it("fails safely when the user's team cannot be resolved", async () => {
        const { db, execute } = createDbMock([[projectRow], []]);
        const service = new ProjectDashboardService(db, logger);

        await expect(service.getOverview(1, makeUser())).rejects.toThrow(ForbiddenException);
        expect(execute).not.toHaveBeenCalled();
    });

    it("returns 404 conventions for a nonexistent project without aggregation", async () => {
        const { db, execute } = createDbMock([[]]);
        const service = new ProjectDashboardService(db, logger);

        await expect(service.getOverview(999, makeUser({ roleId: 1 }))).rejects.toThrow(NotFoundException);
        expect(execute).not.toHaveBeenCalled();
    });
});
