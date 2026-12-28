import { pgTable, bigserial, bigint, varchar, integer, numeric, timestamp, index, uniqueIndex } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

export const inventory = pgTable(
    "inventory",
    {
        id: bigserial("id", { mode: "number" }).primaryKey(),
        projectId: bigint("project_id", { mode: "number" }).notNull(),
        warehouseId: bigint("warehouse_id", { mode: "number" }),
        inventoryItemId: bigint("inventory_item_id", { mode: "number" }),
        itemCode: varchar("item_code", { length: 80 }),
        itemName: varchar("item_name", { length: 255 }).notNull(),
        hsn: varchar("hsn", { length: 100 }),
        unit: varchar("unit", { length: 20 }),
        price: numeric("price", { precision: 20, scale: 2 }).notNull(),
        gstRate: numeric("gst_rate", { precision: 5, scale: 2 }).notNull().default("0"),
        qty: numeric("qty", { precision: 20, scale: 2 }).notNull(),
        remainingQty: numeric("remaining_qty", { precision: 20, scale: 2 }).notNull(),
        reservedQty: numeric("reserved_qty", { precision: 20, scale: 2 }).notNull().default("0"),
        dispatchedQty: numeric("dispatched_qty", { precision: 20, scale: 2 }).notNull().default("0"),
        sourcePoId: bigint("source_po_id", { mode: "number" }),
        sourcePoProductId: bigint("source_po_product_id", { mode: "number" }),
        sourcePurchaseInvoiceId: bigint("source_purchase_invoice_id", { mode: "number" }),
        lineItem: integer("line_item"),
        createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
        updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    },
    table => [
        index("idx_inventory_project_id").on(table.projectId),
        index("idx_inventory_warehouse_id").on(table.warehouseId),
        uniqueIndex("idx_inventory_project_wh_item_hsn_price").on(table.projectId, table.warehouseId, table.itemName, sql`COALESCE(${table.hsn}, '')`, table.price),
    ]
);

export type Inventory = typeof inventory.$inferSelect;
export type NewInventory = typeof inventory.$inferInsert;
