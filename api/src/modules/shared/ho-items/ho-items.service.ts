import { BadRequestException, Inject, Injectable, Logger, NotFoundException } from "@nestjs/common";
import { and, asc, desc, eq, gte, ilike, inArray, isNull, lt, or, sql, type SQL } from "drizzle-orm";
import { DRIZZLE } from "@db/database.module";
import type { DbInstance } from "@db";
import { inventoryItems, itemTemplates } from "@db/schemas/accounts/inventory-items.schema";
import { users } from "@db/schemas/auth/users.schema";
import { hoInOut, hoItem, hoPackagingList } from "@db/schemas/shared/ho-item.schema";
import { inventory } from "@db/schemas/operations/inventory.schema";
import { warehouses } from "@db/schemas/operations/warehouses.schema";
import { projects } from "@db/schemas/master/projects.schema";
import { vendorOrganizations } from "@db/schemas/vendors/vendor-organizations.schema";
import { GROUPS } from "@/config/groups";
import { OperationNotificationService, type HoWarehouseInItemData } from "@/modules/operations/operation-notification.service";
import { PdfGeneratorService } from "@/modules/pdf/pdf-generator.service";
import type {
    CreateHoInBatchDto,
    CreateHoItemDto,
    CreateHoOutBatchDto,
    HoItemListQueryDto,
    HoMovementType,
    HoPackagingListQueryDto,
    HoPartyType,
    HoTodayMovementsQueryDto,
    HoWarehouse,
    UpdateHoItemDto,
    UpdatePackagingListItemDto,
} from "./dto/ho-items.dto";

type DbOrTx = Pick<DbInstance, "select" | "insert" | "update" | "delete">;

const SCALE = 100;

export function toHundredths(value: number | string | null | undefined): number {
    const numeric = Number(value ?? 0);
    if (!Number.isFinite(numeric)) return 0;
    return Math.round(numeric * SCALE);
}

export function fromHundredths(units: number): number {
    return units / SCALE;
}

export function roundQty(value: number | string | null | undefined): number {
    return fromHundredths(toHundredths(value));
}

export function formatDecimal(value: number | string | null | undefined): string {
    return fromHundredths(toHundredths(value)).toFixed(2);
}

export function formatHundredths(units: number): string {
    return fromHundredths(units).toFixed(2);
}

export function normalizeUom(unit?: string | null): string | null {
    const trimmed = unit?.trim();
    return trimmed ? trimmed : null;
}

export function parseUnits(...sources: Array<string | null | undefined>): string[] {
    const seen = new Set<string>();
    const options: string[] = [];
    for (const source of sources) {
        if (!source) continue;
        for (const part of source.split(",")) {
            const trimmed = part.trim();
            if (!trimmed) continue;
            const key = trimmed.toLowerCase();
            if (seen.has(key)) continue;
            seen.add(key);
            options.push(trimmed);
        }
    }
    return options;
}

export function computeLinePricing(qty: number, rate: number, gstPercent = 0) {
    const taxableCents = Math.round(qty * rate * SCALE);
    const gstCents = Math.round((taxableCents * gstPercent) / 100);
    const totalCents = taxableCents + gstCents;
    return {
        taxableCents,
        gstCents,
        totalCents,
        taxable: formatHundredths(taxableCents),
        gst: formatHundredths(gstCents),
        total: formatHundredths(totalCents),
    };
}

export function computeStockAdjustment(
    current: number | string,
    target: number
): { movementType: HoMovementType; qty: string; finalUnits: number } | null {
    const targetUnits = toHundredths(target);
    if (targetUnits < 0) {
        throw new BadRequestException("Quantity cannot be negative");
    }
    const currentUnits = toHundredths(current);
    const diffUnits = targetUnits - currentUnits;
    if (diffUnits === 0) {
        return null;
    }
    return {
        movementType: diffUnits > 0 ? "IN" : "OUT",
        qty: formatHundredths(Math.abs(diffUnits)),
        finalUnits: targetUnits,
    };
}

export function assertSufficientStock(
    requestedItems: ReadonlyArray<{ hoItemId: number; qty: number }>,
    itemMeta: ReadonlyMap<number, { itemDescription: string }>,
    availableUnitsByItem: ReadonlyMap<number, number>
): void {
    const requestedUnitsByItem = new Map<number, number>();
    for (const item of requestedItems) {
        const units = toHundredths(item.qty);
        if (units <= 0) {
            throw new BadRequestException("Quantity must be greater than 0");
        }
        requestedUnitsByItem.set(item.hoItemId, (requestedUnitsByItem.get(item.hoItemId) ?? 0) + units);
    }

    for (const [hoItemId, totalOutUnits] of requestedUnitsByItem.entries()) {
        const row = itemMeta.get(hoItemId);
        const availableUnits = availableUnitsByItem.get(hoItemId) ?? 0;
        if (totalOutUnits > availableUnits) {
            const label = row?.itemDescription ?? `Item #${hoItemId}`;
            throw new BadRequestException(
                `Insufficient stock for "${label}" (available: ${fromHundredths(availableUnits)}, requested: ${fromHundredths(totalOutUnits)})`
            );
        }
    }
}

export function resolveIstDayBounds(date?: string): { start: Date | SQL; end: Date | SQL } {
    if (date) {
        const start = new Date(`${date}T00:00:00+05:30`);
        const end = new Date(start.getTime() + 24 * 60 * 60 * 1000);
        return { start, end };
    }
    return {
        start: sql`date_trunc('day', NOW() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata'`,
        end: sql`(date_trunc('day', NOW() AT TIME ZONE 'Asia/Kolkata') + INTERVAL '1 day') AT TIME ZONE 'Asia/Kolkata'`,
    };
}

export interface HoItemRow {
    id: number;
    source?: "ho_item" | "inventory";
    itemCode: number;
    itemCodeLabel: string;
    itemName: string | null;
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
    createdAt: Date;
    updatedAt: Date;
}

export interface PaginatedHoItemsResult {
    data: HoItemRow[];
    meta: {
        total: number;
        page: number;
        limit: number;
        totalPages: number;
    };
}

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
    createdAt: Date;
}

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
    lastMovementAt: Date;
    addedByNames: string[];
    makeModels: string[];
    remarks: string[];
    movements: HoTodayMovementRow[];
}

export interface HoTodayMovementsResult {
    data: HoTodayMovementRow[];
    groupedData?: HoTodayItemGroupRow[];
    summary: {
        totalInQty: number;
        totalOutQty: number;
        totalMovements: number;
        totalItems?: number;
    };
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
    itemName: string | null;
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
    createdAt: Date;
    items: HoPackagingListLineItem[];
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

interface RawJoinedHoItemRow {
    id: number;
    itemCode: number;
    itemCodeLabel: string | null;
    itemName: string | null;
    itemDescription: string;
    uom?: string | null;
    warehouse: string;
    projectId: number | null;
    projectName: string | null;
    projectCode: string | null;
    qty: string;
    price: string;
    createdBy: number | null;
    updatedBy: number | null;
    createdAt: Date;
    updatedAt: Date;
}

interface RawMovementRow {
    id: number;
    hoItemId: number;
    type: string;
    qty: string;
    price: string;
    itemCode: number;
    itemCodeLabel: string | null;
    itemName: string | null;
    itemDescription: string;
    uom?: string | null;
    lineUnit?: string | null;
    warehouse: string;
    make: string | null;
    model: string | null;
    proof: string | null;
    remark: string | null;
    createdBy: number | null;
    createdByName: string | null;
    createdAt: Date;
}

interface RawPackagingListJoinedRow {
    packagingListId: number;
    plNumber: string;
    direction: string;
    destinationWarehouse: string | null;
    partyType: string;
    vendorId: number | null;
    vendorName: string | null;
    projectId: number | null;
    projectCode: string | null;
    projectName: string | null;
    partyAddress: string | null;
    proofFileUrl: string | null;
    subtotalTaxable: string;
    totalGst: string;
    grandTotal: string;
    createdBy: number | null;
    createdByName: string | null;
    createdAt: Date;
    lineId: number | null;
    hoItemId: number | null;
    itemCode: number | null;
    itemCodeLabel: string | null;
    itemName: string | null;
    itemDescription: string | null;
    uom: string | null;
    conversionUnit?: string | null;
    unitOptions?: string | null;
    lineUnit: string | null;
    hsnSac: string | null;
    qty: string | null;
    rate: string | null;
    gstPercent: string | null;
    taxableAmount: string | null;
    gstAmount: string | null;
    totalAmount: string | null;
    price: string | null;
    make: string | null;
    model: string | null;
    remark: string | null;
}

export function groupMovementsByItem(allRows: ReadonlyArray<RawMovementRow>, page: number, limit: number): HoTodayMovementsResult {
    const offset = (page - 1) * limit;
    let totalInUnits = 0;
    let totalOutUnits = 0;

    const groupMap = new Map<
        number,
        {
            hoItemId: number;
            itemCode: number;
            itemCodeLabel: string;
            itemName: string | null;
            itemDescription: string;
            uom: string | null;
            warehouse: HoWarehouse;
            inUnits: number;
            outUnits: number;
            inAmountCents: number;
            outAmountCents: number;
            lastMovementAt: Date;
            addedBySet: Set<string>;
            makeModelSet: Set<string>;
            remarkSet: Set<string>;
            movements: HoTodayMovementRow[];
        }
    >();

    for (const row of allRows) {
        const movement = mapMovementRow(row);
        const qtyUnits = toHundredths(row.qty);
        const amountCents = toHundredths(row.price);

        let group = groupMap.get(movement.hoItemId);
        if (!group) {
            group = {
                hoItemId: movement.hoItemId,
                itemCode: movement.itemCode,
                itemCodeLabel: movement.itemCodeLabel,
                itemName: movement.itemName,
                itemDescription: movement.itemDescription,
                uom: movement.uom,
                warehouse: movement.warehouse,
                inUnits: 0,
                outUnits: 0,
                inAmountCents: 0,
                outAmountCents: 0,
                lastMovementAt: movement.createdAt,
                addedBySet: new Set<string>(),
                makeModelSet: new Set<string>(),
                remarkSet: new Set<string>(),
                movements: [],
            };
            groupMap.set(movement.hoItemId, group);
        }

        if (movement.type === "IN") {
            group.inUnits += qtyUnits;
            group.inAmountCents += amountCents;
            totalInUnits += qtyUnits;
        } else {
            group.outUnits += qtyUnits;
            group.outAmountCents += amountCents;
            totalOutUnits += qtyUnits;
        }

        if (new Date(movement.createdAt).getTime() > new Date(group.lastMovementAt).getTime()) {
            group.lastMovementAt = movement.createdAt;
        }
        if (movement.createdByName) {
            group.addedBySet.add(movement.createdByName);
        }
        const makeModel = [movement.make, movement.model].filter(Boolean).join(" / ");
        if (makeModel) {
            group.makeModelSet.add(makeModel);
        }
        if (movement.remark) {
            group.remarkSet.add(movement.remark);
        }
        group.movements.push(movement);
    }

    const allGroups: HoTodayItemGroupRow[] = [...groupMap.values()]
        .sort((a, b) => new Date(b.lastMovementAt).getTime() - new Date(a.lastMovementAt).getTime())
        .map(g => ({
            hoItemId: g.hoItemId,
            itemCode: g.itemCode,
            itemCodeLabel: g.itemCodeLabel,
            itemName: g.itemName,
            itemDescription: g.itemDescription,
            uom: g.uom,
            warehouse: g.warehouse,
            totalInQty: fromHundredths(g.inUnits),
            totalOutQty: fromHundredths(g.outUnits),
            netQty: fromHundredths(g.inUnits - g.outUnits),
            totalInAmount: fromHundredths(g.inAmountCents),
            totalOutAmount: fromHundredths(g.outAmountCents),
            movementCount: g.movements.length,
            lastMovementAt: g.lastMovementAt,
            addedByNames: [...g.addedBySet],
            makeModels: [...g.makeModelSet],
            remarks: [...g.remarkSet],
            movements: g.movements,
        }));

    const totalGroups = allGroups.length;
    return {
        data: [],
        groupedData: allGroups.slice(offset, offset + limit),
        summary: {
            totalInQty: fromHundredths(totalInUnits),
            totalOutQty: fromHundredths(totalOutUnits),
            totalMovements: allRows.length,
            totalItems: totalGroups,
        },
        meta: {
            total: totalGroups,
            page,
            limit,
            totalPages: Math.max(1, Math.ceil(totalGroups / limit)),
        },
    };
}

function mapMovementRow(row: RawMovementRow): HoTodayMovementRow {
    return {
        id: Number(row.id),
        hoItemId: Number(row.hoItemId),
        type: row.type === "OUT" ? "OUT" : "IN",
        qty: roundQty(row.qty),
        price: Number(row.price),
        itemCode: Number(row.itemCode),
        itemCodeLabel: row.itemCodeLabel ?? String(row.itemCode),
        itemName: row.itemName ?? null,
        itemDescription: row.itemDescription,
        uom: normalizeUom(row.lineUnit) ?? normalizeUom(row.uom),
        warehouse: row.warehouse === "Project" ? "Project" : "HO",
        make: row.make ?? null,
        model: row.model ?? null,
        proof: row.proof ?? null,
        remark: row.remark ?? null,
        createdBy: row.createdBy !== null ? Number(row.createdBy) : null,
        createdByName: row.createdByName ?? null,
        createdAt: row.createdAt,
    };
}

function groupPackagingLists(rows: ReadonlyArray<RawPackagingListJoinedRow>, page: number, limit: number): HoPackagingListResult {
    const offset = (page - 1) * limit;
    const batchMap = new Map<number, { batch: HoPackagingListBatchRow; totalQtyUnits: number }>();
    let totalInUnits = 0;
    let totalOutUnits = 0;
    let grandTotalCents = 0;

    for (const row of rows) {
        const batchId = Number(row.packagingListId);
        let entry = batchMap.get(batchId);
        if (!entry) {
            const partyType: HoPartyType =
                row.partyType === "PROJECT" ? "PROJECT" : row.partyType === "OLD_STOCK" ? "OLD_STOCK" : "VENDOR";
            const partyLabel =
                partyType === "OLD_STOCK"
                    ? "Old Stock"
                    : partyType === "VENDOR"
                      ? row.vendorName?.trim() || "Vendor"
                      : [row.projectCode, row.projectName].filter(Boolean).join(" — ") || "Project";

            entry = {
                totalQtyUnits: 0,
                batch: {
                    id: batchId,
                    plNumber: row.plNumber,
                    direction: row.direction === "OUT" ? "OUT" : "IN",
                    destinationWarehouse: row.destinationWarehouse === "Project" ? "Project" : row.destinationWarehouse === "HO" ? "HO" : null,
                    partyType,
                    vendorId: row.vendorId !== null ? Number(row.vendorId) : null,
                    vendorName: row.vendorName ?? null,
                    projectId: row.projectId !== null ? Number(row.projectId) : null,
                    projectCode: row.projectCode ?? null,
                    projectName: row.projectName ?? null,
                    partyLabel,
                    partyAddress: row.partyAddress ?? null,
                    proofFileUrl: row.proofFileUrl ?? null,
                    subtotalTaxable: roundQty(row.subtotalTaxable),
                    totalGst: roundQty(row.totalGst),
                    grandTotal: roundQty(row.grandTotal),
                    itemCount: 0,
                    totalQty: 0,
                    createdBy: row.createdBy !== null ? Number(row.createdBy) : null,
                    createdByName: row.createdByName ?? null,
                    createdAt: row.createdAt,
                    items: [],
                },
            };
            batchMap.set(batchId, entry);
            grandTotalCents += toHundredths(row.grandTotal);
        }

        if (row.lineId !== null && row.hoItemId !== null && row.qty !== null) {
            const qtyUnits = toHundredths(row.qty);
            if (entry.batch.direction === "IN") {
                totalInUnits += qtyUnits;
            } else {
                totalOutUnits += qtyUnits;
            }
            const qty = fromHundredths(qtyUnits);
            const rate = row.rate !== null ? Number(row.rate) : Number(row.price ?? 0);
            const gstPercent = row.gstPercent !== null ? Number(row.gstPercent) : 0;
            const taxableAmount = row.taxableAmount !== null ? Number(row.taxableAmount) : roundQty(qty * rate);
            const gstAmount = row.gstAmount !== null ? Number(row.gstAmount) : 0;
            const totalAmount = row.totalAmount !== null ? Number(row.totalAmount) : Number(row.price ?? taxableAmount + gstAmount);

            entry.batch.items.push({
                id: Number(row.lineId),
                hoItemId: Number(row.hoItemId),
                itemCode: Number(row.itemCode ?? 0),
                itemCodeLabel: row.itemCodeLabel?.trim() || (row.itemCode ? String(row.itemCode) : "—"),
                itemName: row.itemName?.trim() || null,
                itemDescription: row.itemDescription?.trim() || row.itemName?.trim() || "—",
                hsnSac: row.hsnSac ?? null,
                qty,
                unit: normalizeUom(row.lineUnit) ?? normalizeUom(row.uom),
                availableUnits: parseUnits(row.uom, row.conversionUnit, row.unitOptions),
                rate,
                gstPercent,
                taxableAmount,
                gstAmount,
                totalAmount,
                make: row.make ?? null,
                model: row.model ?? null,
                remark: row.remark ?? null,
            });
            entry.totalQtyUnits += qtyUnits;
            entry.batch.itemCount = entry.batch.items.length;
            entry.batch.totalQty = fromHundredths(entry.totalQtyUnits);
        }
    }

    const allBatches = [...batchMap.values()].map(entry => entry.batch);
    const total = allBatches.length;

    return {
        data: allBatches.slice(offset, offset + limit),
        summary: {
            totalBatches: total,
            totalInQty: fromHundredths(totalInUnits),
            totalOutQty: fromHundredths(totalOutUnits),
            grandTotal: fromHundredths(grandTotalCents),
        },
        meta: {
            total,
            page,
            limit,
            totalPages: Math.max(1, Math.ceil(total / limit)),
        },
    };
}

@Injectable()
export class HoItemsService {
    private readonly logger = new Logger(HoItemsService.name);

    constructor(
        @Inject(DRIZZLE) private readonly db: DbInstance,
        private readonly operationNotification: OperationNotificationService,
        private readonly pdfGenerator: PdfGeneratorService
    ) {}

    private qtyAggSubquery(dbOrTx: Pick<DbInstance, "select"> = this.db) {
        return dbOrTx
            .select({
                hoItemId: hoInOut.hoItemId,
                qty: sql<string>`COALESCE(SUM(CASE WHEN ${hoInOut.movementType} = 'IN' THEN ${hoInOut.qty} ELSE -${hoInOut.qty} END), 0)`.as("qty"),
                latestUnit: sql<string | null>`(ARRAY_AGG(NULLIF(TRIM(${hoInOut.unit}), '') ORDER BY ${hoInOut.createdAt} DESC, ${hoInOut.id} DESC) FILTER (WHERE NULLIF(TRIM(${hoInOut.unit}), '') IS NOT NULL))[1]`.as("latest_unit"),
            })
            .from(hoInOut)
            .groupBy(hoInOut.hoItemId)
            .as("ho_qty_agg");
    }

    private buildSearchTerms(search: string, includeMovementFields = false): SQL | undefined {
        const pattern = `%${search}%`;
        const lowerSearch = search.toLowerCase();
        const terms: SQL[] = [
            ilike(inventoryItems.itemCode, pattern),
            ilike(inventoryItems.itemName, pattern),
            ilike(hoItem.itemDescription, pattern),
            ilike(hoItem.warehouse, pattern),
        ];

        if (includeMovementFields) {
            terms.push(ilike(hoInOut.remark, pattern), ilike(hoInOut.make, pattern), ilike(hoInOut.model, pattern), ilike(users.name, pattern));
        } else {
            terms.push(ilike(projects.projectName, pattern), ilike(projects.projectCode, pattern));
        }

        if ("central ho warehouse".includes(lowerSearch) || "ho central wh".includes(lowerSearch)) {
            terms.push(eq(hoItem.warehouse, "HO"));
        }
        if ("project ho warehouse".includes(lowerSearch) || "ho project wh".includes(lowerSearch)) {
            terms.push(eq(hoItem.warehouse, "Project"));
        }

        return or(...terms);
    }

    private buildMovementsWhere(filters: HoTodayMovementsQueryDto, start: Date | SQL, end: Date | SQL): SQL | undefined {
        const conditions: SQL[] = [gte(hoInOut.createdAt, start), lt(hoInOut.createdAt, end)];
        if (filters.type) conditions.push(eq(hoInOut.movementType, filters.type));
        if (filters.warehouse) conditions.push(eq(hoItem.warehouse, filters.warehouse));
        const search = filters.search?.trim();
        if (search) {
            const searchClause = this.buildSearchTerms(search, true);
            if (searchClause) conditions.push(searchClause);
        }
        return and(...conditions);
    }

    private async generateNextPlNumber(tx: DbOrTx, direction: HoMovementType): Promise<string> {
        const prefix = direction === "IN" ? "PLI" : "PLO";
        const [latest] = await tx
            .select({ plNumber: hoPackagingList.plNumber })
            .from(hoPackagingList)
            .where(eq(hoPackagingList.direction, direction))
            .orderBy(desc(hoPackagingList.id))
            .limit(1);

        let nextNum = 1;
        if (latest?.plNumber) {
            const match = latest.plNumber.match(/(\d+)$/);
            if (match) {
                nextNum = Number(match[1]) + 1;
            }
        }
        return `${prefix}${String(nextNum).padStart(3, "0")}`;
    }

    private notifyHoInFireAndForget(
        items: HoWarehouseInItemData[],
        userId: number | null,
        plNumber?: string | null,
        partyLabel?: string | null
    ): void {
        if (items.length === 0) return;
        this.logger.log(`Attempting HOSTORE WhatsApp send -> ${GROUPS.HOSTORE} (${items.length} item${items.length === 1 ? "" : "s"}${plNumber ? `, ${plNumber}` : ""})`);
        void this.operationNotification
            .notifyHoWarehouseIn({
                plNumber: plNumber ?? null,
                partyLabel: partyLabel ?? null,
                items,
                createdBy: userId,
                recordedAt: new Date().toISOString(),
            })
            .then(() => {
                this.logger.log(`HOSTORE WhatsApp notification dispatched successfully -> ${GROUPS.HOSTORE}`);
            })
            .catch(err => {
                const message = err instanceof Error ? err.message : String(err);
                const stack = err instanceof Error ? err.stack : undefined;
                this.logger.error(`HOSTORE WhatsApp notification failed -> ${GROUPS.HOSTORE}: ${message}`, stack);
            });
    }

    private mapRow(row: RawJoinedHoItemRow): HoItemRow {
        return {
            id: Number(row.id),
            source: "ho_item",
            itemCode: Number(row.itemCode),
            itemCodeLabel: row.itemCodeLabel ?? String(row.itemCode),
            itemName: row.itemName ?? null,
            itemDescription: row.itemDescription,
            uom: normalizeUom(row.uom),
            warehouse: row.warehouse === "Project" ? "Project" : "HO",
            warehouseType: row.warehouse === "Project" ? "ho_sub" : "ho_main",
            warehouseName: row.warehouse === "Project" ? "HO Project WH" : "HO Central WH",
            projectId: row.projectId !== null ? Number(row.projectId) : null,
            projectName: row.projectName ?? null,
            projectCode: row.projectCode ?? null,
            qty: roundQty(row.qty),
            price: Number(row.price),
            createdBy: row.createdBy !== null ? Number(row.createdBy) : null,
            updatedBy: row.updatedBy !== null ? Number(row.updatedBy) : null,
            createdAt: row.createdAt,
            updatedAt: row.updatedAt,
        };
    }

    private async findInventoryWarehouseRows(
        filters: HoItemListQueryDto,
        warehouseTypes: ReadonlyArray<"ho_sub" | "project_location">,
        applyPagination: boolean
    ): Promise<{ total: number; rows: HoItemRow[] }> {
        const conditions: SQL[] = [inArray(warehouses.type, [...warehouseTypes])];
        if (filters.projectId) conditions.push(eq(inventory.projectId, filters.projectId));

        const search = filters.search?.trim();
        if (search) {
            const pattern = `%${search}%`;
            const searchClause = or(
                ilike(inventory.itemName, pattern),
                ilike(inventory.hsn, pattern),
                ilike(warehouses.name, pattern),
                ilike(projects.projectCode, pattern),
                ilike(projects.projectName, pattern)
            );
            if (searchClause) conditions.push(searchClause);
        }

        const whereClause = and(...conditions);
        const orderFn = filters.sortOrder === "asc" ? asc : desc;
        const orderColumn =
            filters.sortBy === "id"
                ? inventory.id
                : filters.sortBy === "itemCode"
                  ? inventory.hsn
                  : filters.sortBy === "itemDescription"
                    ? inventory.itemName
                    : filters.sortBy === "warehouse"
                      ? warehouses.type
                      : filters.sortBy === "projectName"
                        ? projects.projectName
                        : filters.sortBy === "qty"
                          ? inventory.remainingQty
                          : filters.sortBy === "price"
                            ? inventory.price
                            : filters.sortBy === "updatedAt"
                              ? inventory.updatedAt
                              : inventory.createdAt;

        const baseQuery = this.db
            .select({
                id: inventory.id,
                projectId: inventory.projectId,
                warehouseId: inventory.warehouseId,
                warehouseName: warehouses.name,
                warehouseType: warehouses.type,
                itemName: inventory.itemName,
                hsn: inventory.hsn,
                qty: inventory.qty,
                remainingQty: inventory.remainingQty,
                price: inventory.price,
                lineItem: inventory.lineItem,
                projectCode: projects.projectCode,
                projectName: projects.projectName,
                createdAt: inventory.createdAt,
                updatedAt: inventory.updatedAt,
            })
            .from(inventory)
            .innerJoin(warehouses, eq(inventory.warehouseId, warehouses.id))
            .leftJoin(projects, eq(projects.id, inventory.projectId))
            .where(whereClause)
            .orderBy(orderFn(orderColumn), desc(inventory.id));

        const [countRows, invRows] = await Promise.all([
            this.db
                .select({ total: sql<number>`count(*)::int` })
                .from(inventory)
                .innerJoin(warehouses, eq(inventory.warehouseId, warehouses.id))
                .leftJoin(projects, eq(projects.id, inventory.projectId))
                .where(whereClause),
            applyPagination
                ? baseQuery.limit(filters.limit).offset((filters.page - 1) * filters.limit)
                : baseQuery,
        ]);

        const rows: HoItemRow[] = invRows.map(row => ({
            id: Number(row.id),
            source: "inventory",
            itemCode: Number(row.id),
            itemCodeLabel: row.hsn?.trim() || `INV-${row.id}`,
            itemName: row.itemName,
            itemDescription: row.itemName,
            uom: null,
            warehouse: "Project",
            warehouseId: row.warehouseId !== null ? Number(row.warehouseId) : null,
            warehouseName: row.warehouseName,
            warehouseType: row.warehouseType,
            hsn: row.hsn ?? null,
            remainingQty: roundQty(row.remainingQty),
            lineItem: row.lineItem !== null ? Number(row.lineItem) : null,
            projectId: row.projectId !== null ? Number(row.projectId) : null,
            projectName: row.projectName ?? null,
            projectCode: row.projectCode ?? null,
            qty: roundQty(row.remainingQty ?? row.qty),
            price: Number(row.price),
            createdBy: null,
            updatedBy: null,
            createdAt: row.createdAt,
            updatedAt: row.updatedAt,
        }));

        return { total: Number(countRows[0]?.total ?? rows.length), rows };
    }

    private async requireInventoryItem(itemId: number): Promise<{ id: number; itemCode: string; itemName: string; unit: string }> {
        const [item] = await this.db
            .select({
                id: inventoryItems.id,
                itemCode: inventoryItems.itemCode,
                itemName: inventoryItems.itemName,
                unit: inventoryItems.unit,
            })
            .from(inventoryItems)
            .where(and(eq(inventoryItems.id, itemId), isNull(inventoryItems.deletedAt)))
            .limit(1);

        if (!item) {
            throw new BadRequestException(`Item Master entry with ID ${itemId} does not exist`);
        }
        return item;
    }

    private async requireProject(projectId: number): Promise<{ id: number; projectName: string | null; projectCode: string | null }> {
        const [project] = await this.db
            .select({
                id: projects.id,
                projectName: projects.projectName,
                projectCode: projects.projectCode,
            })
            .from(projects)
            .where(eq(projects.id, projectId))
            .limit(1);

        if (!project) {
            throw new BadRequestException(`Project with ID ${projectId} does not exist`);
        }
        return project;
    }

    async findAll(filters: HoItemListQueryDto): Promise<PaginatedHoItemsResult> {
        if (filters.warehouse === "ho_sub") {
            const { total, rows } = await this.findInventoryWarehouseRows(filters, ["ho_sub", "project_location"], true);
            return {
                data: rows,
                meta: {
                    total,
                    page: filters.page,
                    limit: filters.limit,
                    totalPages: Math.max(1, Math.ceil(total / filters.limit)),
                },
            };
        }

        if (filters.warehouse === "project_location") {
            const { total, rows } = await this.findInventoryWarehouseRows(filters, ["project_location"], true);
            return {
                data: rows,
                meta: {
                    total,
                    page: filters.page,
                    limit: filters.limit,
                    totalPages: Math.max(1, Math.ceil(total / filters.limit)),
                },
            };
        }

        const isCombinedAll = !filters.warehouse;
        const offset = (filters.page - 1) * filters.limit;
        const conditions: SQL[] = [];

        if (filters.warehouse === "ho_main" || filters.warehouse === "HO") {
            conditions.push(eq(hoItem.warehouse, "HO"));
        } else if (filters.warehouse === "Project") {
            conditions.push(eq(hoItem.warehouse, "Project"));
        }
        if (filters.projectId) conditions.push(eq(hoItem.projectId, filters.projectId));

        const search = filters.search?.trim();
        if (search) {
            const searchClause = this.buildSearchTerms(search, false);
            if (searchClause) conditions.push(searchClause);
        }

        const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
        const orderFn = filters.sortOrder === "asc" ? asc : desc;
        const qtyAgg = this.qtyAggSubquery(this.db);
        const qtyExpr = sql<string>`COALESCE(${qtyAgg.qty}, 0)`;

        const orderColumn =
            filters.sortBy === "id"
                ? hoItem.id
                : filters.sortBy === "itemCode"
                  ? inventoryItems.itemCode
                  : filters.sortBy === "itemDescription"
                    ? hoItem.itemDescription
                    : filters.sortBy === "warehouse"
                      ? hoItem.warehouse
                      : filters.sortBy === "projectName"
                        ? projects.projectName
                        : filters.sortBy === "qty"
                          ? qtyExpr
                          : filters.sortBy === "price"
                            ? hoItem.price
                            : filters.sortBy === "updatedAt"
                              ? hoItem.updatedAt
                              : hoItem.createdAt;

        const [countRows, rows] = await Promise.all([
            this.db
                .select({ total: sql<number>`count(*)::int` })
                .from(hoItem)
                .leftJoin(inventoryItems, eq(inventoryItems.id, hoItem.itemCode))
                .leftJoin(projects, eq(projects.id, hoItem.projectId))
                .where(whereClause),
            this.db
                .select({
                    id: hoItem.id,
                    itemCode: hoItem.itemCode,
                    itemCodeLabel: inventoryItems.itemCode,
                    itemName: inventoryItems.itemName,
                    itemDescription: hoItem.itemDescription,
                    uom: sql<string | null>`COALESCE(${qtyAgg.latestUnit}, ${inventoryItems.unit})`,
                    warehouse: hoItem.warehouse,
                    projectId: hoItem.projectId,
                    projectName: projects.projectName,
                    projectCode: projects.projectCode,
                    qty: qtyExpr,
                    price: hoItem.price,
                    createdBy: hoItem.createdBy,
                    updatedBy: hoItem.updatedBy,
                    createdAt: hoItem.createdAt,
                    updatedAt: hoItem.updatedAt,
                })
                .from(hoItem)
                .leftJoin(inventoryItems, eq(inventoryItems.id, hoItem.itemCode))
                .leftJoin(projects, eq(projects.id, hoItem.projectId))
                .leftJoin(qtyAgg, eq(qtyAgg.hoItemId, hoItem.id))
                .where(whereClause)
                .orderBy(orderFn(orderColumn), desc(hoItem.id))
                .limit(isCombinedAll ? 1000 : filters.limit)
                .offset(isCombinedAll ? 0 : offset),
        ]);

        const hoTotal = Number(countRows[0]?.total ?? 0);
        const mappedHoRows = rows.map(row => this.mapRow(row));

        if (!isCombinedAll) {
            return {
                data: mappedHoRows,
                meta: {
                    total: hoTotal,
                    page: filters.page,
                    limit: filters.limit,
                    totalPages: Math.max(1, Math.ceil(hoTotal / filters.limit)),
                },
            };
        }

        const invResult = await this.findInventoryWarehouseRows(filters, ["ho_sub", "project_location"], false);
        const combined = [...mappedHoRows, ...invResult.rows];
        const dir = filters.sortOrder === "asc" ? 1 : -1;
        combined.sort((a, b) => {
            if (filters.sortBy === "id") return (a.id - b.id) * dir;
            if (filters.sortBy === "qty") return (a.qty - b.qty) * dir;
            if (filters.sortBy === "price") return (a.price - b.price) * dir;
            if (filters.sortBy === "itemCode") return a.itemCodeLabel.localeCompare(b.itemCodeLabel) * dir;
            if (filters.sortBy === "itemDescription") return a.itemDescription.localeCompare(b.itemDescription) * dir;
            if (filters.sortBy === "warehouse") return (a.warehouseType ?? "").localeCompare(b.warehouseType ?? "") * dir;
            if (filters.sortBy === "projectName") return (a.projectName ?? "").localeCompare(b.projectName ?? "") * dir;
            if (filters.sortBy === "updatedAt") return (new Date(a.updatedAt).getTime() - new Date(b.updatedAt).getTime()) * dir;
            return (new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()) * dir;
        });

        const total = hoTotal + invResult.total;
        return {
            data: combined.slice(offset, offset + filters.limit),
            meta: {
                total,
                page: filters.page,
                limit: filters.limit,
                totalPages: Math.max(1, Math.ceil(total / filters.limit)),
            },
        };
    }

    async findTodayMovements(filters: HoTodayMovementsQueryDto): Promise<HoTodayMovementsResult> {
        const { start, end } = resolveIstDayBounds(filters.date);
        const whereClause = this.buildMovementsWhere(filters, start, end);

        const baseSelect = () =>
            this.db
                .select({
                    id: hoInOut.id,
                    hoItemId: hoInOut.hoItemId,
                    type: hoInOut.movementType,
                    qty: hoInOut.qty,
                    price: hoInOut.price,
                    itemCode: hoItem.itemCode,
                    itemCodeLabel: inventoryItems.itemCode,
                    itemName: inventoryItems.itemName,
                    itemDescription: hoItem.itemDescription,
                    uom: inventoryItems.unit,
                    lineUnit: hoInOut.unit,
                    warehouse: hoItem.warehouse,
                    make: hoInOut.make,
                    model: hoInOut.model,
                    proof: hoInOut.proof,
                    remark: hoInOut.remark,
                    createdBy: hoInOut.createdBy,
                    createdByName: users.name,
                    createdAt: hoInOut.createdAt,
                })
                .from(hoInOut)
                .innerJoin(hoItem, eq(hoItem.id, hoInOut.hoItemId))
                .leftJoin(inventoryItems, eq(inventoryItems.id, hoItem.itemCode))
                .leftJoin(users, eq(users.id, hoInOut.createdBy))
                .where(whereClause)
                .orderBy(desc(hoInOut.createdAt), desc(hoInOut.id));

        if (filters.groupBy === "item") {
            const allRows = await baseSelect();
            return groupMovementsByItem(allRows, filters.page, filters.limit);
        }

        const offset = (filters.page - 1) * filters.limit;
        const [[summaryRow], rows] = await Promise.all([
            this.db
                .select({
                    totalMovements: sql<number>`count(*)::int`,
                    totalInQty: sql<string>`COALESCE(SUM(CASE WHEN ${hoInOut.movementType} = 'IN' THEN ${hoInOut.qty} ELSE 0 END), 0)`,
                    totalOutQty: sql<string>`COALESCE(SUM(CASE WHEN ${hoInOut.movementType} = 'OUT' THEN ${hoInOut.qty} ELSE 0 END), 0)`,
                })
                .from(hoInOut)
                .innerJoin(hoItem, eq(hoItem.id, hoInOut.hoItemId))
                .leftJoin(inventoryItems, eq(inventoryItems.id, hoItem.itemCode))
                .leftJoin(users, eq(users.id, hoInOut.createdBy))
                .where(whereClause),
            baseSelect().limit(filters.limit).offset(offset),
        ]);

        const total = Number(summaryRow?.totalMovements ?? 0);
        return {
            data: rows.map(row => mapMovementRow(row)),
            summary: {
                totalInQty: roundQty(summaryRow?.totalInQty ?? 0),
                totalOutQty: roundQty(summaryRow?.totalOutQty ?? 0),
                totalMovements: total,
            },
            meta: {
                total,
                page: filters.page,
                limit: filters.limit,
                totalPages: Math.max(1, Math.ceil(total / filters.limit)),
            },
        };
    }

    async findPackagingLists(filters: HoPackagingListQueryDto): Promise<HoPackagingListResult> {
        const bounds = filters.date ? resolveIstDayBounds(filters.date) : undefined;
        const conditions: SQL[] = [];
        if (bounds) {
            conditions.push(gte(hoPackagingList.createdAt, bounds.start), lt(hoPackagingList.createdAt, bounds.end));
        }
        if (filters.direction) {
            conditions.push(eq(hoPackagingList.direction, filters.direction));
        }
        if (filters.warehouse) {
            conditions.push(eq(hoPackagingList.destinationWarehouse, filters.warehouse));
        }

        const search = filters.search?.trim();
        if (search) {
            const pattern = `%${search}%`;
            const lower = search.toLowerCase();
            const searchTerms: SQL[] = [
                ilike(hoPackagingList.plNumber, pattern),
                ilike(hoPackagingList.partyAddress, pattern),
                ilike(vendorOrganizations.name, pattern),
                ilike(projects.projectCode, pattern),
                ilike(projects.projectName, pattern),
                ilike(inventoryItems.itemCode, pattern),
                ilike(hoItem.itemDescription, pattern),
                ilike(users.name, pattern),
            ];
            if ("ho central wh".includes(lower) || "central ho warehouse".includes(lower)) {
                searchTerms.push(eq(hoPackagingList.destinationWarehouse, "HO"));
            }
            if ("ho project wh".includes(lower) || "project ho warehouse".includes(lower)) {
                searchTerms.push(eq(hoPackagingList.destinationWarehouse, "Project"));
            }
            const clause = or(...searchTerms);
            if (clause) conditions.push(clause);
        }

        const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

        const rows = await this.db
            .select({
                packagingListId: hoPackagingList.id,
                plNumber: hoPackagingList.plNumber,
                direction: hoPackagingList.direction,
                destinationWarehouse: hoPackagingList.destinationWarehouse,
                partyType: hoPackagingList.partyType,
                vendorId: hoPackagingList.vendorId,
                vendorName: vendorOrganizations.name,
                projectId: hoPackagingList.projectId,
                projectCode: projects.projectCode,
                projectName: projects.projectName,
                partyAddress: hoPackagingList.partyAddress,
                proofFileUrl: hoPackagingList.proofFileUrl,
                subtotalTaxable: hoPackagingList.subtotalTaxable,
                totalGst: hoPackagingList.totalGst,
                grandTotal: hoPackagingList.grandTotal,
                createdBy: hoPackagingList.createdBy,
                createdByName: users.name,
                createdAt: hoPackagingList.createdAt,
                lineId: hoInOut.id,
                hoItemId: hoInOut.hoItemId,
                itemCode: hoItem.itemCode,
                itemCodeLabel: inventoryItems.itemCode,
                itemName: inventoryItems.itemName,
                itemDescription: hoItem.itemDescription,
                uom: inventoryItems.unit,
                conversionUnit: inventoryItems.conversionUnit,
                unitOptions: itemTemplates.unitOptions,
                lineUnit: hoInOut.unit,
                hsnSac: hoInOut.hsnSac,
                qty: hoInOut.qty,
                rate: hoInOut.rate,
                gstPercent: hoInOut.gstPercent,
                taxableAmount: hoInOut.taxableAmount,
                gstAmount: hoInOut.gstAmount,
                totalAmount: hoInOut.totalAmount,
                price: hoInOut.price,
                make: hoInOut.make,
                model: hoInOut.model,
                remark: hoInOut.remark,
            })
            .from(hoPackagingList)
            .leftJoin(hoInOut, eq(hoInOut.packagingListId, hoPackagingList.id))
            .leftJoin(hoItem, eq(hoItem.id, hoInOut.hoItemId))
            .leftJoin(inventoryItems, eq(inventoryItems.id, hoItem.itemCode))
            .leftJoin(
                itemTemplates,
                and(eq(itemTemplates.category, inventoryItems.category), eq(itemTemplates.itemName, inventoryItems.itemName))
            )
            .leftJoin(vendorOrganizations, eq(vendorOrganizations.id, hoPackagingList.vendorId))
            .leftJoin(projects, eq(projects.id, hoPackagingList.projectId))
            .leftJoin(users, eq(users.id, hoPackagingList.createdBy))
            .where(whereClause)
            .orderBy(desc(hoPackagingList.createdAt), desc(hoPackagingList.id), asc(hoInOut.id));

        return groupPackagingLists(rows, filters.page, filters.limit);
    }

    async findById(id: number): Promise<HoItemRow> {
        const qtyAgg = this.qtyAggSubquery(this.db);
        const [row] = await this.db
            .select({
                id: hoItem.id,
                itemCode: hoItem.itemCode,
                itemCodeLabel: inventoryItems.itemCode,
                itemName: inventoryItems.itemName,
                itemDescription: hoItem.itemDescription,
                uom: sql<string | null>`COALESCE(${qtyAgg.latestUnit}, ${inventoryItems.unit})`,
                warehouse: hoItem.warehouse,
                projectId: hoItem.projectId,
                projectName: projects.projectName,
                projectCode: projects.projectCode,
                qty: sql<string>`COALESCE(${qtyAgg.qty}, 0)`,
                price: hoItem.price,
                createdBy: hoItem.createdBy,
                updatedBy: hoItem.updatedBy,
                createdAt: hoItem.createdAt,
                updatedAt: hoItem.updatedAt,
            })
            .from(hoItem)
            .leftJoin(inventoryItems, eq(inventoryItems.id, hoItem.itemCode))
            .leftJoin(projects, eq(projects.id, hoItem.projectId))
            .leftJoin(qtyAgg, eq(qtyAgg.hoItemId, hoItem.id))
            .where(eq(hoItem.id, id))
            .limit(1);

        if (!row) {
            throw new NotFoundException(`Item entry with ID ${id} not found`);
        }
        return this.mapRow(row);
    }

    async create(dto: CreateHoItemDto, userId: number | null = null): Promise<HoItemRow> {
        const itemMeta = await this.requireInventoryItem(dto.itemCode);

        let projectMeta: { id: number; projectName: string | null; projectCode: string | null } | null = null;
        let normalizedProjectId: number | null = null;

        if (dto.warehouse === "Project") {
            if (!dto.projectId) {
                throw new BadRequestException("Project is required when warehouse is Project");
            }
            projectMeta = await this.requireProject(dto.projectId);
            normalizedProjectId = projectMeta.id;
        }

        const formattedQty = formatDecimal(dto.qty);
        const formattedPrice = formatDecimal(dto.price);
        const trimmedDescription = dto.itemDescription.trim();
        const canonicalUnit = normalizeUom(itemMeta.unit);

        const created = await this.db.transaction(async tx => {
            const [insertedItem] = await tx
                .insert(hoItem)
                .values({
                    itemCode: itemMeta.id,
                    itemDescription: trimmedDescription,
                    warehouse: dto.warehouse,
                    projectId: normalizedProjectId,
                    price: formattedPrice,
                    createdBy: userId,
                    updatedBy: userId,
                })
                .returning();

            await tx.insert(hoInOut).values({
                hoItemId: insertedItem.id,
                movementType: "IN",
                qty: formattedQty,
                unit: canonicalUnit,
                price: formattedPrice,
                remark: "Initial item entry",
                createdBy: userId,
            });

            return insertedItem;
        });

        this.notifyHoInFireAndForget(
            [
                {
                    itemCodeLabel: itemMeta.itemCode,
                    itemDescription: trimmedDescription,
                    warehouse: dto.warehouse,
                    qty: dto.qty,
                    amount: dto.price,
                    updatedBalance: dto.qty,
                    remark: "Initial item entry",
                },
            ],
            userId
        );

        return this.mapRow({
            ...created,
            qty: formattedQty,
            itemCodeLabel: itemMeta.itemCode,
            itemName: itemMeta.itemName,
            uom: canonicalUnit,
            projectName: projectMeta?.projectName ?? null,
            projectCode: projectMeta?.projectCode ?? null,
        });
    }

    async update(id: number, dto: UpdateHoItemDto, userId: number | null = null): Promise<HoItemRow> {
        const existing = await this.findById(id);

        let itemMeta: { id: number; itemCode: string; itemName: string | null; unit: string | null } = {
            id: existing.itemCode,
            itemCode: existing.itemCodeLabel,
            itemName: existing.itemName,
            unit: existing.uom,
        };

        if (dto.itemCode !== undefined && dto.itemCode !== existing.itemCode) {
            itemMeta = await this.requireInventoryItem(dto.itemCode);
        }

        const nextWarehouse: HoWarehouse = dto.warehouse ?? existing.warehouse;
        let nextProjectId: number | null = null;
        let projectMeta: { id: number; projectName: string | null; projectCode: string | null } | null = null;

        if (nextWarehouse === "Project") {
            const candidateProjectId = dto.projectId !== undefined ? dto.projectId : existing.projectId;
            if (!candidateProjectId) {
                throw new BadRequestException("Project is required when warehouse is Project");
            }
            projectMeta = await this.requireProject(candidateProjectId);
            nextProjectId = projectMeta.id;
        }

        const nextPrice = dto.price !== undefined ? formatDecimal(dto.price) : formatDecimal(existing.price);
        const canonicalUnit = normalizeUom(itemMeta.unit);

        const { updated, freshQty } = await this.db.transaction(async tx => {
            const [lockedItem] = await tx.select({ id: hoItem.id }).from(hoItem).where(eq(hoItem.id, id)).for("update");
            if (!lockedItem) {
                throw new NotFoundException(`Item entry with ID ${id} not found`);
            }

            const [updatedRow] = await tx
                .update(hoItem)
                .set({
                    itemCode: itemMeta.id,
                    itemDescription: dto.itemDescription !== undefined ? dto.itemDescription.trim() : existing.itemDescription,
                    warehouse: nextWarehouse,
                    projectId: nextProjectId,
                    price: nextPrice,
                    updatedBy: userId,
                    updatedAt: new Date(),
                })
                .where(eq(hoItem.id, id))
                .returning();

            if (!updatedRow) {
                throw new NotFoundException(`Item entry with ID ${id} not found`);
            }

            const [balanceRow] = await tx
                .select({
                    hoItemId: hoInOut.hoItemId,
                    qty: sql<string>`COALESCE(SUM(CASE WHEN ${hoInOut.movementType} = 'IN' THEN ${hoInOut.qty} ELSE -${hoInOut.qty} END), 0)`,
                })
                .from(hoInOut)
                .where(inArray(hoInOut.hoItemId, [id]))
                .groupBy(hoInOut.hoItemId);

            const currentQty = balanceRow?.qty ?? existing.qty;
            let finalUnits = toHundredths(currentQty);

            if (dto.qty !== undefined) {
                const adjustment = computeStockAdjustment(currentQty, dto.qty);
                if (adjustment) {
                    await tx.insert(hoInOut).values({
                        hoItemId: id,
                        movementType: adjustment.movementType,
                        qty: adjustment.qty,
                        unit: canonicalUnit,
                        price: nextPrice,
                        remark: "Manual quantity adjustment",
                        createdBy: userId,
                    });
                    finalUnits = adjustment.finalUnits;
                }
            }

            return {
                updated: updatedRow,
                freshQty: formatHundredths(finalUnits),
            };
        });

        return this.mapRow({
            ...updated,
            qty: freshQty,
            itemCodeLabel: itemMeta.itemCode,
            itemName: itemMeta.itemName,
            uom: canonicalUnit,
            projectName: projectMeta?.projectName ?? null,
            projectCode: projectMeta?.projectCode ?? null,
        });
    }

    async recordInBatch(
        dto: CreateHoInBatchDto,
        userId: number | null = null
    ): Promise<{ count: number; hoItemIds: number[]; packagingListId: number; plNumber: string }> {
        const directHoIds = [...new Set(dto.items.map(item => item.hoItemId).filter((id): id is number => Boolean(id)))];
        const invIds = [...new Set(dto.items.map(item => item.inventoryItemId).filter((id): id is number => Boolean(id)))];

        const destinationWarehouse: HoWarehouse = dto.destinationWarehouse ?? "HO";
        const partyType = dto.partyType ?? "VENDOR";
        const projectIdForHoItem = destinationWarehouse === "Project" ? (dto.projectId ?? null) : null;

        if (destinationWarehouse === "Project" && !projectIdForHoItem) {
            throw new BadRequestException("Project is required when destination warehouse is HO Project WH");
        }

        const touchedHoIds: number[] = [];
        const notificationItems: HoWarehouseInItemData[] = [];
        const batchProof = dto.proof?.trim() || null;

        const { packagingListId, plNumber } = await this.db.transaction(async tx => {
            const directHoMeta = new Map<number, { itemCodeLabel: string; itemDescription: string; warehouse: HoWarehouse; unit: string | null }>();
            if (directHoIds.length > 0) {
                const existingRows = await tx
                    .select({
                        id: hoItem.id,
                        itemCode: hoItem.itemCode,
                        itemCodeLabel: inventoryItems.itemCode,
                        itemDescription: hoItem.itemDescription,
                        warehouse: hoItem.warehouse,
                        unit: inventoryItems.unit,
                    })
                    .from(hoItem)
                    .leftJoin(inventoryItems, eq(inventoryItems.id, hoItem.itemCode))
                    .where(inArray(hoItem.id, directHoIds));

                for (const row of existingRows) {
                    directHoMeta.set(Number(row.id), {
                        itemCodeLabel: row.itemCodeLabel ?? String(row.itemCode),
                        itemDescription: row.itemDescription,
                        warehouse: row.warehouse === "Project" ? "Project" : "HO",
                        unit: normalizeUom(row.unit),
                    });
                }
                const missingId = directHoIds.find(id => !directHoMeta.has(id));
                if (missingId !== undefined) {
                    throw new NotFoundException(`Item entry with ID ${missingId} not found`);
                }
            }

            const hoByInventoryId = new Map<number, number>();
            const invMetaMap = new Map<number, { itemCodeLabel: string; itemName: string; unit: string | null }>();
            if (invIds.length > 0) {
                const invRows = await tx
                    .select({
                        id: inventoryItems.id,
                        itemCode: inventoryItems.itemCode,
                        itemName: inventoryItems.itemName,
                        unit: inventoryItems.unit,
                    })
                    .from(inventoryItems)
                    .where(and(inArray(inventoryItems.id, invIds), isNull(inventoryItems.deletedAt)));

                const invMap = new Map(invRows.map(row => [Number(row.id), row]));
                const missingInv = invIds.find(id => !invMap.has(id));
                if (missingInv !== undefined) {
                    throw new BadRequestException(`Item Master entry with ID ${missingInv} does not exist`);
                }
                for (const row of invRows) {
                    invMetaMap.set(Number(row.id), {
                        itemCodeLabel: row.itemCode ?? String(row.id),
                        itemName: row.itemName,
                        unit: normalizeUom(row.unit),
                    });
                }

                const existingConditions: SQL[] = [inArray(hoItem.itemCode, invIds), eq(hoItem.warehouse, destinationWarehouse)];
                if (destinationWarehouse === "Project" && projectIdForHoItem !== null) {
                    existingConditions.push(eq(hoItem.projectId, projectIdForHoItem));
                } else if (destinationWarehouse === "HO") {
                    existingConditions.push(isNull(hoItem.projectId));
                }

                const existingHoForInv = await tx
                    .select({ id: hoItem.id, itemCode: hoItem.itemCode })
                    .from(hoItem)
                    .where(and(...existingConditions))
                    .orderBy(asc(hoItem.id));

                for (const row of existingHoForInv) {
                    const invId = Number(row.itemCode);
                    if (!hoByInventoryId.has(invId)) {
                        hoByInventoryId.set(invId, Number(row.id));
                    }
                }

                const missingHoInvIds = invIds.filter(id => !hoByInventoryId.has(id));
                if (missingHoInvIds.length > 0) {
                    const priceByInvId = new Map<number, number>();
                    const descByInvId = new Map<number, string>();
                    for (const item of dto.items) {
                        if (item.inventoryItemId) {
                            if (!priceByInvId.has(item.inventoryItemId)) {
                                priceByInvId.set(item.inventoryItemId, item.rate ?? item.amount ?? 0);
                            }
                            if (item.description?.trim() && !descByInvId.has(item.inventoryItemId)) {
                                descByInvId.set(item.inventoryItemId, item.description.trim());
                            }
                        }
                    }

                    const insertedHoRows = await tx
                        .insert(hoItem)
                        .values(
                            missingHoInvIds.map(invId => ({
                                itemCode: invId,
                                itemDescription: descByInvId.get(invId) ?? invMap.get(invId)!.itemName,
                                warehouse: destinationWarehouse,
                                projectId: projectIdForHoItem,
                                price: formatDecimal(priceByInvId.get(invId) ?? 0),
                                createdBy: userId,
                                updatedBy: userId,
                            }))
                        )
                        .returning({ id: hoItem.id, itemCode: hoItem.itemCode });

                    for (const row of insertedHoRows) {
                        hoByInventoryId.set(Number(row.itemCode), Number(row.id));
                    }
                }
            }

            let subtotalTaxableCents = 0;
            let totalGstCents = 0;
            let grandTotalCents = 0;

            const computedLines = dto.items.map(item => {
                const resolvedHoItemId = item.hoItemId ?? hoByInventoryId.get(item.inventoryItemId!)!;
                touchedHoIds.push(resolvedHoItemId);

                const gstPercent = item.gstPercent ?? 0;
                const hasRate = item.rate !== undefined && item.rate !== null;
                const rate = hasRate ? item.rate! : item.qty > 0 ? (item.amount ?? 0) / item.qty : 0;
                const pricing = hasRate
                    ? computeLinePricing(item.qty, rate, gstPercent)
                    : {
                          taxableCents: toHundredths(item.amount ?? 0),
                          gstCents: 0,
                          totalCents: toHundredths(item.amount ?? 0),
                          taxable: formatDecimal(item.amount ?? 0),
                          gst: "0.00",
                          total: formatDecimal(item.amount ?? 0),
                      };

                subtotalTaxableCents += pricing.taxableCents;
                totalGstCents += pricing.gstCents;
                grandTotalCents += pricing.totalCents;

                const directMeta = item.hoItemId ? directHoMeta.get(item.hoItemId) : undefined;
                const invMeta = item.inventoryItemId ? invMetaMap.get(item.inventoryItemId) : undefined;
                const explicitUnit = normalizeUom(item.unit);
                const fallbackRawUnit = directMeta?.unit ?? invMeta?.unit ?? null;
                if (explicitUnit && explicitUnit.includes(",")) {
                    throw new BadRequestException("Select a single unit instead of a comma-separated list");
                }
                const resolvedUnit = explicitUnit ?? (fallbackRawUnit && !fallbackRawUnit.includes(",") ? fallbackRawUnit : null);

                notificationItems.push({
                    itemCodeLabel: directMeta?.itemCodeLabel ?? invMeta?.itemCodeLabel ?? String(resolvedHoItemId),
                    itemDescription: item.description?.trim() || directMeta?.itemDescription || invMeta?.itemName || "Warehouse Item",
                    warehouse: directMeta?.warehouse ?? destinationWarehouse,
                    qty: item.qty,
                    amount: fromHundredths(pricing.totalCents),
                    make: item.make?.trim() || null,
                    model: item.model?.trim() || null,
                    remark: item.remark?.trim() || null,
                });

                return {
                    hoItemId: resolvedHoItemId,
                    movementType: "IN" as const,
                    qty: formatDecimal(item.qty),
                    price: pricing.total,
                    hsnSac: item.hsnSac?.trim() || null,
                    unit: resolvedUnit,
                    rate: formatDecimal(rate),
                    gstPercent: formatDecimal(gstPercent),
                    taxableAmount: pricing.taxable,
                    gstAmount: pricing.gst,
                    totalAmount: pricing.total,
                    make: item.make?.trim() || null,
                    model: item.model?.trim() || null,
                    proof: item.proof?.trim() || batchProof,
                    remark: item.remark?.trim() || null,
                    createdBy: userId,
                };
            });

            const nextPlNumber = await this.generateNextPlNumber(tx, "IN");
            const [plRow] = await tx
                .insert(hoPackagingList)
                .values({
                    plNumber: nextPlNumber,
                    direction: "IN",
                    destinationWarehouse,
                    partyType,
                    vendorId: partyType === "VENDOR" ? (dto.vendorId ?? null) : null,
                    projectId: partyType === "OLD_STOCK" ? null : (dto.projectId ?? null),
                    partyAddress: dto.partyAddress?.trim() || null,
                    proofFileUrl: batchProof,
                    subtotalTaxable: formatHundredths(subtotalTaxableCents),
                    totalGst: formatHundredths(totalGstCents),
                    grandTotal: formatHundredths(grandTotalCents),
                    createdBy: userId,
                })
                .returning();

            await tx.insert(hoInOut).values(computedLines.map(line => ({ ...line, packagingListId: plRow.id })));

            const uniqueTouchedIds = [...new Set(touchedHoIds)];
            if (uniqueTouchedIds.length > 0) {
                await tx
                    .update(hoItem)
                    .set({ updatedBy: userId, updatedAt: new Date() })
                    .where(inArray(hoItem.id, uniqueTouchedIds));
            }

            return { packagingListId: plRow.id, plNumber: plRow.plNumber };
        });

        const partyLabel = partyType === "OLD_STOCK" ? "Old Stock" : null;
        this.notifyHoInFireAndForget(notificationItems, userId, plNumber, partyLabel);

        return { count: dto.items.length, hoItemIds: [...new Set(touchedHoIds)], packagingListId, plNumber };
    }

    async recordOutBatch(
        dto: CreateHoOutBatchDto,
        userId: number | null = null
    ): Promise<{ count: number; hoItemIds: number[]; packagingListId: number; plNumber: string }> {
        const uniqueIds = [...new Set(dto.items.map(item => item.hoItemId))].sort((a, b) => a - b);

        const { packagingListId, plNumber } = await this.db.transaction(async tx => {
            const lockedRows = await tx
                .select({
                    id: hoItem.id,
                    itemCode: hoItem.itemCode,
                    itemDescription: hoItem.itemDescription,
                    price: hoItem.price,
                })
                .from(hoItem)
                .where(inArray(hoItem.id, uniqueIds))
                .orderBy(asc(hoItem.id))
                .for("update");

            const rowMap = new Map(lockedRows.map(row => [Number(row.id), row]));
            const missingId = uniqueIds.find(id => !rowMap.has(id));
            if (missingId !== undefined) {
                throw new NotFoundException(`Item entry with ID ${missingId} not found`);
            }

            const qtyRows = await tx
                .select({
                    hoItemId: hoInOut.hoItemId,
                    qty: sql<string>`COALESCE(SUM(CASE WHEN ${hoInOut.movementType} = 'IN' THEN ${hoInOut.qty} ELSE -${hoInOut.qty} END), 0)`,
                })
                .from(hoInOut)
                .where(inArray(hoInOut.hoItemId, uniqueIds))
                .groupBy(hoInOut.hoItemId);

            const availableUnitsByItem = new Map(qtyRows.map(row => [Number(row.hoItemId), toHundredths(row.qty)]));

            assertSufficientStock(dto.items, rowMap, availableUnitsByItem);

            // Resolve canonical units from inventory_items only if any line omitted unit
            const unitByItemCode = new Map<number, string | null>();
            const needsUnitFallback = dto.items.some(item => !normalizeUom(item.unit));
            if (needsUnitFallback) {
                const itemCodes = [...new Set(lockedRows.map(r => Number(r.itemCode)).filter(Boolean))];
                if (itemCodes.length > 0) {
                    const invUnits = await tx
                        .select({ id: inventoryItems.id, unit: inventoryItems.unit })
                        .from(inventoryItems)
                        .where(inArray(inventoryItems.id, itemCodes));
                    for (const u of invUnits) {
                        unitByItemCode.set(Number(u.id), normalizeUom(u.unit));
                    }
                }
            }

            let subtotalTaxableCents = 0;
            let totalGstCents = 0;
            let grandTotalCents = 0;

            const computedLines = dto.items.map(item => {
                const row = rowMap.get(item.hoItemId)!;
                const gstPercent = item.gstPercent ?? 0;
                const hasRate = item.rate !== undefined && item.rate !== null;
                const fallbackPrice = item.amount !== undefined ? item.amount : Number(row.price);
                const rate = hasRate ? item.rate! : item.qty > 0 ? fallbackPrice / item.qty : 0;
                const pricing = hasRate
                    ? computeLinePricing(item.qty, rate, gstPercent)
                    : {
                          taxableCents: toHundredths(fallbackPrice),
                          gstCents: 0,
                          totalCents: toHundredths(fallbackPrice),
                          taxable: formatDecimal(fallbackPrice),
                          gst: "0.00",
                          total: formatDecimal(fallbackPrice),
                      };

                subtotalTaxableCents += pricing.taxableCents;
                totalGstCents += pricing.gstCents;
                grandTotalCents += pricing.totalCents;

                const resolvedUnit = normalizeUom(item.unit) ?? unitByItemCode.get(Number(row.itemCode)) ?? null;

                return {
                    hoItemId: item.hoItemId,
                    movementType: "OUT" as const,
                    qty: formatDecimal(item.qty),
                    price: pricing.total,
                    hsnSac: item.hsnSac?.trim() || null,
                    unit: resolvedUnit,
                    rate: formatDecimal(rate),
                    gstPercent: formatDecimal(gstPercent),
                    taxableAmount: pricing.taxable,
                    gstAmount: pricing.gst,
                    totalAmount: pricing.total,
                    make: item.make?.trim() || null,
                    model: item.model?.trim() || null,
                    remark: item.remark?.trim() || null,
                    createdBy: userId,
                };
            });

            const nextPlNumber = await this.generateNextPlNumber(tx, "OUT");
            const [plRow] = await tx
                .insert(hoPackagingList)
                .values({
                    plNumber: nextPlNumber,
                    direction: "OUT",
                    destinationWarehouse: null,
                    partyType: "PROJECT",
                    vendorId: null,
                    projectId: dto.projectId ?? null,
                    partyAddress: dto.partyAddress?.trim() || null,
                    proofFileUrl: null,
                    subtotalTaxable: formatHundredths(subtotalTaxableCents),
                    totalGst: formatHundredths(totalGstCents),
                    grandTotal: formatHundredths(grandTotalCents),
                    createdBy: userId,
                })
                .returning();

            await tx.insert(hoInOut).values(computedLines.map(line => ({ ...line, packagingListId: plRow.id })));

            await tx
                .update(hoItem)
                .set({ updatedBy: userId, updatedAt: new Date() })
                .where(inArray(hoItem.id, uniqueIds));

            return { packagingListId: plRow.id, plNumber: plRow.plNumber };
        });

        return { count: dto.items.length, hoItemIds: uniqueIds, packagingListId, plNumber };
    }

    async updatePackagingListItem(
        plId: number,
        movementId: number,
        dto: UpdatePackagingListItemDto,
        userId: number | null = null
    ): Promise<{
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
        batchTotals: { subtotalTaxable: number; totalGst: number; grandTotal: number };
    }> {
        return this.db.transaction(async tx => {
            const [existing] = await tx
                .select({
                    id: hoInOut.id,
                    hoItemId: hoInOut.hoItemId,
                    packagingListId: hoInOut.packagingListId,
                    movementType: hoInOut.movementType,
                    qty: hoInOut.qty,
                    unit: hoInOut.unit,
                    rate: hoInOut.rate,
                    gstPercent: hoInOut.gstPercent,
                    make: hoInOut.make,
                    model: hoInOut.model,
                })
                .from(hoInOut)
                .where(and(eq(hoInOut.id, movementId), eq(hoInOut.packagingListId, plId)))
                .limit(1);

            if (!existing) {
                throw new NotFoundException(`Movement #${movementId} not found in Packaging List #${plId}`);
            }

            const [lockedItem] = await tx
                .select({
                    id: hoItem.id,
                    itemDescription: hoItem.itemDescription,
                })
                .from(hoItem)
                .where(eq(hoItem.id, existing.hoItemId))
                .for("update");

            if (!lockedItem) {
                throw new NotFoundException(`Item entry with ID ${existing.hoItemId} not found`);
            }

            if (dto.unit !== undefined && dto.unit !== null && dto.unit.includes(",")) {
                throw new BadRequestException("Please select a single unit instead of a comma-separated list");
            }

            const oldQtyUnits = toHundredths(existing.qty);
            const newQty = dto.qty !== undefined ? dto.qty : fromHundredths(oldQtyUnits);
            const newQtyUnits = toHundredths(newQty);
            if (newQtyUnits <= 0) {
                throw new BadRequestException("Quantity must be greater than 0");
            }

            const deltaUnits =
                existing.movementType === "IN" ? newQtyUnits - oldQtyUnits : oldQtyUnits - newQtyUnits;

            if (deltaUnits < 0) {
                const [balRow] = await tx
                    .select({
                        qty: sql<string>`COALESCE(SUM(CASE WHEN ${hoInOut.movementType} = 'IN' THEN ${hoInOut.qty} ELSE -${hoInOut.qty} END), 0)`,
                    })
                    .from(hoInOut)
                    .where(eq(hoInOut.hoItemId, existing.hoItemId));
                const currentUnits = toHundredths(balRow?.qty ?? 0);
                if (currentUnits + deltaUnits < 0) {
                    throw new BadRequestException(
                        `Insufficient stock for "${lockedItem.itemDescription}" to apply this change (current balance: ${fromHundredths(currentUnits)}, change: ${fromHundredths(deltaUnits)})`
                    );
                }
            }

            const newRate = dto.rate !== undefined ? dto.rate : Number(existing.rate ?? 0);
            const gstPercent = Number(existing.gstPercent ?? 0);
            const pricing = computeLinePricing(fromHundredths(newQtyUnits), newRate, gstPercent);
            const newUnit = dto.unit !== undefined ? normalizeUom(dto.unit) : normalizeUom(existing.unit);
            const newMake = dto.make !== undefined ? dto.make?.trim() || null : (existing.make ?? null);
            const newModel = dto.model !== undefined ? dto.model?.trim() || null : (existing.model ?? null);

            await tx
                .update(hoInOut)
                .set({
                    qty: formatHundredths(newQtyUnits),
                    unit: newUnit,
                    rate: formatDecimal(newRate),
                    taxableAmount: pricing.taxable,
                    gstAmount: pricing.gst,
                    totalAmount: pricing.total,
                    price: pricing.total,
                    make: newMake,
                    model: newModel,
                })
                .where(eq(hoInOut.id, movementId));

            const [totalsRow] = await tx
                .select({
                    subtotalTaxable: sql<string>`COALESCE(SUM(${hoInOut.taxableAmount}), 0)`,
                    totalGst: sql<string>`COALESCE(SUM(${hoInOut.gstAmount}), 0)`,
                    grandTotal: sql<string>`COALESCE(SUM(${hoInOut.totalAmount}), 0)`,
                })
                .from(hoInOut)
                .where(eq(hoInOut.packagingListId, plId));

            const subtotalTaxable = roundQty(totalsRow?.subtotalTaxable ?? 0);
            const totalGst = roundQty(totalsRow?.totalGst ?? 0);
            const grandTotal = roundQty(totalsRow?.grandTotal ?? 0);

            await tx
                .update(hoPackagingList)
                .set({
                    subtotalTaxable: formatDecimal(subtotalTaxable),
                    totalGst: formatDecimal(totalGst),
                    grandTotal: formatDecimal(grandTotal),
                })
                .where(eq(hoPackagingList.id, plId));

            await tx
                .update(hoItem)
                .set({ updatedBy: userId, updatedAt: new Date() })
                .where(eq(hoItem.id, existing.hoItemId));

            return {
                id: movementId,
                hoItemId: Number(existing.hoItemId),
                qty: fromHundredths(newQtyUnits),
                unit: newUnit,
                rate: roundQty(newRate),
                gstPercent,
                taxableAmount: fromHundredths(pricing.taxableCents),
                gstAmount: fromHundredths(pricing.gstCents),
                totalAmount: fromHundredths(pricing.totalCents),
                make: newMake,
                model: newModel,
                batchTotals: { subtotalTaxable, totalGst, grandTotal },
            };
        });
    }

    async deletePackagingListItem(
        plId: number,
        movementId: number,
        userId: number | null = null
    ): Promise<{
        deleted: true;
        batchDeleted: boolean;
        subtotalTaxable: number;
        totalGst: number;
        grandTotal: number;
    }> {
        return this.db.transaction(async tx => {
            const [existing] = await tx
                .select({
                    id: hoInOut.id,
                    hoItemId: hoInOut.hoItemId,
                    packagingListId: hoInOut.packagingListId,
                    movementType: hoInOut.movementType,
                    qty: hoInOut.qty,
                })
                .from(hoInOut)
                .where(and(eq(hoInOut.id, movementId), eq(hoInOut.packagingListId, plId)))
                .limit(1);

            if (!existing) {
                throw new NotFoundException(`Movement #${movementId} not found in Packaging List #${plId}`);
            }

            const [lockedItem] = await tx
                .select({
                    id: hoItem.id,
                    itemDescription: hoItem.itemDescription,
                })
                .from(hoItem)
                .where(eq(hoItem.id, existing.hoItemId))
                .for("update");

            if (lockedItem && existing.movementType === "IN") {
                const [balRow] = await tx
                    .select({
                        qty: sql<string>`COALESCE(SUM(CASE WHEN ${hoInOut.movementType} = 'IN' THEN ${hoInOut.qty} ELSE -${hoInOut.qty} END), 0)`,
                    })
                    .from(hoInOut)
                    .where(eq(hoInOut.hoItemId, existing.hoItemId));
                const currentUnits = toHundredths(balRow?.qty ?? 0);
                const removeUnits = toHundredths(existing.qty);
                if (currentUnits - removeUnits < 0) {
                    throw new BadRequestException(
                        `Cannot remove this IN item for "${lockedItem.itemDescription}" because stock has already been issued OUT (current balance: ${fromHundredths(currentUnits)}, removing: ${fromHundredths(removeUnits)})`
                    );
                }
            }

            await tx.delete(hoInOut).where(eq(hoInOut.id, movementId));

            const [totalsRow] = await tx
                .select({
                    remainingCount: sql<string>`COUNT(*)`,
                    subtotalTaxable: sql<string>`COALESCE(SUM(${hoInOut.taxableAmount}), 0)`,
                    totalGst: sql<string>`COALESCE(SUM(${hoInOut.gstAmount}), 0)`,
                    grandTotal: sql<string>`COALESCE(SUM(${hoInOut.totalAmount}), 0)`,
                })
                .from(hoInOut)
                .where(eq(hoInOut.packagingListId, plId));

            const remainingCount = Number(totalsRow?.remainingCount ?? 0);

            if (lockedItem) {
                await tx
                    .update(hoItem)
                    .set({ updatedBy: userId, updatedAt: new Date() })
                    .where(eq(hoItem.id, existing.hoItemId));
            }

            if (remainingCount === 0) {
                await tx.delete(hoPackagingList).where(eq(hoPackagingList.id, plId));
                return { deleted: true, batchDeleted: true, subtotalTaxable: 0, totalGst: 0, grandTotal: 0 };
            }

            const subtotalTaxable = roundQty(totalsRow?.subtotalTaxable ?? 0);
            const totalGst = roundQty(totalsRow?.totalGst ?? 0);
            const grandTotal = roundQty(totalsRow?.grandTotal ?? 0);

            await tx
                .update(hoPackagingList)
                .set({
                    subtotalTaxable: formatDecimal(subtotalTaxable),
                    totalGst: formatDecimal(totalGst),
                    grandTotal: formatDecimal(grandTotal),
                })
                .where(eq(hoPackagingList.id, plId));

            return { deleted: true, batchDeleted: false, subtotalTaxable, totalGst, grandTotal };
        });
    }

    async generatePackagingListPdf(plId: number): Promise<{ buffer: Buffer; plNumber: string }> {
        const rows = await this.db
            .select({
                packagingListId: hoPackagingList.id,
                plNumber: hoPackagingList.plNumber,
                direction: hoPackagingList.direction,
                destinationWarehouse: hoPackagingList.destinationWarehouse,
                partyType: hoPackagingList.partyType,
                vendorId: hoPackagingList.vendorId,
                vendorName: vendorOrganizations.name,
                projectId: hoPackagingList.projectId,
                projectCode: projects.projectCode,
                projectName: projects.projectName,
                partyAddress: hoPackagingList.partyAddress,
                proofFileUrl: hoPackagingList.proofFileUrl,
                subtotalTaxable: hoPackagingList.subtotalTaxable,
                totalGst: hoPackagingList.totalGst,
                grandTotal: hoPackagingList.grandTotal,
                createdBy: hoPackagingList.createdBy,
                createdByName: users.name,
                createdAt: hoPackagingList.createdAt,
                lineId: hoInOut.id,
                hoItemId: hoInOut.hoItemId,
                itemCode: hoItem.itemCode,
                itemCodeLabel: inventoryItems.itemCode,
                itemName: inventoryItems.itemName,
                itemDescription: hoItem.itemDescription,
                uom: inventoryItems.unit,
                conversionUnit: inventoryItems.conversionUnit,
                unitOptions: itemTemplates.unitOptions,
                lineUnit: hoInOut.unit,
                hsnSac: hoInOut.hsnSac,
                qty: hoInOut.qty,
                rate: hoInOut.rate,
                gstPercent: hoInOut.gstPercent,
                taxableAmount: hoInOut.taxableAmount,
                gstAmount: hoInOut.gstAmount,
                totalAmount: hoInOut.totalAmount,
                price: hoInOut.price,
                make: hoInOut.make,
                model: hoInOut.model,
                remark: hoInOut.remark,
            })
            .from(hoPackagingList)
            .leftJoin(hoInOut, eq(hoInOut.packagingListId, hoPackagingList.id))
            .leftJoin(hoItem, eq(hoItem.id, hoInOut.hoItemId))
            .leftJoin(inventoryItems, eq(inventoryItems.id, hoItem.itemCode))
            .leftJoin(
                itemTemplates,
                and(eq(itemTemplates.category, inventoryItems.category), eq(itemTemplates.itemName, inventoryItems.itemName))
            )
            .leftJoin(vendorOrganizations, eq(vendorOrganizations.id, hoPackagingList.vendorId))
            .leftJoin(projects, eq(projects.id, hoPackagingList.projectId))
            .leftJoin(users, eq(users.id, hoPackagingList.createdBy))
            .where(eq(hoPackagingList.id, plId))
            .orderBy(asc(hoInOut.id));

        if (rows.length === 0) {
            throw new NotFoundException(`Packaging List #${plId} not found`);
        }

        const grouped = groupPackagingLists(rows, 1, 1);
        const batch = grouped.data[0];
        if (!batch) {
            throw new NotFoundException(`Packaging List #${plId} not found`);
        }

        const isOut = batch.direction === "OUT";
        const warehouseLabel =
            batch.destinationWarehouse === "Project"
                ? "HO Project WH"
                : batch.destinationWarehouse === "HO"
                  ? "HO Central WH"
                  : "-";
        const proofFileName = batch.proofFileUrl
            ? batch.proofFileUrl.split("?")[0].split(/[\\/]/).filter(Boolean).pop() ?? null
            : null;
        const dateTimeIst = `${new Date(batch.createdAt).toLocaleString("en-IN", {
            timeZone: "Asia/Kolkata",
            day: "2-digit",
            month: "short",
            year: "numeric",
            hour: "2-digit",
            minute: "2-digit",
            hour12: true,
        })} IST`;

        const pdfData = {
            pl_number: batch.plNumber || "-",
            direction_label: isOut ? "STOCK OUT" : "STOCK IN",
            date_time_ist: dateTimeIst,
            warehouse_label: warehouseLabel,
            added_by: batch.createdByName?.trim() || "-",
            party_heading: isOut ? "To" : "From",
            party_name: batch.partyType === "OLD_STOCK" ? "Old Stock" : batch.partyLabel?.trim() || "-",
            proof_file_name: proofFileName,
            items: (batch.items ?? []).map(item => ({
                item_code: item.itemCodeLabel?.trim() || "-",
                item_name:
                    item.itemName?.trim() ||
                    (item.itemDescription && item.itemDescription !== "—" ? item.itemDescription.trim() : "") ||
                    "-",
                make_model: [item.make?.trim(), item.model?.trim()].filter(Boolean).join(" / ") || "-",
                qty: item.qty,
                unit: item.unit?.trim() || "-",
                rate: item.rate ?? 0,
                total: item.totalAmount ?? 0,
            })),
            grand_total: batch.grandTotal ?? 0,
            grand_total_in_words: this.pdfGenerator.grandTotalInWords(batch.grandTotal ?? 0),
        };

        const buffer = await this.pdfGenerator.generatePdfBuffer("packagingList", pdfData);
        return { buffer, plNumber: batch.plNumber || `PL-${plId}` };
    }

    async remove(id: number): Promise<void> {
        await this.db.transaction(async tx => {
            const [deleted] = await tx.delete(hoItem).where(eq(hoItem.id, id)).returning({ id: hoItem.id });
            if (!deleted) {
                throw new NotFoundException(`Item entry with ID ${id} not found`);
            }
        });
    }
}
