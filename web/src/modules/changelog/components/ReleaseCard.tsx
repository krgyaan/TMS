import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { ChangelogRelease } from "../changelog.types";
import { formatReleaseDate } from "../changelog.utils";
import { ChangeItem } from "./ChangeItem";

export function ReleaseCard({ release, isLatest }: { release: ChangelogRelease; isLatest: boolean }) {
    return (
        <article className="relative pl-5 sm:pl-8">
            <span aria-hidden="true" className="absolute left-0 top-8 size-3 -translate-x-1/2 rounded-full border-2 border-background bg-primary ring-1 ring-border" />
            <Card className="overflow-hidden">
                <CardHeader className="gap-2 border-b">
                    <div className="flex flex-wrap items-center gap-2">
                        <time dateTime={release.date} className="text-sm text-muted-foreground">{formatReleaseDate(release.date)}</time>
                        {isLatest && <Badge>Latest release</Badge>}
                        <Badge variant="outline" className="font-mono">{release.id}</Badge>
                    </div>
                    <CardTitle className="text-lg sm:text-xl">{release.title}</CardTitle>
                </CardHeader>
                <CardContent>
                    <ul className="divide-y">{release.changes.map(change => <ChangeItem key={change.id} change={change} />)}</ul>
                </CardContent>
            </Card>
        </article>
    );
}
