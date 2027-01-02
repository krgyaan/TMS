import type { ChangeCategory, ChangelogRelease } from "./changelog.types";

import releases from "./changelog.releases.json" with { type: "json" };

// The release-note publishing CLI validates this data before updating it.
export const CHANGELOG_RELEASES: readonly ChangelogRelease[] = releases as ChangelogRelease[];

export const LATEST_RELEASE: ChangelogRelease | undefined = CHANGELOG_RELEASES[0];

export const CATEGORY_LABELS: Record<ChangeCategory, string> = {
    feature: "New feature",
    improvement: "Improvement",
    fix: "Bug fix",
};
