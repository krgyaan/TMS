export type HoWarehouse = "HO" | "Project";

export interface HoItemRow {
    id: number;
    itemCode: number;
    itemCodeLabel: string;
    itemName: string | null;
    itemDescription: string;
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
