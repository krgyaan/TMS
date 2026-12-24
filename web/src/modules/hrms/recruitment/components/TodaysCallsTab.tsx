import {
    memo,
    useCallback,
    useEffect,
    useMemo,
    useState,
    type CSSProperties,
} from "react";
import type { ColDef, GridOptions, RowClickedEvent } from "ag-grid-community";
import { CalendarClock, MessageSquare, PhoneCall, Search } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import DataTable from "@/components/ui/data-table";
import { Input } from "@/components/ui/input";
import { QuickFilter } from "@/components/ui/quick-filter";
import { createActionColumnRenderer } from "@/components/data-grid/renderers/ActionColumnRenderer";
import type { ActionItem } from "@/components/ui/ActionMenu";
import type { Candidate } from "../types";
import { formatDdMmYyyy, todayIsoDate } from "../utils";
import { StatusPill } from "./StatusPill";

export type TodaysCallsFilter =
    | "All"
    | "Due Today"
    | "Overdue"
    | "New Uncalled";

export interface TodaysCallRow {
    id: string;
    candidateId: string;
    candidateCode: string;
    candidateName: string;
    contactNo: string;
    appliedRole: string;
    currentStatus: string;
    isSample?: boolean;
    callCategory: "Due Today" | "Overdue" | "New Uncalled";
    scheduledDate: string | null;
    scheduledTime: string | null;
    scheduledSlotLabel: string;
    lastRemarks: string;
    candidate: Candidate;
}

interface TodaysCallsTabProps {
    candidates: Candidate[];
    loading: boolean;
    canManage: boolean;
    search: string;
    onSearchChange: (q: string) => void;
    onSelectCandidate: (candidateId: string) => void;
    onLogCall: (candidate: Candidate) => void;
    onSendWhatsApp: (candidate: Candidate) => void;
    onRescheduleCall: (candidate: Candidate) => void;
    onFilteredRowsChange?: (rows: TodaysCallRow[]) => void;
}

const GRID_STYLE: CSSProperties = { "--ag-cell-horizontal-padding": "8px" } as CSSProperties;
const ROW_STYLE = { cursor: "pointer" } as const;
const DEFAULT_COL_DEF: ColDef<TodaysCallRow> = {
    filter: false,
    sortable: true,
    resizable: true,
    cellStyle: { display: "flex", alignItems: "center" },
};

function buildTodaysCallRow(
    c: Candidate,
    callCategory: TodaysCallRow["callCategory"],
    scheduledDate: string | null,
    scheduledTime: string | null,
    lastRemarks: string
): TodaysCallRow {
    return {
        id: c.id,
        candidateId: c.id,
        candidateCode: c.candidateCode,
        candidateName: c.candidateName,
        contactNo: c.contactNo,
        appliedRole: c.appliedRole,
        currentStatus: c.currentStatus,
        isSample: c.isSample,
        callCategory,
        scheduledDate,
        scheduledTime,
        scheduledSlotLabel: `${formatDdMmYyyy(scheduledDate)}${
            scheduledTime ? ` · ${scheduledTime}` : ""
        }`,
        lastRemarks,
        candidate: c,
    };
}

/**
 * Today's Calls Tab (Section 7) — Flattened DTO rows, single-pass counts, virtualized grid.
 */
export const TodaysCallsTab = memo(function TodaysCallsTab({
    candidates,
    loading,
    canManage,
    search,
    onSearchChange,
    onSelectCandidate,
    onLogCall,
    onSendWhatsApp,
    onRescheduleCall,
    onFilteredRowsChange,
}: TodaysCallsTabProps) {
    const [chip, setChip] = useState<TodaysCallsFilter>("All");
    const today = todayIsoDate();

    const { callQueueRows, chipCounts } = useMemo(() => {
        const list: TodaysCallRow[] = [];
        let dueToday = 0;
        let overdue = 0;
        let newUncalled = 0;

        for (const c of candidates) {
            if (c.isClosed) continue;
            const latestCall = c.callLogs[c.callLogs.length - 1];

            if (!latestCall) {
                newUncalled += 1;
                list.push(
                    buildTodaysCallRow(
                        c,
                        "New Uncalled",
                        c.startDate,
                        null,
                        c.initialNote || "New profile awaiting initial call"
                    )
                );
            } else if (
                latestCall.outcome === "Call Back" &&
                latestCall.callbackDate
            ) {
                const cbDate = latestCall.callbackDate.slice(0, 10);
                if (cbDate === today) {
                    dueToday += 1;
                    list.push(
                        buildTodaysCallRow(
                            c,
                            "Due Today",
                            cbDate,
                            latestCall.callbackTime || "11:00",
                            latestCall.remarks
                        )
                    );
                } else if (cbDate < today) {
                    overdue += 1;
                    list.push(
                        buildTodaysCallRow(
                            c,
                            "Overdue",
                            cbDate,
                            latestCall.callbackTime || "11:00",
                            latestCall.remarks
                        )
                    );
                }
            } else if (latestCall.outcome === "Not Reachable") {
                dueToday += 1;
                list.push(
                    buildTodaysCallRow(
                        c,
                        "Due Today",
                        latestCall.callDate,
                        "",
                        latestCall.remarks || "Retry call (Not Reachable)"
                    )
                );
            }
        }

        return {
            callQueueRows: list,
            chipCounts: {
                All: list.length,
                "Due Today": dueToday,
                Overdue: overdue,
                "New Uncalled": newUncalled,
            },
        };
    }, [candidates, today]);

    const filteredRows = useMemo(() => {
        const q = search.trim().toLowerCase();
        return callQueueRows.filter(r => {
            if (chip !== "All" && r.callCategory !== chip) return false;
            if (!q) return true;
            return (
                r.candidateCode.toLowerCase().includes(q) ||
                r.candidateName.toLowerCase().includes(q) ||
                r.appliedRole.toLowerCase().includes(q) ||
                r.contactNo.toLowerCase().includes(q) ||
                r.callCategory.toLowerCase().includes(q) ||
                r.lastRemarks.toLowerCase().includes(q)
            );
        });
    }, [callQueueRows, chip, search]);

    useEffect(() => {
        onFilteredRowsChange?.(filteredRows);
    }, [filteredRows, onFilteredRowsChange]);

    const rowActions = useMemo<ActionItem<TodaysCallRow>[]>(
        () => [
            {
                label: "Log Call (Step 3)",
                visible: () => canManage,
                onClick: row => onLogCall(row.candidate),
            },
            {
                label: "Send WhatsApp",
                visible: () => canManage,
                onClick: row => onSendWhatsApp(row.candidate),
            },
            {
                label: "Reschedule",
                visible: () => canManage,
                onClick: row => onRescheduleCall(row.candidate),
            },
            {
                label: "View Candidate",
                onClick: row => onSelectCandidate(row.candidateId),
            },
        ],
        [
            canManage,
            onLogCall,
            onSendWhatsApp,
            onRescheduleCall,
            onSelectCandidate,
        ]
    );

    const columns = useMemo<ColDef<TodaysCallRow>[]>(
        () => [
            {
                field: "candidateName",
                headerName: "Candidate",
                flex: 1.5,
                minWidth: 210,
                cellRenderer: (p: { data?: TodaysCallRow }) =>
                    p.data ? (
                        <div className="flex min-w-0 flex-col justify-center py-1 leading-tight">
                            <div className="flex min-w-0 items-center gap-1.5">
                                <span className="truncate font-medium text-foreground">
                                    {p.data.candidateName}
                                </span>
                                {p.data.isSample && (
                                    <Badge
                                        variant="outline"
                                        className="h-4 shrink-0 px-1 text-[10px]"
                                    >
                                        SAMPLE
                                    </Badge>
                                )}
                            </div>
                            <span className="truncate font-mono text-[11px] text-muted-foreground">
                                {p.data.candidateCode}
                                {p.data.contactNo ? ` · ${p.data.contactNo}` : ""}
                            </span>
                        </div>
                    ) : (
                        "—"
                    ),
            },
            {
                field: "appliedRole",
                headerName: "Applied Role",
                flex: 1.2,
                minWidth: 160,
                tooltipField: "appliedRole",
                cellRenderer: (p: { value?: string }) => (
                    <span className="truncate" title={p.value || ""}>
                        {p.value || "—"}
                    </span>
                ),
            },
            {
                field: "callCategory",
                headerName: "Queue",
                width: 125,
                minWidth: 115,
                cellRenderer: (p: { value?: TodaysCallRow["callCategory"] }) => {
                    if (!p.value) return "—";
                    const variant =
                        p.value === "Overdue"
                            ? "destructive"
                            : p.value === "Due Today"
                              ? "default"
                              : "secondary";
                    return <Badge variant={variant}>{p.value}</Badge>;
                },
            },
            {
                field: "scheduledSlotLabel",
                headerName: "Callback / Added",
                width: 150,
                minWidth: 135,
            },
            {
                field: "currentStatus",
                headerName: "Status",
                width: 145,
                minWidth: 130,
                cellRenderer: (p: { value?: string }) => (
                    <StatusPill status={p.value} />
                ),
            },
            {
                field: "lastRemarks",
                headerName: "Remarks",
                flex: 1.3,
                minWidth: 170,
                tooltipField: "lastRemarks",
                cellClass: "text-xs text-muted-foreground",
                cellRenderer: (p: { value?: string }) => (
                    <span className="truncate" title={p.value || ""}>
                        {p.value || "—"}
                    </span>
                ),
            },
            {
                colId: "actions",
                headerName: "Actions",
                filter: false,
                sortable: false,
                pinned: "right",
                lockPinned: true,
                width: 214,
                minWidth: 214,
                maxWidth: 224,
                cellRenderer: (p: { data?: TodaysCallRow }) => {
                    const row = p.data;
                    if (!row || !canManage) return "—";
                    return (
                        <div
                            className="flex w-full flex-nowrap items-center justify-end gap-1.5"
                            onClick={e => e.stopPropagation()}
                        >
                            <Button
                                type="button"
                                size="sm"
                                className="h-7 shrink-0 px-2.5 text-xs"
                                onClick={() => onLogCall(row.candidate)}
                            >
                                <PhoneCall className="mr-1 h-3 w-3" />
                                Log Call
                            </Button>
                            <Button
                                type="button"
                                size="icon"
                                variant="outline"
                                className="h-7 w-7 shrink-0"
                                title="Send WhatsApp"
                                aria-label="Send WhatsApp"
                                onClick={() => onSendWhatsApp(row.candidate)}
                            >
                                <MessageSquare className="h-3.5 w-3.5 text-emerald-600" />
                            </Button>
                            <Button
                                type="button"
                                size="icon"
                                variant="ghost"
                                className="h-7 w-7 shrink-0"
                                title="Reschedule Call"
                                aria-label="Reschedule Call"
                                onClick={() => onRescheduleCall(row.candidate)}
                            >
                                <CalendarClock className="h-3.5 w-3.5" />
                            </Button>
                            <div className="shrink-0">
                                {createActionColumnRenderer(rowActions)({ data: row } as never)}
                            </div>
                        </div>
                    );
                },
            },
        ],
        [canManage, onLogCall, onSendWhatsApp, onRescheduleCall, rowActions]
    );

    const quickFilterOptions = useMemo(
        () => [
            { value: "All", label: `All (${chipCounts.All})` },
            { value: "Due Today", label: `Due Today (${chipCounts["Due Today"]})` },
            { value: "Overdue", label: `Overdue (${chipCounts.Overdue})` },
            {
                value: "New Uncalled",
                label: `New Uncalled (${chipCounts["New Uncalled"]})`,
            },
        ],
        [chipCounts]
    );

    const handleChipChange = useCallback(
        (v: string) => setChip(v as TodaysCallsFilter),
        []
    );

    const handleSearchInputChange = useCallback(
        (e: React.ChangeEvent<HTMLInputElement>) =>
            onSearchChange(e.target.value),
        [onSearchChange]
    );

    const handleRowClicked = useCallback(
        (event: RowClickedEvent<TodaysCallRow>) => {
            const target = event.event?.target as HTMLElement | null;
            if (
                target?.closest("button") ||
                target?.closest("[role='menuitem']")
            ) {
                return;
            }
            if (event.data) {
                onSelectCandidate(event.data.candidateId);
            }
        },
        [onSelectCandidate]
    );

    const gridOptions = useMemo<Partial<GridOptions<TodaysCallRow>>>(
        () => ({
            getRowId: params => params.data.id,
            rowHeight: 46,
            headerHeight: 40,
            rowBuffer: 10,
            onRowClicked: handleRowClicked,
            rowStyle: ROW_STYLE,
            defaultColDef: DEFAULT_COL_DEF,
        }),
        [handleRowClicked]
    );

    return (
        <div className="rec-todays-calls-tab space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <QuickFilter
                    options={quickFilterOptions}
                    value={chip}
                    onChange={handleChipChange}
                />

                <div className="relative w-full sm:w-72">
                    <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
                    <Input
                        className="pl-9"
                        placeholder="Search Today's Calls..."
                        aria-label="Search Today's Calls"
                        value={search}
                        onChange={handleSearchInputChange}
                    />
                </div>
            </div>

            <div style={GRID_STYLE}>
                <DataTable
                    data={filteredRows}
                    columnDefs={columns}
                    loading={loading}
                    pageSize={25}
                    gridOptions={gridOptions}
                />
            </div>
        </div>
    );
});
