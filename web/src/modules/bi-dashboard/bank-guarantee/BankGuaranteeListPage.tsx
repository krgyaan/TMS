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
import { TenderTimerDisplay } from '@/components/TenderTimerDisplay';
import { useBankGuaranteeCardStats, useBankGuaranteeDashboard, useBankGuaranteeDashboardCounts } from '@/hooks/api/useBankGuarantees';
import { useBiExport } from '@/hooks/useBiExport';

import { formatDate } from '@/hooks/useFormatedDate';
import { formatINR } from '@/hooks/useINRFormatter';
import { bankGuaranteesService } from '@/services/api/bank-guarantees.service';
import type { ColDef } from 'ag-grid-community';
import { AlertCircle, Edit, Eye, FileText, FileX2, History, MessageSquare, Plus, Search, Shield, XCircle } from 'lucide-react';
import { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import BankStatsCards from './components/BankStatsCards';
import type { BankGuaranteeCardStats, BankGuaranteeDashboardRow, BankGuaranteeDashboardTab } from './helpers/bankGuarantee.types';
import { usePersistentTableState } from '@/hooks/usePersistentTableState';

const TABS_CONFIG: Array<{ key: BankGuaranteeDashboardTab; name: string; icon: React.ReactNode; description: string; }> = [
    {
        key: 'new-requests',
        name: 'New Requests',
        icon: <FileText className="h-3.5 w-3.5" />,
        description: 'New bank guarantee requests',
    },
    {
        key: 'live-pnb',
        name: 'Live PNB',
        icon: <Shield className="h-3.5 w-3.5" />,
        description: 'Live bank guarantees from PNB',
    },
    {
        key: 'live-bg-limit',
        name: 'Live BG Limit',
        icon: <Shield className="h-3.5 w-3.5" />,
        description: 'Live bank guarantees within limit',
    },
    {
        key: 'live-sbi',
        name: 'Live SBI',
        icon: <Shield className="h-3.5 w-3.5" />,
        description: 'Live bank guarantees from SBI',
    },
    {
        key: 'live-yes',
        name: 'Live YES',
        icon: <Shield className="h-3.5 w-3.5" />,
        description: 'Live bank guarantees from YES Bank',
    },
    {
        key: 'live-au',
        name: 'Live AU',
        icon: <Shield className="h-3.5 w-3.5" />,
        description: 'Live bank guarantees from AU Bank',
    },
    {
        key: 'cancelled',
        name: 'Cancelled',
        icon: <XCircle className="h-3.5 w-3.5" />,
        description: 'Cancelled bank guarantees',
    },
    {
        key: 'rejected',
        name: 'Rejected',
        icon: <XCircle className="h-3.5 w-3.5" />,
        description: 'Rejected bank guarantees',
    }
];

const compareDates = (dateA: Date | string | null, dateB: Date | string | null): number => {
    if (!dateA && !dateB) return 0;
    if (!dateA) return 1;
    if (!dateB) return -1;
    return new Date(dateA).getTime() - new Date(dateB).getTime();
};

const NEW_REQUEST_HIDDEN_COLUMNS = new Set([
    'bgDate',
    'bgNo',
    'bgClaimExpiryDate',
    'bgChargesPaid',
    'bgChargesCalculated',
]);

const getStatusVariant = (status: string | null): string => {
    if (!status) return 'secondary';
    const statusLower = status.toLowerCase();
    if (
        statusLower.includes('format accepted')
        || statusLower.includes('created')
        || statusLower.includes('sfms submitted')
        || statusLower.includes('fdr released')
        || statusLower.includes('live')
        || statusLower.includes('active')
    ) {
        return 'default';
    }
    if (
        statusLower.includes('cancelled')
        || statusLower.includes('rejected')
        || statusLower.includes('expired')
    ) {
        return 'destructive';
    }
    return 'secondary';
};

const BankGuaranteeListPage = () => {
    const {
        activeTab, setActiveTab,
        search, setSearch,
        debouncedSearch,
        pagination, setPagination,
        sortModel,
        handleSortChanged,
        handlePageSizeChange,
    } = usePersistentTableState({
        storageKey: 'bank-guarantees-v3',
        defaultTab: 'new-requests' as BankGuaranteeDashboardTab,
    });
    const navigate = useNavigate();

    const flattenFormData = (data: Record<string, any>): Record<string, any> => {
        const out: Record<string, any> = {};
        if (data.bgNo) out['BG No'] = data.bgNo;
        if (data.bgDate) out['BG Date'] = new Date(data.bgDate).toLocaleDateString('en-GB');
        if (data.bgPurpose) out['BG Purpose'] = data.bgPurpose;
        if (data.bgNeeds) out['BG Needs'] = data.bgNeeds;
        if (data.bankName) out['Bank'] = data.bankName;
        if (data.issueDate) out['Issue Date'] = new Date(data.issueDate).toLocaleDateString('en-GB');
        if (data.expiryDate) out['Expiry Date'] = new Date(data.expiryDate).toLocaleDateString('en-GB');
        if (data.payableAt) out['Payable At'] = data.payableAt;
        // NOTE: "BG in Favour of" is intentionally not emitted here. It would
        // duplicate the 'BG in Favour of' column that mapRow already produces.
        return out;
    };

    const { exportTab, setExportTab, exporting, handleExport, exportOptions } = useBiExport({
        getAllFn: (params) => bankGuaranteesService.getAll(params),
        getExportDataFn: (params) => bankGuaranteesService.getExportData(params),
        tabsConfig: TABS_CONFIG,
        pendingTabKey: 'new-requests',
        tabsWithForm: ['live-pnb', 'live-bg-limit', 'live-sbi', 'live-yes', 'live-au', 'cancelled', 'rejected'],
        filenamePrefix: 'bank-guarantees',
        flattenFormData,
        mapPendingRow: (r: any) => ({
            'Project Name': r.projectLabel || r.projectName || '',
            'Tender No': r.projectNo || '',
            'BG No': r.bgNo || '',
            'Beneficiary Name': r.beneficiaryName || r.favouring || '',
            'Amount': r.amount || '',
            'BG Expiry Date': r.bgExpiryDateCoalesced ? new Date(r.bgExpiryDateCoalesced).toLocaleDateString('en-GB') : '',
            'FDR No': r.fdrNo || '',
            'FDR Value': r.fdrValue || '',
            'Tender Status': r.tenderStatus || '',
            'Expiry Status': r.expiryStatus || '',
            'BG Status': r.bgStatus || '',
        }),
        mapRow: (r: any, isAllTab: boolean) => {
            const base: Record<string, any> = {
                'Project Name': r.projectLabel || r.projectName || r.tenderName || '',
                'Tender No': r.projectNo || r.tenderNo || '',
                'BG Creation Date': r.bgDate ? new Date(r.bgDate).toLocaleDateString('en-GB') : '',
                'BG No': r.bgNo || '',
                'Beneficiary Name': r.beneficiaryName || r.favouring || '',
                'Amount': r.amount || '',
                'BG Expiry Date': r.bgExpiryDateCoalesced ? new Date(r.bgExpiryDateCoalesced).toLocaleDateString('en-GB') : '',
                'BG Claim Period Expiry Date': r.bgClaimExpiryDate ? new Date(r.bgClaimExpiryDate).toLocaleDateString('en-GB') : '',
                'BG Charges paid': r.bgChargesPaid || '',
                'BG Charges Calculated': r.bgChargesCalculated || '',
                'FDR No': r.fdrNo || '',
                'FDR Value': r.fdrValue || '',
                'Tender Status': r.tenderStatus || '',
                'Expiry Status': r.expiryStatus || '',
                'BG Status': r.bgStatus || '',
            };
            if (isAllTab) base['Tab'] = r._tab || '';
            return base;
        },
    });

    const { data: apiResponse, isLoading, error } = useBankGuaranteeDashboard({
        tab: activeTab,
        page: pagination.pageIndex + 1,
        limit: pagination.pageSize,
        sortBy: sortModel[0]?.colId,
        sortOrder: sortModel[0]?.sort,
        search: debouncedSearch || undefined,
    });

    const { data: counts } = useBankGuaranteeDashboardCounts();
    const { data: cardStats } = useBankGuaranteeCardStats();

    const bgData = apiResponse?.data || [];
    const totalRows = apiResponse?.meta?.total || 0;

    const bgActions: ActionItem<BankGuaranteeDashboardRow>[] = useMemo(
        () => [
            {
                label: 'View Details',
                icon: <Eye className="h-4 w-4" />,
                onClick: (row: BankGuaranteeDashboardRow) => navigate(paths.bi.bankGuaranteeView(row.requestId)),
            },
            {
                label: 'Action Form',
                icon: <FileText className="h-4 w-4" />,
                visible: (row: BankGuaranteeDashboardRow) => !row.isOldEntry,
                onClick: (row: BankGuaranteeDashboardRow) => navigate(paths.bi.bankGuaranteeAction(row.id)),
            },
            {
                label: 'Edit',
                icon: <Edit className="h-4 w-4" />,
                onClick: (row: BankGuaranteeDashboardRow) => navigate(paths.bi.bankGuaranteeEdit(row.requestId)),
            },
            {
                label: 'Meeting Remarks',
                icon: <MessageSquare className="h-4 w-4" />,
                onClick: (row: BankGuaranteeDashboardRow) => navigate(paths.bi.bankGuaranteeMeetingRemarks(row.requestId)),
            }
        ],
        [navigate]
    );

    const colDefs = useMemo<ColDef<BankGuaranteeDashboardRow>[]>(
        () => {
            const columns: ColDef<BankGuaranteeDashboardRow>[] = [
            {
                field: 'bgDate',
                headerName: 'BG Creation Date',
                width: 140,
                colId: 'bgDate',
                sortable: true,
                valueFormatter: (params) => params.value ? formatDate(params.value) : '—',
                comparator: compareDates,
            },
            {
                field: 'bgNo',
                headerName: 'BG No.',
                width: 130,
                colId: 'bgNo',
                valueGetter: (params) => params.data?.bgNo || '—',
                sortable: true,
                filter: true,
            },
            {
                field: 'beneficiaryName',
                headerName: 'Beneficiary Name',
                width: 180,
                maxWidth: 180,
                colId: 'beneficiaryName',
                valueGetter: (params) => params.data?.beneficiaryName || '—',
                sortable: true,
                filter: true,
            },
            {
                field: 'projectLabel',
                headerName: 'Project Name',
                width: 220,
                maxWidth: 220,
                colId: 'projectLabel',
                sortable: true,
                filter: true,
                valueGetter: (params) => params.data?.projectLabel || params.data?.tenderName || '—',
                cellRenderer: (params: any) => {
                    const tenderNo = params.data?.tenderNo;
                    const hasTenderNo = Boolean(tenderNo && (tenderNo as string).trim() && (tenderNo as string).trim().toUpperCase() !== 'NA');
                    return (
                        <div className="flex flex-col gap-0.5">
                            <p className="text-xs">{params.value}</p>
                            {hasTenderNo && (
                                <p className="text-xs text-[10px] text-muted-foreground truncate">{tenderNo}</p>
                            )}
                        </div>
                    );
                },
            },
            {
                field: 'amount',
                headerName: 'Amount',
                width: 110,
                colId: 'amount',
                sortable: true,
                valueFormatter: (params) => params.value ? formatINR(params.value) : '—',
            },
            {
                field: 'bgExpiryDateCoalesced',
                headerName: activeTab === 'new-requests' ? 'BG Expiry' : 'BG Expiry Date',
                width: 130,
                colId: 'bgExpiryDateCoalesced',
                sortable: true,
                valueFormatter: (params) => params.value ? formatDate(params.value) : '—',
                comparator: compareDates,
            },
            {
                field: 'bgClaimExpiryDate',
                headerName: 'BG Claim Period Expiry Date',
                width: 200,
                colId: 'bgClaimExpiryDate',
                sortable: true,
                valueFormatter: (params) => params.value ? formatDate(params.value) : '—',
                comparator: compareDates,
            },
            {
                field: 'bgChargesPaid',
                headerName: 'BG Charges paid',
                width: 120,
                colId: 'bgChargesPaid',
                sortable: true,
                valueFormatter: (params) => params.value ? formatINR(params.value) : '—',
            },
            {
                field: 'bgChargesCalculated',
                headerName: 'BG Charges Calculated',
                width: 150,
                colId: 'bgChargesCalculated',
                sortable: true,
                valueFormatter: (params) => params.value ? formatINR(params.value) : '—',
            },
            {
                field: 'fdrNo',
                headerName: activeTab === 'new-requests' ? 'FDR No.' : 'FDR No. Linked to the BG',
                width: 200,
                colId: 'fdrNo',
                valueGetter: (params) => params.data?.fdrNo || '—',
                sortable: true,
                filter: true,
            },
            {
                field: 'fdrValue',
                headerName: 'FDR Value',
                width: 100,
                colId: 'fdrValue',
                sortable: true,
                valueFormatter: (params) => params.value ? formatINR(params.value) : '—',
            },
            {
                field: 'tenderStatus',
                headerName: 'Tender Status',
                width: 140,
                colId: 'tenderStatus',
                valueGetter: (params) => params.data?.tenderStatus || '—',
                sortable: true,
                filter: true,
            },
            {
                headerName: 'Expiry Status',
                width: 120,
                colId: 'expiryStatus',
                sortable: true,
                valueGetter: (params) => {
                    return params.data?.expiryStatus || '—';
                },
                cellRenderer: (params: any) => {
                    const status = params.value;
                    if (!status || status === '—') return '—';
                    const variant = status === 'Valid' ? 'default' : status === 'Claim Period' ? 'secondary' : 'destructive';
                    return <Badge variant={variant as any}>{status}</Badge>;
                },
            },
            {
                field: 'bgStatus',
                headerName: 'BG Status',
                width: 150,
                colId: 'bgStatus',
                sortable: true,
                filter: true,
                cellRenderer: (params: any) => {
                    const status = params.value;
                    if (!status) return '—';
                    return <Badge variant={getStatusVariant(status) as any}>{status}</Badge>;
                },
            },
            {
                headerName: 'Timer',
                width: 120,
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
                cellRenderer: createActionColumnRenderer(bgActions),
                sortable: false,
                pinned: 'right',
                width: 57,
            },
            ];

            if (activeTab === 'new-requests') {
                return columns.filter((column) => !NEW_REQUEST_HIDDEN_COLUMNS.has(String(column.colId)));
            }

            return columns;
        },
        [bgActions, activeTab]
    );

    const tabsWithData = useMemo(() => {
        return TABS_CONFIG.map((tab) => {
            let count = 0;
            if (counts) {
                count = counts[tab.key] ?? 0;
            }
            return {
                ...tab,
                count,
            };
        });
    }, [counts]);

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
                    <CardTitle>Bank Guarantees Dashboard</CardTitle>
                </CardHeader>
                <CardContent className="p-6">
                    <Alert variant="destructive">
                        <AlertCircle className="h-4 w-4" />
                        <AlertDescription>
                            Failed to load bank guarantees. Please try again later.
                        </AlertDescription>
                    </Alert>
                </CardContent>
            </Card>
        );
    }

    return (
        <>
            {/* Bank Statistics Cards */}
            {cardStats && (
                <BankStatsCards cardStats={cardStats as BankGuaranteeCardStats} />
            )}

            <Card>
                <CardHeader>
                    <div className="flex items-center justify-between">
                        <div>
                            <CardTitle>Bank Guarantees Dashboard</CardTitle>
                            <CardDescription className="mt-2">
                                Track and manage bank guarantees for tenders.
                            </CardDescription>
                        </div>
                        <CardAction>
                            <div className="flex items-center gap-2">
                                <ExportExcelDropdown
                                    exportOptions={exportOptions}
                                    exportTab={exportTab}
                                    setExportTab={setExportTab}
                                    exporting={exporting}
                                    handleExport={handleExport}
                                />
                                <Button variant="outline" onClick={() => navigate(paths.bi.bankGuaranteeOldEntry())}>
                                    <History className="w-4 h-4" />
                                    Add Old BG
                                </Button>
                                <Button variant="outline" onClick={() => navigate(paths.bi.bankGuaranteeCreate())}>
                                    <Plus className="w-4 h-4" />
                                    Add BG
                                </Button>
                            </div>
                        </CardAction>
                    </div>
                </CardHeader>
                <CardContent className="px-0">
                    <Tabs
                        value={activeTab}
                        onValueChange={(value) => setActiveTab(value as BankGuaranteeDashboardTab)}
                    >
                        <TabsList className="m-auto mb-4 h-auto flex-wrap gap-0.5 p-1">
                            {tabsWithData.map((tab) => (
                                <TabsTrigger
                                    key={tab.key}
                                    value={tab.key}
                                    className="data-[state=active]:shadow-md flex items-center gap-1 px-2.5 py-1 text-xs"
                                >
                                    {tab.icon}
                                    <span className="font-semibold text-xs">{tab.name}</span>
                                    {tab.count > 0 && (
                                        <Badge variant="secondary" className="ml-0.5 px-1.5 py-0 text-[10px] leading-4">
                                            {tab.count}
                                        </Badge>
                                    )}
                                </TabsTrigger>
                            ))}
                        </TabsList>

                        {/* Search Row: Quick Filters, Search Bar */}
                        <div className="flex items-center gap-4 px-6 pb-4">
                            {/* Quick Filters (Left) - Optional, can be added per page */}

                            {/* Search Bar (Center) - Flex grow */}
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
                                        {(!bgData || bgData.length === 0) ? (
                                            <div className="flex flex-col items-center justify-center h-64 text-muted-foreground">
                                                <FileX2 className="h-12 w-12 mb-4" />
                                                <p className="text-lg font-medium">No {tab.name.toLowerCase()} bank guarantees</p>
                                                <p className="text-sm mt-2">
                                                    {tab.description}
                                                </p>
                                            </div>
                                        ) : (
                                            <DataTable
                                                data={bgData}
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
                                                    overlayNoRowsTemplate: '<span style="padding: 10px; text-align: center;">No bank guarantees found</span>',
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
        </>
    );
};

export default BankGuaranteeListPage;
