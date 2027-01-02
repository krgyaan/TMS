export type InventoryWarehouseType = "ho_main" | "ho_sub" | "project_location";
export type InventoryWarehouseFilter = "all" | InventoryWarehouseType | "ho_depot";

export interface InventoryItem {
    id: number;
    projectId: number;
    warehouseId: number | null;
    warehouseType: InventoryWarehouseType | null;
    warehouseName: string | null;
    inventoryItemId?: number | null;
    itemCode?: string | null;
    itemName: string;
    legacyItemName?: string | null;
    hsn: string | null;
    unit?: string | null;
    price: number;
    gstRate?: number | null;
    qty: number;
    remainingQty: number;
    reservedQty?: number | null;
    availableQty?: number | null;
    sourcePoId?: number | null;
    sourcePoProductId?: number | null;
    sourcePurchaseInvoiceId?: number | null;
    sourcePoNumber?: string | null;
}

export interface InventoryProjectSummary {
    projectId: number;
    projectName: string | null;
    projectCode: string | null;
    approvedPoCount: number;
    approvedVwoCount: number;
    totalItems: number;
}

export interface InventoryProjectSummaryFilters {
    page?: number;
    limit?: number;
    search?: string;
}