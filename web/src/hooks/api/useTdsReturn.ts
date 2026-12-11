import { useQuery } from '@tanstack/react-query';
import { tdsReturnApi } from '@/services/api/tds-return.api';
import type { ChecklistListParams } from '@/services/api/tds-return.api';

export const TDS_RETURN_KEYS = {
    all: ['tdsReturns'] as const,
    lists: () => [...TDS_RETURN_KEYS.all, 'list'] as const,
    list: (filters: Record<string, unknown>) => [...TDS_RETURN_KEYS.lists(), { filters }] as const,
};

export const useTdsReturns = (
    pagination: { page: number; limit: number; search?: string; year?: number; month?: number; tdsSection?: string } = { page: 1, limit: 50 },
    sort?: { sortBy?: string; sortOrder?: 'asc' | 'desc' }
) => {
    const params: ChecklistListParams = {
        page: pagination.page,
        limit: pagination.limit,
        search: pagination.search,
        year: pagination.year,
        month: pagination.month,
        tdsSection: pagination.tdsSection,
        sortBy: sort?.sortBy,
        sortOrder: sort?.sortOrder,
    };

    return useQuery({
        queryKey: TDS_RETURN_KEYS.list({ ...params }),
        queryFn: () => tdsReturnApi.getAll(params),
        placeholderData: (previousData) => {
            if (previousData && typeof previousData === 'object' && 'data' in previousData && 'meta' in previousData) {
                return previousData;
            }
            return undefined;
        },
    });
};