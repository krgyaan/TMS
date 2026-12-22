import { useQuery } from "@tanstack/react-query";
import { teamLeaderPerformanceService } from "@/services/api/team-leader-performance.service";
import type { PerformanceQuery } from "@/modules/performance/team-leader/helpers/team-leader.types";

export const teamLeaderPerformanceKeys = {
    root: ["performance", "team-leader"] as const,

    summary: (q: PerformanceQuery) => [...teamLeaderPerformanceKeys.root, "summary", q] as const,
    outcomes: (q: PerformanceQuery) => [...teamLeaderPerformanceKeys.root, "outcomes", q] as const,
    stageMatrix: (q: PerformanceQuery) => [...teamLeaderPerformanceKeys.root, "stage-matrix", q] as const,
    tenders: (q: PerformanceQuery) => [...teamLeaderPerformanceKeys.root, "tenders", q] as const,
    trends: (q: PerformanceQuery) => [...teamLeaderPerformanceKeys.root, "trends", q] as const,
    scoring: (q: PerformanceQuery) => [...teamLeaderPerformanceKeys.root, "scoring", q] as const,
    teamMembers: (q: PerformanceQuery) => [...teamLeaderPerformanceKeys.root, "team-members", q] as const,
};

const isQueryReady = (q: PerformanceQuery) => !!q.userId && !!q.fromDate && !!q.toDate;

/* ===================== SUMMARY ===================== */

export const usePerformanceSummary = (query: PerformanceQuery) => {
    return useQuery({
        queryKey: teamLeaderPerformanceKeys.summary(query),
        queryFn: () => teamLeaderPerformanceService.getPerformanceSummary(query),
        enabled: isQueryReady(query),
    });
};

/* ===================== OUTCOMES ===================== */

export const usePerformanceOutcomes = (query: PerformanceQuery) => {
    return useQuery({
        queryKey: teamLeaderPerformanceKeys.outcomes(query),
        queryFn: () => teamLeaderPerformanceService.getPerformanceOutcomes(query),
        enabled: isQueryReady(query),
    });
};

/* ===================== STAGE MATRIX ===================== */

export const useStageMatrix = (query: PerformanceQuery) => {
    return useQuery({
        queryKey: teamLeaderPerformanceKeys.stageMatrix(query),
        queryFn: () => teamLeaderPerformanceService.getStageMatrix(query),
        enabled: isQueryReady(query),
    });
};

export const useTenderList = (query: PerformanceQuery) =>
    useQuery({
        queryKey: teamLeaderPerformanceKeys.tenders(query),
        queryFn: () => teamLeaderPerformanceService.getTenderList(query),
        enabled: isQueryReady(query),
    });

export const usePerformanceTrends = (query: PerformanceQuery) =>
    useQuery({
        queryKey: teamLeaderPerformanceKeys.trends(query),
        queryFn: () => teamLeaderPerformanceService.getPerformanceTrends(query),
        enabled: isQueryReady(query),
    });

export const useExecutiveScoring = (query: PerformanceQuery) =>
    useQuery({
        queryKey: teamLeaderPerformanceKeys.scoring(query),
        queryFn: () => teamLeaderPerformanceService.getExecutiveScoring(query),
        enabled: isQueryReady(query),
    });

export const useTeamMemberBids = (query: PerformanceQuery) =>
    useQuery({
        queryKey: teamLeaderPerformanceKeys.teamMembers(query),
        queryFn: () => teamLeaderPerformanceService.getTeamMemberBids(query),
        enabled: isQueryReady(query),
    });
