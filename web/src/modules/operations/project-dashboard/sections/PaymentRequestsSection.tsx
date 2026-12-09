import { paths } from "@/app/routes/paths";
import { createActionColumnRenderer } from "@/components/data-grid/renderers/ActionColumnRenderer";
import type { ActionItem } from "@/components/ui/ActionMenu";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import DataTable from "@/components/ui/data-table";
import { useProjectPaymentRequests } from "@/hooks/api/useProjectPaymentRequests";
import { formatINR } from "@/hooks/useINRFormatter";
import { getShortId } from "@/lib/id-utils";
import type { PaymentRequestRow } from "@/modules/operations/payment-requests/helpers/paymentRequest.types";
import { computeRowTdsDisplay } from "@/modules/operations/payment-requests/helpers/tds-calculator";
import { PaymentRequestDetailDialog } from "@/modules/operations/payment-requests/components/PaymentRequestDetailDialog";
import type { ColDef, GridApi, ValueFormatterParams } from "ag-grid-community";
import type { CustomCellRendererProps } from "ag-grid-react";
import { Edit, Eye } from "lucide-react";
import React, { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { PAYMENT_AGAINST_LABELS } from "@/modules/operations/payment-requests/constants";
import { isBlockingOverviewError } from "@/modules/operations/project-dashboard/helpers/overviewDisplay";
import {
    WorkspaceSectionEmpty,
    WorkspaceSectionHeader,
    WorkspaceSectionLoading,
    WorkspaceSectionQueryFallback,
    WorkspaceStaleAlert,
} from "@/modules/operations/project-dashboard/workspace/WorkspaceSectionState";

interface PaymentRequestsSectionProps {
    projectId: number | null;
}

export const PaymentRequestsSection: React.FC<PaymentRequestsSectionProps> = ({
    projectId,
}) => {
    const navigate = useNavigate();
    const [prGridApi, setPrGridApi] = useState<GridApi | null>(null);
    const { data, isLoading, isError, error, refetch } = useProjectPaymentRequests(projectId!);

    const paymentRequests = data ?? [];

    const [viewingId, setViewingId] = useState<number | null>(null);

    const handleView = useMemo(() => (row: PaymentRequestRow) => setViewingId(row.id), []);

    const prActions: ActionItem<PaymentRequestRow>[] = useMemo(() => [
        {
            label: "View Details",
            icon: <Eye className="h-4 w-4" />,
            onClick: handleView,
        },
        {
            label: "Edit Request",
            icon: <Edit className="h-4 w-4" />,
            onClick: (row) => navigate(paths.operations.editProjectPaymentRequestPage(row.id, projectId!)),
        },
    ], [navigate, projectId, handleView]);

    const prColumns = useMemo<ColDef<PaymentRequestRow>[]>(() => [
        {
            field: "requestNo",
            headerName: "Request No",
            sortable: true,
            filter: true,
            width: 250,
            flex: 1,
            cellRenderer: (p: CustomCellRendererProps<PaymentRequestRow>) => (
                <TooltipProvider>
                    <Tooltip>
                        <TooltipTrigger asChild>
                            <span className="font-mono text-sm font-medium">{getShortId(p.value)}</span>
                        </TooltipTrigger>
                        <TooltipContent>{p.value}</TooltipContent>
                    </Tooltip>
                </TooltipProvider>
            ),
        },
        {
            field: "partyName",
            headerName: "Party Name",
            sortable: true,
            filter: true,
            flex: 1,
            minWidth: 150,
        },
        {
            field: "amount",
            headerName: "Amount",
            sortable: true,
            valueFormatter: (p: ValueFormatterParams<PaymentRequestRow>) => formatINR(p.value),
        },
        {
            field: "netPayable" as keyof PaymentRequestRow,
            headerName: "Net Payable",
            sortable: false,
            valueGetter: (p) => (p.data ? computeRowTdsDisplay(p.data).netPayable : 0),
            valueFormatter: (p: ValueFormatterParams) => formatINR(p.value),
        },
        {
            field: "paymentAgainst",
            headerName: "Payment Against",
            sortable: true,
            filter: true,
            width: 140,
            valueFormatter: (p: ValueFormatterParams<PaymentRequestRow>) =>
                PAYMENT_AGAINST_LABELS[p.value] || p.value || "-",
        },
        {
            field: "status",
            headerName: "Status",
            sortable: true,
            filter: true,
            width: 110,
            cellRenderer: (p: CustomCellRendererProps<PaymentRequestRow>) => {
                const status = p.value || "pending";
                const colors: Record<string, string> = {
                    pending: "text-yellow-600 bg-yellow-50",
                    po_approval_pending: "text-orange-600 bg-orange-50",
                    approved: "text-green-600 bg-green-50",
                    rejected: "text-red-600 bg-red-50",
                };
                return (
                    <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium ${colors[status] || ""}`}>
                        {status}
                    </span>
                );
            },
        },
        {
            headerName: "Actions",
            filter: false,
            sortable: false,
            cellRenderer: createActionColumnRenderer<PaymentRequestRow>(prActions),
            width: 80,
            pinned: "right" as "right" | "left",
        },
    ], [prActions]);

    if (!projectId) return null;

    if (isLoading) {
        return <WorkspaceSectionLoading rows={4} />;
    }

    if (isError && (!data || isBlockingOverviewError(error))) {
        return (
            <WorkspaceSectionQueryFallback
                title="Payment Requests"
                description="Payment requests raised for this project"
                error={error}
                onRetry={() => void refetch()}
            />
        );
    }

    return (
        <>
            <Card>
                <CardHeader className="pb-4">
                    <WorkspaceSectionHeader
                        title="Payment Requests"
                        description={`${paymentRequests.length} request${paymentRequests.length !== 1 ? "s" : ""} found`}
                    />
                </CardHeader>
                <CardContent className="space-y-4 pt-0">
                    {isError && (
                        <WorkspaceStaleAlert
                            onRetry={() => void refetch()}
                        />
                    )}
                    {paymentRequests.length > 0 ? (
                        <DataTable
                            data={paymentRequests}
                            columnDefs={prColumns}
                            onGridReady={params =>
                                setPrGridApi(params.api)
                            }
                            gridOptions={{
                                pagination: true,
                                paginationPageSize: 10,
                                domLayout: "autoHeight",
                            }}
                        />
                    ) : (
                        <WorkspaceSectionEmpty
                            title="No payment requests"
                            description="No payment requests have been raised for this project."
                        />
                    )}
                </CardContent>
            </Card>

            <PaymentRequestDetailDialog
                viewingId={viewingId}
                onClose={() => setViewingId(null)}
            />
        </>
    );
};
