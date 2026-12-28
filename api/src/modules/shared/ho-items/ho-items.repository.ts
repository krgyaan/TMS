import { Inject, Injectable } from "@nestjs/common";
import { and, asc, desc, eq, gte, ilike, inArray, isNull, lt, or, sql, type SQL } from "drizzle-orm";
import { DRIZZLE } from "@db/database.module";
import type { DbInstance } from "@db";
import { inventoryItems } from "@db/schemas/accounts/inventory-items.schema";
import { users } from "@db/schemas/auth/users.schema";
import { hoInOut, hoItem, hoPackagingList, type NewHoInOut, type NewHoItem, type NewHoPackagingList } from "@db/schemas/shared/ho-item.schema";
import { projects } from "@db/schemas/master/projects.schema";
import { vendorOrganizations } from "@db/schemas/vendors/vendor-organizations.schema";
import type { HoItemListQueryDto, HoMovementType, HoPackagingListQueryDto, HoTodayMovementsQueryDto } from "./dto/ho-items.dto";
import type { RawMovementRow, RawPackagingListJoinedRow } from "./ho-movements-aggregator";

export type DbOrTx = Pick<DbInstance, "select" | "insert" | "update" | "delete">;

export interface RawJoinedHoItemRow {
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

/**
 * Data access layer encapsulating all Drizzle ORM queries for HO Warehouse.
 * Guarantees zero N+1 queries and explicit column projections.
 */
@Injectable()
export class HoItemsRepository {
    constructor(@Inject(DRIZZLE) private readonly db: DbInstance) {}

    transaction<T>(callback: (tx: DbOrTx) => Promise<T>): Promise<T> {
        return this.db.transaction(tx => callback(tx));
    }

    qtyAggSubquery(dbOrTx: Pick<DbInstance, "select"> = this.db) {
        return dbOrTx
            .select({
                hoItemId: hoInOut.hoItemId,
                qty: sql<string>`COALESCE(SUM(CASE WHEN ${hoInOut.movementType} = 'IN' THEN ${hoInOut.qty} ELSE -${hoInOut.qty} END), 0)`.as("qty"),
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

    async findInventoryItemById(itemId: number): Promise<{ id: number; itemCode: string; itemName: string; unit: string } | null> {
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
        return item ?? null;
    }

    async findInventoryItemsByIds(
        tx: DbOrTx,
        invIds: number[]
    ): Promise<Array<{ id: number; itemCode: string; itemName: string }>> {
        if (invIds.length === 0) return [];
        return tx
            .select({ id: inventoryItems.id, itemCode: inventoryItems.itemCode, itemName: inventoryItems.itemName })
            .from(inventoryItems)
            .where(and(inArray(inventoryItems.id, invIds), isNull(inventoryItems.deletedAt)));
    }

    async findProjectById(projectId: number): Promise<{ id: number; projectName: string | null; projectCode: string | null } | null> {
        const [project] = await this.db
            .select({
                id: projects.id,
                projectName: projects.projectName,
                projectCode: projects.projectCode,
            })
            .from(projects)
            .where(eq(projects.id, projectId))
            .limit(1);
        return project ?? null;
    }

    async findAll(filters: HoItemListQueryDto): Promise<{ rows: RawJoinedHoItemRow[]; total: number }> {
        const offset = (filters.page - 1) * filters.limit;
        const conditions: SQL[] = [];

        if (filters.warehouse) conditions.push(eq(hoItem.warehouse, filters.warehouse));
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
                    uom: inventoryItems.unit,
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
                .limit(filters.limit)
                .offset(offset),
        ]);

        return { rows, total: Number(countRows[0]?.total ?? 0) };
    }

    async findById(id: number): Promise<RawJoinedHoItemRow | null> {
        const qtyAgg = this.qtyAggSubquery(this.db);
        const [row] = await this.db
            .select({
                id: hoItem.id,
                itemCode: hoItem.itemCode,
                itemCodeLabel: inventoryItems.itemCode,
                itemName: inventoryItems.itemName,
                itemDescription: hoItem.itemDescription,
                uom: inventoryItems.unit,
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

        return row ?? null;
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

    async findMovementsByBounds(
        filters: HoTodayMovementsQueryDto,
        start: Date | SQL,
        end: Date | SQL,
        pagination?: { limit: number; offset: number }
    ): Promise<RawMovementRow[]> {
        const whereClause = this.buildMovementsWhere(filters, start, end);
        const query = this.db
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

        if (pagination) {
            return query.limit(pagination.limit).offset(pagination.offset);
        }
        return query;
    }

    async findMovementsSummaryByBounds(
        filters: HoTodayMovementsQueryDto,
        start: Date | SQL,
        end: Date | SQL
    ): Promise<{ totalMovements: number; totalInQty: string; totalOutQty: string }> {
        const whereClause = this.buildMovementsWhere(filters, start, end);
        const [summaryRow] = await this.db
            .select({
                totalMovements: sql<number>`count(*)::int`,
                totalInQty: sql<string>`COALESCE(SUM(CASE WHEN ${hoInOut.movementType} = 'IN' THEN ${hoInOut.qty} ELSE 0 END), 0)`,
                totalOutQty: sql<string>`COALESCE(SUM(CASE WHEN ${hoInOut.movementType} = 'OUT' THEN ${hoInOut.qty} ELSE 0 END), 0)`,
            })
            .from(hoInOut)
            .innerJoin(hoItem, eq(hoItem.id, hoInOut.hoItemId))
            .leftJoin(inventoryItems, eq(inventoryItems.id, hoItem.itemCode))
            .leftJoin(users, eq(users.id, hoInOut.createdBy))
            .where(whereClause);

        return summaryRow ?? { totalMovements: 0, totalInQty: "0", totalOutQty: "0" };
    }

    async insertHoItem(tx: DbOrTx, values: NewHoItem) {
        const [inserted] = await tx.insert(hoItem).values(values).returning();
        return inserted;
    }

    async insertHoItems(tx: DbOrTx, values: NewHoItem[]) {
        return tx.insert(hoItem).values(values).returning({ id: hoItem.id, itemCode: hoItem.itemCode });
    }

    async insertLedgerEntries(tx: DbOrTx, values: NewHoInOut | NewHoInOut[]) {
        await tx.insert(hoInOut).values(values as NewHoInOut[]);
    }

    async lockItemById(tx: DbOrTx, id: number): Promise<{ id: number } | null> {
        const [locked] = await tx.select({ id: hoItem.id }).from(hoItem).where(eq(hoItem.id, id)).for("update");
        return locked ?? null;
    }

    async lockItemsForUpdate(tx: DbOrTx, sortedIds: number[]) {
        return tx
            .select({
                id: hoItem.id,
                itemDescription: hoItem.itemDescription,
                price: hoItem.price,
            })
            .from(hoItem)
            .where(inArray(hoItem.id, sortedIds))
            .orderBy(asc(hoItem.id))
            .for("update");
    }

    async updateItemById(tx: DbOrTx, id: number, values: Partial<NewHoItem>) {
        const [updated] = await tx.update(hoItem).set(values).where(eq(hoItem.id, id)).returning();
        return updated ?? null;
    }

    async touchHoItems(tx: DbOrTx, ids: number[], userId: number | null) {
        if (ids.length === 0) return;
        await tx
            .update(hoItem)
            .set({ updatedBy: userId, updatedAt: new Date() })
            .where(inArray(hoItem.id, ids));
    }

    async findBalancesByItemIds(tx: DbOrTx, ids: number[]): Promise<Array<{ hoItemId: number; qty: string }>> {
        if (ids.length === 0) return [];
        return tx
            .select({
                hoItemId: hoInOut.hoItemId,
                qty: sql<string>`COALESCE(SUM(CASE WHEN ${hoInOut.movementType} = 'IN' THEN ${hoInOut.qty} ELSE -${hoInOut.qty} END), 0)`,
            })
            .from(hoInOut)
            .where(inArray(hoInOut.hoItemId, ids))
            .groupBy(hoInOut.hoItemId);
    }

    async findExistingHoItemsWithMeta(tx: DbOrTx, ids: number[]) {
        if (ids.length === 0) return [];
        return tx
            .select({
                id: hoItem.id,
                itemCode: hoItem.itemCode,
                itemCodeLabel: inventoryItems.itemCode,
                itemDescription: hoItem.itemDescription,
                warehouse: hoItem.warehouse,
            })
            .from(hoItem)
            .leftJoin(inventoryItems, eq(inventoryItems.id, hoItem.itemCode))
            .where(inArray(hoItem.id, ids));
    }

    async findExistingHoItemsByInventoryIds(tx: DbOrTx, invIds: number[]) {
        if (invIds.length === 0) return [];
        return tx
            .select({ id: hoItem.id, itemCode: hoItem.itemCode })
            .from(hoItem)
            .where(and(inArray(hoItem.itemCode, invIds), eq(hoItem.warehouse, "HO")))
            .orderBy(asc(hoItem.id));
    }

    async deleteById(tx: DbOrTx, id: number): Promise<{ id: number } | null> {
        const [deleted] = await tx.delete(hoItem).where(eq(hoItem.id, id)).returning({ id: hoItem.id });
        return deleted ?? null;
    }

    async generateNextPlNumber(tx: DbOrTx, direction: HoMovementType): Promise<string> {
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

    async insertPackagingList(tx: DbOrTx, values: NewHoPackagingList) {
        const [inserted] = await tx.insert(hoPackagingList).values(values).returning();
        return inserted;
    }

    async findExistingHoItemsByInventoryAndWarehouse(
        tx: DbOrTx,
        invIds: number[],
        warehouse: "HO" | "Project",
        projectId: number | null
    ) {
        if (invIds.length === 0) return [];
        const conditions: SQL[] = [inArray(hoItem.itemCode, invIds), eq(hoItem.warehouse, warehouse)];
        if (warehouse === "Project" && projectId !== null) {
            conditions.push(eq(hoItem.projectId, projectId));
        } else if (warehouse === "HO") {
            conditions.push(isNull(hoItem.projectId));
        }
        return tx
            .select({ id: hoItem.id, itemCode: hoItem.itemCode })
            .from(hoItem)
            .where(and(...conditions))
            .orderBy(asc(hoItem.id));
    }

    async findPackagingListsWithItems(
        filters: HoPackagingListQueryDto,
        bounds?: { start: Date | SQL; end: Date | SQL }
    ): Promise<RawPackagingListJoinedRow[]> {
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

        return this.db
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
                itemDescription: hoItem.itemDescription,
                uom: inventoryItems.unit,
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
            .leftJoin(vendorOrganizations, eq(vendorOrganizations.id, hoPackagingList.vendorId))
            .leftJoin(projects, eq(projects.id, hoPackagingList.projectId))
            .leftJoin(users, eq(users.id, hoPackagingList.createdBy))
            .where(whereClause)
            .orderBy(desc(hoPackagingList.createdAt), desc(hoPackagingList.id), asc(hoInOut.id));
    }
}
