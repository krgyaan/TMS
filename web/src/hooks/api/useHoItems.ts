import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { handleQueryError } from "@/lib/react-query";
import { hoItemsService } from "@/services/api/ho-items.service";
import { useAllProjectMasters } from "@/hooks/api/useProjectMaster";
import type { PaginatedResult } from "@/types/api.types";
import type {
    CreateHoInBatchPayload,
    CreateHoItemPayload,
    CreateHoOutBatchPayload,
    HoItemListParams,
    HoItemListWarehouseFilter,
    HoItemRow,
    HoMovementType,
    HoPackagingListParams,
    HoPackagingListResult,
    HoTodayGroupBy,
    HoTodayMovementsParams,
    HoTodayMovementsResult,
    HoWarehouse,
    UpdateHoItemPayload,
    UpdatePackagingListItemPayload,
} from "@/modules/shared/item-entry/helpers/itemEntry.types";

export const hoItemsKeys = {
    all: ["shared", "ho-items"] as const,
    lists: () => [...hoItemsKeys.all, "list"] as const,
    list: (filters?: HoItemListParams) => [...hoItemsKeys.lists(), { filters }] as const,
    detail: (id: number) => [...hoItemsKeys.all, "detail", id] as const,
    todayMovements: (filters?: HoTodayMovementsParams) => [...hoItemsKeys.all, "today-movements", { filters }] as const,
    packagingLists: (filters?: HoPackagingListParams) => [...hoItemsKeys.all, "packaging-lists", { filters }] as const,
};

export const useHoItems = (
    params: {
        page: number;
        limit: number;
        search?: string;
        warehouse?: HoItemListWarehouseFilter;
    } = { page: 1, limit: 50 },
    sort?: { sortBy?: string; sortOrder?: "asc" | "desc" },
) => {
    const queryParams: HoItemListParams = {
        page: params.page,
        limit: params.limit,
        ...(params.search ? { search: params.search } : {}),
        ...(params.warehouse ? { warehouse: params.warehouse } : {}),
        ...(sort?.sortBy ? { sortBy: sort.sortBy } : {}),
        ...(sort?.sortOrder ? { sortOrder: sort.sortOrder } : {}),
    };

    return useQuery<PaginatedResult<HoItemRow>>({
        queryKey: hoItemsKeys.list(queryParams),
        queryFn: () => hoItemsService.getAll(queryParams),
        staleTime: 0,
        placeholderData: keepPreviousData,
    });
};

export const useCreateHoItem = () => {
    const queryClient = useQueryClient();

    return useMutation({
        mutationFn: (payload: CreateHoItemPayload) => hoItemsService.create(payload),
        onSuccess: () => {
            void queryClient.invalidateQueries({ queryKey: hoItemsKeys.all });
            toast.success("Item added successfully");
        },
        onError: error => {
            toast.error(handleQueryError(error));
        },
    });
};

export const useUpdateHoItem = () => {
    const queryClient = useQueryClient();

    return useMutation({
        mutationFn: ({ id, data }: { id: number; data: UpdateHoItemPayload }) =>
            hoItemsService.update(id, data),
        onSuccess: updated => {
            void queryClient.invalidateQueries({ queryKey: hoItemsKeys.all });
            void queryClient.invalidateQueries({ queryKey: hoItemsKeys.detail(updated.id) });
            toast.success("Item updated successfully");
        },
        onError: error => {
            toast.error(handleQueryError(error));
        },
    });
};

export const useDeleteHoItem = () => {
    const queryClient = useQueryClient();

    return useMutation({
        mutationFn: (id: number) => hoItemsService.remove(id),
        onSuccess: () => {
            void queryClient.invalidateQueries({ queryKey: hoItemsKeys.all });
            toast.success("Item deleted successfully");
        },
        onError: error => {
            toast.error(handleQueryError(error));
        },
    });
};

export const useRecordHoIn = () => {
    const queryClient = useQueryClient();

    return useMutation({
        mutationFn: (payload: CreateHoInBatchPayload) => hoItemsService.recordIn(payload),
        onSuccess: result => {
            void queryClient.invalidateQueries({ queryKey: hoItemsKeys.all });
            const plTag = result.plNumber ? ` (${result.plNumber})` : "";
            toast.success(`Recorded IN for ${result.count} ${result.count === 1 ? "item" : "items"}${plTag}`);
        },
        onError: error => {
            toast.error(handleQueryError(error));
        },
    });
};

export const useRecordHoOut = () => {
    const queryClient = useQueryClient();

    return useMutation({
        mutationFn: (payload: CreateHoOutBatchPayload) => hoItemsService.recordOut(payload),
        onSuccess: result => {
            void queryClient.invalidateQueries({ queryKey: hoItemsKeys.all });
            const plTag = result.plNumber ? ` (${result.plNumber})` : "";
            toast.success(`Recorded OUT for ${result.count} ${result.count === 1 ? "item" : "items"}${plTag}`);
        },
        onError: error => {
            toast.error(handleQueryError(error));
        },
    });
};

export const useHoTodayMovements = (
    params: {
        page: number;
        limit: number;
        type?: HoMovementType;
        warehouse?: HoWarehouse;
        search?: string;
        date?: string;
        groupBy?: HoTodayGroupBy;
    } = { page: 1, limit: 50, groupBy: "item" },
) => {
    const queryParams: HoTodayMovementsParams = {
        page: params.page,
        limit: params.limit,
        groupBy: params.groupBy ?? "item",
        ...(params.type ? { type: params.type } : {}),
        ...(params.warehouse ? { warehouse: params.warehouse } : {}),
        ...(params.search ? { search: params.search } : {}),
        ...(params.date ? { date: params.date } : {}),
    };

    return useQuery<HoTodayMovementsResult>({
        queryKey: hoItemsKeys.todayMovements(queryParams),
        queryFn: () => hoItemsService.getTodayMovements(queryParams),
        staleTime: 0,
        placeholderData: keepPreviousData,
    });
};

export const useHoPackagingLists = (
    params: {
        page: number;
        limit: number;
        direction?: HoMovementType;
        warehouse?: HoWarehouse;
        search?: string;
        date?: string;
    } = { page: 1, limit: 50 },
) => {
    const queryParams: HoPackagingListParams = {
        page: params.page,
        limit: params.limit,
        ...(params.direction ? { direction: params.direction } : {}),
        ...(params.warehouse ? { warehouse: params.warehouse } : {}),
        ...(params.search ? { search: params.search } : {}),
        ...(params.date ? { date: params.date } : {}),
    };

    return useQuery<HoPackagingListResult>({
        queryKey: hoItemsKeys.packagingLists(queryParams),
        queryFn: () => hoItemsService.getPackagingLists(queryParams),
        staleTime: 0,
        placeholderData: keepPreviousData,
    });
};

export const useUpdatePackagingListItem = () => {
    const queryClient = useQueryClient();

    return useMutation({
        mutationFn: ({ plId, movementId, data }: { plId: number; movementId: number; data: UpdatePackagingListItemPayload }) =>
            hoItemsService.updatePackagingListItem(plId, movementId, data),
        onSuccess: () => {
            void queryClient.invalidateQueries({ queryKey: hoItemsKeys.all });
            toast.success("Item updated successfully");
        },
        onError: error => {
            toast.error(handleQueryError(error));
        },
    });
};

export const useDeletePackagingListItem = () => {
    const queryClient = useQueryClient();

    return useMutation({
        mutationFn: ({ plId, movementId }: { plId: number; movementId: number }) =>
            hoItemsService.deletePackagingListItem(plId, movementId),
        onSuccess: result => {
            void queryClient.invalidateQueries({ queryKey: hoItemsKeys.all });
            toast.success(result.batchDeleted ? "Item removed and empty batch deleted" : "Item removed from batch");
        },
        onError: error => {
            toast.error(handleQueryError(error));
        },
    });
};

export const useHoItemDropdownOptions = (enabled: boolean) => {
    return useQuery<HoItemRow[]>({
        queryKey: [...hoItemsKeys.all, "dropdown-options"],
        queryFn: async () => {
            const res = await hoItemsService.getAll({ page: 1, limit: 200 });
            return res.data;
        },
        enabled,
        staleTime: 0,
    });
};

/**
 * Uses the shared `useAllProjectMasters` query so projects are only fetched
 * when the modal needs the Project dropdown.
 */
export const useHoProjectOptions = (enabled: boolean) => {
    return useAllProjectMasters(enabled);
};
