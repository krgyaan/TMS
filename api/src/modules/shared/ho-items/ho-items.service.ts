import { BadRequestException, Injectable, Logger, NotFoundException } from "@nestjs/common";
import { GROUPS } from "@/config/groups";
import { OperationNotificationService, type HoWarehouseInItemData } from "@/modules/operations/operation-notification.service";
import type {
    CreateHoInBatchDto,
    CreateHoItemDto,
    CreateHoOutBatchDto,
    HoItemListQueryDto,
    HoTodayMovementsQueryDto,
    HoWarehouse,
    UpdateHoItemDto,
} from "./dto/ho-items.dto";
import { HoItemsRepository, type RawJoinedHoItemRow } from "./ho-items.repository";
import { HoMovementsAggregator, type HoTodayItemGroupRow, type HoTodayMovementRow, type HoTodayMovementsResult } from "./ho-movements-aggregator";
import { HoStockCalculator } from "./ho-stock-calculator";

export type { HoTodayItemGroupRow, HoTodayMovementRow, HoTodayMovementsResult };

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

/**
 * Orchestrator for HO Warehouse operations.
 * Delegates math to HoStockCalculator, IST grouping to HoMovementsAggregator,
 * and persistence to HoItemsRepository. Triggers WhatsApp notifications
 * fire-and-forget after DB transaction commit so HTTP responses never block.
 */
@Injectable()
export class HoItemsService {
    private readonly logger = new Logger(HoItemsService.name);

    constructor(
        private readonly repository: HoItemsRepository,
        private readonly calculator: HoStockCalculator,
        private readonly aggregator: HoMovementsAggregator,
        private readonly operationNotification: OperationNotificationService
    ) {}

    private notifyHoInFireAndForget(items: HoWarehouseInItemData[], userId: number | null): void {
        if (items.length === 0) return;
        this.logger.log(`Attempting HOSTORE WhatsApp send -> ${GROUPS.HOSTORE} (${items.length} item${items.length === 1 ? "" : "s"})`);
        void this.operationNotification
            .notifyHoWarehouseIn({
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
            itemCode: Number(row.itemCode),
            itemCodeLabel: row.itemCodeLabel ?? String(row.itemCode),
            itemName: row.itemName ?? null,
            itemDescription: row.itemDescription,
            uom: row.uom ?? null,
            warehouse: row.warehouse === "Project" ? "Project" : "HO",
            projectId: row.projectId !== null ? Number(row.projectId) : null,
            projectName: row.projectName ?? null,
            projectCode: row.projectCode ?? null,
            qty: this.calculator.roundQty(row.qty),
            price: Number(row.price),
            createdBy: row.createdBy !== null ? Number(row.createdBy) : null,
            updatedBy: row.updatedBy !== null ? Number(row.updatedBy) : null,
            createdAt: row.createdAt,
            updatedAt: row.updatedAt,
        };
    }

    private async requireInventoryItem(itemId: number) {
        const item = await this.repository.findInventoryItemById(itemId);
        if (!item) {
            throw new BadRequestException(`Item Master entry with ID ${itemId} does not exist`);
        }
        return item;
    }

    private async requireProject(projectId: number) {
        const project = await this.repository.findProjectById(projectId);
        if (!project) {
            throw new BadRequestException(`Project with ID ${projectId} does not exist`);
        }
        return project;
    }

    async findAll(filters: HoItemListQueryDto): Promise<PaginatedHoItemsResult> {
        const { rows, total } = await this.repository.findAll(filters);
        return {
            data: rows.map(row => this.mapRow(row)),
            meta: {
                total,
                page: filters.page,
                limit: filters.limit,
                totalPages: Math.max(1, Math.ceil(total / filters.limit)),
            },
        };
    }

    async findTodayMovements(filters: HoTodayMovementsQueryDto): Promise<HoTodayMovementsResult> {
        const { start, end } = this.aggregator.resolveIstDayBounds(filters.date);

        if (filters.groupBy === "item") {
            const allRows = await this.repository.findMovementsByBounds(filters, start, end);
            return this.aggregator.groupByItem(allRows, filters.page, filters.limit);
        }

        const offset = (filters.page - 1) * filters.limit;
        const [summaryRow, rows] = await Promise.all([
            this.repository.findMovementsSummaryByBounds(filters, start, end),
            this.repository.findMovementsByBounds(filters, start, end, { limit: filters.limit, offset }),
        ]);

        const total = Number(summaryRow.totalMovements ?? 0);
        return {
            data: rows.map(row => this.aggregator.mapMovementRow(row)),
            summary: {
                totalInQty: this.calculator.roundQty(summaryRow.totalInQty ?? 0),
                totalOutQty: this.calculator.roundQty(summaryRow.totalOutQty ?? 0),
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

    async findById(id: number): Promise<HoItemRow> {
        const row = await this.repository.findById(id);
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

        const formattedQty = this.calculator.formatDecimal(dto.qty);
        const formattedPrice = this.calculator.formatDecimal(dto.price);
        const trimmedDescription = dto.itemDescription.trim();

        const created = await this.repository.transaction(async tx => {
            const insertedItem = await this.repository.insertHoItem(tx, {
                itemCode: itemMeta.id,
                itemDescription: trimmedDescription,
                warehouse: dto.warehouse,
                projectId: normalizedProjectId,
                price: formattedPrice,
                createdBy: userId,
                updatedBy: userId,
            });

            await this.repository.insertLedgerEntries(tx, {
                hoItemId: insertedItem.id,
                movementType: "IN",
                qty: formattedQty,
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

        const nextPrice = dto.price !== undefined ? this.calculator.formatDecimal(dto.price) : this.calculator.formatDecimal(existing.price);

        const { updated, freshQty } = await this.repository.transaction(async tx => {
            const lockedItem = await this.repository.lockItemById(tx, id);
            if (!lockedItem) {
                throw new NotFoundException(`Item entry with ID ${id} not found`);
            }

            const updatedRow = await this.repository.updateItemById(tx, id, {
                itemCode: itemMeta.id,
                itemDescription: dto.itemDescription !== undefined ? dto.itemDescription.trim() : existing.itemDescription,
                warehouse: nextWarehouse,
                projectId: nextProjectId,
                price: nextPrice,
                updatedBy: userId,
                updatedAt: new Date(),
            });

            if (!updatedRow) {
                throw new NotFoundException(`Item entry with ID ${id} not found`);
            }

            const [balanceRow] = await this.repository.findBalancesByItemIds(tx, [id]);
            const currentQty = balanceRow?.qty ?? existing.qty;
            let finalUnits = this.calculator.toUnits(currentQty);

            if (dto.qty !== undefined) {
                const adjustment = this.calculator.computeAdjustment(currentQty, dto.qty);
                if (adjustment) {
                    await this.repository.insertLedgerEntries(tx, {
                        hoItemId: id,
                        movementType: adjustment.movementType,
                        qty: adjustment.qty,
                        price: nextPrice,
                        remark: "Manual quantity adjustment",
                        createdBy: userId,
                    });
                    finalUnits = adjustment.finalUnits;
                }
            }

            return {
                updated: updatedRow,
                freshQty: this.calculator.formatUnits(finalUnits),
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
        const batchProof = dto.proof?.trim() || null;

        await this.repository.transaction(async tx => {
            const directHoMeta = new Map<number, { itemCodeLabel: string; itemDescription: string; warehouse: HoWarehouse }>();
            if (directHoIds.length > 0) {
                const existingRows = await this.repository.findExistingHoItemsWithMeta(tx, directHoIds);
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
                const invRows = await this.repository.findInventoryItemsByIds(tx, invIds);
                const invMap = new Map(invRows.map(row => [Number(row.id), row]));
                const missingInv = invIds.find(id => !invMap.has(id));
                if (missingInv !== undefined) {
                    throw new BadRequestException(`Item Master entry with ID ${missingInv} does not exist`);
                }
                for (const row of invRows) {
                    invMetaMap.set(Number(row.id), { itemCodeLabel: row.itemCode ?? String(row.id), itemName: row.itemName });
                }

                const existingHoForInv = await this.repository.findExistingHoItemsByInventoryIds(tx, invIds);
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

                    const insertedHoRows = await this.repository.insertHoItems(
                        tx,
                        missingHoInvIds.map(invId => ({
                            itemCode: invId,
                            itemDescription: invMap.get(invId)!.itemName,
                            warehouse: "HO" as const,
                            projectId: null,
                            price: this.calculator.formatDecimal(amountByInvId.get(invId) ?? 0),
                            createdBy: userId,
                            updatedBy: userId,
                        }))
                    );

                    for (const row of insertedHoRows) {
                        hoByInventoryId.set(Number(row.itemCode), Number(row.id));
                    }
                }
            }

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
                    qty: this.calculator.formatDecimal(item.qty),
                    price: this.calculator.formatDecimal(item.amount),
                    make: item.make?.trim() || null,
                    model: item.model?.trim() || null,
                    proof: item.proof?.trim() || batchProof,
                    createdBy: userId,
                };
            });

            await this.repository.insertLedgerEntries(tx, ledgerValues);
            await this.repository.touchHoItems(tx, [...new Set(touchedHoIds)], userId);
        });

        this.notifyHoInFireAndForget(notificationItems, userId);

        return { count: dto.items.length, hoItemIds: [...new Set(touchedHoIds)] };
    }

    async recordOutBatch(dto: CreateHoOutBatchDto, userId: number | null = null): Promise<{ count: number; hoItemIds: number[] }> {
        const uniqueIds = [...new Set(dto.items.map(item => item.hoItemId))].sort((a, b) => a - b);

        await this.repository.transaction(async tx => {
            const lockedRows = await this.repository.lockItemsForUpdate(tx, uniqueIds);
            const rowMap = new Map(lockedRows.map(row => [Number(row.id), row]));
            const missingId = uniqueIds.find(id => !rowMap.has(id));
            if (missingId !== undefined) {
                throw new NotFoundException(`Item entry with ID ${missingId} not found`);
            }

            const qtyRows = await this.repository.findBalancesByItemIds(tx, uniqueIds);
            const availableUnitsByItem = new Map(qtyRows.map(row => [Number(row.hoItemId), this.calculator.toUnits(row.qty)]));

            this.calculator.assertSufficientStock(dto.items, rowMap, availableUnitsByItem);

            await this.repository.insertLedgerEntries(
                tx,
                dto.items.map(item => {
                    const row = rowMap.get(item.hoItemId)!;
                    const price = item.amount !== undefined ? item.amount : Number(row.price);
                    return {
                        hoItemId: item.hoItemId,
                        movementType: "OUT" as const,
                        qty: this.calculator.formatDecimal(item.qty),
                        price: this.calculator.formatDecimal(price),
                        remark: item.remark?.trim() || null,
                        createdBy: userId,
                    };
                })
            );

            await this.repository.touchHoItems(tx, uniqueIds, userId);
        });

        return { count: dto.items.length, hoItemIds: uniqueIds };
    }

    async remove(id: number): Promise<void> {
        await this.repository.transaction(async tx => {
            const deleted = await this.repository.deleteById(tx, id);
            if (!deleted) {
                throw new NotFoundException(`Item entry with ID ${id} not found`);
            }
        });
    }
}
