import type { ValidatedUser } from "@/modules/auth/strategies/jwt.strategy";

/** Roles that can already see every project in the project list: Super User, Admin, Coordinator. */
const PROJECT_LIST_PRIVILEGED_ROLE_IDS = new Set([1, 2, 4]);

/** Accounts team receives a fixed default project list instead of its own projects. */
export const ACCOUNT_TEAM_ID = 5;
export const ACCOUNT_TEAM_NAME = "Accounts";
export const ACCOUNT_PROJECT_IDS = [254, 151, 197] as const;

/** Fallback project shown to teams that do not own any project (e.g. HR). */
export const FALLBACK_PROJECT_ID = 151;

export type ProjectScope = { kind: "all" } | { kind: "ids"; ids: readonly number[] } | { kind: "team"; teamName: string } | { kind: "none" };

export interface ProjectScopeTeam {
    id: number;
    name: string;
}

export function isPrivilegedProjectViewer(user: Pick<ValidatedUser, "roleId">): boolean {
    return user.roleId !== null && PROJECT_LIST_PRIVILEGED_ROLE_IDS.has(user.roleId);
}

/**
 * Accounts is matched by id or name so the rule survives an environment where
 * the team was renamed or re-created with a different id.
 */
export function isAccountTeam(team: ProjectScopeTeam | null): boolean {
    return team !== null && (team.id === ACCOUNT_TEAM_ID || team.name === ACCOUNT_TEAM_NAME);
}

/**
 * Resolves the projects a single team is allowed to see:
 * - Accounts: the fixed default project ids
 * - Other teams: their own team's projects
 * - Teams with no projects at all (e.g. HR): the fallback project
 * - Unresolvable team: nothing
 *
 * Privileged-role handling lives in ProjectAccessService because it depends on
 * whether an explicit team override was requested.
 */
export function resolveTeamProjectScope(team: ProjectScopeTeam | null, teamHasProjects: boolean): ProjectScope {
    if (team === null) return { kind: "none" };
    if (isAccountTeam(team)) return { kind: "ids", ids: ACCOUNT_PROJECT_IDS };
    if (teamHasProjects) return { kind: "team", teamName: team.name };
    return { kind: "ids", ids: [FALLBACK_PROJECT_ID] };
}

/** Single authorization check shared by the project list and overview. */
export function canAccessProject(scope: ProjectScope, project: { id: number; teamName: string | null }): boolean {
    switch (scope.kind) {
        case "all":
            return true;
        case "ids":
            return scope.ids.includes(project.id);
        case "team":
            return project.teamName === scope.teamName;
        case "none":
            return false;
    }
}
