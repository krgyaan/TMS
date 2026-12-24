/// <reference types="jest" />
/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-member-access */
import type { ValidatedUser } from "@/modules/auth/strategies/jwt.strategy";

import { ProjectAccessService } from "./project-access.service";

function createDbMock(selectResponses: unknown[][]) {
    let selectIndex = 0;

    const db = {
        select: jest.fn(() => {
            const rows = selectResponses[selectIndex++] ?? [];
            const chain: any = {
                from: jest.fn(() => chain),
                where: jest.fn(() => chain),
                limit: jest.fn(() => Promise.resolve(rows)),
            };
            return chain;
        }),
    };

    return { db: db as any, select: db.select };
}

function createLogger() {
    return { info: jest.fn(), warn: jest.fn(), error: jest.fn() } as any;
}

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

const operationsTeam = { id: 3, name: "Operations" };
const accountsTeam = { id: 5, name: "Accounts" };
const hrTeam = { id: 8, name: "HR" };
const teamAHasProjects = [{ id: 1 }];

describe("ProjectAccessService.resolveScope", () => {
    it("shows every project to Admin/Super User/Coordinator without an explicit team", async () => {
        for (const roleId of [1, 2, 4]) {
            const { db, select } = createDbMock([]);
            const service = new ProjectAccessService(db);

            const scope = await service.resolveScope(makeUser({ roleId, canSwitchTeams: true }));

            expect(scope).toEqual({ kind: "all" });
            expect(select).not.toHaveBeenCalled();
        }
    });

    it("narrows a privileged user to the requested team", async () => {
        for (const roleId of [1, 4]) {
            const { db } = createDbMock([[operationsTeam], teamAHasProjects]);
            const service = new ProjectAccessService(db);

            const scope = await service.resolveScope(makeUser({ roleId, teamId: 7, canSwitchTeams: true }), operationsTeam.id);

            expect(scope).toEqual({ kind: "team", teamName: "Operations" });
        }
    });

    it("narrows a privileged user to the fixed Accounts project ids", async () => {
        const { db, select } = createDbMock([[accountsTeam]]);
        const service = new ProjectAccessService(db);

        const scope = await service.resolveScope(makeUser({ roleId: 1, canSwitchTeams: true }), accountsTeam.id);

        expect(scope).toEqual({ kind: "ids", ids: [254, 151, 197] });
        // Accounts does not need the "team owns projects" query.
        expect(select).toHaveBeenCalledTimes(1);
    });

    it("shows the fallback project when a privileged user selects a team with no projects", async () => {
        const { db } = createDbMock([[hrTeam], []]);
        const service = new ProjectAccessService(db);

        const scope = await service.resolveScope(makeUser({ roleId: 1, canSwitchTeams: true }), hrTeam.id);

        expect(scope).toEqual({ kind: "ids", ids: [151] });
    });

    it("honors a team override for a non-privileged user allowed to switch teams", async () => {
        const { db } = createDbMock([[operationsTeam], teamAHasProjects]);
        const service = new ProjectAccessService(db);

        const scope = await service.resolveScope(makeUser({ roleId: 3, teamId: 7, canSwitchTeams: true }), operationsTeam.id);

        expect(scope).toEqual({ kind: "team", teamName: "Operations" });
    });

    it("ignores a team override for a user who cannot switch teams", async () => {
        const { db } = createDbMock([[{ id: 7, name: "Team A" }], teamAHasProjects]);
        const service = new ProjectAccessService(db);

        const scope = await service.resolveScope(makeUser({ roleId: 3, teamId: 7, canSwitchTeams: false }), operationsTeam.id);

        expect(scope).toEqual({ kind: "team", teamName: "Team A" });
    });

    it("shows nothing for an unknown requested team", async () => {
        const { db } = createDbMock([[]]);
        const service = new ProjectAccessService(db);

        const scope = await service.resolveScope(makeUser({ roleId: 1, canSwitchTeams: true }), 999);

        expect(scope).toEqual({ kind: "none" });
    });

    it("treats a non-positive team id as no selection", async () => {
        const { db, select } = createDbMock([]);
        const service = new ProjectAccessService(db);

        const scope = await service.resolveScope(makeUser({ roleId: 1, canSwitchTeams: true }), 0);

        expect(scope).toEqual({ kind: "all" });
        expect(select).not.toHaveBeenCalled();
    });
});

describe("ProjectAccessService team switch logging", () => {
    it("logs the switch decision when a team is requested", async () => {
        const logger = createLogger();
        const { db } = createDbMock([[operationsTeam], teamAHasProjects]);
        const service = new ProjectAccessService(db, logger);

        await service.resolveScope(makeUser({ roleId: 1, canSwitchTeams: true }), operationsTeam.id);

        expect(logger.info).toHaveBeenCalledWith(
            "Project access team switch",
            expect.objectContaining({
                userId: 1,
                requestedTeamId: operationsTeam.id,
                honored: true,
                resolvedScope: "team",
                teamName: "Operations",
            })
        );
    });

    it("logs that a non-switcher override was not honored", async () => {
        const logger = createLogger();
        const { db } = createDbMock([[{ id: 7, name: "Team A" }], teamAHasProjects]);
        const service = new ProjectAccessService(db, logger);

        await service.resolveScope(makeUser({ roleId: 3, canSwitchTeams: false }), operationsTeam.id);

        expect(logger.info).toHaveBeenCalledWith(
            "Project access team switch",
            expect.objectContaining({
                requestedTeamId: operationsTeam.id,
                honored: false,
                teamName: "Team A",
            })
        );
    });

    it("does not log when no team was requested", async () => {
        const logger = createLogger();
        const { db } = createDbMock([]);
        const service = new ProjectAccessService(db, logger);

        await service.resolveScope(makeUser({ roleId: 1, canSwitchTeams: true }));

        expect(logger.info).not.toHaveBeenCalled();
    });
});
