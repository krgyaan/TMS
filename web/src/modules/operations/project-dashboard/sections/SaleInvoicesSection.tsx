import React, { useMemo } from "react";
import { Plus, Eye } from "lucide-react";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import DataTable from "@/components/ui/data-table";
import type { ActionItem } from "@/components/ui/ActionMenu";
import { useNavigate } from "react-router-dom";
import { paths } from "@/app/routes/paths";
import { useProjectSaleInvoices } from "@/hooks/api/useSaleInvoices";
import { Button } from "@/components/ui/button";
import type { SaleInvoiceRow } from "@/modules/operations/sale-invoices/helpers/saleInvoice.types";
import { buildSaleInvoiceColumns } from "@/modules/operations/sale-invoices/helpers/saleInvoiceColumns";
import { isBlockingOverviewError } from "@/modules/operations/project-dashboard/helpers/overviewDisplay";
import {
    WorkspaceSectionEmpty,
    WorkspaceSectionHeader,
    WorkspaceSectionLoading,
    WorkspaceSectionQueryFallback,
    WorkspaceStaleAlert,
} from "@/modules/operations/project-dashboard/workspace/WorkspaceSectionState";

interface SaleInvoicesSectionProps {
    projectId: number | null;
}

export const SaleInvoicesSection: React.FC<SaleInvoicesSectionProps> = ({
    projectId,
}) => {
    const navigate = useNavigate();
    const { data, isLoading, isError, error, refetch } = useProjectSaleInvoices(projectId!);

    const saleInvoices = data?.saleInvoices ?? [];

    const siActions: ActionItem<SaleInvoiceRow>[] = useMemo(() => [
        {
            label: "View Details",
            icon: <Eye className="h-4 w-4" />,
            onClick: (row) => navigate(paths.operations.viewSaleInvoice(row.id)),
        },
    ], [navigate]);

    const siColumns = useMemo(
        () => buildSaleInvoiceColumns({ actions: siActions, navigate, includeProject: false }),
        [siActions, navigate],
    );

    if (!projectId) return null;

    if (isLoading) {
        return <WorkspaceSectionLoading rows={4} />;
    }

    if (isError && (!data || isBlockingOverviewError(error))) {
        return (
            <WorkspaceSectionQueryFallback
                title="Sale Invoices"
                description="Sale invoices raised for this project"
                error={error}
                onRetry={() => void refetch()}
            />
        );
    }

    return (
        <Card>
            <CardHeader className="pb-4">
                <WorkspaceSectionHeader
                    title="Sale Invoices"
                    description={`${saleInvoices.length} invoice${saleInvoices.length !== 1 ? "s" : ""} found`}
                    actions={
                        <div className="flex items-center gap-2">
                            <Button
                                size="sm"
                                variant="outline"
                                onClick={() =>
                                    navigate(
                                        `${paths.operations.raiseSaleInvoiceForm(projectId)}?draft=1`,
                                    )
                                }
                            >
                                <Plus className="mr-1.5 h-4 w-4" />
                                Create Draft SI
                            </Button>
                            <Button
                                size="sm"
                                variant="default"
                                onClick={() =>
                                    navigate(
                                        paths.operations.raiseSaleInvoiceForm(
                                            projectId,
                                        ),
                                    )
                                }
                            >
                                <Plus className="mr-1.5 h-4 w-4" />
                                Raise Sale Invoice
                            </Button>
                        </div>
                    }
                />
            </CardHeader>
            <CardContent className="space-y-4 pt-0">
                {isError && (
                    <WorkspaceStaleAlert onRetry={() => void refetch()} />
                )}
                {saleInvoices.length > 0 ? (
                    <DataTable
                        data={saleInvoices}
                        columnDefs={siColumns}
                        gridOptions={{
                            pagination: true,
                            paginationPageSize: 10,
                            domLayout: "autoHeight",
                        }}
                    />
                ) : (
                    <WorkspaceSectionEmpty
                        title="No sale invoices"
                        description="No sale invoices have been raised for this project."
                    />
                )}
            </CardContent>
        </Card>
    );
};
