import { pgTable, bigserial, bigint, varchar, numeric, date, timestamp, index, uniqueIndex, check } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { projects } from "@/db/schemas/master/projects.schema";
import { paymentRequests } from "@/db/schemas/operations/payment-requests.schema";

export const tdsReturns = pgTable(
    "tds_returns",
    {
        id: bigserial("id", { mode: "number" }).primaryKey(),
        projectId: bigint("project_id", { mode: "number" }).references(() => projects.id),
        source: varchar("source", { length: 30 }).notNull(),
        sourceId: bigint("source_id", { mode: "number" }).notNull(),
        prId: bigint("pr_id", { mode: "number" })
            .notNull()
            .references(() => paymentRequests.id),
        tdsAmount: numeric("tds_amount", { precision: 14, scale: 2 }).notNull(),
        tdsReturnDate: date("tds_return_date").notNull(),
        invoiceDate: date("invoice_date"),
        invoiceUploadedAt: timestamp("invoice_uploaded_at"),
        createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    },
    table => [
        index("idx_tr_source_source_id").on(table.source, table.sourceId),
        index("idx_tr_pr_id").on(table.prId),
        index("idx_tr_return_date").on(table.tdsReturnDate),
        index("idx_tr_project_id").on(table.projectId),
        uniqueIndex("uq_tr_pr_id").on(table.prId),
        check("chk_tr_source", sql`${table.source} IN ('po', 'vwo', 'fixed_expense')`),
    ]
);

export type TdsReturn = typeof tdsReturns.$inferSelect;
export type NewTdsReturn = typeof tdsReturns.$inferInsert;
