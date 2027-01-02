import { sql } from "drizzle-orm";
import { bigserial, bigint, check, index, numeric, pgTable, text, timestamp, uniqueIndex, varchar } from "drizzle-orm/pg-core";
import { inventoryItems } from "@db/schemas/accounts/inventory-items.schema";
import { users } from "@db/schemas/auth/users.schema";
import { projects } from "@db/schemas/master/projects.schema";
import { vendorOrganizations } from "@db/schemas/vendors/vendor-organizations.schema";

export const hoItem = pgTable(
    "ho_item",
    {
        id: bigserial("id", { mode: "number" }).primaryKey(),
        itemCode: bigint("item_code", { mode: "number" })
            .references(() => inventoryItems.id, { onDelete: "restrict" }),
        itemDescription: varchar("item_description", { length: 500 }).notNull(),
        legacyItemName: text("legacy_item_name"),
        legacyHsn: text("legacy_hsn"),
        warehouse: varchar("warehouse", { length: 20 }).notNull(),
        projectId: bigint("project_id", { mode: "number" }).references(() => projects.id, { onDelete: "restrict" }),
        price: numeric("price", { precision: 20, scale: 2 }).notNull(),
        reservedQty: numeric("reserved_qty", { precision: 20, scale: 2 }).notNull().default("0"),
        dispatchedQty: numeric("dispatched_qty", { precision: 20, scale: 2 }).notNull().default("0"),
        createdBy: bigint("created_by", { mode: "number" }).references(() => users.id, { onDelete: "set null" }),
        updatedBy: bigint("updated_by", { mode: "number" }).references(() => users.id, { onDelete: "set null" }),
        createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
        updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    },
    table => [
        index("idx_ho_item_item_code").on(table.itemCode),
        index("idx_ho_item_warehouse").on(table.warehouse),
        index("idx_ho_item_project_id").on(table.projectId),
        check("chk_ho_item_warehouse", sql`${table.warehouse} IN ('HO', 'Project')`),
        check(
            "chk_ho_item_warehouse_project",
            sql`(${table.warehouse} = 'HO' AND ${table.projectId} IS NULL) OR (${table.warehouse} = 'Project' AND ${table.projectId} IS NOT NULL)`
        ),
        check("chk_ho_item_price_nonneg", sql`${table.price} >= 0`),
    ]
);

export const hoPackagingList = pgTable(
    "ho_packaging_list",
    {
        id: bigserial("id", { mode: "number" }).primaryKey(),
        plNumber: varchar("pl_number", { length: 30 }).notNull(),
        direction: varchar("direction", { length: 10 }).notNull(),
        destinationWarehouse: varchar("destination_warehouse", { length: 20 }),
        partyType: varchar("party_type", { length: 20 }).notNull(),
        vendorId: bigint("vendor_id", { mode: "number" }).references(() => vendorOrganizations.id, { onDelete: "set null" }),
        projectId: bigint("project_id", { mode: "number" }).references(() => projects.id, { onDelete: "set null" }),
        partyAddress: text("party_address"),
        proofFileUrl: text("proof_file_url"),
        subtotalTaxable: numeric("subtotal_taxable", { precision: 20, scale: 2 }).notNull().default("0.00"),
        totalGst: numeric("total_gst", { precision: 20, scale: 2 }).notNull().default("0.00"),
        grandTotal: numeric("grand_total", { precision: 20, scale: 2 }).notNull().default("0.00"),
        createdBy: bigint("created_by", { mode: "number" }).references(() => users.id, { onDelete: "set null" }),
        createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    },
    table => [
        uniqueIndex("uq_ho_packaging_list_pl_number").on(table.plNumber),
        index("idx_ho_packaging_list_direction").on(table.direction),
        index("idx_ho_packaging_list_created_at").on(table.createdAt),
        check("chk_ho_packaging_list_direction", sql`${table.direction} IN ('IN', 'OUT')`),
        check("chk_ho_packaging_list_party_type", sql`${table.partyType} IN ('VENDOR', 'PROJECT', 'OLD_STOCK')`),
    ]
);

export const hoInOut = pgTable(
    "ho_in_out",
    {
        id: bigserial("id", { mode: "number" }).primaryKey(),
        hoItemId: bigint("ho_item_id", { mode: "number" })
            .notNull()
            .references(() => hoItem.id, { onDelete: "cascade" }),
        packagingListId: bigint("packaging_list_id", { mode: "number" }).references(() => hoPackagingList.id, { onDelete: "set null" }),
        movementType: varchar("movement_type", { length: 10 }).notNull(),
        qty: numeric("qty", { precision: 20, scale: 2 }).notNull(),
        price: numeric("price", { precision: 20, scale: 2 }).notNull(),
        hsnSac: varchar("hsn_sac", { length: 100 }),
        unit: varchar("unit", { length: 40 }),
        rate: numeric("rate", { precision: 20, scale: 2 }),
        gstPercent: numeric("gst_percent", { precision: 5, scale: 2 }),
        taxableAmount: numeric("taxable_amount", { precision: 20, scale: 2 }),
        gstAmount: numeric("gst_amount", { precision: 20, scale: 2 }),
        totalAmount: numeric("total_amount", { precision: 20, scale: 2 }),
        make: varchar("make", { length: 255 }),
        model: varchar("model", { length: 255 }),
        proof: text("proof"),
        remark: text("remark"),
        createdBy: bigint("created_by", { mode: "number" }).references(() => users.id, { onDelete: "set null" }),
        createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    },
    table => [
        index("idx_ho_in_out_ho_item_id").on(table.hoItemId),
        index("idx_ho_in_out_packaging_list_id").on(table.packagingListId),
        index("idx_ho_in_out_movement_type").on(table.movementType),
        check("chk_ho_in_out_movement_type", sql`${table.movementType} IN ('IN', 'OUT')`),
        check("chk_ho_in_out_qty_pos", sql`${table.qty} > 0`),
        check("chk_ho_in_out_price_nonneg", sql`${table.price} >= 0`),
    ]
);

export type HoItem = typeof hoItem.$inferSelect;
export type NewHoItem = typeof hoItem.$inferInsert;
export type HoPackagingList = typeof hoPackagingList.$inferSelect;
export type NewHoPackagingList = typeof hoPackagingList.$inferInsert;
export type HoInOut = typeof hoInOut.$inferSelect;
export type NewHoInOut = typeof hoInOut.$inferInsert;
