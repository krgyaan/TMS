import { useQuery } from "@tanstack/react-query";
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
