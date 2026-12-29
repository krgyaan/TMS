import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { fixedExpenseService } from '@/services/api/fixed-expense.service';
import type {
    CreateFixedExpenseDto,
    FixedExpenseHistoryRow,
    FixedExpenseListParams,
    FixedExpenseListRow,
    FixedExpenseRejectedCycleRow,
    FixedExpenseResponse,
    FixedExpenseTabCounts,
    RejectedFixedExpenseListParams,
    UpdateFixedExpenseDto,
} from '@/modules/accounts/fixed-expenses/helpers/fixedExpense.types';
import type { PaginatedResult } from '@/types/api.types';
import { toast } from 'sonner';
import { handleQueryError } from '@/lib/react-query';

// ===================== QUERY KEYS =====================

export const fixedExpenseKeys = {
    all: ['fixed-expenses'] as const,
    lists: () => [...fixedExpenseKeys.all, 'list'] as const,
    list: (filters?: Record<string, unknown>) => [...fixedExpenseKeys.lists(), { filters }] as const,
    detail: (id: number) => [...fixedExpenseKeys.all, 'detail', id] as const,
    history: (id: number) => [...fixedExpenseKeys.all, 'history', id] as const,
    counts: (search?: string) => [...fixedExpenseKeys.lists(), 'counts', search ?? ''] as const,
    rejected: (params?: Record<string, unknown>) => [...fixedExpenseKeys.all, 'rejected-cycles', { params }] as const,
};

// ===================== FIXED EXPENSE HOOKS =====================

/**
 * Hook to fetch paginated fixed expenses list
 */
export const useFixedExpenses = (
    params: FixedExpenseListParams = { page: 1, limit: 10 },
    options?: { enabled?: boolean }
) => {
    return useQuery<PaginatedResult<FixedExpenseListRow>>({
        queryKey: fixedExpenseKeys.list({ ...params }),
        queryFn: () => fixedExpenseService.getAll(params),
        placeholderData: (previousData) => previousData,
        enabled: options?.enabled ?? true,
    });
};

/**
 * Hook to fetch rejected maker-request cycles (one row per rejected cycle)
 */
export const useRejectedFixedExpenses = (
    params: RejectedFixedExpenseListParams = { page: 1, limit: 10 },
    enabled = true
) => {
    return useQuery<PaginatedResult<FixedExpenseRejectedCycleRow>>({
        queryKey: fixedExpenseKeys.rejected({ ...params }),
        queryFn: () => fixedExpenseService.getRejectedCycles(params),
        placeholderData: (previousData) => previousData,
        enabled,
    });
};

/**
 * Hook to fetch a single fixed expense by ID
 */
export const useFixedExpense = (id: number | null) => {
    return useQuery<FixedExpenseResponse>({
        queryKey: fixedExpenseKeys.detail(id ?? 0),
        queryFn: () => fixedExpenseService.getById(id!),
        enabled: !!id,
    });
};

/**
 * Hook to fetch Pending / Done / Archived tab counts
 */
export const useFixedExpenseTabCounts = (search?: string) => {
    return useQuery<FixedExpenseTabCounts>({
        queryKey: fixedExpenseKeys.counts(search),
        queryFn: () => fixedExpenseService.getCounts(search),
    });
};

/**
 * Hook to fetch the payment-cycle history of a fixed expense
 */
export const useFixedExpenseHistory = (id: number | null) => {
    return useQuery<FixedExpenseHistoryRow[]>({
        queryKey: fixedExpenseKeys.history(id ?? 0),
        queryFn: () => fixedExpenseService.getHistory(id!),
        enabled: !!id,
    });
};

/**
 * Hook to create a new fixed expense
 */
export const useCreateFixedExpense = () => {
    const queryClient = useQueryClient();

    return useMutation({
        mutationFn: (data: CreateFixedExpenseDto) => fixedExpenseService.create(data),
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: fixedExpenseKeys.lists() });
            toast.success('Fixed expense created successfully');
        },
        onError: (error) => {
            toast.error(handleQueryError(error));
        },
    });
};

/**
 * Hook to update a fixed expense
 */
export const useUpdateFixedExpense = () => {
    const queryClient = useQueryClient();

    return useMutation({
        mutationFn: ({ id, data }: { id: number; data: UpdateFixedExpenseDto }) =>
            fixedExpenseService.update(id, data),
        onSuccess: (data) => {
            queryClient.invalidateQueries({ queryKey: fixedExpenseKeys.lists() });
            queryClient.invalidateQueries({ queryKey: fixedExpenseKeys.detail(data.id) });
            toast.success('Fixed expense updated successfully');
        },
        onError: (error) => {
            toast.error(handleQueryError(error));
        },
    });
};

/**
 * Hook to resubmit a rejected maker request for a fixed expense (new MR, same due date)
 */
export const useResubmitFixedExpense = () => {
    const queryClient = useQueryClient();

    return useMutation({
        mutationFn: (target: number | { id: number; cycleId?: number }) => {
            if (typeof target === 'number') return fixedExpenseService.resubmit(target);
            return fixedExpenseService.resubmit(target.id, target.cycleId);
        },
        onSuccess: (data) => {
            queryClient.invalidateQueries({ queryKey: fixedExpenseKeys.lists() });
            queryClient.invalidateQueries({ queryKey: fixedExpenseKeys.detail(data.id) });
            queryClient.invalidateQueries({ queryKey: fixedExpenseKeys.history(data.id) });
            queryClient.invalidateQueries({ queryKey: [...fixedExpenseKeys.all, 'rejected-cycles'] });
            toast.success('Maker request resubmitted successfully');
        },
        onError: (error) => {
            toast.error(handleQueryError(error));
        },
    });
};

/**
 * Hook to archive / restore a fixed expense (soft delete)
 */
export const useArchiveFixedExpense = () => {
    const queryClient = useQueryClient();

    return useMutation({
        mutationFn: ({ id, deleteStatus }: { id: number; deleteStatus: boolean }) =>
            fixedExpenseService.archive(id, deleteStatus),
        onSuccess: (data) => {
            queryClient.invalidateQueries({ queryKey: fixedExpenseKeys.lists() });
            queryClient.invalidateQueries({ queryKey: fixedExpenseKeys.detail(data.id) });
            toast.success(data.deleteStatus ? 'Fixed expense archived' : 'Fixed expense restored');
        },
        onError: (error) => {
            toast.error(handleQueryError(error));
        },
    });
};
