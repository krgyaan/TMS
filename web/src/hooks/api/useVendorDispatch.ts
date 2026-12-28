import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { VENDOR_DISPATCH_QUERY_KEY, vendorDispatchApi, type VendorDocType } from "@/services/api/vendor-dispatch.api";
import { purchaseOrderKeys } from "./usePurchaseOrders";
import { vwoKeys } from "./useVendorWorkOrders";

export const vendorDispatchKeys = {
    all: [VENDOR_DISPATCH_QUERY_KEY] as const,
    status: (docType: VendorDocType, id: number) => [VENDOR_DISPATCH_QUERY_KEY, docType, id] as const,
};

export function useVendorDispatchStatus(docType: VendorDocType, id: number, enabled = true) {
    return useQuery({
        queryKey: vendorDispatchKeys.status(docType, id),
        queryFn: () => vendorDispatchApi.getStatus(docType, id),
        enabled: enabled && id > 0,
    });
}

function invalidateDocument(queryClient: ReturnType<typeof useQueryClient>, docType: VendorDocType, id: number) {
    queryClient.invalidateQueries({ queryKey: vendorDispatchKeys.status(docType, id) });
    if (docType === "po") {
        queryClient.invalidateQueries({ queryKey: purchaseOrderKeys.all });
    } else if (docType === "si") {
        queryClient.invalidateQueries({ queryKey: ["sale-invoices"] });
    } else {
        queryClient.invalidateQueries({ queryKey: vwoKeys.all });
    }
}

export function useSendVendorCopy() {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: ({ docType, id, body }: { docType: VendorDocType; id: number; body?: { emails?: string[]; numbers?: string[] } }) =>
            vendorDispatchApi.sendCopy(docType, id, body),
        onSettled: (_data, _error, { docType, id }) => invalidateDocument(queryClient, docType, id),
    });
}

export function useSendVendorPayment() {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: ({
            docType,
            id,
            body,
        }: {
            docType: VendorDocType;
            id: number;
            body: { paymentRequestId: number; emails: string[]; numbers: string[] };
        }) => vendorDispatchApi.sendPaymentDetails(docType, id, body),
        onSettled: (_data, _error, { docType, id }) => invalidateDocument(queryClient, docType, id),
    });
}
