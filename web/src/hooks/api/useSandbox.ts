import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { sandboxService } from "@/services/api/sandbox.service";

export const sandboxKey = {
    status: ["sandbox", "status"] as const,
    einvoice: (saleInvoiceId: number) => ["sandbox", "einvoice", saleInvoiceId] as const,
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
