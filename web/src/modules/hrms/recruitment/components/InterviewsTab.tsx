import {
    memo,
    useCallback,
    useEffect,
    useMemo,
    useState,
    type CSSProperties,
} from "react";
import type { ColDef, GridOptions, RowClickedEvent } from "ag-grid-community";
import { CalendarClock, CheckCircle2, Lock, Search } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import DataTable from "@/components/ui/data-table";
import { Input } from "@/components/ui/input";
import { QuickFilter } from "@/components/ui/quick-filter";
import { createActionColumnRenderer } from "@/components/data-grid/renderers/ActionColumnRenderer";
import type { ActionItem } from "@/components/ui/ActionMenu";
import { canViewStageFeedback } from "../permissions";
import type { Candidate, Interview, RecruitmentRole } from "../types";
import { formatDdMmYyyy, todayIsoDate } from "../utils";
import { StatusPill } from "./StatusPill";

export type InterviewsChipFilter =
    | "All"
    | "Upcoming"
    | "Awaiting Feedback"
    | "Completed";

export interface FlattenedInterviewRow {
    id: string;
    candidateId: string;
    candidateCode: string;
    candidateName: string;
    appliedRole: string;
    isSample?: boolean;
    round: Interview["round"];
    dateTimeLabel: string;
    modeLabel: string;
    interviewer: string;
    status: string;
    bucket: "Upcoming" | "Awaiting Feedback" | "Completed";
    decisionSummary: string | null;
    ratingDisplay: string;
    canEdit: boolean;
    interview: Interview;
    candidate: Candidate;
}

interface InterviewsTabProps {
    candidates: Candidate[];
    loading: boolean;
    activeRole: RecruitmentRole;
    search: string;
    onSearchChange: (q: string) => void;
    onSelectCandidate: (candidateId: string) => void;
    onOpenInterviewDrawer: (
        candidate: Candidate,
        round: Interview["round"]
    ) => void;
    onFilteredRowsChange?: (rows: FlattenedInterviewRow[]) => void;
}

const GRID_STYLE: CSSProperties = { "--ag-cell-horizontal-padding": "8px" } as CSSProperties;
const ROW_STYLE = { cursor: "pointer" } as const;
const DEFAULT_COL_DEF: ColDef<FlattenedInterviewRow> = {
    filter: false,
    sortable: true,
    resizable: true,
    cellStyle: { display: "flex", alignItems: "center" },
};

function canRoleEditInterviewRound(
    role: RecruitmentRole,
    round: Interview["round"]
): boolean {
    if (role === "HR") return true;
    if (role === "Team Leader" && round === "Technical") return true;
    if (role === "Director" && round === "Director") return true;
    return false;
}

/**
 * Interviews Tab (Section 7) — Flattened DTO rows, single-pass aggregation, virtualized grid.
 */
export const InterviewsTab = memo(function InterviewsTab({
    candidates,
    loading,
    activeRole,
    search,
    onSearchChange,
    onSelectCandidate,
    onOpenInterviewDrawer,
    onFilteredRowsChange,
}: InterviewsTabProps) {
    const [chip, setChip] = useState<InterviewsChipFilter>("All");
    const today = todayIsoDate();

    const { flattenedRows, chipCounts } = useMemo(() => {
        const list: FlattenedInterviewRow[] = [];
        let upcoming = 0;
        let awaitingFeedback = 0;
        let completed = 0;

        for (const c of candidates) {
            for (const int of c.interviews) {
                if (activeRole === "Team Leader" && int.round !== "Technical") {
                    continue;
                }
                if (activeRole === "Director" && int.round !== "Director") {
                    continue;
                }

                const decision =
                    int.hrRecommendation ||
                    int.technicalRecommendation ||
                    int.directorDecision ||
                    null;

                const isCompleted =
                    int.status === "Completed" && Boolean(decision);
                const isAwaitingFeedback =
                    !isCompleted &&
                    (int.interviewDate <= today ||
                        (int.status === "Completed" && !decision));

                let bucket: FlattenedInterviewRow["bucket"];
                if (isCompleted) {
                    bucket = "Completed";
                    completed += 1;
                } else if (isAwaitingFeedback) {
                    bucket = "Awaiting Feedback";
                    awaitingFeedback += 1;
                } else {
                    bucket = "Upcoming";
                    upcoming += 1;
                }

                const canSeeRatings = canViewStageFeedback(
                    activeRole,
                    int.round
                );

                let ratingDisplay = "Pending";
                if (!canSeeRatings) {
                    ratingDisplay = "Restricted";
                } else if (int.round === "Technical") {
                    if (
                        int.technicalRating ||
                        int.communicationRating ||
                        int.domainKnowledgeRating
                    ) {
                        ratingDisplay = `T:${int.technicalRating ?? "-"}/C:${int.communicationRating ?? "-"}/D:${int.domainKnowledgeRating ?? "-"}`;
                    }
                } else if (int.overallRating) {
                    ratingDisplay = `${int.overallRating} / 5`;
                }

                list.push({
                    id: `${c.id}-${int.id}`,
                    candidateId: c.id,
                    candidateCode: c.candidateCode,
                    candidateName: c.candidateName,
                    appliedRole: c.appliedRole,
                    isSample: c.isSample,
                    round: int.round,
                    dateTimeLabel: `${formatDdMmYyyy(int.interviewDate)} · ${int.interviewTime}`,
                    modeLabel: int.mode || "Offline",
                    interviewer: int.interviewer,
                    status: int.status,
                    bucket,
                    decisionSummary: decision,
                    ratingDisplay,
                    canEdit: canRoleEditInterviewRound(activeRole, int.round),
                    interview: int,
                    candidate: c,
                });
            }
        }

        return {
            flattenedRows: list,
            chipCounts: {
                All: list.length,
                Upcoming: upcoming,
                "Awaiting Feedback": awaitingFeedback,
                Completed: completed,
            },
        };
    }, [candidates, activeRole, today]);

    const filteredRows = useMemo(() => {
        const q = search.trim().toLowerCase();
        return flattenedRows.filter(r => {
            if (chip !== "All" && r.bucket !== chip) return false;
            if (!q) return true;
            return (
                r.candidateCode.toLowerCase().includes(q) ||
                r.candidateName.toLowerCase().includes(q) ||
                r.appliedRole.toLowerCase().includes(q) ||
                r.round.toLowerCase().includes(q) ||
                r.interviewer.toLowerCase().includes(q) ||
                r.status.toLowerCase().includes(q) ||
                (r.decisionSummary || "").toLowerCase().includes(q)
            );
        });
    }, [flattenedRows, chip, search]);

    useEffect(() => {
        onFilteredRowsChange?.(filteredRows);
    }, [filteredRows, onFilteredRowsChange]);

    const rowActions = useMemo<ActionItem<FlattenedInterviewRow>[]>(
        () => [
            {
                label: "Close Interview",
                visible: row => row.canEdit,
                onClick: row => onOpenInterviewDrawer(row.candidate, row.round),
            },
            {
                label: "Reschedule",
                visible: row => row.canEdit,
                onClick: row => onOpenInterviewDrawer(row.candidate, row.round),
            },
            {
                label: "View Candidate",
                onClick: row => onSelectCandidate(row.candidateId),
            },
        ],
        [onOpenInterviewDrawer, onSelectCandidate]
    );

    const columns = useMemo<ColDef<FlattenedInterviewRow>[]>(
        () => [
            {
                field: "candidateCode",
                headerName: "Candidate Code",
                width: 120,
                minWidth: 108,
                cellClass: "font-mono text-xs font-semibold text-primary",
            },
            {
                field: "candidateName",
                headerName: "Candidate Name",
                flex: 1.2,
                minWidth: 155,
                cellRenderer: (p: { data?: FlattenedInterviewRow }) =>
                    p.data ? (
                        <div className="flex items-center gap-1.5 truncate">
                            <span className="truncate font-medium">
                                {p.data.candidateName}
                            </span>
                            {p.data.isSample && (
                                <Badge
                                    variant="outline"
                                    className="h-4 px-1 text-[10px]"
                                >
                                    SAMPLE
                                </Badge>
                            )}
                        </div>
                    ) : (
                        "—"
                    ),
            },
            {
                field: "appliedRole",
                headerName: "Applied Role",
                flex: 1.1,
                minWidth: 150,
            },
            {
                field: "round",
                headerName: "Round",
                width: 110,
                minWidth: 98,
                cellRenderer: (p: { value?: string }) =>
                    p.value ? <Badge variant="outline">{p.value}</Badge> : "—",
            },
            {
                field: "dateTimeLabel",
                headerName: "Interview Date & Time",
                width: 158,
                minWidth: 145,
            },
            {
                field: "modeLabel",
                headerName: "Mode",
                width: 130,
                minWidth: 115,
            },
            {
                field: "interviewer",
                headerName: "Interviewer",
                flex: 1.1,
                minWidth: 150,
            },
            {
                field: "bucket",
                headerName: "Queue Status",
                width: 145,
                minWidth: 135,
                cellRenderer: (p: {
                    value?: FlattenedInterviewRow["bucket"];
                }) => {
                    if (!p.value) return "—";
                    const variant =
                        p.value === "Awaiting Feedback"
                            ? "destructive"
                            : p.value === "Completed"
                              ? "secondary"
                              : "outline";
                    return <Badge variant={variant}>{p.value}</Badge>;
                },
            },
            {
                field: "ratingDisplay",
                headerName: "Rating",
                width: 118,
                minWidth: 105,
                cellRenderer: (p: { value?: string }) => {
                    if (p.value === "Restricted") {
                        return (
                            <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                                <Lock className="h-3 w-3" />
                                Restricted
                            </span>
                        );
                    }
                    return (
                        <span className="font-mono text-xs font-semibold">
                            {p.value || "Pending"}
                        </span>
                    );
                },
            },
            {
                field: "decisionSummary",
                headerName: "Recommendation / Decision",
                width: 175,
                minWidth: 155,
                cellRenderer: (p: { value?: string | null }) =>
                    p.value ? (
                        <StatusPill status={p.value} />
                    ) : (
                        <span className="text-xs text-muted-foreground">
                            Awaiting Feedback
                        </span>
                    ),
            },
            {
                colId: "quickButtons",
                headerName: "Actions",
                filter: false,
                sortable: false,
                width: 225,
                minWidth: 215,
                cellRenderer: (p: { data?: FlattenedInterviewRow }) => {
                    const row = p.data;
                    if (!row || !row.canEdit) return "—";
                    return (
                        <div className="flex items-center gap-1.5">
                            <Button
                                type="button"
                                size="sm"
                                className="h-7 px-2 text-xs"
                                onClick={e => {
                                    e.stopPropagation();
                                    onOpenInterviewDrawer(
                                        row.candidate,
                                        row.round
                                    );
                                }}
                            >
                                <CheckCircle2 className="mr-1 h-3 w-3" />
                                Close Interview
                            </Button>
                            <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                className="h-7 px-2 text-xs"
                                onClick={e => {
                                    e.stopPropagation();
                                    onOpenInterviewDrawer(
                                        row.candidate,
                                        row.round
                                    );
                                }}
                            >
                                <CalendarClock className="mr-1 h-3 w-3" />
                                Reschedule
                            </Button>
                        </div>
                    );
                },
            },
            {
                headerName: "",
                filter: false,
                sortable: false,
                width: 64,
                minWidth: 60,
                maxWidth: 68,
                cellRenderer: createActionColumnRenderer(rowActions),
                cellStyle: {
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                } as ColDef<FlattenedInterviewRow>["cellStyle"],
            },
        ],
        [onOpenInterviewDrawer, rowActions]
    );

    const quickFilterOptions = useMemo(
        () => [
            { value: "All", label: `All (${chipCounts.All})` },
            { value: "Upcoming", label: `Upcoming (${chipCounts.Upcoming})` },
            {
                value: "Awaiting Feedback",
                label: `Awaiting Feedback (${chipCounts["Awaiting Feedback"]})`,
            },
            {
                value: "Completed",
                label: `Completed (${chipCounts.Completed})`,
            },
        ],
        [chipCounts]
    );

    const handleChipChange = useCallback(
        (v: string) => setChip(v as InterviewsChipFilter),
        []
    );

    const handleSearchInputChange = useCallback(
        (e: React.ChangeEvent<HTMLInputElement>) =>
            onSearchChange(e.target.value),
        [onSearchChange]
    );

    const handleRowClicked = useCallback(
        (event: RowClickedEvent<FlattenedInterviewRow>) => {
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

    const gridOptions = useMemo<Partial<GridOptions<FlattenedInterviewRow>>>(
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
        <div className="rec-interviews-tab space-y-3">
            {(activeRole === "Team Leader" || activeRole === "Director") && (
                <div className="rounded-md border bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
                    Role View: <strong>{activeRole}</strong> — Showing only{" "}
                    <strong>
                        {activeRole === "Team Leader"
                            ? "Technical / Team Leader"
                            : "Director"}
                    </strong>{" "}
                    interviews assigned to your stage.
                </div>
            )}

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
                        placeholder="Search Interviews..."
                        aria-label="Search Interviews"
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
