import type { ValidatedUser } from "@/modules/auth/strategies/jwt.strategy";

/** Roles that can already see every project in the project list. */
const PROJECT_LIST_PRIVILEGED_ROLE_IDS = new Set([1, 2]);

/** Teams that the project list exposes to every authenticated user. */
const SHARED_PROJECT_TEAMS = new Set(["IT", "BD"]);

export function isPrivilegedProjectViewer(user: Pick<ValidatedUser, "roleId">): boolean {
    return user.roleId !== null && PROJECT_LIST_PRIVILEGED_ROLE_IDS.has(user.roleId);
}

/**
 * Mirrors the project-list scoping in ProjectDashboardService.getProjectList:
 * non-privileged users only see projects owned by their team, plus the shared
 * IT and BD teams. Kept as a pure function so the rule is unit-testable.
 */
export function canAccessProjectTeam(projectTeamName: string | null, userTeamName: string | null): boolean {
    if (projectTeamName !== null && SHARED_PROJECT_TEAMS.has(projectTeamName)) {
        return true;
    }

    return userTeamName !== null && projectTeamName === userTeamName;
}
