import { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import type { ColDef } from 'ag-grid-community';
import { ClipboardList, Eye, FileX2, Pencil, Search } from 'lucide-react';

import { paths } from '@/app/routes/paths';
import type { ActionItem } from '@/components/ui/ActionMenu';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import DataTable from '@/components/ui/data-table';
import { Input } from '@/components/ui/input';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useAuth } from '@/contexts/AuthContext';
import { useProjectRfqsDashboard, useProjectRfqsDashboardCounts } from '@/hooks/api/useProjectRfqs';
import { usePersistentTableState } from '@/hooks/usePersistentTableState';
import { buildProjectRfqColumns } from '@/modules/operations/project-rfqs/helpers/projectRfqColumns';
import { fromDashboardRow, type ProjectRfqListRow } from '@/modules/operations/project-rfqs/helpers/projectRfqListRow';
import type { ProjectRfqTab } from '@/modules/tendering/rfqs/helpers/rfq.types';

export default function ProjectRfqListPage() {
    const navigate = useNavigate();
    const { hasPermission } = useAuth();
    const canUpdate = hasPermission('ops.rfqs', 'update');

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
        sortModel,
    } = usePersistentTableState<ProjectRfqTab>({
        storageKey: 'project-rfqs',
        defaultTab: 'all',
    });

    const { data: apiResponse, isLoading, isPlaceholderData, error } = useProjectRfqsDashboard({
        tab: activeTab,
        page: pagination.pageIndex + 1,
        limit: pagination.pageSize,
        sortBy: sortModel[0]?.colId,
        sortOrder: sortModel[0]?.sort,
        search: debouncedSearch || undefined,
    });

    const loading = isLoading || isPlaceholderData;
    const { data: counts } = useProjectRfqsDashboardCounts();

    const rows = useMemo<ProjectRfqListRow[]>(
        () => (apiResponse?.data ?? []).map(fromDashboardRow),
        [apiResponse],
    );
    const totalRows = apiResponse?.meta?.total ?? 0;

    const rowActions = useMemo<ActionItem<ProjectRfqListRow>[]>(
        () => [
            {
                label: 'View Project RFQs',
                onClick: (row) => navigate(paths.operations.projectRfqView(row.projectId)),
                icon: <Eye className="h-4 w-4" />,
            },
            {
                label: 'Record Response',
                onClick: (row) => navigate(paths.operations.projectRfqResponse(row.rfqId)),
                icon: <ClipboardList className="h-4 w-4" />,
            },
            {
                label: 'Edit',
                onClick: (row) => navigate(paths.operations.projectRfqEdit(row.rfqId)),
                icon: <Pencil className="h-4 w-4" />,
                visible: () => canUpdate,
            },
        ],
        [navigate, canUpdate],
    );

    const tabsConfig = useMemo(
        () => [
            { key: 'all' as const, name: 'All', count: counts?.all ?? 0 },
            { key: 'awaiting' as const, name: 'Awaiting', count: counts?.awaiting ?? 0 },
            { key: 'responded' as const, name: 'Responded', count: counts?.responded ?? 0 },
            { key: 'overdue' as const, name: 'Overdue', count: counts?.overdue ?? 0 },
        ],
        [counts],
    );

    const colDefs = useMemo<ColDef<ProjectRfqListRow>[]>(
        () =>
            buildProjectRfqColumns({
                actions: rowActions,
                onProjectClick: (row) => navigate(paths.operations.projectRfqView(row.projectId)),
            }),
        [rowActions, navigate],
    );

    if (error) {
        return (
            <Card>
                <CardHeader>
                    <CardTitle>Project RFQs</CardTitle>
                </CardHeader>
                <CardContent className="p-6">
                    <Alert variant="destructive">
                        <AlertDescription>Failed to load project RFQs. Please try again later.</AlertDescription>
                    </Alert>
                </CardContent>
            </Card>
        );
    }

    return (
        <Card>
            <CardHeader>
                <CardTitle>Project RFQs</CardTitle>
                <CardDescription className="mt-2">
                    RFQs raised by the Operation Team across all projects. Tendering RFQs are tracked separately under Tendering.
                </CardDescription>
            </CardHeader>
            <CardContent className="px-0">
                <Tabs value={activeTab} onValueChange={(value) => setActiveTab(value as ProjectRfqTab)}>
                    <TabsList className="m-auto mb-4 flex flex-wrap justify-center h-auto">
                        {tabsConfig.map((tab) => (
                            <TabsTrigger
                                key={tab.key}
                                value={tab.key}
                                className="data-[state=active]:shadow-md flex items-center gap-1"
                            >
                                <span className="font-semibold text-sm">{tab.name}</span>
                                <Badge variant="secondary" className="text-xs">
                                    {tab.count}
                                </Badge>
                            </TabsTrigger>
                        ))}
                    </TabsList>

                    <div className="flex items-center gap-4 px-6 pb-4">
                        <div className="flex-1 flex justify-end">
                            <div className="relative">
                                <Search className="absolute left-2 top-1/2 transform -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                                <Input
                                    type="text"
                                    placeholder="Search project, code or team..."
                                    value={search}
                                    onChange={(e) => setSearch(e.target.value)}
                                    className="pl-8 w-72"
                                />
                            </div>
                        </div>
                    </div>

                    {tabsConfig.map((tab) => (
                        <TabsContent
                            key={tab.key}
                            value={tab.key}
                            className="px-0 m-0 data-[state=inactive]:hidden"
                        >
                            {activeTab === tab.key && (
                                <>
                                    {!loading && rows.length === 0 ? (
                                        <div className="flex flex-col items-center justify-center h-64 text-muted-foreground">
                                            <FileX2 className="h-12 w-12 mb-4" />
                                            <p className="text-lg font-medium">No {tab.key === 'all' ? '' : tab.name.toLowerCase()} project RFQs</p>
                                            <p className="text-sm mt-2">RFQs sent by the Operation Team will appear here.</p>
                                        </div>
                                    ) : (
                                        <DataTable
                                            data={rows}
                                            columnDefs={colDefs as ColDef<any>[]}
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
                                                overlayNoRowsTemplate: '<span style="padding: 10px; text-align: center;">No project RFQs found</span>',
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
}
