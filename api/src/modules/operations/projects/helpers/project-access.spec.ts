import { ACCOUNT_PROJECT_IDS, FALLBACK_PROJECT_ID, canAccessProject, isAccountTeam, isPrivilegedProjectViewer, resolveTeamProjectScope } from "./project-access";

describe("isPrivilegedProjectViewer", () => {
    it("allows Super User, Admin and Coordinator role ids", () => {
        expect(isPrivilegedProjectViewer({ roleId: 1 })).toBe(true);
        expect(isPrivilegedProjectViewer({ roleId: 2 })).toBe(true);
        expect(isPrivilegedProjectViewer({ roleId: 4 })).toBe(true);
    });

    it("does not treat team or self scoped roles as privileged", () => {
        expect(isPrivilegedProjectViewer({ roleId: 3 })).toBe(false);
        expect(isPrivilegedProjectViewer({ roleId: 5 })).toBe(false);
        expect(isPrivilegedProjectViewer({ roleId: null })).toBe(false);
    });
});

describe("isAccountTeam", () => {
    it("matches the Accounts team by id or name", () => {
        expect(isAccountTeam({ id: 5, name: "Accounts" })).toBe(true);
        expect(isAccountTeam({ id: 99, name: "Accounts" })).toBe(true);
        expect(isAccountTeam({ id: 5, name: "Renamed" })).toBe(true);
    });

    it("does not match other teams or a missing team", () => {
        expect(isAccountTeam({ id: 3, name: "Operations" })).toBe(false);
        expect(isAccountTeam(null)).toBe(false);
    });
});

describe("resolveTeamProjectScope", () => {
    it("shows nothing when the team cannot be resolved", () => {
        expect(resolveTeamProjectScope(null, true)).toEqual({ kind: "none" });
    });

    it("shows only the fixed project ids to the Accounts team", () => {
        expect(resolveTeamProjectScope({ id: 5, name: "Accounts" }, true)).toEqual({
            kind: "ids",
            ids: ACCOUNT_PROJECT_IDS,
        });
    });

    it("shows the team's own projects when the team owns projects", () => {
        expect(resolveTeamProjectScope({ id: 3, name: "Operations" }, true)).toEqual({
            kind: "team",
            teamName: "Operations",
        });
    });

    it("falls back to project 151 when the team owns no projects", () => {
        expect(resolveTeamProjectScope({ id: 8, name: "HR" }, false)).toEqual({
            kind: "ids",
            ids: [FALLBACK_PROJECT_ID],
        });
    });

    it("does not share IT/BD projects implicitly", () => {
        expect(resolveTeamProjectScope({ id: 3, name: "Operations" }, true)).toEqual({
            kind: "team",
            teamName: "Operations",
        });
        expect(canAccessProject({ kind: "team", teamName: "Operations" }, { id: 1, teamName: "IT" })).toBe(false);
        expect(canAccessProject({ kind: "team", teamName: "Operations" }, { id: 1, teamName: "BD" })).toBe(false);
    });
});

describe("canAccessProject", () => {
    it("allows every project for the all scope", () => {
        expect(canAccessProject({ kind: "all" }, { id: 42, teamName: "Anything" })).toBe(true);
    });

    it("allows only ids listed in a fixed scope", () => {
        const scope = { kind: "ids", ids: ACCOUNT_PROJECT_IDS } as const;

        expect(canAccessProject(scope, { id: 254, teamName: "Operations" })).toBe(true);
        expect(canAccessProject(scope, { id: 151, teamName: "AC" })).toBe(true);
        expect(canAccessProject(scope, { id: 197, teamName: "Private" })).toBe(true);
        expect(canAccessProject(scope, { id: 1, teamName: "Accounts" })).toBe(false);
    });

    it("matches team ownership exactly", () => {
        const scope = { kind: "team", teamName: "Team A" } as const;

        expect(canAccessProject(scope, { id: 1, teamName: "Team A" })).toBe(true);
        expect(canAccessProject(scope, { id: 1, teamName: "Team B" })).toBe(false);
        expect(canAccessProject(scope, { id: 1, teamName: "team a" })).toBe(false);
        expect(canAccessProject(scope, { id: 1, teamName: null })).toBe(false);
    });

    it("denies everything for the none scope", () => {
        expect(canAccessProject({ kind: "none" }, { id: 151, teamName: "Team A" })).toBe(false);
    });
});
