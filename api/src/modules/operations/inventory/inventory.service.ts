import { Inject, Injectable } from "@nestjs/common";
import type { DbInstance } from "@/db";
import { DRIZZLE } from "@/db/database.module";
import { hoInOut, hoItem } from "@/db/schemas/shared/ho-item.schema";
import type { WarehouseType } from "./inventory.warehouses";
import { users } from "@/db/schemas";
import { and, countDistinct, desc, eq, ilike, or, sql, type SQL } from "drizzle-orm";
import { projects } from "@/db/schemas/master/projects.schema";
import { purchaseOrders } from "@/db/schemas/operations/purchase-orders.schema";
import { inventoryItems } from "@/db/schemas/accounts/inventory-items.schema";
import { vendorWorkOrders } from "@/db/schemas/operations/vendor-work-orders.schema";
import { WINSTON_MODULE_PROVIDER } from "nest-winston";
import { Logger } from "winston";

export type MovementType = "po_approval" | "transfer_in" | "transfer_out" | "sale_bill" | "dc_transfer" | "stock_voucher";
export type InventoryWarehouseFilter = "all" | WarehouseType | "ho_depot";

@Injectable()
export class InventoryService {
    constructor(
        @Inject(DRIZZLE) private readonly db: DbInstance,
        @Inject(WINSTON_MODULE_PROVIDER) private readonly logger: Logger
    ) {}

    private qtyAggSubquery() {
        return this.db
            .select({
                hoItemId: hoInOut.hoItemId,
                qty: sql<string>`COALESCE(SUM(CASE WHEN ${hoInOut.movementType} = 'IN' THEN ${hoInOut.qty} ELSE -${hoInOut.qty} END), 0)`.as("qty"),
                totalInQty: sql<string>`COALESCE(SUM(CASE WHEN ${hoInOut.movementType} = 'IN' THEN ${hoInOut.qty} ELSE 0 END), 0)`.as("total_in_qty"),
                latestUnit: sql<string | null>`(ARRAY_AGG(${hoInOut.unit} ORDER BY ${hoInOut.createdAt} DESC, ${hoInOut.id} DESC) FILTER (WHERE ${hoInOut.unit} IS NOT NULL AND BTRIM(${hoInOut.unit}) <> ''))[1]`.as("latest_unit"),
                latestHsn: sql<string | null>`(ARRAY_AGG(${hoInOut.hsnSac} ORDER BY ${hoInOut.createdAt} DESC, ${hoInOut.id} DESC) FILTER (WHERE ${hoInOut.hsnSac} IS NOT NULL AND BTRIM(${hoInOut.hsnSac}) <> ''))[1]`.as("latest_hsn"),
            })
            .from(hoInOut)
            .groupBy(hoInOut.hoItemId)
            .as("ho_qty_agg");
    }

    async getProjectInventory(projectId: number, opts: { includeZero?: boolean; warehouseType?: InventoryWarehouseFilter } = {}) {
        const qtyAgg = this.qtyAggSubquery();
        const conditions: SQL[] = [eq(hoItem.projectId, projectId)];
        if (!opts.includeZero) conditions.push(sql`COALESCE(${qtyAgg.qty}, 0)::numeric > 0`);

        const rows = await this.db
            .select({
                id: hoItem.id,
                projectId: hoItem.projectId,
                warehouse: hoItem.warehouse,
                inventoryItemId: hoItem.itemCode,
                itemCode: inventoryItems.itemCode,
                itemName: inventoryItems.itemName,
                legacyItemName: hoItem.legacyItemName,
                legacyHsn: hoItem.legacyHsn,
                itemDescription: hoItem.itemDescription,
                hsn: sql<string | null>`COALESCE(NULLIF(${hoItem.legacyHsn}, ''), NULLIF(${qtyAgg.latestHsn}, ''), ${inventoryItems.hsnCode})`,
                unit: sql<string | null>`COALESCE(NULLIF(${qtyAgg.latestUnit}, ''), NULLIF(${inventoryItems.unit}, ''))`,
                price: hoItem.price,
                reservedQty: hoItem.reservedQty,
                qty: sql<string>`COALESCE(${qtyAgg.totalInQty}, 0)`,
                remainingQty: sql<string>`COALESCE(${qtyAgg.qty}, 0)`,
            })
            .from(hoItem)
            .leftJoin(inventoryItems, eq(inventoryItems.id, hoItem.itemCode))
            .leftJoin(qtyAgg, eq(qtyAgg.hoItemId, hoItem.id))
            .where(and(...conditions))
            .orderBy(hoItem.itemDescription, hoItem.id);

        return {
            items: rows.map(r => {
                const resolvedName = r.itemName?.trim() || r.legacyItemName?.trim() || r.itemDescription;
                const remainingQty = Number(r.remainingQty ?? 0);
                const reservedQty = Number(r.reservedQty ?? 0);
                return {
                    id: Number(r.id),
                    projectId: r.projectId == null ? projectId : Number(r.projectId),
                    warehouseId: r.warehouse === "Project" ? projectId : 1,
                    warehouseType: r.warehouse === "Project" ? ("ho_sub" as const) : ("ho_main" as const),
                    warehouseName: r.warehouse === "Project" ? "HO Project WH" : "HO Central WH",
                    inventoryItemId: r.inventoryItemId == null ? null : Number(r.inventoryItemId),
                    itemCode: r.itemCode ?? null,
                    itemName: resolvedName,
                    legacyItemName: r.legacyItemName ?? null,
                    hsn: r.hsn ?? null,
                    unit: r.unit ?? null,
                    price: Number(r.price),
                    gstRate: 0,
                    qty: Number(r.qty ?? 0),
                    remainingQty,
                    reservedQty,
                    availableQty: Math.max(0, remainingQty - reservedQty),
                    sourcePoId: null,
                    sourcePoProductId: null,
                    sourcePurchaseInvoiceId: null,
                    sourcePoNumber: null,
                };
            }),
        };
    }

    async getAllInventory(opts: { includeZero?: boolean } = {}) {
        const qtyAgg = this.qtyAggSubquery();
        const whereCondition = opts.includeZero ? undefined : sql`COALESCE(${qtyAgg.qty}, 0)::numeric > 0`;

        const rows = await this.db
            .select({
                id: hoItem.id,
                projectId: hoItem.projectId,
                projectName: projects.projectName,
                itemName: inventoryItems.itemName,
                legacyItemName: hoItem.legacyItemName,
                itemDescription: hoItem.itemDescription,
                hsn: sql<string | null>`COALESCE(NULLIF(${hoItem.legacyHsn}, ''), NULLIF(${qtyAgg.latestHsn}, ''), ${inventoryItems.hsnCode})`,
                price: hoItem.price,
                reservedQty: hoItem.reservedQty,
                qty: sql<string>`COALESCE(${qtyAgg.totalInQty}, 0)`,
                remainingQty: sql<string>`COALESCE(${qtyAgg.qty}, 0)`,
            })
            .from(hoItem)
            .leftJoin(inventoryItems, eq(inventoryItems.id, hoItem.itemCode))
            .leftJoin(projects, eq(projects.id, hoItem.projectId))
            .leftJoin(qtyAgg, eq(qtyAgg.hoItemId, hoItem.id))
            .where(whereCondition)
            .orderBy(projects.projectName, hoItem.itemDescription, hoItem.id);

        return {
            items: rows.map(r => ({
                id: Number(r.id),
                projectId: r.projectId == null ? null : Number(r.projectId),
                projectName: r.projectName ?? null,
                itemName: r.itemName?.trim() || r.legacyItemName?.trim() || r.itemDescription,
                legacyItemName: r.legacyItemName ?? null,
                hsn: r.hsn ?? null,
                price: Number(r.price),
                qty: Number(r.qty ?? 0),
                remainingQty: Number(r.remainingQty ?? 0),
                sourcePoNumber: null,
            })),
        };
    }

    async getProjectSummaries(filters: { page?: number; limit?: number; search?: string } = {}) {
        const page = filters.page && filters.page > 0 ? filters.page : 1;
        const limit = filters.limit && filters.limit > 0 ? filters.limit : 50;
        const offset = (page - 1) * limit;

        const whereConditions: SQL[] = [];
        if (filters.search) {
            const pattern = `%${filters.search}%`;
            const searchFilter = or(ilike(projects.projectName, pattern), ilike(projects.projectCode, pattern));
            if (searchFilter) whereConditions.push(searchFilter);
        }
        const projectFilter = whereConditions.length > 0 ? and(...whereConditions) : undefined;

        const approvedPoCount = sql`(
            SELECT COUNT(*) FROM ${purchaseOrders} WHERE ${purchaseOrders.projectId} = ${projects.id} AND ${purchaseOrders.poApproved} = true
        )::int`;
        const approvedVwoCount = sql`(
            SELECT COUNT(*) FROM ${vendorWorkOrders} WHERE ${vendorWorkOrders.projectId} = ${projects.id} AND ${vendorWorkOrders.woApproved} = true
        )::int`;

        const [rows, [{ total }]] = await Promise.all([
            this.db
                .select({
                    projectId: projects.id,
                    projectName: projects.projectName,
                    projectCode: projects.projectCode,
                    approvedPoCount,
                    approvedVwoCount,
                    totalItems: sql`COUNT(${hoItem.id})::int`,
                })
                .from(projects)
                .innerJoin(hoItem, eq(hoItem.projectId, projects.id))
                .where(projectFilter)
                .groupBy(projects.id, projects.projectName, projects.projectCode)
                .orderBy(projects.projectName, projects.id)
                .limit(limit)
                .offset(offset),
            this.db
                .select({ total: countDistinct(projects.id) })
                .from(projects)
                .innerJoin(hoItem, eq(hoItem.projectId, projects.id))
                .where(projectFilter),
        ]);

        return {
            data: rows.map(r => ({
                ...r,
                projectId: Number(r.projectId),
                approvedPoCount: Number(r.approvedPoCount),
                approvedVwoCount: Number(r.approvedVwoCount),
                totalItems: Number(r.totalItems),
            })),
            meta: {
                total: Number(total ?? 0),
                page,
                limit,
            },
        };
    }

    async getMovements(projectId?: number, inventoryId?: number) {
        const conditions: SQL[] = [];
        if (projectId) conditions.push(eq(hoItem.projectId, projectId));
        if (inventoryId) conditions.push(eq(hoInOut.hoItemId, inventoryId));

        const rows = await this.db
            .select({
                id: hoInOut.id,
                inventoryId: hoInOut.hoItemId,
                projectId: hoItem.projectId,
                movementType: hoInOut.movementType,
                qty: hoInOut.qty,
                price: hoInOut.price,
                itemCode: inventoryItems.itemCode,
                itemName: inventoryItems.itemName,
                legacyItemName: hoItem.legacyItemName,
                itemDescription: hoItem.itemDescription,
                hsn: hoInOut.hsnSac,
                unit: hoInOut.unit,
                remarks: hoInOut.remark,
                createdBy: users.name,
                createdAt: hoInOut.createdAt,
            })
            .from(hoInOut)
            .innerJoin(hoItem, eq(hoItem.id, hoInOut.hoItemId))
            .leftJoin(inventoryItems, eq(inventoryItems.id, hoItem.itemCode))
            .leftJoin(users, eq(users.id, hoInOut.createdBy))
            .where(conditions.length ? and(...conditions) : undefined)
            .orderBy(desc(hoInOut.createdAt));

        return {
            items: rows.map(r => ({
                id: Number(r.id),
                inventoryId: Number(r.inventoryId),
                projectId: r.projectId == null ? null : Number(r.projectId),
                movementType: r.movementType === "OUT" ? "dc_transfer" : "po_approval",
                direction: r.movementType === "OUT" ? "out" : "in",
                referenceType: "ho_in_out",
                referenceId: Number(r.id),
                referenceLineId: null,
                warehouseId: null,
                fromProjectId: null,
                toProjectId: null,
                fromWarehouseId: null,
                toWarehouseId: null,
                poId: null,
                qty: Number(r.qty),
                balanceAfter: null,
                price: Number(r.price),
                itemCode: r.itemCode ?? null,
                itemName: r.itemName?.trim() || r.legacyItemName?.trim() || r.itemDescription,
                hsn: r.hsn ?? null,
                unit: r.unit ?? null,
                remarks: r.remarks ?? null,
                createdBy: r.createdBy ?? null,
                createdAt: r.createdAt,
            })),
        };
    }
}
