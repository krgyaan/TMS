import { useEffect, useMemo, useState } from "react";

/* UI Components */
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { usePerformanceOutcomes, useStageMatrix, useTeamMemberBids } from "@/hooks/api/useTeamLeaderPerformance";
import type { StageMatrixDrilldownItem } from "./helpers/team-leader.types";
import { Popover, PopoverTrigger, PopoverContent } from "@/components/ui/popover";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { ROW_HELP_TEXT } from "../tender-executive/helpers/stage-matrix-help";

/* Icons */
import { Download, Calendar as CalendarIcon, Search, Trophy, XCircle, AlertTriangle, FileText, Clock, CheckCircle2, Briefcase, Eye, Info } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useUsersByRole } from "@/hooks/api/useUsers";
import type { TenderKpiKey } from "../tender-executive/helpers/tender-executive.types";
import { useNavigate, useSearchParams } from "react-router-dom";
import { paths } from "@/app/routes/paths";
import { Combobox } from "@/components/form/SelectField";

/* ================================
   HELPERS
================================ */
function isDateString(value: string | null): value is string {
    return !!value && /^\d{4}-\d{2}-\d{2}$/.test(value);
}

function parsePositiveId(value: string | null): number | null {
    const id = Number(value);
    return value !== null && Number.isInteger(id) && id > 0 ? id : null;
}

const isKpiKey = (value: string | null): value is TenderKpiKey =>
    !!value && ["ALLOCATED", "PENDING", "APPROVED", "REJECTED", "BID", "MISSED", "RESULT_AWAITED", "WON", "LOST", "DISQUALIFIED"].includes(value);

const formatCurrency = (amount: number) => {
    return new Intl.NumberFormat("en-IN", {
        style: "currency",
        currency: "INR",
        maximumFractionDigits: 0,
    }).format(amount);
};

const formatLabel = (label: string) => {
    return label
        .split("_")
        .map(word => word.charAt(0).toUpperCase() + word.slice(1))
        .join(" ");
};

const STAGE_ROW_TYPE_MAP: Record<string, string> = {
    done: "success",
    onTime: "default",
    late: "warning",
    pending: "default",
    notApplicable: "destructive",
};

interface KpiItem {
    key: TenderKpiKey;
    label: string;
    count: number;
    icon: LucideIcon;
    color: string;
    bg: string;
}

/* ================================
   MAIN PAGE COMPONENT
================================ */

export default function TeamLeaderPerformance() {
    const [searchParams, setSearchParams] = useSearchParams();
    const navigate = useNavigate();

    const userId = parsePositiveId(searchParams.get("userId"));
    const rawFromDate = searchParams.get("fromDate");
    const rawToDate = searchParams.get("toDate");
    const fromDate = isDateString(rawFromDate) ? rawFromDate : null;
    const toDate = isDateString(rawToDate) ? rawToDate : null;
    const rawMetric = searchParams.get("metric");
    const selectedMetric = isKpiKey(rawMetric) ? rawMetric : null;

    const setFilterParam = (key: string, value: string | null) => {
        setSearchParams(
            prev => {
                const next = new URLSearchParams(prev);
                if (value) next.set(key, value);
                else next.delete(key);
                return next;
            },
            { replace: true }
        );
    };

    const setSelectedMetric = (value: TenderKpiKey | null) => setFilterParam("metric", value);

    /* Draft filters — applied to URL only on Submit */
    const [draftUserId, setDraftUserId] = useState<number | null>(userId);
    const [draftFromDate, setDraftFromDate] = useState<string | null>(fromDate);
    const [draftToDate, setDraftToDate] = useState<string | null>(toDate);

    /* Keep drafts in sync when URL changes externally (back/forward, shared link) */
    useEffect(() => {
        setDraftUserId(userId);
        setDraftFromDate(fromDate);
        setDraftToDate(toDate);
    }, [userId, fromDate, toDate]);

    const dateError = draftFromDate && draftToDate && draftFromDate > draftToDate ? "From Date must be on or before To Date" : null;
    const canSubmit = !!draftUserId && !!draftFromDate && !!draftToDate && !dateError;

    const handleSubmit = () => {
        if (!draftUserId || !draftFromDate || !draftToDate || dateError) return;

        setSearchParams(
            prev => {
                const next = new URLSearchParams(prev);
                next.set("userId", String(draftUserId));
                next.set("fromDate", draftFromDate);
                next.set("toDate", draftToDate);
                return next;
            },
            { replace: true }
        );
    };

    const { data: users } = useUsersByRole(3);

    const query = { userId, fromDate, toDate };
    const isReady = !!userId && !!fromDate && !!toDate;

    const { data: outcomes } = usePerformanceOutcomes(query);
    const { data: stageMatrix } = useStageMatrix(query);
    const { data: teamMembers = [] } = useTeamMemberBids(query);

    const STAGES = stageMatrix?.stages ?? [];
    const STAGE_MATRIX = stageMatrix?.rows ?? [];

    const tenders = useMemo(() => {
        const tendersByKpi = outcomes?.tendersByKpi;

        if (!tendersByKpi) return [];

        // ALL view → deduplicated
        if (!selectedMetric) {
            const map = new Map<number, (typeof tendersByKpi)[TenderKpiKey][number]>();

            Object.values(tendersByKpi).forEach(list => {
                list.forEach(tender => {
                    if (!map.has(tender.id)) {
                        map.set(tender.id, tender);
                    }
                });
            });

            return Array.from(map.values());
        }

        return tendersByKpi[selectedMetric] ?? [];
    }, [outcomes, selectedMetric]);

    const renderKpiCard = (kpi: KpiItem) => {
        const isSelected = selectedMetric === kpi.key;

        return (
            <button
                key={kpi.key}
                onClick={() => setSelectedMetric(kpi.key)}
                className={`
                group relative overflow-hidden
                flex flex-col
                p-5 rounded-2xl border
                transition-all duration-300 ease-out
                hover:-translate-y-1 hover:shadow-xl
                ${
                    isSelected
                        ? "bg-gradient-to-br from-primary/10 to-primary/5 border-primary/40 ring-2 ring-primary/50"
                        : "bg-card/80 backdrop-blur border-border hover:border-primary/30"
                }
            `}
            >
                {/* Glow Accent */}
                <div className="absolute inset-0 opacity-0 group-hover:opacity-100 transition bg-gradient-to-br from-primary/10 via-transparent to-transparent" />

                {/* KPI Row */}
                <div className="relative flex items-center gap-3">
                    <div className={`p-2.5 rounded-xl ${kpi.bg} shadow-sm`}>
                        <kpi.icon className={`h-4 w-4 ${kpi.color}`} />
                    </div>

                    <span className="text-[11px] tracking-wide font-semibold text-muted-foreground uppercase whitespace-nowrap">{kpi.label}</span>

                    <span className="ml-auto text-2xl font-bold tracking-tight">{kpi.count}</span>
                </div>

                {/* Selection Bar */}
                {isSelected && <div className="absolute bottom-0 left-0 h-1 w-full bg-primary rounded-t-full" />}
            </button>
        );
    };

    const PRE_BID_KPIS = useMemo<KpiItem[]>(() => {
        if (!outcomes) return [];

        return [
            {
                key: "ALLOCATED",
                label: "Allocated",
                count: outcomes.allocated,
                icon: Briefcase,
                color: "text-indigo-600",
                bg: "bg-indigo-50",
            },
            {
                key: "APPROVED",
                label: "Approved",
                count: outcomes.approved,
                icon: CheckCircle2,
                color: "text-emerald-600",
                bg: "bg-emerald-50",
            },
            {
                key: "REJECTED",
                label: "Rejected",
                count: outcomes.rejected,
                icon: XCircle,
                color: "text-red-600",
                bg: "bg-red-50",
            },
            {
                key: "PENDING",
                label: "Pending",
                count: outcomes.pending,
                icon: Clock,
                color: "text-amber-600",
                bg: "bg-amber-50",
            },
        ];
    }, [outcomes]);

    const POST_BID_KPIS = useMemo<KpiItem[]>(() => {
        if (!outcomes) return [];

        return [
            {
                key: "BID",
                label: "Bid",
                count: outcomes.bid,
                icon: FileText,
                color: "text-sky-600",
                bg: "bg-sky-50",
            },
            {
                key: "MISSED",
                label: "Missed",
                count: outcomes.missed,
                icon: AlertTriangle,
                color: "text-rose-600",
                bg: "bg-rose-50",
            },
            {
                key: "DISQUALIFIED",
                label: "Disqualified",
                count: outcomes.disqualified,
                icon: AlertTriangle,
                color: "text-orange-600",
                bg: "bg-orange-50",
            },
            {
                key: "RESULT_AWAITED",
                label: "Result Awaited",
                count: outcomes.resultAwaited,
                icon: FileText,
                color: "text-blue-600",
                bg: "bg-blue-50",
            },
            {
                key: "LOST",
                label: "Lost",
                count: outcomes.lost,
                icon: XCircle,
                color: "text-red-600",
                bg: "bg-red-50",
            },
            {
                key: "WON",
                label: "Won",
                count: outcomes.won,
                icon: Trophy,
                color: "text-emerald-600",
                bg: "bg-emerald-50",
            },
        ];
    }, [outcomes]);

    return (
        <div className="min-h-screen bg-muted/10 pb-12">
            <div className="mx-auto max-w-7xl p-6 space-y-8">
                {/* ===== HEADER & FILTERS ===== */}
                <div className="flex flex-col md:flex-row gap-6 justify-between items-start md:items-center">
                    <div>
                        <h1 className="text-3xl font-bold tracking-tight">Team Leader Performance Report</h1>
                        <p className="text-muted-foreground mt-1">Analyze tender outcomes, stage velocity, and executive scoring.</p>
                    </div>
                    <div className="flex items-center gap-2">
                        <Button variant="outline">
                            <Download className="mr-2 h-4 w-4" /> Export Report
                        </Button>
                    </div>
                </div>

                <Card className="shadow-sm">
                    <CardContent className="p-6">
                        <div className="grid grid-cols-1 md:grid-cols-4 gap-4 items-end">
                            <div className="space-y-2">
                                <label className="text-sm font-medium">Team Leader</label>
                                <Combobox
                                    value={draftUserId ? draftUserId.toString() : ""}
                                    onChange={v => setDraftUserId(v ? Number(v) : null)}
                                    options={users?.map(u => ({ id: u.id.toString(), name: `${u.name} ${u?.team ?? ""}`.trim() })) ?? []}
                                    placeholder="Select User"
                                />
                            </div>
                            <div className="space-y-2">
                                <label className="text-sm font-medium">From Date</label>
                                <div className="relative">
                                    <CalendarIcon className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
                                    <Input
                                        type="date"
                                        className="pl-9"
                                        value={draftFromDate ?? ""}
                                        onChange={e => setDraftFromDate(e.target.value || null)}
                                    />
                                </div>
                            </div>
                            <div className="space-y-2">
                                <label className="text-sm font-medium">To Date</label>
                                <div className="relative">
                                    <CalendarIcon className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
                                    <Input
                                        type="date"
                                        className="pl-9"
                                        value={draftToDate ?? ""}
                                        onChange={e => setDraftToDate(e.target.value || null)}
                                    />
                                </div>
                            </div>
                            <Button onClick={handleSubmit} disabled={!canSubmit} className="w-full">
                                <Search className="mr-2 h-4 w-4" /> Submit
                            </Button>
                        </div>

                        {(dateError || !canSubmit) && (
                            <p className="mt-3 text-sm text-destructive">{dateError ?? "Select a Team Leader and a date range to view the report."}</p>
                        )}
                    </CardContent>
                </Card>

                {/* ===== KPI CARDS ===== */}
                <div className="space-y-6">
                    <div>
                        <h3 className="text-sm font-semibold text-muted-foreground mb-3 uppercase">Pre-Bid</h3>
                        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">{PRE_BID_KPIS.map(renderKpiCard)}</div>
                    </div>

                    <Separator />

                    <div>
                        <h3 className="text-sm font-semibold text-muted-foreground mb-3 uppercase">Post-Bid</h3>
                        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">{POST_BID_KPIS.map(renderKpiCard)}</div>
                    </div>
                </div>

                {/* ===== TEAM MEMBER BIDS ===== */}
                {isReady && (
                    <Card className="shadow-sm border-0 ring-1 ring-border/50">
                        <CardHeader className="flex flex-row items-center justify-between pb-4">
                            <div>
                                <CardTitle className="text-lg flex items-center gap-2">
                                    Team Members — Tenders Bid
                                    <Badge variant="secondary">{teamMembers.length}</Badge>
                                </CardTitle>
                            </div>
                        </CardHeader>
                        <CardContent className="p-0">
                            <Table>
                                <TableHeader className="bg-muted/50">
                                    <TableRow>
                                        <TableHead>Member</TableHead>
                                        <TableHead>Role</TableHead>
                                        <TableHead className="text-right">Tenders Assigned</TableHead>
                                        <TableHead className="text-right">Tenders Bid</TableHead>
                                        <TableHead className="text-right">Assigned Value</TableHead>
                                        <TableHead className="text-right">Bid Value</TableHead>
                                        <TableHead className="text-right">Won Value</TableHead>
                                        <TableHead className="text-right">Lost Value</TableHead>
                                    </TableRow>
                                </TableHeader>
                                <TableBody>
                                    {teamMembers.length === 0 ? (
                                        <TableRow>
                                            <TableCell colSpan={8} className="text-center text-muted-foreground py-6">
                                                No executive members found for this team.
                                            </TableCell>
                                        </TableRow>
                                    ) : (
                                        teamMembers.map(member => (
                                            <TableRow key={member.id}>
                                                <TableCell className="font-medium">{member.name}</TableCell>
                                                <TableCell>{member.role}</TableCell>
                                                <TableCell className="text-right">{member.assigned}</TableCell>
                                                <TableCell className="text-right font-semibold">{member.bid}</TableCell>
                                                <TableCell className="text-right">{formatCurrency(member.assignedValue)}</TableCell>
                                                <TableCell className="text-right font-semibold">{formatCurrency(member.bidValue)}</TableCell>
                                                <TableCell className="text-right font-semibold text-emerald-600">{formatCurrency(member.wonValue)}</TableCell>
                                                <TableCell className="text-right font-semibold text-red-600">{formatCurrency(member.lostValue)}</TableCell>
                                            </TableRow>
                                        ))
                                    )}
                                </TableBody>
                            </Table>
                        </CardContent>
                    </Card>
                )}

                {/* ===== TENDER LIST TABLE ===== */}
                <Card className="shadow-sm border-0 ring-1 ring-border/50">
                    <CardHeader className="flex flex-row items-center justify-between pb-4">
                        <div>
                            <CardTitle className="text-lg flex items-center gap-2">
                                {[...PRE_BID_KPIS, ...POST_BID_KPIS].find(k => k.key === selectedMetric)?.label} Tenders
                                <Badge variant="secondary">{tenders.length}</Badge>
                            </CardTitle>
                        </div>
                        <div className="relative w-64 hidden sm:block">
                            <Search className="absolute left-2 top-2.5 h-4 w-4 text-muted-foreground" />
                            <Input placeholder="Search tenders..." className="pl-8 h-9" />
                        </div>
                    </CardHeader>
                    <CardContent className="p-0">
                        <Table>
                            <TableHeader className="bg-muted/50">
                                <TableRow>
                                    <TableHead>Tender No</TableHead>
                                    <TableHead>Organization</TableHead>
                                    <TableHead>Tender Name</TableHead>
                                    <TableHead className="text-right">Value</TableHead>
                                    <TableHead>Status</TableHead>
                                    <TableHead className="text-right">Action</TableHead>
                                </TableRow>
                            </TableHeader>
                            <TableBody>
                                {tenders.map(tender => (
                                    <TableRow key={tender.id}>
                                        <TableCell className="font-medium text-muted-foreground">{tender.tenderNo}</TableCell>
                                        <TableCell>{tender.organizationName}</TableCell>
                                        <TableCell className="max-w-[300px] truncate" title={tender.tenderName ?? undefined}>
                                            {tender.tenderName}
                                        </TableCell>
                                        <TableCell className="text-right font-medium">{formatCurrency(tender.value)}</TableCell>
                                        <TableCell>
                                            <Badge variant={tender.statusBucket === "WON" ? "default" : tender.statusBucket === "LOST" ? "destructive" : "secondary"}>{tender.statusBucket}</Badge>
                                        </TableCell>
                                        <TableCell className="text-right">
                                            <Button variant="ghost" size="sm" className="h-8 w-8 p-0" onClick={() => navigate(paths.tendering.tenderView(tender.id))}>
                                                <Eye className="h-4 w-4 text-muted-foreground" />
                                            </Button>
                                        </TableCell>
                                    </TableRow>
                                ))}
                            </TableBody>
                        </Table>
                    </CardContent>
                </Card>

                {/* ===== STAGE MATRIX / KANBAN METRICS ===== */}
                <div className="space-y-4">
                    <div className="flex items-center justify-between">
                        <div className="space-y-1">
                            <h2 className="text-xl font-bold flex items-center gap-2">
                                <Briefcase className="h-5 w-5 text-primary" />
                                Stage Efficiency Matrix
                            </h2>
                            <p className="text-sm text-muted-foreground">Detailed breakdown of tender counts per stage and status.</p>
                        </div>
                    </div>

                    <Card className="shadow-sm border-0 ring-1 ring-border/50 overflow-hidden pt-0 mt-0">
                        <div className="overflow-x-auto">
                            <Table className="min-w-[1000px] border-collapse">
                                <TableHeader className="bg-muted/30">
                                    <TableRow className="hover:bg-muted/30 border-b border-border/60">
                                        <TableHead className="w-[150px] font-bold text-foreground bg-muted/30 sticky left-0 z-10 border-r">Metric / Stage</TableHead>
                                        {STAGES.map((stage, i) => (
                                            <TableHead key={i} className="text-center text-xs uppercase font-semibold text-muted-foreground w-[90px]">
                                                <div className="flex items-center justify-center gap-1">
                                                    {formatLabel(stage)}
                                                    {/* <Tooltip>
                                                        <TooltipTrigger>
                                                            <Info className="h-3 w-3 text-muted-foreground" />
                                                        </TooltipTrigger>
                                                        <TooltipContent>
                                                            <p className="text-xs max-w-xs">{STAGE_HELP_TEXT[stage] ?? "No description available"}</p>
                                                        </TooltipContent>
                                                    </Tooltip> */}
                                                </div>
                                            </TableHead>
                                        ))}
                                    </TableRow>
                                </TableHeader>
                                <TableBody>
                                    {STAGE_MATRIX.map((row, i) => {
                                        const rowType = STAGE_ROW_TYPE_MAP[row.key];
                                        return (
                                            <TableRow
                                                key={i}
                                                className={`
                                            ${row.label === "Approved" ? "bg-primary/5" : ""} 
                                            hover:bg-muted/20
                                        `}
                                            >
                                                <TableCell
                                                    className={`
                                                font-semibold sticky left-0 z-10 border-r bg-background
                                                ${rowType === "info" ? "text-primary" : ""}
                                                ${rowType === "success" ? "text-emerald-600" : ""}
                                                ${rowType === "warning" ? "text-amber-600" : ""}
                                                ${rowType === "destructive" ? "text-destructive" : ""}
                                            `}
                                                >
                                                    <div className="flex items-center gap-2">
                                                        {row.label}
                                                        <Tooltip>
                                                            <TooltipTrigger>
                                                                <Info className="h-3 w-3 text-muted-foreground" />
                                                            </TooltipTrigger>
                                                            <TooltipContent>
                                                                <p className="text-xs">{ROW_HELP_TEXT[row.key] ?? ""}</p>
                                                            </TooltipContent>
                                                        </Tooltip>
                                                    </div>
                                                </TableCell>
                                                {row.data.map((val, j) => (
                                                    <TableCell key={j} className="text-center p-2">
                                                        {val !== null ? (
                                                            (() => {
                                                                const drilldown = row.drilldown?.[j] ?? [];

                                                                return (
                                                                    <Popover>
                                                                        <PopoverTrigger asChild>
                                                                            <div
                                                                                className={`
                                                                                mx-auto flex items-center justify-center w-8 h-8 rounded-full text-sm cursor-pointer font-bold
                                                                                ${rowType === "success" ? "bg-emerald-100/70 text-emerald-700" : ""}   // onTime
                                                                                ${rowType === "completed" ? "bg-green-100/70 text-green-700" : ""}    // done
                                                                                ${rowType === "warning" ? "bg-amber-100/70 text-amber-700" : ""}      // late
                                                                                ${rowType === "info" ? "bg-sky-100/70 text-sky-700" : ""}             // pending
                                                                                ${rowType === "destructive" ? "bg-destructive/10 text-destructive" : ""} // overdue
                                                                                ${rowType === "default" ? "bg-muted text-muted-foreground" : ""}   // notApplicable
                                                                            `}
                                                                            >
                                                                                {val}
                                                                            </div>
                                                                        </PopoverTrigger>

                                                                        <PopoverContent className="w-80 max-h-72 overflow-auto">
                                                                            <div className="space-y-2">
                                                                                <div className="font-semibold text-sm">
                                                                                    {row.label} — {formatLabel(STAGES[j])}
                                                                                </div>

                                                                                {drilldown.length === 0 ? (
                                                                                    <p className="text-xs text-muted-foreground">No tenders</p>
                                                                                ) : (
                                                                                    drilldown.map((t: StageMatrixDrilldownItem) => (
                                                                                        <div key={t.tenderId} className="border-b pb-2 text-xs space-y-1">
                                                                                            <div className="font-medium">{t.tenderNo ?? `Tender #${t.tenderId}`}</div>

                                                                                            {t.tenderName && <div className="text-muted-foreground truncate">{t.tenderName}</div>}

                                                                                            {t.deadline && (
                                                                                                <div className="text-muted-foreground">
                                                                                                    Due: {new Date(t.deadline).toLocaleDateString()}
                                                                                                </div>
                                                                                            )}

                                                                                            {t.daysOverdue !== null && (
                                                                                                <div className="text-red-600 font-medium">{t.daysOverdue} days overdue</div>
                                                                                            )}

                                                                                            {t.meta && Object.keys(t.meta).length > 0 && (
                                                                                                <div className="italic text-muted-foreground">
                                                                                                    {Object.entries(t.meta)
                                                                                                        .map(([k, v]) => `${k}: ${v}`)
                                                                                                        .join(", ")}
                                                                                                </div>
                                                                                            )}
                                                                                        </div>
                                                                                    ))
                                                                                )}
                                                                            </div>
                                                                        </PopoverContent>
                                                                    </Popover>
                                                                );
                                                            })()
                                                        ) : (
                                                            <span className="text-muted-foreground/20 text-xl">·</span>
                                                        )}
                                                    </TableCell>
                                                ))}
                                            </TableRow>
                                        );
                                    })}

                                    {/* Summary Percentages */}
                                    {/* {summary.map((row, i) => (
                                        <TableRow key={`sum-${i}`} className="bg-muted/10 border-t-2 border-border/50">
                                            <TableCell className="font-medium text-xs uppercase tracking-wide text-muted-foreground sticky left-0 z-10 border-r bg-muted/10">
                                                {row.label}
                                            </TableCell>
                                            {row.data.map((val, j) => (
                                                <TableCell key={j} className="text-center text-xs font-medium text-muted-foreground">
                                                    {val || "-"}
                                                </TableCell>
                                            ))}
                                        </TableRow>
                                    ))} */}
                                </TableBody>
                            </Table>
                        </div>
                    </Card>
                </div>
            </div>
        </div>
    );
}
