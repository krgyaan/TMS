import { paths } from '@/app/routes/paths';
import { ExportExcelDropdown } from '@/components/bi-dashboard/ExportExcelDropdown';
import { createActionColumnRenderer } from '@/components/data-grid/renderers/ActionColumnRenderer';
import type { ActionItem } from '@/components/ui/ActionMenu';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import DataTable from '@/components/ui/data-table';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useSuretyBondDashboard, useSuretyBondDashboardCounts } from '@/hooks/api/useSuretyBonds';
import { useBiExport } from '@/hooks/useBiExport';
import { usePersistentTableState } from '@/hooks/usePersistentTableState';
import { formatDate } from '@/hooks/useFormatedDate';
import { formatINR } from '@/hooks/useINRFormatter';
import { suretyBondsService } from '@/services/api/surety-bonds.service';
import type { ColDef } from 'ag-grid-community';
import { AlertCircle, CalendarClock, Eye, FileX2, History, Link as LinkIcon, Search, Shield, Wifi, WifiOff } from 'lucide-react';
import { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import type { SuretyBondDashboardRow, SuretyBondDashboardTab } from './helpers/suretyBond.types';

const TABS_CONFIG: Array<{ key: SuretyBondDashboardTab; name: string; icon: React.ReactNode; description: string }> = [
    { key: 'all', name: 'All', icon: <Shield className="h-4 w-4" />, description: 'All surety bonds' },
    { key: 'online', name: 'Online', icon: <Wifi className="h-4 w-4" />, description: 'Online surety bonds' },
    { key: 'offline', name: 'Offline', icon: <WifiOff className="h-4 w-4" />, description: 'Offline surety bonds' },
    { key: 'expiring', name: 'Expiring', icon: <CalendarClock className="h-4 w-4" />, description: 'Bonds expiring within 30 days' },
];

const getStatusVariant = (status: string | null): string => {
    if (!status) return 'secondary';
    const lower = status.toLowerCase();
    if (lower.includes('cancel') || lower.includes('reject')) return 'destructive';
    if (lower.includes('pending')) return 'secondary';
    return 'default';
};

const SuretyBondListPage = () => {
    const {
        activeTab, setActiveTab,
        search, setSearch,
        debouncedSearch,
        pagination, setPagination,
        sortModel,
        handleSortChanged,
        handlePageSizeChange,
    } = usePersistentTableState({
        storageKey: 'surety-bonds',
        defaultTab: 'all' as SuretyBondDashboardTab,
    });
    const navigate = useNavigate();

    const flattenFormData = (data: Record<string, any>): Record<string, any> => {
        const out: Record<string, any> = {};
        if (data.bondType) out['Bond Type'] = data.bondType;
        if (data.paymentLink) out['Payment Link'] = data.paymentLink;
        if (data.bondStartDate) out['Bond Start Date'] = new Date(data.bondStartDate).toLocaleDateString('en-GB');
        if (data.bondEndDate) out['Bond End Date'] = new Date(data.bondEndDate).toLocaleDateString('en-GB');
        if (data.bondValidity) out['Bond Validity'] = new Date(data.bondValidity).toLocaleDateString('en-GB');
        if (data.totalCharges) out['Total Charges'] = data.totalCharges;
        return out;
    };

    const { exportTab, setExportTab, exporting, handleExport, exportOptions } = useBiExport({
        getAllFn: (params) => suretyBondsService.getAll(params),
        getExportDataFn: (params) => suretyBondsService.getExportData(params),
        tabsConfig: TABS_CONFIG.filter((tab) => tab.key !== 'all'),
        pendingTabKey: 'all',
        tabsWithForm: [],
        filenamePrefix: 'surety-bonds',
        flattenFormData,
        mapPendingRow: (r: any) => ({
            'Tender Name': r.tenderName || '',
            'Tender No': r.tenderNo || '',
            'Bond Type': r.bondType || '',
            'Amount': r.amount || '',
            'Bond Start Date': r.bondStartDate ? new Date(r.bondStartDate).toLocaleDateString('en-GB') : '',
            'Bond End Date': r.bondEndDate ? new Date(r.bondEndDate).toLocaleDateString('en-GB') : '',
            'Bond Validity': r.bondValidity ? new Date(r.bondValidity).toLocaleDateString('en-GB') : '',
            'Payment Link': r.paymentLink || '',
            'Requested By': r.requestedBy || '',
            'Status': r.status || '',
        }),
        mapRow: (r: any, isAllTab: boolean) => {
            const base: Record<string, any> = {
                'Tender Name': r.tenderName || '',
                'Tender No': r.tenderNo || '',
                'Bond Type': r.bondType || '',
                'Amount': r.amount || '',
                'Bond Start Date': r.bondStartDate ? new Date(r.bondStartDate).toLocaleDateString('en-GB') : '',
                'Bond End Date': r.bondEndDate ? new Date(r.bondEndDate).toLocaleDateString('en-GB') : '',
                'Bond Validity': r.bondValidity ? new Date(r.bondValidity).toLocaleDateString('en-GB') : '',
                'Payment Link': r.paymentLink || '',
                'Requested By': r.requestedBy || '',
                'Status': r.status || '',
            };
            if (isAllTab) base['Tab'] = r._tab || '';
            return base;
        },
    });

    const { data: apiResponse, isLoading, error } = useSuretyBondDashboard({
        tab: activeTab,
        page: pagination.pageIndex + 1,
        limit: pagination.pageSize,
        sortBy: sortModel[0]?.colId,
        sortOrder: sortModel[0]?.sort,
        search: debouncedSearch || undefined,
    });

    const { data: counts } = useSuretyBondDashboardCounts();

    const rows = apiResponse?.data || [];
    const totalRows = apiResponse?.meta?.total || 0;

    const actions: ActionItem<SuretyBondDashboardRow>[] = useMemo(
        () => [
            {
                label: 'View Details',
                icon: <Eye className="h-4 w-4" />,
                onClick: (row: SuretyBondDashboardRow) => navigate(paths.bi.suretyBondView(row.requestId)),
            },
        ],
        [navigate],
    );

    const colDefs = useMemo<ColDef<SuretyBondDashboardRow>[]>(
        () => [
            {
                field: 'tenderNo',
                colId: 'tenderNo',
                headerName: 'Tender Details',
                width: 220,
                sortable: true,
                filter: true,
                cellRenderer: (params: any) => {
                    const data = params.data;
                    if (!data) return null;
                    return (
                        <div className="flex flex-col gap-0.5">
                            <p className="text-xs">{data.tenderName || '—'}</p>
                            <p className="text-xs text-[10px] text-muted-foreground truncate">{data.tenderNo || '—'}</p>
                        </div>
                    );
                },
            },
            {
                field: 'bondType',
                headerName: 'Bond Type',
                width: 120,
                colId: 'bondType',
                sortable: true,
                filter: true,
                cellRenderer: (params: any) => {
                    const value = params.value;
                    if (!value) return '—';
                    return <Badge variant={value === 'ONLINE' ? 'default' : 'secondary'}>{value}</Badge>;
                },
            },
            {
                field: 'amount',
                headerName: 'Amount',
                width: 130,
                colId: 'amount',
                sortable: true,
                filter: true,
                cellRenderer: (params: any) => {
                    const amount = params.data?.amount;
                    if (amount == null) return '—';
                    return <span className="text-right">{formatINR(Number(amount))}</span>;
                },
            },
            {
                field: 'bondStartDate',
                headerName: 'Bond Start Date',
                width: 140,
                colId: 'bondStartDate',
                sortable: true,
                valueFormatter: (params) => (params.value ? formatDate(params.value) : '—'),
            },
            {
                field: 'bondEndDate',
                headerName: 'Bond End Date',
                width: 140,
                colId: 'bondEndDate',
                sortable: true,
                valueFormatter: (params) => (params.value ? formatDate(params.value) : '—'),
            },
            {
                field: 'bondValidity',
                headerName: 'Bond Validity',
                width: 140,
                colId: 'bondValidity',
                sortable: true,
                valueFormatter: (params) => (params.value ? formatDate(params.value) : '—'),
            },
            {
                field: 'expiry',
                headerName: 'Expiry',
                width: 110,
                colId: 'expiry',
                sortable: true,
                filter: true,
                cellRenderer: (params: any) => {
                    const status = params.value;
                    if (!status) return '—';
                    if (status === 'No date') return <Badge variant="secondary">No date</Badge>;
                    if (status === 'Expired') return <Badge variant="destructive">Expired</Badge>;
                    return <Badge variant="default">{status}</Badge>;
                },
            },
            {
                field: 'paymentLink',
                headerName: 'Payment Link',
                width: 220,
                colId: 'paymentLink',
                sortable: false,
                filter: true,
                cellRenderer: (params: any) => {
                    const link = params.value;
                    if (!link) return '—';
                    return (
                        <a
                            href={link}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-primary underline truncate max-w-[200px]"
                        >
                            <LinkIcon className="h-3 w-3 shrink-0" />
                            {link}
                        </a>
                    );
                },
            },
            {
                field: 'requestedBy',
                headerName: 'Requested By',
                width: 140,
                colId: 'requestedBy',
                valueGetter: (params) => params.data?.requestedBy || '—',
                sortable: true,
                filter: true,
            },
            {
                field: 'status',
                headerName: 'Status',
                width: 130,
                colId: 'status',
                sortable: true,
                filter: true,
                cellRenderer: (params: any) => {
                    const status = params.value;
                    if (!status) return '—';
                    return <Badge variant={getStatusVariant(status) as any}>{status}</Badge>;
                },
            },
            {
                headerName: '',
                filter: false,
                cellRenderer: createActionColumnRenderer(actions),
                sortable: false,
                pinned: 'right',
                width: 57,
            },
        ],
        [actions],
    );

    const tabsWithData = useMemo(
        () => TABS_CONFIG.map((tab) => ({ ...tab, count: counts?.[tab.key] ?? 0 })),
        [counts],
    );

    if (isLoading) {
        return (
            <Card>
                <CardHeader>
                    <Skeleton className="h-8 w-64" />
                    <Skeleton className="h-4 w-48 mt-2" />
                </CardHeader>
                <CardContent className="p-6">
                    <div className="space-y-4">
                        <div className="flex gap-2">
                            {TABS_CONFIG.map((_, i) => (
                                <Skeleton key={i} className="h-10 w-36" />
                            ))}
                        </div>
                        <Skeleton className="h-[500px] w-full" />
                    </div>
                </CardContent>
            </Card>
        );
    }

    if (error) {
        return (
            <Card>
                <CardHeader>
                    <CardTitle>Surety Bond Dashboard</CardTitle>
                </CardHeader>
                <CardContent className="p-6">
                    <Alert variant="destructive">
                        <AlertCircle className="h-4 w-4" />
                        <AlertDescription>Failed to load surety bonds. Please try again later.</AlertDescription>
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
                        <CardTitle>Surety Bond Dashboard</CardTitle>
                        <CardDescription className="mt-2">Track surety bonds issued for tenders.</CardDescription>
                    </div>
                    <CardAction>
                        <div className="flex items-center gap-2">
                            <Button variant="outline" onClick={() => navigate(paths.bi.suretyBondOldEntry())}>
                                <History className="w-4 h-4" />
                                Old Entry
                            </Button>
                            <ExportExcelDropdown
                                exportOptions={exportOptions}
                                exportTab={exportTab}
                                setExportTab={setExportTab}
                                exporting={exporting}
                                handleExport={handleExport}
                            />
                        </div>
                    </CardAction>
                </div>
            </CardHeader>
            <CardContent className="px-0">
                <Tabs value={activeTab} onValueChange={(value) => setActiveTab(value as SuretyBondDashboardTab)}>
                    <TabsList className="m-auto mb-4">
                        {tabsWithData.map((tab) => (
                            <TabsTrigger
                                key={tab.key}
                                value={tab.key}
                                className="data-[state=active]:shadow-md flex items-center gap-1"
                            >
                                {tab.icon}
                                <span className="font-semibold text-xs">{tab.name}</span>
                                {tab.count > 0 && (
                                    <Badge variant="secondary" className="text-xs ml-1">{tab.count}</Badge>
                                )}
                            </TabsTrigger>
                        ))}
                    </TabsList>

                    <div className="flex items-center gap-4 px-6 pb-4">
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

                    {tabsWithData.map((tab) => (
                        <TabsContent key={tab.key} value={tab.key} className="px-0 m-0 data-[state=inactive]:hidden">
                            {activeTab === tab.key && (
                                <>
                                    {(!rows || rows.length === 0) ? (
                                        <div className="flex flex-col items-center justify-center h-64 text-muted-foreground">
                                            <FileX2 className="h-12 w-12 mb-4" />
                                            <p className="text-lg font-medium">No {tab.name.toLowerCase()} surety bonds</p>
                                            <p className="text-sm mt-2">{tab.description}</p>
                                        </div>
                                    ) : (
                                        <DataTable
                                            data={rows}
                                            columnDefs={colDefs as ColDef<any>[]}
                                            loading={isLoading}
                                            autoSizeColumns={true}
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
                                                overlayNoRowsTemplate: '<span style="padding: 10px; text-align: center;">No surety bonds found</span>',
                                            }}
                                        />
                                    )}
                                </>
                            )}
                        </TabsContent>
                    ))}
                </Tabs>
            </CardContent>
        </Card>
    );
};

export default SuretyBondListPage;
