import { paths } from "@/app/routes/paths";
import { createActionColumnRenderer } from "@/components/data-grid/renderers/ActionColumnRenderer";
import type { ActionItem } from "@/components/ui/ActionMenu";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import DataTable from "@/components/ui/data-table";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useAuth } from "@/contexts/AuthContext";
import { useAllProjectBiRequests } from "@/hooks/api/usePaymentRequests";
import { useDebouncedSearch } from "@/hooks/useDebouncedSearch";
import { formatINR } from "@/hooks/useINRFormatter";
import type { AuthUser } from "@/types/auth.types";
import { isAdminOrAbove } from "@/types/auth.types";
import type { ColDef, GridApi, GridReadyEvent, ValueFormatterParams } from "ag-grid-community";
import { Eye, Search, ShieldCheck } from "lucide-react";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
    formatInstrumentStatus,
    formatStatusLabel,
    pickInstrument,
    type BiRequestRow,
} from "@/modules/operations/bi-requests/helpers/biRequestStatus";

type InstrumentFilter = "all" | "BG" | "FDR" | "DD";

const canApproveBg = (user: AuthUser | null) =>
    isAdminOrAbove(user?.role?.name) || user?.role?.name === "Team Leader";

const BiRequestListPage: React.FC = () => {
    const navigate = useNavigate();
    const { user } = useAuth();
    const { data, isLoading } = useAllProjectBiRequests();
    const [gridApi, setGridApi] = useState<GridApi | null>(null);
    const [search, setSearch] = useState("");
    const debouncedSearch = useDebouncedSearch(search, 300);
    const [instrumentFilter, setInstrumentFilter] = useState<InstrumentFilter>("all");

    const requests = useMemo<BiRequestRow[]>(
        () => (data?.requests ?? []) as BiRequestRow[],
        [data],
    );

    const filteredRequests = useMemo(() => {
        if (instrumentFilter === "all") return requests;
        return requests.filter(
            (row) => pickInstrument(row)?.instrumentType === instrumentFilter,
        );
    }, [requests, instrumentFilter]);

    const filterCounts = useMemo(
        () => ({
            all: requests.length,
            BG: requests.filter((row) => pickInstrument(row)?.instrumentType === "BG").length,
            FDR: requests.filter((row) => pickInstrument(row)?.instrumentType === "FDR").length,
            DD: requests.filter((row) => pickInstrument(row)?.instrumentType === "DD").length,
        }),
        [requests],
    );

    const actions = useMemo<ActionItem<BiRequestRow>[]>(
        () => [
            {
                label: "View Details",
                icon: <Eye className="h-4 w-4" />,
                onClick: (row) =>
                    navigate(paths.operations.biRequestView(row.projectId ?? 0, row.id)),
            },
            {
                label: "BG Approval",
                icon: <ShieldCheck className="h-4 w-4" />,
                visible: (row) =>
                    canApproveBg(user) && pickInstrument(row)?.instrumentType === "BG",
                onClick: (row) => {
                    const instrument = pickInstrument(row);
                    if (instrument) {
                        navigate(paths.bi.bankGuaranteeApproval(instrument.id));
                    }
                },
            },
        ],
        [navigate, user],
    );

    const columns = useMemo<ColDef<BiRequestRow>[]>(
        () => [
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
                valueFormatter: (p: ValueFormatterParams<BiRequestRow>) =>
                    formatINR(Number(p.value || 0)),
            },
            {
                headerName: "Status",
                sortable: true,
                filter: true,
                width: 160,
                valueGetter: (p) => {
                    const instrument = pickInstrument(p.data);
                    return instrument
                        ? formatInstrumentStatus(instrument)
                        : formatStatusLabel(p.data?.status);
                },
            },
            {
                field: "requestedByName",
                headerName: "Requested By",
                sortable: true,
                filter: true,
                width: 160,
                valueFormatter: (p: ValueFormatterParams<BiRequestRow>) => p.value || "-",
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
                width: 110,
                pinned: "right" as "right" | "left",
            },
        ],
        [actions],
    );

    const onGridReady = useCallback((event: GridReadyEvent<BiRequestRow>) => {
        setGridApi(event.api);
    }, []);

    useEffect(() => {
        gridApi?.setGridOption("quickFilterText", debouncedSearch || undefined);
    }, [debouncedSearch, gridApi]);

    return (
        <Card>
            <CardHeader className="pb-4">
                <CardTitle className="text-base font-semibold">BI Requests</CardTitle>
                <CardDescription>
                    {filteredRequests.length} request{filteredRequests.length !== 1 ? "s" : ""} found
                </CardDescription>
                <Tabs
                    value={instrumentFilter}
                    onValueChange={(value) => setInstrumentFilter(value as InstrumentFilter)}
                >
                    <TabsList className="m-auto mb-0">
                        {(["all", "BG", "FDR", "DD"] as InstrumentFilter[]).map((value) => (
                            <TabsTrigger
                                key={value}
                                value={value}
                                className="data-[state=active]:shadow-md flex items-center gap-1"
                            >
                                {value === "all" ? "All" : value}
                                <Badge variant="secondary" className="text-xs">
                                    {filterCounts[value]}
                                </Badge>
                            </TabsTrigger>
                        ))}
                    </TabsList>
                </Tabs>
            </CardHeader>
            <CardContent className="pt-0">
                <div className="flex justify-end">
                    <div className="relative mb-4">
                        <Search className="absolute left-2 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                        <Input
                            type="text"
                            placeholder="Search ..."
                            value={search}
                            onChange={(e) => setSearch(e.target.value)}
                            className="pl-8"
                        />
                    </div>
                </div>
                {isLoading ? (
                    <Skeleton className="h-64 w-full rounded-lg" />
                ) : (
                    <DataTable
                        data={filteredRequests}
                        columnDefs={columns}
                        onGridReady={onGridReady}
                        gridOptions={{
                            pagination: true,
                            paginationPageSize: 20,
                            domLayout: "autoHeight",
                        }}
                    />
                )}
            </CardContent>
        </Card>
    );
};

export default BiRequestListPage;
