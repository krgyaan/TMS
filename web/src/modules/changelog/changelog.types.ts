export type ChangeCategory = "feature" | "improvement" | "fix";

export interface ChangeItem {
    id: string;
    category: ChangeCategory;
    module: string;
    title: string;
    description: string;
    image?: { src: string; alt: string };
}

export interface ChangelogRelease {
    id: string;
    date: string; // YYYY-MM-DD
    title: string;
    changes: readonly ChangeItem[];
}

export interface ChangelogFilters {
    query: string;
    module: string;
    category: ChangeCategory | "all";
}
