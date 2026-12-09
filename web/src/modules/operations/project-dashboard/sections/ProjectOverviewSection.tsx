import type { ReactNode } from "react";
import { AlertCircle } from "lucide-react";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
    Card,
    CardContent,
    CardDescription,
    CardHeader,
    CardTitle,
} from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useProjectOverview } from "@/hooks/api/useProjectDashboard";
import { formatDate } from "@/hooks/useFormatedDate";

import {
    formatProjectAmount,
    getHttpStatus,
    isBlockingOverviewError,
} from "../helpers/overviewDisplay";

interface ProjectOverviewSectionProps {
    projectId: number | null;
}

interface OverviewWoBasicDetail {
    id?: number | null;
    woValuePreGst?: string | number | null;
    woValueGstAmt?: string | number | null;
    budget?: string | number | null;
    expenses_done?: string | number | null;
    poRaised?: string | number | null;
    woRaised?: string | number | null;
    budgetSupply?: string | number | null;
    budgetService?: string | number | null;
    budgetFreight?: string | number | null;
    budgetAdmin?: string | number | null;
    budgetBuybackSale?: string | number | null;
    budgetGemCharges?: string | number | null;
}

interface OverviewWoDetail {
    ldApplicable?: boolean | null;
    ldStartDate?: string | null;
    maxLdDate?: string | null;
}

interface OverviewTender {
    id?: number | null;
    tenderNumber?: string | null;
}

interface OverviewTenderInfo {
    ldRequired?: string | null;
    ldPercentagePerWeek?: string | number | null;
    maxLdPercentage?: string | number | null;
}

const BUDGET_LINES: Array<{
    key: keyof OverviewWoBasicDetail;
    label: string;
}> = [
    { key: "budgetSupply", label: "Supply" },
    { key: "budgetService", label: "Service" },
    { key: "budgetFreight", label: "Freight" },
    { key: "budgetAdmin", label: "Administration" },
    { key: "budgetBuybackSale", label: "Buyback / Sale" },
    { key: "budgetGemCharges", label: "GEM Charges" },
];

function getOverviewErrorMessage(error: unknown): string {
    const status = getHttpStatus(error);

    if (status === 401) {
        return "Your session has expired. Please sign in again.";
    }
    if (status === 403) {
        return "You do not have access to this project overview.";
    }
    if (status === 404) {
        return "Project overview could not be found.";
    }
    return "Project overview could not be loaded.";
}

function daysRemaining(dateStr: string | null | undefined): number | null {
    if (!dateStr) return null;
    const target = new Date(dateStr);
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    return Math.ceil(
        (target.getTime() - today.getTime()) / (1000 * 60 * 60 * 24),
    );
}

function KpiCard({
    label,
    subLabel,
    value,
}: {
    label: string;
    subLabel: string;
    value: string;
}) {
    return (
        <div className="min-w-0 rounded-xl border border-border bg-card p-4">
            <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                {label}
            </p>
            <p
                className="mt-2 truncate text-xl font-semibold tabular-nums text-foreground"
                title={value}
            >
                {value}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">{subLabel}</p>
        </div>
    );
}

function BudgetBreakdown({
    woBasicDetail,
}: {
    woBasicDetail: OverviewWoBasicDetail;
}) {
    return (
        <Card>
            <CardHeader className="pb-3">
                <CardTitle className="text-base font-semibold">
                    Budget Breakdown
                </CardTitle>
                <CardDescription>
                    Pre-GST budget lines and the recorded total budget
                </CardDescription>
            </CardHeader>
            <CardContent className="space-y-1 pt-0">
                <dl className="grid grid-cols-1 gap-x-6 gap-y-2 sm:grid-cols-2">
                    {BUDGET_LINES.map(line => (
                        <div
                            key={line.key}
                            className="flex items-center justify-between gap-3 text-sm"
                        >
                            <dt className="text-muted-foreground">
                                {line.label}
                            </dt>
                            <dd className="font-mono tabular-nums text-foreground">
                                {formatProjectAmount(woBasicDetail[line.key])}
                            </dd>
                        </div>
                    ))}
                </dl>

                <div className="mt-3 flex items-center justify-between gap-3 border-t border-border pt-3 text-sm">
                    <span className="font-medium text-foreground">
                        Total Budget
                    </span>
                    <span className="font-semibold tabular-nums text-foreground">
                        {formatProjectAmount(woBasicDetail.budget)}
                    </span>
                </div>
                <p className="pt-2 text-xs text-muted-foreground">
                    Pre-GST. The total is shown as recorded and is not
                    recomputed from the individual lines.
                </p>
            </CardContent>
        </Card>
    );
}

function InfoField({
    label,
    children,
}: {
    label: string;
    children: ReactNode;
}) {
    return (
        <div className="min-w-0 space-y-1">
            <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                {label}
            </p>
            <div className="text-sm text-foreground">{children}</div>
        </div>
    );
}

function LdDetails({
    infoSheet,
    woDetail,
}: {
    infoSheet: OverviewTenderInfo;
    woDetail: OverviewWoDetail;
}) {
    const ldStartRemaining = daysRemaining(woDetail.ldStartDate);
    const maxLdRemaining = daysRemaining(woDetail.maxLdDate);
    const hasTenderLd = Boolean(
        infoSheet.ldRequired || infoSheet.ldPercentagePerWeek,
    );
    const hasWoWorkOrderLd = Boolean(woDetail.ldApplicable);
    const showLdStatus =
        hasWoWorkOrderLd &&
        (ldStartRemaining !== null || maxLdRemaining !== null);

    if (!hasTenderLd && !hasWoWorkOrderLd) {
        return (
            <p className="text-sm text-muted-foreground">
                No LD information available for this project.
            </p>
        );
    }

    return (
        <div className="space-y-3">
            <h3 className="text-sm font-semibold text-foreground">
                Liquidated Damages
            </h3>

            {hasTenderLd && (
                <p className="text-sm text-muted-foreground">
                    In Tender Info Sheet, LD is{" "}
                    {infoSheet.ldRequired === "YES"
                        ? "applicable"
                        : "not applicable"}
                    , at{" "}
                    <Badge variant="secondary" className="mx-1">
                        {infoSheet.ldPercentagePerWeek ?? "-"}%
                    </Badge>
                    LD per week and at{" "}
                    <Badge variant="secondary" className="mx-1">
                        {infoSheet.maxLdPercentage ?? "-"}%
                    </Badge>
                    Max LD.
                </p>
            )}

            {hasWoWorkOrderLd && (
                <p className="text-sm text-muted-foreground">
                    Work Order has LD applicable with Start Date on{" "}
                    <Badge variant="outline" className="mx-1">
                        {formatDate(woDetail.ldStartDate)}
                    </Badge>
                    and Max LD Date on{" "}
                    <Badge variant="outline" className="mx-1">
                        {formatDate(woDetail.maxLdDate)}
                    </Badge>
                    .
                </p>
            )}

            {showLdStatus && (
                <div className="flex flex-wrap items-center gap-2">
                    {ldStartRemaining !== null && (
                        <Badge
                            variant={
                                ldStartRemaining > 0
                                    ? "success"
                                    : "destructive"
                            }
                        >
                            Days remaining to LD start:{" "}
                            {ldStartRemaining > 0
                                ? `${ldStartRemaining} days`
                                : `Overdue ${Math.abs(ldStartRemaining)} days`}
                        </Badge>
                    )}
                    {maxLdRemaining !== null && (
                        <Badge
                            variant={
                                maxLdRemaining > 0 ? "success" : "destructive"
                            }
                        >
                            Days remaining to Max LD:{" "}
                            {maxLdRemaining > 0
                                ? `${maxLdRemaining} days`
                                : `Overdue ${Math.abs(maxLdRemaining)} days`}
                        </Badge>
                    )}
                </div>
            )}
        </div>
    );
}

function ProjectInformationPanel({
    tender,
    woBasicDetail,
    woDetail,
    infoSheet,
}: {
    tender: OverviewTender | null;
    woBasicDetail: OverviewWoBasicDetail;
    woDetail: OverviewWoDetail;
    infoSheet: OverviewTenderInfo;
}) {
    return (
        <Card>
            <CardHeader className="pb-3">
                <CardTitle className="text-base font-semibold">
                    Project Information
                </CardTitle>
                <CardDescription>
                    Tender linkage, tax and liquidated damages
                </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4 pt-0">
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <InfoField label="Tender">
                        {tender ? (
                            <div className="flex flex-wrap items-center gap-2">
                                <Badge variant="secondary">Linked</Badge>
                                <span className="font-mono text-sm">
                                    {tender.tenderNumber ||
                                        (tender.id ? `#${tender.id}` : "—")}
                                </span>
                            </div>
                        ) : (
                            <div className="space-y-1">
                                <Badge variant="outline">Not Linked</Badge>
                                <p className="text-xs text-muted-foreground">
                                    Tender-derived information is unavailable
                                    for this project.
                                </p>
                            </div>
                        )}
                    </InfoField>

                    <InfoField label="WO GST">
                        <span className="font-mono tabular-nums">
                            {formatProjectAmount(woBasicDetail.woValueGstAmt)}
                        </span>
                    </InfoField>

                    <InfoField label="Approved Imprests">
                        <span className="font-mono tabular-nums">
                            {formatProjectAmount(woBasicDetail.expenses_done)}
                        </span>
                        <p className="mt-1 text-xs text-muted-foreground">
                            Approved employee imprests only; not total project
                            expenses.
                        </p>
                    </InfoField>
                </div>

                <div className="border-t border-border pt-4">
                    <LdDetails infoSheet={infoSheet} woDetail={woDetail} />
                </div>
            </CardContent>
        </Card>
    );
}

function OverviewSkeleton() {
    return (
        <Card>
            <CardHeader className="pb-3">
                <Skeleton className="h-5 w-40" />
                <Skeleton className="h-4 w-64" />
            </CardHeader>
            <CardContent className="space-y-4">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
                    {Array.from({ length: 4 }).map((_, index) => (
                        <Skeleton key={index} className="h-24 rounded-xl" />
                    ))}
                </div>
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                    <Skeleton className="h-56 rounded-xl" />
                    <Skeleton className="h-56 rounded-xl" />
                </div>
            </CardContent>
        </Card>
    );
}

export function ProjectOverviewSection({
    projectId,
}: ProjectOverviewSectionProps) {
    const query = useProjectOverview(projectId ?? 0);

    if (!projectId) return null;

    if (query.isLoading) {
        return <OverviewSkeleton />;
    }

    const hasUsableData = query.data !== undefined && query.data !== null;
    const blockingError =
        query.isError &&
        (isBlockingOverviewError(query.error) || !hasUsableData);

    if (blockingError) {
        return (
            <Card>
                <CardHeader className="pb-3">
                    <CardTitle className="text-base font-semibold">
                        Project Overview
                    </CardTitle>
                    <CardDescription>
                        Financial summary and key metrics
                    </CardDescription>
                </CardHeader>
                <CardContent>
                    <Alert variant="destructive">
                        <AlertCircle className="h-4 w-4" />
                        <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
                            <span>{getOverviewErrorMessage(query.error)}</span>
                            <Button
                                variant="outline"
                                size="sm"
                                onClick={() => void query.refetch()}
                            >
                                Try again
                            </Button>
                        </AlertDescription>
                    </Alert>
                </CardContent>
            </Card>
        );
    }

    const data = query.data;
    const woBasicDetail = (data?.woBasicDetail ?? {}) as OverviewWoBasicDetail;
    const woDetail = (data?.woDetail ?? {}) as OverviewWoDetail;
    const infoSheet = (data?.tenderInfoSheet ?? {}) as OverviewTenderInfo;
    const tender = (data?.tender ?? null) as OverviewTender | null;
    const hasWoBasicDetails =
        typeof woBasicDetail.id === "number" && woBasicDetail.id > 0;

    return (
        <div className="space-y-4">
            {query.isError && (
                <Alert>
                    <AlertCircle className="h-4 w-4" />
                    <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
                        <span>
                            Project overview could not be refreshed. Displayed
                            information may be stale.
                        </span>
                        <Button
                            variant="outline"
                            size="sm"
                            onClick={() => void query.refetch()}
                        >
                            Try again
                        </Button>
                    </AlertDescription>
                </Alert>
            )}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
                <KpiCard
                    label="WO Value"
                    subLabel="Pre-GST"
                    value={formatProjectAmount(woBasicDetail.woValuePreGst)}
                />
                <KpiCard
                    label="Total Budget"
                    subLabel="Pre-GST"
                    value={formatProjectAmount(woBasicDetail.budget)}
                />
                <KpiCard
                    label="Approved PO Value"
                    subLabel="Including GST"
                    value={formatProjectAmount(woBasicDetail.poRaised)}
                />
                <KpiCard
                    label="Approved VWO Value"
                    subLabel="Including GST"
                    value={formatProjectAmount(woBasicDetail.woRaised)}
                />
            </div>

            {!hasWoBasicDetails && (
                <p className="text-xs text-muted-foreground">
                    WO basic details are not configured for this project yet.
                    WO value and budget fields are unavailable until they are
                    added.
                </p>
            )}

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                <BudgetBreakdown woBasicDetail={woBasicDetail} />
                <ProjectInformationPanel
                    tender={tender}
                    woBasicDetail={woBasicDetail}
                    woDetail={woDetail}
                    infoSheet={infoSheet}
                />
            </div>
        </div>
    );
}
