export interface InventoryItem {
    id: number;
    itemCode: string;
    itemGroup?: string | null;
    teamId: number | null;
    teamName?: string | null;
    category: string | null;
    modelNumber: string | null;
    makeBrand: string | null;
    createdBy: number | null;
    updatedBy: number | null;
    createdByName?: string;
    updatedByName?: string | null;
    itemName: string;
    itemType: string | null;
    description: string | null;
    specifications: Record<string, string>;
    unit: string;
    conversion: Record<string, string>;
    conversionUnit: string | null;
    conversionFactor: string | null;
    hsnCode: string | null;
    isActive: boolean;
    deletedAt: string | null;
    createdAt: string;
    updatedAt: string;
}

export interface ItemConversionOption {
    to: string;
    factor: number | null;
    factorMode: "fixed" | "width" | "formula" | "manual";
}

export interface ItemCodePreview {
    itemCode: string | null;
    message: string;
}

export interface InventoryItemsResponse {
    data: InventoryItem[];
    meta: { total: number; page: number; limit: number; totalPages: number };
}

export interface InventoryItemListParams {
    search?: string;
    page?: number;
    limit?: number;
    teamId?: number;
    itemGroup?: string;
    category?: string;
    itemName?: string;
    unit?: string;
    isActive?: string;
}

export interface InventoryItemLookupParams {
    search?: string;
    limit?: number;
}

export interface ItemCodePreviewPayload {
    category: string;
    itemName: string;
    specifications: Record<string, string>;
}

export interface ItemConversionOptionsParams {
    unit: string;
    width?: string;
    category?: string;
    itemName?: string;
    type?: string;
    specs?: string;
}

export type InventoryItemPayload = Omit<
    InventoryItem,
    | "id"
    | "itemCode"
    | "deletedAt"
    | "createdAt"
    | "updatedAt"
    | "conversion"
    | "conversionUnit"
    | "conversionFactor"
    | "teamId"
    | "teamName"
    | "createdBy"
    | "updatedBy"
    | "createdByName"
    | "updatedByName"
    | "makeBrand"
> & {
    itemGroup?: string | null;
    makeBrand?: string | null;
    conversionUnit?: string | null;
    conversionFactor?: string | null;
    createdBy?: never;
    updatedBy?: never;
};

/** Minimal item-master projection returned by the line-item picker lookup. */
export interface InventoryItemLookup {
    id: number;
    itemCode: string;
    itemName: string;
    unit: string;
    conversionUnit?: string | null;
    unitOptions?: string | null;
    hsnCode: string | null;
}

export interface InventoryItemLookupResponse {
    data: InventoryItemLookup[];
}

export interface CatalogOption {
    value: string;
    codeToken?: string;
    helper?: string;
}

export interface CatalogField {
    key: string;
    label: string;
    kind: "select" | "number" | "text";
    required?: boolean;
    options?: CatalogOption[];
    min?: number;
    minExclusive?: boolean;
    max?: number;
    integer?: boolean;
    suffix?: string;
    showWhen?: { field: string; value: string };
    listColumn?: "type";
    hideWhen?: { field: string; value: string }[];
    showWhenAll?: { field: string; value: string }[];
    showWhenAny?: { field: string; value: string }[];
}

export interface CatalogConversionPair {
    from: string;
    to: string;
    factor?: number;
    formula?: string;
}

export interface CatalogItem {
    name: string;
    pending?: boolean;
    hsnNotApplicable?: boolean;
    fields: CatalogField[];
    codeTemplate?: string;
    defaultUnit?: string;
    legacyTypes?: string[];
    defaultHsn?: string;
    defaultHsnByField?: Record<string, Record<string, string>>;
    unitOptions?: readonly string[];
    unitOptionsByField?: Record<string, Record<string, readonly string[]>>;
    defaultUnitByField?: Record<string, Record<string, string>>;
    conversionPairs?: CatalogConversionPair[];
    conversionPairsByField?: Record<string, Record<string, CatalogConversionPair[]>>;
}

export interface CatalogCategory {
    name: string;
    items: CatalogItem[];
}

export interface ItemCatalogResponse {
    categories: CatalogCategory[];
    units: readonly string[];
}

export interface ItemTemplateFieldRecord {
    id?: number;
    templateId?: number;
    fieldKey: string;
    label: string;
    kind: "select" | "number" | "text";
    isRequired: boolean;
    options?: string | null;
    minValue?: string | number | null;
    minExclusive?: boolean;
    maxValue?: string | number | null;
    isInteger?: boolean;
    suffix?: string | null;
    listColumn?: "type" | null;
    visibilityRules?: string | null;
    sortOrder?: number;
}

export interface ItemTemplateRecord {
    id: number;
    itemGroup: "AC" | "DC" | "Common";
    category: string;
    itemName: string;
    codeTemplate: string | null;
    defaultHsn: string | null;
    defaultHsnByField?: Record<string, Record<string, string>> | null;
    defaultUnit: string | null;
    unitOptions: string | null;
    conversionPairs: string | null;
    conversionPairsByField?: Record<string, Record<string, CatalogConversionPair[]>> | null;
    pending: boolean;
    hsnNotApplicable: boolean;
    sortOrder: number;
    isActive: boolean;
    fields: ItemTemplateFieldRecord[];
}

export type ItemTemplatePayload = Omit<ItemTemplateRecord, "id" | "sortOrder"> & {
    sortOrder?: number;
};
