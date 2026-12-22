import { BaseApiService } from "./base.service";
import type {
    InventoryItem,
    InventoryItemListParams,
    InventoryItemLookupParams,
    InventoryItemLookupResponse,
    InventoryItemPayload,
    InventoryItemsResponse,
    ItemCatalogResponse,
    ItemCodePreview,
    ItemCodePreviewPayload,
    ItemConversionOption,
    ItemConversionOptionsParams,
    ItemTemplatePayload,
    ItemTemplateRecord,
} from "@/types/inventory-item.types";

export type ItemMasterApi = "accounts" | "operations" | "master";

class InventoryItemsReadService extends BaseApiService {
    constructor(team: ItemMasterApi) {
        super(`/${team}/item-master`);
    }

    async getAll(params?: InventoryItemListParams): Promise<InventoryItemsResponse> {
        return this.get<InventoryItemsResponse>("", { params });
    }

    async getCatalog(): Promise<ItemCatalogResponse> {
        return this.get<ItemCatalogResponse>("/catalog");
    }

    async getById(id: number): Promise<InventoryItem> {
        return this.get<InventoryItem>(`/${id}`);
    }
}

class SettingsInventoryItemsService extends InventoryItemsReadService {
    async previewCode(
        category: string,
        itemName: string,
        specifications: Record<string, string>,
    ): Promise<ItemCodePreview> {
        const payload: ItemCodePreviewPayload = { category, itemName, specifications };
        return this.post<ItemCodePreview, ItemCodePreviewPayload>("/code-preview", payload);
    }

    async getConversionOptions(
        unit: string,
        width?: string,
        category?: string,
        itemName?: string,
        type?: string,
        specifications?: Record<string, string>,
    ): Promise<ItemConversionOption[]> {
        const specs = specifications && Object.keys(specifications).length
            ? JSON.stringify(specifications)
            : undefined;
        const params: ItemConversionOptionsParams = { unit, width, category, itemName, type, specs };
        return this.get<ItemConversionOption[]>("/conversion-options", { params });
    }

    async create(data: InventoryItemPayload): Promise<InventoryItem> {
        return this.post<InventoryItem, InventoryItemPayload>("", data);
    }

    async update(id: number, data: Partial<InventoryItemPayload>): Promise<InventoryItem> {
        return this.patch<InventoryItem, Partial<InventoryItemPayload>>(`/${id}`, data);
    }

    async deleteItem(id: number): Promise<void> {
        return this.delete<void>(`/${id}`);
    }

    async listTemplates(): Promise<ItemTemplateRecord[]> {
        return this.get<ItemTemplateRecord[]>("/templates");
    }

    async createTemplate(data: ItemTemplatePayload): Promise<ItemTemplateRecord> {
        return this.post<ItemTemplateRecord, ItemTemplatePayload>("/templates", data);
    }

    async updateTemplate(id: number, data: Partial<ItemTemplatePayload>): Promise<ItemTemplateRecord> {
        return this.patch<ItemTemplateRecord, Partial<ItemTemplatePayload>>(`/templates/${id}`, data);
    }

    async deactivateTemplate(id: number): Promise<void> {
        return this.delete<void>(`/templates/${id}`);
    }
}

class InventoryLookupService extends BaseApiService {
    constructor() {
        super("/inventory-items");
    }

    async lookup(params?: InventoryItemLookupParams): Promise<InventoryItemLookupResponse> {
        return this.get<InventoryItemLookupResponse>("/lookup", { params });
    }
}

export const inventoryItemsService = {
    accounts: new InventoryItemsReadService("accounts"),
    operations: new InventoryItemsReadService("operations"),
    master: new SettingsInventoryItemsService("master"),
    lookup: new InventoryLookupService(),
};
