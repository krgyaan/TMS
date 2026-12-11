import type { DbInstance } from "@/db";
import { DRIZZLE } from "@/db/database.module";
import { teams } from "@/db/schemas/master/teams.schema";
import type { ValidatedUser } from "@/modules/auth/strategies/jwt.strategy";
import { ForbiddenException, Inject, Injectable } from "@nestjs/common";
import { eq } from "drizzle-orm";

import { canAccessProjectTeam, isPrivilegedProjectViewer } from "./helpers/project-access";

/**
 * Single implementation of the project access policy used by every
 * project-scoped endpoint (overview, work orders, imprests, closure documents):
 * privileged roles 1/2, same-team ownership, and the shared IT/BD projects.
 * Unresolved teams and missing/unknown project teams are denied.
 */
@Injectable()
export class ProjectAccessService {
    constructor(@Inject(DRIZZLE) private readonly db: DbInstance) {}

    async assertProjectAccess(projectTeamName: string | null, user: ValidatedUser): Promise<void> {
        if (isPrivilegedProjectViewer(user)) return;

        const userTeamName = await this.resolveTeamName(user.teamId);
        if (canAccessProjectTeam(projectTeamName, userTeamName)) return;

        throw new ForbiddenException("You do not have access to this project");
    }

    private async resolveTeamName(teamId: number | null | undefined): Promise<string | null> {
        if (!teamId) return null;

        const [team] = await this.db.select({ name: teams.name }).from(teams).where(eq(teams.id, teamId)).limit(1);

        return team?.name ?? null;
    }
}
