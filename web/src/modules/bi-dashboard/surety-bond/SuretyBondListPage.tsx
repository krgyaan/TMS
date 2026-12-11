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
import { formatINR } from '@/hooks/useINRFormatter';
import { formatDate } from '@/hooks/useFormatedDate';
import { suretyBondsService } from '@/services/api/surety-bonds.service';
import { TenderTimerDisplay } from '@/components/TenderTimerDisplay';
import type { ColDef } from 'ag-grid-community';
import { AlertCircle, CalendarClock, CheckCircle2, Clock, Edit, Eye, FileX2, History, Link as LinkIcon, RotateCcw, Search, XCircle } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { SuretyBondDashboardRow, SuretyBondDashboardTab, SuretyBondTeamTab } from './helpers/suretyBond.types';

const TABS_CONFIG: Array<{ key: SuretyBondDashboardTab; name: string; icon: React.ReactNode; description: string }> = [
    { key: 'pending', name: 'Pending', icon: <Clock className="h-4 w-4" />, description: 'Pending surety bonds' },
    { key: 'created', name: 'Created', icon: <CheckCircle2 className="h-4 w-4" />, description: 'Created surety bonds' },
    { key: 'rejected', name: 'Rejected', icon: <XCircle className="h-4 w-4" />, description: 'Rejected surety bonds' },
    { key: 'expired', name: 'Expired', icon: <CalendarClock className="h-4 w-4" />, description: 'Surety bonds past their end date' },
    { key: 'refunded', name: 'Refunded', icon: <RotateCcw className="h-4 w-4" />, description: 'Refunded surety bonds' },
];

const TEAM_TABS_CONFIG: Array<{ key: SuretyBondTeamTab; name: string }> = [
    { key: 'all', name: 'All' },
    { key: 'AC', name: 'AC' },
    { key: 'DC', name: 'DC' },
];

const STATUS_LABELS: Record<string, string> = {
    PENDING: 'Pending',
    ACCOUNTS_FORM_ACCEPTED: 'Accepted',
    ACCOUNTS_FORM_REJECTED: 'Rejected',
    BOND_CREATED: 'Bond Created',
    CANCELLED: 'Cancelled',
};

const formatStatus = (status: string | null): string => {
    if (!status) return '—';
    return STATUS_LABELS[status] ?? status.replaceAll('_', ' ');
};

const MAKER_STATUS_LABELS: Record<string, string> = {
    pending: 'Pending',
    po_approval_pending: 'PO Approval Pending',
    maker_done: 'Maker Done',
    payment_done: 'Payment Done',
    rejected: 'Rejected',
};

const formatMakerStatus = (status: string | null): string => {
    if (!status) return '—';
    return MAKER_STATUS_LABELS[status] ?? status.replaceAll('_', ' ');
};

const formatTimerForExport = (timer: SuretyBondDashboardRow['timer']): string => {
    if (!timer) return '';
    if (timer.status === 'COMPLETED') return 'Completed';
    const total = Math.abs(Number(timer.remainingSeconds) || 0);
    const hours = Math.floor(total / 3600);
    const minutes = Math.floor((total % 3600) / 60);
    const seconds = total % 60;
    const formatted = [hours, minutes, seconds].map((value) => String(value).padStart(2, '0')).join(':');
    return timer.remainingSeconds < 0 ? `-${formatted}` : formatted;
};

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
        defaultTab: 'pending' as SuretyBondDashboardTab,
    });
    const navigate = useNavigate();
    const [teamTab, setTeamTab] = useState<SuretyBondTeamTab>('all');
    const teamId = teamTab === 'all' ? undefined : teamTab === 'AC' ? 1 : 2;

    useEffect(() => {
        setPagination((prev) => ({ ...prev, pageIndex: 0 }));
    }, [teamTab, setPagination]);

    const flattenFormData = (data: Record<string, any>): Record<string, any> => {
        const out: Record<string, any> = {};
        if (data.tenderStatus) out['Tender Status'] = data.tenderStatus;
        if (data.paymentStatus) out['Payment Status'] = formatMakerStatus(data.paymentStatus);
        if (data.status) out['Status'] = formatStatus(data.status);
        return out;
    };

    const mapRowFields = (r: any): Record<string, any> => ({
        'Request Date': r.requestDate ? new Date(r.requestDate).toLocaleDateString('en-GB') : '',
        'Tender Name': r.tenderName || '',
        'Tender No': r.tenderNo || '',
        'Team Member': r.teamMember || '',
        'UTR': r.status === 'ACCOUNTS_FORM_REJECTED' ? 'NA' : (r.utr || ''),
        'Payment Link': r.paymentLinkExpired ? 'Expired' : (r.paymentLink || ''),
        'EMD': r.emd ?? '',
        'Bond Amount': r.bondAmount ?? '',
        'Bond Start Date': r.bondStartDate ? new Date(r.bondStartDate).toLocaleDateString('en-GB') : '',
        'Bond End Date': r.bondEndDate ? new Date(r.bondEndDate).toLocaleDateString('en-GB') : '',
        'Tender Status': r.tenderStatus || '',
        'Payment Status': formatMakerStatus(r.paymentStatus),
        'Status': formatStatus(r.status),
        'Timer': formatTimerForExport(r.timer),
    });

    const { exportTab, setExportTab, exporting, handleExport, exportOptions } = useBiExport({
        getAllFn: (params) => suretyBondsService.getAll({ ...params, teamId }),
        getExportDataFn: (params) => suretyBondsService.getExportData({ ...params, teamId }),
        tabsConfig: TABS_CONFIG,
        pendingTabKey: 'pending',
        tabsWithForm: [],
        filenamePrefix: 'surety-bonds',
        flattenFormData,
        mapPendingRow: (r: any) => mapRowFields(r),
        mapRow: (r: any, isAllTab: boolean) => {
            const base: Record<string, any> = mapRowFields(r);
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
        teamId,
    });

    const { data: countsAll } = useSuretyBondDashboardCounts(undefined);
    const { data: countsAc } = useSuretyBondDashboardCounts(1);
    const { data: countsDc } = useSuretyBondDashboardCounts(2);
    const counts = teamTab === 'AC' ? countsAc : teamTab === 'DC' ? countsDc : countsAll;
    const teamTabCounts: Record<SuretyBondTeamTab, number> = {
        all: countsAll?.[activeTab] ?? 0,
        AC: countsAc?.[activeTab] ?? 0,
        DC: countsDc?.[activeTab] ?? 0,
    };

    const rows = apiResponse?.data || [];
    const totalRows = apiResponse?.meta?.total || 0;

    const actions: ActionItem<SuretyBondDashboardRow>[] = useMemo(
        () => [
            {
                label: 'View Details',
                icon: <Eye className="h-4 w-4" />,
                onClick: (row: SuretyBondDashboardRow) => navigate(paths.bi.suretyBondView(row.requestId)),
            },
            {
                label: 'Action Form',
                icon: <Edit className="h-4 w-4" />,
                onClick: (row: SuretyBondDashboardRow) => navigate(paths.bi.suretyBondAction(row.id)),
                visible: (row: SuretyBondDashboardRow) => row.requestType !== 'Old Entries',
            },
        ],
        [navigate],
    );

    const colDefs = useMemo<ColDef<SuretyBondDashboardRow>[]>(
        () => [
            {
                field: 'requestDate',
                headerName: 'Request Date',
                width: 120,
                colId: 'requestDate',
                sortable: true,
                filter: true,
                valueFormatter: (params) => (params.value ? formatDate(params.value) : '—'),
            },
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
                field: 'teamMember',
                headerName: 'Team Member',
                width: 140,
                colId: 'teamMember',
                sortable: true,
                filter: true,
                valueGetter: (params) => params.data?.teamMember || '—',
            },
            {
                field: 'utr',
                headerName: 'UTR',
                width: 140,
                colId: 'utr',
                sortable: true,
                filter: true,
                cellRenderer: (params: any) => {
                    const data = params.data;
                    if (!data) return '—';
                    if (data.status === 'ACCOUNTS_FORM_REJECTED') return 'NA';
                    return data.utr || '—';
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
                    const data = params.data;
                    if (!data?.paymentLink) return '—';
                    if (data.paymentLinkExpired) {
                        return <Badge variant="destructive">Expired</Badge>;
                    }
                    return (
                        <a
                            href={data.paymentLink}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-primary underline truncate max-w-[200px]"
                            title="Expires 24 hours after the request date"
                        >
                            <LinkIcon className="h-3 w-3 shrink-0" />
                            {data.paymentLink}
                        </a>
                    );
                },
            },
            {
                field: 'emd',
                headerName: 'EMD',
                width: 130,
                colId: 'emd',
                sortable: true,
                filter: true,
                cellRenderer: (params: any) => {
                    const value = params.value;
                    if (value == null) return '—';
                    return <span className="text-right">{formatINR(Number(value))}</span>;
                },
            },
            {
                field: 'bondAmount',
                headerName: 'Bond Amount',
                width: 140,
                colId: 'bondAmount',
                sortable: true,
                filter: true,
                cellRenderer: (params: any) => {
                    const value = params.value;
                    if (value == null) return '—';
                    return <span className="text-right">{formatINR(Number(value))}</span>;
                },
            },
            {
                field: 'bondStartDate',
                headerName: 'Bond Start Date',
                width: 135,
                colId: 'bondStartDate',
                sortable: true,
                valueFormatter: (params) => (params.value ? formatDate(params.value) : '—'),
            },
            {
                field: 'bondEndDate',
                headerName: 'Bond End Date',
                width: 135,
                colId: 'bondEndDate',
                sortable: true,
                valueFormatter: (params) => (params.value ? formatDate(params.value) : '—'),
            },
            {
                field: 'tenderStatus',
                headerName: 'Tender Status',
                width: 140,
                colId: 'tenderStatus',
                sortable: true,
                filter: true,
                valueGetter: (params) => params.data?.tenderStatus || '—',
            },
            {
                field: 'paymentStatus',
                headerName: 'Payment Status',
                width: 150,
                colId: 'paymentStatus',
                sortable: true,
                filter: true,
                cellRenderer: (params: any) => {
                    const status = params.value;
                    if (!status) return '—';
                    return <Badge variant={getStatusVariant(status) as any}>{formatMakerStatus(status)}</Badge>;
                },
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
                    return <Badge variant={getStatusVariant(status) as any}>{formatStatus(status)}</Badge>;
                },
            },
            {
                field: 'timer',
                headerName: 'Timer',
                width: 130,
                colId: 'timer',
                sortable: false,
                filter: false,
                cellRenderer: (params: any) => {
                    const timer = params.data?.timer;
                    if (!timer) return '—';
                    return (
                        <TenderTimerDisplay
                            remainingSeconds={timer.remainingSeconds}
                            status={timer.status}
                            deadline={timer.deadline ? new Date(timer.deadline) : null}
                        />
                    );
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
                <Tabs
                    value={activeTab}
                    onValueChange={(value) => {
                        setActiveTab(value as SuretyBondDashboardTab);
                        setPagination((prev) => ({ ...prev, pageIndex: 0 }));
                    }}
                >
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

                    <div className="flex flex-wrap items-center justify-between gap-4 px-6 pb-4">
                        <Tabs value={teamTab} onValueChange={(value) => setTeamTab(value as SuretyBondTeamTab)}>
                            <TabsList className="h-9">
                                {TEAM_TABS_CONFIG.map((team) => (
                                    <TabsTrigger
                                        key={team.key}
                                        value={team.key}
                                        className="text-xs px-3 flex items-center gap-1"
                                    >
                                        {team.name}
                                        {teamTabCounts[team.key] > 0 && (
                                            <Badge variant="secondary" className="text-xs">
                                                {teamTabCounts[team.key]}
                                            </Badge>
                                        )}
                                    </TabsTrigger>
                                ))}
                            </TabsList>
                        </Tabs>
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
