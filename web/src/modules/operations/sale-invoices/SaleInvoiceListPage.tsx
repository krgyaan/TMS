import { createActionColumnRenderer } from "@/components/data-grid/renderers/ActionColumnRenderer";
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
import { formatDate } from "@/hooks/useFormatedDate";
import { formatINR } from "@/hooks/useINRFormatter";
import { getShortId } from "@/lib/id-utils";
import { usePersistentTableState } from "@/hooks/usePersistentTableState";
import type { SaleInvoiceListRow } from "@/modules/operations/sale-invoices/helpers/saleInvoice.types";
import type { ColDef, GridApi, GridReadyEvent, ValueFormatterParams } from "ag-grid-community";
import type { CustomCellRendererProps } from "ag-grid-react";
import { Banknote, Eye, HandCoins, LampCeiling, Lock, Search, ShieldCheck } from "lucide-react";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { paths } from "@/app/routes/paths";
import CreditNoteDialog from "./components/CreditNoteDialog";
import HoldAmountDialog from "./components/HoldAmountDialog";
import HoldReleasedDialog from "./components/HoldReleasedDialog";
import PaymentReceivedDialog from "./components/PaymentReceivedDialog";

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
    { key: "cancelled", label: "Cancelled", statuses: ["cancelled"] },
    { key: "payment_received", label: "Payment Received", statuses: ["payment_received"] },
    { key: "credit_note", label: "Credit Note", statuses: ["credit_note"] },
    { key: "rejected", label: "Rejected", statuses: ["rejected"] },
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

    // Dialog states
    const [creditNoteRow, setCreditNoteRow] = useState<SaleInvoiceListRow | null>(null);
    const [paymentReceivedRow, setPaymentReceivedRow] = useState<SaleInvoiceListRow | null>(null);
    const [holdAmountRow, setHoldAmountRow] = useState<SaleInvoiceListRow | null>(null);
    const [holdReleasedRow, setHoldReleasedRow] = useState<SaleInvoiceListRow | null>(null);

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

    const closeAll = useCallback(() => {
        setCreditNoteRow(null);
        setPaymentReceivedRow(null);
        setHoldAmountRow(null);
        setHoldReleasedRow(null);
    }, []);

    const openApproval = useCallback((row: SaleInvoiceListRow) => {
        navigate(`/operations/si/${row.id}/approval`);
    }, [navigate]);

    const siActions: ActionItem<SaleInvoiceListRow>[] = useMemo(() => {
        const base: ActionItem<SaleInvoiceListRow>[] = [
            {
                label: "View Details",
                icon: <Eye className="h-4 w-4" />,
                onClick: (row) => handleView(row),
            },
        ];
        if (canViewApproval) {
            base.unshift({
                label: "Review & Approve",
                icon: <ShieldCheck className="h-4 w-4" />,
                onClick: (row) => openApproval(row),
            });
        }


        if (isAccountsSection) {
            return [
                {
                    label: "Credit Note",
                    icon: <LampCeiling className="h-4 w-4" />,
                    onClick: (row) => setCreditNoteRow(row),
                    visible: (row) => row.status === "e_invoiced",
                },
                {
                    label: "Payment Received",
                    icon: <Banknote className="h-4 w-4" />,
                    onClick: (row) => setPaymentReceivedRow(row),
                    visible: (row) => row.status === "e_invoiced" || row.status === "credit_note",
                },
                {
                    label: "Hold Amount",
                    icon: <Lock className="h-4 w-4" />,
                    onClick: (row) => setHoldAmountRow(row),
                    visible: (row) => row.status !== "cancelled",
                },
                {
                    label: "Release Hold",
                    icon: <HandCoins className="h-4 w-4" />,
                    onClick: (row) => setHoldReleasedRow(row),
                    visible: (row) => row.status !== "cancelled",
                },
                ...base,
            ];
        }

        return [...base];
    }, [isAccountsSection, handleView, openApproval, canViewApproval]);

    const statusBadge = (status: string) => {
        const cfg = STATUS_CONFIG[status] || { label: status, variant: "outline" as const };
        return <Badge variant={cfg.variant}>{cfg.label}</Badge>;
    };

    const siColumns = useMemo<ColDef<SaleInvoiceListRow>[]>(() => [
        {
            field: "invoiceNumber",
            headerName: "Invoice Number",
            sortable: true,
            filter: true,
            width: 300,
            flex: 1,
            cellRenderer: (p: CustomCellRendererProps<SaleInvoiceListRow>) => (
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
            field: "invoiceDate",
            headerName: "Date",
            sortable: true,
            filter: true,
            valueFormatter: (p: ValueFormatterParams<SaleInvoiceListRow>) => formatDate(p.value),
        },
        {
            field: "projectName",
            headerName: "Project",
            sortable: true,
            filter: true,
            flex: 1,
        },
        {
            field: "billingCustomerName",
            headerName: "Customer",
            sortable: true,
            filter: true,
            flex: 1,
            minWidth: 150,
        },
        {
            field: "totalPreGst",
            headerName: "Pre-GST",
            sortable: true,
            valueFormatter: (p: ValueFormatterParams<SaleInvoiceListRow>) => formatINR(Number(p.value || 0)),
        },
        {
            field: "totalGst",
            headerName: "GST",
            sortable: true,
            valueFormatter: (p: ValueFormatterParams<SaleInvoiceListRow>) => formatINR(Number(p.value || 0)),
        },
        {
            field: "grandTotal",
            headerName: "Total",
            sortable: true,
            valueFormatter: (p: ValueFormatterParams<SaleInvoiceListRow>) => formatINR(Number(p.value || 0)),
        },
        {
            field: "status",
            headerName: "Status",
            sortable: true,
            filter: true,
            cellRenderer: (p: CustomCellRendererProps<SaleInvoiceListRow>) => statusBadge(p.value),
        },
        {
            field: "raisedByName",
            headerName: "Raised By",
            sortable: true,
            filter: true,
        },
        {
            headerName: "Actions",
            filter: false,
            sortable: false,
            cellRenderer: createActionColumnRenderer<SaleInvoiceListRow>(siActions),
            width: 80,
            pinned: "right" as const,
        },
    ], [siActions]);

    return (
        <>
            <Card>
                <CardHeader className="pb-4">
                    <CardTitle className="text-base font-semibold">Sale Invoices</CardTitle>
                    <CardDescription>{filteredInvoices.length} invoice{filteredInvoices.length !== 1 ? "s" : ""} found</CardDescription>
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

            <CreditNoteDialog row={creditNoteRow} open={creditNoteRow !== null} onClose={closeAll} />
            <PaymentReceivedDialog row={paymentReceivedRow} open={paymentReceivedRow !== null} onClose={closeAll} />
            <HoldAmountDialog row={holdAmountRow} open={holdAmountRow !== null} onClose={closeAll} />
            <HoldReleasedDialog row={holdReleasedRow} open={holdReleasedRow !== null} onClose={closeAll} />
        </>
    );
};

export default SaleInvoiceListPage;
