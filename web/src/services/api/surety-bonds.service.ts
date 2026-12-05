import type {
    SuretyBondDashboardCounts,
    SuretyBondDashboardFilters,
    SuretyBondDashboardRow,
    SuretyBondViewData,
} from '@/modules/bi-dashboard/surety-bond/helpers/suretyBond.types';
import type { PaginatedResult } from '@/types/api.types';
import { BaseApiService } from './base.service';

class SuretyBondsService extends BaseApiService {
    constructor() {
        super('/surety-bonds');
    }

    async getAll(params?: SuretyBondDashboardFilters): Promise<PaginatedResult<SuretyBondDashboardRow>> {
        const search = new URLSearchParams();

        if (params) {
            if (params.tab) search.set('tab', params.tab);
            if (params.page) search.set('page', String(params.page));
            if (params.limit) search.set('limit', String(params.limit));
            if (params.sortBy) search.set('sortBy', params.sortBy);
            if (params.sortOrder) search.set('sortOrder', params.sortOrder);
            if (params.search) search.set('search', params.search);
            if (params.team) search.set('teamId', String(params.team));
        }

        const queryString = search.toString();
        return this.get<PaginatedResult<SuretyBondDashboardRow>>(
            `/dashboard${queryString ? `?${queryString}` : ''}`,
        );
    }

    async getCounts(): Promise<SuretyBondDashboardCounts> {
        return this.get<SuretyBondDashboardCounts>('/dashboard/counts');
    }

    async getById(id: number): Promise<SuretyBondViewData> {
        return this.get<SuretyBondViewData>(`/requests/${id}`);
    }

    async getExportData(params?: { tab?: string; teamId?: number }): Promise<{ data: any[] }> {
        const search = new URLSearchParams();
        if (params?.tab) search.set('tab', params.tab);
        if (params?.teamId) search.set('teamId', String(params.teamId));
        const queryString = search.toString();
        return this.get(`/dashboard/export${queryString ? `?${queryString}` : ''}`);
    }
}

export const suretyBondsService = new SuretyBondsService();
