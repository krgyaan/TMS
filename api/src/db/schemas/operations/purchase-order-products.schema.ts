import { pgTable, bigserial, bigint, text, varchar, integer, numeric, timestamp, index } from "drizzle-orm/pg-core";
import { inventoryItems } from "../accounts/inventory-items.schema";
import { purchaseOrders } from "./purchase-orders.schema";

export const purchaseOrderProducts = pgTable(
    "purchase_order_products",
    {
        id: bigserial("id", { mode: "number" }).primaryKey(),
        purchaseOrderId: bigint("purchase_order_id", { mode: "number" })
            .notNull()
            .references(() => purchaseOrders.id, { onDelete: "cascade" }),
        // Optional Item Master link; itemCode/hsnSac are snapshotted server-side.
        inventoryItemId: bigint("inventory_item_id", { mode: "number" }).references(() => inventoryItems.id, { onDelete: "set null" }),
        itemCode: varchar("item_code", { length: 80 }),
        description: text("description"),
        hsnSac: varchar("hsn_sac", { length: 100 }),
        qty: numeric("qty", { precision: 5, scale: 2 }).notNull(),
        unit: varchar("unit", { length: 20 }),
        rate: numeric("rate", { precision: 12, scale: 2 }).notNull(),
        taxableAmount: numeric("taxable_amount", { precision: 14, scale: 2 }).notNull(),
        gstRate: numeric("gst_rate", { precision: 5, scale: 2 }).notNull(),
        gstAmount: numeric("gst_amount", { precision: 14, scale: 2 }).notNull(),
        totalAmount: numeric("total_amount", { precision: 14, scale: 2 }).notNull(),
        createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
        updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    },
    table => [{ poIdx: index("idx_pop_purchase_order_id").on(table.purchaseOrderId) }]
);

export type PurchaseOrderProduct = typeof purchaseOrderProducts.$inferSelect;
export type NewPurchaseOrderProduct = typeof purchaseOrderProducts.$inferInsert;
