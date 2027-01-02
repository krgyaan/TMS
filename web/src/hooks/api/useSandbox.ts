import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
    sandboxService,
    type EwayBillGenerateInput,
    type EwayBillSourceType,
} from "@/services/api/sandbox.service";

export const sandboxKey = {
    status: ["sandbox", "status"] as const,
    einvoice: (saleInvoiceId: number) => ["sandbox", "einvoice", saleInvoiceId] as const,
    ewaybill: (sourceType: EwayBillSourceType, sourceId: number) =>
        ["sandbox", "ewaybill", sourceType, sourceId] as const,
    projectEwayBills: (projectId: number) => ["eway-bills", projectId] as const,
};

export const useSandboxStatus = () => {
    return useQuery({
        queryKey: sandboxKey.status,
        queryFn: () => sandboxService.getStatus(),
        refetchInterval: 60_000,
        refetchOnWindowFocus: true,
        staleTime: 30_000,
    });
};

export const useEInvoiceStatus = (saleInvoiceId: number | null) => {
    return useQuery({
        queryKey: sandboxKey.einvoice(saleInvoiceId ?? 0),
        queryFn: () => sandboxService.getEInvoice(saleInvoiceId!),
        enabled: Number.isInteger(saleInvoiceId) && (saleInvoiceId ?? 0) > 0,
        refetchOnWindowFocus: false,
    });
};

export const useGenerateEInvoice = (saleInvoiceId: number) => {
    const queryClient = useQueryClient();

    return useMutation({
        mutationFn: (data?: { invoiceNumber?: string; invoiceDate?: string }) => sandboxService.generateEInvoice(saleInvoiceId, data),
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: sandboxKey.einvoice(saleInvoiceId) });
            queryClient.invalidateQueries({ queryKey: ["sale-invoices"] });
        },
    });
};

export const useCancelEInvoice = (saleInvoiceId: number) => {
    const queryClient = useQueryClient();

    return useMutation({
        mutationFn: ({ reasonCode, remark }: { reasonCode: "1" | "2" | "3" | "4"; remark: string }) =>
            sandboxService.cancelEInvoice(saleInvoiceId, reasonCode, remark),
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: sandboxKey.einvoice(saleInvoiceId) });
            queryClient.invalidateQueries({ queryKey: ["sale-invoices"] });
        },
    });
};

export const useEwayBillStatus = (sourceType: EwayBillSourceType, sourceId: number | null) => {
    return useQuery({
        queryKey: sandboxKey.ewaybill(sourceType, sourceId ?? 0),
        queryFn: () => sandboxService.getEwayBill(sourceType, sourceId!),
        enabled: Number.isInteger(sourceId) && (sourceId ?? 0) > 0,
        refetchOnWindowFocus: false,
    });
};

export const useGenerateEwayBill = (sourceType: EwayBillSourceType, sourceId: number) => {
    const queryClient = useQueryClient();

    return useMutation({
        mutationFn: (data: EwayBillGenerateInput) =>
            sandboxService.generateEwayBill(sourceType, sourceId, data),
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: sandboxKey.ewaybill(sourceType, sourceId) });
            queryClient.invalidateQueries({ queryKey: ["eway-bills"] });
            queryClient.invalidateQueries({ queryKey: sourceType === "sale_invoice" ? ["sale-invoices"] : ["delivery-challans"] });
        },
    });
};

export const useCancelEwayBill = (sourceType: EwayBillSourceType, sourceId: number) => {
    const queryClient = useQueryClient();

    return useMutation({
        mutationFn: ({ reasonCode, remark }: { reasonCode: "1" | "2" | "3" | "4"; remark: string }) =>
            sandboxService.cancelEwayBill(sourceType, sourceId, { reasonCode, remark }),
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: sandboxKey.ewaybill(sourceType, sourceId) });
            queryClient.invalidateQueries({ queryKey: ["eway-bills"] });
            queryClient.invalidateQueries({ queryKey: sourceType === "sale_invoice" ? ["sale-invoices"] : ["delivery-challans"] });
        },
    });
};

export const useProjectEwayBills = (projectId: number | null) => {
    return useQuery({
        queryKey: sandboxKey.projectEwayBills(projectId ?? 0),
        queryFn: () => sandboxService.listEwayBills(projectId!),
        enabled: Number.isInteger(projectId) && (projectId ?? 0) > 0,
        refetchOnWindowFocus: false,
    });
};
