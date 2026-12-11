import { AlertCircle, ArrowLeft, Eye } from "lucide-react";
import { Link, useNavigate } from "react-router-dom";

import { paths } from "@/app/routes/paths";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useProjectOverview } from "@/hooks/api/useProjectDashboard";
import {
    getHttpStatus,
    isBlockingOverviewError,
} from "../helpers/overviewDisplay";

const ORDER_NATURE_LABELS: Record<string, string> = {
    supply: "Supply",
    service: "Service",
    sitc: "SITC",
};

function getOrderNatureLabel(value: string | null | undefined): string | null {
    if (!value) return null;
    return ORDER_NATURE_LABELS[value] ?? value;
}

function getErrorMessage(error: unknown): string {
    const status = getHttpStatus(error);

    if (status === 401) {
        return "Your session has expired. Please sign in again.";
    }
    if (status === 403) {
        return "You do not have access to this project's details.";
    }
    if (status === 404) {
        return "Project details could not be found.";
    }
    return "Project details could not be loaded.";
}

interface ProjectWorkspaceHeaderProps {
    projectId: number | null;
}

/**
 * Persistent project identity for the Project Workspace.
 *
 * Reads the existing `/projects/:id/overview` query (shared React Query cache)
 * and never invents status, manager, deadline or client fields.
 */
export function ProjectWorkspaceHeader({
    projectId,
}: ProjectWorkspaceHeaderProps) {
    const navigate = useNavigate();
    const resolvedProjectId =
        projectId !== null && Number.isFinite(projectId) && projectId > 0
            ? projectId
            : 0;
    const validProjectId = resolvedProjectId > 0;

    const { data: overview, isLoading, isError, error, refetch } =
        useProjectOverview(resolvedProjectId);

    const blockingError =
        isError && (isBlockingOverviewError(error) || !overview);
    const project = blockingError ? null : overview?.project;
    const projectName = project?.projectName?.trim()
        ? project.projectName
        : validProjectId
          ? `Project #${resolvedProjectId}`
          : "Project unavailable";
    const projectCode = project?.projectCode?.trim() || null;
    const teamName = project?.teamName?.trim() || null;
    const poNo = project?.poNo?.trim() || null;
    const orderNature = blockingError
        ? null
        : getOrderNatureLabel(overview?.woBasicDetail?.orderNature);

    return (
        <div className="min-w-0">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0 space-y-1">
                    <Button
                        asChild
                        variant="ghost"
                        size="sm"
                        className="-ml-2 h-7 w-fit gap-1.5 px-2 text-muted-foreground hover:text-foreground"
                    >
                        <Link to={paths.operations.projectListPage}>
                            <ArrowLeft className="h-4 w-4" />
                            Back to Project Dashboard
                        </Link>
                    </Button>

                    {isLoading ? (
                        <>
                            <Skeleton className="h-7 w-64 max-w-full" />
                            <Skeleton className="h-4 w-80 max-w-full" />
                        </>
                    ) : (
                        <>
                            <div className="flex min-w-0 flex-wrap items-center gap-2">
                                <h1
                                    className="truncate text-xl font-semibold tracking-tight text-foreground"
                                    title={projectName}
                                >
                                    {projectName}
                                </h1>
                                {orderNature && (
                                    <Badge variant="secondary">
                                        {orderNature}
                                    </Badge>
                                )}
                            </div>
                            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
                                <span>
                                    Code{" "}
                                    <span className="font-mono text-foreground">
                                        {projectCode || "—"}
                                    </span>
                                </span>
                                <span aria-hidden="true">·</span>
                                <span>
                                    Team{" "}
                                    <span className="text-foreground">
                                        {teamName || "—"}
                                    </span>
                                </span>
                                {poNo && (
                                    <>
                                        <span aria-hidden="true">·</span>
                                        <span>
                                            PO{" "}
                                            <span className="font-mono text-foreground">
                                                {poNo}
                                            </span>
                                        </span>
                                    </>
                                )}
                            </div>
                        </>
                    )}
                </div>

                {validProjectId && (
                    <Button
                        variant="outline"
                        size="sm"
                        className="shrink-0 gap-2 self-start"
                        onClick={() =>
                            navigate(
                                paths.operations.projectShowPage(
                                    resolvedProjectId,
                                ),
                            )
                        }
                    >
                        <Eye className="h-4 w-4" />
                        View Full Details
                    </Button>
                )}
            </div>

            {!validProjectId && (
                <Alert variant="destructive" className="mt-3">
                    <AlertCircle className="h-4 w-4" />
                    <AlertDescription>
                        No project selected. Please open a project from the
                        projects list.
                    </AlertDescription>
                </Alert>
            )}

            {validProjectId && isError && (
                <Alert
                    variant={
                        blockingError || !overview?.project
                            ? "destructive"
                            : "default"
                    }
                    className="mt-3"
                >
                    <AlertCircle className="h-4 w-4" />
                    <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
                        <span>
                            {blockingError
                                ? getErrorMessage(error)
                                : overview?.project
                                  ? "Project details could not be refreshed. Displayed information may be stale."
                                  : getErrorMessage(error)}
                        </span>
                        <Button
                            variant="outline"
                            size="sm"
                            onClick={() => void refetch()}
                        >
                            Try again
                        </Button>
                    </AlertDescription>
                </Alert>
            )}
        </div>
    );
}
