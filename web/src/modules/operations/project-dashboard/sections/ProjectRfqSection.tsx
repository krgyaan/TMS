import { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import type { ColDef } from 'ag-grid-community';
import { ClipboardList, Pencil, Plus } from 'lucide-react';

import { paths } from '@/app/routes/paths';
import type { ActionItem } from '@/components/ui/ActionMenu';
import { Button } from '@/components/ui/button';
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import DataTable from '@/components/ui/data-table';
import { Skeleton } from '@/components/ui/skeleton';
import { useAuth } from '@/contexts/AuthContext';
import { useProjectRfqs } from '@/hooks/api/useProjectRfqs';
import { buildProjectRfqColumns } from '@/modules/operations/project-rfqs/helpers/projectRfqColumns';
import { fromRfq, type ProjectRfqListRow } from '@/modules/operations/project-rfqs/helpers/projectRfqListRow';
import { compareRfqBatchOrder } from '@/modules/tendering/rfqs/helpers/rfqBatch';

interface ProjectRfqSectionProps {
    projectId: number | null;
}

/**
 * Project Dashboard section for Operations RFQs.
 *
 * Renders *this project's* RFQs only — Tendering RFQs are excluded at the API
 * level (`rfqs.project_id` filter). Columns mirror the Tendering RFQ list; the
 * full expandable RFQ detail lives on the project RFQ view page.
 */
export function ProjectRfqSection({ projectId }: ProjectRfqSectionProps) {
    const navigate = useNavigate();
    const { hasPermission } = useAuth();
    const canRead = hasPermission('ops.rfqs', 'read');
    const canCreate = hasPermission('ops.rfqs', 'create');
    const canUpdate = hasPermission('ops.rfqs', 'update');
    const { data: rfqs, isLoading } = useProjectRfqs(canRead ? projectId : null);

    // Batch numbering must match the view page (earliest createdAt, then id).
    const rows = useMemo<ProjectRfqListRow[]>(
        () =>
            [...(rfqs ?? [])]
                .sort(compareRfqBatchOrder)
                .map((rfq, index) => fromRfq(rfq, index + 1)),
        [rfqs],
    );

    const actions = useMemo<ActionItem<ProjectRfqListRow>[]>(
        () => [
            {
                label: 'Record Response',
                icon: <ClipboardList className="h-4 w-4" />,
                onClick: (row) => navigate(paths.operations.projectRfqResponse(row.rfqId)),
            },
            {
                label: 'Edit RFQ',
                icon: <Pencil className="h-4 w-4" />,
                onClick: (row) => navigate(paths.operations.projectRfqEdit(row.rfqId)),
                visible: () => canUpdate,
            },
        ],
        [navigate, canUpdate],
    );

    const columns = useMemo<ColDef<ProjectRfqListRow>[]>(
        () => buildProjectRfqColumns({ actions, showProject: false }),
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
