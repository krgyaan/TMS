import { useEffect, useMemo, useState } from "react";
import { Search, Sparkles } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { DocumentTitle } from "@/components/document-title";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { CATEGORY_LABELS, CHANGELOG_RELEASES, LATEST_RELEASE } from "./changelog.data";
import type { ChangelogFilters } from "./changelog.types";
import { filterReleases, getModules } from "./changelog.utils";
import { ReleaseCard } from "./components/ReleaseCard";
import { useChangelogUnread } from "./useChangelogUnread";

const modules = getModules(CHANGELOG_RELEASES);
const initialFilters: ChangelogFilters = { query: "", module: "all", category: "all" };

export default function ChangelogPage() {
    const [filters, setFilters] = useState<ChangelogFilters>(initialFilters);
    const { markLatestSeen } = useChangelogUnread();

    useEffect(() => {
        markLatestSeen();
    }, [markLatestSeen]);

    const releases = useMemo(() => filterReleases(CHANGELOG_RELEASES, filters), [filters]);
    const changeCount = releases.reduce((sum, release) => sum + release.changes.length, 0);

    return (
        <section className="mx-auto max-w-4xl space-y-6 pb-8" aria-labelledby="changelog-title">
            <DocumentTitle title="What's New | TMS" />
            <div className="rounded-xl border bg-card p-5 sm:p-8">
                <div className="mb-4 flex size-11 items-center justify-center rounded-xl bg-primary/10 text-primary">
                    <Sparkles aria-hidden="true" className="size-6" />
                </div>
                <h1 id="changelog-title" className="text-2xl font-bold tracking-tight sm:text-3xl">What's New</h1>
                <p className="mt-2 max-w-xl text-sm leading-relaxed text-muted-foreground sm:text-base">
                    Explore new features, improvements and fixes in TMS, organized by release.
                </p>
                {LATEST_RELEASE && <Badge variant="outline" className="mt-4 font-mono">Latest: {LATEST_RELEASE.id}</Badge>}
            </div>

            <div className="space-y-3">
                <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_10rem_10rem]">
                    <div className="relative">
                        <Search aria-hidden="true" className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                        <Input
                            className="pl-9"
                            type="search"
                            aria-label="Search release notes"
                            placeholder="Search updates..."
                            value={filters.query}
                            onChange={event => setFilters(current => ({ ...current, query: event.target.value }))}
                        />
                    </div>
                    <Select value={filters.module} onValueChange={module => setFilters(current => ({ ...current, module }))}>
                        <SelectTrigger aria-label="Filter by module" className="w-full"><SelectValue /></SelectTrigger>
                        <SelectContent>
                            <SelectItem value="all">All modules</SelectItem>
                            {modules.map(module => <SelectItem key={module} value={module}>{module}</SelectItem>)}
                        </SelectContent>
                    </Select>
                    <Select value={filters.category} onValueChange={category => setFilters(current => ({ ...current, category: category as ChangelogFilters["category"] }))}>
                        <SelectTrigger aria-label="Filter by category" className="w-full"><SelectValue /></SelectTrigger>
                        <SelectContent>
                            <SelectItem value="all">All categories</SelectItem>
                            {Object.entries(CATEGORY_LABELS).map(([key, label]) => <SelectItem key={key} value={key}>{label}</SelectItem>)}
                        </SelectContent>
                    </Select>
                </div>
                <p className="text-xs text-muted-foreground" role="status">
                    {changeCount} {changeCount === 1 ? "update" : "updates"} across {releases.length} {releases.length === 1 ? "release" : "releases"}
                </p>
            </div>

            {releases.length ? (
                <div className="ml-1.5 space-y-6 border-l sm:ml-3">
                    {releases.map(release => <ReleaseCard key={release.id} release={release} isLatest={release.id === LATEST_RELEASE?.id} />)}
                </div>
            ) : (
                <div className="rounded-lg border border-dashed p-8 text-center">
                    <p className="font-medium">No matching updates</p>
                    <p className="mt-1 text-sm text-muted-foreground">Try a different search or clear your filters.</p>
                    <Button variant="outline" className="mt-4" onClick={() => setFilters(initialFilters)}>Clear filters</Button>
                </div>
            )}
        </section>
    );
}
