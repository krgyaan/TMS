import type { DbInstance } from "@/db";
import { DRIZZLE } from "@/db/database.module";
import { projects } from "@/db/schemas/master/projects.schema";
import { teams } from "@/db/schemas/master/teams.schema";
import type { ValidatedUser } from "@/modules/auth/strategies/jwt.strategy";
import { ForbiddenException, Inject, Injectable, Optional } from "@nestjs/common";
import { eq } from "drizzle-orm";
import { WINSTON_MODULE_PROVIDER } from "nest-winston";
import type { Logger } from "winston";

import { canAccessProject, isAccountTeam, isPrivilegedProjectViewer, resolveTeamProjectScope, type ProjectScope, type ProjectScopeTeam } from "./helpers/project-access";

/**
 * Single implementation of the project access policy used by every
 * project-scoped endpoint (list, overview, work orders, imprests, closure):
 * privileged roles 1/2/4, Accounts' fixed project list, same-team ownership, and
 * the fallback project for teams that own no projects (e.g. HR).
 */
@Injectable()
export class ProjectAccessService {
    constructor(
        @Inject(DRIZZLE) private readonly db: DbInstance,
        @Optional()
        @Inject(WINSTON_MODULE_PROVIDER)
        private readonly logger?: Logger
    ) {}

    /**
     * Resolves the projects a user may see. A requested team id is only honored
     * for users allowed to switch teams; everyone else is scoped to their own.
     * Privileged users see every project unless they explicitly pick a team.
     */
    async resolveScope(user: ValidatedUser, requestedTeamId?: number): Promise<ProjectScope> {
        const requested = requestedTeamId != null && Number.isFinite(requestedTeamId) && requestedTeamId > 0 ? requestedTeamId : undefined;
        const canOverride = requested !== undefined && Boolean(user.canSwitchTeams);

        // Admin/Super User without an explicit team selection → all projects.
        if (isPrivilegedProjectViewer(user) && !canOverride) {
            return { kind: "all" };
        }

        const teamId = canOverride ? requested : user.teamId;
        const team = await this.resolveTeam(teamId);
        // Accounts has a fixed list, so skip the extra "does it own projects" query.
        const teamHasProjects = team && !isAccountTeam(team) ? await this.teamHasProjects(team.name) : false;
        const scope = resolveTeamProjectScope(team, teamHasProjects);

        if (requested !== undefined) {
            this.logger?.info("Project access team switch", {
                userId: user.id,
                role: user.role,
                roleId: user.roleId,
                canSwitchTeams: Boolean(user.canSwitchTeams),
                ownTeamId: user.teamId,
                requestedTeamId: requested,
                honored: canOverride,
                resolvedScope: scope.kind,
                teamName: team?.name ?? null,
            });
        }

        return scope;
    }

    async assertProjectAccess(project: { id: number; teamName: string | null }, user: ValidatedUser, requestedTeamId?: number): Promise<void> {
        const scope = await this.resolveScope(user, requestedTeamId);
        if (canAccessProject(scope, project)) return;

        throw new ForbiddenException("You do not have access to this project");
    }

    private async resolveTeam(teamId: number | null | undefined): Promise<ProjectScopeTeam | null> {
        if (!teamId) return null;

        const [team] = await this.db.select({ id: teams.id, name: teams.name }).from(teams).where(eq(teams.id, teamId)).limit(1);

        return team ?? null;
    }

    private async teamHasProjects(teamName: string): Promise<boolean> {
        const [project] = await this.db.select({ id: projects.id }).from(projects).where(eq(projects.teamName, teamName)).limit(1);

        return project !== undefined;
    }
}
