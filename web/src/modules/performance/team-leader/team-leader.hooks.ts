import { useQuery } from "@tanstack/react-query";
import { getPerformanceSummary, getPerformanceOutcomes, getStageMatrix, getTenderList, getPerformanceTrends, getExecutiveScoring } from "./team-leader.api";
import type { PerformanceQuery } from "./team-leader.types";

export const leaderPerformanceKeys = {
    root: ["performance"] as const,

    summary: (q: PerformanceQuery) => [...leaderPerformanceKeys.root, "summary", q] as const,
    outcomes: (q: PerformanceQuery) => [...leaderPerformanceKeys.root, "outcomes", q] as const,
    stageMatrix: (q: PerformanceQuery) => [...leaderPerformanceKeys.root, "stage-matrix", q] as const,
    tenders: (q: PerformanceQuery) => [...leaderPerformanceKeys.root, "tenders", q] as const,
    trends: (q: PerformanceQuery) => [...leaderPerformanceKeys.root, "trends", q] as const,
    scoring: (q: PerformanceQuery) => [...leaderPerformanceKeys.root, "scoring", q] as const,
};

/* ===================== SUMMARY ===================== */

const isQueryReady = (q: PerformanceQuery) => !!q.userId && !!q.fromDate && !!q.toDate;

export const usePerformanceSummary = (query: PerformanceQuery) => {
    return useQuery({
        queryKey: leaderPerformanceKeys.summary(query),
        queryFn: () => getPerformanceSummary(query),
        enabled: isQueryReady(query),
    });
};

/* ===================== OUTCOMES ===================== */

export const usePerformanceOutcomes = (query: PerformanceQuery) => {
    return useQuery({
        queryKey: leaderPerformanceKeys.outcomes(query),
        queryFn: () => getPerformanceOutcomes(query),
        enabled: isQueryReady(query),
    });
};

/* ===================== STAGE MATRIX ===================== */

export const useStageMatrix = (query: PerformanceQuery) => {
    return useQuery({
        queryKey: leaderPerformanceKeys.stageMatrix(query),
        queryFn: () => getStageMatrix(query),
        enabled: isQueryReady(query),
    });
};

export const useTenderList = (query: PerformanceQuery) =>
    useQuery({
        queryKey: leaderPerformanceKeys.tenders(query),
        queryFn: () => getTenderList(query),
        enabled: isQueryReady(query),
    });

export const usePerformanceTrends = (query: PerformanceQuery) =>
    useQuery({
        queryKey: leaderPerformanceKeys.trends(query),
        queryFn: () => getPerformanceTrends(query),
        enabled: isQueryReady(query),
    });

export const useExecutiveScoring = (query: PerformanceQuery) =>
    useQuery({
        queryKey: leaderPerformanceKeys.scoring(query),
        queryFn: () => getExecutiveScoring(query),
        enabled: isQueryReady(query),
    });
