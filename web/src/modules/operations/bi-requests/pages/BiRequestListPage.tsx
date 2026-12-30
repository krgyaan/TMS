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
import { Eye, Plus, Search, ShieldCheck } from "lucide-react";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { ProjectPickerDialog, type BiInstrumentType } from "@/modules/operations/components/ProjectPickerDialog";
import {
    formatInstrumentStatus,
    shortDocNumber,
    type BiInstrumentRow,
    type BiRequestInstrumentRow,
} from "@/modules/operations/bi-requests/helpers/biRequestStatus";

const BI_INSTRUMENT_TYPES = ["BG", "FDR", "DD", "Cheque"] as const;
type InstrumentTab = "all" | (typeof BI_INSTRUMENT_TYPES)[number];

type StatusGroup = "new" | "created" | "rejected";
const STATUS_TABS: Array<{ key: StatusGroup; label: string }> = [
    { key: "new", label: "New Requested" },
    { key: "created", label: "Created" },
    { key: "rejected", label: "Rejected" },
];

const statusGroup = (status: string | null | undefined, instrumentType: string): StatusGroup => {
    if (!status) return "new";
    if (status.includes("REJECTED")) return "rejected";
    // For BG, "Format Accepted" is still pending (the BG itself isn't created yet).
    if (instrumentType === "BG" && status === "ACCOUNTS_FORM_ACCEPTED") return "new";
    if (status === "PENDING") return "new";
    return "created";
};

const canApproveBg = (user: AuthUser | null) =>
    isAdminOrAbove(user?.role?.name) || user?.role?.name === "Team Leader";

const rowKey = (row: BiRequestInstrumentRow) => `${row.id}-${row.instrumentId}`;

const BiRequestListPage: React.FC = () => {
    const navigate = useNavigate();
    const { user } = useAuth();
    const { data, isLoading } = useAllProjectBiRequests();
    const [gridApi, setGridApi] = useState<GridApi | null>(null);
    const [pickerOpen, setPickerOpen] = useState(false);
    const [search, setSearch] = useState("");
    const debouncedSearch = useDebouncedSearch(search, 300);

    const [searchParams, setSearchParams] = useSearchParams();

    const rawStatusTab = searchParams.get("tab");
    const statusTab: StatusGroup = STATUS_TABS.some((tab) => tab.key === rawStatusTab)
        ? (rawStatusTab as StatusGroup)
        : "new";

    const rawInstrumentTab = searchParams.get("subtab");
    const instrumentTab: InstrumentTab = (BI_INSTRUMENT_TYPES as readonly string[]).includes(
        rawInstrumentTab ?? "",
    )
        ? (rawInstrumentTab as InstrumentTab)
        : "all";

    const setTabParam = useCallback(
        (key: "tab" | "subtab", value: string, defaultValue: string) => {
            const next = new URLSearchParams(searchParams);
            if (value === defaultValue) {
                next.delete(key);
            } else {
                next.set(key, value);
            }
            setSearchParams(next, { replace: true });
        },
        [searchParams, setSearchParams],
    );

    const setStatusTab = useCallback(
        (value: StatusGroup) => setTabParam("tab", value, "new"),
        [setTabParam],
    );

    const setInstrumentTab = useCallback(
        (value: InstrumentTab) => setTabParam("subtab", value, "all"),
        [setTabParam],
    );

    const rows = useMemo<BiRequestInstrumentRow[]>(
        () =>
            ((data?.requests ?? []) as BiRequestInstrumentRow[]).filter((row) =>
                (BI_INSTRUMENT_TYPES as readonly string[]).includes(row.instrumentType),
            ),
        [data],
    );

    const statusCounts = useMemo(() => {
        const counts: Record<StatusGroup, number> = { new: 0, created: 0, rejected: 0 };
        rows.forEach((row) => {
            counts[statusGroup(row.instrumentStatus, row.instrumentType)] += 1;
        });
        return counts;
    }, [rows]);

    const rowsForStatus = useMemo(
        () => rows.filter((row) => statusGroup(row.instrumentStatus, row.instrumentType) === statusTab),
        [rows, statusTab],
    );

    const subTabCounts = useMemo(() => {
        const counts: Record<InstrumentTab, number> = {
            all: rowsForStatus.length,
            BG: 0,
            FDR: 0,
            DD: 0,
            Cheque: 0,
        };
        rowsForStatus.forEach((row) => {
            if (row.instrumentType === "BG") counts.BG += 1;
            else if (row.instrumentType === "FDR") counts.FDR += 1;
            else if (row.instrumentType === "DD") counts.DD += 1;
            else if (row.instrumentType === "Cheque") counts.Cheque += 1;
        });
        return counts;
    }, [rowsForStatus]);

    const filteredRows = useMemo(() => {
        if (instrumentTab === "all") return rowsForStatus;
        return rowsForStatus.filter((row) => row.instrumentType === instrumentTab);
    }, [rowsForStatus, instrumentTab]);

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
                visible: (row) => canApproveBg(user) && row.instrumentType === "BG",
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
                colId: "tenderNo",
                headerName: "Reference No.",
                sortable: true,
                filter: true,
                flex: 1,
                minWidth: 160,
                valueGetter: (p) => {
                    const row = p.data;
                    if (!row) return "-";
                    if (row.instrumentType === "Cheque") {
                        return shortDocNumber(row.poNumber || row.woNumber) || row.tenderNo || "-";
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
                valueGetter: (p) => (p.data ? formatInstrumentStatus(toInstrument(p.data)) : "-"),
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

    const handlePickerConfirm = (projectId: number, instrumentType?: BiInstrumentType) => {
        setPickerOpen(false);
        if (instrumentType === "BG") {
            navigate(paths.operations.biRequestBgCreate(projectId));
        } else if (instrumentType === "FDR") {
            navigate(paths.operations.biRequestFdrCreate(projectId));
        } else if (instrumentType === "DD") {
            navigate(paths.operations.biRequestDdCreate(projectId));
        }
    };

    return (
        <>
        <Card>
            <CardHeader className="pb-4">
                <div className="flex justify-between items-center gap-2">
                    <CardTitle className="text-base font-semibold">BI Requests</CardTitle>
                    <Button size="sm" onClick={() => setPickerOpen(true)}>
                        <Plus className="h-4 w-4" />
                        Add BI Request
                    </Button>
                </div>
                <CardDescription>
                    {filteredRows.length} instrument{filteredRows.length !== 1 ? "s" : ""} found
                </CardDescription>
                <div className="space-y-2">
                    <Tabs
                        value={statusTab}
                        onValueChange={(value) => setStatusTab(value as StatusGroup)}
                    >
                        <TabsList className="m-auto mb-0">
                            {STATUS_TABS.map((tab) => (
                                <TabsTrigger
                                    key={tab.key}
                                    value={tab.key}
                                    className="data-[state=active]:shadow-md flex items-center gap-1"
                                >
                                    {tab.label}
                                    <Badge variant="secondary" className="text-xs">
                                        {statusCounts[tab.key]}
                                    </Badge>
                                </TabsTrigger>
                            ))}
                        </TabsList>
                    </Tabs>
                </div>
            </CardHeader>
            <CardContent className="pt-0">
                <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                    <Tabs
                        value={instrumentTab}
                        onValueChange={(value) => setInstrumentTab(value as InstrumentTab)}
                    >
                        <TabsList className="mb-0">
                            <TabsTrigger
                                value="all"
                                className="data-[state=active]:shadow-md flex items-center gap-1"
                            >
                                All
                                <Badge variant="secondary" className="text-xs">
                                    {subTabCounts.all}
                                </Badge>
                            </TabsTrigger>
                            {BI_INSTRUMENT_TYPES.map((type) => (
                                <TabsTrigger
                                    key={type}
                                    value={type}
                                    className="data-[state=active]:shadow-md flex items-center gap-1"
                                >
                                    {type}
                                    <Badge variant="secondary" className="text-xs">
                                        {subTabCounts[type]}
                                    </Badge>
                                </TabsTrigger>
                            ))}
                        </TabsList>
                    </Tabs>
                    <div className="relative">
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
        <ProjectPickerDialog
            open={pickerOpen}
            onOpenChange={setPickerOpen}
            kind="bi"
            onConfirm={handlePickerConfirm}
        />
        </>
    );
};

export default BiRequestListPage;
