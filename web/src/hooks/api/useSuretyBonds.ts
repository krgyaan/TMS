import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { suretyBondsService } from '@/services/api/surety-bonds.service';
import type {
    SuretyBondDashboardCounts,
    SuretyBondDashboardFilters,
    SuretyBondDashboardRow,
} from '@/modules/bi-dashboard/surety-bond/helpers/suretyBond.types';
import type { PaginatedResult } from '@/types/api.types';

export const suretyBondsKey = {
    all: ['surety-bonds'] as const,
    lists: () => [...suretyBondsKey.all, 'list'] as const,
    list: (filters?: Record<string, unknown>) => [...suretyBondsKey.lists(), { filters }] as const,
    details: () => [...suretyBondsKey.all, 'detail'] as const,
    detail: (id: number) => [...suretyBondsKey.details(), id] as const,
    counts: () => [...suretyBondsKey.all, 'counts'] as const,
    actionForms: () => [...suretyBondsKey.all, 'action-form'] as const,
    actionForm: (instrumentId: number) => [...suretyBondsKey.actionForms(), instrumentId] as const,
};

export const useSuretyBondDashboard = (filters?: SuretyBondDashboardFilters) => {
    const queryKeyFilters = {
        tab: filters?.tab,
        page: filters?.page,
        limit: filters?.limit,
        search: filters?.search,
        sortBy: filters?.sortBy,
        sortOrder: filters?.sortOrder,
        teamId: filters?.teamId,
    };

    return useQuery<PaginatedResult<SuretyBondDashboardRow>>({
        queryKey: suretyBondsKey.list(queryKeyFilters),
        queryFn: async () => suretyBondsService.getAll(filters),
        placeholderData: (previousData) => previousData,
    });
};

export const useSuretyBondDashboardCounts = (teamId?: number) =>
    useQuery<SuretyBondDashboardCounts>({
        queryKey: [...suretyBondsKey.counts(), teamId ?? 'all'],
        queryFn: async () => suretyBondsService.getCounts(teamId),
    });

export const useSuretyBondDetails = (id: number) =>
    useQuery({
        queryKey: suretyBondsKey.detail(id),
        queryFn: async () => suretyBondsService.getById(id),
        enabled: !!id,
    });

export const useSuretyBondActionFormData = (instrumentId: number) =>
    useQuery({
        queryKey: suretyBondsKey.actionForm(instrumentId),
        queryFn: async () => suretyBondsService.getActionFormData(instrumentId),
        enabled: !!instrumentId,
    });

export const useSubmitSuretyBondAction = () => {
    const queryClient = useQueryClient();

    return useMutation({
        mutationFn: ({
            instrumentId,
            payload,
        }: {
            instrumentId: number;
            payload: {
                decision: 'Accepted' | 'Rejected';
                paymentDateTime?: string;
                utr?: string;
                remarks?: string;
                reason?: string;
            };
        }) => suretyBondsService.submitAction(instrumentId, payload),
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: suretyBondsKey.all });
        },
    });
};

export const useCreateSuretyBondOldEntry = () => {
    const queryClient = useQueryClient();

    return useMutation({
        mutationFn: (payload: Record<string, unknown>) => suretyBondsService.createOldEntry(payload),
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: suretyBondsKey.all });
        },
    });
};
