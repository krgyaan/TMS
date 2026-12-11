import {
    memo,
    useCallback,
    useEffect,
    useMemo,
    useState,
    type CSSProperties,
} from "react";
import type { ColDef, GridOptions, RowClickedEvent } from "ag-grid-community";
import { AlertCircle, Banknote, Search } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import DataTable from "@/components/ui/data-table";
import { Input } from "@/components/ui/input";
import { QuickFilter } from "@/components/ui/quick-filter";
import { createActionColumnRenderer } from "@/components/data-grid/renderers/ActionColumnRenderer";
import type { ActionItem } from "@/components/ui/ActionMenu";
import type { Candidate, Referral } from "../types";
import {
    buildEntityByIdMap,
    formatAmountOrPlaceholder,
    formatDdMmYyyy,
    isReferralDueWithin7Days,
} from "../utils";
import { StatusPill } from "./StatusPill";

export type ReferralsChipFilter =
    | "All"
    | "In Process"
    | "Joined"
    | "Incentive Due"
    | "Incentive Paid";

export interface EnrichedReferralRow {
    id: string;
    candidateId: string;
    candidateCode: string;
    candidateName: string;
    appliedRole: string;
    referrer: string;
    candidateStage: string;
    isJoined: boolean;
    joiningDateLabel: string;
    paymentDueDate: string | null;
    paymentDueDateLabel: string;
    referralAmountLabel: string;
    paymentStatus: string;
    paymentDateLabel: string;
    remarks: string;
    isSample?: boolean;
    isDueSoon: boolean;
    referral: Referral;
    candidate: Candidate | null;
}

interface ReferralsTabProps {
    referrals: Referral[];
    candidates: Candidate[];
    loading: boolean;
    canManage: boolean;
    search: string;
    onSearchChange: (q: string) => void;
    onSelectCandidate: (candidateId: string) => void;
    onUpdatePayout: (referral: Referral, candidate: Candidate | null) => void;
    onFilteredRowsChange?: (rows: EnrichedReferralRow[]) => void;
}

const GRID_STYLE: CSSProperties = { "--ag-cell-horizontal-padding": "8px" } as CSSProperties;
const ROW_STYLE = { cursor: "pointer" } as const;
const DEFAULT_COL_DEF: ColDef<EnrichedReferralRow> = {
    filter: false,
    sortable: true,
    resizable: true,
    cellStyle: { display: "flex", alignItems: "center" },
};

function matchesReferralChip(
    row: EnrichedReferralRow,
    target: ReferralsChipFilter
): boolean {
    if (target === "All") return true;
    if (target === "In Process") return !row.isJoined;
    if (target === "Joined") return row.isJoined;
    if (target === "Incentive Due")
        return row.isJoined && row.paymentStatus !== "Paid";
    if (target === "Incentive Paid") return row.paymentStatus === "Paid";
    return true;
}

/**
 * Referrals Tab (Section 6 Step 9 & Section 7) — O(C + R) Map enrichment & single-pass counts.
 */
export const ReferralsTab = memo(function ReferralsTab({
    referrals,
    candidates,
    loading,
    canManage,
    search,
    onSearchChange,
    onSelectCandidate,
    onUpdatePayout,
    onFilteredRowsChange,
}: ReferralsTabProps) {
    const [chip, setChip] = useState<ReferralsChipFilter>("All");

    const { enrichedRows, chipCounts, dueSoonRows } = useMemo(() => {
        const candMap = buildEntityByIdMap(candidates);
        const rows: EnrichedReferralRow[] = [];
        const dueSoon: EnrichedReferralRow[] = [];

        let inProcess = 0;
        let joined = 0;
        let incentiveDue = 0;
        let incentivePaid = 0;

        for (const ref of referrals) {
            const cand = candMap.get(ref.candidateId) ?? null;
            const isDueSoon = isReferralDueWithin7Days(
                ref.paymentDueDate,
                ref.paymentStatus
            );
            const isJoined =
                cand?.currentStatus === "Joined" || Boolean(ref.joiningDate);

            if (isJoined) {
                joined += 1;
                if (ref.paymentStatus !== "Paid") incentiveDue += 1;
            } else {
                inProcess += 1;
            }
            if (ref.paymentStatus === "Paid") incentivePaid += 1;

            const row: EnrichedReferralRow = {
                id: ref.id,
                candidateId: ref.candidateId,
                candidateCode: ref.candidateCode,
                candidateName: ref.candidateName,
                appliedRole: ref.appliedRole,
                referrer: ref.referrer,
                candidateStage:
                    cand?.currentStatus ||
                    (ref.joiningDate ? "Joined" : "In Process"),
                isJoined,
                joiningDateLabel: formatDdMmYyyy(ref.joiningDate),
                paymentDueDate: ref.paymentDueDate,
                paymentDueDateLabel: formatDdMmYyyy(ref.paymentDueDate),
                referralAmountLabel: formatAmountOrPlaceholder(
                    ref.referralAmount,
                    ref.isSample
                ),
                paymentStatus: ref.paymentStatus,
                paymentDateLabel: formatDdMmYyyy(ref.paymentDate),
                remarks: ref.remarks,
                isSample: ref.isSample,
                isDueSoon,
                referral: ref,
                candidate: cand,
            };

            rows.push(row);
            if (isDueSoon) dueSoon.push(row);
        }

        return {
            enrichedRows: rows,
            dueSoonRows: dueSoon,
            chipCounts: {
                All: rows.length,
                "In Process": inProcess,
                Joined: joined,
                "Incentive Due": incentiveDue,
                "Incentive Paid": incentivePaid,
            },
        };
    }, [referrals, candidates]);

    const filteredRows = useMemo(() => {
        const q = search.trim().toLowerCase();
        return enrichedRows.filter(r => {
            if (!matchesReferralChip(r, chip)) return false;
            if (!q) return true;
            return (
                r.candidateCode.toLowerCase().includes(q) ||
                r.candidateName.toLowerCase().includes(q) ||
                r.appliedRole.toLowerCase().includes(q) ||
                r.referrer.toLowerCase().includes(q) ||
                r.paymentStatus.toLowerCase().includes(q) ||
                r.remarks.toLowerCase().includes(q)
            );
        });
    }, [enrichedRows, chip, search]);

    useEffect(() => {
        onFilteredRowsChange?.(filteredRows);
    }, [filteredRows, onFilteredRowsChange]);

    const rowActions = useMemo<ActionItem<EnrichedReferralRow>[]>(
        () => [
            {
                label: "Update Payout",
                visible: () => canManage,
                onClick: row => onUpdatePayout(row.referral, row.candidate),
            },
            {
                label: "View Candidate",
                onClick: row => onSelectCandidate(row.candidateId),
            },
        ],
        [canManage, onUpdatePayout, onSelectCandidate]
    );

    const columns = useMemo<ColDef<EnrichedReferralRow>[]>(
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
                headerName: "Candidate",
                flex: 1.2,
                minWidth: 160,
                cellRenderer: (p: { data?: EnrichedReferralRow }) =>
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
                field: "referrer",
                headerName: "Referrer (Employee)",
                flex: 1.1,
                minWidth: 150,
                cellStyle: { fontWeight: 500 } as ColDef<EnrichedReferralRow>["cellStyle"],
            },
            {
                field: "candidateStage",
                headerName: "Candidate Stage",
                width: 145,
                minWidth: 130,
                cellRenderer: (p: { value?: string }) => (
                    <StatusPill status={p.value} />
                ),
            },
            {
                field: "joiningDateLabel",
                headerName: "Joining Date",
                width: 118,
                minWidth: 108,
            },
            {
                field: "paymentDueDate",
                headerName: "Payment Due (+90d)",
                width: 168,
                minWidth: 155,
                cellRenderer: (p: { data?: EnrichedReferralRow }) => {
                    const row = p.data;
                    if (!row || !row.paymentDueDate) {
                        return (
                            <span className="text-xs text-muted-foreground">
                                Pending Joining
                            </span>
                        );
                    }
                    return (
                        <div className="flex items-center gap-1.5">
                            <span className="font-mono text-xs font-semibold">
                                {row.paymentDueDateLabel}
                            </span>
                            {row.isDueSoon && (
                                <Badge
                                    variant="destructive"
                                    className="h-4 px-1 text-[10px]"
                                >
                                    Due ≤ 7d
                                </Badge>
                            )}
                        </div>
                    );
                },
            },
            {
                field: "referralAmountLabel",
                headerName: "Referral Amount",
                width: 135,
                minWidth: 120,
                cellStyle: { fontWeight: 600 } as ColDef<EnrichedReferralRow>["cellStyle"],
            },
            {
                field: "paymentStatus",
                headerName: "Payment Status",
                width: 130,
                minWidth: 118,
                cellRenderer: (p: { value?: string }) => (
                    <StatusPill status={p.value} />
                ),
            },
            {
                field: "paymentDateLabel",
                headerName: "Payment Date",
                width: 118,
                minWidth: 108,
            },
            {
                colId: "quickButton",
                headerName: "Action",
                filter: false,
                sortable: false,
                width: 145,
                minWidth: 135,
                cellRenderer: (p: { data?: EnrichedReferralRow }) => {
                    const row = p.data;
                    if (!row || !canManage) return "—";
                    return (
                        <Button
                            type="button"
                            size="sm"
                            variant={row.isDueSoon ? "default" : "outline"}
                            className="h-7 px-2.5 text-xs"
                            onClick={e => {
                                e.stopPropagation();
                                onUpdatePayout(row.referral, row.candidate);
                            }}
                        >
                            <Banknote className="mr-1.5 h-3.5 w-3.5" />
                            Update Payout
                        </Button>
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
                } as ColDef<EnrichedReferralRow>["cellStyle"],
            },
        ],
        [canManage, onUpdatePayout, rowActions]
    );

    const quickFilterOptions = useMemo(
        () => [
            { value: "All", label: `All (${chipCounts.All})` },
            {
                value: "In Process",
                label: `In Process (${chipCounts["In Process"]})`,
            },
            { value: "Joined", label: `Joined (${chipCounts.Joined})` },
            {
                value: "Incentive Due",
                label: `Incentive Due (${chipCounts["Incentive Due"]})`,
            },
            {
                value: "Incentive Paid",
                label: `Incentive Paid (${chipCounts["Incentive Paid"]})`,
            },
        ],
        [chipCounts]
    );

    const handleChipChange = useCallback(
        (v: string) => setChip(v as ReferralsChipFilter),
        []
    );

    const handleSearchInputChange = useCallback(
        (e: React.ChangeEvent<HTMLInputElement>) =>
            onSearchChange(e.target.value),
        [onSearchChange]
    );

    const handleRowClicked = useCallback(
        (event: RowClickedEvent<EnrichedReferralRow>) => {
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

    const gridOptions = useMemo<Partial<GridOptions<EnrichedReferralRow>>>(
        () => ({
            getRowId: params => params.data.id,
            rowHeight: 46,
            headerHeight: 40,
            rowBuffer: 10,
            getRowClass: params =>
                params.data?.isDueSoon
                    ? "bg-amber-500/10 font-medium"
                    : undefined,
            onRowClicked: handleRowClicked,
            rowStyle: ROW_STYLE,
            defaultColDef: DEFAULT_COL_DEF,
        }),
        [handleRowClicked]
    );

    const dueSoonSummary = useMemo(
        () =>
            dueSoonRows
                .map(
                    r =>
                        `${r.candidateCode} (${r.candidateName} → Referrer: ${r.referrer}, Due: ${r.paymentDueDateLabel})`
                )
                .join("; "),
        [dueSoonRows]
    );

    return (
        <div className="rec-referrals-tab space-y-3">
            {dueSoonRows.length > 0 && (
                <Alert className="border-amber-500/40 bg-amber-500/10">
                    <AlertCircle className="h-4 w-4 text-amber-600" />
                    <AlertDescription className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span>
                            <strong>
                                {dueSoonRows.length} Referral Payout(s)
                            </strong>{" "}
                            are due within 7 days (90-day post-joining milestone
                            reached): {dueSoonSummary}
                        </span>
                    </AlertDescription>
                </Alert>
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
                        placeholder="Search Referrals..."
                        aria-label="Search Referrals"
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
