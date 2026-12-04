import { BadRequestException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import { and, asc, desc, eq, ilike, or, sql, type SQL } from "drizzle-orm";
import { DRIZZLE } from "@db/database.module";
import type { DbInstance } from "@db";
import { hoInOut, hoItem } from "@db/schemas/shared/ho-item.schema";
import { projects } from "@db/schemas/master/projects.schema";
import type { CreateHoItemDto, HoItemListQueryDto, HoWarehouse, UpdateHoItemDto } from "./dto/ho-items.dto";

export interface HoItemRow {
    id: number;
    itemCode: string;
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
    itemCode: string;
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

const netQtySql = sql<string>`COALESCE((
    SELECT SUM(
        CASE
            WHEN ${hoInOut.movementType} = 'IN' THEN ${hoInOut.qty}
            WHEN ${hoInOut.movementType} = 'OUT' THEN -${hoInOut.qty}
            ELSE 0
        END
    )
    FROM ${hoInOut}
    WHERE ${hoInOut.hoItemId} = ${hoItem.id}
), 0)`;

@Injectable()
export class HoItemsService {
    constructor(@Inject(DRIZZLE) private readonly db: DbInstance) {}

    private mapRow(row: RawJoinedRow): HoItemRow {
        return {
            id: Number(row.id),
            itemCode: row.itemCode,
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
                ilike(hoItem.itemCode, pattern),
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

        const orderColumn =
            filters.sortBy === "id"
                ? hoItem.id
                : filters.sortBy === "itemCode"
                  ? hoItem.itemCode
                  : filters.sortBy === "itemDescription"
                    ? hoItem.itemDescription
                    : filters.sortBy === "warehouse"
                      ? hoItem.warehouse
                      : filters.sortBy === "projectName"
                        ? projects.projectName
                        : filters.sortBy === "qty"
                          ? netQtySql
                          : filters.sortBy === "price"
                            ? hoItem.price
                            : filters.sortBy === "updatedAt"
                              ? hoItem.updatedAt
                              : hoItem.createdAt;

        const [countRows, rows] = await Promise.all([
            this.db
                .select({ total: sql<number>`count(*)::int` })
                .from(hoItem)
                .leftJoin(projects, eq(projects.id, hoItem.projectId))
                .where(whereClause),
            this.db
                .select({
                    id: hoItem.id,
                    itemCode: hoItem.itemCode,
                    itemDescription: hoItem.itemDescription,
                    warehouse: hoItem.warehouse,
                    projectId: hoItem.projectId,
                    projectName: projects.projectName,
                    projectCode: projects.projectCode,
                    qty: netQtySql,
                    price: hoItem.price,
                    createdBy: hoItem.createdBy,
                    updatedBy: hoItem.updatedBy,
                    createdAt: hoItem.createdAt,
                    updatedAt: hoItem.updatedAt,
                })
                .from(hoItem)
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
                itemDescription: hoItem.itemDescription,
                warehouse: hoItem.warehouse,
                projectId: hoItem.projectId,
                projectName: projects.projectName,
                projectCode: projects.projectCode,
                qty: netQtySql,
                price: hoItem.price,
                createdBy: hoItem.createdBy,
                updatedBy: hoItem.updatedBy,
                createdAt: hoItem.createdAt,
                updatedAt: hoItem.updatedAt,
            })
            .from(hoItem)
            .leftJoin(projects, eq(projects.id, hoItem.projectId))
            .where(eq(hoItem.id, id))
            .limit(1);

        if (!row) {
            throw new NotFoundException(`Item entry with ID ${id} not found`);
        }

        return this.mapRow(row);
    }

    async create(dto: CreateHoItemDto, userId: number | null = null): Promise<HoItemRow> {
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
                    itemCode: dto.itemCode.trim(),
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
            projectName: projectMeta?.projectName ?? null,
            projectCode: projectMeta?.projectCode ?? null,
        });
    }

    async update(id: number, dto: UpdateHoItemDto, userId: number | null = null): Promise<HoItemRow> {
        const existing = await this.findById(id);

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
                itemCode: dto.itemCode !== undefined ? dto.itemCode.trim() : existing.itemCode,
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
            projectName: projectMeta?.projectName ?? null,
            projectCode: projectMeta?.projectCode ?? null,
        });
    }

    async remove(id: number): Promise<void> {
        const [deleted] = await this.db.delete(hoItem).where(eq(hoItem.id, id)).returning({ id: hoItem.id });

        if (!deleted) {
            throw new NotFoundException(`Item entry with ID ${id} not found`);
        }
    }
}
