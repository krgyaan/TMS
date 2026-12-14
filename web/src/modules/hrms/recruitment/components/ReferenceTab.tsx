import {
    memo,
    useCallback,
    useEffect,
    useMemo,
    useState,
    type CSSProperties,
} from "react";
import type { ColDef, GridOptions } from "ag-grid-community";
import { Building2, Copy, MapPin, Search, SearchCheck } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import DataTable from "@/components/ui/data-table";
import { Input } from "@/components/ui/input";
import { QuickFilter } from "@/components/ui/quick-filter";
import { toast } from "sonner";
import type {
    SearchLogReference,
    TargetCompanyReference,
    Vacancy,
} from "../types";
import { formatDdMmYyyy } from "../utils";

export type ReferenceSubView = "locations" | "target-companies" | "search-log";

export interface ReferenceLocationRow {
    location: string;
    vacanciesCount: number;
    source: string;
}

interface ReferenceTabProps {
    locations: string[];
    vacancies: Vacancy[];
    targetCompanies: TargetCompanyReference[];
    searchLogs: SearchLogReference[];
    loading: boolean;
    search: string;
    onSearchChange: (q: string) => void;
    onExportSnapshotChange?: (payload: {
        subView: ReferenceSubView;
        locations: ReferenceLocationRow[];
        companies: TargetCompanyReference[];
        logs: SearchLogReference[];
    }) => void;
}

const GRID_STYLE: CSSProperties = { "--ag-cell-horizontal-padding": "8px" } as CSSProperties;
const DEFAULT_COL_DEF = {
    filter: false,
    sortable: true,
    resizable: true,
    cellStyle: { display: "flex", alignItems: "center" },
};

const LOCATION_GRID_OPTIONS: Partial<GridOptions<ReferenceLocationRow>> = {
    getRowId: params => params.data.location,
    rowHeight: 44,
    headerHeight: 40,
    rowBuffer: 10,
    defaultColDef: DEFAULT_COL_DEF,
};

const COMPANY_GRID_OPTIONS: Partial<GridOptions<TargetCompanyReference>> = {
    getRowId: params => params.data.id,
    rowHeight: 44,
    headerHeight: 40,
    rowBuffer: 10,
    defaultColDef: DEFAULT_COL_DEF,
};

const SEARCH_LOG_GRID_OPTIONS: Partial<GridOptions<SearchLogReference>> = {
    getRowId: params => params.data.id,
    rowHeight: 44,
    headerHeight: 40,
    rowBuffer: 10,
    defaultColDef: DEFAULT_COL_DEF,
};

/**
 * Reference Tab (Section 7) — O(V + L log L) Map/Set aggregation instead of nested filters.
 */
export const ReferenceTab = memo(function ReferenceTab({
    locations,
    vacancies,
    targetCompanies,
    searchLogs,
    loading,
    search,
    onSearchChange,
    onExportSnapshotChange,
}: ReferenceTabProps) {
    const [subView, setSubView] = useState<ReferenceSubView>("locations");

    const locationRows = useMemo<ReferenceLocationRow[]>(() => {
        const referenceSet = new Set<string>(locations);
        const displayByNormalized = new Map<string, string>();
        const vacancyCountByNormalized = new Map<string, number>();

        for (const loc of locations) {
            const trimmed = loc.trim();
            if (trimmed) {
                displayByNormalized.set(trimmed.toLowerCase(), trimmed);
            }
        }

        for (const v of vacancies) {
            const trimmed = v.location?.trim();
            if (!trimmed) continue;
            const norm = trimmed.toLowerCase();
            if (!displayByNormalized.has(norm)) {
                displayByNormalized.set(norm, trimmed);
            }
            vacancyCountByNormalized.set(
                norm,
                (vacancyCountByNormalized.get(norm) || 0) + 1
            );
        }

        return Array.from(displayByNormalized.entries())
            .sort((a, b) => a[1].localeCompare(b[1]))
            .map(([norm, loc]) => ({
                location: loc,
                vacanciesCount: vacancyCountByNormalized.get(norm) || 0,
                source: referenceSet.has(loc)
                    ? "Reference List"
                    : "Vacancy Entry",
            }));
    }, [locations, vacancies]);

    const q = search.trim().toLowerCase();

    const filteredLocations = useMemo(
        () =>
            q
                ? locationRows.filter(
                      r =>
                          r.location.toLowerCase().includes(q) ||
                          r.source.toLowerCase().includes(q)
                  )
                : locationRows,
        [locationRows, q]
    );

    const filteredCompanies = useMemo(
        () =>
            q
                ? targetCompanies.filter(
                      c =>
                          c.companyName.toLowerCase().includes(q) ||
                          c.industry.toLowerCase().includes(q) ||
                          c.typicalRoles.toLowerCase().includes(q) ||
                          c.headquarters.toLowerCase().includes(q) ||
                          c.notes.toLowerCase().includes(q)
                  )
                : targetCompanies,
        [targetCompanies, q]
    );

    const filteredLogs = useMemo(
        () =>
            q
                ? searchLogs.filter(
                      l =>
                          l.vacancyCode.toLowerCase().includes(q) ||
                          l.position.toLowerCase().includes(q) ||
                          l.portal.toLowerCase().includes(q) ||
                          l.booleanString.toLowerCase().includes(q) ||
                          l.loggedBy.toLowerCase().includes(q)
                  )
                : searchLogs,
        [searchLogs, q]
    );

    useEffect(() => {
        onExportSnapshotChange?.({
            subView,
            locations: filteredLocations,
            companies: filteredCompanies,
            logs: filteredLogs,
        });
    }, [
        subView,
        filteredLocations,
        filteredCompanies,
        filteredLogs,
        onExportSnapshotChange,
    ]);

    const locationCols = useMemo<ColDef<ReferenceLocationRow>[]>(
        () => [
            {
                field: "location",
                headerName: "Location Name",
                flex: 1.5,
                minWidth: 180,
                cellRenderer: (p: { value?: string }) => (
                    <span className="inline-flex items-center gap-1.5 font-medium">
                        <MapPin className="h-3.5 w-3.5 text-primary" />
                        {p.value || "—"}
                    </span>
                ),
            },
            {
                field: "vacanciesCount",
                headerName: "Linked Vacancies",
                width: 145,
                cellRenderer: (p: { value?: number }) => (
                    <Badge variant="secondary" className="tabular-nums">
                        {p.value ?? 0}
                    </Badge>
                ),
            },
            {
                field: "source",
                headerName: "List Source",
                width: 150,
                cellRenderer: (p: { value?: string }) => (
                    <Badge variant="outline">{p.value || "Reference"}</Badge>
                ),
            },
        ],
        []
    );

    const companyCols = useMemo<ColDef<TargetCompanyReference>[]>(
        () => [
            {
                field: "companyName",
                headerName: "Target Company",
                flex: 1.2,
                minWidth: 180,
                cellRenderer: (p: { value?: string }) => (
                    <span className="inline-flex items-center gap-1.5 font-medium">
                        <Building2 className="h-3.5 w-3.5 text-primary" />
                        {p.value || "—"}
                    </span>
                ),
            },
            {
                field: "industry",
                headerName: "Industry",
                flex: 1.1,
                minWidth: 165,
            },
            {
                field: "typicalRoles",
                headerName: "Typical Roles Sourced",
                flex: 1.5,
                minWidth: 210,
            },
            {
                field: "headquarters",
                headerName: "HQ / Cluster",
                width: 145,
                minWidth: 125,
            },
            {
                field: "notes",
                headerName: "Sourcing Notes",
                flex: 1.4,
                minWidth: 200,
                cellClass: "text-xs text-muted-foreground",
            },
        ],
        []
    );

    const searchLogCols = useMemo<ColDef<SearchLogReference>[]>(
        () => [
            {
                field: "loggedDate",
                headerName: "Date",
                width: 115,
                valueFormatter: p => formatDdMmYyyy(p.value),
            },
            {
                field: "vacancyCode",
                headerName: "Vacancy Code",
                width: 120,
                cellClass: "font-mono text-xs font-semibold text-primary",
            },
            {
                field: "position",
                headerName: "Position",
                flex: 1.1,
                minWidth: 165,
            },
            {
                field: "portal",
                headerName: "Portal",
                width: 140,
                cellRenderer: (p: { value?: string }) => (
                    <Badge variant="outline">{p.value || "Resdex"}</Badge>
                ),
            },
            {
                field: "booleanString",
                headerName: "Boolean Search String",
                flex: 2,
                minWidth: 260,
                cellClass: "font-mono text-xs",
            },
            {
                field: "profilesFound",
                headerName: "Profiles Found",
                width: 125,
                cellRenderer: (p: { value?: number }) => (
                    <Badge variant="secondary" className="tabular-nums">
                        {p.value ?? 0}
                    </Badge>
                ),
            },
            {
                field: "loggedBy",
                headerName: "Logged By",
                width: 140,
            },
            {
                colId: "copyBoolean",
                headerName: "Copy",
                filter: false,
                sortable: false,
                width: 82,
                cellRenderer: (p: { data?: SearchLogReference }) =>
                    p.data ? (
                        <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="h-7 px-2 text-xs"
                            onClick={() => {
                                navigator.clipboard?.writeText(
                                    p.data!.booleanString
                                );
                                toast.success("Boolean string copied");
                            }}
                        >
                            <Copy className="h-3.5 w-3.5" />
                            <span className="sr-only">Copy boolean string</span>
                        </Button>
                    ) : (
                        "—"
                    ),
            },
        ],
        []
    );

    const subViewOptions = useMemo(
        () => [
            {
                value: "locations",
                label: `Location List (${locationRows.length})`,
            },
            {
                value: "target-companies",
                label: `Target Companies (${targetCompanies.length})`,
            },
            {
                value: "search-log",
                label: `Search Log (${searchLogs.length})`,
            },
        ],
        [locationRows.length, targetCompanies.length, searchLogs.length]
    );

    const handleSubViewChange = useCallback(
        (v: string) => setSubView(v as ReferenceSubView),
        []
    );

    const handleSearchInputChange = useCallback(
        (e: React.ChangeEvent<HTMLInputElement>) =>
            onSearchChange(e.target.value),
        [onSearchChange]
    );

    return (
        <div className="rec-reference-tab space-y-3">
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
                        placeholder="Search Reference Lists..."
                        aria-label="Search Reference Lists"
                        value={search}
                        onChange={handleSearchInputChange}
                    />
                </div>
            </div>

            <div className="flex items-center gap-2 rounded-md border bg-muted/20 px-3 py-2 text-xs text-muted-foreground">
                <SearchCheck className="h-4 w-4 shrink-0 text-primary" />
                <span>
                    Read-only recruitment reference lists (Locations, Target
                    Companies, and Resdex Search Log). New Boolean search
                    strings saved via{" "}
                    <strong>Vacancies → Update Progress</strong> automatically
                    appear in the Search Log.
                </span>
            </div>

            <div style={GRID_STYLE}>
                {subView === "locations" && (
                    <DataTable
                        data={filteredLocations}
                        columnDefs={locationCols}
                        loading={loading}
                        pageSize={25}
                        gridOptions={LOCATION_GRID_OPTIONS}
                    />
                )}
                {subView === "target-companies" && (
                    <DataTable
                        data={filteredCompanies}
                        columnDefs={companyCols}
                        loading={loading}
                        pageSize={25}
                        gridOptions={COMPANY_GRID_OPTIONS}
                    />
                )}
                {subView === "search-log" && (
                    <DataTable
                        data={filteredLogs}
                        columnDefs={searchLogCols}
                        loading={loading}
                        pageSize={25}
                        gridOptions={SEARCH_LOG_GRID_OPTIONS}
                    />
                )}
            </div>
        </div>
    );
});
