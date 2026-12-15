import { saleInvoiceApi } from "@/services/api/sale-invoice.api";
import { purchaseOrderKeys } from "./usePurchaseOrders";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

const saleInvoiceKeys = {
    all: ["sale-invoices"] as const,
    woBillingData: (projectId: number) => [...saleInvoiceKeys.all, "wo-billing-data", projectId] as const,
    projectSaleInvoices: (projectId: number) => [...saleInvoiceKeys.all, "project", projectId] as const,
    allSaleInvoices: () => [...saleInvoiceKeys.all, "all"] as const,
    saleInvoice: (id: number) => [...saleInvoiceKeys.all, id] as const,
    pdfVersions: (id: number) => [...saleInvoiceKeys.all, "pdf-versions", id] as const,
};

/**
 * Finalized or edited sale invoices change the invoiced quantity used by the
 * approved-PO material inventory shown in the Project Summary Sheet.
 */
const invalidateSaleInvoiceInventory = (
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
        queryKey: saleInvoiceKeys.woBillingData(projectId!),
        queryFn: () => saleInvoiceApi.getWoBillingData(projectId!),
        enabled: !!projectId,
    });
};

export const useCreateSaleInvoice = () => {
    const queryClient = useQueryClient();

    return useMutation({
        mutationFn: (data: any) => saleInvoiceApi.createSaleInvoice(data),
        onSuccess: data => {
            queryClient.invalidateQueries({ queryKey: saleInvoiceKeys.all });
            // A new invoice starts in "oe_request", which already counts toward
            // the approved-PO invoiced quantity shown on the Summary Sheet.
            invalidateSaleInvoiceInventory(queryClient, data);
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
        }) => saleInvoiceApi.addWoAddress(type, { woDetailId, customerName, address, gst }),
        onSuccess: () => {
            // Refresh the WO billing data so the new address shows up in the picker.
            queryClient.invalidateQueries({ queryKey: ["sale-invoices", "wo-billing-data"] });
        },
    });
};

export const useProjectSaleInvoices = (projectId: number | null) => {
    return useQuery({
        queryKey: saleInvoiceKeys.projectSaleInvoices(projectId!),
        queryFn: () => saleInvoiceApi.getProjectSaleInvoices(projectId!),
        enabled: !!projectId,
    });
};

export const useAllSaleInvoices = () => {
    return useQuery({
        queryKey: saleInvoiceKeys.allSaleInvoices(),
        queryFn: () => saleInvoiceApi.getAllSaleInvoices(),
    });
};

export const useSaleInvoice = (id: number | null) => {
    return useQuery({
        queryKey: saleInvoiceKeys.saleInvoice(id!),
        queryFn: () => saleInvoiceApi.getSaleInvoiceById(id!),
        enabled: !!id,
    });
};

export const useUpdateSaleInvoiceStatus = () => {
    const queryClient = useQueryClient();

    return useMutation({
        mutationFn: ({ id, ...data }: { id: number; status: string; invoiceDocPaths?: string[] }) =>
            saleInvoiceApi.updateSaleInvoiceStatus(id, data),
        onSuccess: data => {
            queryClient.invalidateQueries({ queryKey: saleInvoiceKeys.all });
            invalidateSaleInvoiceInventory(queryClient, data);
        },
    });
};

export const useUpdateSaleInvoice = () => {
    const queryClient = useQueryClient();

    return useMutation({
        mutationFn: ({ id, ...data }: { id: number } & Record<string, any>) =>
            saleInvoiceApi.updateSaleInvoice(id, data),
        onSuccess: data => {
            queryClient.invalidateQueries({ queryKey: saleInvoiceKeys.all });
            invalidateSaleInvoiceInventory(queryClient, data);
        },
    });
};

export const useRetrySaleInvoicePdf = () => {
    const queryClient = useQueryClient();

    return useMutation({
        mutationFn: (id: number) => saleInvoiceApi.retryPdfGeneration(id),
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: saleInvoiceKeys.all });
        },
    });
};

export const useUpdateSaleInvoiceBillingDetails = () => {
    const queryClient = useQueryClient();

    return useMutation({
        mutationFn: ({ id, ...data }: { id: number; billingCustomerName: string; billingAddress: string; billingGst: string }) =>
            saleInvoiceApi.updateBillingDetails(id, data),
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: saleInvoiceKeys.all });
        },
    });
};

export const useCreateSaleInvoiceDraft = () => {
    const queryClient = useQueryClient();

    return useMutation({
        mutationFn: (id: number) => saleInvoiceApi.createDraft(id),
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: saleInvoiceKeys.all });
        },
    });
};

export const useSubmitTlApproval = () => {
    const queryClient = useQueryClient();

    return useMutation({
        mutationFn: ({ id, ...data }: { id: number; tlStatus: number; tlComment?: string; editFields?: unknown[]; rejectionFields?: unknown[] }) =>
            saleInvoiceApi.submitTlApproval(id, data),
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: saleInvoiceKeys.all });
        },
    });
};

export const useAccountsApproval = () => {
    const queryClient = useQueryClient();

    return useMutation({
        mutationFn: ({ id, ...data }: { id: number; approve: boolean; remark?: string }) => saleInvoiceApi.decideAccountApproval(id, data),
        onSuccess: data => {
            queryClient.invalidateQueries({ queryKey: saleInvoiceKeys.all });
            invalidateSaleInvoiceInventory(queryClient, data);
        },
    });
};

export const useApproveSaleInvoice = () => {
    const queryClient = useQueryClient();

    return useMutation({
        mutationFn: (id: number) => saleInvoiceApi.approve(id),
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: saleInvoiceKeys.all });
        },
    });
};

export const useRequestSaleInvoiceChanges = () => {
    const queryClient = useQueryClient();

    return useMutation({
        mutationFn: ({ id, remark }: { id: number; remark: string }) => saleInvoiceApi.requestChanges(id, remark),
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: saleInvoiceKeys.all });
        },
    });
};

export const useRejectSaleInvoice = () => {
    const queryClient = useQueryClient();

    return useMutation({
        mutationFn: ({ id, remark }: { id: number; remark: string }) => saleInvoiceApi.reject(id, remark),
        onSuccess: data => {
            queryClient.invalidateQueries({ queryKey: saleInvoiceKeys.all });
            // "rejected" invoices drop out of the invoiced-quantity aggregation.
            invalidateSaleInvoiceInventory(queryClient, data);
        },
    });
};

export const useFinalizeSaleInvoice = () => {
    const queryClient = useQueryClient();

    return useMutation({
        mutationFn: (id: number) => saleInvoiceApi.finalize(id),
        onSuccess: data => {
            queryClient.invalidateQueries({ queryKey: saleInvoiceKeys.all });
            invalidateSaleInvoiceInventory(queryClient, data);
        },
    });
};

export const useSaleInvoicePdfVersions = (id: number | null) => {
    return useQuery({
        queryKey: saleInvoiceKeys.pdfVersions(id!),
        queryFn: () => saleInvoiceApi.getPdfVersions(id!),
        enabled: !!id,
    });
};

export const useDeleteSaleInvoicePdfVersion = () => {
    const queryClient = useQueryClient();

    return useMutation({
        mutationFn: ({ id, version }: { id: number; version: string }) => saleInvoiceApi.deletePdfVersion(id, version),
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: saleInvoiceKeys.all });
        },
    });
};