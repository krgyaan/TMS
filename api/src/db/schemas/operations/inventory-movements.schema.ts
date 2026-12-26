import { pgTable, bigserial, bigint, varchar, numeric, timestamp, index, text } from "drizzle-orm/pg-core";
import { inventory } from "./inventory.schema";

export const inventoryMovements = pgTable(
    "inventory_movements",
    {
        id: bigserial("id", { mode: "number" }).primaryKey(),
        inventoryId: bigint("inventory_id", { mode: "number" }).references(() => inventory.id, { onDelete: "set null" }),
        projectId: bigint("project_id", { mode: "number" }).notNull(),
        movementType: varchar("movement_type", { length: 50 }).notNull(),
        direction: varchar("direction", { length: 10 }).notNull().default("in"),
        referenceType: varchar("reference_type", { length: 50 }),
        referenceId: bigint("reference_id", { mode: "number" }),
        referenceLineId: bigint("reference_line_id", { mode: "number" }),
        idempotencyKey: varchar("idempotency_key", { length: 160 }),
        warehouseId: bigint("warehouse_id", { mode: "number" }),
        fromProjectId: bigint("from_project_id", { mode: "number" }),
        toProjectId: bigint("to_project_id", { mode: "number" }),
        fromWarehouseId: bigint("from_warehouse_id", { mode: "number" }),
        toWarehouseId: bigint("to_warehouse_id", { mode: "number" }),
        poId: bigint("po_id", { mode: "number" }),
        qty: numeric("qty", { precision: 20, scale: 2 }).notNull(),
        balanceAfter: numeric("balance_after", { precision: 20, scale: 2 }),
        price: numeric("price", { precision: 20, scale: 2 }).notNull(),
        itemCode: varchar("item_code", { length: 80 }),
        itemName: varchar("item_name", { length: 255 }).notNull(),
        hsn: varchar("hsn", { length: 100 }),
        unit: varchar("unit", { length: 20 }),
        remarks: text("remarks"),
        createdBy: bigint("created_by", { mode: "number" }),
        createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    },
    table => [
        index("idx_im_project_id").on(table.projectId),
        index("idx_im_inventory_id").on(table.inventoryId),
        index("idx_im_movement_type").on(table.movementType),
        index("idx_im_warehouse_id").on(table.warehouseId),
        index("idx_im_from_warehouse_id").on(table.fromWarehouseId),
        index("idx_im_to_warehouse_id").on(table.toWarehouseId),
        index("idx_im_reference").on(table.referenceType, table.referenceId),
        index("idx_im_idempotency").on(table.idempotencyKey),
    ]
);

export type InventoryMovement = typeof inventoryMovements.$inferSelect;
export type NewInventoryMovement = typeof inventoryMovements.$inferInsert;
