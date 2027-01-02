import type { ChangelogFilters, ChangelogRelease } from "./changelog.types";

export function filterReleases(releases: readonly ChangelogRelease[], filters: ChangelogFilters): ChangelogRelease[] {
    const query = filters.query.trim().toLocaleLowerCase();
    return releases.flatMap(release => {
        const releaseMatch = [release.id, release.date, release.title].join(" ").toLocaleLowerCase().includes(query);
        const changes = release.changes.filter(change => {
            if (filters.category !== "all" && change.category !== filters.category) return false;
            if (filters.module !== "all" && change.module !== filters.module) return false;
            return releaseMatch || [change.title, change.description, change.module, change.category].join(" ").toLocaleLowerCase().includes(query);
        });
        return changes.length ? [{ ...release, changes }] : [];
    });
}

export function formatReleaseDate(date: string): string {
    return new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(
        new Date(`${date}T00:00:00Z`)
    );
}

export function getModules(releases: readonly ChangelogRelease[]): string[] {
    return Array.from(new Set(releases.flatMap(release => release.changes.map(change => change.module)))).sort((a, b) => a.localeCompare(b));
}
