import { deliveryChallanApi } from "@/services/api/delivery-challan.api";
import type {
    DeliveryChallanTab,
    DeliveryChallanTabCounts,
} from "@/modules/operations/delivery-challans/helpers/deliveryChallan.types";
import { purchaseOrderKeys } from "./usePurchaseOrders";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

const deliveryChallanKeys = {
    all: ["delivery-challans"] as const,
    woBillingData: (projectId: number) => [...deliveryChallanKeys.all, "wo-billing-data", projectId] as const,
    projectDeliveryChallans: (projectId: number) => [...deliveryChallanKeys.all, "project", projectId] as const,
    allDeliveryChallans: (section?: string, tab?: DeliveryChallanTab) =>
        [...deliveryChallanKeys.all, "all", section ?? "all", tab ?? "all"] as const,
    tabCounts: (section?: string) => [...deliveryChallanKeys.all, "tab-counts", section ?? "all"] as const,
    deliveryChallan: (id: number) => [...deliveryChallanKeys.all, id] as const,
    pdfVersions: (id: number) => [...deliveryChallanKeys.all, "pdf-versions", id] as const,
};

/**
 * Finalized or edited sale invoices change the invoiced quantity used by the
 * approved-PO material inventory shown in the Project Summary Sheet.
 */
const invalidateDeliveryChallanInventory = (
    queryClient: ReturnType<typeof useQueryClient>,
    data: unknown,
) => {
    const projectId = Number(
        (data as { projectId?: unknown } | null)?.projectId,
    );
    if (Number.isFinite(projectId) && projectId > 0) {
        queryClient.invalidateQueries({
            queryKey: purchaseOrderKeys.projectInventory(projectId),
        });
        return;
    }
    queryClient.invalidateQueries({ queryKey: purchaseOrderKeys.all });
};

export const useWoBillingData = (projectId: number | null) => {
    return useQuery({
        queryKey: deliveryChallanKeys.woBillingData(projectId!),
        queryFn: () => deliveryChallanApi.getWoBillingData(projectId!),
        enabled: !!projectId,
    });
};

export const useCreateDeliveryChallan = () => {
    const queryClient = useQueryClient();

    return useMutation({
        mutationFn: (data: any) => deliveryChallanApi.createDeliveryChallan(data),
        onSuccess: data => {
            queryClient.invalidateQueries({ queryKey: deliveryChallanKeys.all });
            // A new invoice starts in "tl_pending", which already counts toward
            // the approved-PO invoiced quantity shown on the Summary Sheet.
            invalidateDeliveryChallanInventory(queryClient, data);
        },
    });
};

export const useAddWoAddress = () => {
    const queryClient = useQueryClient();

    return useMutation({
        mutationFn: ({
            type,
            woDetailId,
            customerName,
            address,
            gst,
        }: {
            type: "billing" | "shipping";
            woDetailId: number;
            customerName: string;
            address: string;
            gst?: string;
        }) => deliveryChallanApi.addWoAddress(type, { woDetailId, customerName, address, gst }),
        onSuccess: () => {
            // Refresh the WO billing data so the new address shows up in the picker.
            queryClient.invalidateQueries({ queryKey: ["delivery-challans", "wo-billing-data"] });
        },
    });
};

export const useProjectDeliveryChallans = (projectId: number | null) => {
    return useQuery({
        queryKey: deliveryChallanKeys.projectDeliveryChallans(projectId!),
        queryFn: () => deliveryChallanApi.getProjectDeliveryChallans(projectId!),
        enabled: !!projectId,
    });
};

export const useAllDeliveryChallans = (section?: string, tab?: DeliveryChallanTab) => {
    return useQuery({
        queryKey: deliveryChallanKeys.allDeliveryChallans(section, tab),
        queryFn: () => deliveryChallanApi.getAllDeliveryChallans(section, tab),
    });
};

export const useDeliveryChallanTabCounts = (section?: string) => {
    return useQuery<DeliveryChallanTabCounts>({
        queryKey: deliveryChallanKeys.tabCounts(section),
        queryFn: () => deliveryChallanApi.getTabCounts(section),
    });
};

export const useDeliveryChallan = (id: number | null) => {
    return useQuery({
        queryKey: deliveryChallanKeys.deliveryChallan(id!),
        queryFn: () => deliveryChallanApi.getDeliveryChallanById(id!),
        enabled: !!id,
    });
};

export const useUpdateDeliveryChallanStatus = () => {
    const queryClient = useQueryClient();

    return useMutation({
        mutationFn: ({ id, ...data }: { id: number; status: string; invoiceDocPaths?: string[] }) =>
            deliveryChallanApi.updateDeliveryChallanStatus(id, data),
        onSuccess: data => {
            queryClient.invalidateQueries({ queryKey: deliveryChallanKeys.all });
            invalidateDeliveryChallanInventory(queryClient, data);
        },
    });
};

export const useUpdateDeliveryChallan = () => {
    const queryClient = useQueryClient();

    return useMutation({
        mutationFn: ({ id, ...data }: { id: number } & Record<string, any>) =>
            deliveryChallanApi.updateDeliveryChallan(id, data),
        onSuccess: data => {
            queryClient.invalidateQueries({ queryKey: deliveryChallanKeys.all });
            invalidateDeliveryChallanInventory(queryClient, data);
        },
    });
};

export const useUpdateDeliveryChallanFull = () => {
    const queryClient = useQueryClient();

    return useMutation({
        mutationFn: ({ id, ...data }: { id: number } & Record<string, any>) =>
            deliveryChallanApi.updateDeliveryChallanFull(id, data),
        onSuccess: data => {
            queryClient.invalidateQueries({ queryKey: deliveryChallanKeys.all });
            invalidateDeliveryChallanInventory(queryClient, data);
        },
    });
};

export const useRetryDeliveryChallanPdf = () => {
    const queryClient = useQueryClient();

    return useMutation({
        mutationFn: (id: number) => deliveryChallanApi.retryPdfGeneration(id),
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: deliveryChallanKeys.all });
        },
    });
};

export const useUpdateDeliveryChallanBillingDetails = () => {
    const queryClient = useQueryClient();

    return useMutation({
        mutationFn: ({ id, ...data }: { id: number; billingCustomerName: string; billingAddress: string; billingGst: string }) =>
            deliveryChallanApi.updateBillingDetails(id, data),
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: deliveryChallanKeys.all });
        },
    });
};

export const useSubmitTlApproval = () => {
    const queryClient = useQueryClient();

    return useMutation({
        mutationFn: ({
            id,
            data,
        }: {
            id: number;
            data: {
                tlStatus: number;
                tlComment?: string;
                editFields?: unknown[];
                rejectionFields?: unknown[];
                vendorSend?: unknown;
            };
        }) => deliveryChallanApi.submitTlApproval(id, data),
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: deliveryChallanKeys.all });
        },
    });
};

export const useAccountsApproval = () => {
    const queryClient = useQueryClient();

    return useMutation({
        mutationFn: ({
            id,
            data,
        }: {
            id: number;
            data: {
                approve: boolean;
                remark?: string;
                vendorAdditions?: { emails?: string[]; numbers?: string[] };
            };
        }) => deliveryChallanApi.decideAccountApproval(id, data),
        onSuccess: response => {
            queryClient.invalidateQueries({ queryKey: deliveryChallanKeys.all });
            invalidateDeliveryChallanInventory(queryClient, response);
        },
    });
};

export const useApproveDeliveryChallan = () => {
    const queryClient = useQueryClient();

    return useMutation({
        mutationFn: (id: number) => deliveryChallanApi.approve(id),
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: deliveryChallanKeys.all });
        },
    });
};

export const useFinalizeDeliveryChallan = () => {
    const queryClient = useQueryClient();

    return useMutation({
        mutationFn: (id: number) => deliveryChallanApi.finalize(id),
        onSuccess: data => {
            queryClient.invalidateQueries({ queryKey: deliveryChallanKeys.all });
            invalidateDeliveryChallanInventory(queryClient, data);
        },
    });
};

export const useItemCodeReadiness = (projectId: number | null) => {
    return useQuery({
        queryKey: [...deliveryChallanKeys.all, "item-code-readiness", projectId] as const,
        queryFn: () => deliveryChallanApi.getItemCodeReadiness(projectId!),
        enabled: !!projectId,
    });
};


export const useDeliveryChallanPdfVersions = (id: number | null) => {
    return useQuery({
        queryKey: deliveryChallanKeys.pdfVersions(id!),
        queryFn: () => deliveryChallanApi.getPdfVersions(id!),
        enabled: !!id,
    });
};

export const useDeleteDeliveryChallanPdfVersion = () => {
    const queryClient = useQueryClient();

    return useMutation({
        mutationFn: ({ id, version }: { id: number; version: string }) => deliveryChallanApi.deletePdfVersion(id, version),
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: deliveryChallanKeys.all });
        },
    });
};