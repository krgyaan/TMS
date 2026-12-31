import { createActionColumnRenderer } from "@/components/data-grid/renderers/ActionColumnRenderer";
import type { ActionItem } from "@/components/ui/ActionMenu";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import DataTable from "@/components/ui/data-table";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { useAuth } from "@/contexts/AuthContext";
import { useAllPurchaseInvoices } from "@/hooks/api/usePurchaseInvoices";
import { useDebouncedSearch } from "@/hooks/useDebouncedSearch";
import { formatDate } from "@/hooks/useFormatedDate";
import { formatINR } from "@/hooks/useINRFormatter";
import type {
    PurchaseInvoiceApprovalStatus,
    PurchaseInvoiceRow,
} from "@/modules/operations/purchase-invoices/helpers/purchaseInvoice.types";
import { PurchaseInvoiceStatusBadge } from "@/modules/operations/purchase-invoices/helpers/purchaseInvoiceStatus";
import type { ColDef, GridApi, GridReadyEvent, ValueFormatterParams } from "ag-grid-community";
import type { CustomCellRendererProps } from "ag-grid-react";
import { Eye, RefreshCw, Search, ShieldCheck } from "lucide-react";
import React, { useEffect, useMemo, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";

interface PurchaseInvoiceListPageProps {
    status: PurchaseInvoiceApprovalStatus;
}

const PurchaseInvoiceListPage: React.FC<PurchaseInvoiceListPageProps> = ({ status }) => {
    const navigate = useNavigate();
    const location = useLocation();
    const isAccountsSection = location.pathname.includes("/accounts/");
    const sectionPath = isAccountsSection ? "/accounts/purchase-invoices" : "/operations/purchase-invoices";
    const { canApprove } = useAuth();
    const canApproveInvoices = canApprove("accounts.purchase-invoices");

    const [gridApi, setGridApi] = useState<GridApi | null>(null);
    const [search, setSearch] = useState("");
    const debouncedSearch = useDebouncedSearch(search, 300);

    const { data, isLoading, isError, refetch } = useAllPurchaseInvoices(status);
    const purchaseInvoices = (data ?? []) as PurchaseInvoiceRow[];

    const onGridReady = (event: GridReadyEvent<PurchaseInvoiceRow>) => {
        setGridApi(event.api);
    };

    useEffect(() => {
        gridApi?.setGridOption("quickFilterText", debouncedSearch || undefined);
    }, [debouncedSearch, gridApi]);

    const actions = useMemo<ActionItem<PurchaseInvoiceRow>[]>(() => {
        const items: ActionItem<PurchaseInvoiceRow>[] = [];
        if (canApproveInvoices && status === "pending") {
            items.push({
                label: "Review & Approve",
                icon: <ShieldCheck className="h-4 w-4" />,
                onClick: (row) => navigate(`${sectionPath}/${row.id}`),
            });
        }
        items.push({
            label: "View Details",
            icon: <Eye className="h-4 w-4" />,
            onClick: (row) => navigate(`${sectionPath}/${row.id}`),
        });
        return items;
    }, [canApproveInvoices, navigate, sectionPath, status]);

    const columns = useMemo<ColDef<PurchaseInvoiceRow>[]>(
        () => [
            {
                field: "invoiceNo",
                headerName: "Invoice No",
                sortable: true,
                filter: true,
                minWidth: 150,
                cellRenderer: (p: CustomCellRendererProps<PurchaseInvoiceRow>) => (
                    <button
                        type="button"
                        className="text-left font-medium text-primary hover:underline"
                        onClick={() => p.data?.id && navigate(`${sectionPath}/${p.data.id}`)}
                    >
                        {p.value || "—"}
                    </button>
                ),
            },
            {
                field: "projectName",
                headerName: "Project",
                sortable: true,
                filter: true,
                minWidth: 180,
                valueGetter: (p) => p.data?.projectName || p.data?.projectCode || `#${p.data?.projectId ?? ""}`,
            },
            {
                headerName: "PO / VWO",
                sortable: false,
                filter: false,
                minWidth: 130,
                valueGetter: (p) => p.data?.poNumber || p.data?.woNumber || "—",
            },
            {
                field: "partyName",
                headerName: "Party",
                sortable: true,
                filter: true,
                minWidth: 160,
            },
            {
                field: "invoiceDate",
                headerName: "Invoice Date",
                sortable: true,
                filter: true,
                valueFormatter: (p: ValueFormatterParams<PurchaseInvoiceRow>) => formatDate(p.value),
            },
            {
                field: "valuePreGst",
                headerName: "Pre GST",
                sortable: true,
                valueFormatter: (p: ValueFormatterParams<PurchaseInvoiceRow>) => formatINR(p.value),
            },
            {
                field: "gstAmount",
                headerName: "GST",
                sortable: true,
                valueFormatter: (p: ValueFormatterParams<PurchaseInvoiceRow>) => formatINR(p.value),
            },
            {
                headerName: "Total",
                sortable: false,
                valueGetter: (p) => Number(p.data?.valuePreGst || 0) + Number(p.data?.gstAmount || 0),
                valueFormatter: (p: ValueFormatterParams<PurchaseInvoiceRow>) => formatINR(p.value),
            },
            {
                field: "uploadedByName",
                headerName: "Uploaded By",
                sortable: false,
                filter: true,
                minWidth: 130,
                valueGetter: (p) => p.data?.uploadedByName || "—",
            },
            {
                field: "approvalStatus",
                headerName: "Status",
                sortable: true,
                filter: true,
                minWidth: 145,
                cellRenderer: (p: CustomCellRendererProps<PurchaseInvoiceRow>) => (
                    <PurchaseInvoiceStatusBadge status={p.value} />
                ),
            },
            {
                headerName: "Actions",
                sortable: false,
                filter: false,
                width: 80,
                pinned: "right" as const,
                cellRenderer: createActionColumnRenderer<PurchaseInvoiceRow>(actions),
            },
        ],
        [actions, navigate, sectionPath],
    );

    return (
        <Card>
            <CardHeader className="pb-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                        <CardTitle className="text-lg">
                            {status === "pending" ? "Pending Approval" : status === "approved" ? "Approved" : "Rejected"}{" "}
                            Purchase Invoices
                        </CardTitle>
                        <CardDescription>
                            {purchaseInvoices.length} invoice{purchaseInvoices.length !== 1 ? "s" : ""} found
                        </CardDescription>
                    </div>
                    <div className="flex items-center gap-2">
                        <div className="relative w-72">
                            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                            <Input
                                value={search}
                                onChange={(event) => setSearch(event.target.value)}
                                placeholder="Search invoice, project, party..."
                                className="pl-8"
                            />
                        </div>
                        <Button type="button" variant="outline" size="icon" onClick={() => void refetch()}>
                            <RefreshCw className="h-4 w-4" />
                        </Button>
                    </div>
                </div>
            </CardHeader>
            <CardContent className="pt-0">
                {isLoading ? (
                    <div className="space-y-2">
                        {[1, 2, 3, 4].map((item) => (
                            <Skeleton key={item} className="h-12 w-full" />
                        ))}
                    </div>
                ) : isError ? (
                    <div className="rounded-lg border border-destructive/30 p-6 text-sm text-destructive">
                        Could not load purchase invoices.
                    </div>
                ) : purchaseInvoices.length === 0 ? (
                    <div className="rounded-lg border border-dashed p-8 text-center text-sm text-muted-foreground">
                        No purchase invoices in this tab.
                    </div>
                ) : (
                    <DataTable
                        data={purchaseInvoices}
                        columnDefs={columns}
                        onGridReady={onGridReady}
                        gridOptions={{
                            pagination: true,
                            paginationPageSize: 10,
                            domLayout: "autoHeight",
                        }}
                    />
                )}
            </CardContent>
        </Card>
    );
};

export default PurchaseInvoiceListPage;
