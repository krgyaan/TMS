/* ===================== API TYPES (mirror backend response) ===================== */

// ─── Query ────────────────────────────────────────────────────────────────────

export interface OemPerformanceQuery {
    oemId: number | null;
    fromDate: string | null; // yyyy-mm-dd
    toDate: string | null; // yyyy-mm-dd
}

// ─── API response ─────────────────────────────────────────────────────────────

export interface TenderRef {
    id: number;
    tenderNo: string;
    tenderName: string;
    value: number;
}

export interface SummaryItem {
    count: number;
    value: number;
    tenders: TenderRef[];
}

export interface OemSummary {
    tendersAssigned: SummaryItem;
    tendersApproved: SummaryItem;
    tendersBid: SummaryItem;
    tendersMissed: SummaryItem;
    tendersDisqualified: SummaryItem;
    tenderResultsAwaited: SummaryItem;
    tendersWon: SummaryItem;
    tendersLost: SummaryItem;
}

export interface NotAllowedTenderRow {
    id: number;
    tenderNo: string;
    tenderName: string;
    dueDate: string;
    gstValues: string;
    member: string;
    team: string;
    reason: string;
}

export interface RfqSentToOemRow {
    id: number;
    tenderNo: string;
    tenderName: string;
    dueDate: string;
    gstValues: string;
    member: string;
    team: string;
    rfqSentOn: string;
    rfqResponseOn: string | null; // null = not yet responded
    createdAt: string;
}
export type BidTenderRow = {
    tenderId: number;
    tenderNo: string;
    tenderName: string;
    gstValues: string;
    bidStatus: string;
    tenderStatus: number | string;
    submissionDatetime: Date | string | null;
    dueDate: Date | string;
    teamMemberName: string | null;
    teamName: string | null;
    biddedBy?: string | null;
};

export type LifecycleTenderRow = {
    id: number;
    tenderNo: string;
    tenderName: string;
    dueDate: string;
    gstValues: string;
    member: string;
    team: string;
    createdAt: string;
    status: string;
    submissionTime?: string;
    resultDate?: string;
    biddedBy?: string;
};

export interface OemPerformanceResponse {
    summary: OemSummary;
    notAllowedTenders: NotAllowedTenderRow[];
    rfqsSentToOem: RfqSentToOemRow[];
    missedTenders: LifecycleTenderRow[];
    wonTenders: LifecycleTenderRow[];
    lostTenders: LifecycleTenderRow[];
    cancelledTenders: LifecycleTenderRow[];
    disqualifiedTenders: LifecycleTenderRow[];
    resultsAwaitedTenders: LifecycleTenderRow[];
    bidTenders: LifecycleTenderRow[];
    quotationReceivedTenders: LifecycleTenderRow[];
    monthlyTrend: MonthlyTrendPoint[];
}

export interface MonthlyTrendPoint {
    month: string; // "2024-01" — sortable key
    label: string; // "Jan '24" — display label
    won: number;
    missed: number;
    lost: number;
    total: number; // won + missed + lost
}

/* ===================== COMPONENT TYPES (produced by the mapper) ===================== */

/** Flat counts for KPI cards */
export interface OemKpiSummary {
    totalTendersWithOem: number;
    totalValueAssigned: number;
    tendersWon: number;
    totalValueWon: number;
    tendersLost: number;
    totalValueLost: number;
    tendersSubmitted: number;
    totalValueSubmitted: number;
    tendersNotAllowed: number;
    rfqsSent: number;
    rfqsResponded: number;
    winRate: number;
    rfqResponseRate: number;
}

/** Scoring out of 100 for the scoring chart */
export interface OemScoring {
    winRateScore: number;
    responseEfficiencyScore: number;
    complianceScore: number;
    total: number;
}

/** Tender row for the general KPI list table */
export interface TenderListItem {
    id: number;
    tenderNo: string;
    tenderName: string;
    organizationName: string;
    teamMember: string;
    team: string;
    value: number;
    status: string;
}

export interface TendersByKpi {
    total: TenderListItem[];
    tendersWon: LifecycleTenderRow[];
    tendersLost: LifecycleTenderRow[];
    tendersCancelled: LifecycleTenderRow[];
    tendersSubmitted: LifecycleTenderRow[];
    tendersMissed: LifecycleTenderRow[];
    tendersDisqualified: LifecycleTenderRow[];
    tenderResultsAwaited: LifecycleTenderRow[];
    quotationReceived: LifecycleTenderRow[];
    tendersNotAllowed: NotAllowedTenderRow[];
    rfqsSent: RfqSentToOemRow[];
    rfqsResponded: TenderListItem[];
    winRate: TenderListItem[]; // alias of tendersWon
    rfqResponseRate: TenderListItem[]; // alias of rfqsResponded
}

/** Full shape the components use — returned by useOemPerformance */
export interface OemComponentData {
    summary: OemKpiSummary;
    scoring: OemScoring;
    trends: []; // Not in Laravel module — empty, retained for component compat
    tendersByKpi: TendersByKpi;
    monthlyTrend: MonthlyTrendPoint[];
}

/** Params accepted by useOemPerformance / the report endpoint */
export interface OemPerformanceParams {
    oemId: number;
    fromDate: string;
    toDate: string;
    tab?: string;
}

/* ─── Tab config ───────────────────────────────────────────────────────────── */

export const OEM_TABS = [
    { key: "rfq_sent", label: "RFQs Sent" },
    { key: "tenders_not_allowed", label: "Not Allowed" },
    { key: "tenders_missed", label: "Missed" },
    { key: "tenders_bid", label: "Bid" },
    { key: "tender_results_awaited", label: "Results Awaited" },
    { key: "tenders_disqualified", label: "Disqualified" },
    { key: "tenders_won", label: "Won" },
    { key: "tenders_lost", label: "Lost" },
    { key: "tenders_cancelled", label: "Cancelled" },
    { key: "quotation_received", label: "Quotation Received" },
] as const;

export type OemTabKey = (typeof OEM_TABS)[number]["key"];

export const DEFAULT_OEM_TAB: OemTabKey = "rfq_sent";
