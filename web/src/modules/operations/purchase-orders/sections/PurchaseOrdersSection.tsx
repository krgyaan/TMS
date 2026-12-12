import React, { useMemo, useState } from "react";
import { Edit, Eye, FileText, History, Plus } from "lucide-react";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import DataTable from "@/components/ui/data-table";
import { Badge } from "@/components/ui/badge";
import { createActionColumnRenderer } from "@/components/data-grid/renderers/ActionColumnRenderer";
import type { ActionItem } from "@/components/ui/ActionMenu";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import type { ColDef, GridApi, ValueFormatterParams } from "ag-grid-community";
import type { CustomCellRendererProps } from "ag-grid-react";
import { useNavigate } from "react-router-dom";
import { paths } from "@/app/routes/paths";
import { formatDate } from "@/hooks/useFormatedDate";
import { formatINR } from "@/hooks/useINRFormatter";
import { getShortId } from "@/lib/id-utils";
import { useProjectPurchaseOrders } from "@/hooks/api/usePurchaseOrders";
import { useHasWCInsurance } from "@/hooks/api/useProjectInsurance";
import { Button } from "@/components/ui/button";
import type { PurchaseOrderRow } from "../helpers/purchaseOrder.types";
import { OrderProgressCell } from "@/components/OrderProgressCell";
import { isBlockingOverviewError } from "@/modules/operations/project-dashboard/helpers/overviewDisplay";
import {
    WorkspaceSectionEmpty,
    WorkspaceSectionHeader,
    WorkspaceSectionLoading,
    WorkspaceSectionQueryFallback,
    WorkspaceStaleAlert,
} from "@/modules/operations/project-dashboard/workspace/WorkspaceSectionState";

interface PurchaseOrdersSectionProps {
    projectId: number | null;
    insuranceRequired?: boolean;
}

export const PurchaseOrdersSection: React.FC<PurchaseOrdersSectionProps> = ({ projectId, insuranceRequired = true }) => {
    const navigate = useNavigate();
    const [poGridApi, setPoGridApi] = useState<GridApi | null>(null);
    const { data, isLoading, isError, error, refetch } = useProjectPurchaseOrders(projectId!);
    const { hasWC } = useHasWCInsurance(projectId ?? 0, insuranceRequired);

    const purchaseOrders = data?.purchaseOrders ?? [];

    const poActions: ActionItem<PurchaseOrderRow>[] = useMemo(
        () => [
            {
                label: "Raise Payment",
                visible: row => row.poApproved !== false && Number(row.totalPaymentRequested || 0) < Number(row.amountAfterTds ?? row.grandTotal),
                onClick: row => navigate(paths.operations.raiseProjectPaymentRequestForm(projectId!, row.id)),
            },
            {
                label: "Upload Invoice",
                icon: <FileText className="h-4 w-4" />,
                visible: row => Number(row.totalPiAmount || 0) < Number(row.grandTotal || 0),
                onClick: row => navigate(paths.operations.raiseProjectPurchaseInvoiceForm(projectId!, row.id)),
            },
            {
                label: "View Details",
                icon: <Eye className="h-4 w-4" />,
                onClick: row => navigate(paths.operations.viewPoPage(row.id, projectId!)),
            },
            {
                label: "Edit PO",
                icon: <Edit className="h-4 w-4" />,
                visible: row => row.poApproved !== true,
                onClick: row => navigate(paths.operations.editPoPage(row.id, projectId!)),
            },
            {
                label: "PDF Versions",
                icon: <History className="h-4 w-4" />,
                onClick: row => navigate(paths.operations.poPdfVersions(row.id, projectId!)),
            },
        ],
        [navigate, projectId]
    );

    const poColumns = useMemo<ColDef<PurchaseOrderRow>[]>(
        () => [
            {
                field: "poNumber",
                headerName: "PO Number",
                sortable: true,
                filter: true,
                width: 250,
                flex: 1,
                cellRenderer: (p: CustomCellRendererProps<PurchaseOrderRow>) => (
                    <TooltipProvider>
                        <Tooltip>
                            <TooltipTrigger asChild>
                                <span>{getShortId(p.value)}</span>
                            </TooltipTrigger>
                            <TooltipContent>{p.value}</TooltipContent>
                        </Tooltip>
                    </TooltipProvider>
                ),
            },
            {
                field: "poDate",
                headerName: "PO Date",
                sortable: true,
                filter: true,
                valueFormatter: (p: ValueFormatterParams<PurchaseOrderRow>) => formatDate(p.value),
            },
            {
                field: "sellerName",
                headerName: "Party Name",
                sortable: true,
                filter: true,
                flex: 1,
                minWidth: 150,
                cellRenderer: (p: CustomCellRendererProps<PurchaseOrderRow>) => (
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
                cellRenderer: (p: CustomCellRendererProps<PurchaseOrderRow>) => {
                    return <span className="capitalize">{p.value || "-"}</span>;
                },
            },

            {
                field: "grandTotal",
                headerName: "PO Amount",
                sortable: true,
                valueFormatter: (p: ValueFormatterParams<PurchaseOrderRow>) => formatINR(p.value),
                cellRenderer: (p: CustomCellRendererProps<PurchaseOrderRow>) => (
                    <TooltipProvider>
                        <Tooltip>
                            <TooltipTrigger asChild>
                                <span className="truncate block">{formatINR(p.value)}</span>
                            </TooltipTrigger>
                            <TooltipContent side="top" align="start">
                                <div className="space-y-1 text-xs">
                                    <p>
                                        <strong>Pre GST:</strong> {formatINR(p.data?.totalAmount || 0)}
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
                field: "totalPaymentDone",
                headerName: "Payment Done",
                sortable: true,
                valueFormatter: (p: ValueFormatterParams<PurchaseOrderRow>) => formatINR(p.value || 0),
                cellRenderer: (p: CustomCellRendererProps<PurchaseOrderRow>) => {
                    const d = p.data;
                    const amountAfterTds = d?.amountAfterTds ? Number(d.amountAfterTds) : Number(d?.grandTotal || 0);
                    const remaining = amountAfterTds - Number(d?.totalPaymentRequested || 0);

                    return (
                        <TooltipProvider>
                            <Tooltip>
                                <TooltipTrigger asChild>
                                    <span className="truncate block">{formatINR(p.value || 0)}</span>
                                </TooltipTrigger>
                                <TooltipContent side="top" align="start" className="max-w-xs dark:bg-accent">
                                    <div className="space-y-1 text-xs">
                                        <p>
                                            <strong>Amount After TDS:</strong> {formatINR(amountAfterTds)}
                                        </p>
                                        <p>
                                            <strong>Payment Requested:</strong> {formatINR(d?.totalPaymentRequested || 0)}
                                        </p>
                                        <p>
                                            <strong>Maker Done:</strong> {formatINR(d?.totalMakerDone || 0)}
                                        </p>
                                        <p>
                                            <strong>Payment Done:</strong> {formatINR(d?.totalPaymentDone || 0)}
                                        </p>
                                        <p>
                                            <strong>Remaining:</strong> {formatINR(remaining)}
                                        </p>
                                    </div>
                                </TooltipContent>
                            </Tooltip>
                        </TooltipProvider>
                    );
                },
            },
            {
                field: "totalPiAmount",
                headerName: "Invoiced",
                sortable: true,
                valueFormatter: (p: ValueFormatterParams<PurchaseOrderRow>) => formatINR(p.value || 0),
                cellRenderer: (p: CustomCellRendererProps<PurchaseOrderRow>) => {
                    const d = p.data;
                    const totalAmount = d?.amountAfterTds || 0;
                    const invoiceTotal = d?.totalPiAmount || 0;
                    const remainingInvoice = Number(totalAmount) - invoiceTotal;

                    const invoiceItems = d?.purchaseInvoices || [];
                    const invoiceList = invoiceItems.map((inv, index) => {
                        const ordinal = index === 0 ? "1st" : index === 1 ? "2nd" : index === 2 ? "3rd" : `${index + 1}th`;
                        return `${ordinal} invoice of ${formatINR(inv.totalAmount)}`;
                    });

                    return (
                        <TooltipProvider>
                            <Tooltip>
                                <TooltipTrigger asChild>
                                    <span className="truncate block">{formatINR(p.value || 0)}</span>
                                </TooltipTrigger>
                                <TooltipContent side="top" align="start" className="max-w-xs dark:bg-accent">
                                    <div className="space-y-1 text-xs">
                                        {invoiceList.map((item, index) => (
                                            <p key={index}>{item}</p>
                                        ))}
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
                cellRenderer: (p: CustomCellRendererProps<PurchaseOrderRow>) =>
                    p.data ? (
                        <OrderProgressCell
                            paid={Number(p.data.totalPaymentDone || 0)}
                            invoiced={Number(p.data.totalPiAmount || 0)}
                            paymentBase={Number(p.data.amountAfterTds || 0)}
                        />
                    ) : null,
                width: 130,
            },
            {
                field: "poRaisedBy",
                headerName: "PO Raised By",
                sortable: true,
                filter: true,
            },
            {
                field: "poApproved",
                headerName: "Status",
                sortable: true,
                filter: true,
                width: 145,
                cellRenderer: (p: CustomCellRendererProps<PurchaseOrderRow>) => {
                    const d = p.data;
                    const isApproved = d?.poApproved === true;
                    const isRejected = d?.poApproved === false;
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
                                                    <strong>After TDS:</strong> {formatINR(d?.amountAfterTds || 0)}
                                                </p>
                                            </>
                                        )}
                                        {d?.poApprovalRemark && d?.poApprovalRemark !== d?.tlComment && (
                                            <p>
                                                <strong>Remark:</strong> {d.poApprovalRemark}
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
                cellRenderer: createActionColumnRenderer<PurchaseOrderRow>(poActions),
                width: 80,
                pinned: "right" as "right" | "left",
            },
        ],
        [poActions]
    );

    if (!projectId) return null;

    if (isLoading) {
        return <WorkspaceSectionLoading rows={4} />;
    }

    if (isError && (!data || isBlockingOverviewError(error))) {
        return <WorkspaceSectionQueryFallback title="Purchase Orders" description="Purchase orders raised for this project" error={error} onRetry={() => void refetch()} />;
    }

    return (
        <Card>
            <CardHeader className="pb-4">
                <WorkspaceSectionHeader
                    title="Purchase Orders"
                    description={`${purchaseOrders.length} order${purchaseOrders.length !== 1 ? "s" : ""} found`}
                    actions={
                        <Button size="sm" variant="default" disabled={!hasWC} onClick={() => navigate(paths.operations.raisePoForm(projectId))}>
                            <Plus className="mr-1.5 h-4 w-4" />
                            Raise Purchase Order
                        </Button>
                    }
                />
            </CardHeader>
            <CardContent className="space-y-4 pt-0">
                {isError && <WorkspaceStaleAlert onRetry={() => void refetch()} />}
                {purchaseOrders.length > 0 ? (
                    <DataTable
                        data={purchaseOrders}
                        columnDefs={poColumns}
                        onGridReady={params => setPoGridApi(params.api)}
                        gridOptions={{
                            pagination: true,
                            paginationPageSize: 10,
                            domLayout: "autoHeight",
                        }}
                    />
                ) : (
                    <WorkspaceSectionEmpty title="No purchase orders" description="No purchase orders have been raised for this project." />
                )}
            </CardContent>
        </Card>
    );
};
