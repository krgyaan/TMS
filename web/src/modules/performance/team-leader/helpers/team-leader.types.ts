/* ===================== TYPES ===================== */

import type { TenderKpiKey } from "../../tender-executive/helpers/tender-executive.types";

export interface PerformanceQuery {
    userId: number | null;
    fromDate: string | null; // yyyy-mm-dd
    toDate: string | null; // yyyy-mm-dd
}

export interface PerformanceSummary {
    tendersHandled: number;
    stagesApplicable: number;
    stagesCompleted: number;
    stagesPending: number;
    stagesOnTime: number;
    stagesLate: number;
    completionRate: number;
    onTimeRate: number;
}

export interface OutcomeTender {
    id: number;
    tenderNo: string | null;
    tenderName: string | null;
    organizationName: string | null;
    dueDate: string;
    value: number;
    statusBucket: TenderKpiKey;
}

export interface PerformanceOutcomes {
    allocated: number;
    pending: number;
    approved: number;
    rejected: number;
    bid: number;
    missed: number;
    resultAwaited: number;
    won: number;
    lost: number;
    disqualified: number;
    tendersByKpi: Record<TenderKpiKey, OutcomeTender[]>;
}

export interface StageMatrixDrilldownItem {
    tenderId: number;
    tenderNo?: string | null;
    tenderName?: string | null;
    stageKey: string;
    deadline?: string | null;
    completedAt?: string | null;
    daysOverdue?: number | null;
    meta?: Record<string, string | number | boolean | null>;
}

export interface StageMatrixRow {
    key: string;
    label: string;
    data: number[];
    drilldown: StageMatrixDrilldownItem[][];
}

export interface StageMatrixResponse {
    stages: string[];
    rows: StageMatrixRow[];
}

export interface TenderListRow {
    id: number | null;
    tenderNo: string;
    tenderName: string;
    organizationName: string | null;
    value: number;
    status: "Result Awaited" | "Won" | "Lost" | "Missed" | "Not Bid";
    dueDate: string;
}

export interface PerformanceTrend {
    label: string;
    completion: number;
    onTime: number;
}

export type PerformanceTrends = PerformanceTrend[];

export interface ExecutiveScoring {
    workCompletion: number;
    onTimeWork: number;
    winRate: number;
    total: number;
}

export interface TeamMemberBidRow {
    id: number;
    name: string;
    role: string;
    assigned: number;
    bid: number;
    assignedValue: number;
    bidValue: number;
    wonValue: number;
    lostValue: number;
}
