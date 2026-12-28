import React, { useMemo } from "react";
import { Plus, Eye } from "lucide-react";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import DataTable from "@/components/ui/data-table";
import type { ActionItem } from "@/components/ui/ActionMenu";
import { useNavigate } from "react-router-dom";
import { paths } from "@/app/routes/paths";
import { useProjectDeliveryChallans } from "@/hooks/api/useDeliveryChallans";
import { Button } from "@/components/ui/button";
import type { DeliveryChallanRow } from "@/modules/operations/delivery-challans/helpers/deliveryChallan.types";
import { buildDeliveryChallanColumns } from "@/modules/operations/delivery-challans/helpers/deliveryChallanColumns";
import { isBlockingOverviewError } from "@/modules/operations/project-dashboard/helpers/overviewDisplay";
import {
    WorkspaceSectionEmpty,
    WorkspaceSectionHeader,
    WorkspaceSectionLoading,
    WorkspaceSectionQueryFallback,
    WorkspaceStaleAlert,
} from "@/modules/operations/project-dashboard/workspace/WorkspaceSectionState";

interface DeliveryChallansSectionProps {
    projectId: number | null;
}

export const DeliveryChallansSection: React.FC<DeliveryChallansSectionProps> = ({
    projectId,
}) => {
    const navigate = useNavigate();
    const { data, isLoading, isError, error, refetch } = useProjectDeliveryChallans(projectId!);

    const deliveryChallans = data?.deliveryChallans ?? [];

    const dcActions: ActionItem<DeliveryChallanRow>[] = useMemo(() => [
        {
            label: "View Details",
            icon: <Eye className="h-4 w-4" />,
            onClick: (row) => navigate(paths.operations.viewDeliveryChallan(row.id)),
        },
    ], [navigate]);

    const dcColumns = useMemo(
        () => buildDeliveryChallanColumns({ actions: dcActions, navigate, includeProject: false }),
        [dcActions, navigate],
    );

    if (!projectId) return null;

    if (isLoading) {
        return <WorkspaceSectionLoading rows={4} />;
    }

    if (isError && (!data || isBlockingOverviewError(error))) {
        return (
            <WorkspaceSectionQueryFallback
                title="Delivery Challans"
                description="Delivery challans issued for this project"
                error={error}
                onRetry={() => void refetch()}
            />
        );
    }

    return (
        <Card>
            <CardHeader className="pb-4">
                <WorkspaceSectionHeader
                    title="Delivery Challans"
                    description={`${deliveryChallans.length} challan${deliveryChallans.length !== 1 ? "s" : ""} found`}
                    actions={
                        <Button
                            size="sm"
                            variant="default"
                            onClick={() =>
                                navigate(
                                    paths.operations.raiseDeliveryChallanForm(
                                        projectId,
                                    ),
                                )
                            }
                        >
                            <Plus className="mr-1.5 h-4 w-4" />
                            Raise Delivery Challan
                        </Button>
                    }
                />
            </CardHeader>
            <CardContent className="space-y-4 pt-0">
                {isError && (
                    <WorkspaceStaleAlert onRetry={() => void refetch()} />
                )}
                {deliveryChallans.length > 0 ? (
                    <DataTable
                        data={deliveryChallans}
                        columnDefs={dcColumns}
                        gridOptions={{
                            pagination: true,
                            paginationPageSize: 10,
                            domLayout: "autoHeight",
                        }}
                    />
                ) : (
                    <WorkspaceSectionEmpty
                        title="No delivery challans"
                        description="No delivery challans have been issued for this project."
                    />
                )}
            </CardContent>
        </Card>
    );
};
