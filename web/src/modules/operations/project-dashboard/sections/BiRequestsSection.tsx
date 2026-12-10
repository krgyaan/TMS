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

interface BiInstrumentRow {
    id: number;
    instrumentType: string;
    purpose: string | null;
    amount: string;
    status: string;
    fdrNo?: string | null;
}

interface BiRequestRow {
    id: number;
    tenderNo: string;
    projectName: string | null;
    purpose: string;
    amountRequired: string;
    status: string | null;
    createdAt: string | null;
    instruments: BiInstrumentRow[];
}

interface BiRequestsSectionProps {
    projectId: number | null;
}

const BG_STATUS_LABELS: Record<string, string> = {
    PENDING: "Pending",
    ACCOUNTS_FORM_ACCEPTED: "Format Accepted",
    ACCOUNTS_FORM_REJECTED: "Rejected",
    BG_CREATED: "Created",
    FDR_DETAILS_CAPTURED: "SFMS Submitted",
    FOLLOWUP_INITIATED: "Followup Initiated",
    EXTENSION_REQUESTED: "Extension Request",
    RETURN_VIA_COURIER: "Returned via courier",
    CANCELLATION_REQUESTED: "Cancellation Request",
    BG_CANCELLATION_CONFIRMED: "BG Cancelled",
    FDR_CANCELLED_CONFIRMED: "FDR released",
    RETURNED_VIA_COURIER: "Returned via courier",
    BG_CANCELLED: "BG Cancelled",
    FDR_CANCELLED: "FDR released",
};

const FDR_STATUS_LABELS: Record<string, string> = {
    PENDING: "Pending",
    ACCOUNTS_FORM_REJECTED: "FDR Rejected",
    FOLLOWUP_INITIATED: "Followup Initiated",
    RETURN_VIA_COURIER: "Returned via courier",
    RETURN_VIA_BANK_TRANSFER: "Returned via Bank Transfer",
    SETTLED_WITH_PROJECT: "Settled with Project Account",
    CANCELLATION_REQUESTED: "FDR Cancellation request sent to branch",
    CANCELLED: "FDR Cancelled at Branch",
};

const DD_STATUS_LABELS: Record<string, string> = {
    PENDING: "Pending",
    ACCOUNTS_FORM_ACCEPTED: "DD Created",
    ACCOUNTS_FORM_REJECTED: "DD Rejected",
    FOLLOWUP_INITIATED: "Followup Initiated",
    RETURN_VIA_COURIER: "Returned via courier",
    RETURN_VIA_BANK_TRANSFER: "Returned via Bank Transfer",
    SETTLED_WITH_PROJECT: "Settled with Project Account",
    CANCELLATION_REQUESTED: "DD Cancellation request sent to branch",
    CANCELLED: "DD Cancelled at Branch",
};

const titleCaseStatus = (status: string) =>
    status
        .toLowerCase()
        .replaceAll("_", " ")
        .replace(/\b\w/g, (char) => char.toUpperCase());

const formatStatusLabel = (status?: string | null, instrumentType?: string | null) => {
    if (!status) return "-";
    const label = instrumentType === "BG" ? BG_STATUS_LABELS[status] : undefined;
    return label ?? titleCaseStatus(status);
};

const formatFdrStatus = (status?: string | null, fdrNo?: string | null) => {
    if (!status) return "-";
    if (status === "ACCOUNTS_FORM_ACCEPTED") {
        return fdrNo ? "FDR Created" : "FDR Accepted";
    }
    return FDR_STATUS_LABELS[status] ?? titleCaseStatus(status);
};

const formatInstrumentStatus = (instrument?: BiInstrumentRow | null) => {
    if (!instrument) return "-";
    if (instrument.instrumentType === "FDR") {
        return formatFdrStatus(instrument.status, instrument.fdrNo);
    }
    if (instrument.instrumentType === "DD") {
        return DD_STATUS_LABELS[instrument.status] ?? titleCaseStatus(instrument.status);
    }
    return formatStatusLabel(instrument.status, instrument.instrumentType);
};

const pickInstrument = (row?: BiRequestRow | null): BiInstrumentRow | null =>
    row?.instruments?.find((instrument) => instrument.instrumentType !== "Cheque")
    ?? row?.instruments?.[0]
    ?? null;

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
            field: "tenderNo",
            headerName: "Reference No.",
            sortable: true,
            filter: true,
            flex: 1,
            minWidth: 160,
            valueFormatter: (p: ValueFormatterParams<BiRequestRow>) => p.value || "-",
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
