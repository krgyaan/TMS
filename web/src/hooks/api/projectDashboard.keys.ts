import type { ProjectListFilters } from "@/services/api/project-dashboard.api";

/**
 * Project Dashboard query keys. Kept free of runtime service imports so the
 * key contract can be unit-tested and reused by mutation invalidations.
 */
export const projectsDashboardKeys = {
    all: ["projects-dashboard"] as const,
    overview: (id: number, teamId?: number | null) => {
        const base = [...projectsDashboardKeys.all, "overview", id] as const;
        return teamId != null ? ([...base, teamId] as const) : base;
    },
    imprests: (id: number) =>
        [...projectsDashboardKeys.all, "imprests", id] as const,
    list: () => [...projectsDashboardKeys.all, "list"] as const,
    listFilters: (filters?: ProjectListFilters) =>
        [...projectsDashboardKeys.list(), { filters }] as const,
};

/**
 * Narrows a project overview invalidation to a single project when the
 * mutation exposes a usable project id. Falls back to the whole dashboard
 * prefix only when the identifier is genuinely unavailable.
 */
export const overviewInvalidationKey = (
    projectId: unknown,
): readonly unknown[] => {
    const parsed = Number(projectId);
    return Number.isFinite(parsed) && parsed > 0
        ? projectsDashboardKeys.overview(parsed)
        : projectsDashboardKeys.all;
};

/**
 * Reads a project id from a mutation payload/response without assuming a
 * concrete DTO shape. Returns `undefined` when the id is genuinely absent so
 * callers fall back to the dashboard prefix.
 */
export const projectIdFromPayload = (payload: unknown): unknown =>
    (payload as { projectId?: unknown } | null | undefined)?.projectId ?? undefined;
