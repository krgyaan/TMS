import { paths } from "@/app/routes/paths";
import { createActionColumnRenderer } from "@/components/data-grid/renderers/ActionColumnRenderer";
import type { ActionItem } from "@/components/ui/ActionMenu";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import DataTable from "@/components/ui/data-table";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { useProjectVendorWorkOrders } from "@/hooks/api/useVendorWorkOrders";
import { useHasWCInsurance } from "@/hooks/api/useProjectInsurance";
import { formatDate } from "@/hooks/useFormatedDate";
import { formatINR } from "@/hooks/useINRFormatter";
import { getShortId } from "@/lib/id-utils";
import type { VendorWorkOrderRow } from "@/modules/operations/vendor-work-orders/helpers/vwoForm.types";
import { OrderProgressCell } from "@/components/OrderProgressCell";
import { isBlockingOverviewError } from "@/modules/operations/project-dashboard/helpers/overviewDisplay";
import {
    WorkspaceSectionEmpty,
    WorkspaceSectionHeader,
    WorkspaceSectionLoading,
    WorkspaceSectionQueryFallback,
    WorkspaceStaleAlert,
} from "@/modules/operations/project-dashboard/workspace/WorkspaceSectionState";
import type { ColDef, GridApi, ValueFormatterParams } from "ag-grid-community";
import type { CustomCellRendererProps } from "ag-grid-react";
import { Edit, Eye, FileUp, History, Plus } from "lucide-react";
import React, { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";

interface VendorWorkOrdersSectionProps {
    projectId: number | null;
    insuranceRequired?: boolean;
}

export const VendorWorkOrdersSection: React.FC<VendorWorkOrdersSectionProps> = ({ projectId, insuranceRequired = true }) => {
    const navigate = useNavigate();
    const [vwoGridApi, setVwoGridApi] = useState<GridApi | null>(null);
    const { data, isLoading, isError, error, refetch } = useProjectVendorWorkOrders(projectId!);
    const { hasWC } = useHasWCInsurance(projectId ?? 0, insuranceRequired);

    const vendorWorkOrders = data ?? [];

    const vwoActions: ActionItem<VendorWorkOrderRow>[] = useMemo(
        () => [
            {
                label: "Raise Payment",
                visible: row => row.woApproved !== false && Number(row.totalPaymentRequested || 0) < Number(row.amountAfterTds ?? row.grandTotal),
                onClick: row => navigate(paths.operations.raiseProjectPaymentRequestForm(projectId!, undefined, row.id)),
            },
            {
                label: "Upload Invoice",
                icon: <FileUp className="h-4 w-4" />,
                visible: row => Number(row.totalVwiAmount || 0) < Number(row.grandTotal || 0),
                onClick: row => navigate(paths.operations.raiseVendorWoInvoiceForm(projectId!, row.id)),
            },
            {
                label: "View Details",
                icon: <Eye className="h-4 w-4" />,
                onClick: row => navigate(paths.operations.viewVendorWoPage(row.id, projectId!)),
            },
            {
                label: "Edit WO",
                icon: <Edit className="h-4 w-4" />,
                visible: row => row.woApproved !== true,
                onClick: row => navigate(paths.operations.editVendorWoPage(row.id, projectId!)),
            },
            {
                label: "PDF Versions",
                icon: <History className="h-4 w-4" />,
                onClick: row => navigate(paths.operations.vendorWoPdfVersions(row.id, projectId!)),
            },
        ],
        [navigate, projectId]
    );

    const vwoColumns = useMemo<ColDef<VendorWorkOrderRow>[]>(
        () => [
            {
                field: "woNumber",
                headerName: "WO Number",
                sortable: true,
                filter: true,
                width: 250,
                flex: 1,
                cellRenderer: (p: CustomCellRendererProps<VendorWorkOrderRow>) => (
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
                field: "woDate",
                headerName: "WO Date",
                sortable: true,
                filter: true,
                valueFormatter: (p: ValueFormatterParams<VendorWorkOrderRow>) => formatDate(p.value),
            },
            {
                field: "sellerName",
                headerName: "Party Name",
                sortable: true,
                filter: true,
                flex: 1,
                minWidth: 150,
                cellRenderer: (p: CustomCellRendererProps<VendorWorkOrderRow>) => (
                    <TooltipProvider>
                        <Tooltip>
                            <TooltipTrigger asChild>
                                <span className="truncate block max-w-[200px]">{p.value || "-"}</span>
                            </TooltipTrigger>
                            <TooltipContent side="top" align="start" className="max-w-xs">
                                <div className="space-y-1 text-xs">
                                    <p>
                                        <strong>Email:</strong> {p.data?.sellerEmail || "—"}
                                    </p>
                                    <p>
                                        <strong>Address:</strong> {p.data?.sellerAddress || "—"}
                                    </p>
                                    <p>
                                        <strong>GST:</strong> {p.data?.sellerGstNo || "—"}
                                    </p>
                                    <p>
                                        <strong>PAN:</strong> {p.data?.sellerPanNo || "—"}
                                    </p>
                                    <p>
                                        <strong>MSME:</strong> {p.data?.sellerMsmeNo || "—"}
                                    </p>
                                    <p>
                                        <strong>CIN:</strong> {p.data?.sellerCinNo || "—"}
                                    </p>
                                </div>
                            </TooltipContent>
                        </Tooltip>
                    </TooltipProvider>
                ),
            },
            {
                field: "projectName",
                headerName: "Project Name",
                sortable: true,
                filter: true,
                minWidth: 150,
                flex: 1,
                cellRenderer: (p: CustomCellRendererProps<VendorWorkOrderRow>) => {
                    return <span className="capitalize">{p.value || "-"}</span>;
                },
            },

            {
                field: "grandTotal",
                headerName: "Amount",
                sortable: true,
                valueFormatter: (p: ValueFormatterParams<VendorWorkOrderRow>) => formatINR(p.value),
                cellRenderer: (p: CustomCellRendererProps<VendorWorkOrderRow>) => (
                    <TooltipProvider>
                        <Tooltip>
                            <TooltipTrigger asChild>
                                <span className="truncate block">{formatINR(p.value)}</span>
                            </TooltipTrigger>
                            <TooltipContent side="top" align="start">
                                <div className="space-y-1 text-xs">
                                    <p>
                                        <strong>Total:</strong> {formatINR(p.data?.totalAmount || 0)}
                                    </p>
                                    <p>
                                        <strong>GST:</strong> {formatINR(p.data?.totalGstAmt || 0)}
                                    </p>
                                    <p>
                                        <strong>Grand Total:</strong> {formatINR(p.data?.grandTotal || 0)}
                                    </p>
                                </div>
                            </TooltipContent>
                        </Tooltip>
                    </TooltipProvider>
                ),
            },
            {
                field: "totalVwiAmount",
                headerName: "Invoiced",
                sortable: true,
                valueFormatter: (p: ValueFormatterParams<VendorWorkOrderRow>) => formatINR(p.value || 0),
                cellRenderer: (p: CustomCellRendererProps<VendorWorkOrderRow>) => {
                    const d = p.data;
                    const invoiceTotal = d?.totalVwiAmount || 0;
                    const remainingInvoice = (d?.grandTotal || 0) - invoiceTotal;
                    const invoiceCount = d?.totalVwiCount || 0;

                    return (
                        <TooltipProvider>
                            <Tooltip>
                                <TooltipTrigger asChild>
                                    <span className="truncate block">{formatINR(p.value || 0)}</span>
                                </TooltipTrigger>
                                <TooltipContent side="top" align="start" className="max-w-xs dark:bg-accent">
                                    <div className="space-y-1 text-xs">
                                        <p>
                                            <strong>Invoices Uploaded:</strong> {invoiceCount}
                                        </p>
                                        <p>
                                            <strong>Total Invoiced:</strong> {formatINR(invoiceTotal)}
                                        </p>
                                        <p>
                                            <strong>Remaining Invoice:</strong> {formatINR(remainingInvoice)}
                                        </p>
                                    </div>
                                </TooltipContent>
                            </Tooltip>
                        </TooltipProvider>
                    );
                },
            },
            {
                headerName: "Progress",
                filter: false,
                sortable: false,
                cellRenderer: (p: CustomCellRendererProps<VendorWorkOrderRow>) =>
                    p.data ? (
                        <OrderProgressCell
                            paid={Number(p.data.totalPaymentDone || 0)}
                            invoiced={Number(p.data.totalVwiAmount || 0)}
                            paymentBase={Number(p.data.amountAfterTds || 0)}
                        />
                    ) : null,
                width: 130,
            },
            {
                field: "woRaisedBy",
                headerName: "Raised By",
                sortable: true,
                filter: true,
            },
            {
                field: "woApproved",
                headerName: "Status",
                sortable: true,
                filter: true,
                width: 140,
                cellRenderer: (p: CustomCellRendererProps<VendorWorkOrderRow>) => {
                    const d = p.data;
                    const isApproved = d?.woApproved === true;
                    const isRejected = d?.woApproved === false;
                    const tlStatus = d?.tlStatus ?? 0;
                    const tdsPct = d?.tdsPercentage ? Number(d.tdsPercentage) : null;

                    let label: string;
                    let variant: "default" | "secondary" | "destructive" | "outline" = "secondary";
                    if (isApproved) {
                        label = "Approved";
                        variant = "default";
                    } else if (isRejected) {
                        label = tlStatus === 2 ? "Rejected (TL)" : "Rejected";
                        variant = "destructive";
                    } else if (tlStatus === 3) {
                        label = "Edit Requested (TL)";
                        variant = "secondary";
                    } else if (tlStatus === 1) {
                        label = "Pending Accounts";
                        variant = "secondary";
                    } else {
                        label = "Pending TL";
                        variant = "outline";
                    }

                    const tlStatusLabel = tlStatus === 1 ? "Approved" : tlStatus === 2 ? "Rejected" : tlStatus === 3 ? "Edit Requested" : "Pending";
                    const accountsStatusLabel = isApproved ? "Approved" : isRejected && tlStatus !== 2 ? "Rejected" : "Pending";

                    return (
                        <TooltipProvider>
                            <Tooltip>
                                <TooltipTrigger asChild>
                                    <Badge variant={variant} className="gap-1 cursor-pointer">
                                        {label}
                                    </Badge>
                                </TooltipTrigger>
                                <TooltipContent side="top" align="start" className="max-w-xs dark:bg-accent">
                                    <div className="space-y-1 text-xs">
                                        <p>
                                            <strong>TL Approval:</strong> {tlStatusLabel}
                                        </p>
                                        {d?.tlComment && (
                                            <p>
                                                <strong>TL Comment:</strong> {d.tlComment}
                                            </p>
                                        )}
                                        <p>
                                            <strong>Accounts Approval:</strong> {accountsStatusLabel}
                                        </p>
                                        {tdsPct !== null && isApproved && (
                                            <>
                                                <p>
                                                    <strong>TDS:</strong> {tdsPct}% (-{formatINR(d?.tdsAmount || 0)})
                                                </p>
                                                <p>
                                                    <strong>After TDS:</strong> {formatINR(d?.amountAfterTds || 0)})
                                                </p>
                                            </>
                                        )}
                                        {d?.woApprovalRemark && d?.woApprovalRemark !== d?.tlComment && (
                                            <p>
                                                <strong>Remark:</strong> {d.woApprovalRemark}
                                            </p>
                                        )}
                                    </div>
                                </TooltipContent>
                            </Tooltip>
                        </TooltipProvider>
                    );
                },
            },
            {
                headerName: "Actions",
                filter: false,
                sortable: false,
                cellRenderer: createActionColumnRenderer<VendorWorkOrderRow>(vwoActions),
                width: 80,
                pinned: "right" as "right" | "left",
            },
        ],
        [vwoActions]
    );

    if (!projectId) return null;

    if (isLoading) {
        return <WorkspaceSectionLoading rows={4} />;
    }

    if (isError && (!data || isBlockingOverviewError(error))) {
        return <WorkspaceSectionQueryFallback title="Vendor Work Orders" description="Vendor work orders raised for this project" error={error} onRetry={() => void refetch()} />;
    }

    return (
        <Card>
            <CardHeader className="pb-4">
                <WorkspaceSectionHeader
                    title="Vendor Work Orders"
                    description={`${vendorWorkOrders.length} order${vendorWorkOrders.length !== 1 ? "s" : ""} found`}
                    actions={
                        <Button size="sm" variant="default" disabled={!hasWC} onClick={() => navigate(paths.operations.raiseVendorWoForm(projectId))}>
                            <Plus className="mr-1.5 h-4 w-4" />
                            Raise Work Order
                        </Button>
                    }
                />
            </CardHeader>
            <CardContent className="space-y-4 pt-0">
                {isError && <WorkspaceStaleAlert onRetry={() => void refetch()} />}
                {vendorWorkOrders.length > 0 ? (
                    <DataTable
                        data={vendorWorkOrders}
                        columnDefs={vwoColumns}
                        onGridReady={params => setVwoGridApi(params.api)}
                        gridOptions={{
                            pagination: true,
                            paginationPageSize: 10,
                            domLayout: "autoHeight",
                        }}
                    />
                ) : (
                    <WorkspaceSectionEmpty title="No vendor work orders" description="No vendor work orders have been raised for this project." />
                )}
            </CardContent>
        </Card>
    );
};
