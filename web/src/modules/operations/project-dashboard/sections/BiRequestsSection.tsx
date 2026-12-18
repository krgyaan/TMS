import { paths } from "@/app/routes/paths";
import { createActionColumnRenderer } from "@/components/data-grid/renderers/ActionColumnRenderer";
import type { ActionItem } from "@/components/ui/ActionMenu";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import DataTable from "@/components/ui/data-table";
import { useProjectBiRequests } from "@/hooks/api/usePaymentRequests";
import { useAuth } from "@/contexts/AuthContext";
import { isAdminOrAbove } from "@/types/auth.types";
import { formatINR } from "@/hooks/useINRFormatter";
import type { ColDef, ValueFormatterParams } from "ag-grid-community";
import { ChevronDown, Eye, Plus, ShieldCheck } from "lucide-react";
import React, { useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { isBlockingOverviewError } from "@/modules/operations/project-dashboard/helpers/overviewDisplay";
import {
    WorkspaceSectionEmpty,
    WorkspaceSectionHeader,
    WorkspaceSectionLoading,
    WorkspaceSectionQueryFallback,
    WorkspaceStaleAlert,
} from "@/modules/operations/project-dashboard/workspace/WorkspaceSectionState";
import {
    formatInstrumentStatus,
    formatStatusLabel,
    pickInstrument,
    shortDocNumber,
    type BiRequestRow,
} from "@/modules/operations/bi-requests/helpers/biRequestStatus";

interface BiRequestsSectionProps {
    projectId: number | null;
}

export const BiRequestsSection: React.FC<BiRequestsSectionProps> = ({ projectId }) => {
    const navigate = useNavigate();
    const { user } = useAuth();
    const canApproveBg = isAdminOrAbove(user?.role?.name) || user?.role?.name === "Team Leader";
    const { data, isLoading, isError, error, refetch } = useProjectBiRequests(projectId ?? 0);

    const requests = useMemo<BiRequestRow[]>(
        () => (data?.requests ?? []) as BiRequestRow[],
        [data],
    );

    const actions = useMemo<ActionItem<BiRequestRow>[]>(() => [
        {
            label: "View Details",
            icon: <Eye className="h-4 w-4" />,
            onClick: (row) => navigate(paths.operations.biRequestView(projectId!, row.id)),
        },
        {
            label: "Approval",
            icon: <ShieldCheck className="h-4 w-4" />,
            visible: (row) => canApproveBg && pickInstrument(row)?.instrumentType === "BG",
            onClick: (row) => {
                const instrument = pickInstrument(row);
                if (instrument) {
                    navigate(paths.bi.bankGuaranteeApproval(instrument.id));
                }
            },
        },
    ], [navigate, projectId, canApproveBg]);

    const columns = useMemo<ColDef<BiRequestRow>[]>(() => [
        {
            colId: "tenderNo",
            headerName: "Reference No.",
            sortable: true,
            filter: true,
            flex: 1,
            minWidth: 160,
            valueGetter: (p) => {
                const row = p.data;
                if (!row) return "-";
                const instrument = pickInstrument(row);
                if (instrument?.instrumentType === "Cheque") {
                    return shortDocNumber(instrument.poNumber || instrument.woNumber) || row.tenderNo || "-";
                }
                return row.tenderNo || "-";
            },
        },
        {
            field: "projectName",
            headerName: "Project / Work",
            sortable: true,
            filter: true,
            flex: 1,
            minWidth: 160,
            valueFormatter: (p: ValueFormatterParams<BiRequestRow>) => p.value || "-",
        },
        {
            headerName: "Instrument",
            sortable: false,
            filter: false,
            width: 130,
            valueGetter: (p) => pickInstrument(p.data)?.instrumentType || "-",
        },
        {
            field: "purpose",
            headerName: "Purpose",
            sortable: true,
            filter: true,
            width: 150,
            valueFormatter: (p: ValueFormatterParams<BiRequestRow>) => p.value || "-",
        },
        {
            field: "amountRequired",
            headerName: "Amount",
            sortable: true,
            width: 140,
            valueFormatter: (p: ValueFormatterParams<BiRequestRow>) => formatINR(Number(p.value || 0)),
        },
        {
            headerName: "Status",
            sortable: true,
            filter: true,
            width: 150,
            valueGetter: (p) => {
                const instrument = pickInstrument(p.data);
                return instrument
                    ? formatInstrumentStatus(instrument)
                    : formatStatusLabel(p.data?.status);
            },
        },
        {
            field: "createdAt",
            headerName: "Request Date",
            sortable: true,
            width: 140,
            valueFormatter: (p: ValueFormatterParams<BiRequestRow>) =>
                p.value ? new Date(p.value).toLocaleDateString() : "-",
        },
        {
            headerName: "Actions",
            filter: false,
            sortable: false,
            cellRenderer: createActionColumnRenderer<BiRequestRow>(actions),
            width: 80,
            pinned: "right" as "right" | "left",
        },
    ], [actions]);

    if (!projectId) return null;

    if (isLoading) {
        return <WorkspaceSectionLoading rows={4} />;
    }

    if (isError && (!data || isBlockingOverviewError(error))) {
        return (
            <WorkspaceSectionQueryFallback
                title="BI Requests"
                description="Bank instruments requested for this project"
                error={error}
                onRetry={() => void refetch()}
            />
        );
    }

    return (
        <Card>
            <CardHeader className="pb-4">
                <WorkspaceSectionHeader
                    title="BI Requests"
                    description={`${requests.length} request${requests.length !== 1 ? "s" : ""} found`}
                    actions={
                        <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                                <Button size="sm" variant="default">
                                    <Plus className="mr-1.5 h-4 w-4" />
                                    Request BI
                                    <ChevronDown className="ml-1.5 h-4 w-4" />
                                </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                                <DropdownMenuItem
                                    className="cursor-pointer"
                                    onClick={() =>
                                        navigate(
                                            paths.operations.biRequestBgCreate(
                                                projectId,
                                            ),
                                        )
                                    }
                                >
                                    Bank Guarantee
                                </DropdownMenuItem>
                                <DropdownMenuItem
                                    className="cursor-pointer"
                                    onClick={() =>
                                        navigate(
                                            paths.operations.biRequestFdrCreate(
                                                projectId,
                                            ),
                                        )
                                    }
                                >
                                    FDR
                                </DropdownMenuItem>
                                <DropdownMenuItem
                                    className="cursor-pointer"
                                    onClick={() =>
                                        navigate(
                                            paths.operations.biRequestDdCreate(
                                                projectId,
                                            ),
                                        )
                                    }
                                >
                                    Demand Draft
                                </DropdownMenuItem>
                            </DropdownMenuContent>
                        </DropdownMenu>
                    }
                />
            </CardHeader>
            <CardContent className="space-y-4 pt-0">
                {isError && (
                    <WorkspaceStaleAlert onRetry={() => void refetch()} />
                )}
                {requests.length > 0 ? (
                    <DataTable
                        data={requests}
                        columnDefs={columns}
                        gridOptions={{
                            pagination: true,
                            paginationPageSize: 10,
                            domLayout: "autoHeight",
                        }}
                    />
                ) : (
                    <WorkspaceSectionEmpty
                        title="No BI requests"
                        description="No bank instruments have been requested for this project."
                    />
                )}
            </CardContent>
        </Card>
    );
};
