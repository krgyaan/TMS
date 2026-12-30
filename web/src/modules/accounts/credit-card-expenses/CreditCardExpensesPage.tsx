import { useMemo, useState } from "react";
import type { ColDef, GridOptions } from "ag-grid-community";
import type { CustomCellRendererProps } from "ag-grid-react";
import { AlertCircle, CreditCard, ExternalLink, FileX2, Pencil, Plus, Search, Ticket, Trash2 } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import DataTable from "@/components/ui/data-table";
import { ConfirmDeleteModal } from "@/components/ui/ConfirmDeleteModal";
import type { ActionItem } from "@/components/ui/ActionMenu";
import { createActionColumnRenderer } from "@/components/data-grid/renderers/ActionColumnRenderer";
import { currencyCol, dateOnlyCol } from "@/components/data-grid";
import { useAuth } from "@/contexts/AuthContext";
import { usePersistentTableState } from "@/hooks/usePersistentTableState";
import { formatINR } from "@/hooks/useINRFormatter";
import { fileUploadService } from "@/services/api/file-upload.service";
import {
    useCardSpendReport,
    useCreditCardExpenses,
    useCreditCardVouchers,
    useCreditCardVoucherUsages,
    useDeleteCreditCardExpense,
    useDeleteVoucherUsage,
    useProjectCostReport,
} from "@/hooks/api/useCreditCardExpenses";
import { AddCardModal } from "./components/AddCardModal";
import { AddVoucherModal } from "./components/AddVoucherModal";
import { AddExpenseModal } from "./components/AddExpenseModal";
import {
    EXPENSE_TYPE_LABELS,
    formatCreditCardLabel,
    type AddExpenseModalType,
} from "./helpers/creditCardExpenses.schema";
import type {
    CardSpendReportRow,
    CreditCardExpenseRow,
    CreditCardExpenseType,
    CreditCardVoucherRow,
    CreditCardVoucherUsageRow,
    ProjectCostReportRow,
} from "./helpers/creditCardExpenses.types";

const PERMISSION_MODULE = "accounts.fixed-expenses";

type MainTab = "expenses" | "vouchers" | "card-spend" | "project-cost";
type ExpenseTypeFilter = "ALL" | CreditCardExpenseType;

const InvoiceLinkCell = ({ value }: { value?: string | null }) => {
    if (!value) return <span className="text-xs text-muted-foreground">—</span>;
    return (
        <a
            href={fileUploadService.getFileUrl(value)}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 text-xs text-primary hover:underline"
            onClick={e => e.stopPropagation()}
        >
            <ExternalLink className="h-3.5 w-3.5" />
            View
        </a>
    );
};

const CreditCardExpensesPage = () => {
    const { canCreate, isAdmin, isSuperUser } = useAuth();
    const allowCreate = canCreate(PERMISSION_MODULE);
    // Edit and Delete are strictly restricted to Admin and Super User roles
    const canEditOrDelete = isAdmin || isSuperUser;

    const deleteExpenseMutation = useDeleteCreditCardExpense();
    const deleteUsageMutation = useDeleteVoucherUsage();

    const {
        activeTab,
        setActiveTab,
        search,
        setSearch,
        debouncedSearch,
        pagination,
        setPagination,
        handleSortChanged,
        handlePageSizeChange,
    } = usePersistentTableState<MainTab>({
        storageKey: "accounts-credit-card-expenses",
        defaultTab: "expenses",
        defaultPageSize: 50,
    });

    const [expenseTypeFilter, setExpenseTypeFilter] = useState<ExpenseTypeFilter>("ALL");
    const [cardModalOpen, setCardModalOpen] = useState(false);
    const [voucherModalState, setVoucherModalState] = useState<{
        open: boolean;
        editing: CreditCardExpenseRow | null;
    }>({ open: false, editing: null });
    const [expenseModalState, setExpenseModalState] = useState<{
        open: boolean;
        initialExpenseType: AddExpenseModalType;
        initialVoucherId: number | null;
        editingProjectExpense: CreditCardExpenseRow | null;
        editingVoucherUsage: CreditCardVoucherUsageRow | null;
    }>({
        open: false,
        initialExpenseType: "PROJECT_EXPENSE",
        initialVoucherId: null,
        editingProjectExpense: null,
        editingVoucherUsage: null,
    });
    const [deleteTarget, setDeleteTarget] = useState<
        | { kind: "expense"; row: CreditCardExpenseRow }
        | { kind: "usage"; row: CreditCardVoucherUsageRow }
        | null
    >(null);

    const {
        data: expensesResponse,
        isLoading: isExpensesLoading,
        isFetching: isExpensesFetching,
        error: expensesError,
        refetch: refetchExpenses,
    } = useCreditCardExpenses({
        page: pagination.pageIndex + 1,
        limit: pagination.pageSize,
        expenseType: expenseTypeFilter === "ALL" ? undefined : expenseTypeFilter,
        search: debouncedSearch || undefined,
    });

    const {
        data: vouchers = [],
        isLoading: isVouchersLoading,
        isFetching: isVouchersFetching,
    } = useCreditCardVouchers(false);

    const {
        data: usagesResponse,
        isLoading: isUsagesLoading,
        isFetching: isUsagesFetching,
    } = useCreditCardVoucherUsages({
        page: 1,
        limit: 100,
        search: debouncedSearch || undefined,
    });

    const {
        data: cardSpendReport,
        isLoading: isCardReportLoading,
        isFetching: isCardReportFetching,
    } = useCardSpendReport();

    const {
        data: projectCostReport,
        isLoading: isProjectReportLoading,
        isFetching: isProjectReportFetching,
    } = useProjectCostReport();

    const expenses = expensesResponse?.data ?? [];
    const totalExpenses = expensesResponse?.meta?.total ?? 0;
    const usages = usagesResponse?.data ?? [];

    const filteredVouchers = useMemo(() => {
        const q = debouncedSearch.trim().toLowerCase();
        if (!q) return vouchers;
        return vouchers.filter(
            v =>
                v.voucherName.toLowerCase().includes(q) ||
                (v.creditCardName ?? "").toLowerCase().includes(q) ||
                (v.creditCardLast4 ?? "").includes(q),
        );
    }, [vouchers, debouncedSearch]);

    const filteredCardSpend = useMemo(() => {
        const rows = cardSpendReport?.data ?? [];
        const q = debouncedSearch.trim().toLowerCase();
        if (!q) return rows;
        return rows.filter(
            r =>
                r.creditCardName.toLowerCase().includes(q) ||
                r.creditCardLast4.includes(q),
        );
    }, [cardSpendReport, debouncedSearch]);

    const filteredProjectCost = useMemo(() => {
        const rows = projectCostReport?.data ?? [];
        const q = debouncedSearch.trim().toLowerCase();
        if (!q) return rows;
        return rows.filter(
            r =>
                (r.projectCode ?? "").toLowerCase().includes(q) ||
                (r.projectName ?? "").toLowerCase().includes(q),
        );
    }, [projectCostReport, debouncedSearch]);

    // -------------------------------------------------------------------------
    // AG Grid Column Definitions & Options (memoized for zero flicker)
    // -------------------------------------------------------------------------

    const expenseRowActions = useMemo<ActionItem<CreditCardExpenseRow>[]>(
        () => [
            {
                label: "Edit",
                icon: <Pencil className="h-4 w-4" />,
                visible: () => canEditOrDelete,
                onClick: row => {
                    if (row.expenseType === "VOUCHER_PURCHASE") {
                        setVoucherModalState({ open: true, editing: row });
                    } else {
                        setExpenseModalState({
                            open: true,
                            initialExpenseType: "PROJECT_EXPENSE",
                            initialVoucherId: null,
                            editingProjectExpense: row,
                            editingVoucherUsage: null,
                        });
                    }
                },
            },
            {
                label: "Delete",
                icon: <Trash2 className="h-4 w-4 text-red-500" />,
                className: "text-red-600",
                visible: () => canEditOrDelete,
                onClick: row => setDeleteTarget({ kind: "expense", row }),
            },
        ],
        [canEditOrDelete],
    );

    const usageRowActions = useMemo<ActionItem<CreditCardVoucherUsageRow>[]>(
        () => [
            {
                label: "Edit",
                icon: <Pencil className="h-4 w-4" />,
                visible: () => canEditOrDelete,
                onClick: row => {
                    setExpenseModalState({
                        open: true,
                        initialExpenseType: "VOUCHER_EXPENSE",
                        initialVoucherId: row.voucherId,
                        editingProjectExpense: null,
                        editingVoucherUsage: row,
                    });
                },
            },
            {
                label: "Delete",
                icon: <Trash2 className="h-4 w-4 text-red-500" />,
                className: "text-red-600",
                visible: () => canEditOrDelete,
                onClick: row => setDeleteTarget({ kind: "usage", row }),
            },
        ],
        [canEditOrDelete],
    );

    const expenseColumnDefs = useMemo<ColDef<CreditCardExpenseRow>[]>(
        () => [
            dateOnlyCol<CreditCardExpenseRow>("expenseDate", {
                headerName: "Date",
                width: 120,
                minWidth: 110,
                cellClass: "flex items-center whitespace-nowrap",
            }),
            {
                colId: "creditCard",
                headerName: "Credit Card",
                flex: 1.1,
                minWidth: 170,
                cellClass: "flex items-center font-medium",
                valueGetter: params =>
                    params.data ? formatCreditCardLabel(params.data.creditCardName, params.data.creditCardLast4) : "",
            },
            {
                field: "expenseType",
                headerName: "Type",
                width: 150,
                minWidth: 135,
                cellClass: "flex items-center",
                cellRenderer: (params: CustomCellRendererProps<CreditCardExpenseRow>) => {
                    const type = params.data?.expenseType;
                    if (!type) return null;
                    return (
                        <Badge variant={type === "VOUCHER_PURCHASE" ? "secondary" : "outline"} className="whitespace-nowrap">
                            {EXPENSE_TYPE_LABELS[type]}
                        </Badge>
                    );
                },
            },
            {
                colId: "projectOrVoucher",
                headerName: "Project / Voucher",
                flex: 1.6,
                minWidth: 200,
                wrapText: true,
                autoHeight: true,
                cellClass: "flex items-center",
                valueGetter: params => {
                    const row = params.data;
                    if (!row) return "";
                    if (row.expenseType === "VOUCHER_PURCHASE") {
                        return row.voucherName ?? "Voucher";
                    }
                    return [row.projectCode, row.projectName].filter(Boolean).join(" — ") || "";
                },
                cellRenderer: (params: CustomCellRendererProps<CreditCardExpenseRow>) => {
                    const row = params.data;
                    if (!row) return null;
                    if (row.expenseType === "VOUCHER_PURCHASE") {
                        return (
                            <div className="py-1.5 leading-snug">
                                <span className="font-medium block">{row.voucherName || "Voucher"}</span>
                                {row.voucherRemainingBalance !== null && (
                                    <span className="text-xs text-muted-foreground">
                                        Remaining: {formatINR(row.voucherRemainingBalance)}
                                    </span>
                                )}
                            </div>
                        );
                    }
                    return (
                        <div className="py-1.5 leading-snug break-words whitespace-normal">
                            {[row.projectCode, row.projectName].filter(Boolean).join(" — ") || "—"}
                        </div>
                    );
                },
            },
            currencyCol<CreditCardExpenseRow>("amount", {
                headerName: "Amount",
                width: 130,
                minWidth: 115,
                headerClass: "ag-right-aligned-header",
                cellClass: "flex items-center justify-end font-semibold tabular-nums whitespace-nowrap",
            }),
            {
                field: "invoiceFile",
                headerName: "Invoice",
                width: 95,
                minWidth: 85,
                sortable: false,
                filter: false,
                cellClass: "flex items-center",
                cellRenderer: (params: CustomCellRendererProps<CreditCardExpenseRow>) => (
                    <InvoiceLinkCell value={params.data?.invoiceFile} />
                ),
            },
            {
                field: "createdByName",
                headerName: "Added By",
                flex: 0.9,
                minWidth: 120,
                cellClass: "flex items-center text-muted-foreground",
                valueFormatter: params => params.value || "—",
            },
            ...(canEditOrDelete
                ? [
                      {
                          colId: "actions",
                          headerName: "Actions",
                          width: 76,
                          minWidth: 68,
                          maxWidth: 84,
                          sortable: false,
                          filter: false,
                          resizable: false,
                          pinned: "right" as const,
                          cellClass: "flex items-center justify-center",
                          cellRenderer: createActionColumnRenderer(expenseRowActions),
                      },
                  ]
                : []),
        ],
        [canEditOrDelete, expenseRowActions],
    );

    const voucherColumnDefs = useMemo<ColDef<CreditCardVoucherRow>[]>(
        () => [
            {
                field: "voucherName",
                headerName: "Voucher Name",
                flex: 1.3,
                minWidth: 180,
                wrapText: true,
                autoHeight: true,
                cellClass: "flex items-center font-medium",
                cellRenderer: (params: CustomCellRendererProps<CreditCardVoucherRow>) => (
                    <div className="py-1.5 leading-snug break-words whitespace-normal">
                        {params.data?.voucherName || "—"}
                    </div>
                ),
            },
            dateOnlyCol<CreditCardVoucherRow>("purchaseDate", {
                headerName: "Purchased On",
                width: 145,
                minWidth: 135,
                cellClass: "flex items-center whitespace-nowrap",
            }),
            {
                colId: "card",
                headerName: "Card",
                flex: 1.2,
                minWidth: 185,
                cellClass: "flex items-center text-xs text-muted-foreground",
                valueGetter: params =>
                    params.data?.creditCardName && params.data?.creditCardLast4
                        ? formatCreditCardLabel(params.data.creditCardName, params.data.creditCardLast4)
                        : "—",
            },
            currencyCol<CreditCardVoucherRow>("purchaseAmount", {
                headerName: "Original",
                width: 140,
                minWidth: 130,
                filter: false,
                headerClass: "ag-right-aligned-header",
                cellClass: "flex items-center justify-end tabular-nums whitespace-nowrap",
            }),
            currencyCol<CreditCardVoucherRow>("usedAmount", {
                headerName: "Used",
                width: 130,
                minWidth: 120,
                filter: false,
                headerClass: "ag-right-aligned-header",
                cellClass: "flex items-center justify-end tabular-nums text-muted-foreground whitespace-nowrap",
            }),
            currencyCol<CreditCardVoucherRow>("remainingBalance", {
                headerName: "Remaining Balance",
                width: 195,
                minWidth: 185,
                filter: false,
                headerClass: "ag-right-aligned-header",
                cellClass: "flex items-center justify-end whitespace-nowrap",
                cellRenderer: (params: CustomCellRendererProps<CreditCardVoucherRow>) => {
                    const bal = params.data?.remainingBalance ?? 0;
                    return (
                        <Badge variant={bal > 0 ? "secondary" : "outline"} className="tabular-nums whitespace-nowrap">
                            {formatINR(bal)}
                        </Badge>
                    );
                },
            }),
            {
                colId: "action",
                headerName: "Action",
                width: 145,
                minWidth: 140,
                maxWidth: 160,
                sortable: false,
                filter: false,
                resizable: false,
                pinned: "right",
                cellClass: "flex items-center justify-center",
                cellRenderer: (params: CustomCellRendererProps<CreditCardVoucherRow>) => {
                    const row = params.data;
                    if (!row) return null;
                    if (allowCreate && row.remainingBalance > 0) {
                        return (
                            <Button
                                size="sm"
                                variant="outline"
                                className="h-7 px-3 text-xs whitespace-nowrap shrink-0"
                                onClick={e => {
                                    e.stopPropagation();
                                    setExpenseModalState({
                                        open: true,
                                        initialExpenseType: "VOUCHER_EXPENSE",
                                        initialVoucherId: row.id,
                                        editingProjectExpense: null,
                                        editingVoucherUsage: null,
                                    });
                                }}
                            >
                                Record Use
                            </Button>
                        );
                    }
                    return <span className="text-xs text-muted-foreground whitespace-nowrap">Exhausted</span>;
                },
            },
        ],
        [allowCreate],
    );

    const usageColumnDefs = useMemo<ColDef<CreditCardVoucherUsageRow>[]>(
        () => [
            dateOnlyCol<CreditCardVoucherUsageRow>("usageDate", {
                headerName: "Date Used",
                width: 135,
                minWidth: 125,
                cellClass: "flex items-center whitespace-nowrap",
            }),
            {
                field: "voucherName",
                headerName: "Voucher",
                flex: 1.1,
                minWidth: 155,
                wrapText: true,
                autoHeight: true,
                cellClass: "flex items-center font-medium",
                cellRenderer: (params: CustomCellRendererProps<CreditCardVoucherUsageRow>) => (
                    <div className="py-1.5 leading-snug break-words whitespace-normal">
                        {params.data?.voucherName || "—"}
                    </div>
                ),
            },
            {
                colId: "project",
                headerName: "Project Code",
                flex: 1.9,
                minWidth: 240,
                wrapText: true,
                autoHeight: true,
                cellClass: "flex items-center",
                valueGetter: params => {
                    const r = params.data;
                    if (!r) return "";
                    return [r.projectCode, r.projectName].filter(Boolean).join(" — ") || `Project #${r.projectId}`;
                },
                cellRenderer: (params: CustomCellRendererProps<CreditCardVoucherUsageRow>) => {
                    const r = params.data;
                    if (!r) return null;
                    const label = [r.projectCode, r.projectName].filter(Boolean).join(" — ") || `Project #${r.projectId}`;
                    return <div className="py-1.5 leading-snug break-words whitespace-normal">{label}</div>;
                },
            },
            currencyCol<CreditCardVoucherUsageRow>("amountUsed", {
                headerName: "Amount Used",
                width: 155,
                minWidth: 145,
                filter: false,
                headerClass: "ag-right-aligned-header",
                cellClass: "flex items-center justify-end font-semibold tabular-nums whitespace-nowrap",
            }),
            {
                field: "invoiceFile",
                headerName: "Invoice",
                width: 100,
                minWidth: 90,
                sortable: false,
                filter: false,
                cellClass: "flex items-center",
                cellRenderer: (params: CustomCellRendererProps<CreditCardVoucherUsageRow>) => (
                    <InvoiceLinkCell value={params.data?.invoiceFile} />
                ),
            },
            {
                field: "remarks",
                headerName: "Remarks",
                flex: 1,
                minWidth: 140,
                wrapText: true,
                autoHeight: true,
                cellClass: "flex items-center text-xs text-muted-foreground",
                valueFormatter: params => params.value || "—",
                cellRenderer: (params: CustomCellRendererProps<CreditCardVoucherUsageRow>) => (
                    <div className="py-1.5 leading-snug break-words whitespace-normal">
                        {params.data?.remarks || "—"}
                    </div>
                ),
            },
            ...(canEditOrDelete
                ? [
                      {
                          colId: "actions",
                          headerName: "Actions",
                          width: 84,
                          minWidth: 78,
                          maxWidth: 92,
                          sortable: false,
                          filter: false,
                          resizable: false,
                          pinned: "right" as const,
                          cellClass: "flex items-center justify-center",
                          cellRenderer: createActionColumnRenderer(usageRowActions),
                      },
                  ]
                : []),
        ],
        [canEditOrDelete, usageRowActions],
    );

    const cardSpendColumnDefs = useMemo<ColDef<CardSpendReportRow>[]>(
        () => [
            {
                colId: "creditCard",
                headerName: "Credit Card",
                flex: 1.4,
                minWidth: 185,
                cellClass: "flex items-center font-medium",
                valueGetter: params =>
                    params.data ? formatCreditCardLabel(params.data.creditCardName, params.data.creditCardLast4) : "",
            },
            {
                field: "transactionCount",
                headerName: "Transactions",
                width: 125,
                minWidth: 110,
                headerClass: "ag-right-aligned-header",
                cellClass: "flex items-center justify-end tabular-nums whitespace-nowrap",
            },
            currencyCol<CardSpendReportRow>("projectExpenseTotal", {
                headerName: "Project Expenses",
                flex: 1,
                minWidth: 145,
                headerClass: "ag-right-aligned-header",
                cellClass: "flex items-center justify-end tabular-nums whitespace-nowrap",
            }),
            currencyCol<CardSpendReportRow>("voucherPurchaseTotal", {
                headerName: "Voucher Purchases",
                flex: 1,
                minWidth: 150,
                headerClass: "ag-right-aligned-header",
                cellClass: "flex items-center justify-end tabular-nums whitespace-nowrap",
            }),
            currencyCol<CardSpendReportRow>("totalCardSpend", {
                headerName: "Total Card Spend",
                flex: 1,
                minWidth: 150,
                headerClass: "ag-right-aligned-header",
                cellClass: "flex items-center justify-end font-semibold tabular-nums whitespace-nowrap",
            }),
        ],
        [],
    );

    const projectCostColumnDefs = useMemo<ColDef<ProjectCostReportRow>[]>(
        () => [
            {
                colId: "project",
                headerName: "Project",
                flex: 1.8,
                minWidth: 210,
                wrapText: true,
                autoHeight: true,
                cellClass: "flex items-center font-medium",
                valueGetter: params => {
                    const r = params.data;
                    if (!r) return "";
                    return [r.projectCode, r.projectName].filter(Boolean).join(" — ") || `Project #${r.projectId}`;
                },
            },
            currencyCol<ProjectCostReportRow>("directCardExpenseTotal", {
                headerName: "Direct Card Expenses",
                flex: 1,
                minWidth: 165,
                headerClass: "ag-right-aligned-header",
                cellClass: "flex items-center justify-end tabular-nums whitespace-nowrap",
            }),
            currencyCol<ProjectCostReportRow>("voucherUsageTotal", {
                headerName: "Voucher Usages",
                flex: 1,
                minWidth: 150,
                headerClass: "ag-right-aligned-header",
                cellClass: "flex items-center justify-end tabular-nums whitespace-nowrap",
            }),
            currencyCol<ProjectCostReportRow>("totalProjectCost", {
                headerName: "Total Project Cost",
                flex: 1,
                minWidth: 155,
                headerClass: "ag-right-aligned-header",
                cellClass: "flex items-center justify-end font-semibold tabular-nums whitespace-nowrap",
            }),
        ],
        [],
    );

    const expenseGridOptions = useMemo<Partial<GridOptions<CreditCardExpenseRow>>>(
        () => ({
            rowHeight: 44,
            getRowId: params => String(params.data.id),
            onSortChanged: handleSortChanged,
            overlayNoRowsTemplate: '<span style="padding: 10px; text-align: center;">No credit card expenses found</span>',
        }),
        [handleSortChanged],
    );

    const voucherGridOptions = useMemo<Partial<GridOptions<CreditCardVoucherRow>>>(
        () => ({
            rowHeight: 44,
            getRowId: params => String(params.data.id),
            defaultColDef: {
                editable: false,
                sortable: true,
                resizable: true,
                wrapHeaderText: true,
                autoHeaderHeight: true,
            },
            overlayNoRowsTemplate: '<span style="padding: 10px; text-align: center;">No vouchers found</span>',
        }),
        [],
    );

    const usageGridOptions = useMemo<Partial<GridOptions<CreditCardVoucherUsageRow>>>(
        () => ({
            rowHeight: 44,
            getRowId: params => String(params.data.id),
            defaultColDef: {
                editable: false,
                sortable: true,
                resizable: true,
                wrapHeaderText: true,
                autoHeaderHeight: true,
            },
            overlayNoRowsTemplate: '<span style="padding: 10px; text-align: center;">No voucher usages found</span>',
        }),
        [],
    );

    const cardSpendGridOptions = useMemo<Partial<GridOptions<CardSpendReportRow>>>(
        () => ({
            rowHeight: 44,
            getRowId: params => String(params.data.creditCardId),
            overlayNoRowsTemplate: '<span style="padding: 10px; text-align: center;">No active credit cards found</span>',
        }),
        [],
    );

    const projectCostGridOptions = useMemo<Partial<GridOptions<ProjectCostReportRow>>>(
        () => ({
            rowHeight: 44,
            getRowId: params => String(params.data.projectId),
            overlayNoRowsTemplate: '<span style="padding: 10px; text-align: center;">No project-allocated expenses found</span>',
        }),
        [],
    );

    return (
        <>
            <Card className="min-w-0 overflow-hidden">
                <CardHeader className="flex flex-col gap-3 px-4 sm:flex-row sm:items-start sm:justify-between sm:px-6">
                    <div className="space-y-1.5 min-w-0">
                        <CardTitle className="flex flex-wrap items-center gap-2">
                            <CreditCard className="h-5 w-5 text-primary" />
                            Credit Card Expenses &amp; Vouchers
                            <Badge variant="secondary">
                                {totalExpenses} {totalExpenses === 1 ? "entry" : "entries"}
                            </Badge>
                        </CardTitle>
                        <CardDescription>
                            Track corporate credit card charges, voucher balances, and project-level spend without double-counting.
                        </CardDescription>
                    </div>
                    {allowCreate && (
                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                            <Button variant="outline" size="sm" className="h-10 sm:h-9" onClick={() => setCardModalOpen(true)}>
                                <CreditCard className="mr-1.5 h-4 w-4" />
                                Add Card
                            </Button>
                            <Button
                                variant="outline"
                                size="sm"
                                className="h-10 sm:h-9"
                                onClick={() => setVoucherModalState({ open: true, editing: null })}
                            >
                                <Ticket className="mr-1.5 h-4 w-4" />
                                Add Voucher
                            </Button>
                            <Button
                                size="sm"
                                className="h-10 sm:h-9"
                                onClick={() =>
                                    setExpenseModalState({
                                        open: true,
                                        initialExpenseType: "PROJECT_EXPENSE",
                                        initialVoucherId: null,
                                        editingProjectExpense: null,
                                        editingVoucherUsage: null,
                                    })
                                }
                            >
                                <Plus className="mr-1.5 h-4 w-4" />
                                Add Expense
                            </Button>
                        </div>
                    )}
                </CardHeader>

                <CardContent className="px-4 sm:px-6 min-w-0 space-y-4">
                    {expensesError && (
                        <Alert variant="destructive">
                            <AlertCircle className="h-4 w-4" />
                            <AlertDescription className="flex items-center justify-between gap-4">
                                <span>Unable to load credit card expenses: {expensesError.message}</span>
                                <Button variant="outline" size="sm" onClick={() => void refetchExpenses()}>
                                    Retry
                                </Button>
                            </AlertDescription>
                        </Alert>
                    )}

                    <Tabs value={activeTab} onValueChange={v => setActiveTab(v as MainTab)} className="space-y-4">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                            <TabsList className="h-auto w-full flex-wrap justify-start gap-1 sm:w-auto">
                                <TabsTrigger value="expenses" className="text-xs sm:text-sm">
                                    Card Expenses
                                </TabsTrigger>
                                <TabsTrigger value="vouchers" className="text-xs sm:text-sm">
                                    Vouchers &amp; Usages
                                </TabsTrigger>
                                <TabsTrigger value="card-spend" className="text-xs sm:text-sm">
                                    Card Spend Report
                                </TabsTrigger>
                                <TabsTrigger value="project-cost" className="text-xs sm:text-sm">
                                    Project Cost Report
                                </TabsTrigger>
                            </TabsList>

                            <div className="relative w-full sm:flex-1 sm:min-w-[220px] sm:max-w-sm">
                                <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                                <Input
                                    type="text"
                                    placeholder="Search card, project, voucher..."
                                    value={search}
                                    onChange={e => setSearch(e.target.value)}
                                    className="pl-8"
                                />
                            </div>
                        </div>

                        {/* Tab 1: Card Expenses */}
                        <TabsContent value="expenses" className="space-y-3">
                            <Tabs
                                value={expenseTypeFilter}
                                onValueChange={val => {
                                    setExpenseTypeFilter(val as ExpenseTypeFilter);
                                    setPagination(prev => (prev.pageIndex === 0 ? prev : { ...prev, pageIndex: 0 }));
                                }}
                                className="w-full sm:w-auto"
                            >
                                <TabsList className="h-auto flex-wrap justify-start gap-1">
                                    <TabsTrigger value="ALL" className="text-xs sm:text-sm">
                                        All
                                    </TabsTrigger>
                                    <TabsTrigger value="PROJECT_EXPENSE" className="text-xs sm:text-sm">
                                        Project Expense
                                    </TabsTrigger>
                                    <TabsTrigger value="VOUCHER_PURCHASE" className="text-xs sm:text-sm">
                                        Voucher Purchase
                                    </TabsTrigger>
                                </TabsList>
                            </Tabs>

                            {isExpensesLoading && !expensesResponse ? (
                                <Skeleton className="h-72 w-full" />
                            ) : expenses.length === 0 ? (
                                <div className="flex flex-col items-center justify-center h-56 text-muted-foreground text-center border rounded-lg">
                                    <FileX2 className="h-10 w-10 mb-3" />
                                    <p className="font-medium">No credit card expenses found</p>
                                    <p className="text-sm mt-1">
                                        {debouncedSearch || expenseTypeFilter !== "ALL"
                                            ? "Try adjusting your search or filter."
                                            : "Click 'Add Expense' or 'Add Voucher' to get started."}
                                    </p>
                                </div>
                            ) : (
                                <DataTable<CreditCardExpenseRow>
                                    data={expenses}
                                    columnDefs={expenseColumnDefs}
                                    loading={isExpensesFetching}
                                    manualPagination
                                    rowCount={totalExpenses}
                                    paginationState={pagination}
                                    onPaginationChange={setPagination}
                                    onPageSizeChange={handlePageSizeChange}
                                    showTotalCount
                                    showLengthChange
                                    gridOptions={expenseGridOptions}
                                />
                            )}
                        </TabsContent>

                        {/* Tab 2: Vouchers & Usages */}
                        <TabsContent value="vouchers" className="space-y-6">
                            <div className="space-y-2">
                                <h3 className="text-sm font-semibold">Purchased Vouchers</h3>
                                {isVouchersLoading && vouchers.length === 0 ? (
                                    <Skeleton className="h-44 w-full" />
                                ) : (
                                    <DataTable<CreditCardVoucherRow>
                                        data={filteredVouchers}
                                        columnDefs={voucherColumnDefs}
                                        loading={isVouchersFetching}
                                        pageSize={25}
                                        showTotalCount
                                        showLengthChange
                                        gridOptions={voucherGridOptions}
                                    />
                                )}
                            </div>

                            <div className="space-y-2">
                                <h3 className="text-sm font-semibold">Voucher Usage History</h3>
                                {isUsagesLoading && !usagesResponse ? (
                                    <Skeleton className="h-44 w-full" />
                                ) : (
                                    <DataTable<CreditCardVoucherUsageRow>
                                        data={usages}
                                        columnDefs={usageColumnDefs}
                                        loading={isUsagesFetching}
                                        pageSize={25}
                                        showTotalCount
                                        showLengthChange
                                        gridOptions={usageGridOptions}
                                    />
                                )}
                            </div>
                        </TabsContent>

                        {/* Tab 3: Card Spend Report (No Double-Counting) */}
                        <TabsContent value="card-spend" className="space-y-3">
                            <p className="text-xs text-muted-foreground">
                                Card Spend counts each Voucher Purchase once when charged to the credit card. Voucher Expenses (redemptions) are excluded here so card spend is never double-counted.
                            </p>
                            {isCardReportLoading && !cardSpendReport ? (
                                <Skeleton className="h-48 w-full" />
                            ) : (
                                <>
                                    <DataTable<CardSpendReportRow>
                                        data={filteredCardSpend}
                                        columnDefs={cardSpendColumnDefs}
                                        loading={isCardReportFetching}
                                        pageSize={25}
                                        showTotalCount
                                        showLengthChange
                                        gridOptions={cardSpendGridOptions}
                                    />
                                    {cardSpendReport && (
                                        <div className="rounded-lg border bg-muted/25 px-4 py-3 flex flex-wrap items-center justify-between gap-4 text-sm">
                                            <span className="font-medium text-muted-foreground">
                                                Project Expenses: <strong className="text-foreground tabular-nums">{formatINR(cardSpendReport.summary.totalProjectExpenses)}</strong>
                                            </span>
                                            <span className="font-medium text-muted-foreground">
                                                Voucher Purchases: <strong className="text-foreground tabular-nums">{formatINR(cardSpendReport.summary.totalVoucherPurchases)}</strong>
                                            </span>
                                            <span className="font-semibold">
                                                Total Card Spend: <span className="tabular-nums">{formatINR(cardSpendReport.summary.totalCardSpend)}</span>
                                            </span>
                                        </div>
                                    )}
                                </>
                            )}
                        </TabsContent>

                        {/* Tab 4: Project Cost Report (No Double-Counting) */}
                        <TabsContent value="project-cost" className="space-y-3">
                            <p className="text-xs text-muted-foreground">
                                Project Cost counts direct Project Expenses and Voucher Expenses assigned to each project. Unallocated Voucher Purchases are excluded until redeemed.
                            </p>
                            {isProjectReportLoading && !projectCostReport ? (
                                <Skeleton className="h-48 w-full" />
                            ) : (
                                <>
                                    <DataTable<ProjectCostReportRow>
                                        data={filteredProjectCost}
                                        columnDefs={projectCostColumnDefs}
                                        loading={isProjectReportFetching}
                                        pageSize={25}
                                        showTotalCount
                                        showLengthChange
                                        gridOptions={projectCostGridOptions}
                                    />
                                    {projectCostReport && (
                                        <div className="rounded-lg border bg-muted/25 px-4 py-3 flex flex-wrap items-center justify-between gap-4 text-sm">
                                            <span className="font-medium text-muted-foreground">
                                                Direct Card Expenses: <strong className="text-foreground tabular-nums">{formatINR(projectCostReport.summary.totalDirectCardExpenses)}</strong>
                                            </span>
                                            <span className="font-medium text-muted-foreground">
                                                Voucher Expenses: <strong className="text-foreground tabular-nums">{formatINR(projectCostReport.summary.totalVoucherUsages)}</strong>
                                            </span>
                                            <span className="font-semibold">
                                                Total Project Cost: <span className="tabular-nums">{formatINR(projectCostReport.summary.totalProjectCost)}</span>
                                            </span>
                                        </div>
                                    )}
                                </>
                            )}
                        </TabsContent>
                    </Tabs>
                </CardContent>
            </Card>

            <AddCardModal open={cardModalOpen} onOpenChange={setCardModalOpen} />
            <AddVoucherModal
                open={voucherModalState.open}
                onOpenChange={open => setVoucherModalState(prev => ({ ...prev, open }))}
                editingVoucherExpense={voucherModalState.editing}
                onAddCardClick={() => setCardModalOpen(true)}
            />
            <AddExpenseModal
                open={expenseModalState.open}
                onOpenChange={open => setExpenseModalState(prev => ({ ...prev, open }))}
                initialExpenseType={expenseModalState.initialExpenseType}
                initialVoucherId={expenseModalState.initialVoucherId}
                editingProjectExpense={expenseModalState.editingProjectExpense}
                editingVoucherUsage={expenseModalState.editingVoucherUsage}
                onAddCardClick={() => setCardModalOpen(true)}
                onAddVoucherClick={() => setVoucherModalState({ open: true, editing: null })}
            />
            <ConfirmDeleteModal
                open={deleteTarget !== null}
                onOpenChange={open => !open && setDeleteTarget(null)}
                title={deleteTarget?.kind === "usage" ? "Delete Voucher Usage" : "Delete Credit Card Expense"}
                description={
                    deleteTarget?.kind === "usage"
                        ? "This will delete the voucher usage entry and refund its amount back to the voucher balance."
                        : "This will permanently delete this credit card expense entry."
                }
                itemName={
                    deleteTarget?.kind === "usage"
                        ? `${deleteTarget.row.voucherName} — ${formatINR(deleteTarget.row.amountUsed)}`
                        : deleteTarget
                          ? `${deleteTarget.row.voucherName || EXPENSE_TYPE_LABELS[deleteTarget.row.expenseType]} — ${formatINR(deleteTarget.row.amount)}`
                          : undefined
                }
                onConfirm={async () => {
                    if (!deleteTarget) return;
                    if (deleteTarget.kind === "usage") {
                        await deleteUsageMutation.mutateAsync(deleteTarget.row.id);
                    } else {
                        await deleteExpenseMutation.mutateAsync(deleteTarget.row.id);
                    }
                }}
            />
        </>
    );
};

export default CreditCardExpensesPage;
