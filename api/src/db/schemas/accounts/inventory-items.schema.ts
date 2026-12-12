import { boolean, bigserial, bigint, index, integer, jsonb, numeric, pgTable, text, timestamp, uniqueIndex, varchar } from "drizzle-orm/pg-core";
import { teams } from "@db/schemas/master/teams.schema";
import { users } from "@db/schemas/auth/users.schema";

export const inventoryItems = pgTable(
    "inventory_items",
    {
        id: bigserial("id", { mode: "number" }).primaryKey(),
        itemCode: varchar("item_code", { length: 80 }).notNull().unique(),
        itemGroup: varchar("item_group", { length: 40 }),
        teamId: bigint("team_id", { mode: "number" }).references(() => teams.id),
        category: varchar("category", { length: 80 }),
        modelNumber: varchar("model_number", { length: 120 }),
        makeBrand: varchar("make_brand", { length: 120 }),
        createdBy: bigint("created_by", { mode: "number" }).references(() => users.id, { onDelete: "set null" }),
        updatedBy: bigint("updated_by", { mode: "number" }).references(() => users.id, { onDelete: "set null" }),
        itemName: varchar("item_name", { length: 120 }).notNull(),
        itemType: varchar("item_type", { length: 80 }),
        description: varchar("description", { length: 500 }),
        unit: varchar("unit", { length: 80 }).notNull(),
        conversionUnit: varchar("conversion_unit", { length: 80 }),
        conversionFactor: numeric("conversion_factor", { precision: 20, scale: 10 }),
        hsnCode: varchar("hsn_code", { length: 30 }),
        isActive: boolean("is_active").notNull().default(true),
        deletedAt: timestamp("deleted_at", { withTimezone: true }),
        createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
        updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    },
    table => ({
        categoryIdx: index("inventory_items_category_idx").on(table.category),
        createdByIdx: index("inventory_items_created_by_idx").on(table.createdBy),
    })
);

export const inventoryItemSpecifications = pgTable(
    "inventory_item_specifications",
    {
        id: bigserial("id", { mode: "number" }).primaryKey(),
        itemId: bigint("item_id", { mode: "number" })
            .notNull()
            .references(() => inventoryItems.id, { onDelete: "cascade" }),
        specKey: varchar("spec_key", { length: 80 }).notNull(),
        specValue: varchar("spec_value", { length: 255 }).notNull(),
        numericValue: numeric("numeric_value", { precision: 20, scale: 6 }),
        unitSuffix: varchar("unit_suffix", { length: 40 }),
        createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
        updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    },
    table => ({
        itemKeyUnique: uniqueIndex("inventory_item_specs_item_key_uidx").on(table.itemId, table.specKey),
        keyValueIdx: index("inventory_item_specs_key_value_idx").on(table.specKey, table.specValue),
    })
);

export const itemTemplates = pgTable(
    "item_templates",
    {
        id: bigserial("id", { mode: "number" }).primaryKey(),
        itemGroup: varchar("item_group", { length: 20 }).notNull(),
        category: varchar("category", { length: 80 }).notNull(),
        itemName: varchar("item_name", { length: 120 }).notNull(),
        codeTemplate: varchar("code_template", { length: 200 }),
        defaultHsn: varchar("default_hsn", { length: 30 }),
        defaultHsnByField: jsonb("default_hsn_by_field").$type<Record<string, Record<string, string>>>(),
        defaultUnit: varchar("default_unit", { length: 80 }),
        unitOptions: text("unit_options"),
        unitOptionsByField: jsonb("unit_options_by_field").$type<Record<string, Record<string, string[]>>>(),
        defaultUnitByField: jsonb("default_unit_by_field").$type<Record<string, Record<string, string>>>(),
        conversionPairs: text("conversion_pairs"),
        conversionPairsByField: jsonb("conversion_pairs_by_field").$type<Record<string, Record<string, { from: string; to: string }[]>>>(),
        pending: boolean("pending").notNull().default(false),
        hsnNotApplicable: boolean("hsn_not_applicable").notNull().default(false),
        sortOrder: integer("sort_order").notNull().default(0),
        isActive: boolean("is_active").notNull().default(true),
        createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
        updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    },
    table => ({
        categoryItemUnique: uniqueIndex("item_templates_category_item_uidx").on(table.category, table.itemName),
        groupCategoryIdx: index("item_templates_group_category_idx").on(table.itemGroup, table.category),
    })
);

export const itemTemplateFields = pgTable(
    "item_template_fields",
    {
        id: bigserial("id", { mode: "number" }).primaryKey(),
        templateId: bigint("template_id", { mode: "number" })
            .notNull()
            .references(() => itemTemplates.id, { onDelete: "cascade" }),
        fieldKey: varchar("field_key", { length: 80 }).notNull(),
        label: varchar("label", { length: 120 }).notNull(),
        kind: varchar("kind", { length: 20 }).notNull(),
        isRequired: boolean("is_required").notNull().default(false),
        options: text("options"),
        minValue: numeric("min_value", { precision: 20, scale: 6 }),
        minExclusive: boolean("min_exclusive").notNull().default(false),
        maxValue: numeric("max_value", { precision: 20, scale: 6 }),
        isInteger: boolean("is_integer").notNull().default(false),
        suffix: varchar("suffix", { length: 40 }),
        listColumn: varchar("list_column", { length: 40 }),
        visibilityRules: text("visibility_rules"),
        sortOrder: integer("sort_order").notNull().default(0),
        createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
        updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    },
    table => ({
        templateFieldUnique: uniqueIndex("item_template_fields_template_key_uidx").on(table.templateId, table.fieldKey),
        templateSortIdx: index("item_template_fields_template_sort_idx").on(table.templateId, table.sortOrder),
    })
);

export type InventoryItemRow = typeof inventoryItems.$inferSelect;
export type InventoryItem = InventoryItemRow & {
    specifications: Record<string, string>;
    conversion: Record<string, string>;
};
export type NewInventoryItem = typeof inventoryItems.$inferInsert;
export type InventoryItemSpecification = typeof inventoryItemSpecifications.$inferSelect;
export type NewInventoryItemSpecification = typeof inventoryItemSpecifications.$inferInsert;
export type ItemTemplate = typeof itemTemplates.$inferSelect;
export type NewItemTemplate = typeof itemTemplates.$inferInsert;
export type ItemTemplateField = typeof itemTemplateFields.$inferSelect;
export type NewItemTemplateField = typeof itemTemplateFields.$inferInsert;
