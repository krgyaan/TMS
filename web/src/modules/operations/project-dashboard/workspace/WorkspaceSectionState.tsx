import type { ReactNode } from "react";
import { AlertCircle, Inbox } from "lucide-react";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
    Card,
    CardContent,
    CardDescription,
    CardHeader,
    CardTitle,
} from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

import {
    getHttpStatus,
    isForbiddenError,
} from "../helpers/overviewDisplay";

export function WorkspaceSectionHeader({
    title,
    description,
    badge,
    actions,
}: {
    title: string;
    description?: ReactNode;
    badge?: ReactNode;
    actions?: ReactNode;
}) {
    return (
        <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                    <CardTitle className="text-base font-semibold">
                        {title}
                    </CardTitle>
                    {badge}
                </div>
                {description && (
                    <CardDescription className="mt-1">
                        {description}
                    </CardDescription>
                )}
            </div>
            {actions && (
                <div className="flex flex-wrap items-center gap-2">
                    {actions}
                </div>
            )}
        </div>
    );
}

export function WorkspaceSectionLoading({ rows = 3 }: { rows?: number }) {
    return (
        <Card>
            <CardHeader className="pb-4">
                <Skeleton className="h-6 w-48" />
                <Skeleton className="h-4 w-32" />
            </CardHeader>
            <CardContent className="space-y-2">
                {Array.from({ length: rows }).map((_, index) => (
                    <Skeleton key={index} className="h-10 w-full rounded-lg" />
                ))}
            </CardContent>
        </Card>
    );
}

export function WorkspaceSectionEmpty({
    title,
    description,
    action,
    icon,
}: {
    title: string;
    description?: ReactNode;
    action?: ReactNode;
    icon?: ReactNode;
}) {
    return (
        <div className="flex flex-col items-center justify-center gap-2 py-10 text-center text-muted-foreground">
            {icon ?? <Inbox className="h-8 w-8 opacity-40" />}
            <p className="text-sm font-medium text-foreground">{title}</p>
            {description && (
                <p className="max-w-md text-sm">{description}</p>
            )}
            {action && <div className="pt-2">{action}</div>}
        </div>
    );
}

function getSectionErrorMessage(error: unknown): string {
    const status = getHttpStatus(error);

    if (status === 401) {
        return "Your session has expired. Please sign in again.";
    }
    if (status === 404) {
        return "This project data could not be found.";
    }
    return "This section could not be loaded.";
}

export function WorkspaceSectionQueryFallback({
    title,
    description,
    error,
    onRetry,
}: {
    title: string;
    description?: ReactNode;
    error: unknown;
    onRetry?: () => void;
}) {
    const forbidden = isForbiddenError(error);

    return (
        <Card>
            <CardHeader className="pb-4">
                <WorkspaceSectionHeader
                    title={title}
                    description={description}
                />
            </CardHeader>
            <CardContent>
                <Alert variant={forbidden ? "default" : "destructive"}>
                    <AlertCircle className="h-4 w-4" />
                    <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
                        <span>
                            {forbidden
                                ? "You do not have permission to view this section."
                                : getSectionErrorMessage(error)}
                        </span>
                        {!forbidden && onRetry && (
                            <Button
                                variant="outline"
                                size="sm"
                                onClick={onRetry}
                            >
                                Try again
                            </Button>
                        )}
                    </AlertDescription>
                </Alert>
            </CardContent>
        </Card>
    );
}

export function WorkspaceStaleAlert({
    onRetry,
    message = "This section could not be refreshed. Displayed information may be stale.",
}: {
    onRetry?: () => void;
    message?: string;
}) {
    return (
        <Alert>
            <AlertCircle className="h-4 w-4" />
            <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
                <span>{message}</span>
                {onRetry && (
                    <Button variant="outline" size="sm" onClick={onRetry}>
                        Try again
                    </Button>
                )}
            </AlertDescription>
        </Alert>
    );
}
