import { sql } from "drizzle-orm";
import { bigserial, bigint, check, index, numeric, pgTable, text, timestamp, varchar } from "drizzle-orm/pg-core";
import { inventoryItems } from "@db/schemas/accounts/inventory-items.schema";
import { users } from "@db/schemas/auth/users.schema";
import { projects } from "@db/schemas/master/projects.schema";

export const hoItem = pgTable(
    "ho_item",
    {
        id: bigserial("id", { mode: "number" }).primaryKey(),
        itemCode: bigint("item_code", { mode: "number" })
            .notNull()
            .references(() => inventoryItems.id, { onDelete: "restrict" }),
        itemDescription: varchar("item_description", { length: 500 }).notNull(),
        warehouse: varchar("warehouse", { length: 20 }).notNull(),
        projectId: bigint("project_id", { mode: "number" }).references(() => projects.id, { onDelete: "restrict" }),
        price: numeric("price", { precision: 20, scale: 2 }).notNull(),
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

export const hoInOut = pgTable(
    "ho_in_out",
    {
        id: bigserial("id", { mode: "number" }).primaryKey(),
        hoItemId: bigint("ho_item_id", { mode: "number" })
            .notNull()
            .references(() => hoItem.id, { onDelete: "cascade" }),
        movementType: varchar("movement_type", { length: 10 }).notNull(),
        qty: numeric("qty", { precision: 20, scale: 2 }).notNull(),
        price: numeric("price", { precision: 20, scale: 2 }).notNull(),
        make: varchar("make", { length: 255 }),
        model: varchar("model", { length: 255 }),
        proof: text("proof"),
        remark: text("remark"),
        createdBy: bigint("created_by", { mode: "number" }).references(() => users.id, { onDelete: "set null" }),
        createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    },
    table => [
        index("idx_ho_in_out_ho_item_id").on(table.hoItemId),
        index("idx_ho_in_out_movement_type").on(table.movementType),
        check("chk_ho_in_out_movement_type", sql`${table.movementType} IN ('IN', 'OUT')`),
        check("chk_ho_in_out_qty_pos", sql`${table.qty} > 0`),
        check("chk_ho_in_out_price_nonneg", sql`${table.price} >= 0`),
    ]
);

export type HoItem = typeof hoItem.$inferSelect;
export type NewHoItem = typeof hoItem.$inferInsert;
export type HoInOut = typeof hoInOut.$inferSelect;
export type NewHoInOut = typeof hoInOut.$inferInsert;
