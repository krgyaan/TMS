import { Injectable } from "@nestjs/common";
import { sql, type SQL } from "drizzle-orm";
import type { HoMovementType, HoPartyType, HoWarehouse } from "./dto/ho-items.dto";
import { HoStockCalculator } from "./ho-stock-calculator";

export interface RawPackagingListJoinedRow {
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
    itemDescription: string | null;
    uom: string | null;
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

export interface HoPackagingListLineItem {
    id: number;
    hoItemId: number;
    itemCode: number;
    itemCodeLabel: string;
    itemDescription: string;
    hsnSac: string | null;
    qty: number;
    unit: string | null;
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

export interface RawMovementRow {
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
    warehouse: string;
    make: string | null;
    model: string | null;
    proof: string | null;
    remark: string | null;
    createdBy: number | null;
    createdByName: string | null;
    createdAt: Date;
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

/**
 * Pure domain service for IST calendar day boundaries and item-wise
 * aggregation of HO Warehouse movements.
 */
@Injectable()
export class HoMovementsAggregator {
    constructor(private readonly calculator: HoStockCalculator) {}

    resolveIstDayBounds(date?: string): { start: Date | SQL; end: Date | SQL } {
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

    mapMovementRow(row: RawMovementRow): HoTodayMovementRow {
        return {
            id: Number(row.id),
            hoItemId: Number(row.hoItemId),
            type: row.type === "OUT" ? "OUT" : "IN",
            qty: this.calculator.roundQty(row.qty),
            price: Number(row.price),
            itemCode: Number(row.itemCode),
            itemCodeLabel: row.itemCodeLabel ?? String(row.itemCode),
            itemName: row.itemName ?? null,
            itemDescription: row.itemDescription,
            uom: row.uom ?? null,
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

    groupByItem(allRows: ReadonlyArray<RawMovementRow>, page: number, limit: number): HoTodayMovementsResult {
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
            const movement = this.mapMovementRow(row);
            const qtyUnits = this.calculator.toUnits(row.qty);
            const amountCents = this.calculator.toUnits(row.price);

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
                totalInQty: this.calculator.fromUnits(g.inUnits),
                totalOutQty: this.calculator.fromUnits(g.outUnits),
                netQty: this.calculator.fromUnits(g.inUnits - g.outUnits),
                totalInAmount: this.calculator.fromUnits(g.inAmountCents),
                totalOutAmount: this.calculator.fromUnits(g.outAmountCents),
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
                totalInQty: this.calculator.fromUnits(totalInUnits),
                totalOutQty: this.calculator.fromUnits(totalOutUnits),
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

    groupPackagingLists(rows: ReadonlyArray<RawPackagingListJoinedRow>, page: number, limit: number): HoPackagingListResult {
        const offset = (page - 1) * limit;
        const batchMap = new Map<number, HoPackagingListBatchRow>();
        let totalInUnits = 0;
        let totalOutUnits = 0;
        let grandTotalCents = 0;

        for (const row of rows) {
            const batchId = Number(row.packagingListId);
            let batch = batchMap.get(batchId);
            if (!batch) {
                const partyType: HoPartyType = row.partyType === "PROJECT" ? "PROJECT" : "VENDOR";
                const partyLabel =
                    partyType === "VENDOR"
                        ? row.vendorName?.trim() || "Vendor"
                        : [row.projectCode, row.projectName].filter(Boolean).join(" — ") || "Project";

                batch = {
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
                    subtotalTaxable: this.calculator.roundQty(row.subtotalTaxable),
                    totalGst: this.calculator.roundQty(row.totalGst),
                    grandTotal: this.calculator.roundQty(row.grandTotal),
                    itemCount: 0,
                    totalQty: 0,
                    createdBy: row.createdBy !== null ? Number(row.createdBy) : null,
                    createdByName: row.createdByName ?? null,
                    createdAt: row.createdAt,
                    items: [],
                };
                batchMap.set(batchId, batch);
                grandTotalCents += this.calculator.toUnits(row.grandTotal);
            }

            if (row.lineId !== null && row.hoItemId !== null && row.qty !== null) {
                const qtyUnits = this.calculator.toUnits(row.qty);
                if (batch.direction === "IN") {
                    totalInUnits += qtyUnits;
                } else {
                    totalOutUnits += qtyUnits;
                }
                const qty = this.calculator.fromUnits(qtyUnits);
                const rate = row.rate !== null ? Number(row.rate) : Number(row.price ?? 0);
                const gstPercent = row.gstPercent !== null ? Number(row.gstPercent) : 0;
                const taxableAmount = row.taxableAmount !== null ? Number(row.taxableAmount) : qty * rate;
                const gstAmount = row.gstAmount !== null ? Number(row.gstAmount) : 0;
                const totalAmount = row.totalAmount !== null ? Number(row.totalAmount) : Number(row.price ?? taxableAmount + gstAmount);

                batch.items.push({
                    id: Number(row.lineId),
                    hoItemId: Number(row.hoItemId),
                    itemCode: Number(row.itemCode ?? 0),
                    itemCodeLabel: row.itemCodeLabel ?? String(row.itemCode ?? ""),
                    itemDescription: row.itemDescription ?? "—",
                    hsnSac: row.hsnSac ?? null,
                    qty,
                    unit: row.lineUnit ?? row.uom ?? null,
                    rate,
                    gstPercent,
                    taxableAmount,
                    gstAmount,
                    totalAmount,
                    make: row.make ?? null,
                    model: row.model ?? null,
                    remark: row.remark ?? null,
                });
                batch.itemCount = batch.items.length;
                batch.totalQty = this.calculator.roundQty(batch.totalQty + qty);
            }
        }

        const allBatches = [...batchMap.values()];
        const total = allBatches.length;

        return {
            data: allBatches.slice(offset, offset + limit),
            summary: {
                totalBatches: total,
                totalInQty: this.calculator.fromUnits(totalInUnits),
                totalOutQty: this.calculator.fromUnits(totalOutUnits),
                grandTotal: this.calculator.fromUnits(grandTotalCents),
            },
            meta: {
                total,
                page,
                limit,
                totalPages: Math.max(1, Math.ceil(total / limit)),
            },
        };
    }
}
