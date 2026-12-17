import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { vendorWorkOrderApi } from "@/services/api/vendor-work-order.api";
import type { VendorSendPayload } from "@/services/api/vendor-dispatch.api";
import { VENDOR_DISPATCH_QUERY_KEY } from "@/services/api/vendor-dispatch.api";
import type { CreateVendorWorkOrderDTO, SetVwoApprovalDTO, UpdateVendorWorkOrderDTO } from "@/modules/operations/vendor-work-orders/helpers/vwoForm.types";
import { overviewInvalidationKey, projectIdFromPayload } from "./projectDashboard.keys";

export const vwoKeys = {
    all: ["vendor-work-orders"] as const,
};

export function useAllVendorWorkOrders(status?: string, section?: string) {
    return useQuery({
        queryKey: [...vwoKeys.all, "all", section, status],
        queryFn: () => vendorWorkOrderApi.getAll(status, section),
        placeholderData: (previousData) => previousData,
    });
}

export function useVendorWorkOrderApprovalCounts(section?: string) {
    return useQuery({
        queryKey: [...vwoKeys.all, "approval-counts", section],
        queryFn: () => vendorWorkOrderApi.getApprovalCounts(section),
        staleTime: 30 * 1000,
    });
}

export function useSetVwoApproval() {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: ({ id, data }: { id: number; data: SetVwoApprovalDTO }) =>
            vendorWorkOrderApi.setApproval(id, data),
        onSuccess: data => {
            queryClient.invalidateQueries({ queryKey: vwoKeys.all });
            // Accounts may have added recipients.
            queryClient.invalidateQueries({ queryKey: [VENDOR_DISPATCH_QUERY_KEY] });
            queryClient.invalidateQueries({
                queryKey: overviewInvalidationKey(
                    (data as { projectId?: unknown } | null)?.projectId,
                ),
            });
        },
    });
}

export function useSubmitVwoTlApproval() {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: ({
            id,
            data,
        }: {
            id: number;
            data: {
                tlStatus: 1 | 2 | 3;
                tlComment?: string;
                rejectionFields?: Array<{ field: string; label?: string; remark: string }>;
                editFields?: Array<{ field: string; label?: string; oldValue: string; newValue: string; remark?: string }>;
                vendorSend?: VendorSendPayload;
            };
        }) => vendorWorkOrderApi.submitTlApproval(id, data),
        onSuccess: (data, variables) => {
            queryClient.invalidateQueries({ queryKey: vwoKeys.all });
            queryClient.invalidateQueries({ queryKey: ["vendor-work-orders", variables.id] });
            // Saved vendor recipients can change at re-approval.
            queryClient.invalidateQueries({ queryKey: [VENDOR_DISPATCH_QUERY_KEY] });
            // The TL rejection branch sets woApproved = false, which changes the
            // approved VWO aggregate returned by the project overview.
            queryClient.invalidateQueries({
                queryKey: overviewInvalidationKey(
                    (data as { projectId?: unknown } | null)?.projectId,
                ),
            });
        },
    });
}

export function useVendorWorkOrderDetails(id: number) {
    return useQuery({
        queryKey: ["vendor-work-orders", id],
        queryFn: () => vendorWorkOrderApi.getById(id),
        enabled: !!id,
    });
}

export function useProjectVendorWorkOrders(projectId: number) {
    return useQuery({
        queryKey: ["vendor-work-orders", "project", projectId],
        queryFn: () => vendorWorkOrderApi.getByProject(projectId),
        enabled: !!projectId,
    });
}

export function useNextVWONumber(projectName?: string) {
    return useQuery({
        queryKey: ["vendor-work-orders", "next-number", projectName],
        queryFn: () => vendorWorkOrderApi.getNextWONumber(projectName),
        enabled: !!projectName,
    });
}

export function useCreateVendorWorkOrder() {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: (data: CreateVendorWorkOrderDTO) => vendorWorkOrderApi.create(data),
        onSuccess: (data, variables) => {
            queryClient.invalidateQueries({ queryKey: ["vendor-work-orders"] });
            queryClient.invalidateQueries({
                queryKey: overviewInvalidationKey(
                    projectIdFromPayload(data) ??
                        projectIdFromPayload(variables),
                ),
            });
        },
    });
}

export function useUpdateVendorWorkOrder() {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: ({ id, data }: { id: number; data: UpdateVendorWorkOrderDTO }) =>
            vendorWorkOrderApi.update(id, data),
        onSuccess: (data, variables) => {
            queryClient.invalidateQueries({ queryKey: ["vendor-work-orders"] });
            // Approved VWOs can be edited (amounts, category, extra charges).
            queryClient.invalidateQueries({
                queryKey: overviewInvalidationKey(
                    projectIdFromPayload(data) ??
                        projectIdFromPayload(variables.data),
                ),
            });
        },
    });
}

export function useRetryVendorWorkOrderPdf() {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: (id: number) => vendorWorkOrderApi.retryPdfGeneration(id),
        onSuccess: (_data, id) => {
            queryClient.invalidateQueries({ queryKey: ["vendor-work-order", id] });
            queryClient.invalidateQueries({ queryKey: ["vendor-work-orders", id] });
        },
    });
}
