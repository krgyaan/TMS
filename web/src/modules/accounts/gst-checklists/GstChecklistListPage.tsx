import { useMemo, useState } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import DataTable from '@/components/ui/data-table';
import type { ColDef } from 'ag-grid-community';
import { currencyCol, dateOnlyCol } from '@/components/data-grid';
import { usePersistentTableState } from '@/hooks/usePersistentTableState';
import { useYearMonthFilter } from '@/hooks/useYearMonthFilter';
import { useGstChecklists } from '@/hooks/api/useGstChecklist';
import { gstChecklistApi } from '@/services/api/gst-checklist.api';
import type { GstChecklistRow, GstChecklistSummary } from '@/services/api/gst-checklist.api';
import { Skeleton } from '@/components/ui/skeleton';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { AlertCircle, Download, FileX2, Loader2, Search } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { formatINR } from '@/hooks/useINRFormatter';
import { toast } from 'sonner';
import { ExportPeriodDialog, formatExportPeriod, type ExportPeriod } from '@/components/export-period-dialog';
import {
    buildRowsSheet,
    buildTableSheet,
    downloadExcelWorkbook,
    getExportFilename,
    type ExcelColumn,
    type ExcelValue,
} from '@/utils/excel-export';

const EXPORT_PAGE_SIZE = 200;

const GST_EXPORT_COLUMNS: ExcelColumn<GstChecklistRow>[] = [
    { header: 'Invoice Date', value: (row) => row.invoiceDate, type: 'date', width: 14 },
    { header: 'Invoice No', value: (row) => row.invoiceNo, width: 24 },
    { header: 'Party Name', value: (row) => row.partyName, width: 28 },
    { header: 'Project', value: (row) => row.projectName, width: 32 },
    { header: 'Invoice Value', value: (row) => row.invoiceValue, type: 'number', width: 16 },
    { header: 'GST Amount', value: (row) => row.gstAmount, type: 'number', width: 16 },
    { header: 'PO / WO Number', value: (row) => row.poNumber, width: 24 },
    { header: 'Category', value: (row) => row.category, width: 20 },
];

const GstChecklistListPage = () => {
    const {
        search, setSearch,
        debouncedSearch,
        pagination, setPagination,
        sortModel,
        handleSortChanged,
        handlePageSizeChange,
    } = usePersistentTableState({
        storageKey: 'gst-checklists',
        defaultTab: 'all' as const,
        defaultSortBy: 'id',
        defaultSortOrder: 'desc',
    });

    const yearMonth = useYearMonthFilter();

    const handleYearChange = (value: string) => {
        yearMonth.setYear(value);
        setPagination((p) => ({ ...p, pageIndex: 0 }));
    };

    const handleMonthChange = (value: string) => {
        yearMonth.setMonth(value);
        setPagination((p) => ({ ...p, pageIndex: 0 }));
    };

    const { data: apiResponse, isLoading: loading, error } = useGstChecklists(
        {
            page: pagination.pageIndex + 1,
            limit: pagination.pageSize,
            search: debouncedSearch || undefined,
            year: yearMonth.filterYear,
            month: yearMonth.filterMonth,
        },
        { sortBy: sortModel[0]?.colId, sortOrder: sortModel[0]?.sort }
    );

    const tableData = apiResponse?.data || [];
    const totalRows = apiResponse?.meta?.total || tableData.length;
    const summary = apiResponse?.summary;
    const [exporting, setExporting] = useState(false);
    const [exportDialogOpen, setExportDialogOpen] = useState(false);

    const handleExport = async (period: ExportPeriod) => {
        if (exporting) return;

        setExporting(true);
        try {
            const rows: GstChecklistRow[] = [];
            const seenIds = new Set<number>();
            let totalPages = 1;
            let exportSummary: GstChecklistSummary | undefined;
            const periodParams =
                period.mode === 'month-year'
                    ? { year: period.year, month: period.month }
                    : { fromDate: period.fromDate, toDate: period.toDate };

            for (let page = 1; page <= totalPages; page++) {
                const response = await gstChecklistApi.getAll({
                    page,
                    limit: EXPORT_PAGE_SIZE,
                    search: debouncedSearch || undefined,
                    sortBy: sortModel[0]?.colId,
                    sortOrder: sortModel[0]?.sort,
                    ...periodParams,
                });

                if (page === 1) {
                    totalPages = Math.max(1, response.meta?.totalPages ?? 1);
                    exportSummary = response.summary;
                }

                const pageRows = response.data ?? [];
                for (const row of pageRows) {
                    if (!seenIds.has(row.id)) {
                        seenIds.add(row.id);
                        rows.push(row);
                    }
                }

                if (pageRows.length === 0) break;
            }

            if (rows.length === 0) {
                toast.info('No GST 2B reconciliation rows to export');
                return;
            }

            const summaryRows: ExcelValue[][] = [
                ['GST 2B Reco Export Summary'],
                [],
                ['Generated At', new Date().toLocaleString('en-IN')],
                ['Rows Exported', rows.length],
                ['Total Invoice Value', exportSummary?.totalInvoiceValue ?? 0],
                ['Total GST Amount', exportSummary?.totalGstAmount ?? 0],
                [],
                ['Applied Filters'],
                ['Period', formatExportPeriod(period)],
                ['Period Mode', period.mode === 'month-year' ? 'Month & Year' : 'Date Range'],
                ['Date Field', 'Invoice Date'],
                ['Search', debouncedSearch || '—'],
                ['Sort', sortModel[0] ? `${sortModel[0].colId} (${sortModel[0].sort})` : 'Default'],
            ];

            downloadExcelWorkbook(getExportFilename('GST_2B_Reco'), [
                { name: 'GST 2B Reco', sheet: buildTableSheet(GST_EXPORT_COLUMNS, rows) },
                { name: 'Summary', sheet: buildRowsSheet(summaryRows, [28, 24]) },
            ]);

            toast.success(`Exported ${rows.length} GST 2B reconciliation rows`);
        } catch (err) {
            console.error('GST 2B reconciliation export failed:', err);
            toast.error('Failed to export GST 2B reconciliation data');
        } finally {
            setExporting(false);
        }
    };

    const colDefs = useMemo<ColDef<GstChecklistRow>[]>(
        () => [
            dateOnlyCol<GstChecklistRow>('invoiceDate', {
                headerName: 'Invoice Date',
                colId: 'invoiceDate',
                width: 140,
            }),
            {
                field: 'invoiceNo',
                colId: 'invoiceNo',
                headerName: 'Invoice No',
                width: 250,
                sortable: true,
                filter: true,
            },
            {
                field: 'partyName',
                colId: 'partyName',
                headerName: 'Party Name',
                width: 180,
                sortable: true,
                filter: true,
            },
            {
                field: 'projectName',
                colId: 'projectName',
                headerName: 'Project',
                width: 220,
                sortable: true,
                filter: true,
            },
            currencyCol<GstChecklistRow>('invoiceValue', {
                headerName: 'Invoice Value',
                colId: 'invoiceValue',
                width: 140,
            }),
            currencyCol<GstChecklistRow>('gstAmount', {
                headerName: 'GST Amount',
                colId: 'gstAmount',
                width: 140,
            }),
            {
                field: 'poNumber',
                colId: 'poNumber',
                headerName: 'PO Number',
                width: 250,
                sortable: true,
                filter: true,
            },
            {
                field: 'category',
                colId: 'category',
                headerName: 'Category',
                width: 150,
                sortable: true,
                filter: true,
            },
        ],
        []
    );

    if (loading && !tableData.length) {
        return (
            <Card>
                <CardHeader>
                    <div className="flex items-center justify-between">
                        <div>
                            <Skeleton className="h-8 w-64" />
                            <Skeleton className="h-4 w-48 mt-2" />
                        </div>
                        <Skeleton className="h-6 w-72" />
                    </div>
                </CardHeader>
                <CardContent className="p-6">
                    <Skeleton className="h-[500px] w-full" />
                </CardContent>
            </Card>
        );
    }

    if (error) {
        return (
            <Card>
                <CardHeader>
                    <CardTitle>GST Checklists</CardTitle>
                </CardHeader>
                <CardContent className="p-6">
                    <Alert variant="destructive">
                        <AlertCircle className="h-4 w-4" />
                        <AlertDescription>
                            Failed to load GST checklists. Please try again later.
                        </AlertDescription>
                    </Alert>
                </CardContent>
            </Card>
        );
    }

    return (
        <Card>
            <CardHeader>
                <div className="flex items-center justify-between">
                    <div>
                        <CardTitle>GST Checklists</CardTitle>
                        <CardDescription className="mt-2">
                            All GST 2B reconciliations listed
                        </CardDescription>
                    </div>
                    <div className="flex items-center gap-2">
                        <Badge variant="secondary">
                            Invoice Value: {formatINR(summary?.totalInvoiceValue ?? 0)}
                        </Badge>
                        <Badge variant="secondary">
                            GST Amount: {formatINR(summary?.totalGstAmount ?? 0)}
                        </Badge>
                    </div>
                </div>
            </CardHeader>
            <CardContent className="px-0">
                <div className="flex items-start gap-4 px-6 pb-4">
                    <div className="flex flex-col gap-1">
                        <div className="flex items-center gap-2">
                            <Select value={yearMonth.year} onValueChange={handleYearChange}>
                                <SelectTrigger className="w-[130px]">
                                    <SelectValue placeholder="Year" />
                                </SelectTrigger>
                                <SelectContent>
                                    {yearMonth.yearOptions.map((option) => (
                                        <SelectItem key={option.value} value={option.value}>
                                            {option.label}
                                        </SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                            <Select
                                value={yearMonth.month}
                                onValueChange={handleMonthChange}
                                disabled={yearMonth.year === 'all'}
                            >
                                <SelectTrigger className="w-[150px]">
                                    <SelectValue placeholder="Month" />
                                </SelectTrigger>
                                <SelectContent>
                                    {yearMonth.monthOptions.map((option) => (
                                        <SelectItem key={option.value} value={option.value}>
                                            {option.label}
                                        </SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                        </div>
                        <p className="text-xs text-muted-foreground">{yearMonth.description}</p>
                    </div>
                    <div className="flex-1 flex justify-end">
                        <div className="flex items-center gap-2">
                            <div className="relative">
                                <Search className="absolute left-2 top-1/2 transform -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                                <Input
                                    type="text"
                                    placeholder="Search by project, PO number, invoice..."
                                    value={search}
                                    onChange={(e) => setSearch(e.target.value)}
                                    className="pl-8 w-80"
                                />
                            </div>
                            <Button
                                variant="outline"
                                size="sm"
                                onClick={() => setExportDialogOpen(true)}
                                disabled={exporting}
                            >
                                {exporting ? (
                                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                                ) : (
                                    <Download className="mr-2 h-4 w-4" />
                                )}
                                {exporting ? 'Exporting...' : 'Export Excel'}
                            </Button>
                        </div>
                    </div>
                </div>

                {tableData.length === 0 ? (
                    <div className="flex flex-col items-center justify-center h-64 text-muted-foreground">
                        <FileX2 className="h-12 w-12 mb-4" />
                        <p className="text-lg font-medium">No GST checklists found</p>
                    </div>
                ) : (
                    <DataTable
                        data={tableData}
                        columnDefs={colDefs}
                        loading={loading}
                        manualPagination={true}
                        rowCount={totalRows}
                        paginationState={pagination}
                        onPaginationChange={setPagination}
                        onPageSizeChange={handlePageSizeChange}
                        showTotalCount={true}
                        showLengthChange={true}
                        gridOptions={{
                            defaultColDef: {
                                editable: false,
                                filter: true,
                                sortable: true,
                                resizable: true,
                            },
                            onSortChanged: handleSortChanged,
                            overlayNoRowsTemplate:
                                '<span style="padding: 10px; text-align: center;">No GST checklists found</span>',
                        }}
                    />
                )}
            </CardContent>

            <ExportPeriodDialog
                open={exportDialogOpen}
                onOpenChange={setExportDialogOpen}
                title="Export GST 2B Reco to Excel"
                dateFieldLabel="Invoice Date"
                initialYear={yearMonth.filterYear}
                initialMonth={yearMonth.filterMonth}
                exporting={exporting}
                onExport={(period) => void handleExport(period)}
            />
        </Card>
    );
};

export default GstChecklistListPage;