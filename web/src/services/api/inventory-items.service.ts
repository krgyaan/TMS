import { BaseApiService } from "./base.service";
import type { InventoryItem, InventoryItemLookupResponse, InventoryItemPayload, InventoryItemsResponse, ItemCatalogResponse, ItemCodePreview, ItemConversionOption, ItemTemplatePayload, ItemTemplateRecord } from "@/types/inventory-item.types";

export type ItemMasterApi = "accounts" | "operations" | "master";

class InventoryItemsReadService extends BaseApiService {
    constructor(team: ItemMasterApi) { super(`/${team}/item-master`); }

    getAll(params?: { search?: string; page?: number; limit?: number; teamId?: number; itemGroup?: string; category?: string; itemName?: string; unit?: string; isActive?: string }): Promise<InventoryItemsResponse> {
        return this.get<InventoryItemsResponse>("", { params });
    }
    getCatalog(): Promise<ItemCatalogResponse> { return this.get<ItemCatalogResponse>("/catalog"); }
    getById(id: number): Promise<InventoryItem> { return this.get<InventoryItem>(`/${id}`); }
}

class SettingsInventoryItemsService extends InventoryItemsReadService {
    previewCode(category: string, itemName: string, specifications: Record<string, string>): Promise<ItemCodePreview> {
        return this.post<ItemCodePreview>("/code-preview", { category, itemName, specifications });
    }
    getConversionOptions(unit: string, width?: string, category?: string, itemName?: string, type?: string): Promise<ItemConversionOption[]> {
        return this.get<ItemConversionOption[]>("/conversion-options", { params: { unit, width, category, itemName, type } });
    }
    create(data: InventoryItemPayload): Promise<InventoryItem> { return this.post<InventoryItem>("", data); }
    update(id: number, data: Partial<InventoryItemPayload>): Promise<InventoryItem> { return this.patch<InventoryItem>(`/${id}`, data); }
    deleteItem(id: number): Promise<void> { return this.delete<void>(`/${id}`); }
    listTemplates(): Promise<ItemTemplateRecord[]> { return this.get<ItemTemplateRecord[]>("/templates"); }
    createTemplate(data: ItemTemplatePayload): Promise<ItemTemplateRecord> { return this.post<ItemTemplateRecord>("/templates", data); }
    updateTemplate(id: number, data: Partial<ItemTemplatePayload>): Promise<ItemTemplateRecord> { return this.patch<ItemTemplateRecord>(`/templates/${id}`, data); }
    deactivateTemplate(id: number): Promise<void> { return this.delete<void>(`/templates/${id}`); }
}

class InventoryLookupService extends BaseApiService {
    constructor() { super("/inventory-items"); }

    lookup(params?: { search?: string; limit?: number }): Promise<InventoryItemLookupResponse> {
        return this.get<InventoryItemLookupResponse>("/lookup", { params });
    }
}

export const inventoryItemsService = {
    accounts: new InventoryItemsReadService("accounts"),
    operations: new InventoryItemsReadService("operations"),
    master: new SettingsInventoryItemsService("master"),
    lookup: new InventoryLookupService(),
};
