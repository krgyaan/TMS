import { BadRequestException, Inject, Injectable, Logger, NotFoundException } from "@nestjs/common";
import { and, asc, desc, eq, gte, ilike, inArray, isNull, lt, or, sql, type SQL } from "drizzle-orm";
import { DRIZZLE } from "@db/database.module";
import type { DbInstance } from "@db";
import { inventoryItems } from "@db/schemas/accounts/inventory-items.schema";
import { users } from "@db/schemas/auth/users.schema";
import { hoInOut, hoItem } from "@db/schemas/shared/ho-item.schema";
import { projects } from "@db/schemas/master/projects.schema";
import { OperationNotificationService, type HoWarehouseInItemData } from "@/modules/operations/operation-notification.service";
import type {
    CreateHoInBatchDto,
    CreateHoItemDto,
    CreateHoOutBatchDto,
    HoItemListQueryDto,
    HoMovementType,
    HoTodayMovementsQueryDto,
    HoWarehouse,
    UpdateHoItemDto,
} from "./dto/ho-items.dto";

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

type RawJoinedRow = {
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
};

@Injectable()
export class HoItemsService {
    private readonly logger = new Logger(HoItemsService.name);

    constructor(
        @Inject(DRIZZLE) private readonly db: DbInstance,
        private readonly operationNotification: OperationNotificationService
    ) {}

    private async notifyHoInSafe(items: HoWarehouseInItemData[], userId: number | null): Promise<void> {
        if (items.length === 0) return;
        try {
            await this.operationNotification.notifyHoWarehouseIn({
                items,
                createdBy: userId,
                recordedAt: new Date().toISOString(),
            });
        } catch (err) {
            this.logger.warn(`Failed to send HO Warehouse IN notification: ${err instanceof Error ? err.message : String(err)}`);
        }
    }

    private qtyAggSubquery(dbOrTx: Pick<DbInstance, "select"> = this.db) {
        return dbOrTx
            .select({
                hoItemId: hoInOut.hoItemId,
                qty: sql<string>`COALESCE(SUM(CASE WHEN ${hoInOut.movementType} = 'IN' THEN ${hoInOut.qty} ELSE -${hoInOut.qty} END), 0)`.as("qty"),
            })
            .from(hoInOut)
            .groupBy(hoInOut.hoItemId)
            .as("ho_qty_agg");
    }

    private toStockUnits(value: number | string): number {
        return Math.round(Number(value) * 100);
    }

    private roundQty(value: number | string): number {
        return this.toStockUnits(value) / 100;
    }

    private mapRow(row: RawJoinedRow): HoItemRow {
        return {
            id: Number(row.id),
            itemCode: Number(row.itemCode),
            itemCodeLabel: row.itemCodeLabel ?? String(row.itemCode),
            itemName: row.itemName ?? null,
            itemDescription: row.itemDescription,
            uom: row.uom ?? null,
            warehouse: row.warehouse === "Project" ? "Project" : "HO",
            projectId: row.projectId !== null ? Number(row.projectId) : null,
            projectName: row.projectName ?? null,
            projectCode: row.projectCode ?? null,
            qty: this.roundQty(row.qty),
            price: Number(row.price),
            createdBy: row.createdBy !== null ? Number(row.createdBy) : null,
            updatedBy: row.updatedBy !== null ? Number(row.updatedBy) : null,
            createdAt: row.createdAt,
            updatedAt: row.updatedAt,
        };
    }

    private async assertInventoryItemExists(itemId: number): Promise<{ id: number; itemCode: string; itemName: string; unit: string }> {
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

    private async assertProjectExists(projectId: number): Promise<{ id: number; projectName: string | null; projectCode: string | null }> {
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
        const page = filters.page;
        const limit = filters.limit;
        const offset = (page - 1) * limit;
        const search = filters.search?.trim();

        const conditions: SQL[] = [];

        if (filters.warehouse) {
            conditions.push(eq(hoItem.warehouse, filters.warehouse));
        }

        if (filters.projectId) {
            conditions.push(eq(hoItem.projectId, filters.projectId));
        }

        if (search) {
            const pattern = `%${search}%`;
            const lowerSearch = search.toLowerCase();
            const searchTerms: SQL[] = [
                ilike(inventoryItems.itemCode, pattern),
                ilike(inventoryItems.itemName, pattern),
                ilike(hoItem.itemDescription, pattern),
                ilike(hoItem.warehouse, pattern),
                ilike(projects.projectName, pattern),
                ilike(projects.projectCode, pattern),
            ];
            if ("central ho warehouse".includes(lowerSearch)) {
                searchTerms.push(eq(hoItem.warehouse, "HO"));
            }
            if ("project ho warehouse".includes(lowerSearch)) {
                searchTerms.push(eq(hoItem.warehouse, "Project"));
            }
            const searchClause = or(...searchTerms);
            if (searchClause) {
                conditions.push(searchClause);
            }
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
                .limit(limit)
                .offset(offset),
        ]);

        const total = Number(countRows[0]?.total ?? 0);

        return {
            data: rows.map(row => this.mapRow(row)),
            meta: {
                total,
                page,
                limit,
                totalPages: Math.max(1, Math.ceil(total / limit)),
            },
        };
    }

    async findTodayMovements(filters: HoTodayMovementsQueryDto): Promise<HoTodayMovementsResult> {
        const page = filters.page;
        const limit = filters.limit;
        const offset = (page - 1) * limit;
        const search = filters.search?.trim();

        const startOfDay = filters.date
            ? new Date(`${filters.date}T00:00:00+05:30`)
            : sql`date_trunc('day', NOW() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata'`;
        const startOfNextDay = filters.date
            ? new Date(new Date(`${filters.date}T00:00:00+05:30`).getTime() + 24 * 60 * 60 * 1000)
            : sql`(date_trunc('day', NOW() AT TIME ZONE 'Asia/Kolkata') + INTERVAL '1 day') AT TIME ZONE 'Asia/Kolkata'`;

        const conditions: SQL[] = [gte(hoInOut.createdAt, startOfDay), lt(hoInOut.createdAt, startOfNextDay)];

        if (filters.type) {
            conditions.push(eq(hoInOut.movementType, filters.type));
        }

        if (filters.warehouse) {
            conditions.push(eq(hoItem.warehouse, filters.warehouse));
        }

        if (search) {
            const pattern = `%${search}%`;
            const lowerSearch = search.toLowerCase();
            const searchTerms: SQL[] = [
                ilike(inventoryItems.itemCode, pattern),
                ilike(inventoryItems.itemName, pattern),
                ilike(hoItem.itemDescription, pattern),
                ilike(hoItem.warehouse, pattern),
                ilike(hoInOut.remark, pattern),
                ilike(hoInOut.make, pattern),
                ilike(hoInOut.model, pattern),
                ilike(users.name, pattern),
            ];
            if ("central ho warehouse".includes(lowerSearch)) {
                searchTerms.push(eq(hoItem.warehouse, "HO"));
            }
            if ("project ho warehouse".includes(lowerSearch)) {
                searchTerms.push(eq(hoItem.warehouse, "Project"));
            }
            const searchClause = or(...searchTerms);
            if (searchClause) {
                conditions.push(searchClause);
            }
        }

        const whereClause = and(...conditions);

        if (filters.groupBy === "item") {
            const allRows = await this.db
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
                const movement: HoTodayMovementRow = {
                    id: Number(row.id),
                    hoItemId: Number(row.hoItemId),
                    type: row.type === "OUT" ? "OUT" : "IN",
                    qty: this.roundQty(row.qty),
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

                const qtyUnits = this.toStockUnits(row.qty);
                const amountCents = this.toStockUnits(row.price);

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
                const mm = [movement.make, movement.model].filter(Boolean).join(" / ");
                if (mm) {
                    group.makeModelSet.add(mm);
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
                    totalInQty: g.inUnits / 100,
                    totalOutQty: g.outUnits / 100,
                    netQty: (g.inUnits - g.outUnits) / 100,
                    totalInAmount: g.inAmountCents / 100,
                    totalOutAmount: g.outAmountCents / 100,
                    movementCount: g.movements.length,
                    lastMovementAt: g.lastMovementAt,
                    addedByNames: [...g.addedBySet],
                    makeModels: [...g.makeModelSet],
                    remarks: [...g.remarkSet],
                    movements: g.movements,
                }));

            const totalGroups = allGroups.length;
            const pagedGroups = allGroups.slice(offset, offset + limit);

            return {
                data: [],
                groupedData: pagedGroups,
                summary: {
                    totalInQty: totalInUnits / 100,
                    totalOutQty: totalOutUnits / 100,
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

        const [summaryRows, rows] = await Promise.all([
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
                .orderBy(desc(hoInOut.createdAt), desc(hoInOut.id))
                .limit(limit)
                .offset(offset),
        ]);

        const summaryRow = summaryRows[0];
        const total = Number(summaryRow?.totalMovements ?? 0);

        return {
            data: rows.map(row => ({
                id: Number(row.id),
                hoItemId: Number(row.hoItemId),
                type: row.type === "OUT" ? "OUT" : "IN",
                qty: this.roundQty(row.qty),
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
            })),
            summary: {
                totalInQty: this.roundQty(summaryRow?.totalInQty ?? 0),
                totalOutQty: this.roundQty(summaryRow?.totalOutQty ?? 0),
                totalMovements: total,
            },
            meta: {
                total,
                page,
                limit,
                totalPages: Math.max(1, Math.ceil(total / limit)),
            },
        };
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

        if (!row) {
            throw new NotFoundException(`Item entry with ID ${id} not found`);
        }

        return this.mapRow(row);
    }

    async create(dto: CreateHoItemDto, userId: number | null = null): Promise<HoItemRow> {
        const itemMeta = await this.assertInventoryItemExists(dto.itemCode);

        let projectMeta: { id: number; projectName: string | null; projectCode: string | null } | null = null;
        let normalizedProjectId: number | null = null;

        if (dto.warehouse === "Project") {
            if (!dto.projectId) {
                throw new BadRequestException("Project is required when warehouse is Project");
            }
            projectMeta = await this.assertProjectExists(dto.projectId);
            normalizedProjectId = projectMeta.id;
        }

        const formattedQty = dto.qty.toFixed(2);
        const formattedPrice = dto.price.toFixed(2);

        const created = await this.db.transaction(async tx => {
            const [insertedItem] = await tx
                .insert(hoItem)
                .values({
                    itemCode: itemMeta.id,
                    itemDescription: dto.itemDescription.trim(),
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
                price: formattedPrice,
                remark: "Initial item entry",
                createdBy: userId,
            });

            return insertedItem;
        });

        await this.notifyHoInSafe(
            [
                {
                    itemCodeLabel: itemMeta.itemCode,
                    itemDescription: dto.itemDescription.trim(),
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
            uom: itemMeta.unit,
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
            itemMeta = await this.assertInventoryItemExists(dto.itemCode);
        }

        const nextWarehouse: HoWarehouse = dto.warehouse ?? existing.warehouse;
        let nextProjectId: number | null = null;
        let projectMeta: { id: number; projectName: string | null; projectCode: string | null } | null = null;

        if (nextWarehouse === "Project") {
            const candidateProjectId = dto.projectId !== undefined ? dto.projectId : existing.projectId;
            if (!candidateProjectId) {
                throw new BadRequestException("Project is required when warehouse is Project");
            }
            projectMeta = await this.assertProjectExists(candidateProjectId);
            nextProjectId = projectMeta.id;
        }

        const nextPrice = dto.price !== undefined ? dto.price.toFixed(2) : existing.price.toFixed(2);

        const { updated, freshQty } = await this.db.transaction(async tx => {
            const [lockedItem] = await tx
                .select({ id: hoItem.id })
                .from(hoItem)
                .where(eq(hoItem.id, id))
                .for("update");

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

            const [qtyRow] = await tx
                .select({
                    qty: sql<string>`COALESCE(SUM(CASE WHEN ${hoInOut.movementType} = 'IN' THEN ${hoInOut.qty} ELSE -${hoInOut.qty} END), 0)`,
                })
                .from(hoInOut)
                .where(eq(hoInOut.hoItemId, id));

            const currentUnits = this.toStockUnits(qtyRow?.qty ?? existing.qty);
            let finalUnits = currentUnits;

            if (dto.qty !== undefined) {
                const targetUnits = this.toStockUnits(dto.qty);
                if (targetUnits < 0) {
                    throw new BadRequestException("Quantity cannot be negative");
                }
                const diffUnits = targetUnits - currentUnits;
                if (diffUnits !== 0) {
                    await tx.insert(hoInOut).values({
                        hoItemId: id,
                        movementType: diffUnits > 0 ? "IN" : "OUT",
                        qty: (Math.abs(diffUnits) / 100).toFixed(2),
                        price: nextPrice,
                        remark: "Manual quantity adjustment",
                        createdBy: userId,
                    });
                    finalUnits = targetUnits;
                }
            }

            return {
                updated: updatedRow,
                freshQty: (finalUnits / 100).toFixed(2),
            };
        });

        return this.mapRow({
            ...updated,
            qty: freshQty,
            itemCodeLabel: itemMeta.itemCode,
            itemName: itemMeta.itemName,
            uom: itemMeta.unit,
            projectName: projectMeta?.projectName ?? null,
            projectCode: projectMeta?.projectCode ?? null,
        });
    }

    async recordInBatch(dto: CreateHoInBatchDto, userId: number | null = null): Promise<{ count: number; hoItemIds: number[] }> {
        const directHoIds = [...new Set(dto.items.map(item => item.hoItemId).filter((id): id is number => Boolean(id)))];
        const invIds = [...new Set(dto.items.map(item => item.inventoryItemId).filter((id): id is number => Boolean(id)))];

        const touchedHoIds: number[] = [];
        const notificationItems: HoWarehouseInItemData[] = [];

        await this.db.transaction(async tx => {
            const directHoMeta = new Map<number, { itemCodeLabel: string; itemDescription: string; warehouse: HoWarehouse }>();
            if (directHoIds.length > 0) {
                const existingRows = await tx
                    .select({
                        id: hoItem.id,
                        itemCode: hoItem.itemCode,
                        itemCodeLabel: inventoryItems.itemCode,
                        itemDescription: hoItem.itemDescription,
                        warehouse: hoItem.warehouse,
                    })
                    .from(hoItem)
                    .leftJoin(inventoryItems, eq(inventoryItems.id, hoItem.itemCode))
                    .where(inArray(hoItem.id, directHoIds));
                for (const row of existingRows) {
                    directHoMeta.set(Number(row.id), {
                        itemCodeLabel: row.itemCodeLabel ?? String(row.itemCode),
                        itemDescription: row.itemDescription,
                        warehouse: row.warehouse === "Project" ? "Project" : "HO",
                    });
                }
                const missingId = directHoIds.find(id => !directHoMeta.has(id));
                if (missingId !== undefined) {
                    throw new NotFoundException(`Item entry with ID ${missingId} not found`);
                }
            }

            const hoByInventoryId = new Map<number, number>();
            const invMetaMap = new Map<number, { itemCodeLabel: string; itemName: string }>();
            if (invIds.length > 0) {
                const invRows = await tx
                    .select({ id: inventoryItems.id, itemCode: inventoryItems.itemCode, itemName: inventoryItems.itemName })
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
                    });
                }

                const existingHoForInv = await tx
                    .select({ id: hoItem.id, itemCode: hoItem.itemCode })
                    .from(hoItem)
                    .where(and(inArray(hoItem.itemCode, invIds), eq(hoItem.warehouse, "HO")))
                    .orderBy(asc(hoItem.id));

                for (const row of existingHoForInv) {
                    const invId = Number(row.itemCode);
                    if (!hoByInventoryId.has(invId)) {
                        hoByInventoryId.set(invId, Number(row.id));
                    }
                }

                const missingHoInvIds = invIds.filter(id => !hoByInventoryId.has(id));
                if (missingHoInvIds.length > 0) {
                    const amountByInvId = new Map<number, number>();
                    for (const item of dto.items) {
                        if (item.inventoryItemId && !amountByInvId.has(item.inventoryItemId)) {
                            amountByInvId.set(item.inventoryItemId, item.amount);
                        }
                    }

                    const insertedHoRows = await tx
                        .insert(hoItem)
                        .values(
                            missingHoInvIds.map(invId => ({
                                itemCode: invId,
                                itemDescription: invMap.get(invId)!.itemName,
                                warehouse: "HO" as const,
                                projectId: null,
                                price: (amountByInvId.get(invId) ?? 0).toFixed(2),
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

            const batchProof = dto.proof?.trim() || null;

            const ledgerValues = dto.items.map(item => {
                const resolvedHoItemId = item.hoItemId ?? hoByInventoryId.get(item.inventoryItemId!)!;
                touchedHoIds.push(resolvedHoItemId);

                const directMeta = item.hoItemId ? directHoMeta.get(item.hoItemId) : undefined;
                const invMeta = item.inventoryItemId ? invMetaMap.get(item.inventoryItemId) : undefined;
                notificationItems.push({
                    itemCodeLabel: directMeta?.itemCodeLabel ?? invMeta?.itemCodeLabel ?? String(resolvedHoItemId),
                    itemDescription: directMeta?.itemDescription ?? invMeta?.itemName ?? "Warehouse Item",
                    warehouse: directMeta?.warehouse ?? "HO",
                    qty: item.qty,
                    amount: item.amount,
                    make: item.make?.trim() || null,
                    model: item.model?.trim() || null,
                });

                return {
                    hoItemId: resolvedHoItemId,
                    movementType: "IN" as const,
                    qty: item.qty.toFixed(2),
                    price: item.amount.toFixed(2),
                    make: item.make?.trim() || null,
                    model: item.model?.trim() || null,
                    proof: item.proof?.trim() || batchProof,
                    createdBy: userId,
                };
            });

            await tx.insert(hoInOut).values(ledgerValues);

            const uniqueTouched = [...new Set(touchedHoIds)];
            if (uniqueTouched.length > 0) {
                await tx
                    .update(hoItem)
                    .set({
                        updatedBy: userId,
                        updatedAt: new Date(),
                    })
                    .where(inArray(hoItem.id, uniqueTouched));
            }
        });

        await this.notifyHoInSafe(notificationItems, userId);

        return { count: dto.items.length, hoItemIds: [...new Set(touchedHoIds)] };
    }

    async recordOutBatch(dto: CreateHoOutBatchDto, userId: number | null = null): Promise<{ count: number; hoItemIds: number[] }> {
        const uniqueIds = [...new Set(dto.items.map(item => item.hoItemId))].sort((a, b) => a - b);

        await this.db.transaction(async tx => {
            const lockedRows = await tx
                .select({
                    id: hoItem.id,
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

            const qtyMap = new Map(qtyRows.map(row => [Number(row.hoItemId), this.toStockUnits(row.qty)]));

            const requestedUnitsByItem = new Map<number, number>();
            for (const item of dto.items) {
                const units = this.toStockUnits(item.qty);
                if (units <= 0) {
                    throw new BadRequestException("Quantity must be greater than 0");
                }
                requestedUnitsByItem.set(item.hoItemId, (requestedUnitsByItem.get(item.hoItemId) ?? 0) + units);
            }

            for (const [hoItemId, totalOutUnits] of requestedUnitsByItem.entries()) {
                const row = rowMap.get(hoItemId)!;
                const availableUnits = qtyMap.get(hoItemId) ?? 0;
                if (totalOutUnits > availableUnits) {
                    throw new BadRequestException(
                        `Insufficient stock for "${row.itemDescription}" (available: ${availableUnits / 100}, requested: ${totalOutUnits / 100})`
                    );
                }
            }

            await tx.insert(hoInOut).values(
                dto.items.map(item => {
                    const row = rowMap.get(item.hoItemId)!;
                    const price = item.amount !== undefined ? item.amount : Number(row.price);
                    return {
                        hoItemId: item.hoItemId,
                        movementType: "OUT" as const,
                        qty: item.qty.toFixed(2),
                        price: price.toFixed(2),
                        remark: item.remark?.trim() || null,
                        createdBy: userId,
                    };
                })
            );

            await tx
                .update(hoItem)
                .set({
                    updatedBy: userId,
                    updatedAt: new Date(),
                })
                .where(inArray(hoItem.id, uniqueIds));
        });

        return { count: dto.items.length, hoItemIds: uniqueIds };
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
