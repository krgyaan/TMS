/**
 * Stage 1 (TL / Admin) approval policy for Purchase Orders and Vendor Work Orders.
 *
 * This is the single source of truth for "who may submit Stage 1" and it is
 * shared by the PO and WO approval services plus both detail endpoints (which
 * expose `canTlApprove` to the UI). Keep it free of Nest/Drizzle imports so it
 * can be unit-tested directly.
 *
 * Rules:
 * - Nobody may act on an order they raised themselves (approve, reject or
 *   request edits).
 * - Super User may act on any order except their own.
 * - Admin may act only on orders raised by their own team.
 * - Team Leader may act only on their own team's orders AND only when the
 *   raiser is not a Team Leader / Admin / Super User (those escalate to Admin).
 * - Every other role may never act.
 */

export type Stage1Role = "super" | "admin" | "team-leader" | "other" | "unknown";

export interface Stage1Actor {
    id: number | null | undefined;
    roleId?: number | null;
    roleName?: string | null;
    teamId?: number | null;
}

export interface Stage1OrderContext {
    raisedById?: number | null;
    raiserRoleId?: number | null;
    raiserRoleName?: string | null;
    creatorTeamId?: number | null;
}

export type Stage1DenyReason =
    | "unauthenticated"
    | "self"
    | "role"
    | "raiser-role"
    | "team";

export interface Stage1Decision {
    allowed: boolean;
    reason: Stage1DenyReason | null;
    message: string;
}

const ALLOWED: Stage1Decision = { allowed: true, reason: null, message: "" };

function deny(reason: Stage1DenyReason, message: string): Stage1Decision {
    return { allowed: false, reason, message };
}

function toNumber(value: number | null | undefined): number | null {
    if (value == null) return null;
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
}

/** Normalise a role from either its numeric id (1/2/3) or its display name. */
export function normalizeStage1Role(
    roleId?: number | null,
    roleName?: string | null
): Stage1Role {
    const id = toNumber(roleId);
    if (id === 1) return "super";
    if (id === 2) return "admin";
    if (id === 3) return "team-leader";

    const name = (roleName ?? "")
        .trim()
        .toLowerCase()
        .replace(/[_-]+/g, " ")
        .replace(/\s+/g, " ");

    if (name === "super user" || name === "superuser") return "super";
    if (name === "admin") return "admin";
    if (name === "team leader" || name === "teamleader") return "team-leader";

    return id != null || name.length > 0 ? "other" : "unknown";
}

function isSameTeam(
    actorTeamId?: number | null,
    creatorTeamId?: number | null
): boolean {
    const actorTeam = toNumber(actorTeamId);
    const creatorTeam = toNumber(creatorTeamId);
    return actorTeam != null && creatorTeam != null && actorTeam === creatorTeam;
}

const TEAM_DENIED_MESSAGE =
    "Only an Admin of the raiser's team, a Team Leader of the raiser's team (when the order was not raised by a Team Leader or Admin), or a Super User can submit Stage 1 approval.";

const RAISER_ROLE_DENIED_MESSAGE =
    "This order was raised by a Team Leader, Admin, or Super User, so only an Admin of the raiser's team or a Super User can submit Stage 1 approval.";

export function evaluateStage1Approval(
    actor: Stage1Actor | null | undefined,
    order: Stage1OrderContext
): Stage1Decision {
    if (!actor || actor.id == null) {
        return deny(
            "unauthenticated",
            "Authentication is required to submit Stage 1 approval."
        );
    }

    const actorId = Number(actor.id);
    const raisedById = toNumber(order.raisedById);

    // Never allow self approval / self rejection / self edit-request, even for
    // a Super User or an Admin.
    if (raisedById != null && actorId === raisedById) {
        return deny(
            "self",
            "You cannot approve, reject, or request edits on an order you raised yourself."
        );
    }

    const actorRole = normalizeStage1Role(actor.roleId, actor.roleName);

    if (actorRole === "super") {
        return ALLOWED;
    }

    if (actorRole === "unknown" || actorRole === "other") {
        return deny(
            "role",
            "Your role is not permitted to submit Stage 1 approval."
        );
    }

    const sameTeam = isSameTeam(actor.teamId, order.creatorTeamId);

    if (actorRole === "admin") {
        // Admin approves only within the raiser's own team.
        return sameTeam ? ALLOWED : deny("team", TEAM_DENIED_MESSAGE);
    }

    // Team Leader
    const raiserRole = normalizeStage1Role(
        order.raiserRoleId,
        order.raiserRoleName
    );

    if (
        raiserRole === "super" ||
        raiserRole === "admin" ||
        raiserRole === "team-leader"
    ) {
        // Orders raised by a TL/Admin/Super User escalate to Admin.
        return deny("raiser-role", RAISER_ROLE_DENIED_MESSAGE);
    }

    return sameTeam ? ALLOWED : deny("team", TEAM_DENIED_MESSAGE);
}
