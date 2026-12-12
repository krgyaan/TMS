import { useTeamFilter } from "@/hooks/useTeamFilter";
import { handleQueryError } from "@/lib/react-query";
import type {
    AssignOeDto,
    CreateWoBasicDetailBatchDto,
    CreateWoBasicDetailDto,
    ReviseOrderDto,
    UpdateWoBasicDetailDto,
    WoBasicDetailsFilters,
} from "@/modules/operations/types/wo.types";
import { woBasicDetailsService } from "@/services/api/wo-basic-details.api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { overviewInvalidationKey } from "./projectDashboard.keys";

// QUERY KEYS
export const woBasicDetailsKeys = {
    all: ["wo-basic-details"] as const,
    lists: () => [...woBasicDetailsKeys.all, "list"] as const,
    list: (filters?: WoBasicDetailsFilters) => {
        const { teamId, userId, dataScope, ...rest } = filters || {};
        return [...woBasicDetailsKeys.lists(), { teamId, userId, dataScope, ...rest }] as const;
    },
    details: () => [...woBasicDetailsKeys.all, "detail"] as const,
    detail: (id: number) => [...woBasicDetailsKeys.details(), id] as const,
    detailWithRelations: (id: number) => [...woBasicDetailsKeys.details(), id, "with-relations"] as const,
    oeAssignments: (id: number) => [...woBasicDetailsKeys.all, "oe-assignments", id] as const,
    byTender: (tenderId: number) => [...woBasicDetailsKeys.all, "by-tender", tenderId] as const,
    byEnquiry: (enquiryId: number) => [...woBasicDetailsKeys.all, "by-enquiry", enquiryId] as const,
    dashboardSummary: (teamId?: number | null) => [...woBasicDetailsKeys.all, "dashboard-summary", teamId] as const,
    pendingAssignments: (teamId?: number | null) => [...woBasicDetailsKeys.all, "pending-assignments", teamId] as const,
    workflowStatus: (teamId?: number | null) => [...woBasicDetailsKeys.all, "workflow-status", teamId] as const,
    projectCodeCheck: (code: string) => [...woBasicDetailsKeys.all, "project-code-check", code] as const,
};

// QUERY HOOKS
export const useWoBasicDetails = (filters?: WoBasicDetailsFilters) => {
    const { queryParams: teamParams } = useTeamFilter();

    const mergedFilters = {
        ...teamParams,
        ...(filters || {}),
    };

    return useQuery({
        queryKey: woBasicDetailsKeys.list(mergedFilters),
        queryFn: () => woBasicDetailsService.getAll(mergedFilters),
        placeholderData: previousData => previousData,
    });
};

export const useWoBasicDetailById = (id: number) => {
    return useQuery({
        queryKey: woBasicDetailsKeys.detail(id),
        queryFn: () => woBasicDetailsService.getById(id),
        enabled: !!id,
    });
};

export const useWoBasicDetailWithRelations = (id: number) => {
    return useQuery({
        queryKey: woBasicDetailsKeys.detailWithRelations(id),
        queryFn: () => woBasicDetailsService.getByIdWithRelations(id),
        enabled: !!id,
    });
};

export const useWoBasicDetailsByTender = (tenderId: number) => {
    return useQuery({
        queryKey: woBasicDetailsKeys.byTender(tenderId),
        queryFn: () => woBasicDetailsService.getByTenderId(tenderId),
        enabled: !!tenderId,
    });
};

export const useWoBasicDetailsByEnquiry = (enquiryId: number) => {
    return useQuery({
        queryKey: woBasicDetailsKeys.byEnquiry(enquiryId),
        queryFn: () => woBasicDetailsService.getByEnquiryId(enquiryId),
        enabled: !!enquiryId,
    });
};

export const useOeAssignments = (id: number) => {
    return useQuery({
        queryKey: woBasicDetailsKeys.oeAssignments(id),
        queryFn: () => woBasicDetailsService.getOeAssignments(id),
        enabled: !!id,
    });
};

export const useOrderRevisions = (id: number) => {
    return useQuery({
        queryKey: [...woBasicDetailsKeys.all, "revisions", id] as const,
        queryFn: () => woBasicDetailsService.getOrderRevisions(id),
        enabled: !!id,
    });
};

export const useWoBasicDetailsDashboardSummary = () => {
    const { teamId } = useTeamFilter();
    // Only pass teamId for Super User/Admin (dataScope === 'all') when a team is selected
    const teamIdParam = teamId !== null ? teamId : undefined;

    return useQuery({
        queryKey: woBasicDetailsKeys.dashboardSummary(teamIdParam ?? null),
        queryFn: () => woBasicDetailsService.getDashboardSummary(teamIdParam),
        staleTime: 0,
    });
};

export const useWoBasicDetailPrefill = (tenderId: number | null) => {
    return useQuery({
        queryKey: [...woBasicDetailsKeys.all, "prefill", tenderId] as const,
        queryFn: () => woBasicDetailsService.getPrefillData(tenderId!),
        enabled: !!tenderId,
    });
};

export const useCheckProjectCode = (projectCode: string) => {
    return useQuery({
        queryKey: woBasicDetailsKeys.projectCodeCheck(projectCode),
        queryFn: () => woBasicDetailsService.checkProjectCodeExists(projectCode),
        enabled: !!projectCode && projectCode.length > 0,
    });
};

export const useCheckProjectName = (projectName: string, teamId?: number) => {
    return useQuery({
        queryKey: [...woBasicDetailsKeys.all, "project-name-check", projectName, teamId] as const,
        queryFn: () => woBasicDetailsService.checkProjectNameExists(projectName, teamId),
        enabled: !!projectName && projectName.trim().length > 0,
    });
};

// MUTATION HOOKS
export const useCreateWoBasicDetail = () => {
    const queryClient = useQueryClient();

    return useMutation({
        mutationFn: (data: CreateWoBasicDetailDto) => woBasicDetailsService.create(data),
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: woBasicDetailsKeys.all });
            toast.success("WO Basic Detail created successfully");
        },
        onError: (error: any) => {
            toast.error(handleQueryError(error));
        },
    });
};

export const useCreateWoBasicDetailBatch = () => {
    const queryClient = useQueryClient();

    return useMutation({
        mutationFn: (data: CreateWoBasicDetailBatchDto) => woBasicDetailsService.createBatch(data),
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: woBasicDetailsKeys.all });
            toast.success("Work orders created successfully");
        },
        onError: error => {
            toast.error(handleQueryError(error));
        },
    });
};

export const useUpdateWoBasicDetail = () => {
    const queryClient = useQueryClient();

    return useMutation({
        mutationFn: ({ id, data }: { id: number; data: UpdateWoBasicDetailDto }) => woBasicDetailsService.update(id, data),
        onSuccess: (_, { id }) => {
            queryClient.invalidateQueries({ queryKey: woBasicDetailsKeys.all });
            queryClient.invalidateQueries({ queryKey: woBasicDetailsKeys.detail(id) });
            // Stored gross margin / receipt are the Planned GP fallback source.
            queryClient.invalidateQueries({ queryKey: overviewInvalidationKey(undefined) });
            toast.success("WO Basic Detail updated successfully");
        },
        onError: (error: any) => {
            toast.error(handleQueryError(error));
        },
    });
};

export const useDeleteWoBasicDetail = () => {
    const queryClient = useQueryClient();

    return useMutation({
        mutationFn: (id: number) => woBasicDetailsService.remove(id),
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: woBasicDetailsKeys.all });
            queryClient.invalidateQueries({ queryKey: overviewInvalidationKey(undefined) });
            toast.success("WO Basic Detail deleted successfully");
        },
        onError: (error: any) => {
            toast.error(handleQueryError(error));
        },
    });
};

// OE Assignment Mutations
export const useAssignOe = () => {
    const queryClient = useQueryClient();

    return useMutation({
        mutationFn: ({ id, data }: { id: number; data: AssignOeDto }) => woBasicDetailsService.assignOe(id, data),
        onSuccess: (_, { id }) => {
            queryClient.invalidateQueries({ queryKey: woBasicDetailsKeys.all });
            queryClient.invalidateQueries({ queryKey: woBasicDetailsKeys.detail(id) });
            queryClient.invalidateQueries({ queryKey: woBasicDetailsKeys.oeAssignments(id) });
            queryClient.invalidateQueries({ queryKey: woBasicDetailsKeys.pendingAssignments() });
            toast.success("OE assigned successfully");
        },
        onError: (error: any) => {
            toast.error(handleQueryError(error));
        },
    });
};

// Order Revision Mutations
export const useReviseOrder = () => {
    const queryClient = useQueryClient();

    return useMutation({
        mutationFn: ({ id, data }: { id: number; data: ReviseOrderDto }) => woBasicDetailsService.reviseOrder(id, data),
        onSuccess: (_, { id }) => {
            queryClient.invalidateQueries({ queryKey: woBasicDetailsKeys.all });
            queryClient.invalidateQueries({ queryKey: woBasicDetailsKeys.detail(id) });
            queryClient.invalidateQueries({ queryKey: [...woBasicDetailsKeys.all, "revisions", id] });
            toast.success("Order revised successfully");
        },
        onError: (error: any) => {
            toast.error(handleQueryError(error));
        },
    });
};
