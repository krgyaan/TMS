import { memo } from "react";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

interface StatusPillProps {
    status: string | null | undefined;
    className?: string;
}

const SECONDARY_STATUS_SET = new Set([
    "active",
    "finalized",
    "done",
    "joined",
    "selected",
    "selected for director interview",
    "shortlisted",
    "pruning cleared",
    "interested",
    "offer released",
    "accepted",
    "paid",
    "approved",
    "completed",
]);

const DESTRUCTIVE_STATUS_SET = new Set([
    "rejected",
    "pruning rejected",
    "not interested",
    "perpetually not reachable",
    "did not join",
    "offer declined",
    "cancelled",
    "no show",
    "not started",
]);

const DEFAULT_STATUS_SET = new Set(["filled", "position closed"]);

/**
 * Semantic status pill reusing the existing Badge component and O(1) Set lookups.
 */
export const StatusPill = memo(function StatusPill({
    status,
    className,
}: StatusPillProps) {
    if (!status) return <span className="text-muted-foreground">—</span>;

    const normalized = status.trim().toLowerCase();

    let variant: "default" | "secondary" | "destructive" | "outline" = "outline";
    if (SECONDARY_STATUS_SET.has(normalized)) {
        variant = "secondary";
    } else if (DESTRUCTIVE_STATUS_SET.has(normalized)) {
        variant = "destructive";
    } else if (DEFAULT_STATUS_SET.has(normalized)) {
        variant = "default";
    }

    return (
        <Badge
            variant={variant}
            className={cn("rec-status-pill whitespace-nowrap", className)}
        >
            {status}
        </Badge>
    );
});
