export type HoWarehouse = "HO" | "Project";
export type HoItemListWarehouseFilter = HoWarehouse | "ho_main" | "ho_sub" | "project_location";

export interface HoItemRow {
    id: number;
    source?: "ho_item" | "inventory";
    itemCode: number | null;
    itemCodeLabel: string;
    itemName: string | null;
    legacyItemName?: string | null;
    legacyHsn?: string | null;
    itemDescription: string;
    uom: string | null;
    warehouse: HoWarehouse;
    warehouseId?: number | null;
    warehouseName?: string | null;
    warehouseType?: string | null;
    hsn?: string | null;
    remainingQty?: number | null;
    lineItem?: number | null;
    projectId: number | null;
    projectName: string | null;
    projectCode: string | null;
    qty: number;
    price: number;
    createdBy: number | null;
    updatedBy: number | null;
    createdAt: string;
    updatedAt: string;
}

export interface HoItemListParams {
    page?: number;
    limit?: number;
    search?: string;
    warehouse?: HoItemListWarehouseFilter;
    projectId?: number;
    sortBy?: string;
    sortOrder?: "asc" | "desc";
}

export interface CreateHoItemPayload {
    itemCode: number;
    itemDescription: string;
    warehouse: HoWarehouse;
    projectId: number | null;
    qty: number;
    price: number;
}

export type UpdateHoItemPayload = Partial<CreateHoItemPayload>;

export type HoPartyType = "VENDOR" | "PROJECT" | "OLD_STOCK";

export interface CreateHoInPayload {
    hoItemId?: number;
    inventoryItemId?: number;
    description?: string | null;
    hsnSac?: string | null;
    unit?: string | null;
    qty: number;
    rate?: number;
    gstPercent?: number;
    amount?: number;
    make?: string | null;
    model?: string | null;
    proof?: string | null;
    remark?: string | null;
}

export interface CreateHoInBatchPayload {
    destinationWarehouse?: HoWarehouse;
    partyType?: HoPartyType;
    vendorId?: number | null;
    projectId?: number | null;
    partyAddress?: string | null;
    proof?: string | null;
    items: CreateHoInPayload[];
}

export interface CreateHoOutPayload {
    hoItemId: number;
    description?: string | null;
    hsnSac?: string | null;
    unit?: string | null;
    qty: number;
    rate?: number;
    gstPercent?: number;
    amount?: number;
    make?: string | null;
    model?: string | null;
    remark?: string | null;
}

export interface CreateHoOutBatchPayload {
    projectId?: number | null;
    partyAddress?: string | null;
    items: CreateHoOutPayload[];
}

export interface HoBatchMovementResult {
    count: number;
    hoItemIds: number[];
    packagingListId?: number;
    plNumber?: string;
}

export type HoMovementType = "IN" | "OUT";

export interface HoTodayMovementRow {
    id: number;
    hoItemId: number;
    type: HoMovementType;
    qty: number;
    price: number;
    itemCode: number;
    itemCodeLabel: string;
    itemName: string | null;
    itemDescription: string;
    uom: string | null;
    warehouse: HoWarehouse;
    make: string | null;
    model: string | null;
    proof: string | null;
    remark: string | null;
    createdBy: number | null;
    createdByName: string | null;
    createdAt: string;
}

export type HoTodayGroupBy = "item" | "movement";

export interface HoTodayItemGroupRow {
    hoItemId: number;
    itemCode: number;
    itemCodeLabel: string;
    itemName: string | null;
    itemDescription: string;
    uom: string | null;
    warehouse: HoWarehouse;
    totalInQty: number;
    totalOutQty: number;
    netQty: number;
    totalInAmount: number;
    totalOutAmount: number;
    movementCount: number;
    lastMovementAt: string;
    addedByNames: string[];
    makeModels: string[];
    remarks: string[];
    movements: HoTodayMovementRow[];
}

export interface HoTodayMovementsSummary {
    totalInQty: number;
    totalOutQty: number;
    totalMovements: number;
    totalItems?: number;
}

export interface HoTodayMovementsParams {
    page?: number;
    limit?: number;
    type?: HoMovementType;
    warehouse?: HoWarehouse;
    search?: string;
    date?: string;
    groupBy?: HoTodayGroupBy;
}

export interface HoTodayMovementsResult {
    data: HoTodayMovementRow[];
    groupedData?: HoTodayItemGroupRow[];
    summary: HoTodayMovementsSummary;
    meta: {
        total: number;
        page: number;
        limit: number;
        totalPages: number;
    };
}

export interface HoPackagingListLineItem {
    id: number;
    hoItemId: number;
    itemCode: number;
    itemCodeLabel: string;
    itemName?: string | null;
    itemDescription: string;
    hsnSac: string | null;
    qty: number;
    unit: string | null;
    availableUnits?: string[];
    rate: number;
    gstPercent: number;
    taxableAmount: number;
    gstAmount: number;
    totalAmount: number;
    make: string | null;
    model: string | null;
    remark: string | null;
}

export interface HoPackagingListBatchRow {
    id: number;
    plNumber: string;
    direction: HoMovementType;
    destinationWarehouse: HoWarehouse | null;
    partyType: HoPartyType;
    vendorId: number | null;
    vendorName: string | null;
    projectId: number | null;
    projectCode: string | null;
    projectName: string | null;
    partyLabel: string;
    partyAddress: string | null;
    proofFileUrl: string | null;
    subtotalTaxable: number;
    totalGst: number;
    grandTotal: number;
    itemCount: number;
    totalQty: number;
    createdBy: number | null;
    createdByName: string | null;
    createdAt: string;
    items: HoPackagingListLineItem[];
}

export interface HoPackagingListParams {
    page?: number;
    limit?: number;
    direction?: HoMovementType;
    warehouse?: HoWarehouse;
    search?: string;
    date?: string;
}

export interface UpdatePackagingListItemPayload {
    qty?: number;
    rate?: number;
    unit?: string | null;
    make?: string | null;
    model?: string | null;
}

export interface UpdatePackagingListItemResult {
    id: number;
    hoItemId: number;
    qty: number;
    unit: string | null;
    rate: number;
    gstPercent: number;
    taxableAmount: number;
    gstAmount: number;
    totalAmount: number;
    make: string | null;
    model: string | null;
    batchTotals: {
        subtotalTaxable: number;
        totalGst: number;
        grandTotal: number;
    };
}

export interface DeletePackagingListItemResult {
    deleted: true;
    batchDeleted: boolean;
    subtotalTaxable: number;
    totalGst: number;
    grandTotal: number;
}

export interface HoPackagingListResult {
    data: HoPackagingListBatchRow[];
    summary: {
        totalBatches: number;
        totalInQty: number;
        totalOutQty: number;
        grandTotal: number;
    };
    meta: {
        total: number;
        page: number;
        limit: number;
        totalPages: number;
    };
}
