import { AlertCircle, Lock, RefreshCw, Unlink } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { ProcurementCreationBlock } from "../helpers/procurementCreationGuard";

type BlockedReason = Exclude<ProcurementCreationBlock, null | "loading">;

interface ProcurementCreationBlockedProps {
    reason: BlockedReason;
    entityLabel: string;
    onBack: () => void;
    onRetry?: () => void;
}

const CONTENT: Record<BlockedReason, { title: string; description: string }> = {
    unauthorized: {
        title: "Access denied",
        description: "You do not have permission to create orders for this project.",
    },
    notFound: {
        title: "Project not found",
        description: "This project does not exist or is no longer available.",
    },
    error: {
        title: "Project information unavailable",
        description: "The project details required to create an order could not be loaded.",
    },
    missingTender: {
        title: "No tender linked",
        description: "This project has no linked tender, so an order cannot be created from this screen yet.",
    },
};

export function ProcurementCreationBlocked({ reason, entityLabel, onBack, onRetry }: ProcurementCreationBlockedProps) {
    const { title, description } = CONTENT[reason];
    const Icon = reason === "unauthorized" ? Lock : reason === "missingTender" ? Unlink : AlertCircle;

    return (
        <div className="group relative overflow-hidden rounded-2xl border border-border bg-card p-5">
            <div className="flex items-center gap-5">
                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-destructive/10 text-destructive">
                    <Icon className="h-6 w-6" />
                </div>
                <div className="flex-1 space-y-1">
                    <h3 className="text-lg font-bold">{title}</h3>
                    <p className="text-sm text-muted-foreground leading-relaxed max-w-2xl">
                        {description} You cannot create a {entityLabel} until this is resolved.
                    </p>
                </div>
                <div className="flex items-center gap-2">
                    {reason === "error" && onRetry ? (
                        <Button variant="outline" size="sm" type="button" className="gap-2" onClick={onRetry}>
                            <RefreshCw className="h-4 w-4" />
                            Retry
                        </Button>
                    ) : null}
                    <Button variant="outline" size="sm" type="button" onClick={onBack}>
                        Go to Dashboard
                    </Button>
                </div>
            </div>
        </div>
    );
}
