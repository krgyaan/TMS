import type { ProjectListFilters } from "@/services/api/project-dashboard.api";

/**
 * Project Dashboard query keys. Kept free of runtime service imports so the
 * key contract can be unit-tested and reused by mutation invalidations.
 */
export const projectsDashboardKeys = {
    all: ["projects-dashboard"] as const,
    overview: (id: number) =>
        [...projectsDashboardKeys.all, "overview", id] as const,
    imprests: (id: number) =>
        [...projectsDashboardKeys.all, "imprests", id] as const,
    list: () => [...projectsDashboardKeys.all, "list"] as const,
    listFilters: (filters?: ProjectListFilters) =>
        [...projectsDashboardKeys.list(), { filters }] as const,
};
