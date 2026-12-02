import type {
    ApplianceCleaningFrequency,
    ApplianceCleaningType,
    ApplianceServiceFrequency,
    ApplianceStatus,
    ApplianceVisitType,
    CategoryFilter,
    EquipmentCategory,
    EquipmentCondition,
    EquipmentMovementType,
    ItemCategory,
    OfficeAppliance,
    OfficeApplianceCleaning,
    OfficeApplianceService,
    OfficeEquipment,
    OfficeEquipmentLog,
    OfficeInventoryConsumption,
    OfficeInventoryItem,
    OfficeInventoryPurchase,
    PeriodReport,
    PeriodReportRow,
    WeeklyTasksDashboard,
} from "../types";

// ============================================================================
// Lightweight Raw REST DTO Interfaces (API Boundary)
// ============================================================================

export interface RawOfficeInventoryItemDto {
    id: number | string;
    category: ItemCategory;
    itemCode: string;
    itemName: string;
    unit: string;
    minStockLevel: number | string;
    openingStock: number | string;
    totalPurchased: number | string;
    totalConsumed: number | string;
    currentStock: number | string;
    status: "LOW STOCK" | "OK";
    createdAt: string;
    updatedAt: string;
}

export interface RawOfficeInventoryPurchaseDto {
    id: number | string;
    purchaseDate: string;
    itemId: number | string;
    itemCode: string;
    itemName: string;
    category: ItemCategory;
    unit: string;
    qtyPurchased: number | string;
    rate: number | string;
    amount: number | string;
    supplier?: string | null;
    notes?: string | null;
    createdAt: string;
}

export interface RawOfficeInventoryConsumptionDto {
    id: number | string;
    consumptionDate: string;
    itemId: number | string;
    itemCode: string;
    itemName: string;
    category: ItemCategory;
    unit: string;
    qtyIssued: number | string;
    issuedTo?: string | null;
    notes?: string | null;
    createdAt: string;
}

export interface RawOfficeEquipmentDto {
    id: number | string;
    category: EquipmentCategory;
    equipmentCode: string;
    itemName: string;
    unit: string;
    location?: string | null;
    openingQty: number | string;
    qtyAdded: number | string;
    qtyDiscarded: number | string;
    currentQty: number | string;
    unitCost: number | string;
    condition: EquipmentCondition;
    remarks?: string | null;
    createdAt: string;
    updatedAt: string;
}

export interface RawOfficeEquipmentLogDto {
    id: number | string;
    logDate: string;
    equipmentId: number | string;
    equipmentCode: string;
    itemName: string;
    category: EquipmentCategory;
    movementType: EquipmentMovementType;
    qty: number | string;
    cost?: number | string | null;
    reasonNotes?: string | null;
    approvedBy?: string | null;
    createdAt: string;
}

export interface RawOfficeApplianceDto {
    id: number | string;
    applianceCode: string;
    applianceName: string;
    brandModel?: string | null;
    location?: string | null;
    purchaseDate?: string | null;
    purchaseCost?: number | string | null;
    warrantyExpiry?: string | null;
    serviceFrequency: ApplianceServiceFrequency;
    cleaningFrequency: ApplianceCleaningFrequency;
    status: ApplianceStatus;
    discardDate?: string | null;
    notes?: string | null;
    serviceVisitsCount: number | string;
    totalMaintenanceExpense: number | string;
    lastServiceDate?: string | null;
    nextServiceDue?: string | null;
    cleaningsCount: number | string;
    lastCleanedDate?: string | null;
    nextCleaningDue?: string | null;
    isCleaningOverdue: boolean;
    createdAt: string;
    updatedAt: string;
}

export interface RawOfficeApplianceServiceDto {
    id: number | string;
    serviceDate: string;
    applianceId: number | string;
    applianceCode: string;
    applianceName: string;
    visitType: ApplianceVisitType;
    vendorTechnician?: string | null;
    expense: number | string;
    nextServiceDue?: string | null;
    notes?: string | null;
    createdAt: string;
}

export interface RawOfficeApplianceCleaningDto {
    id: number | string;
    cleaningDate: string;
    applianceId: number | string;
    applianceCode: string;
    applianceName: string;
    cleaningType: ApplianceCleaningType;
    doneBy?: string | null;
    cost: number | string;
    notes?: string | null;
    createdAt: string;
}

export interface RawPeriodReportRowDto {
    id: number | string;
    itemCode: string;
    itemName: string;
    category: ItemCategory;
    unit: string;
    qtyPurchased: number | string;
    purchaseAmount: number | string;
    qtyConsumed: number | string;
    currentStock: number | string;
    minStockLevel: number | string;
    status: "LOW STOCK" | "OK";
}

export interface RawPeriodReportDto {
    startDate: string;
    endDate: string;
    category: string;
    rows: RawPeriodReportRowDto[];
    totals: {
        qtyPurchased: number | string;
        purchaseAmount: number | string;
        qtyConsumed: number | string;
    };
}

// ============================================================================
// Pure Primitive Normalizers & Search Key Builder
// ============================================================================

function toNumber(value: number | string | null | undefined): number {
    if (typeof value === "number") return Number.isFinite(value) ? value : 0;
    if (value === null || value === undefined || value === "") return 0;
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : 0;
}

function toNullableNumber(value: number | string | null | undefined): number | null {
    if (value === null || value === undefined || value === "") return null;
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
}

function toNullableString(value: string | null | undefined): string | null {
    if (value === null || value === undefined || value === "") return null;
    return value;
}

export function buildSearchKey(parts: ReadonlyArray<string | null | undefined>): string {
    let out = "";
    for (let i = 0; i < parts.length; i++) {
        const part = parts[i];
        if (part) {
            out = out ? `${out}\u001f${part.toLowerCase()}` : part.toLowerCase();
        }
    }
    return out;
}

// ============================================================================
// Pure DTO -> UI Model Mappers
// ============================================================================

export function mapItemDto(raw: RawOfficeInventoryItemDto): OfficeInventoryItem {
    const itemCode = raw.itemCode ?? "";
    const itemName = raw.itemName ?? "";
    const category = raw.category;
    const unit = raw.unit ?? "";
    const status = raw.status === "LOW STOCK" ? "LOW STOCK" : "OK";
    return {
        id: toNumber(raw.id),
        category,
        itemCode,
        itemName,
        unit,
        minStockLevel: toNumber(raw.minStockLevel),
        openingStock: toNumber(raw.openingStock),
        totalPurchased: toNumber(raw.totalPurchased),
        totalConsumed: toNumber(raw.totalConsumed),
        currentStock: toNumber(raw.currentStock),
        status,
        createdAt: raw.createdAt ?? "",
        updatedAt: raw.updatedAt ?? "",
        _search: buildSearchKey([itemCode, itemName, category, unit, status]),
    };
}

export function mapPurchaseDto(raw: RawOfficeInventoryPurchaseDto): OfficeInventoryPurchase {
    const itemCode = raw.itemCode ?? "";
    const itemName = raw.itemName ?? "";
    const category = raw.category;
    const supplier = toNullableString(raw.supplier);
    const notes = toNullableString(raw.notes);
    return {
        id: toNumber(raw.id),
        purchaseDate: raw.purchaseDate ?? "",
        itemId: toNumber(raw.itemId),
        itemCode,
        itemName,
        category,
        unit: raw.unit ?? "",
        qtyPurchased: toNumber(raw.qtyPurchased),
        rate: toNumber(raw.rate),
        amount: toNumber(raw.amount),
        supplier,
        notes,
        createdAt: raw.createdAt ?? "",
        _search: buildSearchKey([itemCode, itemName, category, supplier, notes]),
    };
}

export function mapConsumptionDto(
    raw: RawOfficeInventoryConsumptionDto
): OfficeInventoryConsumption {
    const itemCode = raw.itemCode ?? "";
    const itemName = raw.itemName ?? "";
    const category = raw.category;
    const issuedTo = toNullableString(raw.issuedTo);
    const notes = toNullableString(raw.notes);
    return {
        id: toNumber(raw.id),
        consumptionDate: raw.consumptionDate ?? "",
        itemId: toNumber(raw.itemId),
        itemCode,
        itemName,
        category,
        unit: raw.unit ?? "",
        qtyIssued: toNumber(raw.qtyIssued),
        issuedTo,
        notes,
        createdAt: raw.createdAt ?? "",
        _search: buildSearchKey([itemCode, itemName, category, issuedTo, notes]),
    };
}

export function mapEquipmentDto(raw: RawOfficeEquipmentDto): OfficeEquipment {
    const equipmentCode = raw.equipmentCode ?? "";
    const itemName = raw.itemName ?? "";
    const category = raw.category;
    const location = toNullableString(raw.location);
    const condition = raw.condition;
    return {
        id: toNumber(raw.id),
        category,
        equipmentCode,
        itemName,
        unit: raw.unit ?? "",
        location,
        openingQty: toNumber(raw.openingQty),
        qtyAdded: toNumber(raw.qtyAdded),
        qtyDiscarded: toNumber(raw.qtyDiscarded),
        currentQty: toNumber(raw.currentQty),
        unitCost: toNumber(raw.unitCost),
        condition,
        remarks: toNullableString(raw.remarks),
        createdAt: raw.createdAt ?? "",
        updatedAt: raw.updatedAt ?? "",
        _search: buildSearchKey([equipmentCode, itemName, category, location, condition]),
    };
}

export function mapEquipmentLogDto(raw: RawOfficeEquipmentLogDto): OfficeEquipmentLog {
    const equipmentCode = raw.equipmentCode ?? "";
    const itemName = raw.itemName ?? "";
    const movementType = raw.movementType;
    const approvedBy = toNullableString(raw.approvedBy);
    const reasonNotes = toNullableString(raw.reasonNotes);
    return {
        id: toNumber(raw.id),
        logDate: raw.logDate ?? "",
        equipmentId: toNumber(raw.equipmentId),
        equipmentCode,
        itemName,
        category: raw.category,
        movementType,
        qty: toNumber(raw.qty),
        cost: toNullableNumber(raw.cost),
        reasonNotes,
        approvedBy,
        createdAt: raw.createdAt ?? "",
        _search: buildSearchKey([equipmentCode, itemName, movementType, approvedBy, reasonNotes]),
    };
}

export function mapApplianceDto(raw: RawOfficeApplianceDto): OfficeAppliance {
    const applianceCode = raw.applianceCode ?? "";
    const applianceName = raw.applianceName ?? "";
    const brandModel = toNullableString(raw.brandModel);
    const location = toNullableString(raw.location);
    const status = raw.status;
    return {
        id: toNumber(raw.id),
        applianceCode,
        applianceName,
        brandModel,
        location,
        purchaseDate: toNullableString(raw.purchaseDate),
        purchaseCost: toNullableNumber(raw.purchaseCost),
        warrantyExpiry: toNullableString(raw.warrantyExpiry),
        serviceFrequency: raw.serviceFrequency,
        cleaningFrequency: raw.cleaningFrequency,
        status,
        discardDate: toNullableString(raw.discardDate),
        notes: toNullableString(raw.notes),
        serviceVisitsCount: toNumber(raw.serviceVisitsCount),
        totalMaintenanceExpense: toNumber(raw.totalMaintenanceExpense),
        lastServiceDate: toNullableString(raw.lastServiceDate),
        nextServiceDue: toNullableString(raw.nextServiceDue),
        cleaningsCount: toNumber(raw.cleaningsCount),
        lastCleanedDate: toNullableString(raw.lastCleanedDate),
        nextCleaningDue: toNullableString(raw.nextCleaningDue),
        isCleaningOverdue: Boolean(raw.isCleaningOverdue),
        createdAt: raw.createdAt ?? "",
        updatedAt: raw.updatedAt ?? "",
        _search: buildSearchKey([applianceCode, applianceName, brandModel, location, status]),
    };
}

export function mapApplianceServiceDto(
    raw: RawOfficeApplianceServiceDto
): OfficeApplianceService {
    const applianceCode = raw.applianceCode ?? "";
    const applianceName = raw.applianceName ?? "";
    const visitType = raw.visitType;
    const vendorTechnician = toNullableString(raw.vendorTechnician);
    const notes = toNullableString(raw.notes);
    return {
        id: toNumber(raw.id),
        serviceDate: raw.serviceDate ?? "",
        applianceId: toNumber(raw.applianceId),
        applianceCode,
        applianceName,
        visitType,
        vendorTechnician,
        expense: toNumber(raw.expense),
        nextServiceDue: toNullableString(raw.nextServiceDue),
        notes,
        createdAt: raw.createdAt ?? "",
        _search: buildSearchKey([applianceCode, applianceName, visitType, vendorTechnician, notes]),
    };
}

export function mapApplianceCleaningDto(
    raw: RawOfficeApplianceCleaningDto
): OfficeApplianceCleaning {
    const applianceCode = raw.applianceCode ?? "";
    const applianceName = raw.applianceName ?? "";
    const cleaningType = raw.cleaningType;
    const doneBy = toNullableString(raw.doneBy);
    const notes = toNullableString(raw.notes);
    return {
        id: toNumber(raw.id),
        cleaningDate: raw.cleaningDate ?? "",
        applianceId: toNumber(raw.applianceId),
        applianceCode,
        applianceName,
        cleaningType,
        doneBy,
        cost: toNumber(raw.cost),
        notes,
        createdAt: raw.createdAt ?? "",
        _search: buildSearchKey([applianceCode, applianceName, cleaningType, doneBy, notes]),
    };
}

export function mapPeriodReportRowDto(raw: RawPeriodReportRowDto): PeriodReportRow {
    return {
        id: toNumber(raw.id),
        itemCode: raw.itemCode ?? "",
        itemName: raw.itemName ?? "",
        category: raw.category,
        unit: raw.unit ?? "",
        qtyPurchased: toNumber(raw.qtyPurchased),
        purchaseAmount: toNumber(raw.purchaseAmount),
        qtyConsumed: toNumber(raw.qtyConsumed),
        currentStock: toNumber(raw.currentStock),
        minStockLevel: toNumber(raw.minStockLevel),
        status: raw.status === "LOW STOCK" ? "LOW STOCK" : "OK",
    };
}

export function mapPeriodReportDto(raw: RawPeriodReportDto): PeriodReport {
    const rawRows = Array.isArray(raw.rows) ? raw.rows : [];
    const rows = new Array<PeriodReportRow>(rawRows.length);
    for (let i = 0; i < rawRows.length; i++) {
        rows[i] = mapPeriodReportRowDto(rawRows[i]);
    }
    return {
        startDate: raw.startDate ?? "",
        endDate: raw.endDate ?? "",
        category: raw.category ?? "All",
        rows,
        totals: {
            qtyPurchased: toNumber(raw.totals?.qtyPurchased),
            purchaseAmount: toNumber(raw.totals?.purchaseAmount),
            qtyConsumed: toNumber(raw.totals?.qtyConsumed),
        },
    };
}

export function mapWeeklyTasksDto(raw: WeeklyTasksDashboard): WeeklyTasksDashboard {
    return {
        weekStart: raw.weekStart ?? "",
        weekEnd: raw.weekEnd ?? "",
        today: raw.today ?? "",
        dueThisWeek: {
            lowStockCount: toNumber(raw.dueThisWeek?.lowStockCount),
            cleaningsDueCount: toNumber(raw.dueThisWeek?.cleaningsDueCount),
            servicesDueCount: toNumber(raw.dueThisWeek?.servicesDueCount),
            lowStockItems: Array.isArray(raw.dueThisWeek?.lowStockItems)
                ? raw.dueThisWeek.lowStockItems
                : [],
            cleaningsDue: Array.isArray(raw.dueThisWeek?.cleaningsDue)
                ? raw.dueThisWeek.cleaningsDue
                : [],
            servicesDue: Array.isArray(raw.dueThisWeek?.servicesDue)
                ? raw.dueThisWeek.servicesDue
                : [],
        },
        completedThisWeek: {
            purchasesCount: toNumber(raw.completedThisWeek?.purchasesCount),
            purchasesValue: toNumber(raw.completedThisWeek?.purchasesValue),
            consumptionsCount: toNumber(raw.completedThisWeek?.consumptionsCount),
            cleaningsCount: toNumber(raw.completedThisWeek?.cleaningsCount),
            servicesCount: toNumber(raw.completedThisWeek?.servicesCount),
            servicesExpense: toNumber(raw.completedThisWeek?.servicesExpense),
            equipmentPurchasesCount: toNumber(raw.completedThisWeek?.equipmentPurchasesCount),
            equipmentDiscardsCount: toNumber(raw.completedThisWeek?.equipmentDiscardsCount),
        },
    };
}

// ============================================================================
// O(1) Map / Set Indexing & Single-Pass O(n) Collection Operations
// ============================================================================

/**
 * Builds a native JS Map keyed by numeric `id` in a single O(n) pass
 * so UI components perform O(1) lookups instead of `.find()` scans.
 */
export function indexById<T extends { id: number }>(rows: readonly T[]): Map<number, T> {
    const map = new Map<number, T>();
    for (let i = 0; i < rows.length; i++) {
        const row = rows[i];
        map.set(row.id, row);
    }
    return map;
}

export interface ItemCategoryCounts {
    All: number;
    Housekeeping: number;
    Pantry: number;
    Stationery: number;
    LOW: number;
}

/**
 * Computes all category & low-stock badge counts in a single O(n) pass
 * instead of 4 separate `.filter()` iterations.
 */
export function computeItemCategoryCounts(items: readonly OfficeInventoryItem[]): ItemCategoryCounts {
    let housekeeping = 0;
    let pantry = 0;
    let stationery = 0;
    let low = 0;

    for (let i = 0; i < items.length; i++) {
        const item = items[i];
        if (item.category === "Housekeeping") housekeeping++;
        else if (item.category === "Pantry") pantry++;
        else if (item.category === "Stationery") stationery++;

        if (item.status === "LOW STOCK") low++;
    }

    return {
        All: items.length,
        Housekeeping: housekeeping,
        Pantry: pantry,
        Stationery: stationery,
        LOW: low,
    };
}

/**
 * Filters Item Master rows in a single O(n) pass using pre-indexed `_search`.
 * Preserves the input array reference in O(1) when unfiltered.
 */
export function filterInventoryItems(
    items: readonly OfficeInventoryItem[],
    categoryFilter: CategoryFilter,
    normalizedQuery: string
): OfficeInventoryItem[] {
    if (categoryFilter === "All" && !normalizedQuery) {
        return items as OfficeInventoryItem[];
    }

    const result: OfficeInventoryItem[] = [];
    for (let i = 0; i < items.length; i++) {
        const item = items[i];
        if (categoryFilter === "LOW") {
            if (item.status !== "LOW STOCK") continue;
        } else if (categoryFilter !== "All" && item.category !== categoryFilter) {
            continue;
        }

        if (normalizedQuery) {
            const haystack =
                item._search ??
                buildSearchKey([
                    item.itemCode,
                    item.itemName,
                    item.category,
                    item.unit,
                    item.status,
                ]);
            if (!haystack.includes(normalizedQuery)) continue;
        }

        result.push(item);
    }
    return result;
}

/**
 * Filters any pre-indexed Office Inventory list in O(n) time, returning
 * the original array reference in O(1) when `normalizedQuery` is empty.
 */
export function filterRowsByQuery<T extends { _search?: string }>(
    rows: readonly T[],
    normalizedQuery: string,
    fallbackSearch?: (row: T) => string
): T[] {
    if (!normalizedQuery) {
        return rows as T[];
    }

    const result: T[] = [];
    for (let i = 0; i < rows.length; i++) {
        const row = rows[i];
        const haystack = row._search ?? (fallbackSearch ? fallbackSearch(row) : "");
        if (haystack.includes(normalizedQuery)) {
            result.push(row);
        }
    }
    return result;
}
