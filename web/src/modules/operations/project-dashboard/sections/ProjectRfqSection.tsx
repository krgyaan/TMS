import { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import type { ColDef } from 'ag-grid-community';
import { ClipboardList, Pencil, Plus } from 'lucide-react';

import { paths } from '@/app/routes/paths';
import type { ActionItem } from '@/components/ui/ActionMenu';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import DataTable from '@/components/ui/data-table';
import { useAuth } from '@/contexts/AuthContext';
import { useProjectRfqs } from '@/hooks/api/useProjectRfqs';
import { buildProjectRfqColumns } from '@/modules/operations/project-rfqs/helpers/projectRfqColumns';
import { fromRfq, type ProjectRfqListRow } from '@/modules/operations/project-rfqs/helpers/projectRfqListRow';
import { compareRfqBatchOrder } from '@/modules/tendering/rfqs/helpers/rfqBatch';
import { isBlockingOverviewError } from '@/modules/operations/project-dashboard/helpers/overviewDisplay';
import {
    WorkspaceSectionEmpty,
    WorkspaceSectionHeader,
    WorkspaceSectionLoading,
    WorkspaceSectionQueryFallback,
    WorkspaceStaleAlert,
} from '@/modules/operations/project-dashboard/workspace/WorkspaceSectionState';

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
    const { data: rfqs, isLoading, isError, error, refetch } = useProjectRfqs(canRead ? projectId : null);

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

    if (isLoading) {
        return <WorkspaceSectionLoading rows={4} />;
    }

    if (isError && (!rfqs || isBlockingOverviewError(error))) {
        return (
            <WorkspaceSectionQueryFallback
                title="RFQs"
                description="Requests sent to vendors for this project"
                error={error}
                onRetry={() => void refetch()}
            />
        );
    }

    return (
        <Card>
            <CardHeader className="pb-4">
                <WorkspaceSectionHeader
                    title="RFQs"
                    description={`${rows.length} RFQ${rows.length !== 1 ? "s" : ""} sent to vendors for this project`}
                    actions={
                        canCreate ? (
                            <Button
                                size="sm"
                                onClick={() =>
                                    navigate(
                                        paths.operations.projectRfqCreate(
                                            projectId,
                                        ),
                                    )
                                }
                            >
                                <Plus className="mr-1.5 h-4 w-4" />
                                Send RFQ
                            </Button>
                        ) : undefined
                    }
                />
            </CardHeader>
            <CardContent className="space-y-4 pt-0">
                {isError && (
                    <WorkspaceStaleAlert onRetry={() => void refetch()} />
                )}
                {rows.length > 0 ? (
                    <DataTable
                        data={rows}
                        columnDefs={columns as ColDef<any>[]}
                        gridOptions={{
                            pagination: true,
                            paginationPageSize: 10,
                            domLayout: 'autoHeight',
                            overlayNoRowsTemplate:
                                '<span style="padding: 10px; text-align: center;">No RFQ matches the current filters</span>',
                        }}
                    />
                ) : (
                    <WorkspaceSectionEmpty
                        title="No RFQs sent"
                        description="No RFQs have been sent to vendors for this project yet."
                    />
                )}
            </CardContent>
        </Card>
    );
}
