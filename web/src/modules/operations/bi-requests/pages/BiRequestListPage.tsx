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
    type BiInstrumentRow,
    type BiRequestInstrumentRow,
} from "@/modules/operations/bi-requests/helpers/biRequestStatus";

const canApproveBg = (user: AuthUser | null) =>
    isAdminOrAbove(user?.role?.name) || user?.role?.name === "Team Leader";

const rowKey = (row: BiRequestInstrumentRow) => `${row.id}-${row.instrumentId}`;

const BiRequestListPage: React.FC = () => {
    const navigate = useNavigate();
    const { user } = useAuth();
    const { data, isLoading } = useAllProjectBiRequests();
    const [gridApi, setGridApi] = useState<GridApi | null>(null);
    const [search, setSearch] = useState("");
    const debouncedSearch = useDebouncedSearch(search, 300);
    const [instrumentFilter, setInstrumentFilter] = useState<string>("all");

    const rows = useMemo<BiRequestInstrumentRow[]>(
        () => (data?.requests ?? []) as BiRequestInstrumentRow[],
        [data],
    );

    const instrumentTypes = useMemo(() => {
        const types = new Set<string>();
        rows.forEach((row) => {
            if (row.instrumentType) types.add(row.instrumentType);
        });
        return Array.from(types).sort();
    }, [rows]);

    const filteredRows = useMemo(() => {
        if (instrumentFilter === "all") return rows;
        return rows.filter((row) => row.instrumentType === instrumentFilter);
    }, [rows, instrumentFilter]);

    const filterCounts = useMemo(() => {
        const counts: Record<string, number> = { all: rows.length };
        instrumentTypes.forEach((type) => {
            counts[type] = rows.filter((row) => row.instrumentType === type).length;
        });
        return counts;
    }, [rows, instrumentTypes]);

    const toInstrument = (row: BiRequestInstrumentRow): BiInstrumentRow => ({
        id: row.instrumentId,
        instrumentType: row.instrumentType,
        purpose: row.instrumentPurpose,
        amount: row.instrumentAmount,
        status: row.instrumentStatus,
        fdrNo: row.fdrNo,
    });

    const actions = useMemo<ActionItem<BiRequestInstrumentRow>[]>(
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
                    canApproveBg(user) && row.instrumentType === "BG",
                onClick: (row) => {
                    if (row.instrumentType === "BG") {
                        navigate(paths.bi.bankGuaranteeApproval(row.instrumentId));
                    }
                },
            },
        ],
        [navigate, user],
    );

    const columns = useMemo<ColDef<BiRequestInstrumentRow>[]>(
        () => [
            {
                field: "tenderNo",
                headerName: "Reference No.",
                sortable: true,
                filter: true,
                flex: 1,
                minWidth: 160,
                valueFormatter: (p: ValueFormatterParams<BiRequestInstrumentRow>) =>
                    p.value || "-",
            },
            {
                field: "projectName",
                headerName: "Project / Work",
                sortable: true,
                filter: true,
                flex: 1,
                minWidth: 160,
                valueFormatter: (p: ValueFormatterParams<BiRequestInstrumentRow>) =>
                    p.value || "-",
            },
            {
                field: "instrumentType",
                headerName: "Instrument",
                sortable: true,
                filter: true,
                width: 130,
                valueFormatter: (p: ValueFormatterParams<BiRequestInstrumentRow>) =>
                    p.value || "-",
            },
            {
                field: "instrumentPurpose",
                headerName: "Purpose",
                sortable: true,
                filter: true,
                width: 150,
                valueFormatter: (p: ValueFormatterParams<BiRequestInstrumentRow>) =>
                    p.value || "-",
            },
            {
                field: "instrumentAmount",
                headerName: "Amount",
                sortable: true,
                width: 140,
                valueFormatter: (p: ValueFormatterParams<BiRequestInstrumentRow>) =>
                    formatINR(Number(p.value || 0)),
            },
            {
                headerName: "Status",
                sortable: true,
                filter: true,
                width: 160,
                valueGetter: (p) => formatInstrumentStatus(toInstrument(p.data)),
            },
            {
                field: "requestedByName",
                headerName: "Requested By",
                sortable: true,
                filter: true,
                width: 160,
                valueFormatter: (p: ValueFormatterParams<BiRequestInstrumentRow>) =>
                    p.value || "-",
            },
            {
                field: "createdAt",
                headerName: "Request Date",
                sortable: true,
                width: 140,
                valueFormatter: (p: ValueFormatterParams<BiRequestInstrumentRow>) =>
                    p.value ? new Date(p.value).toLocaleDateString() : "-",
            },
            {
                headerName: "Actions",
                filter: false,
                sortable: false,
                cellRenderer: createActionColumnRenderer<BiRequestInstrumentRow>(actions),
                width: 110,
                pinned: "right" as "right" | "left",
            },
        ],
        [actions],
    );

    const onGridReady = useCallback((event: GridReadyEvent<BiRequestInstrumentRow>) => {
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
                    {filteredRows.length} instrument{filteredRows.length !== 1 ? "s" : ""} found
                </CardDescription>
                <Tabs
                    value={instrumentFilter}
                    onValueChange={(value) => setInstrumentFilter(value)}
                >
                    <TabsList className="m-auto mb-0 flex-wrap">
                        <TabsTrigger
                            value="all"
                            className="data-[state=active]:shadow-md flex items-center gap-1"
                        >
                            All
                            <Badge variant="secondary" className="text-xs">
                                {filterCounts.all}
                            </Badge>
                        </TabsTrigger>
                        {instrumentTypes.map((type) => (
                            <TabsTrigger
                                key={type}
                                value={type}
                                className="data-[state=active]:shadow-md flex items-center gap-1"
                            >
                                {type}
                                <Badge variant="secondary" className="text-xs">
                                    {filterCounts[type] ?? 0}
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
                        data={filteredRows}
                        columnDefs={columns}
                        onGridReady={onGridReady}
                        gridOptions={{
                            getRowId: (params) => rowKey(params.data),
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
