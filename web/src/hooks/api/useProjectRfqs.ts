import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { handleQueryError } from "@/lib/react-query";
import { projectRfqsService } from "@/services/api";
import { rfqsKey } from "@/hooks/api/useRfqs";
import { useTeamFilter } from "@/hooks/useTeamFilter";
import type {
    CreateProjectRfqDto,
    ProjectRfqFilters,
    UpdateProjectRfqDto,
} from "@/modules/tendering/rfqs/helpers/rfq.types";

export const projectRfqsKey = {
    all: ["project-rfqs"] as const,
    lists: () => [...projectRfqsKey.all, "list"] as const,
    dashboard: (filters?: ProjectRfqFilters) => [...projectRfqsKey.lists(), "dashboard", { filters }] as const,
    counts: () => [...projectRfqsKey.all, "counts"] as const,
    byProject: (projectId: number) => [...projectRfqsKey.all, "by-project", projectId] as const,
    detail: (id: number) => [...projectRfqsKey.all, "detail", id] as const,
};

export const useProjectRfqs = (projectId: number | null) => {
    return useQuery({
        queryKey: projectRfqsKey.byProject(projectId ?? 0),
        queryFn: async () => {
            try {
                const list = await projectRfqsService.getByProjectId(projectId ?? 0);
                return Array.isArray(list) ? list : [];
            } catch (error: any) {
                if (error?.response?.status === 404) {
                    return [];
                }
                throw error;
            }
        },
        enabled: !!projectId,
    });
};

export const useProjectRfq = (id: number | null) => {
    return useQuery({
        queryKey: projectRfqsKey.detail(id ?? 0),
        queryFn: () => projectRfqsService.getById(id ?? 0),
        enabled: !!id,
    });
};

export const useProjectRfqsDashboard = (filters?: ProjectRfqFilters) => {
    const { teamId, userId, dataScope } = useTeamFilter();
    const teamIdParam = teamId !== null ? teamId : undefined;

    const effectiveFilters: ProjectRfqFilters | undefined = filters
        ? { ...filters, ...(teamIdParam !== undefined ? { teamId: teamIdParam } : {}) }
        : (teamIdParam !== undefined ? ({ teamId: teamIdParam } as ProjectRfqFilters) : undefined);

    const queryKeyFilters = {
        ...filters,
        dataScope,
        teamId: teamId ?? undefined,
        userId: userId ?? null,
    };

    return useQuery({
        queryKey: projectRfqsKey.dashboard(queryKeyFilters),
        queryFn: () => projectRfqsService.getDashboard(effectiveFilters),
        placeholderData: (previousData) => previousData,
    });
};

export const useProjectRfqsDashboardCounts = () => {
    const { teamId, userId, dataScope } = useTeamFilter();
    const teamIdParam = teamId !== null ? teamId : undefined;

    return useQuery({
        queryKey: [...projectRfqsKey.counts(), dataScope, teamId ?? null, userId ?? null],
        queryFn: () => projectRfqsService.getDashboardCounts(teamIdParam),
        staleTime: 0,
    });
};

const invalidateProjectRfqCaches = (queryClient: ReturnType<typeof useQueryClient>, projectId?: number) => {
    queryClient.invalidateQueries({ queryKey: projectRfqsKey.lists() });
    queryClient.invalidateQueries({ queryKey: projectRfqsKey.counts() });
    if (projectId) {
        queryClient.invalidateQueries({ queryKey: projectRfqsKey.byProject(projectId) });
    }
    // Tender RFQ caches share the same engine on the API; refresh their lists too.
    queryClient.invalidateQueries({ queryKey: rfqsKey.lists() });
};

export const useCreateProjectRfq = () => {
    const queryClient = useQueryClient();

    return useMutation({
        mutationFn: (data: CreateProjectRfqDto) => projectRfqsService.create(data),
        onSuccess: (_, variables) => {
            invalidateProjectRfqCaches(queryClient, variables.projectId);
            toast.success("RFQ sent to vendors successfully");
        },
        onError: (error) => {
            toast.error(handleQueryError(error));
        },
    });
};

export const useUpdateProjectRfq = () => {
    const queryClient = useQueryClient();

    return useMutation({
        mutationFn: ({ id, data }: { id: number; data: UpdateProjectRfqDto }) => projectRfqsService.update(id, data),
        onSuccess: (_, variables) => {
            invalidateProjectRfqCaches(queryClient);
            queryClient.invalidateQueries({ queryKey: projectRfqsKey.detail(variables.id) });
            toast.success("RFQ updated successfully");
        },
        onError: (error) => {
            toast.error(handleQueryError(error));
        },
    });
};
