import {
    memo,
    useCallback,
    useEffect,
    useMemo,
    useState,
    type CSSProperties,
} from "react";
import type { ColDef, GridOptions, RowClickedEvent } from "ag-grid-community";
import { Archive, Lock, RotateCcw, Search } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import DataTable from "@/components/ui/data-table";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { QuickFilter } from "@/components/ui/quick-filter";
import { Textarea } from "@/components/ui/textarea";
import { createActionColumnRenderer } from "@/components/data-grid/renderers/ActionColumnRenderer";
import type { ActionItem } from "@/components/ui/ActionMenu";
import type {
    Candidate,
    CandidateListItemDto,
    Vacancy,
    VacancyListItemDto,
} from "../types";
import {
    buildEntityByIdMap,
    formatDdMmYyyy,
    mapToCandidateListDtos,
    mapToVacancyListDtos,
} from "../utils";
import { StatusPill } from "./StatusPill";

export type ArchiveSubView = "filled-vacancies" | "closed-candidates";

interface FilledArchiveTabProps {
    vacancies: Vacancy[];
    candidates: Candidate[];
    loading: boolean;
    canReopen: boolean;
    search: string;
    onSearchChange: (q: string) => void;
    onSelectVacancy: (vacancyId: string) => void;
    onSelectCandidate: (candidateId: string) => void;
    onReopenCandidate: (candidateId: string, reason: string) => void;
    onExportSnapshotChange?: (payload: {
        subView: ArchiveSubView;
        vacancies: Vacancy[];
        candidates: Candidate[];
    }) => void;
}

const GRID_STYLE: CSSProperties = { "--ag-cell-horizontal-padding": "8px" } as CSSProperties;
const ROW_STYLE = { cursor: "pointer" } as const;
const DEFAULT_COL_DEF = {
    filter: false,
    sortable: true,
    resizable: true,
    cellStyle: { display: "flex", alignItems: "center" },
};

/**
 * Filled Archive Tab (Section 7) — O(V + C) flattened DTOs & Set membership lookups (zero per-cell O(C) scans).
 */
export const FilledArchiveTab = memo(function FilledArchiveTab({
    vacancies,
    candidates,
    loading,
    canReopen,
    search,
    onSearchChange,
    onSelectVacancy,
    onSelectCandidate,
    onReopenCandidate,
    onExportSnapshotChange,
}: FilledArchiveTabProps) {
    const [subView, setSubView] = useState<ArchiveSubView>("filled-vacancies");
    const [reopenTarget, setReopenTarget] = useState<Candidate | null>(null);
    const [reopenReason, setReopenReason] = useState("");

    const { filledVacancyDtos, archivedCandidateDtos } = useMemo(() => {
        const allVacancyDtos = mapToVacancyListDtos(vacancies, candidates);
        const filled: VacancyListItemDto[] = [];
        const filledIds = new Set<string>();

        for (const v of allVacancyDtos) {
            if (v.status === "Filled") {
                filled.push(v);
                filledIds.add(v.id);
            }
        }

        const vacanciesById = buildEntityByIdMap(vacancies);
        const archivedRaw: Candidate[] = [];
        for (const c of candidates) {
            if (c.isClosed || filledIds.has(c.vacancyId)) {
                archivedRaw.push(c);
            }
        }

        return {
            filledVacancyDtos: filled,
            archivedCandidateDtos: mapToCandidateListDtos(
                archivedRaw,
                vacanciesById
            ),
        };
    }, [vacancies, candidates]);

    const q = search.trim().toLowerCase();

    const filteredVacancies = useMemo(
        () =>
            q
                ? filledVacancyDtos.filter(
                      v =>
                          v.vacancyCode.toLowerCase().includes(q) ||
                          v.position.toLowerCase().includes(q) ||
                          v.functionName.toLowerCase().includes(q) ||
                          v.reportingTo.toLowerCase().includes(q) ||
                          v.assignedHrLabel.toLowerCase().includes(q) ||
                          (v.statusReason || "").toLowerCase().includes(q)
                  )
                : filledVacancyDtos,
        [filledVacancyDtos, q]
    );

    const filteredCandidates = useMemo(
        () =>
            q
                ? archivedCandidateDtos.filter(
                      c =>
                          c.candidateCode.toLowerCase().includes(q) ||
                          c.candidateName.toLowerCase().includes(q) ||
                          c.appliedRole.toLowerCase().includes(q) ||
                          c.currentStatus.toLowerCase().includes(q) ||
                          c.source.toLowerCase().includes(q) ||
                          c.closingRemarksLabel.toLowerCase().includes(q)
                  )
                : archivedCandidateDtos,
        [archivedCandidateDtos, q]
    );

    useEffect(() => {
        onExportSnapshotChange?.({
            subView,
            vacancies: filteredVacancies,
            candidates: filteredCandidates,
        });
    }, [subView, filteredVacancies, filteredCandidates, onExportSnapshotChange]);

    const vacancyActions = useMemo<ActionItem<VacancyListItemDto>[]>(
        () => [
            {
                label: "View Vacancy (Read-Only)",
                onClick: row => onSelectVacancy(row.id),
            },
        ],
        [onSelectVacancy]
    );

    const candidateActions = useMemo<ActionItem<CandidateListItemDto>[]>(
        () => [
            {
                label: "View Candidate (Read-Only)",
                onClick: row => onSelectCandidate(row.id),
            },
            {
                label: "Reopen Candidate (HR)",
                visible: row => canReopen && row.isClosed,
                onClick: row => {
                    setReopenTarget(row);
                    setReopenReason("");
                },
            },
        ],
        [canReopen, onSelectCandidate]
    );

    const vacancyCols = useMemo<ColDef<VacancyListItemDto>[]>(
        () => [
            {
                field: "vacancyCode",
                headerName: "Vacancy Code",
                width: 118,
                cellClass: "font-mono text-xs font-semibold text-primary",
            },
            {
                field: "position",
                headerName: "Position",
                flex: 1.4,
                minWidth: 180,
                cellRenderer: (p: { data?: VacancyListItemDto }) =>
                    p.data ? (
                        <div className="flex items-center gap-1.5 truncate">
                            <span className="truncate font-medium">
                                {p.data.position}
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
                field: "functionName",
                headerName: "Function",
                width: 100,
                cellRenderer: (p: { value?: string }) =>
                    p.value ? <Badge variant="outline">{p.value}</Badge> : "—",
            },
            {
                field: "startDate",
                headerName: "Start Date",
                width: 115,
                valueFormatter: p => formatDdMmYyyy(p.value),
            },
            {
                field: "statusEffectiveDate",
                headerName: "Filled Date",
                width: 115,
                valueFormatter: p => formatDdMmYyyy(p.value),
            },
            {
                field: "daysOpen",
                headerName: "Days Open",
                width: 100,
                valueFormatter: p => `${p.value ?? 0}d`,
            },
            {
                field: "seatsLabel",
                headerName: "Seats Filled",
                width: 110,
                cellStyle: { fontWeight: 600 } as ColDef<VacancyListItemDto>["cellStyle"],
            },
            {
                field: "reportingTo",
                headerName: "Reporting To",
                flex: 1.1,
                minWidth: 150,
            },
            {
                field: "statusReason",
                headerName: "Closure Reason",
                flex: 1.4,
                minWidth: 190,
                valueFormatter: p => p.value || "—",
                cellClass: "text-xs text-muted-foreground",
            },
            {
                headerName: "Actions",
                filter: false,
                sortable: false,
                width: 72,
                cellRenderer: createActionColumnRenderer(vacancyActions),
                cellStyle: {
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                } as ColDef<VacancyListItemDto>["cellStyle"],
            },
        ],
        [vacancyActions]
    );

    const candidateCols = useMemo<ColDef<CandidateListItemDto>[]>(
        () => [
            {
                field: "candidateCode",
                headerName: "Candidate Code",
                width: 120,
                cellClass: "font-mono text-xs font-semibold text-primary",
            },
            {
                field: "candidateName",
                headerName: "Candidate Name",
                flex: 1.2,
                minWidth: 165,
                cellRenderer: (p: { data?: CandidateListItemDto }) =>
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
                flex: 1.2,
                minWidth: 165,
            },
            {
                field: "source",
                headerName: "Source",
                width: 130,
                cellRenderer: (p: { value?: string }) =>
                    p.value ? <Badge variant="outline">{p.value}</Badge> : "—",
            },
            {
                field: "currentStatus",
                headerName: "Final Status",
                width: 145,
                cellRenderer: (p: { value?: string }) => (
                    <StatusPill status={p.value} />
                ),
            },
            {
                field: "closureDateLabel",
                headerName: "Closure Date",
                width: 118,
            },
            {
                field: "closedByLabel",
                headerName: "Closed By",
                width: 140,
            },
            {
                field: "closingRemarksLabel",
                headerName: "Closing Remarks",
                flex: 1.4,
                minWidth: 190,
                cellClass: "text-xs text-muted-foreground",
            },
            {
                headerName: "Actions",
                filter: false,
                sortable: false,
                width: 72,
                cellRenderer: createActionColumnRenderer(candidateActions),
                cellStyle: {
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                } as ColDef<CandidateListItemDto>["cellStyle"],
            },
        ],
        [candidateActions]
    );

    const subViewOptions = useMemo(
        () => [
            {
                value: "filled-vacancies",
                label: `Filled Roles (${filledVacancyDtos.length})`,
            },
            {
                value: "closed-candidates",
                label: `Closed & Archived Candidates (${archivedCandidateDtos.length})`,
            },
        ],
        [filledVacancyDtos.length, archivedCandidateDtos.length]
    );

    const handleSubViewChange = useCallback(
        (v: string) => setSubView(v as ArchiveSubView),
        []
    );

    const handleSearchInputChange = useCallback(
        (e: React.ChangeEvent<HTMLInputElement>) =>
            onSearchChange(e.target.value),
        [onSearchChange]
    );

    const handleVacancyRowClicked = useCallback(
        (event: RowClickedEvent<VacancyListItemDto>) => {
            const target = event.event?.target as HTMLElement | null;
            if (
                target?.closest("button") ||
                target?.closest("[role='menuitem']")
            ) {
                return;
            }
            if (event.data) {
                onSelectVacancy(event.data.id);
            }
        },
        [onSelectVacancy]
    );

    const handleCandidateRowClicked = useCallback(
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

    const vacancyGridOptions = useMemo<Partial<GridOptions<VacancyListItemDto>>>(
        () => ({
            getRowId: params => params.data.id,
            rowHeight: 44,
            headerHeight: 40,
            rowBuffer: 10,
            onRowClicked: handleVacancyRowClicked,
            rowStyle: ROW_STYLE,
            defaultColDef: DEFAULT_COL_DEF,
        }),
        [handleVacancyRowClicked]
    );

    const candidateGridOptions = useMemo<
        Partial<GridOptions<CandidateListItemDto>>
    >(
        () => ({
            getRowId: params => params.data.id,
            rowHeight: 44,
            headerHeight: 40,
            rowBuffer: 10,
            onRowClicked: handleCandidateRowClicked,
            rowStyle: ROW_STYLE,
            defaultColDef: DEFAULT_COL_DEF,
        }),
        [handleCandidateRowClicked]
    );

    const handleConfirmReopen = useCallback(
        (e: React.FormEvent) => {
            e.preventDefault();
            if (!reopenTarget || !reopenReason.trim()) return;
            onReopenCandidate(reopenTarget.id, reopenReason.trim());
            setReopenTarget(null);
            setReopenReason("");
        },
        [reopenTarget, reopenReason, onReopenCandidate]
    );

    return (
        <div className="rec-filled-archive-tab space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <QuickFilter
                    options={subViewOptions}
                    value={subView}
                    onChange={handleSubViewChange}
                />

                <div className="relative w-full sm:w-72">
                    <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
                    <Input
                        className="pl-9"
                        placeholder="Search Filled Archive..."
                        aria-label="Search Filled Archive"
                        value={search}
                        onChange={handleSearchInputChange}
                    />
                </div>
            </div>

            <div className="flex items-center gap-2 rounded-md border bg-muted/20 px-3 py-2 text-xs text-muted-foreground">
                <Archive className="h-4 w-4 shrink-0 text-primary" />
                <span>
                    Read-only archive of Filled roles and closed candidates.{" "}
                    <span className="inline-flex items-center gap-1 font-medium text-foreground">
                        <Lock className="h-3 w-3" />
                        Records are locked unless reopened by HR.
                    </span>
                </span>
            </div>

            <div style={GRID_STYLE}>
                {subView === "filled-vacancies" ? (
                    <DataTable
                        data={filteredVacancies}
                        columnDefs={vacancyCols}
                        loading={loading}
                        pageSize={25}
                        gridOptions={vacancyGridOptions}
                    />
                ) : (
                    <DataTable
                        data={filteredCandidates}
                        columnDefs={candidateCols}
                        loading={loading}
                        pageSize={25}
                        gridOptions={candidateGridOptions}
                    />
                )}
            </div>

            <Dialog
                open={Boolean(reopenTarget)}
                onOpenChange={open => !open && setReopenTarget(null)}
            >
                <DialogContent className="sm:max-w-md">
                    <DialogHeader>
                        <DialogTitle className="flex items-center gap-2">
                            <RotateCcw className="h-4 w-4 text-primary" />
                            Reopen Closed Candidate
                        </DialogTitle>
                        <DialogDescription>
                            {reopenTarget
                                ? `${reopenTarget.candidateCode} — ${reopenTarget.candidateName} (${reopenTarget.appliedRole})`
                                : ""}
                        </DialogDescription>
                    </DialogHeader>
                    <form onSubmit={handleConfirmReopen} className="space-y-4">
                        <div className="space-y-1.5">
                            <Label htmlFor="rec-archive-reopen-reason">
                                Reason for Reopening{" "}
                                <span className="text-destructive">*</span>
                            </Label>
                            <Textarea
                                id="rec-archive-reopen-reason"
                                rows={3}
                                value={reopenReason}
                                onChange={e => setReopenReason(e.target.value)}
                                placeholder="Provide mandatory HR reason to unlock this archived record..."
                                required
                            />
                        </div>
                        <DialogFooter>
                            <Button
                                type="button"
                                variant="outline"
                                onClick={() => setReopenTarget(null)}
                            >
                                Cancel
                            </Button>
                            <Button
                                type="submit"
                                disabled={!reopenReason.trim()}
                            >
                                Confirm Reopen
                            </Button>
                        </DialogFooter>
                    </form>
                </DialogContent>
            </Dialog>
        </div>
    );
});
