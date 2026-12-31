import { useMemo, useState, useEffect } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import DataTable from '@/components/ui/data-table';
import type { ColDef } from 'ag-grid-community';
import { currencyCol, dateOnlyCol } from '@/components/data-grid';
import { usePersistentTableState } from '@/hooks/usePersistentTableState';
import { useYearMonthFilter } from '@/hooks/useYearMonthFilter';
import { useTdsReturns } from '@/hooks/api/useTdsReturn';
import { tdsReturnApi } from '@/services/api/tds-return.api';
import type { TdsReturnRow, TdsReturnSummary } from '@/services/api/tds-return.api';
import { Skeleton } from '@/components/ui/skeleton';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { AlertCircle, Download, FileX2, Loader2, Search } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { formatINR } from '@/hooks/useINRFormatter';
import { TDS_SECTIONS, findSectionEntry } from '@/modules/operations/helpers/tds-sections';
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

function getTdsSectionDisplay(value: string | null): string {
    if (!value || value === 'null') return 'Unspecified';
    return findSectionEntry(value)?.label ?? value;
}

const TDS_EXPORT_COLUMNS: ExcelColumn<TdsReturnRow>[] = [
    { header: 'TDS Return On', value: (row) => row.tdsReturnDate, type: 'date', width: 14 },
    { header: 'Project', value: (row) => row.projectName, width: 32 },
    { header: 'TDS Section', value: (row) => getTdsSectionDisplay(row.tdsSection), width: 28 },
    { header: 'TDS %', value: (row) => (row.tdsPercentage === 'null' ? null : row.tdsPercentage), type: 'percent', width: 10 },
    { header: 'Party Name', value: (row) => row.partyName, width: 28 },
    { header: 'PR Amount', value: (row) => row.amount, type: 'number', width: 16 },
    { header: 'TDS Amount', value: (row) => row.tdsAmount, type: 'number', width: 16 },
    { header: 'PO / WO Number', value: (row) => row.poNumber, width: 24 },
    { header: 'Invoice Date', value: (row) => row.invoiceDate, type: 'date', width: 14 },
];

const TdsReturnListPage = () => {
    const {
        search, setSearch,
        debouncedSearch,
        pagination, setPagination,
        sortModel,
        handleSortChanged,
        handlePageSizeChange,
    } = usePersistentTableState({
        storageKey: 'tds-returns',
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

    // Section filter state
    const [selectedSectionFilter, setSelectedSectionFilter] = useState<'all' | '__unspecified__' | string>('all');

    useEffect(() => {
        // When filter changes, reset to page 1
        setPagination((p) => ({ ...p, pageIndex: 0 }));
    }, [selectedSectionFilter]);

    const { data: apiResponse, isLoading: loading, error } = useTdsReturns(
        {
            page: pagination.pageIndex + 1,
            limit: pagination.pageSize,
            search: debouncedSearch || undefined,
            year: yearMonth.filterYear,
            month: yearMonth.filterMonth,
            tdsSection: selectedSectionFilter === 'all' ? undefined : selectedSectionFilter,
        },
        { sortBy: sortModel[0]?.colId, sortOrder: sortModel[0]?.sort }
    );

    const tableData = apiResponse?.data || [];
    const totalRows = apiResponse?.meta?.total || tableData.length;
    const summary = apiResponse?.summary;

    // Section-wise summary from apiResponse.summary.sectionWise
    const sectionWiseSummary = summary?.sectionWise?.map((s: any) => ({
        section: findSectionEntry(s.section)?.label ?? s.section ?? 'Unspecified',
        percentage: s.percentage ?? '—',
        count: s.count,
        totalAmount: s.totalAmount,
        totalTds: s.totalTdsAmount,
    })) ?? [];

    const [exporting, setExporting] = useState(false);
    const [exportDialogOpen, setExportDialogOpen] = useState(false);

    const handleExport = async (period: ExportPeriod) => {
        if (exporting) return;

        setExporting(true);
        try {
            const rows: TdsReturnRow[] = [];
            const seenIds = new Set<number>();
            let totalPages = 1;
            let exportSummary: TdsReturnSummary | undefined;
            const periodParams =
                period.mode === 'month-year'
                    ? { year: period.year, month: period.month }
                    : { fromDate: period.fromDate, toDate: period.toDate };

            for (let page = 1; page <= totalPages; page++) {
                const response = await tdsReturnApi.getAll({
                    page,
                    limit: EXPORT_PAGE_SIZE,
                    search: debouncedSearch || undefined,
                    tdsSection: selectedSectionFilter === 'all' ? undefined : selectedSectionFilter,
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
                toast.info('No TDS return rows to export');
                return;
            }

            const sectionRows: ExcelValue[][] = (exportSummary?.sectionWise ?? []).map((entry) => [
                getTdsSectionDisplay(entry.section),
                entry.percentage ?? 0,
                entry.count,
                entry.totalAmount,
                entry.totalTdsAmount,
            ]);

            const summaryRows: ExcelValue[][] = [
                ['TDS Returns Export Summary'],
                [],
                ['Generated At', new Date().toLocaleString('en-IN')],
                ['Rows Exported', rows.length],
                ['Total PR Amount', exportSummary?.totalAmount ?? 0],
                ['Total TDS Amount', exportSummary?.totalTdsAmount ?? 0],
                [],
                ['Applied Filters'],
                ['Period', formatExportPeriod(period)],
                ['Period Mode', period.mode === 'month-year' ? 'Month & Year' : 'Date Range'],
                ['Date Field', 'TDS Return On'],
                [
                    'TDS Section',
                    selectedSectionFilter === 'all'
                        ? 'All'
                        : selectedSectionFilter === '__unspecified__'
                          ? 'Unspecified'
                          : getTdsSectionDisplay(selectedSectionFilter),
                ],
                ['Search', debouncedSearch || '—'],
                ['Sort', sortModel[0] ? `${sortModel[0].colId} (${sortModel[0].sort})` : 'Default'],
                [],
                ['Section-wise Summary'],
                ['Section', 'TDS %', 'Count', 'Amount', 'TDS'],
                ...sectionRows,
            ];

            downloadExcelWorkbook(getExportFilename('TDS_Returns'), [
                { name: 'TDS Returns', sheet: buildTableSheet(TDS_EXPORT_COLUMNS, rows) },
                { name: 'Summary', sheet: buildRowsSheet(summaryRows, [28, 14, 12, 18, 18]) },
            ]);

            toast.success(`Exported ${rows.length} TDS return rows`);
        } catch (err) {
            console.error('TDS returns export failed:', err);
            toast.error('Failed to export TDS returns data');
        } finally {
            setExporting(false);
        }
    };

    const colDefs = useMemo<ColDef<TdsReturnRow>[]>(
        () => [
            dateOnlyCol<TdsReturnRow>('tdsReturnDate', {
                headerName: 'TDS Return On',
                colId: 'tdsReturnDate',
                width: 140,
            }),
            {
                field: 'projectName',
                colId: 'projectName',
                headerName: 'Project',
                width: 220,
                sortable: true,
                filter: true,
            },
            {
                field: 'tdsSection',
                colId: 'tdsSection',
                headerName: 'TDS Section',
                width: 140,
                sortable: true,
                filter: true,
                cellRenderer: (params: any) => {
                    if (!params.value || params.value === 'null' || params.value === '') return 'Unspecified';
                    const entry = findSectionEntry(params.value);
                    return entry ? entry.label : params.value;
                },
            },
            {
                field: 'partyName',
                colId: 'partyName',
                headerName: 'Party Name',
                width: 180,
                sortable: true,
                filter: true,
            },
            currencyCol<TdsReturnRow>('amount', {
                headerName: 'PR Amount',
                colId: 'amount',
                width: 130,
            }),
            currencyCol<TdsReturnRow>('tdsAmount', {
                headerName: 'TDS Amount',
                colId: 'tdsAmount',
                width: 130,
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
                field: 'partyName',
                colId: 'partyName',
                headerName: 'Party Name',
                width: 150,
                sortable: true,
                filter: true,
            },
            dateOnlyCol<TdsReturnRow>('invoiceDate', {
                headerName: 'Invoice Date',
                colId: 'invoiceDate',
                width: 140,
            }),
        ],
        []
    );

    // Build section filter options: All / Unspecified / section codes
    const sectionFilterOptions = useMemo(() => [
        { value: 'all', label: 'All' },
        { value: '__unspecified__', label: 'Unspecified' },
        ...TDS_SECTIONS.map(s => ({ value: s.value, label: s.label })),
    ], []);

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
                    <CardTitle>TDS Returns</CardTitle>
                </CardHeader>
                <CardContent className="p-6">
                    <Alert variant="destructive">
                        <AlertCircle className="h-4 w-4" />
                        <AlertDescription>
                            Failed to load TDS returns. Please try again later.
                        </AlertDescription>
                    </Alert>
                </CardContent>
            </Card>
        );
    }

    // Section-wise summary strip above the table
    const sectionWiseHeader = sectionWiseSummary.length > 0 && (
        <div className="mt-3 p-3 bg-muted/50 rounded">
            <h5 className="font-medium text-sm mb-2">Section-wise Summary</h5>
            <div className="overflow-x-auto">
                <table className="w-full text-sm">
                    <thead>
                        <tr>
                            <th className="text-left py-2 border-b">Section</th>
                            <th className="text-left py-2 border-b">Pct</th>
                            <th className="text-right py-2 border-b">Count</th>
                            <th className="text-right py-2 border-b">Amount</th>
                            <th className="text-right py-2 border-b">TDS</th>
                        </tr>
                    </thead>
                    <tbody>
                        {sectionWiseSummary.map((s, i) => (
                            <tr key={i}>
                                <td className="py-2 border-b">{s.section}</td>
                                <td className="py-2 border-b">{s.percentage}%</td>
                                <td className="text-right py-2 border-b">{s.count}</td>
                                <td className="text-right py-2 border-b">{formatINR(s.totalAmount)}</td>
                                <td className="text-right py-2 border-b">{formatINR(s.totalTds)}</td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
        </div>
    );

    return (
        <Card>
            <CardHeader>
                <div className="flex items-center justify-between">
                    <div>
                        <CardTitle>TDS Returns</CardTitle>
                        <CardDescription className="mt-2">
                            Section-wise TDS returns listed
                        </CardDescription>
                    </div>
                    <div className="flex items-center gap-2">
                        <Badge variant="secondary">
                            PR Amount: {formatINR(summary?.totalAmount ?? 0)}
                        </Badge>
                        <Badge variant="secondary">
                            TDS Amount: {formatINR(summary?.totalTdsAmount ?? 0)}
                        </Badge>
                    </div>
                    {sectionWiseHeader}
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
                                    {yearMonth.yearOptions.map((option: any) => (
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
                                    {yearMonth.monthOptions.map((option: any) => (
                                        <SelectItem key={option.value} value={option.value}>
                                            {option.label}
                                        </SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                            <Select
                                value={selectedSectionFilter}
                                onValueChange={setSelectedSectionFilter}
                            >
                                <SelectTrigger className="w-[170px]">
                                    <SelectValue placeholder="TDS Section" />
                                </SelectTrigger>
                                <SelectContent>
                                    {sectionFilterOptions.map((option) => (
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
                                    placeholder="Search by project, PO number, section..."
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
                        <p className="text-lg font-medium">No TDS returns found</p>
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
                                '<span style="padding: 10px; text-align: center;">No TDS returns found</span>',
                        }}
                    />
                )}
            </CardContent>

            <ExportPeriodDialog
                open={exportDialogOpen}
                onOpenChange={setExportDialogOpen}
                title="Export TDS Returns to Excel"
                dateFieldLabel="TDS Return On"
                initialYear={yearMonth.filterYear}
                initialMonth={yearMonth.filterMonth}
                exporting={exporting}
                onExport={(period) => void handleExport(period)}
            />
        </Card>
    );
};

export default TdsReturnListPage;