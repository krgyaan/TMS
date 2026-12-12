import { pgTable, bigserial, bigint, varchar, text, timestamp, integer, numeric, jsonb, index, check } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { inventoryItems } from "@db/schemas/accounts/inventory-items.schema";
import { users } from "@db/schemas/auth/users.schema";
import { projects } from "@db/schemas/master/projects.schema";

// RFQs
// Scope: a row belongs to exactly one of a tender (Tendering) or a project
// (Operations). `tender_id` is nullable so Operations RFQs never leak into
// tender-scoped queries, reports, timers or status history.
export const rfqs = pgTable(
    "rfqs",
    {
        id: bigserial("id", { mode: "number" }).primaryKey(),
        tenderId: bigint("tender_id", { mode: "number" }),
        projectId: bigint("project_id", { mode: "number" }).references(() => projects.id, { onDelete: "cascade" }),
        createdBy: bigint("created_by", { mode: "number" }).references(() => users.id, { onDelete: "set null" }),
        dueDate: timestamp("due_date", { withTimezone: true }),
        docList: text("doc_list"),
        requestedOrganization: varchar("requested_organization", { length: 255 }),
        requestedVendor: varchar("requested_vendor", { length: 255 }),
        createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
        updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow(),
    },
    table => ({
        projectIdx: index("idx_rfqs_project_id").on(table.projectId),
        scopeCheck: check("rfqs_scope_check", sql`(${table.tenderId} IS NULL) <> (${table.projectId} IS NULL)`),
    })
);

// RFQ Items
export const rfqItems = pgTable(
    "rfq_items",
    {
        id: bigserial("id", { mode: "number" }).primaryKey(),
        rfqId: bigint("rfq_id", { mode: "number" }).notNull(),
        // Optional Item Master link; itemCode/hsnSac are snapshotted server-side.
        inventoryItemId: bigint("inventory_item_id", { mode: "number" }).references(() => inventoryItems.id, { onDelete: "set null" }),
        itemCode: varchar("item_code", { length: 80 }),
        hsnSac: varchar("hsn_sac", { length: 100 }),
        requirement: text("requirement").notNull(),
        unit: varchar("unit", { length: 64 }),
        qty: numeric("qty"),
        createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
        updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow(),
    },
    table => ({
        inventoryItemIdx: index("idx_rfq_items_inventory_item").on(table.inventoryItemId),
    })
);

// Unified RFQ Documents
export const rfqDocuments = pgTable("rfq_documents", {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    rfqId: bigint("rfq_id", { mode: "number" }).notNull(),
    docType: varchar("doc_type", { length: 50 }).notNull(),
    path: text("path").notNull(),
    metadata: jsonb("metadata").default("{}"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
});

// RFQ Responses (one per vendor per RFQ)
export const rfqResponses = pgTable("rfq_responses", {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    rfqId: bigint("rfq_id", { mode: "number" }).notNull(),
    responseStatus: bigint("response_status", { mode: "number" }),
    organizationId: bigint("organization_id", { mode: "number" }),
    vendorId: bigint("vendor_id", { mode: "number" }).notNull(),
    receiptDatetime: timestamp("receipt_datetime", { withTimezone: true }).notNull(),
    gstPercentage: numeric("gst_percentage", { precision: 5, scale: 2 }),
    gstType: varchar("gst_type", { length: 50 }),
    deliveryTime: integer("delivery_time"),
    freightType: varchar("freight_type", { length: 50 }),
    notes: text("notes"),
    remarks: text("remarks"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow(),
});

// Line-level item pricing per version
export const rfqResponseItems = pgTable("rfq_response_items", {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    rfqResponseId: bigint("rfq_response_id", { mode: "number" }).notNull(),
    rfqItemId: bigint("item_id", { mode: "number" }).notNull(),
    requirement: text("requirement").notNull(),
    unit: varchar("unit", { length: 64 }),
    qty: numeric("qty"),
    unitPrice: numeric("unit_price", { precision: 15, scale: 2 }),
    totalPrice: numeric("total_price", { precision: 15, scale: 2 }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
});

// Documents in responses (optional)
export const rfqResponseDocuments = pgTable("rfq_response_documents", {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    rfqResponseId: bigint("rfq_response_id", { mode: "number" }).notNull(),
    docType: varchar("doc_type", { length: 50 }).notNull(),
    path: varchar("path", { length: 255 }).notNull(),
    metadata: jsonb("metadata").default("{}"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
});

export type NewRfq = typeof rfqs.$inferInsert;
export type NewRfqItem = typeof rfqItems.$inferInsert;
export type NewRfqDocument = typeof rfqDocuments.$inferInsert;
export type NewRfqResponse = typeof rfqResponses.$inferInsert;
export type NewRfqResponseItem = typeof rfqResponseItems.$inferInsert;
export type NewRfqResponseDocument = typeof rfqResponseDocuments.$inferInsert;
