import { useEffect, useState, useMemo, useCallback } from "react";
import { useLocation, useNavigate } from "react-router-dom";

/* UI Components */
import { Card, CardContent, CardHeader, CardTitle, CardDescription, CardAction } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";

/* Icons */
import { Filter, Download, Calendar as CalendarIcon } from "lucide-react";

/* Custom Hooks */
import { useItemHeadings, useBusinessPerformance } from "@/hooks/api/useBusinessPerformance";
import { Combobox } from "@/components/form/SelectField";

/* Types */
import type { BusinessPerformanceParams } from "./helpers/business-performance.types";

/* Components */
import BusinessTenderTable from "./components/BusinessTenderTable";
import BusinessBarChart from "./components/BusinessBarChart";
import BusinessDonutChart from "./components/BusinessDonutChart";

const BUSINESS_TABS = [
    { key: "tenders_assigned", label: "Assigned", description: "All tenders assigned in this period." },
    { key: "tenders_approved", label: "Approved", description: "Tenders approved by the team lead." },
    { key: "tenders_not_bid", label: "Not Bid", description: "Tenders assigned but not bid on." },
    { key: "tenders_bid", label: "Bid", description: "Tenders where a bid has been submitted." },
    { key: "tenders_missed", label: "Missed", description: "Tenders that were missed for submission." },
    { key: "tenders_disqualified", label: "Disqualified", description: "Tenders that were disqualified." },
    { key: "tender_results_awaited", label: "Results Awaited", description: "Tenders awaiting final results." },
    { key: "tenders_won", label: "Won", description: "Tenders that were won." },
    { key: "tenders_lost", label: "Lost", description: "Tenders that were lost." },
    { key: "emd_paid", label: "EMD Paid", description: "Tenders where the EMD has been paid." },
    { key: "emd_returned", label: "EMD Returned", description: "Tenders where the EMD has been returned." },
] as const;

const DEFAULT_BUSINESS_TAB = "tenders_assigned";

const getGpColor = (gp: number | null | undefined): string => {
    if (gp === null || gp === undefined) return "text-muted-foreground";
    if (gp >= 20) return "text-green-600";
    if (gp >= 10) return "text-blue-600";
    if (gp >= 0) return "text-yellow-600";
    return "text-red-600";
};

const titleCase = (str: string): string => {
    return str.replace(/_/g, " ").replace(/\w\S*/g, txt => txt.charAt(0).toUpperCase() + txt.substr(1).toLowerCase());
};

const persistedSelectionKey = "business-performance-selection";

const VALID_TAB_KEYS: ReadonlySet<string> = new Set<string>(BUSINESS_TABS.map(t => t.key));

function isValidDate(value: string): boolean {
    return /^\d{4}-\d{2}-\d{2}$/.test(value);
}

function getInitialSelection(search: string): { item: number | null; fromDate: string; toDate: string; tab: string } {
    const params = new URLSearchParams(search);
    const readParams = (source: URLSearchParams) => {
        const rawItem = source.get("item");
        const item = rawItem !== null ? Number(rawItem) : null;
        const fromDate = source.get("fromDate") ?? "";
        const toDate = source.get("toDate") ?? "";
        const validRange = isValidDate(fromDate) && isValidDate(toDate) && fromDate <= toDate;
        const rawTab = source.get("tab");
        return {
            item: item !== null && Number.isFinite(item) ? item : null,
            fromDate: validRange ? fromDate : "",
            toDate: validRange ? toDate : "",
            tab: rawTab && VALID_TAB_KEYS.has(rawTab) ? rawTab : DEFAULT_BUSINESS_TAB,
        };
    };

    if (["item", "fromDate", "toDate", "year", "tab"].some(key => params.has(key))) {
        const legacy = params.get("year");
        if (legacy) {
            const match = /^(\d{4})-(\d{2})$/.exec(legacy);
            if (match) {
                const itemValue = Number(params.get("item"));
                return {
                    item: Number.isFinite(itemValue) ? itemValue : null,
                    fromDate: `${match[1]}-04-01`,
                    toDate: `${2000 + Number(match[2])}-03-31`,
                    tab: params.get("tab") && VALID_TAB_KEYS.has(params.get("tab")!) ? params.get("tab")! : DEFAULT_BUSINESS_TAB,
                };
            }
        }
        return readParams(params);
    }

    try {
        const stored = localStorage.getItem(persistedSelectionKey);
        if (!stored) return { item: null, fromDate: "", toDate: "", tab: DEFAULT_BUSINESS_TAB };
        return readParams(new URLSearchParams(stored));
    } catch {
        return { item: null, fromDate: "", toDate: "", tab: DEFAULT_BUSINESS_TAB };
    }
}

const exportToCSV = (data: Record<string, unknown>[], filename: string, headers: { key: string; label: string }[]) => {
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

export default function BusinessPerformanceDashboard() {
    const location = useLocation();
    const navigate = useNavigate();

    const initialSelection = getInitialSelection(location.search);

    const [selectedHeadingId, setSelectedHeadingId] = useState<number | null>(initialSelection.item);
    const [fromDate, setFromDate] = useState<string>(initialSelection.fromDate);
    const [toDate, setToDate] = useState<string>(initialSelection.toDate);
    const [appliedParams, setAppliedParams] = useState<BusinessPerformanceParams | null>(() => {
        if (!initialSelection.item || !initialSelection.fromDate || !initialSelection.toDate) return null;
        return {
            headingId: initialSelection.item,
            fromDate: initialSelection.fromDate,
            toDate: initialSelection.toDate,
            tab: initialSelection.tab,
        };
    });

    useEffect(() => {
        if (location.search || !appliedParams) return;
        const search = new URLSearchParams({
            item: String(appliedParams.headingId),
            fromDate: appliedParams.fromDate,
            toDate: appliedParams.toDate,
            tab: appliedParams.tab ?? DEFAULT_BUSINESS_TAB,
        });
        navigate({ search: `?${search.toString()}` }, { replace: true });
    }, [appliedParams, location.search, navigate]);

    const { data: headings = [] } = useItemHeadings();
    const { data, isLoading: dataLoading, isError } = useBusinessPerformance(appliedParams);

    const dateError = fromDate && toDate && fromDate > toDate ? "From Date must be on or before To Date" : null;

    const params = useMemo<BusinessPerformanceParams | null>(() => {
        if (!selectedHeadingId || !fromDate || !toDate || dateError) return null;
        return {
            headingId: selectedHeadingId,
            fromDate,
            toDate,
            tab: appliedParams?.tab ?? DEFAULT_BUSINESS_TAB,
        };
    }, [dateError, fromDate, selectedHeadingId, toDate, appliedParams?.tab]);

    const tabCounts = useMemo(() => {
        if (!data?.tenderList) return {} as Record<string, number>;
        const counts: Record<string, number> = {};
        BUSINESS_TABS.forEach(tab => {
            counts[tab.key] = data.tenderList.filter(t => t.category.includes(tab.key)).length;
        });
        return counts;
    }, [data]);

    const activeTab = useMemo(
        () => BUSINESS_TABS.find(t => t.key === (appliedParams?.tab ?? DEFAULT_BUSINESS_TAB)) ?? BUSINESS_TABS[0],
        [appliedParams?.tab]
    );

    const handleTabChange = (value: string) => {
        const next = appliedParams ? { ...appliedParams, tab: value } : null;
        if (next) {
            setAppliedParams(next);
            const search = new URLSearchParams({
                item: String(next.headingId),
                fromDate: next.fromDate,
                toDate: next.toDate,
                tab: value,
            });
            try {
                localStorage.setItem(persistedSelectionKey, search.toString());
            } catch (error) {
                void error;
            }
            navigate({ search: `?${search.toString()}` }, { replace: true });
        }
    };

    const handleSubmit = () => {
        if (!params) return;
        setAppliedParams(params);

        const search = new URLSearchParams({
            item: String(params.headingId),
            fromDate: params.fromDate,
            toDate: params.toDate,
            tab: params.tab ?? DEFAULT_BUSINESS_TAB,
        });
        try {
            localStorage.setItem(persistedSelectionKey, search.toString());
        } catch (error) {
            void error;
        }
        navigate({ search: `?${search.toString()}` }, { replace: true });
    };

    const handleExportReport = useCallback(() => {
        if (!data || !appliedParams) return;

        const selectedHeading = headings.find(h => h.id === appliedParams.headingId);
        const headingName = selectedHeading?.name || "Unknown";

        const allData: Record<string, unknown>[] = [];

        Object.entries(data.summary).forEach(([category, summaryData]) => {
            allData.push({ section: "Summary", category: titleCase(category), count: summaryData.count, value: summaryData.value, tenders: summaryData.tender.join(", ") });
        });

        data.tenderList?.forEach(tender => {
            allData.push({
                section: "Tender List",
                category: tender.status,
                count: 1,
                value: tender.gstValues,
                tenders: tender.tenderName,
            });
        });

        const headers = [
            { key: "section", label: "Section" },
            { key: "category", label: "Category" },
            { key: "count", label: "Count" },
            { key: "value", label: "Value" },
            { key: "tenders", label: "Tenders" },
        ];

        const filename = `Business_Performance_${headingName}_${appliedParams.fromDate}_to_${appliedParams.toDate}`;
        exportToCSV(allData, filename, headers);
    }, [appliedParams, data, headings]);

    return (
        <div className="min-h-screen bg-muted/10 pb-12">
            <div className="mx-auto max-w-7xl p-6 space-y-6">
                <Card className="shadow-sm">
                    <CardHeader className="border-b">
                        <div>
                            <CardTitle>Business Performance</CardTitle>
                            <CardDescription>Analyze business performance metrics by item heading and date range.</CardDescription>
                        </div>
                        <CardAction>
                            <Button variant="outline" onClick={handleExportReport} disabled={!appliedParams || !data}>
                                <Download className="mr-2 h-4 w-4" /> Export Report
                            </Button>
                        </CardAction>
                    </CardHeader>
                    <CardContent className="space-y-6">
                        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 w-full gap-4 items-end">
                            <div className="space-y-2">
                                <label className="text-sm font-medium">Item Heading</label>
                                <Combobox
                                    value={selectedHeadingId ? selectedHeadingId.toString() : ""}
                                    onChange={v => setSelectedHeadingId(v ? Number(v) : null)}
                                    options={[...headings].sort((a, b) => a.name.localeCompare(b.name)).map(heading => ({ id: heading.id.toString(), name: heading.name }))}
                                    placeholder="Select Item Heading"
                                />
                            </div>

                            <div className="space-y-2">
                                <label className="text-sm font-medium">From Date</label>
                                <div className="relative">
                                    <CalendarIcon className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
                                    <Input type="date" className="pl-9" value={fromDate} onChange={e => setFromDate(e.target.value)} />
                                </div>
                            </div>

                            <div className="space-y-2">
                                <label className="text-sm font-medium">To Date</label>
                                <div className="relative">
                                    <CalendarIcon className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
                                    <Input type="date" className="pl-9" value={toDate} onChange={e => setToDate(e.target.value)} />
                                </div>
                            </div>

                            <Button onClick={handleSubmit} disabled={!params} className="justify-self-center">
                                <Filter className="mr-2 h-4 w-4" /> Submit
                            </Button>
                        </div>
                        {dateError && <p className="text-sm text-destructive">{dateError}</p>}

                        {appliedParams ? (
                            <>
                                <Tabs value={appliedParams.tab ?? DEFAULT_BUSINESS_TAB} onValueChange={handleTabChange}>
                                    <TabsList className="mx-auto mb-4 h-auto max-w-full flex-wrap justify-center">
                                        {BUSINESS_TABS.map(tab => (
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
                                        <span className="text-sm text-destructive">Failed to load business performance data. Please try again.</span>
                                    </div>
                                ) : (
                                    <BusinessTenderTable
                                        params={appliedParams}
                                        tab={appliedParams.tab ?? DEFAULT_BUSINESS_TAB}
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
                                <span className="text-muted-foreground">Please select an Item Heading, From Date and To Date to view the report.</span>
                            </div>
                        )}
                    </CardContent>
                </Card>

                {appliedParams && !isError && (
                    <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                        <BusinessBarChart params={appliedParams} />
                        <BusinessDonutChart params={appliedParams} />
                    </div>
                )}
            </div>
        </div>
    );
}
