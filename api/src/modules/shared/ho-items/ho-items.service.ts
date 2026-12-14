import { BadRequestException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import { and, asc, desc, eq, ilike, isNull, or, sql, type SQL } from "drizzle-orm";
import { DRIZZLE } from "@db/database.module";
import type { DbInstance } from "@db";
import { inventoryItems } from "@db/schemas/accounts/inventory-items.schema";
import { hoInOut, hoItem } from "@db/schemas/shared/ho-item.schema";
import { projects } from "@db/schemas/master/projects.schema";
import type { CreateHoInMovementDto, CreateHoItemDto, HoItemListQueryDto, HoWarehouse, UpdateHoItemDto } from "./dto/ho-items.dto";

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

type RawJoinedRow = {
    id: number;
    itemCode: number;
    itemCodeLabel: string | null;
    itemName: string | null;
    itemDescription: string;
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
    constructor(@Inject(DRIZZLE) private readonly db: DbInstance) {}

    private get qtySubquery() {
        return sql<string>`COALESCE((
            SELECT SUM(CASE WHEN ${hoInOut.movementType} = 'IN' THEN ${hoInOut.qty} ELSE -${hoInOut.qty} END)
            FROM ${hoInOut}
            WHERE ${hoInOut.hoItemId} = ${hoItem.id}
        ), 0)`;
    }

    private mapRow(row: RawJoinedRow): HoItemRow {
        return {
            id: Number(row.id),
            itemCode: Number(row.itemCode),
            itemCodeLabel: row.itemCodeLabel ?? String(row.itemCode),
            itemName: row.itemName ?? null,
            itemDescription: row.itemDescription,
            warehouse: row.warehouse === "Project" ? "Project" : "HO",
            projectId: row.projectId !== null ? Number(row.projectId) : null,
            projectName: row.projectName ?? null,
            projectCode: row.projectCode ?? null,
            qty: Number(row.qty),
            price: Number(row.price),
            createdBy: row.createdBy !== null ? Number(row.createdBy) : null,
            updatedBy: row.updatedBy !== null ? Number(row.updatedBy) : null,
            createdAt: row.createdAt,
            updatedAt: row.updatedAt,
        };
    }

    private async assertInventoryItemExists(itemId: number): Promise<{ id: number; itemCode: string; itemName: string }> {
        const [item] = await this.db
            .select({
                id: inventoryItems.id,
                itemCode: inventoryItems.itemCode,
                itemName: inventoryItems.itemName,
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
            const searchClause = or(
                ilike(inventoryItems.itemCode, pattern),
                ilike(inventoryItems.itemName, pattern),
                ilike(hoItem.itemDescription, pattern),
                ilike(hoItem.warehouse, pattern),
                ilike(projects.projectName, pattern),
                ilike(projects.projectCode, pattern)
            );
            if (searchClause) {
                conditions.push(searchClause);
            }
        }

        const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
        const orderFn = filters.sortOrder === "asc" ? asc : desc;
        const qtyExpr = this.qtySubquery;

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

    async findById(id: number): Promise<HoItemRow> {
        const [row] = await this.db
            .select({
                id: hoItem.id,
                itemCode: hoItem.itemCode,
                itemCodeLabel: inventoryItems.itemCode,
                itemName: inventoryItems.itemName,
                itemDescription: hoItem.itemDescription,
                warehouse: hoItem.warehouse,
                projectId: hoItem.projectId,
                projectName: projects.projectName,
                projectCode: projects.projectCode,
                qty: this.qtySubquery,
                price: hoItem.price,
                createdBy: hoItem.createdBy,
                updatedBy: hoItem.updatedBy,
                createdAt: hoItem.createdAt,
                updatedAt: hoItem.updatedAt,
            })
            .from(hoItem)
            .leftJoin(inventoryItems, eq(inventoryItems.id, hoItem.itemCode))
            .leftJoin(projects, eq(projects.id, hoItem.projectId))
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

        return this.mapRow({
            ...created,
            qty: formattedQty,
            itemCodeLabel: itemMeta.itemCode,
            itemName: itemMeta.itemName,
            projectName: projectMeta?.projectName ?? null,
            projectCode: projectMeta?.projectCode ?? null,
        });
    }

    async update(id: number, dto: UpdateHoItemDto, userId: number | null = null): Promise<HoItemRow> {
        const existing = await this.findById(id);

        let itemMeta: { id: number; itemCode: string; itemName: string | null } = {
            id: existing.itemCode,
            itemCode: existing.itemCodeLabel,
            itemName: existing.itemName,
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

        const [updated] = await this.db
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

        if (!updated) {
            throw new NotFoundException(`Item entry with ID ${id} not found`);
        }

        return this.mapRow({
            ...updated,
            qty: existing.qty.toFixed(2),
            itemCodeLabel: itemMeta.itemCode,
            itemName: itemMeta.itemName,
            projectName: projectMeta?.projectName ?? null,
            projectCode: projectMeta?.projectCode ?? null,
        });
    }

    async recordInMovement(dto: CreateHoInMovementDto, userId: number | null = null): Promise<HoItemRow> {
        await this.db.transaction(async tx => {
            const [existing] = await tx.select({ id: hoItem.id }).from(hoItem).where(eq(hoItem.id, dto.hoItemId)).limit(1);

            if (!existing) {
                throw new NotFoundException(`Item entry with ID ${dto.hoItemId} not found`);
            }

            await tx.insert(hoInOut).values({
                hoItemId: dto.hoItemId,
                movementType: "IN",
                qty: dto.qty.toFixed(2),
                price: dto.amount.toFixed(2),
                make: dto.make?.trim() || null,
                model: dto.model?.trim() || null,
                proof: dto.proof?.trim() || null,
                createdBy: userId,
            });

            await tx
                .update(hoItem)
                .set({
                    updatedBy: userId,
                    updatedAt: new Date(),
                })
                .where(eq(hoItem.id, dto.hoItemId));
        });

        return this.findById(dto.hoItemId);
    }

    async remove(id: number): Promise<void> {
        const [deleted] = await this.db.delete(hoItem).where(eq(hoItem.id, id)).returning({ id: hoItem.id });

        if (!deleted) {
            throw new NotFoundException(`Item entry with ID ${id} not found`);
        }
    }
}
