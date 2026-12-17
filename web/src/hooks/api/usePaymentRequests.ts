import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { paymentRequestsService } from '@/services/api';
import { handleQueryError } from '@/lib/react-query';
import { toast } from 'sonner';
import { useTeamFilter } from '@/hooks/useTeamFilter';
import { tenderInfosService } from '@/services/api/tenders.service';

interface TenderPaymentDetailsResponse {
    id: number;
    tenderNo: string;
    tenderName: string;
    teamMemberName: string | null;
    dueDate: string | null;
    emd: number;
    emdMode: string | null;
    tenderFees: number;
    tenderFeeMode: string | null;
    processingFeeAmount: number | null;
    processingFeeMode: string | null;
    courierName: string | null;
    courierPhone: string | null;
    courierAddress: string | null;
    courierAddressLine1: string | null;
    courierAddressLine2: string | null;
    courierCity: string | null;
    courierState: string | null;
    courierPincode: string | null;
}


export const paymentRequestsKey = {
    all: ['payment-requests'] as const,
    dashboard: () => [...paymentRequestsKey.all, 'dashboard'] as const,
    dashboardTab: (tab: string) => [...paymentRequestsKey.dashboard(), tab] as const,
    dashboardCounts: () => [...paymentRequestsKey.dashboard(), 'counts'] as const,
    lists: () => [...paymentRequestsKey.all, 'list'] as const,
    list: (filters?: { status?: string }) => [...paymentRequestsKey.lists(), { filters }] as const,
    details: () => [...paymentRequestsKey.all, 'detail'] as const,
    detail: (id: number) => [...paymentRequestsKey.details(), id] as const,
    byTender: () => [...paymentRequestsKey.all, 'by-tender'] as const,
    byTenderId: (tenderId: number) => [...paymentRequestsKey.byTender(), tenderId] as const,
    byProject: () => [...paymentRequestsKey.all, 'by-project'] as const,
    byProjectId: (projectId: number) => [...paymentRequestsKey.byProject(), projectId] as const,
    allProjectBiRequests: () => [...paymentRequestsKey.all, 'project-bi-requests'] as const,
    tenderPaymentDetails: (tenderId: number) => ['tender', 'payment-details', tenderId] as const,
    instrumentDetails: (id: number) => [...paymentRequestsKey.all, 'instrument-details', id] as const,
    suretyBondDocuments: (instrumentId: number) => [...paymentRequestsKey.all, 'surety-bond-documents', instrumentId] as const,
};

// Dashboard hook with counts
export const usePaymentDashboard = (
    tab: string = 'pending',
    pagination?: { page: number; limit: number },
    sort?: { sortBy?: string; sortOrder?: 'asc' | 'desc' },
    search?: string
) => {
    const { teamId } = useTeamFilter();
    const teamIdParam = teamId !== null ? teamId : undefined;

    const queryKeyFilters = {
        tab,
        ...pagination,
        ...sort,
        ...(search && { search }),
        teamId: teamIdParam,
    };

    return useQuery({
        queryKey: [...paymentRequestsKey.dashboardTab(tab), queryKeyFilters],
        queryFn: () => paymentRequestsService.getDashboard({
            tab: tab as any,
            ...(pagination && { page: pagination.page, limit: pagination.limit }),
            ...(sort?.sortBy && { sortBy: sort.sortBy }),
            ...(sort?.sortOrder && { sortOrder: sort.sortOrder }),
            ...(search && { search }),
            ...(teamIdParam !== undefined && { teamId: teamIdParam }),
        }),
        placeholderData: (previousData) => {
            if (previousData && typeof previousData === 'object' && 'data' in previousData && 'counts' in previousData) {
                return previousData;
            }
            return undefined;
        },
    });
};

// Counts only hook (for initial tab badge rendering)
export const usePaymentDashboardCounts = () => {
    const { teamId, userId, dataScope } = useTeamFilter();
    const teamIdParam = teamId !== null ? teamId : undefined;
    const queryKey = [...paymentRequestsKey.dashboardCounts(), dataScope, teamId ?? null, userId ?? null];

    return useQuery({
        queryKey,
        queryFn: () => paymentRequestsService.getDashboardCounts(teamIdParam),
        staleTime: 0,
    });
};

// Keep existing hooks for backward compatibility
export const usePaymentRequests = (statusFilter?: string) => {
    return useQuery({
        queryKey: paymentRequestsKey.list({ status: statusFilter }),
        queryFn: () => paymentRequestsService.getDashboard({ tab: statusFilter as any }).then(res => res.data),
    });
};

export const usePaymentRequestsByTender = (tenderId: number | null) => {
    return useQuery({
        queryKey: tenderId ? paymentRequestsKey.byTenderId(tenderId) : paymentRequestsKey.byTenderId(0),
        queryFn: async () => {
            const response = await paymentRequestsService.getByTenderId(tenderId!);
            if (response && typeof response === 'object' && 'requests' in response) {
                return response.requests;
            }
            return response;
        },
        enabled: tenderId !== null && tenderId !== undefined,
    });
};

export const useInstrumentDetails = (paymentRequestId: number | null) => {
    return useQuery({
        queryKey: paymentRequestsKey.instrumentDetails(paymentRequestId ?? 0),
        queryFn: () => paymentRequestsService.getInstrumentsByPaymentRequestId(paymentRequestId!),
        enabled: !!paymentRequestId,
    });
};

export const usePaymentRequest = (id: number | null) => {
    return useQuery({
        queryKey: id ? paymentRequestsKey.detail(id) : paymentRequestsKey.detail(0),
        queryFn: () => paymentRequestsService.getById(id!),
        enabled: !!id,
    });
};

export const usePaymentRequestForEdit = (id: number | null) => {
    return useQuery({
        queryKey: id ? [...paymentRequestsKey.detail(id), 'edit'] : [...paymentRequestsKey.detail(0), 'edit'],
        queryFn: () => paymentRequestsService.getByIdForEdit(id!),
        enabled: !!id,
    });
};

export const useProjectBiRequests = (projectId: number) => {
    return useQuery({
        queryKey: paymentRequestsKey.byProjectId(projectId),
        queryFn: () => paymentRequestsService.getByProjectId(projectId),
        enabled: !!projectId,
    });
};

export const useAllProjectBiRequests = () => {
    return useQuery({
        queryKey: paymentRequestsKey.allProjectBiRequests(),
        queryFn: () => paymentRequestsService.getProjectBiRequests(),
    });
};

export const useCreatePaymentRequest = () => {
    const queryClient = useQueryClient();

    return useMutation({
        mutationFn: ({ tenderId, data }: { tenderId: number; data: any }) =>
            paymentRequestsService.create(tenderId, data),
        onSuccess: (_, variables) => {
            // Invalidate all dashboard queries
            queryClient.invalidateQueries({ queryKey: paymentRequestsKey.dashboard() });
            queryClient.invalidateQueries({ queryKey: paymentRequestsKey.byTenderId(variables.tenderId) });
            if (variables.data?.projectId) {
                queryClient.invalidateQueries({ queryKey: paymentRequestsKey.byProjectId(Number(variables.data.projectId)) });
            }
            toast.success('Payment request(s) created successfully');
        },
        onError: (error) => {
            toast.error(handleQueryError(error));
        },
    });
};

export const useUpdatePaymentRequest = () => {
    const queryClient = useQueryClient();

    return useMutation({
        mutationFn: ({ id, data }: { id: number; data: any }) =>
            paymentRequestsService.update(id, data),
        onSuccess: (data, variables) => {
            queryClient.invalidateQueries({ queryKey: paymentRequestsKey.detail(variables.id) });
            queryClient.invalidateQueries({ queryKey: paymentRequestsKey.dashboard() });
            if (data?.tenderId) {
                queryClient.invalidateQueries({ queryKey: paymentRequestsKey.byTenderId(data.tenderId) });
            }
            const projectId = data?.projectId ?? variables.data?.projectId;
            if (projectId) {
                queryClient.invalidateQueries({ queryKey: paymentRequestsKey.byProjectId(Number(projectId)) });
            }
            toast.success('Payment request updated successfully');
        },
        onError: (error) => {
            toast.error(handleQueryError(error));
        },
    });
};

export const useUpdatePaymentStatus = () => {
    const queryClient = useQueryClient();

    return useMutation({
        mutationFn: ({ id, status, remarks }: { id: number; status: string; remarks?: string }) =>
            paymentRequestsService.updateStatus(id, { status, remarks }),
        onSuccess: (data, variables) => {
            queryClient.invalidateQueries({ queryKey: paymentRequestsKey.detail(variables.id) });
            queryClient.invalidateQueries({ queryKey: paymentRequestsKey.dashboard() });
            if (data?.tenderId) {
                queryClient.invalidateQueries({ queryKey: paymentRequestsKey.byTenderId(data.tenderId) });
            }
            if (data?.projectId) {
                queryClient.invalidateQueries({ queryKey: paymentRequestsKey.byProjectId(Number(data.projectId)) });
            }
            toast.success('Payment request status updated successfully');
        },
        onError: (error) => {
            toast.error(handleQueryError(error));
        },
    });
};

export const useSuretyBondDocuments = (instrumentId: number) => {
    return useQuery({
        queryKey: paymentRequestsKey.suretyBondDocuments(instrumentId),
        queryFn: () => paymentRequestsService.getSuretyBondDocuments(instrumentId),
        enabled: !!instrumentId,
    });
};

export const useUpdateSuretyBondDocuments = () => {
    const queryClient = useQueryClient();

    return useMutation({
        mutationFn: ({ instrumentId, data }: { instrumentId: number; data: any }) =>
            paymentRequestsService.updateSuretyBondDocuments(instrumentId, data),
        onSuccess: (_data, variables) => {
            queryClient.invalidateQueries({ queryKey: paymentRequestsKey.suretyBondDocuments(variables.instrumentId) });
            queryClient.invalidateQueries({ queryKey: paymentRequestsKey.dashboard() });
            queryClient.invalidateQueries({ queryKey: paymentRequestsKey.all });
        },
    });
};

export const useEmdTenderFeeDetails = (tenderId: number | null) => {
    return useQuery<TenderPaymentDetailsResponse>({
        queryKey: paymentRequestsKey.tenderPaymentDetails(tenderId ?? 0),
        queryFn: async () => {
            if (!tenderId) return null;
            return tenderInfosService.getPaymentDetails(tenderId);
        },
        enabled: !!tenderId,
        staleTime: Infinity,
    });
};

// MOM Remarks
export const useMomRemarks = (requestId: number | null) => {
    return useQuery({
        queryKey: [...paymentRequestsKey.all, 'mom', requestId],
        queryFn: () => paymentRequestsService.getMomRemarks(requestId!),
        enabled: !!requestId,
    });
};

export const useAddMomRemark = () => {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: ({ requestId, data }: { requestId: number; data: { remark: string; instrumentId?: number | null } }) =>
            paymentRequestsService.addMomRemark(requestId, data),
        onSuccess: (_, variables) => {
            queryClient.invalidateQueries({ queryKey: [...paymentRequestsKey.all, 'mom', variables.requestId] });
            toast.success('Remark added successfully');
        },
        onError: (error) => {
            toast.error(handleQueryError(error));
        },
    });
};

export const useTodayMomRemarks = () => {
    return useQuery({
        queryKey: [...paymentRequestsKey.all, 'mom', 'today'],
        queryFn: () => paymentRequestsService.getTodayMomRemarks(),
    });
};