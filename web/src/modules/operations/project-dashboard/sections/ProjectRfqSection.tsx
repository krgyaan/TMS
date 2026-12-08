import { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import type { ColDef } from 'ag-grid-community';
import { ClipboardList, Pencil, Plus } from 'lucide-react';

import { paths } from '@/app/routes/paths';
import { createActionColumnRenderer } from '@/components/data-grid/renderers/ActionColumnRenderer';
import type { ActionItem } from '@/components/ui/ActionMenu';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import DataTable from '@/components/ui/data-table';
import { Skeleton } from '@/components/ui/skeleton';
import { useAuth } from '@/contexts/AuthContext';
import { useProjectRfqs } from '@/hooks/api/useProjectRfqs';
import { formatDate, formatDateTime } from '@/hooks/useFormatedDate';
import { compareRfqBatchOrder } from '@/modules/tendering/rfqs/helpers/rfqBatch';
import type { Rfq } from '@/modules/tendering/rfqs/helpers/rfq.types';

interface ProjectRfqSectionProps {
    projectId: number | null;
}

/** Row of the dashboard list: the RFQ plus its 1-based batch number. */
type ProjectRfqRow = Rfq & { batchNo: number };

/**
 * Project Dashboard section for Operations RFQs.
 *
 * Renders a compact list of *this project's* RFQs only — Tendering RFQs are
 * excluded at the API level (`rfqs.project_id` filter). The full RFQ detail
 * lives on the dedicated project RFQ page.
 */
export function ProjectRfqSection({ projectId }: ProjectRfqSectionProps) {
    const navigate = useNavigate();
    const { hasPermission } = useAuth();
    const canRead = hasPermission('ops.rfqs', 'read');
    const canCreate = hasPermission('ops.rfqs', 'create');
    const canUpdate = hasPermission('ops.rfqs', 'update');
    const { data: rfqs, isLoading } = useProjectRfqs(canRead ? projectId : null);

    // Batch numbering must match the view page (earliest createdAt, then id).
    const rows = useMemo<ProjectRfqRow[]>(() => {
        const ordered = [...(rfqs ?? [])].sort(compareRfqBatchOrder);
        return ordered.map((rfq, index) => ({ ...rfq, batchNo: index + 1 }));
    }, [rfqs]);

    const actions = useMemo<ActionItem<ProjectRfqRow>[]>(
        () => [
            {
                label: 'Record Response',
                icon: <ClipboardList className="h-4 w-4" />,
                onClick: (row) => navigate(paths.operations.projectRfqResponse(row.id)),
            },
            {
                label: 'Edit RFQ',
                icon: <Pencil className="h-4 w-4" />,
                onClick: (row) => navigate(paths.operations.projectRfqEdit(row.id)),
                visible: () => canUpdate,
            },
        ],
        [navigate, canUpdate],
    );

    const columns = useMemo<ColDef<ProjectRfqRow>[]>(
        () => [
            {
                headerName: 'Batch',
                field: 'batchNo',
                width: 100,
                cellRenderer: (params: { data?: ProjectRfqRow }) => (
                    <Badge variant="outline">Batch #{params.data?.batchNo ?? '—'}</Badge>
                ),
            },
            {
                headerName: 'Requirements',
                field: 'itemName',
                minWidth: 260,
                flex: 1,
                valueGetter: (params) => {
                    const items = params.data?.items ?? [];
                    const summary = items.map((item) => item.requirement).join(', ');
                    return summary || params.data?.itemName || '—';
                },
                cellRenderer: (params: { data?: ProjectRfqRow; value?: string }) => {
                    const itemCount = params.data?.items?.length ?? 0;
                    return (
                        <div className="flex flex-col">
                            <span className="text-xs truncate" title={params.value ?? ''}>
                                {params.value || '—'}
                            </span>
                            <span className="text-[11px] text-muted-foreground">
                                {itemCount} {itemCount === 1 ? 'item' : 'items'}
                            </span>
                        </div>
                    );
                },
            },
            {
                headerName: 'Sent',
                field: 'createdAt',
                width: 140,
                valueFormatter: (params) => (params.value ? formatDate(params.value) : '—'),
            },
            {
                headerName: 'Due Date',
                field: 'dueDate',
                width: 160,
                cellRenderer: (params: { data?: ProjectRfqRow }) => {
                    const row = params.data;
                    if (!row?.dueDate) return <span className="text-muted-foreground">—</span>;
                    const overdue = (row.responseCount ?? 0) === 0 && new Date(row.dueDate).getTime() < Date.now();
                    return (
                        <span className={overdue ? 'text-destructive font-medium' : undefined}>
                            {formatDateTime(row.dueDate)}
                        </span>
                    );
                },
            },
            {
                headerName: 'Responses',
                field: 'responseCount',
                width: 130,
                cellRenderer: (params: { data?: ProjectRfqRow }) => {
                    const count = params.data?.responseCount ?? 0;
                    return (
                        <Badge variant={count > 0 ? 'success' : 'secondary'}>
                            {count} {count === 1 ? 'response' : 'responses'}
                        </Badge>
                    );
                },
            },
            {
                headerName: '',
                filter: false,
                sortable: false,
                cellRenderer: createActionColumnRenderer<ProjectRfqRow>(actions),
                pinned: 'right',
                width: 57,
            },
        ],
        [actions],
    );

    if (!projectId || !canRead) return null;

    return (
        <Card>
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-4">
                <div className="w-full">
                    <div className="flex justify-between items-center gap-2">
                        <CardTitle className="text-base font-semibold">RFQs</CardTitle>
                        <CardAction className="flex items-center gap-2">
                            {canCreate && (
                                <Button size="sm" onClick={() => navigate(paths.operations.projectRfqCreate(projectId))}>
                                    <Plus className="mr-1.5 h-4 w-4" />
                                    Send RFQ
                                </Button>
                            )}
                        </CardAction>
                    </div>
                    <CardDescription>
                        {rows.length} RFQ{rows.length !== 1 ? 's' : ''} sent to vendors for this project
                    </CardDescription>
                </div>
            </CardHeader>
            <CardContent className="pt-0">
                {isLoading ? (
                    <Skeleton className="h-48 w-full rounded-lg" />
                ) : (
                    <DataTable
                        data={rows}
                        columnDefs={columns as ColDef<any>[]}
                        gridOptions={{
                            pagination: true,
                            paginationPageSize: 10,
                            domLayout: 'autoHeight',
                            overlayNoRowsTemplate:
                                '<span style="padding: 10px; text-align: center;">No RFQ has been sent for this project yet</span>',
                        }}
                    />
                )}
            </CardContent>
        </Card>
    );
}
