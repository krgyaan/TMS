import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import DataTable from '@/components/ui/data-table';
import type { ColDef } from 'ag-grid-community';
import { useEffect, useMemo, useState } from 'react';
import { createActionColumnRenderer } from '@/components/data-grid/renderers/ActionColumnRenderer';
import type { ActionItem } from '@/components/ui/ActionMenu';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { paths } from '@/app/routes/paths';
import { Skeleton } from '@/components/ui/skeleton';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { AlertCircle, Eye, Pencil, Archive, FileX2, Search, Plus, Receipt, ShieldAlert, Undo2, RotateCcw } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { usePersistentTableState } from '@/hooks/usePersistentTableState';
import {
    useArchiveFixedExpense,
    useFixedExpenses,
    useFixedExpenseHistory,
    useFixedExpenseTabCounts,
    useRejectedFixedExpenses,
    useResubmitFixedExpense,
} from '@/hooks/api/useFixedExpense';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { formatDate } from '@/hooks/useFormatedDate';
import { useAuth } from '@/contexts/AuthContext';
import { currencyCol, dateCol } from '@/components/data-grid'; 
import { formatINR } from '@/hooks/useINRFormatter';
import type {
    FixedExpenseListParams,
    FixedExpenseListRow,
    FixedExpenseRejectedCycleRow,
} from './helpers/fixedExpense.types';
import {
    FIXED_EXPENSE_TYPE_LABELS,
    FIXED_EXPENSE_FREQUENCY_LABELS,
    FIXED_EXPENSE_PAYMENT_MODE_LABELS,
    FIXED_EXPENSE_AMOUNT_TYPE_LABELS,
    getFixedExpenseDisplayStatus,
} from './helpers/fixedExpense.types';

const SORTABLE_FIELDS: FixedExpenseListParams['sortBy'][] = [
    'partyName',
    'amount',
    'type',
    'dueDate',
    'createdAt',
];

const STATUS_TAB_OPTIONS = [
    { label: 'Pending', value: 'pending' },
    { label: 'Done', value: 'done' },
    { label: 'Rejected', value: 'rejected' },
    { label: 'Archived', value: 'archived' },
];

const FixedExpenseListSkeleton = () => (
    <Card>
        <CardHeader>
            <Skeleton className="h-8 w-64" />
            <Skeleton className="h-4 w-48 mt-2" />
        </CardHeader>
        <CardContent className="p-6">
            <div className="space-y-4">
                <div className="flex gap-2">
                    {Array.from({ length: 3 }).map((_, i) => (
                        <Skeleton key={i} className="h-10 w-32" />
                    ))}
                </div>
                <Skeleton className="h-[500px] w-full" />
            </div>
        </CardContent>
    </Card>
);

const FixedExpenseListContent = () => {
    const {
        activeTab,
        setActiveTab,
        search,
        setSearch,
        debouncedSearch,
        pagination,
        setPagination,
        sortModel,
        handleSortChanged,
        handlePageSizeChange,
    } = usePersistentTableState<'pending' | 'done' | 'rejected' | 'archived'>({
        storageKey: 'accounts-fixed-expenses',
        defaultTab: 'pending',
    });

    const navigate = useNavigate();
    const { canCreate, canRead, canUpdate, canDelete } = useAuth();
    const archiveMutation = useArchiveFixedExpense();
    const resubmitMutation = useResubmitFixedExpense();
    const [resubmitRow, setResubmitRow] = useState<FixedExpenseListRow | null>(null);
    const [resubmitCycleRow, setResubmitCycleRow] = useState<FixedExpenseRejectedCycleRow | null>(null);
    const { data: resubmitHistory = [], isLoading: resubmitHistoryLoading } = useFixedExpenseHistory(
        resubmitRow?.id ?? null
    );
    const rejectedCycle = useMemo(() => {
        if (!resubmitRow) return null;
        const rejected = resubmitHistory.filter((h) => h.status === 'Maker Rejected');
        return rejected.length > 0 ? rejected[rejected.length - 1] : null;
    }, [resubmitHistory, resubmitRow]);

    const sort = sortModel[0];
    const sortBy = sort && SORTABLE_FIELDS.includes(sort.colId as FixedExpenseListParams['sortBy'])
        ? (sort.colId as FixedExpenseListParams['sortBy'])
        : undefined;

    const statusTab =
        activeTab === 'done'
            ? 'done'
            : activeTab === 'rejected'
              ? 'rejected'
              : activeTab === 'archived'
                ? 'archived'
                : 'pending';

    const { data: apiResponse, isLoading: loading, error } = useFixedExpenses(
        {
            page: pagination.pageIndex + 1,
            limit: pagination.pageSize,
            search: debouncedSearch || undefined,
            ...(statusTab === 'archived'
                ? { deleteStatus: true }
                : {
                      status: statusTab === 'done' ? 'Done' : 'Pending',
                      deleteStatus: false,
                  }),
            ...(sortBy && sort ? { sortBy, sortOrder: sort.sort } : {}),
        },
        { enabled: statusTab !== 'rejected' }
    );

    const {
        data: rejectedResponse,
        isLoading: rejectedLoading,
        error: rejectedError,
    } = useRejectedFixedExpenses(
        {
            page: pagination.pageIndex + 1,
            limit: pagination.pageSize,
            search: debouncedSearch || undefined,
            ...(sortBy && sort ? { sortBy, sortOrder: sort.sort } : {}),
        },
        statusTab === 'rejected'
    );

    const rows = apiResponse?.data ?? [];
    const rejectedRows = rejectedResponse?.data ?? [];
    const totalRows = statusTab === 'rejected' ? (rejectedResponse?.meta?.total ?? 0) : (apiResponse?.meta?.total ?? 0);
    const effectiveLoading = statusTab === 'rejected' ? rejectedLoading : loading;
    const effectiveError = statusTab === 'rejected' ? rejectedError : error;

    const { data: tabCounts } = useFixedExpenseTabCounts(debouncedSearch || undefined);

    const tabOptions = useMemo(
        () =>
            STATUS_TAB_OPTIONS.map((option) => ({
                ...option,
                count: tabCounts?.[option.value as keyof typeof tabCounts] ?? 0,
            })),
        [tabCounts]
    );

    const fixedExpenseActions: ActionItem<FixedExpenseListRow>[] = useMemo(
        () => [
            {
                label: 'View',
                onClick: (row) => navigate(paths.accounts.fixedExpenseView(row.id)),
                icon: <Eye className="h-4 w-4" />,
            },
            {
                label: 'Edit',
                onClick: (row) => navigate(paths.accounts.fixedExpenseEdit(row.id)),
                icon: <Pencil className="h-4 w-4" />,
                visible: () => statusTab !== 'archived' && canUpdate('accounts.fixed-expenses'),
            },
            {
                label: 'Resubmit',
                icon: <RotateCcw className="h-4 w-4" />,
                visible: (row) =>
                    statusTab !== 'archived' &&
                    canUpdate('accounts.fixed-expenses') &&
                    (row.status === 'Maker Rejected' || row.hasRejectedCycle),
                onClick: (row) => setResubmitRow(row),
            },
            {
                label: 'Archive',
                className: 'text-red-600',
                icon: <Archive className="h-4 w-4 text-red-600" />,
                visible: () => statusTab !== 'archived' && canDelete('accounts.fixed-expenses'),
                onClick: (row) => {
                    if (
                        window.confirm(
                            `Archive "${row.partyName}"? It will be removed from the list.`
                        )
                    ) {
                        archiveMutation.mutate({ id: row.id, deleteStatus: true });
                    }
                },
            },
            {
                label: 'Restore',
                icon: <Undo2 className="h-4 w-4" />,
                visible: () => statusTab === 'archived' && canDelete('accounts.fixed-expenses'),
                onClick: (row) => {
                    if (window.confirm(`Restore "${row.partyName}"? It will reappear in Pending/Done.`)) {
                        archiveMutation.mutate({ id: row.id, deleteStatus: false });
                    }
                },
            },
        ],
        [archiveMutation, canDelete, canUpdate, navigate, statusTab]
    );

    const colDefs = useMemo<ColDef<FixedExpenseListRow>[]>(
        () => [
            {
                field: 'partyName',
                colId: 'partyName',
                headerName: 'Party Name',
                flex: 1.5,
                minWidth: 160,
                valueGetter: (params) => params.data?.partyName ?? '—',
                sortable: true,
                filter: true,
            },
            {
                field: 'type',
                colId: 'type',
                headerName: 'Type',
                flex: 1,
                minWidth: 130,
                cellRenderer: (params: { data?: FixedExpenseListRow }) => {
                    const type = params.data?.type;
                    if (!type) return '—';
                    return (
                        <Badge variant="secondary" className="h-5 px-2">
                            {FIXED_EXPENSE_TYPE_LABELS[type] ?? type}
                        </Badge>
                    );
                },
                sortable: true,
                filter: true,
            },
            {
                field: 'amountType',
                colId: 'amountType',
                headerName: 'Amount Type',
                flex: 0.8,
                minWidth: 110,
                cellRenderer: (params: { data?: FixedExpenseListRow }) => {
                    const amountType = params.data?.amountType;
                    if (!amountType) return '—';
                    return (
                        <Badge
                            variant={amountType === 'variable' ? 'outline' : 'secondary'}
                            className="h-5 px-2"
                        >
                            {FIXED_EXPENSE_AMOUNT_TYPE_LABELS[amountType] ?? amountType}
                        </Badge>
                    );
                },
                sortable: true,
                filter: true,
            },
            currencyCol<FixedExpenseListRow>('amount', {
                field: 'amount',
                colId: 'amount',
                headerName: 'Amount',
                flex: 1,
                minWidth: 130,
                sortable: true,
                filter: true,
                valueFormatter: (params) => {
                    const isZeroVariable =
                        params.data?.amountType === 'variable' &&
                        Number(params.data?.amount ?? 0) === 0;
                    if (isZeroVariable) return '—';
                    if (params.value === null || params.value === undefined) return '—';
                    return formatINR(params.value);
                },
            }),
            {
                field: 'paymentMode',
                colId: 'paymentMode',
                headerName: 'Payment Mode',
                flex: 1,
                minWidth: 130,
                cellRenderer: (params: { data?: FixedExpenseListRow }) => {
                    const paymentMode = params.data?.paymentMode;
                    if (!paymentMode) return '—';
                    return (
                        <Badge variant="outline" className="h-5 px-2">
                            {FIXED_EXPENSE_PAYMENT_MODE_LABELS[paymentMode] ?? paymentMode}
                        </Badge>
                    );
                },
                sortable: true,
                filter: true,
            },
            dateCol<FixedExpenseListRow>('dueDate', { includeTime: false }, {
                field: 'dueDate',
                colId: 'dueDate',
                headerName: statusTab === 'done' ? 'Last Paid' : 'Due Date',
                flex: 1,
                minWidth: 120,
                sortable: true,
                filter: true,
                // On the Done tab show when the last payment happened instead.
                valueGetter: (params) => {
                    const value = statusTab === 'done' ? params.data?.lastPaymentDoneAt : params.data?.dueDate;
                    if (!value) return null;
                    const date = new Date(value);
                    return isNaN(date.getTime()) ? null : date;
                },
            }),
            {
                field: 'paymentFrequency',
                colId: 'paymentFrequency',
                headerName: 'Frequency',
                flex: 0.9,
                minWidth: 110,
                cellRenderer: (params: { data?: FixedExpenseListRow }) => {
                    const frequency = params.data?.paymentFrequency;
                    if (!frequency) return '—';
                    return (
                        <Badge variant="secondary" className="h-5 px-2">
                            {FIXED_EXPENSE_FREQUENCY_LABELS[frequency] ?? frequency}
                        </Badge>
                    );
                },
                sortable: true,
                filter: true,
            },
            {
                field: 'status',
                colId: 'status',
                headerName: 'Status',
                flex: 0.7,
                minWidth: 120,
                cellRenderer: (params: { data?: FixedExpenseListRow }) => {
                    if (!params.data) return '—';
                    // Done tab shows the last completed payment, Pending the current cycle.
                    const display = statusTab === 'done'
                        ? getFixedExpenseDisplayStatus({ status: 'Payment Done' })
                        : getFixedExpenseDisplayStatus(params.data);
                    return (
                        <Badge
                            variant="outline"
                            className={`h-5 px-2 ${display.className}`}
                        >
                            {display.label}
                        </Badge>
                    );
                },
                sortable: false,
                filter: false,
            },
            {
                field: 'makerRequestNo',
                colId: 'makerRequestNo',
                headerName: 'Maker Requests',
                flex: 1,
                minWidth: 130,
                cellRenderer: (params: { data?: FixedExpenseListRow }) => {
                    const row = params.data;
                    const total = row?.cyclesTotal ?? 0;
                    if (!total) return '—';

                    const paid = row?.cyclesPaid ?? 0;
                    const requestNos = row?.cycleRequestNos ?? [];
                    const title = requestNos.length ? requestNos.join(', ') : undefined;

                    return (
                        <span
                            title={title}
                            className={`inline-flex items-center rounded-md px-2 py-0.5 font-mono text-xs font-semibold ${
                                paid === total ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-700'
                            }`}
                        >
                            {paid}/{total}
                        </span>
                    );
                },
                sortable: false,
                filter: false,
            },
            {
                headerName: 'Actions',
                filter: false,
                cellRenderer: createActionColumnRenderer(fixedExpenseActions),
                sortable: false,
                pinned: 'right',
                width: 80,
            },
        ],
        [fixedExpenseActions, statusTab]
    );

    const rejectedCycleActions: ActionItem<FixedExpenseRejectedCycleRow>[] = useMemo(
        () => [
            {
                label: 'View',
                onClick: (row) => navigate(paths.accounts.fixedExpenseView(row.expenseId)),
                icon: <Eye className="h-4 w-4" />,
            },
            {
                label: 'Resubmit',
                icon: <RotateCcw className="h-4 w-4" />,
                visible: () => canUpdate('accounts.fixed-expenses'),
                onClick: (row) => setResubmitCycleRow(row),
            },
        ],
        [canUpdate, navigate]
    );

    const rejectedColDefs = useMemo<ColDef<FixedExpenseRejectedCycleRow>[]>(
        () => [
            {
                field: 'partyName',
                colId: 'partyName',
                headerName: 'Party Name',
                flex: 1.5,
                minWidth: 160,
                valueGetter: (params) => params.data?.partyName ?? '—',
                sortable: true,
                filter: true,
            },
            {
                field: 'type',
                colId: 'type',
                headerName: 'Type',
                flex: 1,
                minWidth: 130,
                cellRenderer: (params: { data?: FixedExpenseRejectedCycleRow }) => {
                    const type = params.data?.type;
                    if (!type) return '—';
                    const subCategory = params.data?.subCategory;
                    return (
                        <span>
                            <Badge variant="secondary" className="h-5 px-2">
                                {FIXED_EXPENSE_TYPE_LABELS[type] ?? type}
                            </Badge>
                            {subCategory ? <span className="ml-1 text-xs text-muted-foreground">{subCategory}</span> : null}
                        </span>
                    );
                },
                sortable: true,
                filter: true,
            },
            dateCol<FixedExpenseRejectedCycleRow>('dueDate', { includeTime: false }, {
                field: 'dueDate',
                colId: 'dueDate',
                headerName: 'Due Date',
                flex: 1,
                minWidth: 120,
                sortable: true,
                filter: true,
                valueGetter: (params) => {
                    const value = params.data?.dueDate;
                    if (!value) return null;
                    const date = new Date(value);
                    return isNaN(date.getTime()) ? null : date;
                },
            }),
            currencyCol<FixedExpenseRejectedCycleRow>('amount', {
                field: 'amount',
                colId: 'amount',
                headerName: 'Amount',
                flex: 1,
                minWidth: 130,
                sortable: true,
                filter: true,
                valueFormatter: (params) => {
                    const isZeroVariable =
                        params.data?.amountType === 'variable' && Number(params.data?.amount ?? 0) === 0;
                    if (isZeroVariable) return '—';
                    if (params.value === null || params.value === undefined) return '—';
                    return formatINR(params.value);
                },
            }),
            {
                field: 'makerRequestNo',
                colId: 'makerRequestNo',
                headerName: 'Maker Request',
                flex: 1,
                minWidth: 140,
                cellRenderer: (params: { data?: FixedExpenseRejectedCycleRow }) =>
                    params.data?.makerRequestNo ?? '—',
                sortable: false,
                filter: true,
            },
            {
                field: 'rejectionReason',
                colId: 'rejectionReason',
                headerName: 'Rejection Reason',
                flex: 1.5,
                minWidth: 180,
                valueGetter: (params) => params.data?.rejectionReason ?? '—',
                sortable: false,
                filter: true,
            },
            {
                field: 'paymentFrequency',
                colId: 'paymentFrequency',
                headerName: 'Frequency',
                flex: 0.9,
                minWidth: 110,
                cellRenderer: (params: { data?: FixedExpenseRejectedCycleRow }) => {
                    const frequency = params.data?.paymentFrequency;
                    if (!frequency) return '—';
                    return (
                        <Badge variant="secondary" className="h-5 px-2">
                            {FIXED_EXPENSE_FREQUENCY_LABELS[frequency] ?? frequency}
                        </Badge>
                    );
                },
                sortable: false,
                filter: true,
            },
            {
                field: 'status',
                colId: 'status',
                headerName: 'Status',
                flex: 0.8,
                minWidth: 130,
                cellRenderer: () => {
                    const display = getFixedExpenseDisplayStatus({ status: 'Maker Rejected' });
                    return (
                        <Badge variant="outline" className={`h-5 px-2 ${display.className}`}>
                            {display.label}
                        </Badge>
                    );
                },
                sortable: false,
                filter: false,
            },
            {
                headerName: 'Actions',
                filter: false,
                cellRenderer: createActionColumnRenderer(rejectedCycleActions),
                sortable: false,
                pinned: 'right',
                width: 80,
            },
        ],
        [rejectedCycleActions]
    );

    const resubmitTarget = resubmitCycleRow
        ? {
              expenseId: resubmitCycleRow.expenseId,
              cycleId: resubmitCycleRow.historyId,
              partyName: resubmitCycleRow.partyName,
              type: resubmitCycleRow.type,
              subCategory: resubmitCycleRow.subCategory,
              amountType: resubmitCycleRow.amountType,
              amount: resubmitCycleRow.amount,
              paymentMode: resubmitCycleRow.paymentMode,
              accountName: resubmitCycleRow.accountName,
              accountNumber: resubmitCycleRow.accountNumber,
              ifscCode: resubmitCycleRow.ifscCode,
              portalLink: resubmitCycleRow.portalLink,
              dueDate: resubmitCycleRow.dueDate,
              lastDate: resubmitCycleRow.lastDate,
              paymentFrequency: resubmitCycleRow.paymentFrequency,
              makerRequestNo: resubmitCycleRow.makerRequestNo,
          }
        : resubmitRow
          ? {
                expenseId: resubmitRow.id,
                cycleId: rejectedCycle?.id,
                partyName: resubmitRow.partyName,
                type: resubmitRow.type,
                subCategory: resubmitRow.subCategory,
                amountType: rejectedCycle?.amountType ?? resubmitRow.amountType,
                amount: rejectedCycle?.amount ?? resubmitRow.amount,
                paymentMode: resubmitRow.paymentMode,
                accountName: resubmitRow.accountName,
                accountNumber: resubmitRow.accountNumber,
                ifscCode: resubmitRow.ifscCode,
                portalLink: rejectedCycle?.portalLink ?? resubmitRow.portalLink,
                dueDate: rejectedCycle?.dueDate ?? resubmitRow.dueDate,
                lastDate: resubmitRow.lastDate,
                paymentFrequency: rejectedCycle?.paymentFrequency ?? resubmitRow.paymentFrequency,
                makerRequestNo: rejectedCycle?.makerRequestNo ?? resubmitRow.makerRequestNo ?? null,
            }
          : null;

    const resubmitLoading = resubmitRow != null && resubmitHistoryLoading;
    const canResubmitTarget = resubmitCycleRow != null || rejectedCycle != null;

    const handleResubmit = () => {
        if (!resubmitTarget) return;
        resubmitMutation.mutate(
            { id: resubmitTarget.expenseId, cycleId: resubmitTarget.cycleId },
            {
                onSuccess: () => {
                    setResubmitRow(null);
                    setResubmitCycleRow(null);
                },
            }
        );
    };

    const resubmitAmount = resubmitTarget
        ? resubmitTarget.amountType === 'variable' && Number(resubmitTarget.amount ?? 0) === 0
            ? '—'
            : formatINR(resubmitTarget.amount)
        : '';

    if (!canRead('accounts.fixed-expenses')) {
        return (
            <Card>
                <CardContent className="py-16 flex flex-col items-center text-center gap-3">
                    <ShieldAlert className="h-10 w-10 text-destructive" />
                    <CardTitle>Access Denied</CardTitle>
                    <p className="text-sm text-muted-foreground">
                        You don&apos;t have permission to view fixed expenses.
                    </p>
                </CardContent>
            </Card>
        );
    }

    if (effectiveLoading) {
        return <FixedExpenseListSkeleton />;
    }

    if (effectiveError) {
        return (
            <Card>
                <CardHeader>
                    <CardTitle>Fixed Expenses</CardTitle>
                </CardHeader>
                <CardContent className="p-6">
                    <Alert variant="destructive">
                        <AlertCircle className="h-4 w-4" />
                        <AlertDescription>
                            Failed to load Fixed Expenses list. Please try again later.
                        </AlertDescription>
                    </Alert>
                </CardContent>
            </Card>
        );
    }

    return (
        <>
        <Card>
            <CardHeader>
                <div className="flex items-center justify-between">
                    <div>
                        <CardTitle className="flex items-center gap-2">
                            <Receipt className="h-5 w-5" />
                            Fixed Expenses
                        </CardTitle>
                        <CardDescription className="mt-2">
                            Manage recurring fixed and variable expenses
                        </CardDescription>
                    </div>
                    {canCreate('accounts.fixed-expenses') && (
                        <Button onClick={() => navigate(paths.accounts.fixedExpenseCreate)}>
                            <Plus className="h-4 w-4 mr-2" />
                            Add Fixed Expense
                        </Button>
                    )}
                </div>
            </CardHeader>
            <CardContent className="px-0">
                <div className="flex items-center gap-4 px-6 pb-4">
                    <Tabs value={statusTab} onValueChange={(value) => setActiveTab(value as 'pending' | 'done' | 'rejected' | 'archived')}>
                        <TabsList>
                            {tabOptions.map((tab) => (
                                <TabsTrigger key={tab.value} value={tab.value} className="flex items-center gap-1">
                                    <span className="text-sm font-semibold">{tab.label}</span>
                                    {tab.count > 0 && (
                                        <Badge variant="secondary" className="text-xs">
                                            {tab.count}
                                        </Badge>
                                    )}
                                </TabsTrigger>
                            ))}
                        </TabsList>
                    </Tabs>
                    <div className="flex-1 flex justify-end">
                        <div className="relative">
                            <Search className="absolute left-2 top-1/2 transform -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                            <Input
                                type="text"
                                placeholder="Search..."
                                value={search}
                                onChange={(e) => setSearch(e.target.value)}
                                className="pl-8 w-64"
                            />
                        </div>
                    </div>
                </div>
                {(statusTab === 'rejected' ? rejectedRows.length === 0 : rows.length === 0) ? (
                    <div className="flex flex-col items-center justify-center h-64 text-muted-foreground px-6">
                        <FileX2 className="h-12 w-12 mb-4" />
                        <p className="text-lg font-medium">No Fixed Expenses found</p>
                        <p className="text-sm mt-2">
                            {statusTab === 'done'
                                ? 'No completed expenses found. Switch to the Pending tab to see open items.'
                                : statusTab === 'rejected'
                                  ? 'No rejected expenses found.'
                                  : statusTab === 'archived'
                                    ? 'No archived expenses found.'
                                    : 'No pending expenses found. Create a new fixed expense using the "Add Fixed Expense" button above.'}
                        </p>
                    </div>
                ) : statusTab === 'rejected' ? (
                    <DataTable
                        data={rejectedRows}
                        columnDefs={rejectedColDefs}
                        loading={effectiveLoading}
                        manualPagination
                        rowCount={totalRows}
                        paginationState={pagination}
                        onPaginationChange={setPagination}
                        onPageSizeChange={handlePageSizeChange}
                        showTotalCount
                        showLengthChange
                        gridOptions={{
                            defaultColDef: {
                                editable: false,
                                filter: true,
                                sortable: true,
                                resizable: true,
                            },
                            onSortChanged: handleSortChanged,
                            overlayNoRowsTemplate:
                                '<span style="padding: 10px; text-align: center;">No rejected expenses found</span>',
                        }}
                    />
                ) : (
                    <DataTable
                        data={rows}
                        columnDefs={colDefs as ColDef<FixedExpenseListRow>[]}
                        loading={effectiveLoading}
                        manualPagination
                        rowCount={totalRows}
                        paginationState={pagination}
                        onPaginationChange={setPagination}
                        onPageSizeChange={handlePageSizeChange}
                        showTotalCount
                        showLengthChange
                        gridOptions={{
                            defaultColDef: {
                                editable: false,
                                filter: true,
                                sortable: true,
                                resizable: true,
                            },
                            onSortChanged: handleSortChanged,
                            getRowClass: () => (statusTab === 'archived' ? 'opacity-60' : undefined),
                            overlayNoRowsTemplate:
                                '<span style="padding: 10px; text-align: center;">No Fixed Expenses found</span>',
                        }}
                    />
                )}
            </CardContent>
        </Card>
        <Dialog
            open={!!resubmitTarget}
            onOpenChange={(open) => {
                if (!open && !resubmitMutation.isPending) {
                    setResubmitRow(null);
                    setResubmitCycleRow(null);
                }
            }}
        >
            <DialogContent>
                <DialogHeader>
                    <DialogTitle>Resubmit Maker Request</DialogTitle>
                    <DialogDescription>
                        A new maker request will be created for the same due date with these details. The
                        rejected request
                        {resubmitTarget?.makerRequestNo ? ` ${resubmitTarget.makerRequestNo}` : ''} will
                        remain as rejected.
                    </DialogDescription>
                </DialogHeader>
                {resubmitTarget && (
                    <div className="grid gap-2.5 text-sm">
                        <div className="flex justify-between gap-4">
                            <span className="text-muted-foreground">Party Name</span>
                            <span className="font-medium text-right">{resubmitTarget.partyName}</span>
                        </div>
                        <div className="flex justify-between gap-4">
                            <span className="text-muted-foreground">Type</span>
                            <span className="font-medium text-right">
                                {FIXED_EXPENSE_TYPE_LABELS[resubmitTarget.type] ?? resubmitTarget.type}
                                {resubmitTarget.subCategory ? ` — ${resubmitTarget.subCategory}` : ''}
                            </span>
                        </div>
                        <div className="flex justify-between gap-4">
                            <span className="text-muted-foreground">Amount</span>
                            <span className="font-medium text-right">{resubmitAmount}</span>
                        </div>
                        <div className="flex justify-between gap-4">
                            <span className="text-muted-foreground">Payment Mode</span>
                            <span className="font-medium text-right">
                                {FIXED_EXPENSE_PAYMENT_MODE_LABELS[resubmitTarget.paymentMode] ??
                                    resubmitTarget.paymentMode}
                            </span>
                        </div>
                        {resubmitTarget.paymentMode === 'bank_transfer' && (
                            <>
                                <div className="flex justify-between gap-4">
                                    <span className="text-muted-foreground">Account Name</span>
                                    <span className="font-medium text-right">{resubmitTarget.accountName ?? '—'}</span>
                                </div>
                                <div className="flex justify-between gap-4">
                                    <span className="text-muted-foreground">Account Number</span>
                                    <span className="font-medium text-right font-mono">
                                        {resubmitTarget.accountNumber ?? '—'}
                                    </span>
                                </div>
                                <div className="flex justify-between gap-4">
                                    <span className="text-muted-foreground">IFSC Code</span>
                                    <span className="font-medium text-right font-mono">
                                        {resubmitTarget.ifscCode ?? '—'}
                                    </span>
                                </div>
                            </>
                        )}
                        {resubmitTarget.paymentMode === 'pay_on_portal' && (
                            <div className="flex justify-between gap-4">
                                <span className="text-muted-foreground">Portal Link</span>
                                <span className="font-medium text-right break-all">
                                    {resubmitTarget.portalLink ? (
                                        <a
                                            href={resubmitTarget.portalLink}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="text-blue-600 underline"
                                        >
                                            {resubmitTarget.portalLink}
                                        </a>
                                    ) : (
                                        '—'
                                    )}
                                </span>
                            </div>
                        )}
                        <div className="flex justify-between gap-4">
                            <span className="text-muted-foreground">Due Date</span>
                            <span className="font-medium text-right">
                                {canResubmitTarget ? formatDate(resubmitTarget.dueDate) : resubmitLoading ? '…' : '—'}
                            </span>
                        </div>
                        {resubmitTarget.lastDate && (
                            <div className="flex justify-between gap-4">
                                <span className="text-muted-foreground">Last Date</span>
                                <span className="font-medium text-right">{formatDate(resubmitTarget.lastDate)}</span>
                            </div>
                        )}
                        <div className="flex justify-between gap-4">
                            <span className="text-muted-foreground">Frequency</span>
                            <span className="font-medium text-right">
                                {FIXED_EXPENSE_FREQUENCY_LABELS[resubmitTarget.paymentFrequency] ??
                                    resubmitTarget.paymentFrequency}
                            </span>
                        </div>
                        {!resubmitLoading && !canResubmitTarget && (
                            <p className="text-sm text-destructive">
                                No rejected maker request found to resubmit.
                            </p>
                        )}
                    </div>
                )}
                <DialogFooter>
                    <Button
                        variant="outline"
                        onClick={() => {
                            setResubmitRow(null);
                            setResubmitCycleRow(null);
                        }}
                        disabled={resubmitMutation.isPending}
                    >
                        Cancel
                    </Button>
                    <Button
                        onClick={handleResubmit}
                        disabled={resubmitMutation.isPending || resubmitLoading || !canResubmitTarget}
                    >
                        {resubmitMutation.isPending
                            ? 'Resubmitting...'
                            : resubmitLoading
                              ? 'Loading...'
                              : 'Resubmit'}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
        </>
    );
};


const VALID_TABS = new Set(['pending', 'done', 'rejected', 'archived']);

const FixedExpenseListPage = () => {
    const [searchParams, setSearchParams] = useSearchParams();

    const [urlNeedsCleanup] = useState(() => {
        const params = new URLSearchParams(window.location.search);
        const tab = params.get('tab');
        const hasRedundantDefaultSort =
            params.get('sortBy') === 'createdAt' &&
            params.get('sortOrder') === 'desc';
        const hasLegacyTab = tab !== null && !VALID_TABS.has(tab);
        return hasRedundantDefaultSort || hasLegacyTab;
    });

    // Drop legacy persisted state (default sort + the old fixed/variable tabs)
    // before the table state hook reads it.
    useState(() => {
        try {
            const key = 'tms:table-state:accounts-fixed-expenses';
            const raw = window.sessionStorage.getItem(key);
            if (!raw) return;
            const saved = JSON.parse(raw) as Record<string, unknown>;
            let changed = false;
            if (saved.sortBy === 'createdAt' && saved.sortOrder === 'desc') {
                delete saved.sortBy;
                delete saved.sortOrder;
                changed = true;
            }
            if (typeof saved.activeTab === 'string' && !VALID_TABS.has(saved.activeTab)) {
                delete saved.activeTab;
                changed = true;
            }
            if (changed) {
                window.sessionStorage.setItem(key, JSON.stringify(saved));
            }
        } catch {
            // Storage unavailable — nothing to sanitize.
        }
    });

    const [ready, setReady] = useState(() => !urlNeedsCleanup);

    const hasRedundantDefaultSort =
        searchParams.get('sortBy') === 'createdAt' &&
        searchParams.get('sortOrder') === 'desc';
    const tabParam = searchParams.get('tab');
    const hasLegacyTab = tabParam !== null && !VALID_TABS.has(tabParam);

    useEffect(() => {
        if (ready) return;

        if (hasRedundantDefaultSort || hasLegacyTab) {
            const next = new URLSearchParams(searchParams);
            if (hasRedundantDefaultSort) {
                next.delete('sortBy');
                next.delete('sortOrder');
            }
            if (hasLegacyTab) {
                next.delete('tab');
            }
            setSearchParams(next, { replace: true });
            return;
        }

        setReady(true);
    }, [ready, hasRedundantDefaultSort, hasLegacyTab, searchParams, setSearchParams]);

    if (!ready) {
        return <FixedExpenseListSkeleton />;
    }

    return <FixedExpenseListContent />;
};

export default FixedExpenseListPage;
