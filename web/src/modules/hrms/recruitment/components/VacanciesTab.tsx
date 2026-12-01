import {
    memo,
    useCallback,
    useEffect,
    useMemo,
    useState,
    type CSSProperties,
} from "react";
import type { ColDef, GridOptions, RowClickedEvent } from "ag-grid-community";
import { AlertCircle, Search } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import DataTable from "@/components/ui/data-table";
import { Input } from "@/components/ui/input";
import { QuickFilter } from "@/components/ui/quick-filter";
import { createActionColumnRenderer } from "@/components/data-grid/renderers/ActionColumnRenderer";
import type { ActionItem } from "@/components/ui/ActionMenu";
import type { Candidate, Vacancy, VacancyListItemDto } from "../types";
import { formatDdMmYyyy, mapToVacancyListDtos } from "../utils";
import { StatusPill } from "./StatusPill";
import type { VacancyDrawerState } from "./VacancyDrawerForms";

export type VacancyChipFilter =
    | "All"
    | "Active"
    | "On Hold"
    | "Filled"
    | "JD Pending";

interface VacanciesTabProps {
    vacancies: Vacancy[];
    candidates: Candidate[];
    loading: boolean;
    canManage: boolean;
    search: string;
    onSearchChange: (q: string) => void;
    onSelectVacancy: (vacancyId: string) => void;
    onOpenDrawer: (state: VacancyDrawerState) => void;
    onAddCandidateForVacancy: (vacancyId: string) => void;
    onFilteredRowsChange?: (rows: Vacancy[]) => void;
}

const GRID_STYLE: CSSProperties = { "--ag-cell-horizontal-padding": "8px" } as CSSProperties;
const ROW_STYLE = { cursor: "pointer" } as const;
const DEFAULT_COL_DEF: ColDef<VacancyListItemDto> = {
    filter: false,
    sortable: true,
    resizable: true,
    cellStyle: { display: "flex", alignItems: "center" },
};

/**
 * Vacancies Tab (Section 5) — O(V + C) flattened DTO pipeline & virtualized grid options.
 */
export const VacanciesTab = memo(function VacanciesTab({
    vacancies,
    candidates,
    loading,
    canManage,
    search,
    onSearchChange,
    onSelectVacancy,
    onOpenDrawer,
    onAddCandidateForVacancy,
    onFilteredRowsChange,
}: VacanciesTabProps) {
    const [chip, setChip] = useState<VacancyChipFilter>("All");

    const vacancyDtos = useMemo(
        () => mapToVacancyListDtos(vacancies, candidates),
        [vacancies, candidates]
    );

    const { chipCounts, allSeatsFilledActiveVacancies } = useMemo(() => {
        let active = 0;
        let onHold = 0;
        let filled = 0;
        let jdPending = 0;
        const readyToMarkFilled: VacancyListItemDto[] = [];

        for (const v of vacancyDtos) {
            if (v.status === "Active") active += 1;
            else if (v.status === "On Hold") onHold += 1;
            else if (v.status === "Filled") filled += 1;

            if (v.jdStatus !== "Finalized") jdPending += 1;
            if (v.openSeats === 0 && v.status !== "Filled") {
                readyToMarkFilled.push(v);
            }
        }

        return {
            chipCounts: {
                All: vacancyDtos.length,
                Active: active,
                "On Hold": onHold,
                Filled: filled,
                "JD Pending": jdPending,
            },
            allSeatsFilledActiveVacancies: readyToMarkFilled,
        };
    }, [vacancyDtos]);

    const filteredVacancies = useMemo(() => {
        const q = search.trim().toLowerCase();
        return vacancyDtos.filter(v => {
            if (chip === "Active" && v.status !== "Active") return false;
            if (chip === "On Hold" && v.status !== "On Hold") return false;
            if (chip === "Filled" && v.status !== "Filled") return false;
            if (chip === "JD Pending" && v.jdStatus === "Finalized") return false;

            if (!q) return true;
            return (
                v.vacancyCode.toLowerCase().includes(q) ||
                v.position.toLowerCase().includes(q) ||
                v.functionName.toLowerCase().includes(q) ||
                (v.location || "").toLowerCase().includes(q) ||
                v.reportingTo.toLowerCase().includes(q) ||
                v.assignedHrLabel.toLowerCase().includes(q) ||
                v.status.toLowerCase().includes(q) ||
                v.jdStatus.toLowerCase().includes(q)
            );
        });
    }, [vacancyDtos, chip, search]);

    useEffect(() => {
        onFilteredRowsChange?.(filteredVacancies);
    }, [filteredVacancies, onFilteredRowsChange]);

    const rowActions = useMemo<ActionItem<VacancyListItemDto>[]>(
        () => [
            {
                label: "View Vacancy",
                onClick: row => onSelectVacancy(row.id),
            },
            {
                label: "Edit Vacancy",
                visible: () => canManage,
                onClick: row => onOpenDrawer({ type: "edit-vacancy", vacancy: row }),
            },
            {
                label: "Change Status",
                visible: () => canManage,
                onClick: row => onOpenDrawer({ type: "change-status", vacancy: row }),
            },
            {
                label: "Assign HR",
                visible: () => canManage,
                onClick: row => onOpenDrawer({ type: "assign-hr", vacancy: row }),
            },
            {
                label: "Add Candidate",
                visible: row =>
                    canManage &&
                    row.status === "Active" &&
                    row.jdStatus === "Finalized",
                onClick: row => onAddCandidateForVacancy(row.id),
            },
            {
                label: "Update Progress",
                visible: () => canManage,
                onClick: row =>
                    onOpenDrawer({ type: "update-progress", vacancy: row }),
            },
        ],
        [canManage, onSelectVacancy, onOpenDrawer, onAddCandidateForVacancy]
    );

    const columns = useMemo<ColDef<VacancyListItemDto>[]>(
        () => [
            {
                field: "vacancyCode",
                headerName: "Vacancy Code",
                width: 118,
                minWidth: 105,
                cellClass: "font-mono text-xs font-semibold text-primary",
            },
            {
                field: "position",
                headerName: "Position",
                flex: 1.5,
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
                width: 98,
                minWidth: 90,
                cellRenderer: (p: { value?: string }) =>
                    p.value ? <Badge variant="outline">{p.value}</Badge> : "—",
            },
            {
                field: "startDate",
                headerName: "Start Date",
                width: 112,
                minWidth: 105,
                valueFormatter: p => formatDdMmYyyy(p.value),
            },
            {
                field: "daysOpen",
                headerName: "Days Open",
                width: 100,
                minWidth: 92,
                valueFormatter: p => `${p.value ?? 0}d`,
            },
            {
                field: "seatsLabel",
                headerName: "Seats",
                width: 95,
                minWidth: 88,
                cellStyle: { fontWeight: 600 } as ColDef<VacancyListItemDto>["cellStyle"],
            },
            {
                field: "reportingTo",
                headerName: "Reporting To",
                flex: 1.1,
                minWidth: 150,
            },
            {
                field: "salaryRangeLabel",
                headerName: "Salary Range",
                width: 140,
                minWidth: 125,
            },
            {
                field: "candidatesCount",
                headerName: "Candidates",
                width: 105,
                minWidth: 95,
                cellRenderer: (p: { value?: number }) => (
                    <Badge variant="secondary" className="tabular-nums">
                        {p.value ?? 0}
                    </Badge>
                ),
            },
            {
                field: "status",
                headerName: "Status",
                width: 105,
                minWidth: 95,
                cellRenderer: (p: { value?: string }) => (
                    <StatusPill status={p.value} />
                ),
            },
            {
                field: "jdStatus",
                headerName: "JD Status",
                width: 115,
                minWidth: 105,
                cellRenderer: (p: { value?: string }) => (
                    <StatusPill status={p.value} />
                ),
            },
            {
                field: "assignedHrLabel",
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
                } as ColDef<VacancyListItemDto>["cellStyle"],
            },
        ],
        [rowActions]
    );

    const quickFilterOptions = useMemo(
        () => [
            { value: "All", label: `All (${chipCounts.All})` },
            { value: "Active", label: `Active (${chipCounts.Active})` },
            { value: "On Hold", label: `On Hold (${chipCounts["On Hold"]})` },
            { value: "Filled", label: `Filled (${chipCounts.Filled})` },
            {
                value: "JD Pending",
                label: `JD Pending (${chipCounts["JD Pending"]})`,
            },
        ],
        [chipCounts]
    );

    const handleChipChange = useCallback(
        (val: string) => setChip(val as VacancyChipFilter),
        []
    );

    const handleSearchInputChange = useCallback(
        (e: React.ChangeEvent<HTMLInputElement>) =>
            onSearchChange(e.target.value),
        [onSearchChange]
    );

    const handleRowClicked = useCallback(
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

    const gridOptions = useMemo<Partial<GridOptions<VacancyListItemDto>>>(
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
        <div className="rec-vacancies-tab space-y-3">
            {canManage &&
                allSeatsFilledActiveVacancies.map(v => (
                    <Alert key={v.id}>
                        <AlertCircle className="h-4 w-4" />
                        <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
                            <span>
                                All seats for{" "}
                                <strong>
                                    {v.vacancyCode} ({v.position})
                                </strong>{" "}
                                are filled. Prompt: open Change Status to mark it
                                Filled.
                            </span>
                            <Button
                                size="sm"
                                onClick={() =>
                                    onOpenDrawer({
                                        type: "change-status",
                                        vacancy: v,
                                        presetNewStatus: "Filled",
                                    })
                                }
                            >
                                Open Change Status
                            </Button>
                        </AlertDescription>
                    </Alert>
                ))}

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
                        placeholder="Search Vacancy..."
                        aria-label="Search Vacancy"
                        value={search}
                        onChange={handleSearchInputChange}
                    />
                </div>
            </div>

            <div style={GRID_STYLE}>
                <DataTable
                    data={filteredVacancies}
                    columnDefs={columns}
                    loading={loading}
                    pageSize={25}
                    gridOptions={gridOptions}
                />
            </div>
        </div>
    );
});
