import { BaseApiService } from './base.service';
import type {
    CreateProjectRfqDto,
    ProjectRfqDashboardCounts,
    ProjectRfqDashboardRow,
    ProjectRfqFilters,
    Rfq,
    UpdateProjectRfqDto,
} from '@/modules/tendering/rfqs/helpers/rfq.types';
import type { PaginatedResult } from '@/types/api.types';

class ProjectRfqsService extends BaseApiService {
    constructor() {
        super('/project-rfqs');
    }

    async getDashboard(filters?: ProjectRfqFilters): Promise<PaginatedResult<ProjectRfqDashboardRow>> {
        const search = new URLSearchParams();

        if (filters) {
            if (filters.tab) search.set('tab', filters.tab);
            if (filters.page) search.set('page', String(filters.page));
            if (filters.limit) search.set('limit', String(filters.limit));
            if (filters.sortBy) search.set('sortBy', filters.sortBy);
            if (filters.sortOrder) search.set('sortOrder', filters.sortOrder);
            if (filters.search) search.set('search', filters.search);
            if (filters.teamId !== undefined && filters.teamId !== null) {
                search.set('teamId', String(filters.teamId));
            }
        }

        const queryString = search.toString();
        return this.get<PaginatedResult<ProjectRfqDashboardRow>>(
            queryString ? `/dashboard?${queryString}` : '/dashboard',
        );
    }

    async getDashboardCounts(teamId?: number): Promise<ProjectRfqDashboardCounts> {
        const params = new URLSearchParams();
        if (teamId !== undefined && teamId !== null) {
            params.append('teamId', teamId.toString());
        }
        const query = params.toString();
        return this.get<ProjectRfqDashboardCounts>(query ? `/dashboard/counts?${query}` : '/dashboard/counts');
    }

    async getByProjectId(projectId: number): Promise<Rfq[]> {
        return this.get<Rfq[]>(`/project/${projectId}`);
    }

    async getById(id: number): Promise<Rfq> {
        return this.get<Rfq>(`/${id}`);
    }

    async create(data: CreateProjectRfqDto): Promise<Rfq> {
        return this.post<Rfq>('', data);
    }

    async update(id: number, data: UpdateProjectRfqDto): Promise<Rfq> {
        return this.patch<Rfq>(`/${id}`, data);
    }
}

export const projectRfqsService = new ProjectRfqsService();
