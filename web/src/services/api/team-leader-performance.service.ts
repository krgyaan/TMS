import { BaseApiService } from "./base.service";
import type {
    ExecutiveScoring,
    PerformanceOutcomes,
    PerformanceQuery,
    PerformanceSummary,
    PerformanceTrends,
    StageMatrixResponse,
    TeamMemberBidRow,
    TenderListRow,
} from "@/modules/performance/team-leader/helpers/team-leader.types";

class TeamLeaderPerformanceApiService extends BaseApiService {
    constructor() {
        super("/performance/team-leader");
    }

    getPerformanceSummary(params: PerformanceQuery): Promise<PerformanceSummary> {
        return this.get<PerformanceSummary>("/summary", { params });
    }

    getPerformanceOutcomes(params: PerformanceQuery): Promise<PerformanceOutcomes> {
        return this.get<PerformanceOutcomes>("/outcomes", { params });
    }

    getStageMatrix(params: PerformanceQuery): Promise<StageMatrixResponse> {
        return this.get<StageMatrixResponse>("/stage-matrix", { params });
    }

    getTenderList(params: PerformanceQuery): Promise<TenderListRow[]> {
        return this.get<TenderListRow[]>("/tenders", { params });
    }

    getPerformanceTrends(params: PerformanceQuery): Promise<PerformanceTrends> {
        return this.get<PerformanceTrends>("/trends", { params });
    }

    getExecutiveScoring(params: PerformanceQuery): Promise<ExecutiveScoring> {
        return this.get<ExecutiveScoring>("/scoring", { params });
    }

    getTeamMemberBids(params: PerformanceQuery): Promise<TeamMemberBidRow[]> {
        return this.get<TeamMemberBidRow[]>("/team-members", { params });
    }
}

export const teamLeaderPerformanceService = new TeamLeaderPerformanceApiService();
