import { pgTable, bigserial, bigint, varchar, numeric, date, timestamp, index, uniqueIndex, check } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { projects } from "@/db/schemas/master/projects.schema";
import { purchaseInvoices } from "./purchase-invoices.schema";

export const gst2bReco = pgTable(
    "gst2b_reco",
    {
        id: bigserial("id", { mode: "number" }).primaryKey(),
        projectId: bigint("project_id", { mode: "number" }).references(() => projects.id),
        source: varchar("source", { length: 30 }).notNull(),
        sourceId: bigint("source_id", { mode: "number" }).notNull(),
        invoiceId: bigint("invoice_id", { mode: "number" }).references(() => purchaseInvoices.id),
        invoiceDate: date("invoice_date").notNull(),
        invoiceUploadedAt: timestamp("invoice_uploaded_at").notNull(),
        gstAmount: numeric("gst_amount", { precision: 14, scale: 2 }).notNull(),
        createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    },
    table => [
        index("idx_gr_source_source_id").on(table.source, table.sourceId),
        index("idx_gr_invoice_id").on(table.invoiceId),
        index("idx_gr_invoice_date").on(table.invoiceDate),
        index("idx_gr_project_id").on(table.projectId),
        uniqueIndex("uq_gr_invoice_id").on(table.invoiceId),
        uniqueIndex("uq_gr_fixed_expense_source_id")
            .on(table.sourceId)
            .where(sql`${table.source} = 'fixed_expense_history'`),
        check("chk_gr_source", sql`${table.source} IN ('po', 'vwo', 'fixed_expense_history')`),
    ]
);

export type Gst2bReco = typeof gst2bReco.$inferSelect;
export type NewGst2bReco = typeof gst2bReco.$inferInsert;
