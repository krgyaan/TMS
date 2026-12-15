import { useEffect, useState, useMemo, useCallback } from "react";
import { useLocation, useNavigate } from "react-router-dom";

/* UI Components */
import { Card, CardContent, CardHeader, CardTitle, CardDescription, CardAction } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Combobox } from "@/components/form/SelectField";
import CustomerTenderTable from "./components/CustomerTenderTable";
import CustomerBarChart from "./components/CustomerBarChart";
import CustomerDonutChart from "./components/CustomerDonutChart";

/* Icons */
import { Filter, Download, Calendar as CalendarIcon } from "lucide-react";

/* Custom Hooks */
import { useItemHeadings } from "@/hooks/api/useItemHeadings";
import { useCustomerPerformance } from "@/hooks/api/useCustomerPerformance";
import { useOrganizationsTrue } from "@/hooks/api/useOrganizations";
import { useTeams } from "@/hooks/api/useTeams";

import type { CustomerPerformanceParams } from "./helpers/customer-performance.types";

/* ================================
   HELPERS
=============================== */
const titleCase = (str: string): string => {
    return str.replace(/_/g, " ").replace(/\w\S*/g, txt => txt.charAt(0).toUpperCase() + txt.substr(1).toLowerCase());
};

const getGpColor = (gp: number | null | undefined): string => {
    if (gp === null || gp === undefined) return "text-muted-foreground";
    if (gp >= 20) return "text-green-600";
    if (gp >= 10) return "text-blue-600";
    if (gp >= 0) return "text-yellow-600";
    return "text-red-600";
};

const AC_DC_OPTIONS: { id: string; name: string }[] = [
    { id: "combined", name: "All" },
    { id: "AC", name: "AC" },
    { id: "DC", name: "DC" },
];

const CUSTOMER_TABS = [
    { key: "assigned", label: "Assigned", description: "All tenders assigned to this customer." },
    { key: "approved", label: "Approved", description: "Tenders that reached a result stage." },
    { key: "missed", label: "Missed", description: "Tenders that were missed for submission." },
    { key: "did_not_bid", label: "Did Not Bid", description: "Tenders that were not bid for submission." },
    { key: "bid", label: "Bid", description: "Tenders where a bid has been submitted." },
    { key: "results_awaited", label: "Results Awaited", description: "Tenders awaiting final results." },
    { key: "disqualified", label: "Disqualified", description: "Tenders that were disqualified." },
    { key: "won", label: "Won", description: "Tenders that were won." },
    { key: "lost", label: "Lost", description: "Tenders that were lost." },
] as const;

const DEFAULT_CUSTOMER_TAB = "assigned";

const CUSTOMER_PERFORMANCE_FILTERS_KEY = "customer-performance-filters";

const VALID_TAB_KEYS: ReadonlySet<string> = new Set<string>(CUSTOMER_TABS.map(t => t.key));

interface CustomerPerformanceFilters {
    item: number | null;
    orgId: number | null;
    team: string;
    fromDate: string;
    toDate: string;
    tab: string;
}

const isValidDate = (value: string): boolean => /^\d{4}-\d{2}-\d{2}$/.test(value);

function readCustomerPerformanceFilters(search: string): CustomerPerformanceFilters {
    const searchParams = new URLSearchParams(search);
    const hasUrlFilters = ["item", "orgId", "team", "fromDate", "toDate", "year", "tab"].some(key => searchParams.has(key));
    const source = hasUrlFilters ? searchParams : new URLSearchParams(localStorage.getItem(CUSTOMER_PERFORMANCE_FILTERS_KEY) ?? "");

    const rawItem = source.get("item");
    const rawOrgId = source.get("orgId");
    const parsedItem = rawItem !== null ? Number(rawItem) : NaN;
    const parsedOrgId = rawOrgId !== null ? Number(rawOrgId) : NaN;
    const team = source.get("team");
    const rawTab = source.get("tab");
    const legacyYear = source.get("year");
    let fromDate = source.get("fromDate") ?? "";
    let toDate = source.get("toDate") ?? "";

    if ((!isValidDate(fromDate) || !isValidDate(toDate)) && legacyYear) {
        const match = /^(\d{4})-(\d{2})$/.exec(legacyYear);
        if (match) {
            fromDate = `${match[1]}-04-01`;
            toDate = `${2000 + Number(match[2])}-03-31`;
        }
    }

    const validRange = isValidDate(fromDate) && isValidDate(toDate) && fromDate <= toDate;

    return {
        item: Number.isFinite(parsedItem) ? parsedItem : null,
        orgId: Number.isFinite(parsedOrgId) ? parsedOrgId : null,
        team: team === "AC" || team === "DC" ? team : "combined",
        fromDate: validRange ? fromDate : "",
        toDate: validRange ? toDate : "",
        tab: rawTab && VALID_TAB_KEYS.has(rawTab) ? rawTab : DEFAULT_CUSTOMER_TAB,
    };
}

function writeCustomerPerformanceFilters(filters: CustomerPerformanceFilters): void {
    try {
        const params = new URLSearchParams();
        if (filters.item !== null) params.set("item", String(filters.item));
        if (filters.orgId !== null) params.set("orgId", String(filters.orgId));
        if (filters.team === "AC" || filters.team === "DC") params.set("team", filters.team);
        if (filters.fromDate) params.set("fromDate", filters.fromDate);
        if (filters.toDate) params.set("toDate", filters.toDate);
        params.set("tab", filters.tab);
        localStorage.setItem(CUSTOMER_PERFORMANCE_FILTERS_KEY, params.toString());
    } catch {
        return;
    }
}

/* ================================
   EXPORT UTILITIES
=============================== */
interface CsvHeader {
    key: string;
    label: string;
}

const exportToCSV = (data: Record<string, unknown>[], filename: string, headers: CsvHeader[]) => {
    if (data.length === 0) {
        alert("No data to export");
        return;
    }

    const csvHeaders = headers.map(h => h.label).join(",");
    const csvRows = data
        .map(row =>
            headers
                .map(h => {
                    const value = row[h.key];
                    const stringValue = String(value ?? "");
                    if (stringValue.includes(",") || stringValue.includes('"') || stringValue.includes("\n")) {
                        return `"${stringValue.replace(/"/g, '""')}"`;
                    }
                    return stringValue;
                })
                .join(",")
        )
        .join("\n");

    const csvContent = `${csvHeaders}\n${csvRows}`;
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const link = document.createElement("a");
    const url = URL.createObjectURL(blob);
    link.setAttribute("href", url);
    link.setAttribute("download", `${filename}.csv`);
    link.style.visibility = "hidden";
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
};

/* ================================
   MAIN COMPONENT
=============================== */
export default function CustomerPerformanceDashboard() {
    const location = useLocation();
    const navigate = useNavigate();

    // Restore filters from the URL so a reload (or shared link) keeps the selection.
    const initialFilters = useMemo(() => readCustomerPerformanceFilters(location.search), [location.search]);
    const [selectedHeadingId, setSelectedHeadingId] = useState<number | null>(initialFilters.item);
    const [selectedOrganization, setSelectedOrganization] = useState<number | null>(initialFilters.orgId);
    const [selectedTeamCategory, setSelectedTeamCategory] = useState<string>(initialFilters.team);
    const [fromDate, setFromDate] = useState<string>(initialFilters.fromDate);
    const [toDate, setToDate] = useState<string>(initialFilters.toDate);
    const [appliedParams, setAppliedParams] = useState<CustomerPerformanceParams | null>(() => {
        if (!initialFilters.fromDate || !initialFilters.toDate) return null;
        return {
            org: initialFilters.orgId ?? undefined,
            teamCategory: initialFilters.team === "AC" || initialFilters.team === "DC" ? initialFilters.team : undefined,
            itemHeading: initialFilters.item ?? undefined,
            fromDate: initialFilters.fromDate,
            toDate: initialFilters.toDate,
            tab: initialFilters.tab,
        };
    });

    useEffect(() => {
        if (location.search || !appliedParams) return;
        const search = new URLSearchParams();
        if (appliedParams.org !== undefined) search.set("orgId", String(appliedParams.org));
        if (appliedParams.teamCategory !== undefined) search.set("team", appliedParams.teamCategory);
        if (appliedParams.itemHeading !== undefined) search.set("item", String(appliedParams.itemHeading));
        search.set("fromDate", appliedParams.fromDate ?? "");
        search.set("toDate", appliedParams.toDate ?? "");
        search.set("tab", appliedParams.tab ?? DEFAULT_CUSTOMER_TAB);
        navigate({ search: `?${search.toString()}` }, { replace: true });
    }, [appliedParams, location.search, navigate]);

    // Fetch headings for dropdown
    const { data: headings = [] } = useItemHeadings();
    const { data: teams = [] } = useTeams();
    const { data: organizations = [] } = useOrganizationsTrue();

    // Client-side join: attach team name to each heading
    const headingsWithTeams = useMemo(
        () =>
            headings.map(h => ({
                ...h,
                team: teams.find(t => t.id === (h as { team_id?: number }).team_id)?.name || "",
            })),
        [headings, teams]
    );

    // Fetch customer performance data
    const { data, isLoading: dataLoading, isError } = useCustomerPerformance(appliedParams);

    const dateError = fromDate && toDate && fromDate > toDate ? "From Date must be on or before To Date" : null;

    // Build params for submission
    const params = useMemo<CustomerPerformanceParams | null>(() => {
        if (!fromDate || !toDate || dateError) return null;
        return {
            org: selectedOrganization ?? undefined,
            teamCategory: selectedTeamCategory === "AC" || selectedTeamCategory === "DC" ? selectedTeamCategory : undefined,
            itemHeading: selectedHeadingId ?? undefined,
            fromDate,
            toDate,
            tab: appliedParams?.tab ?? DEFAULT_CUSTOMER_TAB,
        };
    }, [dateError, fromDate, selectedHeadingId, selectedOrganization, selectedTeamCategory, toDate, appliedParams?.tab]);

    const tabCounts = useMemo(() => {
        if (!data?.tenderList) return {} as Record<string, number>;
        const counts: Record<string, number> = {};
        CUSTOMER_TABS.forEach(tab => {
            counts[tab.key] = data.tenderList.filter(t => t.category.includes(tab.key)).length;
        });
        return counts;
    }, [data]);

    const activeTab = useMemo(
        () => CUSTOMER_TABS.find(t => t.key === (appliedParams?.tab ?? DEFAULT_CUSTOMER_TAB)) ?? CUSTOMER_TABS[0],
        [appliedParams?.tab]
    );

    const handleTabChange = (value: string) => {
        if (!appliedParams) return;
        const next = { ...appliedParams, tab: value };
        setAppliedParams(next);
        const search = new URLSearchParams();
        if (next.org !== undefined) search.set("orgId", String(next.org));
        if (next.teamCategory !== undefined) search.set("team", next.teamCategory);
        if (next.itemHeading !== undefined) search.set("item", String(next.itemHeading));
        search.set("fromDate", next.fromDate ?? "");
        search.set("toDate", next.toDate ?? "");
        search.set("tab", value);
        writeCustomerPerformanceFilters({
            item: next.itemHeading ?? null,
            orgId: next.org ?? null,
            team: next.teamCategory ?? "combined",
            fromDate: next.fromDate ?? "",
            toDate: next.toDate ?? "",
            tab: value,
        });
        navigate({ search: `?${search.toString()}` }, { replace: true });
    };

    // Handle form submission
    const handleSubmit = () => {
        if (!params) return;
        setAppliedParams(params);
        const search = new URLSearchParams();
        if (params.org !== undefined) search.set("orgId", String(params.org));
        if (params.teamCategory !== undefined) search.set("team", params.teamCategory);
        if (params.itemHeading !== undefined) search.set("item", String(params.itemHeading));
        search.set("fromDate", params.fromDate ?? "");
        search.set("toDate", params.toDate ?? "");
        search.set("tab", params.tab ?? DEFAULT_CUSTOMER_TAB);
        writeCustomerPerformanceFilters({
            item: selectedHeadingId,
            orgId: selectedOrganization,
            team: selectedTeamCategory,
            fromDate: params.fromDate ?? "",
            toDate: params.toDate ?? "",
            tab: params.tab ?? DEFAULT_CUSTOMER_TAB,
        });
        navigate({ search: `?${search.toString()}` }, { replace: true });
    };

    // Export handler
    const handleExportReport = useCallback(() => {
        if (!data) return;

        const allData: Record<string, unknown>[] = [];

        // Add summary data
        Object.entries(data.summary).forEach(([category, summaryData]) => {
            allData.push({
                section: "Summary",
                category: titleCase(category),
                count: summaryData.count,
                value: summaryData.value,
                tenders: summaryData.tender.join(", "),
            });
        });

        // Add item data
        Object.entries(data.metrics.by_item).forEach(([item, metricData]) => {
            allData.push({
                section: "Item Analysis",
                category: item,
                count: metricData.count,
                value: metricData.value,
                tenders: "",
            });
        });

        const headers = [
            { key: "section", label: "Section" },
            { key: "category", label: "Category" },
            { key: "count", label: "Count" },
            { key: "value", label: "Value" },
            { key: "tenders", label: "Tenders" },
        ];

        const filename = `Customer_Performance_${appliedParams?.fromDate ?? ""}_to_${appliedParams?.toDate ?? ""}`;
        exportToCSV(allData, filename, headers);
    }, [appliedParams, data]);

    return (
        <div className="min-h-screen bg-muted/10 pb-12">
            <div className="mx-auto max-w-7xl p-6 space-y-6">
                <Card className="shadow-sm">
                    <CardHeader className="border-b">
                        <div>
                            <CardTitle>Customer Dashboard</CardTitle>
                            <CardDescription>Analyze customer tenders by organization, team, item heading and date range.</CardDescription>
                        </div>
                        <CardAction>
                            <Button variant="outline" onClick={handleExportReport} disabled={!appliedParams || !data}>
                                <Download className="mr-2 h-4 w-4" /> Export Report
                            </Button>
                        </CardAction>
                    </CardHeader>
                    <CardContent className="space-y-6">
                        <div className="flex w-full flex-col gap-4 lg:flex-row lg:flex-wrap lg:items-end">
                            {/* Organization Select */}
                            <div className="space-y-2 lg:min-w-[150px] lg:flex-1">
                                <label className="text-sm font-medium">Select Organization</label>
                                <Combobox
                                    value={selectedOrganization ? selectedOrganization.toString() : ""}
                                    onChange={v => setSelectedOrganization(v ? Number(v) : null)}
                                    options={organizations.map(org => ({ id: org.id.toString(), name: `${org.name} (${org.acronym ?? ""})` }))}
                                    placeholder="Select Organization"
                                />
                            </div>

                            {/* AC / DC / All */}
                            <div className="space-y-2 lg:min-w-[150px] lg:flex-1">
                                <label className="text-sm font-medium">Select Team</label>
                                <Combobox
                                    value={selectedTeamCategory}
                                    onChange={v => setSelectedTeamCategory(v || "combined")}
                                    options={AC_DC_OPTIONS}
                                    placeholder="Select AC/DC"
                                />
                            </div>

                            {/* Item Heading Select */}
                            <div className="space-y-2 lg:min-w-[150px] lg:flex-1">
                                <label className="text-sm font-medium">Select Item Heading</label>
                                <Combobox
                                    value={selectedHeadingId ? selectedHeadingId.toString() : ""}
                                    onChange={v => setSelectedHeadingId(v ? Number(v) : null)}
                                    options={[
                                        { id: "", name: "All" },
                                        ...[...headingsWithTeams].sort((a, b) => a.name.localeCompare(b.name)).map(heading => ({ id: heading.id.toString(), name: heading.name })),
                                    ]}
                                    placeholder="Select Item Heading"
                                />
                            </div>

                            {/* From Date */}
                            <div className="space-y-2 lg:min-w-[150px] lg:flex-1">
                                <label className="text-sm font-medium">From Date</label>
                                <div className="relative">
                                    <CalendarIcon className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
                                    <Input type="date" className="pl-9" value={fromDate} onChange={e => setFromDate(e.target.value)} />
                                </div>
                            </div>

                            {/* To Date */}
                            <div className="space-y-2 lg:min-w-[150px] lg:flex-1">
                                <label className="text-sm font-medium">To Date</label>
                                <div className="relative">
                                    <CalendarIcon className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
                                    <Input type="date" className="pl-9" value={toDate} onChange={e => setToDate(e.target.value)} />
                                </div>
                            </div>

                            {/* Submit Button */}
                            <Button onClick={handleSubmit} disabled={!params} className="w-full lg:w-auto">
                                <Filter className="mr-2 h-4 w-4" /> Submit
                            </Button>
                        </div>
                        {dateError && <p className="text-sm text-destructive">{dateError}</p>}

                        {appliedParams ? (
                            <>
                                <Tabs value={appliedParams.tab ?? DEFAULT_CUSTOMER_TAB} onValueChange={handleTabChange}>
                                    <TabsList className="mx-auto mb-4 h-auto max-w-full flex-wrap justify-center">
                                        {CUSTOMER_TABS.map(tab => (
                                            <TabsTrigger
                                                key={tab.key}
                                                value={tab.key}
                                                className="data-[state=active]:shadow-md flex flex-none items-center gap-1 px-1"
                                            >
                                                <span className="font-semibold text-[11px] whitespace-nowrap">{tab.label}</span>
                                                <Badge variant="secondary" className="h-5 px-1 text-[10px]">
                                                    {tabCounts[tab.key] ?? 0}
                                                </Badge>
                                            </TabsTrigger>
                                        ))}
                                    </TabsList>
                                </Tabs>

                                {isError ? (
                                    <div className="rounded-lg border border-destructive/40 bg-destructive/5 p-6 text-center">
                                        <span className="text-sm text-destructive">Failed to load customer performance data. Please try again.</span>
                                    </div>
                                ) : (
                                    <CustomerTenderTable
                                        params={appliedParams}
                                        tab={appliedParams.tab ?? DEFAULT_CUSTOMER_TAB}
                                        title={activeTab.label}
                                        description={activeTab.description}
                                        data={data}
                                        isLoading={dataLoading}
                                    />
                                )}

                                <div className="flex flex-wrap items-center gap-6 rounded-lg border px-4 py-3">
                                    <p className="text-sm text-muted-foreground">Average GP</p>
                                    <p className={`text-2xl font-bold ${getGpColor(data?.avgGrossMargin)}`}>
                                        {data?.avgGrossMargin !== null && data?.avgGrossMargin !== undefined ? `${data.avgGrossMargin.toFixed(2)}%` : "—"}
                                    </p>
                                    <p className="text-xs text-muted-foreground">Average approved gross margin across tenders.</p>
                                </div>
                            </>
                        ) : (
                            <div className="bg-muted rounded-lg p-6 text-center">
                                <span className="text-muted-foreground">Please select a From Date and To Date to view the report.</span>
                            </div>
                        )}
                    </CardContent>
                </Card>

                {appliedParams && !isError && (
                    <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                        <CustomerBarChart params={appliedParams} />
                        <CustomerDonutChart params={appliedParams} />
                    </div>
                )}
            </div>
        </div>
    );
}
