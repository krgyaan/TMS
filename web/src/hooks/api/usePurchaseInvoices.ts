import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { purchaseInvoiceApi } from "@/services/api/purchase-invoice.api";
import { purchaseOrderKeys } from "./usePurchaseOrders";
import { hoItemsKeys } from "./useHoItems";
import {
    overviewInvalidationKey,
    projectIdFromPayload,
} from "./projectDashboard.keys";

export function useAllPurchaseInvoices(status?: string) {
    return useQuery({
        queryKey: ["purchase-invoices", "all", status ?? "all"],
        queryFn: () => purchaseInvoiceApi.getAll(status),
    });
}

export function usePurchaseInvoiceTabCounts() {
    return useQuery({
        queryKey: ["purchase-invoices", "tab-counts"],
        queryFn: () => purchaseInvoiceApi.getTabCounts(),
    });
}

export function usePurchaseInvoiceDetails(id: number) {
    return useQuery({
        queryKey: ["purchase-invoices", id],
        queryFn: () => purchaseInvoiceApi.getById(id),
        enabled: !!id,
    });
}

export function useProjectPurchaseInvoices(projectId: number) {
    return useQuery({
        queryKey: ["purchase-invoices", "project", projectId],
        queryFn: () => purchaseInvoiceApi.getByProject(projectId),
        enabled: !!projectId,
    });
}

function invalidatePurchaseInvoiceQueries(
    queryClient: ReturnType<typeof useQueryClient>,
    data: any,
    variables: any,
) {
    queryClient.invalidateQueries({ queryKey: ["purchase-invoices"] });
    queryClient.invalidateQueries({ queryKey: ["vendor-work-orders"] });
    queryClient.invalidateQueries({ queryKey: purchaseOrderKeys.all });
    queryClient.invalidateQueries({
        queryKey: overviewInvalidationKey(
            projectIdFromPayload(data) ??
                projectIdFromPayload(variables?.data ?? variables),
        ),
    });
}

export function useCreatePurchaseInvoice() {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: (data: any) => purchaseInvoiceApi.create(data),
        onSuccess: (data, variables) => {
            // Invoice creation can rewrite the order's items and extra charges,
            // which changes approved procurement totals and category amounts.
            invalidatePurchaseInvoiceQueries(queryClient, data, variables);
        },
    });
}

export function useUpdatePurchaseInvoice() {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: ({ id, data }: { id: number; data: any }) => purchaseInvoiceApi.update(id, data),
        onSuccess: (data, variables) => {
            invalidatePurchaseInvoiceQueries(queryClient, data, variables);
        },
    });
}

export function usePurchaseInvoiceApproval() {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: ({ id, data }: { id: number; data: { approve: boolean; remark?: string } }) =>
            purchaseInvoiceApi.setApproval(id, data),
        onSuccess: (data, variables) => {
            invalidatePurchaseInvoiceQueries(queryClient, data, variables);
            queryClient.invalidateQueries({ queryKey: ["inventory"] });
            void queryClient.invalidateQueries({ queryKey: hoItemsKeys.all });
            queryClient.invalidateQueries({ queryKey: ["gst-checklist"] });
            queryClient.invalidateQueries({ queryKey: ["gst-checklists"] });
            queryClient.invalidateQueries({ queryKey: ["gst-2b-reco"] });
        },
    });
}
