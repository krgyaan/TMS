import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { purchaseInvoiceApi } from "@/services/api/purchase-invoice.api";
import { purchaseOrderKeys } from "./usePurchaseOrders";
import {
    overviewInvalidationKey,
    projectIdFromPayload,
} from "./projectDashboard.keys";

export function useAllPurchaseInvoices() {
    return useQuery({
        queryKey: ["purchase-invoices", "all"],
        queryFn: () => purchaseInvoiceApi.getAll(),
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

export function useCreatePurchaseInvoice() {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: (data: any) => purchaseInvoiceApi.create(data),
        onSuccess: (data, variables) => {
            queryClient.invalidateQueries({ queryKey: ["purchase-invoices"] });
            queryClient.invalidateQueries({ queryKey: ["vendor-work-orders"] });
            queryClient.invalidateQueries({ queryKey: purchaseOrderKeys.all });
            // Invoice creation can rewrite the order's items and extra charges,
            // which changes approved procurement totals and category amounts.
            queryClient.invalidateQueries({
                queryKey: overviewInvalidationKey(
                    projectIdFromPayload(data) ??
                        projectIdFromPayload(variables),
                ),
            });
        },
    });
}

export function useUpdatePurchaseInvoice() {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: ({ id, data }: { id: number; data: any }) => purchaseInvoiceApi.update(id, data),
        onSuccess: (data, variables) => {
            queryClient.invalidateQueries({ queryKey: ["purchase-invoices"] });
            queryClient.invalidateQueries({ queryKey: ["vendor-work-orders"] });
            queryClient.invalidateQueries({ queryKey: purchaseOrderKeys.all });
            queryClient.invalidateQueries({
                queryKey: overviewInvalidationKey(
                    projectIdFromPayload(data) ??
                        projectIdFromPayload(variables.data),
                ),
            });
        },
    });
}
