import {
    memo,
    useCallback,
    useEffect,
    useMemo,
    useState,
    type CSSProperties,
} from "react";
import type { ColDef, GridOptions, RowClickedEvent } from "ag-grid-community";
import { PhoneCall, Search, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import DataTable from "@/components/ui/data-table";
import { Input } from "@/components/ui/input";
import { QuickFilter } from "@/components/ui/quick-filter";
import { createActionColumnRenderer } from "@/components/data-grid/renderers/ActionColumnRenderer";
import type { ActionItem } from "@/components/ui/ActionMenu";
import type {
    Candidate,
    CandidateListItemDto,
    CandidateStageBucket,
    Vacancy,
} from "../types";
import { buildEntityByIdMap, mapToCandidateListDtos, todayIsoDate } from "../utils";
import { StatusPill } from "./StatusPill";
import type { CandidateStepperDrawerState } from "./CandidateStepperDrawer";

export type CandidateChipFilter =
    | "All"
    | "Pruning"
    | "Called"
    | "Interested"
    | "HR Shortlisted"
    | "With Team Leader"
    | "With Director"
    | "Selected"
    | "Rejected";

interface CandidatesTabProps {
    candidates: Candidate[];
    vacancies: Vacancy[];
    loading: boolean;
    canManage: boolean;
    search: string;
    onSearchChange: (q: string) => void;
    initialVacancyFilterId?: string | null;
    initialStageFilter?: string | null;
    onClearExternalFilters?: () => void;
    onSelectCandidate: (candidateId: string) => void;
    onOpenStepper: (state: CandidateStepperDrawerState) => void;
    onSendWhatsApp: (candidate: Candidate) => void;
    onDeleteCandidate?: (candidate: Candidate) => void;
    onStageAction: (
        action:
            | "schedule-interview"
            | "upload-documents"
            | "release-offer"
            | "mark-joined"
            | "close-candidate",
        candidate: Candidate
    ) => void;
    onFilteredRowsChange?: (rows: Candidate[]) => void;
}

const VALID_CANDIDATE_CHIPS = new Set<CandidateChipFilter>([
    "All",
    "Pruning",
    "Called",
    "Interested",
    "HR Shortlisted",
    "With Team Leader",
    "With Director",
    "Selected",
    "Rejected",
]);

const SELECTED_STAGE_BUCKETS = new Set<CandidateStageBucket>([
    "Selected",
    "Offered",
    "Joined",
]);

const REJECTED_STAGE_BUCKETS = new Set<CandidateStageBucket>([
    "Rejected",
    "Closed",
]);

const GRID_STYLE: CSSProperties = { "--ag-cell-horizontal-padding": "8px" } as CSSProperties;
const ROW_STYLE = { cursor: "pointer" } as const;
const DEFAULT_COL_DEF: ColDef<CandidateListItemDto> = {
    filter: false,
    sortable: true,
    resizable: true,
    cellStyle: { display: "flex", alignItems: "center" },
};

function matchesCandidateChip(
    c: Candidate,
    targetChip: CandidateChipFilter
): boolean {
    if (targetChip === "All") return true;
    if (targetChip === "Selected") return SELECTED_STAGE_BUCKETS.has(c.stageBucket);
    if (targetChip === "Rejected") return REJECTED_STAGE_BUCKETS.has(c.stageBucket);
    return c.stageBucket === targetChip;
}

/**
 * Candidates Tab (Section 6) — O(C) single-pass aggregation, O(1) Map/Set lookups, virtualized grid.
 */
export const CandidatesTab = memo(function CandidatesTab({
    candidates,
    vacancies,
    loading,
    canManage,
    search,
    onSearchChange,
    initialVacancyFilterId,
    initialStageFilter,
    onClearExternalFilters,
    onSelectCandidate,
    onOpenStepper,
    onSendWhatsApp,
    onDeleteCandidate,
    onStageAction,
    onFilteredRowsChange,
}: CandidatesTabProps) {
    const [chip, setChip] = useState<CandidateChipFilter>("All");

    useEffect(() => {
        if (!initialStageFilter) return;
        if (VALID_CANDIDATE_CHIPS.has(initialStageFilter as CandidateChipFilter)) {
            setChip(initialStageFilter as CandidateChipFilter);
        } else if (
            initialStageFilter === "Offered" ||
            initialStageFilter === "Joined"
        ) {
            setChip("Selected");
        } else if (initialStageFilter === "Closed") {
            setChip("Rejected");
        }
    }, [initialStageFilter]);

    const vacanciesById = useMemo(
        () => buildEntityByIdMap(vacancies),
        [vacancies]
    );

    const linkedVacancy = useMemo(
        () =>
            initialVacancyFilterId
                ? vacanciesById.get(initialVacancyFilterId) ?? null
                : null,
        [vacanciesById, initialVacancyFilterId]
    );

    const candidateDtos = useMemo(() => {
        const scoped = initialVacancyFilterId
            ? candidates.filter(c => c.vacancyId === initialVacancyFilterId)
            : candidates;
        return mapToCandidateListDtos(scoped, vacanciesById);
    }, [candidates, initialVacancyFilterId, vacanciesById]);

    const chipCounts = useMemo(() => {
        const counts = {
            All: candidateDtos.length,
            Pruning: 0,
            Called: 0,
            Interested: 0,
            "HR Shortlisted": 0,
            "With Team Leader": 0,
            "With Director": 0,
            Selected: 0,
            Rejected: 0,
        };

        for (const c of candidateDtos) {
            if (SELECTED_STAGE_BUCKETS.has(c.stageBucket)) {
                counts.Selected += 1;
            } else if (REJECTED_STAGE_BUCKETS.has(c.stageBucket)) {
                counts.Rejected += 1;
            } else if (c.stageBucket === "Pruning") {
                counts.Pruning += 1;
            } else if (c.stageBucket === "Called") {
                counts.Called += 1;
            } else if (c.stageBucket === "Interested") {
                counts.Interested += 1;
            } else if (c.stageBucket === "HR Shortlisted") {
                counts["HR Shortlisted"] += 1;
            } else if (c.stageBucket === "With Team Leader") {
                counts["With Team Leader"] += 1;
            } else if (c.stageBucket === "With Director") {
                counts["With Director"] += 1;
            }
        }

        return counts;
    }, [candidateDtos]);

    const [todaysCallsOnly, setTodaysCallsOnly] = useState(false);

    const filteredCandidates = useMemo(() => {
        const q = search.trim().toLowerCase();
        const today = todayIsoDate();
        return candidateDtos.filter(c => {
            if (!matchesCandidateChip(c, chip)) return false;
            if (todaysCallsOnly) {
                const latestCall = c.callLogs[c.callLogs.length - 1];
                if (
                    c.isClosed ||
                    latestCall?.outcome !== "Call Back" ||
                    latestCall.callbackDate !== today
                ) {
                    return false;
                }
            }
            if (!q) return true;
            return (
                c.candidateCode.toLowerCase().includes(q) ||
                c.candidateName.toLowerCase().includes(q) ||
                c.appliedRole.toLowerCase().includes(q) ||
                c.source.toLowerCase().includes(q) ||
                c.currentLocation.toLowerCase().includes(q) ||
                c.currentStatus.toLowerCase().includes(q) ||
                c.nextAction.toLowerCase().includes(q) ||
                c.assignedHr.toLowerCase().includes(q) ||
                c.email.toLowerCase().includes(q) ||
                c.contactNo.toLowerCase().includes(q)
            );
        });
    }, [candidateDtos, chip, todaysCallsOnly, search]);

    useEffect(() => {
        onFilteredRowsChange?.(filteredCandidates);
    }, [filteredCandidates, onFilteredRowsChange]);

    const rowActions = useMemo<ActionItem<CandidateListItemDto>[]>(
        () => [
            {
                label: "View Candidate",
                onClick: row => onSelectCandidate(row.id),
            },
            {
                label: "Edit Candidate",
                visible: row => canManage && !row.isClosed,
                onClick: row =>
                    onOpenStepper({
                        type: "open",
                        initialStep: 1,
                        candidate: row,
                    }),
            },
            {
                label: "Score Profile",
                visible: row => canManage && !row.isClosed,
                onClick: row =>
                    onOpenStepper({
                        type: "open",
                        initialStep: 2,
                        candidate: row,
                    }),
            },
            {
                label: "Update Call",
                visible: row => canManage && !row.isClosed,
                onClick: row =>
                    onOpenStepper({
                        type: "open",
                        initialStep: 3,
                        candidate: row,
                    }),
            },
            {
                label: "Schedule Interview",
                visible: row => canManage && !row.isClosed,
                onClick: row => onStageAction("schedule-interview", row),
            },
            {
                label: "Send WhatsApp",
                visible: () => canManage,
                onClick: row => onSendWhatsApp(row),
            },
            {
                label: "Upload Documents",
                visible: row => canManage && !row.isClosed,
                onClick: row => onStageAction("upload-documents", row),
            },
            {
                label: "Release Offer",
                visible: row => canManage && !row.isClosed,
                onClick: row => onStageAction("release-offer", row),
            },
            {
                label: "Mark Joined",
                visible: row => canManage && !row.isClosed,
                onClick: row => onStageAction("mark-joined", row),
            },
            {
                label: "Close Candidate",
                className: "text-destructive",
                visible: row => canManage && !row.isClosed,
                onClick: row => onStageAction("close-candidate", row),
            },
            {
                label: "Delete Candidate",
                className: "text-destructive",
                visible: () => canManage && Boolean(onDeleteCandidate),
                onClick: row => onDeleteCandidate?.(row),
            },
        ],
        [
            canManage,
            onSelectCandidate,
            onOpenStepper,
            onSendWhatsApp,
            onDeleteCandidate,
            onStageAction,
        ]
    );

    const columns = useMemo<ColDef<CandidateListItemDto>[]>(
        () => [
            {
                field: "candidateCode",
                headerName: "Candidate Code",
                width: 122,
                minWidth: 110,
                cellClass: "font-mono text-xs font-semibold text-primary",
            },
            {
                field: "candidateName",
                headerName: "Candidate Name",
                flex: 1.3,
                minWidth: 165,
                cellRenderer: (p: { data?: CandidateListItemDto }) =>
                    p.data ? (
                        <span className="truncate font-medium">
                            {p.data.candidateName}
                        </span>
                    ) : (
                        "—"
                    ),
            },
            {
                field: "appliedRole",
                headerName: "Applied Role",
                flex: 1.2,
                minWidth: 160,
            },
            {
                field: "source",
                headerName: "Source",
                width: 135,
                minWidth: 120,
                cellRenderer: (p: { value?: string }) =>
                    p.value ? <Badge variant="outline">{p.value}</Badge> : "—",
            },
            {
                field: "experience",
                headerName: "Experience",
                width: 105,
                minWidth: 95,
                valueFormatter: p =>
                    p.value !== null && p.value !== undefined
                        ? `${p.value} yrs`
                        : "—",
            },
            {
                field: "currentLocation",
                headerName: "Current Location",
                width: 130,
                minWidth: 115,
            },
            {
                field: "overallScore",
                headerName: "Relevance Score",
                width: 128,
                minWidth: 115,
                cellRenderer: (p: { value?: number | null }) =>
                    p.value !== null && p.value !== undefined ? (
                        <Badge variant="secondary" className="font-mono tabular-nums">
                            {Number(p.value).toFixed(1)} / 5
                        </Badge>
                    ) : (
                        <span className="text-xs text-muted-foreground">Pending</span>
                    ),
            },
            {
                field: "currentStatus",
                headerName: "Current Status",
                width: 155,
                minWidth: 140,
                cellRenderer: (p: { value?: string }) => (
                    <StatusPill status={p.value} />
                ),
            },
            {
                field: "nextAction",
                headerName: "Next Action",
                flex: 1.2,
                minWidth: 170,
                cellClass: "text-xs text-muted-foreground",
            },
            {
                field: "assignedHr",
                headerName: "Assigned HR",
                width: 140,
                minWidth: 125,
            },
            {
                headerName: "Actions",
                filter: false,
                sortable: false,
                width: 72,
                minWidth: 68,
                maxWidth: 76,
                cellRenderer: createActionColumnRenderer(rowActions),
                cellStyle: {
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                } as ColDef<CandidateListItemDto>["cellStyle"],
            },
        ],
        [rowActions]
    );

    const quickFilterOptions = useMemo(
        () => [
            { value: "All", label: `All (${chipCounts.All})` },
            { value: "Pruning", label: `Pruning (${chipCounts.Pruning})` },
            { value: "Called", label: `Called (${chipCounts.Called})` },
            { value: "Interested", label: `Interested (${chipCounts.Interested})` },
            {
                value: "HR Shortlisted",
                label: `HR Shortlisted (${chipCounts["HR Shortlisted"]})`,
            },
            {
                value: "With Team Leader",
                label: `With Team Leader (${chipCounts["With Team Leader"]})`,
            },
            {
                value: "With Director",
                label: `With Director (${chipCounts["With Director"]})`,
            },
            { value: "Selected", label: `Selected (${chipCounts.Selected})` },
            { value: "Rejected", label: `Rejected (${chipCounts.Rejected})` },
        ],
        [chipCounts]
    );

    const handleChipChange = useCallback(
        (val: string) => setChip(val as CandidateChipFilter),
        []
    );

    const handleClearRoleFilter = useCallback(() => {
        setChip("All");
        onClearExternalFilters?.();
    }, [onClearExternalFilters]);

    const handleSearchInputChange = useCallback(
        (e: React.ChangeEvent<HTMLInputElement>) =>
            onSearchChange(e.target.value),
        [onSearchChange]
    );

    const handleRowClicked = useCallback(
        (event: RowClickedEvent<CandidateListItemDto>) => {
            const target = event.event?.target as HTMLElement | null;
            if (
                target?.closest("button") ||
                target?.closest("[role='menuitem']")
            ) {
                return;
            }
            if (event.data) {
                onSelectCandidate(event.data.id);
            }
        },
        [onSelectCandidate]
    );

    const gridOptions = useMemo<Partial<GridOptions<CandidateListItemDto>>>(
        () => ({
            getRowId: params => params.data.id,
            rowHeight: 44,
            headerHeight: 40,
            rowBuffer: 10,
            onRowClicked: handleRowClicked,
            rowStyle: ROW_STYLE,
            defaultColDef: DEFAULT_COL_DEF,
        }),
        [handleRowClicked]
    );

    return (
        <div className="rec-candidates-tab space-y-3">
            {linkedVacancy && (
                <div className="flex items-center justify-between rounded-md border bg-muted/30 px-3 py-2 text-xs">
                    <span>
                        Filtered by Vacancy:{" "}
                        <strong className="font-mono text-primary">
                            {linkedVacancy.vacancyCode}
                        </strong>{" "}
                        — <strong>{linkedVacancy.position}</strong>
                    </span>
                    <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-6 px-2 text-xs"
                        onClick={handleClearRoleFilter}
                    >
                        <X className="mr-1 h-3.5 w-3.5" />
                        Clear Role Filter
                    </Button>
                </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="overflow-x-auto max-w-full">
                    <QuickFilter
                        options={quickFilterOptions}
                        value={chip}
                        onChange={handleChipChange}
                    />
                </div>

                <div className="flex flex-wrap items-center gap-2">
                    <Button
                        type="button"
                        variant={todaysCallsOnly ? "default" : "outline"}
                        size="sm"
                        onClick={() => setTodaysCallsOnly(prev => !prev)}
                    >
                        <PhoneCall className="mr-1.5 h-3.5 w-3.5" />
                        Today&apos;s Calls
                    </Button>
                    <div className="relative w-full sm:w-64">
                        <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
                        <Input
                            className="pl-9"
                            placeholder="Search Candidate..."
                            aria-label="Search Candidate"
                            value={search}
                            onChange={handleSearchInputChange}
                        />
                    </div>
                </div>
            </div>

            <div style={GRID_STYLE}>
                <DataTable
                    data={filteredCandidates}
                    columnDefs={columns}
                    loading={loading}
                    pageSize={25}
                    gridOptions={gridOptions}
                />
            </div>
        </div>
    );
});
