import { BaseApiService } from "./base.service";
import type { ProjectMasterListRow } from "@/modules/shared/master-project/helpers/projectMaster.types";
import type { ProjectOverviewFinancials } from "@/modules/operations/project-dashboard/helpers/overviewFinancials";
import type { PaginatedResult } from "@/types/api.types";

export interface ProjectListFilters {
    page?: number;
    limit?: number;
    search?: string;
    teamName?: string;
    teamId?: number;
}

class ProjectDashboardApiService extends BaseApiService {
    constructor() {
        super("/projects");
    }

    async getOverview(
        id: number,
        teamId?: number
    ): Promise<{ project: any; tender: any; woBasicDetail: any; woDetail: any; tenderInfoSheet: any; financials?: ProjectOverviewFinancials }> {
        const queryString = teamId ? `?teamId=${teamId}` : "";
        return this.get(`/${id}/overview${queryString}`);
    }

    async getWorkOrders(id: number): Promise<{ woBasicDetail: any }> {
        return this.get(`/${id}/work-orders`);
    }

    async getImprests(id: number): Promise<{ imprests: any[]; imprestSum: number }> {
        return this.get(`/${id}/imprests`);
    }

    async getList(params?: ProjectListFilters): Promise<PaginatedResult<ProjectMasterListRow>> {
        const searchParams = new URLSearchParams();
        if (params?.page) searchParams.set("page", String(params.page));
        if (params?.limit) searchParams.set("limit", String(params.limit));
        if (params?.search) searchParams.set("search", params.search);
        if (params?.teamName) searchParams.set("teamName", params.teamName);
        if (params?.teamId) searchParams.set("teamId", String(params.teamId));

        const queryString = searchParams.toString();
        return this.get<PaginatedResult<ProjectMasterListRow>>(`/list${queryString ? `?${queryString}` : ""}`);
    }
}

export const projectDashboardApi = new ProjectDashboardApiService();
