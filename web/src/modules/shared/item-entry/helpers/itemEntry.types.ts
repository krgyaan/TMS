export type HoWarehouse = "HO" | "Project";

export interface HoItemRow {
    id: number;
    itemCode: number;
    itemCodeLabel: string;
    itemName: string | null;
    itemDescription: string;
    uom: string | null;
    warehouse: HoWarehouse;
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
    warehouse?: HoWarehouse;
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

export interface CreateHoInPayload {
    hoItemId?: number;
    inventoryItemId?: number;
    qty: number;
    amount: number;
    make?: string | null;
    model?: string | null;
    proof?: string | null;
}

export interface CreateHoInBatchPayload {
    proof?: string | null;
    items: CreateHoInPayload[];
}

export interface CreateHoOutPayload {
    hoItemId: number;
    qty: number;
    amount?: number;
    remark?: string | null;
}

export interface CreateHoOutBatchPayload {
    items: CreateHoOutPayload[];
}

export interface HoBatchMovementResult {
    count: number;
    hoItemIds: number[];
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
