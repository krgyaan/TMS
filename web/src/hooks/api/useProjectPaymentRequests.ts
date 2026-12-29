import { useQuery, useMutation, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { paymentRequestApi } from "@/services/api/payment-request.api";
import type { PaginatedResult } from "@/types/api.types";
import type {
    PaymentRequestListParams,
    PaymentRequestRow,
    PaymentRequestTabCounts,
} from "@/modules/operations/payment-requests/helpers/paymentRequest.types";

/**
 * Payment requests are embedded in several other read models (PO/VWO detail,
 * project dashboard, TDS return register). Invalidate all of them so a saved
 * change is visible immediately instead of only after the 5 minute staleTime.
 */
export function invalidatePaymentRequestViews(queryClient: QueryClient) {
    queryClient.invalidateQueries({ queryKey: ["payment-requests"] });
    queryClient.invalidateQueries({ queryKey: ["purchase-orders"] });
    queryClient.invalidateQueries({ queryKey: ["vendor-work-orders"] });
    queryClient.invalidateQueries({ queryKey: ["projects-dashboard"] });
    queryClient.invalidateQueries({ queryKey: ["tdsReturns"] });
}

export function usePaymentRequestsList(params: PaymentRequestListParams) {
    return useQuery<PaginatedResult<PaymentRequestRow>>({
        queryKey: ["payment-requests", "list", params],
        queryFn: () => paymentRequestApi.getAll(params),
        placeholderData: (previousData) => previousData,
    });
}

export function usePaymentRequestTabCounts(
    params: Pick<PaymentRequestListParams, "search" | "section" | "type" | "teamId">
) {
    return useQuery<PaymentRequestTabCounts>({
        queryKey: ["payment-requests", "counts", params],
        queryFn: () => paymentRequestApi.getCounts(params),
        placeholderData: (previousData) => previousData,
    });
}

export function usePaymentRequestDetails(id: number) {
    return useQuery({
        queryKey: ["payment-requests", id],
        queryFn: () => paymentRequestApi.getById(id),
        enabled: !!id,
    });
}

export function useProjectPaymentRequests(projectId: number) {
    return useQuery({
        queryKey: ["payment-requests", "project", projectId],
        queryFn: () => paymentRequestApi.getByProject(projectId),
        enabled: !!projectId,
    });
}

export function useNextPRNumber(projectName?: string) {
    return useQuery({
        queryKey: ["payment-requests", "next-number", projectName],
        queryFn: () => paymentRequestApi.getNextNumber(projectName),
        enabled: !!projectName,
    });
}

export function useCreatePaymentRequest() {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: (data: any) => paymentRequestApi.create(data),
        onSuccess: () => {
            invalidatePaymentRequestViews(queryClient);
        },
    });
}

// ── Beneficiary hooks ──

export function useBeneficiaries() {
    return useQuery({
        queryKey: ["beneficiaries"],
        queryFn: () => paymentRequestApi.getBeneficiaries(),
    });
}

export function useCreateBeneficiary() {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: (data: any) => paymentRequestApi.createBeneficiary(data),
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: ["beneficiaries"] });
        },
    });
}

export function useUpdateBeneficiary() {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: ({ id, data }: { id: number; data: any }) => paymentRequestApi.updateBeneficiary(id, data),
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: ["beneficiaries"] });
        },
    });
}

export function useUpdatePaymentRequestStatus() {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: ({
            id,
            data,
        }: {
            id: number;
            data: {
                status: string;
                utrNumber?: string;
                rejectionReason?: string;
                amount?: number | string;
                basicAmount?: number | string;
                gstPercentage?: number | string;
                gstAmount?: number | string;
                principalAmount?: number | string;
                interestAmount?: number | string;
                tdsPercentage?: number | string;
                tdsAmount?: number | string;
                totalAmount?: number | string;
                uploadInvoice?: string[];
            };
        }) => paymentRequestApi.updateStatus(id, data),
        onSuccess: () => {
            invalidatePaymentRequestViews(queryClient);
        },
    });
}

export function useRevertPaymentRequestStatus() {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: ({ id, data }: { id: number; data: { status: string; remark: string } }) =>
            paymentRequestApi.revertStatus(id, data),
        onSuccess: () => {
            invalidatePaymentRequestViews(queryClient);
        },
    });
}

export function useUploadPaymentInvoiceAfterPayment() {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: ({ id, files }: { id: number; files: string[] }) =>
            paymentRequestApi.uploadInvoiceAfterPayment(id, files),
        onSuccess: () => {
            invalidatePaymentRequestViews(queryClient);
        },
    });
}

export function useUpdatePaymentRequest() {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: ({ id, data }: { id: number; data: any }) =>
            paymentRequestApi.update(id, data),
        onSuccess: () => {
            invalidatePaymentRequestViews(queryClient);
        },
    });
}
