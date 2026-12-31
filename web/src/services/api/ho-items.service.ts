import { BaseApiService } from "./base.service";
import type { PaginatedResult } from "@/types/api.types";
import type {
    CreateHoInBatchPayload,
    CreateHoItemPayload,
    CreateHoOutBatchPayload,
    DeletePackagingListItemResult,
    HoBatchMovementResult,
    HoItemListParams,
    HoItemRow,
    HoPackagingListParams,
    HoPackagingListResult,
    HoTodayMovementsParams,
    HoTodayMovementsResult,
    UpdateHoItemPayload,
    UpdatePackagingListItemPayload,
    UpdatePackagingListItemResult,
} from "@/modules/shared/item-entry/helpers/itemEntry.types";

class HoItemsApiService extends BaseApiService {
    constructor() {
        super("/shared/ho-items");
    }

    async getAll(params?: HoItemListParams): Promise<PaginatedResult<HoItemRow>> {
        const searchParams = new URLSearchParams();
        if (params?.page) searchParams.set("page", String(params.page));
        if (params?.limit) searchParams.set("limit", String(params.limit));
        if (params?.search) searchParams.set("search", params.search);
        if (params?.warehouse) searchParams.set("warehouse", params.warehouse);
        if (params?.projectId) searchParams.set("projectId", String(params.projectId));
        if (params?.sortBy) searchParams.set("sortBy", params.sortBy);
        if (params?.sortOrder) searchParams.set("sortOrder", params.sortOrder);

        const qs = searchParams.toString();
        return this.get<PaginatedResult<HoItemRow>>(qs ? `?${qs}` : "");
    }

    async getById(id: number): Promise<HoItemRow> {
        return this.get<HoItemRow>(`/${id}`);
    }

    async create(payload: CreateHoItemPayload): Promise<HoItemRow> {
        return this.post<HoItemRow, CreateHoItemPayload>("", payload);
    }

    async update(id: number, payload: UpdateHoItemPayload): Promise<HoItemRow> {
        return this.patch<HoItemRow, UpdateHoItemPayload>(`/${id}`, payload);
    }

    async recordIn(payload: CreateHoInBatchPayload): Promise<HoBatchMovementResult> {
        return this.post<HoBatchMovementResult, CreateHoInBatchPayload>("/in", payload);
    }

    async recordOut(payload: CreateHoOutBatchPayload): Promise<HoBatchMovementResult> {
        return this.post<HoBatchMovementResult, CreateHoOutBatchPayload>("/out", payload);
    }

    async remove(id: number): Promise<void> {
        return this.delete<void>(`/${id}`);
    }

    async getTodayMovements(params?: HoTodayMovementsParams): Promise<HoTodayMovementsResult> {
        const searchParams = new URLSearchParams();
        if (params?.page) searchParams.set("page", String(params.page));
        if (params?.limit) searchParams.set("limit", String(params.limit));
        if (params?.type) searchParams.set("type", params.type);
        if (params?.warehouse) searchParams.set("warehouse", params.warehouse);
        if (params?.search) searchParams.set("search", params.search);
        if (params?.date) searchParams.set("date", params.date);
        if (params?.groupBy) searchParams.set("groupBy", params.groupBy);

        const qs = searchParams.toString();
        return this.get<HoTodayMovementsResult>(qs ? `/today-movements?${qs}` : "/today-movements");
    }

    async getPackagingLists(params?: HoPackagingListParams): Promise<HoPackagingListResult> {
        const searchParams = new URLSearchParams();
        if (params?.page) searchParams.set("page", String(params.page));
        if (params?.limit) searchParams.set("limit", String(params.limit));
        if (params?.direction) searchParams.set("direction", params.direction);
        if (params?.warehouse) searchParams.set("warehouse", params.warehouse);
        if (params?.search) searchParams.set("search", params.search);
        if (params?.date) searchParams.set("date", params.date);

        const qs = searchParams.toString();
        return this.get<HoPackagingListResult>(qs ? `/packaging-lists?${qs}` : "/packaging-lists");
    }

    async updatePackagingListItem(
        plId: number,
        movementId: number,
        payload: UpdatePackagingListItemPayload,
    ): Promise<UpdatePackagingListItemResult> {
        return this.patch<UpdatePackagingListItemResult, UpdatePackagingListItemPayload>(
            `/packaging-list/${plId}/items/${movementId}`,
            payload,
        );
    }

    async deletePackagingListItem(plId: number, movementId: number): Promise<DeletePackagingListItemResult> {
        return this.delete<DeletePackagingListItemResult>(`/packaging-list/${plId}/items/${movementId}`);
    }

    async downloadPackagingListPdf(plId: number): Promise<Blob> {
        return this.get<Blob>(`/packaging-list/${plId}/pdf`, { responseType: "blob" });
    }
}

export const hoItemsService = new HoItemsApiService();
