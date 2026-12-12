import { paths } from "@/app/routes/paths";
import { createActionColumnRenderer } from "@/components/data-grid/renderers/ActionColumnRenderer";
import type { ActionItem } from "@/components/ui/ActionMenu";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import DataTable from "@/components/ui/data-table";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { useProjectPurchaseInvoices } from "@/hooks/api/usePurchaseInvoices";
import { formatDate } from "@/hooks/useFormatedDate";
import { formatINR } from "@/hooks/useINRFormatter";
import { getShortId } from "@/lib/id-utils";
import type { PurchaseInvoiceRow } from "@/modules/operations/purchase-invoices/helpers/purchaseInvoice.types";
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
import { Edit, ExternalLink, Plus } from "lucide-react";
import React, { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { fileUploadService } from "@/services/api/file-upload.service";

interface PurchaseInvoicesSectionProps {
    projectId: number | null;
}

export const PurchaseInvoicesSection: React.FC<PurchaseInvoicesSectionProps> = ({ projectId }) => {
    const navigate = useNavigate();
    const [piGridApi, setPiGridApi] = useState<GridApi | null>(null);
    const { data, isLoading, isError, error, refetch } = useProjectPurchaseInvoices(projectId!);

    const purchaseInvoices = data ?? [];

    const piActions: ActionItem<PurchaseInvoiceRow>[] = useMemo(
        () => [
            {
                label: "Edit Invoice",
                icon: <Edit className="h-4 w-4" />,
                onClick: row => navigate(paths.operations.editProjectPurchaseInvoicePage(row.id, projectId!)),
            },
            {
                label: "View File",
                icon: <ExternalLink className="h-4 w-4" />,
                onClick: row => row.invoiceFile && window.open(fileUploadService.getFileUrl(row.invoiceFile), "_blank"),
            },
        ],
        [navigate, projectId]
    );

    const piColumns = useMemo<ColDef<PurchaseInvoiceRow>[]>(
        () => [
            {
                field: "invoiceNo",
                headerName: "Invoice No",
                sortable: true,
                filter: true,
                width: 250,
                flex: 1,
                cellRenderer: (p: CustomCellRendererProps<PurchaseInvoiceRow>) => (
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
                headerName: "PO / WO",
                filter: false,
                width: 250,
                flex: 1,
                cellRenderer: (p: CustomCellRendererProps<PurchaseInvoiceRow>) => (
                    <div className="flex flex-col gap-1">
                        <TooltipProvider>
                            <Tooltip>
                                <TooltipTrigger asChild>
                                    <span className="text-sm">
                                        {p.data?.poNumber
                                            ? getShortId(p.data?.poNumber)
                                                ? getShortId(p.data?.poNumber)
                                                : "Direct"
                                            : p.data?.woNumber
                                              ? getShortId(p.data?.woNumber)
                                              : "Direct"}
                                    </span>
                                </TooltipTrigger>
                                <TooltipContent>{p.data?.poNumber ? p.data?.poNumber : p.data?.woNumber}</TooltipContent>
                            </Tooltip>
                        </TooltipProvider>
                    </div>
                ),
            },
            {
                field: "category",
                headerName: "Category",
                sortable: true,
                filter: true,
                width: 130,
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
                field: "valuePreGst",
                headerName: "Value (Pre GST)",
                sortable: true,
                valueFormatter: (p: ValueFormatterParams<PurchaseInvoiceRow>) => formatINR(p.value),
            },
            {
                field: "gstAmount",
                headerName: "GST Amount",
                sortable: true,
                valueFormatter: (p: ValueFormatterParams<PurchaseInvoiceRow>) => formatINR(p.value),
            },
            {
                field: "total",
                headerName: "Amount",
                sortable: true,
                cellRenderer: (p: ValueFormatterParams<PurchaseInvoiceRow>) => {
                    const total = Number(p?.data?.valuePreGst || 0) + Number(p?.data?.gstAmount || 0);
                    return <span>{formatINR(total)}</span>;
                },
            },
            {
                field: "invoiceDate",
                headerName: "Invoice Date",
                sortable: true,
                filter: true,
                valueFormatter: (p: ValueFormatterParams<PurchaseInvoiceRow>) => formatDate(p.value),
            },
            {
                headerName: "Actions",
                filter: false,
                sortable: false,
                cellRenderer: createActionColumnRenderer<PurchaseInvoiceRow>(piActions),
                width: 80,
                pinned: "right" as "right" | "left",
            },
        ],
        [piActions]
    );

    if (!projectId) return null;

    if (isLoading) {
        return <WorkspaceSectionLoading rows={4} />;
    }

    if (isError && (!data || isBlockingOverviewError(error))) {
        return <WorkspaceSectionQueryFallback title="Purchase Invoices" description="Purchase invoices recorded for this project" error={error} onRetry={() => void refetch()} />;
    }

    return (
        <Card>
            <CardHeader className="pb-4">
                <WorkspaceSectionHeader
                    title="Purchase Invoices"
                    description={`${purchaseInvoices.length} invoice${purchaseInvoices.length !== 1 ? "s" : ""} found`}
                    actions={
                        <Button size="sm" variant="default" onClick={() => navigate(paths.operations.raiseProjectPurchaseInvoiceForm(projectId))}>
                            <Plus className="mr-1.5 h-4 w-4" />
                            New PI
                        </Button>
                    }
                />
            </CardHeader>
            <CardContent className="space-y-4 pt-0">
                {isError && <WorkspaceStaleAlert onRetry={() => void refetch()} />}
                {purchaseInvoices.length > 0 ? (
                    <DataTable
                        data={purchaseInvoices}
                        columnDefs={piColumns}
                        onGridReady={params => setPiGridApi(params.api)}
                        gridOptions={{
                            pagination: true,
                            paginationPageSize: 10,
                            domLayout: "autoHeight",
                        }}
                    />
                ) : (
                    <WorkspaceSectionEmpty title="No purchase invoices" description="No purchase invoices have been recorded for this project." />
                )}
            </CardContent>
        </Card>
    );
};
