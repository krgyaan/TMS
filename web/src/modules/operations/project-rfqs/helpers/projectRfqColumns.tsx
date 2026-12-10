import type { ColDef } from 'ag-grid-community';
import { dateCol } from '@/components/data-grid';
import { createActionColumnRenderer } from '@/components/data-grid/renderers/ActionColumnRenderer';
import type { ActionItem } from '@/components/ui/ActionMenu';
import { Badge } from '@/components/ui/badge';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import type { ProjectRfqListRow, ProjectRfqStatus } from './projectRfqListRow';

const STATUS_LABEL: Record<ProjectRfqStatus, string> = {
    awaiting: 'Awaiting',
    responded: 'Responded',
    overdue: 'Overdue',
};

const STATUS_VARIANT: Record<ProjectRfqStatus, 'secondary' | 'success' | 'destructive'> = {
    awaiting: 'secondary',
    responded: 'success',
    overdue: 'destructive',
};

interface BuildProjectRfqColumnsOptions {
    actions: ActionItem<ProjectRfqListRow>[];
    /** Hide the Project column on the dashboard, where the page is already the project. */
    showProject?: boolean;
    /** Global list: project cell opens the project's RFQ page. */
    onProjectClick?: (row: ProjectRfqListRow) => void;
    /** Dashboard renders client-side, so every column can toggle visibility of filters freely. */
    defaultSortable?: boolean;
}

/**
 * Column set for Operations RFQs, mirroring the Tendering RFQ list:
 * project/tender details, sender, due date, batch/total RFQs, responses,
 * vendor, status and row actions. Ops RFQs have no timer, so that column
 * is intentionally absent.
 */
export function buildProjectRfqColumns({
    actions,
    showProject = true,
    defaultSortable = true,
}: BuildProjectRfqColumnsOptions): ColDef<ProjectRfqListRow>[] {
    const columns: ColDef<ProjectRfqListRow>[] = [];

    if (showProject) {
        columns.push({
            headerName: 'Project Details',
            colId: 'projectName',
            field: 'projectName',
            minWidth: 240,
            width: 250,
            sortable: defaultSortable,
            filter: true,
            valueGetter: params => params.data?.projectName ?? '—',
            cellRenderer: (params: { data?: ProjectRfqListRow }) => {
                const row = params.data;
                if (!row) return null;

                return <span className="text-xs">{row.projectName || '—'}</span>;
            },
        });
    }

    columns.push(
        {
            headerName: 'Requirements',
            colId: 'requirement',
            field: 'requirement',
            minWidth: 240,
            flex: 1,
            sortable: false,
            filter: true,
            valueGetter: params => params.data?.requirement || '—',
            cellRenderer: (params: { data?: ProjectRfqListRow; value?: string }) => {
                const itemCount = params.data?.itemCount ?? 0;
                return (
                    <span className="text-xs truncate" title={params.value ?? ''}>
                        {params.value || '—'} ({itemCount} {itemCount === 1 ? 'item' : 'items'})
                    </span>
                );
            },
        },
        {
            headerName: 'Sent By',
            colId: 'createdByName',
            field: 'createdByName',
            width: 150,
            sortable: defaultSortable,
            filter: true,
            valueGetter: params => params.data?.createdByName || '—',
        },
        dateCol<ProjectRfqListRow>('dueDate', { includeTime: true }, {
            headerName: 'Due Date',
            colId: 'dueDate',
            width: 150,
            sortable: defaultSortable,
        }),
        {
            headerName: 'Batch',
            colId: 'batchNo',
            field: 'batchNo',
            width: 110,
            sortable: defaultSortable,
            filter: true,
            cellRenderer: (params: { data?: ProjectRfqListRow }) =>
                params.data?.batchNo ? (
                    <Badge variant="outline">Batch #{params.data.batchNo}</Badge>
                ) : (
                    '—'
                ),
        },
        {
            headerName: 'Resp Recorded',
            colId: 'responseCount',
            field: 'responseCount',
            width: 130,
            sortable: defaultSortable,
            filter: true,
            cellRenderer: (params: { data?: ProjectRfqListRow }) => {
                const count = params.data?.responseCount ?? 0;
                return (
                    <Badge variant={count > 0 ? 'success' : 'secondary'}>
                        {count} Responses
                    </Badge>
                );
            },
        },
        {
            headerName: 'Vendor',
            colId: 'vendor',
            width: 220,
            sortable: false,
            filter: true,
            valueGetter: params => (params.data?.vendorNames ?? []).join(', ') || '—',
            cellRenderer: (params: { data?: ProjectRfqListRow }) => {
                const names = params.data?.vendorNames ?? [];
                if (names.length === 0) return '—';

                return (
                    <TooltipProvider>
                        <Tooltip>
                            <TooltipTrigger asChild>
                                <Badge variant="secondary" className="cursor-default">
                                    {names.length} {names.length === 1 ? 'vendor' : 'vendors'}
                                </Badge>
                            </TooltipTrigger>
                            <TooltipContent>
                                <ul className="list-disc list-inside font-medium text-xs py-1">
                                    {names.map((name, idx) => (
                                        <li key={`${name}-${idx}`}>{name}</li>
                                    ))}
                                </ul>
                            </TooltipContent>
                        </Tooltip>
                    </TooltipProvider>
                );
            },
        },
        {
            headerName: 'RFQ Status',
            colId: 'status',
            field: 'status',
            width: 140,
            sortable: false,
            filter: true,
            cellRenderer: (params: { data?: ProjectRfqListRow }) => {
                const status = params.data?.status;
                if (!status) return '—';
                return <Badge variant={STATUS_VARIANT[status]}>{STATUS_LABEL[status]}</Badge>;
            },
        },
        {
            headerName: '',
            colId: 'actions',
            filter: false,
            sortable: false,
            cellRenderer: createActionColumnRenderer<ProjectRfqListRow>(actions),
            pinned: 'right',
            width: 57,
        },
    );

    return columns;
}
