import { AlertCircle } from "lucide-react";
import type { ReactNode } from "react";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useProjectOverview } from "@/hooks/api/useProjectDashboard";
import { formatDate } from "@/hooks/useFormatedDate";

import {
    formatPaymentAmount,
    formatPlannedGpPercentage,
    formatProcurementGst,
    formatProcurementPrimary,
    getApprovedImprestAmounts,
    getExcludedInvoiceAmounts,
    getExcludedNonOrderPayments,
    getImprestRelatedPayments,
    getInvoiceAmounts,
    getInvoiceTotals,
    getPaymentAmounts,
    getPaymentTotalAmount,
    getPlannedGp,
    getPlannedGpSourceLabel,
    getProcurementAmounts,
    getProcurementTotals,
    getUnresolvedAssociations,
    hasApprovedImprests,
    hasUncategorisedInvoices,
    hasUncategorisedOrders,
    hasUncategorisedPayments,
    type InvoiceCategoryKey,
    type PaymentAmounts,
    type PaymentDoneCategoryKey,
    type PlannedGpBreakdown,
    type ProcurementAmounts,
    type ProcurementCategoryKey,
    type ProjectOverviewFinancials,
} from "../helpers/overviewFinancials";
import {
    formatProjectAmount,
    getHttpStatus,
    isBlockingOverviewError,
    UNAVAILABLE_AMOUNT,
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
    procurementKey?: ProcurementCategoryKey;
    paymentKey: PaymentDoneCategoryKey;
    invoiceKey?: InvoiceCategoryKey;
}> = [
    {
        key: "budgetSupply",
        label: "Supply",
        procurementKey: "supply",
        paymentKey: "supply",
        invoiceKey: "supply",
    },
    {
        key: "budgetService",
        label: "Service",
        procurementKey: "service",
        paymentKey: "service",
        invoiceKey: "service",
    },
    {
        key: "budgetFreight",
        label: "Freight",
        procurementKey: "freight",
        paymentKey: "freight",
        invoiceKey: "freight",
    },
    {
        key: "budgetAdmin",
        label: "Admin/Misc.",
        procurementKey: "admin",
        paymentKey: "admin",
        invoiceKey: "admin",
    },
    {
        key: "budgetBuybackSale",
        label: "Buyback/Sales",
        procurementKey: "buybackSale",
        paymentKey: "buybackSale",
        invoiceKey: "buybackSale",
    },
    {
        key: "budgetGemCharges",
        label: "GeM Charges",
        paymentKey: "gemCharges",
    },
];

interface FinancialFieldRow {
    label: string;
    value: ReactNode;
}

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

function PlannedGpValue({
    plannedGp,
}: {
    plannedGp: PlannedGpBreakdown | null;
}) {
    const sourceLabel = getPlannedGpSourceLabel(plannedGp);
    const percentage = formatPlannedGpPercentage(
        plannedGp?.marginPercentage ?? null,
    );

    return (
        <div
            className="flex flex-col items-end gap-0.5"
            title={sourceLabel}
        >
            <span className="font-mono tabular-nums text-foreground">
                {percentage} · {sourceLabel}
            </span>
            <span className="text-xs tabular-nums text-muted-foreground">
                {formatProjectAmount(plannedGp?.amount ?? null)}
            </span>
        </div>
    );
}

function ProjectInformationCard({
    tender,
    woBasicDetail,
    woDetail,
    infoSheet,
    hasWoBasicDetails,
    financials,
}: {
    tender: OverviewTender | null;
    woBasicDetail: OverviewWoBasicDetail;
    woDetail: OverviewWoDetail;
    infoSheet: OverviewTenderInfo;
    hasWoBasicDetails: boolean;
    financials: ProjectOverviewFinancials | null;
}) {
    const rows: FinancialFieldRow[] = [
        {
            label: "WO Value (Pre-GST)",
            value: formatProjectAmount(woBasicDetail.woValuePreGst)
        },
        {
            label: "WO Value (GST)",
            value: formatProjectAmount(woBasicDetail.woValueGstAmt)
        },
        {
            label: "Total Budget",
            value: formatProjectAmount(woBasicDetail.budget)
        },
        {
            label: "Expenses Done",
            value: formatProjectAmount(woBasicDetail.expenses_done)
        },
        {
            label: "PO Raised",
            value: formatProjectAmount(woBasicDetail.poRaised)
        },
        {
            label: "WO Raised",
            value: formatProjectAmount(woBasicDetail.woRaised)
        },
        {
            label: "Planned GP",
            value: (
                <PlannedGpValue
                    plannedGp={financials ? getPlannedGp(financials) : null}
                />
            )
        },
        {
            label: "Actual GP",
            value: UNAVAILABLE_AMOUNT
        },
    ];

    return (
        <Card>
            <CardHeader>
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <CardTitle className="text-base font-semibold">
                        Project Information
                    </CardTitle>
                    <div className="flex flex-wrap items-center gap-2 pt-1 text-sm">
                        {tender ? (
                            <Badge variant="success">Tender Linked ({tender.tenderNumber || (tender.id ? `#${tender.id}` : "—")})</Badge>
                        ) : (
                            <Badge variant="destructive">Tender Not Linked</Badge>
                        )}
                    </div>
                </div>
            </CardHeader>
            <CardContent className="space-y-4 pt-0">
                <div className="overflow-x-auto">
                    <Table className="min-w-[560px]">
                        <TableHeader>
                            <TableRow>
                                <TableHead>Field</TableHead>
                                <TableHead className="text-right">
                                    Amount
                                </TableHead>
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {rows.map(row => (
                                <TableRow key={row.label}>
                                    <TableCell className="font-medium text-foreground">
                                        {row.label}
                                    </TableCell>
                                    <TableCell className="text-right font-mono tabular-nums text-foreground">
                                        {row.value}
                                    </TableCell>
                                </TableRow>
                            ))}
                        </TableBody>
                    </Table>
                </div>

                {!hasWoBasicDetails && (
                    <p className="text-xs text-muted-foreground">
                        WO basic details are not configured for this project
                        yet. WO value and budget fields are unavailable until
                        they are added.
                    </p>
                )}

                <div className="border-t border-border pt-4">
                    <LdDetails infoSheet={infoSheet} woDetail={woDetail} />
                </div>
            </CardContent>
        </Card>
    );
}

function ProcurementCell({
    amounts,
    emphasis = false,
}: {
    amounts: ProcurementAmounts | null | undefined;
    emphasis?: boolean;
}) {
    const primary = formatProcurementPrimary(amounts);
    const gst = formatProcurementGst(amounts);

    return (
        <div className="flex flex-col items-end gap-0.5">
            <span
                className={
                    emphasis
                        ? "font-mono font-semibold tabular-nums text-foreground"
                        : "font-mono tabular-nums text-foreground"
                }
            >
                {primary}
            </span>
            {gst !== null && (
                <span className="text-xs tabular-nums text-muted-foreground">
                    GST: {gst}
                </span>
            )}
        </div>
    );
}

function PaymentCell({
    amounts,
    emphasis = false,
}: {
    amounts: PaymentAmounts | null | undefined;
    emphasis?: boolean;
}) {
    return (
        <span
            className={
                emphasis
                    ? "font-mono font-semibold tabular-nums text-foreground"
                    : "font-mono tabular-nums text-foreground"
            }
        >
            {formatPaymentAmount(amounts)}
        </span>
    );
}

function BudgetBreakdownCard({
    woBasicDetail,
    financials,
}: {
    woBasicDetail: OverviewWoBasicDetail;
    financials: ProjectOverviewFinancials | null;
}) {
    const procurementTotals = getProcurementTotals(financials);
    const imprests = getApprovedImprestAmounts(financials);
    const nonOrder = getExcludedNonOrderPayments(financials);
    const unresolved = getUnresolvedAssociations(financials);
    const represented = getImprestRelatedPayments(financials);
    const excludedInvoices = getExcludedInvoiceAmounts(financials);
    const showUncategorised = hasUncategorisedOrders(financials) || hasUncategorisedPayments(financials) || hasUncategorisedInvoices(financials);
    const showImprests = hasApprovedImprests(financials);

    return (
        <Card>
            <CardHeader>
                <CardTitle className="text-base font-semibold">
                    Budget Breakdown
                </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 pt-0">
                <div className="overflow-x-auto">
                    <Table className="min-w-[720px]">
                        <TableHeader>
                            <TableRow>
                                <TableHead>Type</TableHead>
                                <TableHead className="text-right bg-green-400/20 dark:bg-green-400/10">
                                    Budget
                                </TableHead>
                                <TableHead className="text-right">
                                    Approved PO/WO
                                </TableHead>
                                <TableHead className="text-right">
                                    Payment Done
                                </TableHead>
                                <TableHead className="text-right">
                                    Invoice Received
                                </TableHead>
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {BUDGET_LINES.map(line => (
                                <TableRow key={line.key}>
                                    <TableCell className="font-medium text-foreground">
                                        {line.label}
                                    </TableCell>
                                    <TableCell className="text-right font-mono tabular-nums bg-green-400/20 dark:bg-green-400/10">
                                        {formatProjectAmount(
                                            woBasicDetail[line.key],
                                        )}
                                    </TableCell>
                                    <TableCell className="text-right">
                                        {line.procurementKey ? (
                                            <ProcurementCell
                                                amounts={getProcurementAmounts(
                                                    financials,
                                                    line.procurementKey,
                                                )}
                                            />
                                        ) : (
                                            <span
                                                className="text-sm text-muted-foreground"
                                                title="GeM charges do not use the PO/VWO workflow"
                                            >
                                                N/A
                                            </span>
                                        )}
                                    </TableCell>
                                    <TableCell className="text-right">
                                        <PaymentCell
                                            amounts={getPaymentAmounts(
                                                financials,
                                                line.paymentKey,
                                            )}
                                        />
                                    </TableCell>
                                    <TableCell className="text-right">
                                        {line.invoiceKey ? (
                                            <ProcurementCell
                                                amounts={getInvoiceAmounts(
                                                    financials,
                                                    line.invoiceKey,
                                                )}
                                            />
                                        ) : (
                                            <span
                                                className="text-sm text-muted-foreground"
                                                title="GeM invoice amounts are not reported in this phase"
                                            >
                                                N/A
                                            </span>
                                        )}
                                    </TableCell>
                                </TableRow>
                            ))}
                            {showUncategorised && (
                                <TableRow>
                                    <TableCell className="font-medium text-foreground">
                                        Uncategorised
                                    </TableCell>
                                    <TableCell className="text-right font-mono tabular-nums text-muted-foreground">
                                        {UNAVAILABLE_AMOUNT}
                                    </TableCell>
                                    <TableCell className="text-right">
                                        <ProcurementCell
                                            amounts={getProcurementAmounts(
                                                financials,
                                                "uncategorised",
                                            )}
                                        />
                                    </TableCell>
                                    <TableCell className="text-right">
                                        <PaymentCell
                                            amounts={getPaymentAmounts(
                                                financials,
                                                "uncategorised",
                                            )}
                                        />
                                    </TableCell>
                                    <TableCell className="text-right">
                                        <ProcurementCell
                                            amounts={getInvoiceAmounts(
                                                financials,
                                                "uncategorised",
                                            )}
                                        />
                                    </TableCell>
                                </TableRow>
                            )}
                            {showImprests && (
                                <TableRow>
                                    <TableCell className="font-medium text-foreground">
                                        Employee Imprests
                                    </TableCell>
                                    <TableCell className="text-right font-mono tabular-nums text-muted-foreground">
                                        {UNAVAILABLE_AMOUNT}
                                    </TableCell>
                                    <TableCell className="text-right text-sm text-muted-foreground">
                                        N/A
                                    </TableCell>
                                    <TableCell className="text-right font-mono tabular-nums text-foreground">
                                        {formatProjectAmount(imprests?.amount)}
                                    </TableCell>
                                    <TableCell
                                        className="text-right text-sm text-muted-foreground"
                                        title="No verified structured employee imprest invoice amounts exist"
                                    >
                                        N/A
                                    </TableCell>
                                </TableRow>
                            )}
                        </TableBody>
                        <TableFooter>
                            <TableRow>
                                <TableCell className="font-semibold text-foreground">
                                    Total
                                </TableCell>
                                <TableCell  className="bg-green-400/20 dark:bg-green-400/10 text-right font-mono font-semibold tabular-nums text-foreground">
                                    {formatProjectAmount(woBasicDetail.budget)}
                                </TableCell>
                                <TableCell className="text-right">
                                    <ProcurementCell
                                        amounts={procurementTotals}
                                        emphasis
                                    />
                                </TableCell>
                                <TableCell className="text-right font-mono font-semibold tabular-nums text-foreground">
                                    {getPaymentTotalAmount(financials)}
                                </TableCell>
                                <TableCell className="text-right">
                                    <ProcurementCell
                                        amounts={getInvoiceTotals(financials)}
                                        emphasis
                                    />
                                </TableCell>
                            </TableRow>
                        </TableFooter>
                    </Table>
                </div>
                <p className="text-xs text-muted-foreground">
                    Budget and primary Approved PO/WO amounts exclude GST; GST
                    is shown separately. Approved orders include closed orders.
                    Order items and extra charges are grouped under the parent
                    order category.
                </p>
                <p className="text-xs text-muted-foreground">
                    Invoice Received uses the recorded invoice pre-GST and GST
                    amounts, allocated to the parent order category.
                </p>
                <p className="text-xs text-muted-foreground">
                    Includes completed PO/VWO payment requests before TDS,
                    recorded completed GeM payments, and approved employee
                    imprests.
                </p>
                <p className="text-xs text-muted-foreground">
                    Non-order payments outside these categories are excluded
                    from the total and disclosed separately.
                </p>
                {showUncategorised && (
                    <p className="text-xs text-muted-foreground">
                        Uncategorised covers approved orders, completed payments
                        and purchase invoices whose parent order category is
                        missing or not recognised. Invalid invoice associations
                        are disclosed separately and are not included here.
                    </p>
                )}
                {showImprests && (
                    <p className="text-xs text-muted-foreground">
                        Includes approved employee imprests; approval does not
                        necessarily establish payment settlement.
                    </p>
                )}
                {showImprests && (
                    <p className="text-xs text-muted-foreground">
                        Employee imprest invoice amounts are unavailable because
                        no verified structured invoice amounts exist.
                    </p>
                )}
                {nonOrder && nonOrder.paymentRequestCount > 0 && (
                    <p className="text-xs text-muted-foreground">
                        Other completed payments excluded from the total:{" "}
                        {formatPaymentAmount(nonOrder)} (
                        {nonOrder.paymentRequestCount}{" "}
                        {nonOrder.paymentRequestCount === 1
                            ? "request"
                            : "requests"}
                        ).
                    </p>
                )}
                {unresolved && unresolved.paymentRequestCount > 0 && (
                    <p className="text-xs text-destructive">
                        Unresolved payment associations excluded from the
                        total: {formatPaymentAmount(unresolved)} (
                        {unresolved.paymentRequestCount}{" "}
                        {unresolved.paymentRequestCount === 1
                            ? "request"
                            : "requests"}
                        ). These require review.
                    </p>
                )}
                {represented && represented.paymentRequestCount > 0 && (
                    <p className="text-xs text-muted-foreground">
                        Completed imprest-related payment requests excluded:{" "}
                        {formatPaymentAmount(represented)} (
                        {represented.paymentRequestCount}{" "}
                        {represented.paymentRequestCount === 1
                            ? "request"
                            : "requests"}
                        ). Approved employee imprests are included separately;
                        a direct settlement relationship is unavailable.
                    </p>
                )}
                {excludedInvoices && excludedInvoices.invoiceCount > 0 && (
                    <p className="text-xs text-destructive">
                        Purchase invoices excluded due to unresolved order
                        associations: {formatProjectAmount(excludedInvoices.preGst)}{" "}
                        + GST {formatProjectAmount(excludedInvoices.gst)} (
                        {excludedInvoices.invoiceCount}{" "}
                        {excludedInvoices.invoiceCount === 1
                            ? "invoice"
                            : "invoices"}
                        ). Excluded amounts are not included in Invoice Received
                        Total.
                    </p>
                )}
            </CardContent>
        </Card>
    );
}

function OverviewSkeleton() {
    return (
        <div className="space-y-4">
            <Card>
                <CardHeader className="pb-3">
                    <Skeleton className="h-5 w-40" />
                    <Skeleton className="h-4 w-64" />
                </CardHeader>
                <CardContent className="pt-0">
                    <Skeleton className="h-64 rounded-xl" />
                </CardContent>
            </Card>
            <Card>
                <CardHeader className="pb-3">
                    <Skeleton className="h-5 w-40" />
                    <Skeleton className="h-4 w-64" />
                </CardHeader>
                <CardContent className="pt-0">
                    <Skeleton className="h-64 rounded-xl" />
                </CardContent>
            </Card>
        </div>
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
    const financials = (data?.financials ??
        null) as ProjectOverviewFinancials | null;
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

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <ProjectInformationCard
                    tender={tender}
                    woBasicDetail={woBasicDetail}
                    woDetail={woDetail}
                    infoSheet={infoSheet}
                    hasWoBasicDetails={hasWoBasicDetails}
                    financials={financials}
                />
                <BudgetBreakdownCard
                    woBasicDetail={woBasicDetail}
                    financials={financials}
                />
            </div>
        </div>
    );
}
