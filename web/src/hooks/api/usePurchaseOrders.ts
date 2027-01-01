import type { CreatePartyDTO, CreatePurchaseOrderDTO, CreateSellerPersonDTO, SetTdsDTO, UpdatePurchaseOrderDTO } from "@/modules/operations/purchase-orders/helpers/purchaseOrder.types";
import { purchaseOrderApi } from "@/services/api/purchase-order.api";
import type { VendorSendPayload } from "@/services/api/vendor-dispatch.api";
import { VENDOR_DISPATCH_QUERY_KEY } from "@/services/api/vendor-dispatch.api";
import { overviewInvalidationKey, projectIdFromPayload } from "./projectDashboard.keys";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

export const purchaseOrderKeys = {
    all: ["purchase-orders"] as const,
    poParties: () => [...purchaseOrderKeys.all, "po-parties"] as const,
    sellerOptions: (q?: string, ids?: number[]) => [...purchaseOrderKeys.poParties(), "sellers", { q, ids }] as const,
    sellerPersons: (orgId: number) => [...purchaseOrderKeys.poParties(), "seller-persons", orgId] as const,
    sellerGsts: (orgId: number) => [...purchaseOrderKeys.poParties(), "seller-gsts", orgId] as const,
    shipToOptions: (q?: string, ids?: number[]) => [...purchaseOrderKeys.poParties(), "ship-to", { q, ids }] as const,
    purchaseOrder: (id: number) => [...purchaseOrderKeys.all, "purchase-order", id] as const,
    projectPurchaseOrders: (projectId: number) => [...purchaseOrderKeys.all, "project", projectId] as const,
    projectInventory: (projectId: number) => [...purchaseOrderKeys.all, "project-inventory", projectId] as const,
};

export const useProjectInventory = (projectId: number | null) => {
    return useQuery({
        queryKey: purchaseOrderKeys.projectInventory(projectId!),
        queryFn: () => purchaseOrderApi.getProjectInventory(projectId!),
        enabled: !!projectId,
    });
};

export const useProjectPurchaseOrders = (projectId: number) => {
    return useQuery({
        queryKey: purchaseOrderKeys.projectPurchaseOrders(projectId),
        queryFn: () => purchaseOrderApi.getProjectPurchaseOrders(projectId),
        enabled: !!projectId,
    });
};

export const usePoParties = () => {
    return useQuery({
        queryKey: purchaseOrderKeys.poParties(),
        queryFn: () => purchaseOrderApi.getPoParties(),
        staleTime: 5 * 60 * 1000,
    });
};

// Rows the seller / ship-to pickers ask for per page. Baked into the hook so
// there is exactly one limit in play and the cache key stays unambiguous.
export const PICKER_OPTION_LIMIT = 20;

export const useSellerOptions = (q?: string, ids?: number[]) => {
    return useQuery({
        queryKey: purchaseOrderKeys.sellerOptions(q, ids),
        queryFn: () => purchaseOrderApi.getSellerOptions(q, ids, PICKER_OPTION_LIMIT),
        // Hold the previous page on screen while the next one loads so the menu
        // never flashes "No results" between keystrokes.
        placeholderData: keepPreviousData,
        staleTime: 30 * 1000,
    });
};

export const useSellerPersons = (orgId: number | undefined) => {
    return useQuery({
        queryKey: purchaseOrderKeys.sellerPersons(orgId!),
        queryFn: () => purchaseOrderApi.getSellerPersons(orgId!),
        enabled: !!orgId,
        staleTime: 5 * 60 * 1000,
    });
};

export const useSellerGsts = (orgId: number | undefined) => {
    return useQuery({
        queryKey: purchaseOrderKeys.sellerGsts(orgId!),
        queryFn: () => purchaseOrderApi.getSellerGsts(orgId!),
        enabled: !!orgId,
        staleTime: 5 * 60 * 1000,
    });
};

export const useShipToOptions = (q?: string, ids?: number[]) => {
    return useQuery({
        queryKey: purchaseOrderKeys.shipToOptions(q, ids),
        queryFn: () => purchaseOrderApi.getShipToOptions(q, ids, PICKER_OPTION_LIMIT),
        placeholderData: keepPreviousData,
        staleTime: 30 * 1000,
    });
};

export const useNextPONumber = (projectName: string | undefined) => {
    return useQuery({
        queryKey: [...purchaseOrderKeys.all, "next-po-number", projectName],
        queryFn: () => purchaseOrderApi.getNextPONumber(projectName!),
        enabled: !!projectName,
        staleTime: 5 * 60 * 1000,
    });
};

export const useAllPurchaseOrders = (status?: string, section?: string) => {
    return useQuery({
        queryKey: [...purchaseOrderKeys.all, "all", section, status],
        queryFn: () => purchaseOrderApi.getAllPurchaseOrders(status, section),
        placeholderData: (previousData) => previousData,
    });
};

export const usePurchaseOrderApprovalCounts = (section?: string) => {
    return useQuery({
        queryKey: [...purchaseOrderKeys.all, "approval-counts", section],
        queryFn: () => purchaseOrderApi.getApprovalCounts(section),
        staleTime: 30 * 1000,
    });
};

export const usePurchaseOrderDetails = (id: number) => {
    return useQuery({
        queryKey: purchaseOrderKeys.purchaseOrder(id),
        queryFn: () => purchaseOrderApi.getPurchaseOrder(id),
        enabled: !!id,
    });
};

export const useRetryPurchaseOrderPdf = () => {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: (id: number) => purchaseOrderApi.retryPdfGeneration(id),
        onSuccess: (_data, id) => {
            queryClient.invalidateQueries({ queryKey: ["purchase-order", id] });
            queryClient.invalidateQueries({ queryKey: purchaseOrderKeys.purchaseOrder(id) });
        },
    });
};

export const useCreatePurchaseOrder = () => {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: (data: CreatePurchaseOrderDTO) => purchaseOrderApi.createPurchaseOrder(data),
        onSuccess: (data, variables) => {
            queryClient.invalidateQueries({ queryKey: purchaseOrderKeys.all });
            // Create is normally unapproved, but refreshing the approved
            // procurement aggregate keeps the overview truthful for any
            // approval-on-create or pre-approved flow.
            queryClient.invalidateQueries({
                queryKey: overviewInvalidationKey(
                    projectIdFromPayload(data) ??
                        projectIdFromPayload(variables),
                ),
            });
        },
    });
};

export const useUpdatePurchaseOrder = () => {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: ({ id, data }: { id: number; data: UpdatePurchaseOrderDTO }) =>
            purchaseOrderApi.updatePurchaseOrder(id, data),
        onSuccess: (data, variables) => {
            queryClient.invalidateQueries({ queryKey: purchaseOrderKeys.all });
            // Approved POs can be edited (amounts, category, extra charges), all
            // of which change the category-wise approved procurement breakdown.
            queryClient.invalidateQueries({
                queryKey: overviewInvalidationKey(
                    projectIdFromPayload(data) ??
                        projectIdFromPayload(variables.data),
                ),
            });
        },
    });
};

export const useSetTdsPercentage = () => {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: ({ id, data }: { id: number; data: SetTdsDTO }) =>
            purchaseOrderApi.setTdsPercentage(id, data),
        onSuccess: data => {
            queryClient.invalidateQueries({ queryKey: purchaseOrderKeys.all });
            // Accounts may have added recipients.
            queryClient.invalidateQueries({ queryKey: [VENDOR_DISPATCH_QUERY_KEY] });
            queryClient.invalidateQueries({
                queryKey: overviewInvalidationKey(
                    (data as { projectId?: unknown } | null)?.projectId,
                ),
            });
        },
    });
};

export const useSubmitPoTlApproval = () => {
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
        }) => purchaseOrderApi.submitTlApproval(id, data),
        onSuccess: (data, { id }) => {
            queryClient.invalidateQueries({ queryKey: purchaseOrderKeys.purchaseOrder(id) });
            queryClient.invalidateQueries({ queryKey: purchaseOrderKeys.all });
            // Saved vendor recipients can change at re-approval.
            queryClient.invalidateQueries({ queryKey: [VENDOR_DISPATCH_QUERY_KEY] });
            // The TL rejection branch sets poApproved = false, which changes the
            // approved PO aggregate returned by the project overview.
            queryClient.invalidateQueries({
                queryKey: overviewInvalidationKey(
                    (data as { projectId?: unknown } | null)?.projectId,
                ),
            });
        },
    });
};

export const useCreatePoParty = () => {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: (data: CreatePartyDTO) => purchaseOrderApi.createParty(data),
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: purchaseOrderKeys.poParties() });
        },
    });
};


export const useCreateSellerPerson = () => {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: ({ orgId, data }: { orgId: number; data: CreateSellerPersonDTO }) =>
            purchaseOrderApi.createSellerPerson(orgId, data),
        onSuccess: (_, variables) => {
            queryClient.invalidateQueries({
                queryKey: purchaseOrderKeys.sellerPersons(variables.orgId),
            });
        },
    });
};

export const useActivateParty = () => {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: ({ id, source }: { id: number; source?: string }) => purchaseOrderApi.activateParty(id, source),
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: purchaseOrderKeys.poParties() });
        },
    });
};

export const useDeactivateParty = () => {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: ({ id, source }: { id: number; source?: string }) => purchaseOrderApi.deactivateParty(id, source),
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: purchaseOrderKeys.poParties() });
        },
    });
};

export const useUpdateParty = () => {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: ({ id, data }: { id: number; data: Partial<CreatePartyDTO> & { source?: string } }) =>
            purchaseOrderApi.updateParty(id, data),
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: purchaseOrderKeys.poParties() });
        },
    });
};
