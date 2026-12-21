import { Fragment } from "react";
import { AlertCircle, ArrowLeft, ChevronDown, Plus } from "lucide-react";
import { Link, useNavigate } from "react-router-dom";

import { paths } from "@/app/routes/paths";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { useAuth } from "@/contexts/AuthContext";
import { useProjectOverview } from "@/hooks/api/useProjectDashboard";
import { useHasWCInsurance } from "@/hooks/api/useProjectInsurance";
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

interface CreateAction {
    label: string;
    path: string;
    disabled?: boolean;
    disabledReason?: string;
}

interface CreateActionGroup {
    label: string;
    items: CreateAction[];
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
    const { hasPermission } = useAuth();

    const blockingError =
        isError && (isBlockingOverviewError(error) || !overview);
    const insuranceRequired = blockingError
        ? true
        : (overview?.project?.insuranceRequired ?? true);
    const { hasWC, isLoading: isWCLoading } = useHasWCInsurance(
        resolvedProjectId,
        insuranceRequired,
    );
    const canCreateRfq =
        hasPermission("ops.rfqs", "create") &&
        hasPermission("ops.rfqs", "read");
    const createDisabled = isLoading || blockingError || !overview;
    const procurementDisabled =
        createDisabled || isWCLoading || !hasWC;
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

    const wcDisabledReason =
        procurementDisabled && !createDisabled
            ? "A valid WC insurance policy is required"
            : undefined;
    const createActionGroups: CreateActionGroup[] = [
        {
            label: "Procurement",
            items: [
                {
                    label: "Raise Purchase Order",
                    path: paths.operations.raisePoForm(resolvedProjectId),
                    disabled: procurementDisabled,
                    disabledReason: wcDisabledReason,
                },
                {
                    label: "Raise Vendor Work Order",
                    path: paths.operations.raiseVendorWoForm(resolvedProjectId),
                    disabled: procurementDisabled,
                    disabledReason: wcDisabledReason,
                },
                ...(canCreateRfq
                    ? [
                          {
                              label: "Send RFQ",
                              path: paths.operations.projectRfqCreate(
                                  resolvedProjectId,
                              ),
                          },
                      ]
                    : []),
            ],
        },
        {
            label: "Finance",
            items: [
                {
                    label: "Raise Sale Invoice",
                    path: paths.operations.raiseSaleInvoiceForm(
                        resolvedProjectId,
                    ),
                },
                {
                    label: "New Purchase Invoice",
                    path: paths.operations.raiseProjectPurchaseInvoiceForm(
                        resolvedProjectId,
                    ),
                },
                {
                    label: "Raise Payment Request",
                    path: paths.operations.raiseProjectPaymentRequestForm(
                        resolvedProjectId,
                    ),
                },
            ],
        },
        {
            label: "Bank Instruments",
            items: [
                {
                    label: "Bank Guarantee",
                    path: paths.operations.biRequestBgCreate(resolvedProjectId),
                },
                {
                    label: "FDR",
                    path: paths.operations.biRequestFdrCreate(resolvedProjectId),
                },
                {
                    label: "Demand Draft",
                    path: paths.operations.biRequestDdCreate(resolvedProjectId),
                },
            ],
        },
        {
            label: "Insurance",
            items: [
                {
                    label: "Add Insurance Policy",
                    path: paths.operations.raiseProjectInsuranceForm(
                        resolvedProjectId,
                    ),
                },
            ],
        },
    ];

    return (
        <div className="min-w-0">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0 space-y-1">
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

                <div className="flex shrink-0 flex-wrap items-center gap-2 self-start">
                    <Button
                        asChild
                        variant="link"
                        size="sm"
                        className="h-8 gap-1.5 px-2 text-muted-foreground hover:text-foreground"
                    >
                        <Link to={paths.operations.projectListPage}>
                            <ArrowLeft className="h-4 w-4" />
                            Back to Project Dashboard
                        </Link>
                    </Button>

                    {validProjectId && (
                        <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                                <Button
                                    variant="default"
                                    size="sm"
                                    disabled={createDisabled}
                                    className="shrink-0 gap-2 self-start"
                                >
                                    <Plus className="h-4 w-4" />
                                    Create Anything
                                    <ChevronDown className="h-4 w-4" />
                                </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end" className="w-56">
                                {createActionGroups.map((group, index) => (
                                    <Fragment key={group.label}>
                                        {index > 0 && (
                                            <DropdownMenuSeparator />
                                        )}
                                        <DropdownMenuLabel className="font-normal text-muted-foreground">
                                            {group.label}
                                        </DropdownMenuLabel>
                                        {group.items.map(item => (
                                            <DropdownMenuItem
                                                key={item.label}
                                                disabled={item.disabled}
                                                title={item.disabledReason}
                                                className="cursor-pointer"
                                                onClick={() =>
                                                    navigate(item.path)
                                                }
                                            >
                                                {item.label}
                                            </DropdownMenuItem>
                                        ))}
                                    </Fragment>
                                ))}
                            </DropdownMenuContent>
                        </DropdownMenu>
                    )}
                </div>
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
