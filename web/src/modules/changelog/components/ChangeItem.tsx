import { Badge } from "@/components/ui/badge";
import { CircleCheck, Sparkles, Wrench } from "lucide-react";
import type { ChangeItem as ChangeItemData } from "../changelog.types";

import { CATEGORY_LABELS } from "../changelog.data";

const categoryStyles = {
    feature: {
        icon: Sparkles,
        className: "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-300",
    },
    improvement: {
        icon: CircleCheck,
        className: "border-blue-200 bg-blue-50 text-blue-800 dark:border-blue-900 dark:bg-blue-950/60 dark:text-blue-300",
    },
    fix: {
        icon: Wrench,
        className: "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900 dark:bg-amber-950/60 dark:text-amber-300",
    },
};

export function ChangeItem({ change }: { change: ChangeItemData }) {
    const { icon: Icon, className } = categoryStyles[change.category];

    return (
        <li className="space-y-2 py-4 first:pt-0 last:pb-0">
            <div className="flex flex-wrap items-center gap-2">
                <Badge variant="outline" className={className}>
                    <Icon aria-hidden="true" className="size-3" />
                    {CATEGORY_LABELS[change.category]}
                </Badge>
                <Badge variant="secondary">{change.module}</Badge>
            </div>
            <h3 className="text-sm font-semibold sm:text-base">{change.title}</h3>
            <p className="text-sm leading-relaxed text-muted-foreground">{change.description}</p>
            {change.image && (
                <img src={change.image.src} alt={change.image.alt} loading="lazy" className="mt-3 max-h-80 max-w-full rounded-lg border object-contain" />
            )}
        </li>
    );
}
