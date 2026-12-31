import { paths } from "@/app/routes/paths";
import type { ActionItem } from "@/components/ui/ActionMenu";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import DataTable from "@/components/ui/data-table";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useAuth } from "@/contexts/AuthContext";
import { useAllSaleInvoices, useSaleInvoiceTabCounts } from "@/hooks/api/useSaleInvoices";
import { useDebouncedSearch } from "@/hooks/useDebouncedSearch";
import { usePersistentTableState } from "@/hooks/usePersistentTableState";
import type {
    SaleInvoiceListRow,
    SaleInvoiceTab,
} from "@/modules/operations/sale-invoices/helpers/saleInvoice.types";
import { buildSaleInvoiceColumns } from "./helpers/saleInvoiceColumns";
import type { GridApi, GridReadyEvent } from "ag-grid-community";
import { Eye, Pencil, Plus, Search, ShieldCheck } from "lucide-react";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { ProjectPickerDialog } from "@/modules/operations/components/ProjectPickerDialog";

const SUBTABS: { key: SaleInvoiceTab; label: string }[] = [
    { key: "draft", label: "Draft" },
    { key: "tlPending", label: "TL Pending" },
    { key: "accountsPending", label: "A/c Pending" },
    { key: "approved", label: "Approved" },
    { key: "e_invoiced", label: "E-Invoiced" },
    { key: "rejected", label: "Rejected" },
    { key: "cancelled", label: "Cancelled" },
];

type SubTabKey = (typeof SUBTABS)[number]["key"];

const LEGACY_TL_PENDING_TABS = new Set(["pending", "tl_pending", "changes_requested"]);

function normalizeSubTab(key: string): SubTabKey {
    if (SUBTABS.some((tab) => tab.key === key)) return key as SubTabKey;
    if (key === "accounts_pending") return "accountsPending";
    if (LEGACY_TL_PENDING_TABS.has(key)) return "tlPending";
    return "tlPending";
}

const SaleInvoiceListPage: React.FC = () => {
    const navigate = useNavigate();
    const location = useLocation();
    const isAccountsSection = location.pathname.includes("/accounts/");
    const section = isAccountsSection ? "accounts" : "operations";
    const [gridApi, setGridApi] = useState<GridApi | null>(null);
    const [pickerOpen, setPickerOpen] = useState(false);
    const [search, setSearch] = useState("");
    const debouncedSearch = useDebouncedSearch(search, 300);

    const { canApprove } = useAuth();
    const canViewApproval =
        canApprove("ops.sale-invoices") || canApprove("accounts.sale-invoices");

    const { activeTab: activeSubTab, setActiveTab: setActiveSubTab } = usePersistentTableState<SubTabKey>({
        storageKey: "sale-invoices-subtab",
        defaultTab: "tlPending",
        tabParam: "subtab",
    });
    const resolvedSubTab = normalizeSubTab(activeSubTab);

    const { data, isLoading } = useAllSaleInvoices(section, resolvedSubTab);
    const { data: subtabCounts } = useSaleInvoiceTabCounts(section);

    const saleInvoices = useMemo(() => (data?.saleInvoices ?? []) as SaleInvoiceListRow[], [data]);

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
                visible: (row) => ["draft", "tl_pending", "accounts_pending", "rejected", "changes_requested"].includes(row.status),
            },
        ];

        if (canViewApproval) {
            actions.unshift({
                label: "Review & Approve",
                icon: <ShieldCheck className="h-4 w-4" />,
                onClick: (row) => openApproval(row),
                visible: (row) => row.status !== "draft",
            });
        }

        return actions;
    }, [handleView, openEdit, openApproval, canViewApproval]);

    const siColumns = useMemo(
        () => buildSaleInvoiceColumns({ actions: siActions, navigate, includeProject: true }),
        [siActions, navigate],
    );

    return (
        <>
        <Card>
            <CardHeader className="pb-4">
                <div className="flex justify-between items-center gap-2">
                    <CardTitle className="text-base font-semibold">Sale Invoices</CardTitle>
                    <Button size="sm" onClick={() => setPickerOpen(true)}>
                        <Plus className="h-4 w-4" />
                        Add Sale Invoice
                    </Button>
                </div>
                <CardDescription>
                    {saleInvoices.length} invoice{saleInvoices.length !== 1 ? "s" : ""} found
                </CardDescription>
                <Tabs value={resolvedSubTab} onValueChange={(v) => setActiveSubTab(v as SubTabKey)}>
                    <TabsList className="m-auto mb-0">
                        {SUBTABS.map((tab) => (
                            <TabsTrigger key={tab.key} value={tab.key} className="data-[state=active]:shadow-md flex items-center gap-1">
                                {tab.label}
                                <Badge variant="secondary" className="text-xs">{subtabCounts?.[tab.key] ?? 0}</Badge>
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
                        data={saleInvoices}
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
        <ProjectPickerDialog
            open={pickerOpen}
            onOpenChange={setPickerOpen}
            kind="si"
            onConfirm={(projectId) => {
                setPickerOpen(false);
                navigate(paths.operations.raiseSaleInvoiceForm(projectId));
            }}
        />
        </>
    );
};

export default SaleInvoiceListPage;
