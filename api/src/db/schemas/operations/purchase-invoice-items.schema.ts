import { bigserial, bigint, varchar, text, numeric, timestamp, index, pgTable } from "drizzle-orm/pg-core";
import { purchaseInvoices } from "./purchase-invoices.schema";
import { purchaseOrderProducts } from "./purchase-order-products.schema";
import { vendorWorkOrderItems } from "./vendor-work-order-items.schema";

export const purchaseInvoiceItems = pgTable(
    "purchase_invoice_items",
    {
        id: bigserial("id", { mode: "number" }).primaryKey(),
        purchaseInvoiceId: bigint("purchase_invoice_id", { mode: "number" })
            .notNull()
            .references(() => purchaseInvoices.id, { onDelete: "cascade" }),
        purchaseOrderProductId: bigint("purchase_order_product_id", { mode: "number" })
            .references(() => purchaseOrderProducts.id, { onDelete: "set null" }),
        vendorWorkOrderItemId: bigint("vendor_work_order_item_id", { mode: "number" })
            .references(() => vendorWorkOrderItems.id, { onDelete: "set null" }),
        description: text("description"),
        hsnSac: varchar("hsn_sac", { length: 100 }),
        unit: varchar("unit", { length: 20 }),
        qtyReceived: numeric("qty_received", { precision: 10, scale: 2 }).notNull(),
        rate: numeric("rate", { precision: 12, scale: 2 }).notNull(),
        gstRate: numeric("gst_rate", { precision: 5, scale: 2 }).notNull(),
        taxableAmount: numeric("taxable_amount", { precision: 14, scale: 2 }).notNull(),
        gstAmount: numeric("gst_amount", { precision: 14, scale: 2 }).notNull(),
        totalAmount: numeric("total_amount", { precision: 14, scale: 2 }).notNull(),
        createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
        updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    },
    table => [
        index("idx_pii_invoice_id").on(table.purchaseInvoiceId),
        index("idx_pii_po_product_id").on(table.purchaseOrderProductId),
        index("idx_pii_vwo_item_id").on(table.vendorWorkOrderItemId),
    ],
);

export type PurchaseInvoiceItem = typeof purchaseInvoiceItems.$inferSelect;
export type NewPurchaseInvoiceItem = typeof purchaseInvoiceItems.$inferInsert;
