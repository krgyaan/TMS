import { canAccessProjectTeam, isPrivilegedProjectViewer } from "./project-access";

describe("isPrivilegedProjectViewer", () => {
    it("allows Super User and Admin role ids", () => {
        expect(isPrivilegedProjectViewer({ roleId: 1 })).toBe(true);
        expect(isPrivilegedProjectViewer({ roleId: 2 })).toBe(true);
    });

    it("does not treat team or self scoped roles as privileged", () => {
        expect(isPrivilegedProjectViewer({ roleId: 3 })).toBe(false);
        expect(isPrivilegedProjectViewer({ roleId: 5 })).toBe(false);
        expect(isPrivilegedProjectViewer({ roleId: null })).toBe(false);
    });
});

describe("canAccessProjectTeam", () => {
    it("allows a user whose team owns the project", () => {
        expect(canAccessProjectTeam("Team A", "Team A")).toBe(true);
    });

    it("denies a user from a different team", () => {
        expect(canAccessProjectTeam("Team A", "Team B")).toBe(false);
    });

    it("always allows the shared IT and BD teams", () => {
        expect(canAccessProjectTeam("IT", "Team A")).toBe(true);
        expect(canAccessProjectTeam("BD", null)).toBe(true);
    });

    it("denies when the user's team cannot be resolved", () => {
        expect(canAccessProjectTeam("Team A", null)).toBe(false);
    });

    it("denies projects with no team rather than defaulting to open access", () => {
        expect(canAccessProjectTeam(null, "Team A")).toBe(false);
        expect(canAccessProjectTeam(null, null)).toBe(false);
    });

    it("is exact, not case-insensitive, matching the project list policy", () => {
        expect(canAccessProjectTeam("Team A", "team a")).toBe(false);
    });
});
