import { paths } from "@/app/routes/paths";
import { createActionColumnRenderer } from "@/components/data-grid/renderers/ActionColumnRenderer";
import { ProjectNameCell } from "@/components/data-grid/renderers/ProjectNameCell";
import type { ActionItem } from "@/components/ui/ActionMenu";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import DataTable from "@/components/ui/data-table";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { useAuth } from "@/contexts/AuthContext";
import { useAllSaleInvoices } from "@/hooks/api/useSaleInvoices";
import { useDebouncedSearch } from "@/hooks/useDebouncedSearch";
import { formatDate, formatDateTime } from "@/hooks/useFormatedDate";
import { formatINR } from "@/hooks/useINRFormatter";
import { usePersistentTableState } from "@/hooks/usePersistentTableState";
import type { SaleInvoiceListRow } from "@/modules/operations/sale-invoices/helpers/saleInvoice.types";
import type { ColDef, GridApi, GridReadyEvent, ValueFormatterParams } from "ag-grid-community";
import type { CustomCellRendererProps } from "ag-grid-react";
import { Eye, FileText, Pencil, Search, ShieldCheck } from "lucide-react";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";

const STATUS_CONFIG: Record<string, { label: string; variant: "secondary" | "default" | "outline" | "success" | "destructive" }> = {
    tl_pending: { label: "Pending TL", variant: "outline" },
    changes_requested: { label: "Changes Requested", variant: "default" },
    accounts_pending: { label: "Account Pending", variant: "secondary" },
    draft: { label: "Draft", variant: "secondary" },
    e_invoiced: { label: "E-Invoiced", variant: "success" },
    cancelled: { label: "Cancelled", variant: "destructive" },
    credit_note: { label: "Credit Note", variant: "default" },
    payment_received: { label: "Payment Received", variant: "success" },
    completed: { label: "Completed", variant: "success" },
    rejected: { label: "Rejected", variant: "destructive" },
};

const SUBTABS = [
    {
        key: "pending",
        label: "Pending",
        statuses: ["tl_pending", "accounts_pending", "changes_requested"],
    },
    { key: "draft", label: "Draft", statuses: ["draft"] },
    { key: "e_invoiced", label: "E-Invoiced", statuses: ["e_invoiced"] },
    { key: "rejected", label: "Rejected", statuses: ["rejected"] },
    { key: "cancelled", label: "Cancelled", statuses: ["cancelled"] },
] as const;

type SubTabKey = (typeof SUBTABS)[number]["key"];

const LEGACY_PENDING_TABS = new Set(["tl_pending", "accounts_pending", "changes_requested"]);

function normalizeSubTab(key: string): SubTabKey {
    if (SUBTABS.some((tab) => tab.key === key)) return key as SubTabKey;
    if (LEGACY_PENDING_TABS.has(key)) return "pending";
    return "pending";
}

const SaleInvoiceListPage: React.FC = () => {
    const navigate = useNavigate();
    const location = useLocation();
    const isAccountsSection = location.pathname.includes("/accounts/");
    const { data, isLoading } = useAllSaleInvoices(isAccountsSection ? "accounts" : "operations");
    const [gridApi, setGridApi] = useState<GridApi | null>(null);
    const [search, setSearch] = useState("");
    const debouncedSearch = useDebouncedSearch(search, 300);

    const { canApprove } = useAuth();
    const canViewApproval =
        canApprove("ops.sale-invoices") || canApprove("accounts.sale-invoices");

    const saleInvoices = useMemo(() => (data?.saleInvoices ?? []) as SaleInvoiceListRow[], [data]);

    const { activeTab: activeSubTab, setActiveTab: setActiveSubTab } = usePersistentTableState<SubTabKey>({
        storageKey: "sale-invoices-subtab",
        defaultTab: "pending",
        tabParam: "subtab",
    });
    const resolvedSubTab = normalizeSubTab(activeSubTab);

    const filteredInvoices = useMemo(() => {
        const tab = SUBTABS.find((entry) => entry.key === resolvedSubTab);
        if (!tab) return [];
        return saleInvoices.filter((r) => (tab.statuses as readonly string[]).includes(r.status));
    }, [saleInvoices, resolvedSubTab]);

    const subtabCounts = useMemo(() => {
        const counts: Record<string, number> = {};
        for (const tab of SUBTABS) {
            counts[tab.key] = saleInvoices.filter((r) => (tab.statuses as readonly string[]).includes(r.status)).length;
        }
        return counts;
    }, [saleInvoices]);

    const onGridReady = useCallback((event: GridReadyEvent<SaleInvoiceListRow>) => {
        setGridApi(event.api);
    }, []);

    useEffect(() => {
        gridApi?.setGridOption("quickFilterText", debouncedSearch || undefined);
    }, [debouncedSearch, gridApi]);

    const handleView = useCallback((row: SaleInvoiceListRow) => {
        navigate(paths.operations.viewSaleInvoice(row.id));
    }, [navigate]);

    const openApproval = useCallback((row: SaleInvoiceListRow) => {
        navigate(`/operations/si/${row.id}/approval`);
    }, [navigate]);

    const openEdit = useCallback((row: SaleInvoiceListRow) => {
        navigate(`/operations/sale-invoices/${row.id}/edit`);
    }, [navigate]);

    const siActions: ActionItem<SaleInvoiceListRow>[] = useMemo(() => {
        const actions: ActionItem<SaleInvoiceListRow>[] = [
            {
                label: "View Details",
                icon: <Eye className="h-4 w-4" />,
                onClick: (row) => handleView(row),
            },
            {
                label: "Edit Invoice",
                icon: <Pencil className="h-4 w-4" />,
                onClick: (row) => openEdit(row),
                visible: (row) => ["tl_pending", "accounts_pending", "rejected", "changes_requested"].includes(row.status),
            },
        ];

        if (canViewApproval) {
            actions.unshift({
                label: "Review & Approve",
                icon: <ShieldCheck className="h-4 w-4" />,
                onClick: (row) => openApproval(row),
            });
        }

        return actions;
    }, [handleView, openEdit, openApproval, canViewApproval]);

    const siColumns = useMemo<ColDef<SaleInvoiceListRow>[]>(() => [
        {
            field: "invoiceNumber",
            headerName: "Invoice Number",
            sortable: true,
            filter: true,
            width: 150,
        },
        {
            field: "invoiceDate",
            headerName: "Date",
            sortable: true,
            filter: true,
            valueFormatter: (p: ValueFormatterParams<SaleInvoiceListRow>) => formatDate(p.value),
        },
        {
            field: "billingCustomerName",
            headerName: "Customer",
            sortable: true,
            filter: true,
            flex: 1,
            minWidth: 150,
            getQuickFilterText: (params) => {
                const d = params.data;
                return `${d.billingCustomerName} ${d.billingGst || ""} ${d.billingContactPerson || ""} ${d.billingPhone || ""} ${d.billingEmail || ""}`;
            },
            cellRenderer: (p: CustomCellRendererProps<SaleInvoiceListRow>) => (
                <TooltipProvider>
                    <Tooltip>
                        <TooltipTrigger asChild>
                            <span className="truncate block max-w-[200px]">{p.value || "-"}</span>
                        </TooltipTrigger>
                        <TooltipContent side="top" align="start" className="max-w-xs">
                            <div className="space-y-1 text-xs">
                                <p><strong>GSTIN:</strong> {p.data?.billingGst || "—"}</p>
                                <div className="border-t my-1.5" />
                                <p><strong>Contact Person:</strong> {p.data?.billingContactPerson || "—"}</p>
                                <p><strong>Phone:</strong> {p.data?.billingPhone || "—"}</p>
                                <p><strong>Email:</strong> {p.data?.billingEmail || "—"}</p>
                            </div>
                        </TooltipContent>
                    </Tooltip>
                </TooltipProvider>
            ),
        },
        {
            field: "projectName",
            headerName: "Project Details",
            sortable: true,
            filter: true,
            minWidth: 200,
            cellRenderer: ProjectNameCell<SaleInvoiceListRow>,
        },
        {
            field: "grandTotal",
            headerName: "Invoice Amount",
            sortable: true,
            valueFormatter: (p: ValueFormatterParams<SaleInvoiceListRow>) => formatINR(Number(p.value || 0)),
            getQuickFilterText: (params) => {
                const d = params.data;
                return `${d.grandTotal} ${d.totalPreGst} ${d.totalGst}`;
            },
            cellRenderer: (p: CustomCellRendererProps<SaleInvoiceListRow>) => {
                const d = p.data;
                return (
                    <TooltipProvider>
                        <Tooltip>
                            <TooltipTrigger asChild>
                                <span className="truncate block">{formatINR(Number(p.value || 0))}</span>
                            </TooltipTrigger>
                            <TooltipContent side="top" align="start" className="max-w-xs dark:bg-accent">
                                <div className="space-y-1 text-xs">
                                    <p><strong>Pre GST:</strong> {formatINR(Number(d?.totalPreGst || 0))}</p>
                                    <p><strong>GST:</strong> {formatINR(Number(d?.totalGst || 0))}</p>
                                    <p><strong>Grand Total:</strong> {formatINR(Number(d?.grandTotal || 0))}</p>
                                </div>
                            </TooltipContent>
                        </Tooltip>
                    </TooltipProvider>
                );
            },
        },
        {
            headerName: "PDF",
            filter: false,
            sortable: false,
            maxWidth: 80,
            cellRenderer: (p: CustomCellRendererProps<SaleInvoiceListRow>) => {
                if (!p.data) return null;
                return (
                    <button
                        type="button"
                        className="inline-flex items-center gap-1 font-medium text-primary hover:underline cursor-pointer"
                        onClick={() => navigate(paths.operations.siPdfVersions(p.data!.id))}
                    >
                        <FileText className="h-4 w-4" />
                        PDF
                    </button>
                );
            },
        },
        {
            field: "status",
            headerName: "Status",
            sortable: true,
            filter: true,
            width: 145,
            cellRenderer: (p: CustomCellRendererProps<SaleInvoiceListRow>) => {
                const d = p.data;
                const status = p.value as string;
                const cfg = STATUS_CONFIG[status] || { label: status, variant: "outline" as const };
                const tlStatus = d?.tlStatus ?? 0;
                const tlStatusLabel =
                    tlStatus === 1
                        ? "Approved"
                        : tlStatus === 2
                            ? "Rejected"
                            : tlStatus === 3
                                ? "Edit Requested"
                                : "Pending";

                return (
                    <TooltipProvider>
                        <Tooltip>
                            <TooltipTrigger asChild>
                                <Badge variant={cfg.variant} className="gap-1 cursor-pointer">
                                    {cfg.label}
                                </Badge>
                            </TooltipTrigger>
                            <TooltipContent side="top" align="start" className="max-w-xs dark:bg-accent">
                                <div className="space-y-1 text-xs">
                                    <p><strong>TL Approval:</strong> {tlStatusLabel}</p>
                                    {d?.tlComment && (
                                        <p><strong>TL Comment:</strong> {d.tlComment}</p>
                                    )}
                                    {d?.accountsApprovalRemark && (
                                        <p><strong>Accounts Remark:</strong> {d.accountsApprovalRemark}</p>
                                    )}
                                </div>
                            </TooltipContent>
                        </Tooltip>
                    </TooltipProvider>
                );
            },
        },
        {
            field: "raisedByName",
            headerName: "Raised By",
            sortable: true,
            filter: true,
            cellRenderer: (p: CustomCellRendererProps<SaleInvoiceListRow>) => (
                <TooltipProvider>
                    <Tooltip>
                        <TooltipTrigger asChild>
                            <Badge variant="outline" className="gap-1 cursor-pointer">
                                {p.data?.raisedByName}
                            </Badge>
                        </TooltipTrigger>
                        <TooltipContent side="top" align="start" className="max-w-xs dark:bg-accent">
                            At {formatDateTime(p.data?.createdAt)}
                        </TooltipContent>
                    </Tooltip>
                </TooltipProvider>
            ),
        },
        {
            headerName: "Actions",
            filter: false,
            sortable: false,
            cellRenderer: createActionColumnRenderer<SaleInvoiceListRow>(siActions),
            width: 80,
            pinned: "right" as const,
        },
    ], [siActions, handleView, navigate]);

    return (
        <Card>
            <CardHeader className="pb-4">
                <div className="flex justify-between items-center gap-2">
                    <CardTitle className="text-base font-semibold">Sale Invoices</CardTitle>
                </div>
                <CardDescription>
                    {filteredInvoices.length} invoice{filteredInvoices.length !== 1 ? "s" : ""} found
                </CardDescription>
                <Tabs value={resolvedSubTab} onValueChange={(v) => setActiveSubTab(v as SubTabKey)}>
                    <TabsList className="m-auto mb-0">
                        {SUBTABS.map((tab) => (
                            <TabsTrigger key={tab.key} value={tab.key} className="data-[state=active]:shadow-md flex items-center gap-1">
                                {tab.label}
                                <Badge variant="secondary" className="text-xs">{subtabCounts[tab.key]}</Badge>
                            </TabsTrigger>
                        ))}
                    </TabsList>
                </Tabs>
            </CardHeader>
            <CardContent className="pt-0">
                <div className="flex justify-end">
                    <div className="relative mb-4">
                        <Search className="absolute left-2 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                        <Input
                            type="text"
                            placeholder="Search ..."
                            value={search}
                            onChange={(e) => setSearch(e.target.value)}
                            className="pl-8"
                        />
                    </div>
                </div>
                {isLoading ? (
                    <Skeleton className="h-64 w-full rounded-lg" />
                ) : (
                    <DataTable
                        data={filteredInvoices}
                        columnDefs={siColumns}
                        onGridReady={onGridReady}
                        gridOptions={{
                            pagination: true,
                            paginationPageSize: 100,
                            domLayout: "autoHeight",
                        }}
                    />
                )}
            </CardContent>
        </Card>
    );
};

export default SaleInvoiceListPage;
