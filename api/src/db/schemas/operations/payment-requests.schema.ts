import { pgTable, bigserial, bigint, varchar, text, numeric, timestamp, jsonb, index, integer, check } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { beneficiaries } from "./beneficiaries.schema";

export const PAYMENT_REQUEST_SOURCES = ["po", "vwo", "fixed_expense_history"] as const;
export type PaymentRequestSource = (typeof PAYMENT_REQUEST_SOURCES)[number];

export const paymentRequests = pgTable(
    "project_payment_requests",
    {
        id: bigserial("id", { mode: "number" }).primaryKey(),
        projectId: bigint("project_id", { mode: "number" }),
        beneficiaryId: integer("beneficiary_id").references(() => beneficiaries.id),
        requestNo: varchar("request_no", { length: 255 }),
        partyName: varchar("party_name", { length: 255 }),
        accountNumber: varchar("account_number", { length: 100 }),
        bankName: varchar("bank_name", { length: 255 }),
        ifsc: varchar("ifsc", { length: 50 }),
        amount: numeric("amount", { precision: 20, scale: 2 }),
        fromAccount: varchar("from_account", { length: 255 }),
        paymentAgainst: varchar("payment_against", { length: 50 }),
        purchaseInvoiceId: bigint("purchase_invoice_id", { mode: "number" }),
        // Generic link to the linked PO, VWO or fixed-expense history cycle.
        // source_id has no FK because its target table depends on source.
        source: varchar("source", { length: 30 }),
        sourceId: bigint("source_id", { mode: "number" }),
        uploadedInvoiceFile: varchar("uploaded_invoice_file", { length: 500 }),
        poFile: varchar("po_file", { length: 500 }),
        paymentMode: varchar("payment_mode", { length: 50 }).notNull().default("BANK_TRANSFER"),
        portalLink: text("portal_link"),
        billFiles: jsonb("bill_files").notNull().default([]),
        uploadInvoice: jsonb("upload_invoice").notNull().default([]),
        uploadPI: jsonb("upload_pi").notNull().default([]),
        uploadInvoiceAfterPayment: jsonb("upload_invoice_after_payment").notNull().default([]),
        remark: text("remark"),
        utrNumber: text("utr_number"),
        rejectionReason: text("rejection_reason"),
        status: varchar("status", { length: 50 }).notNull().default("pending"),
        tdsPercentage: numeric("tds_percentage", { precision: 5, scale: 2 }),
        actualTdsDeducted: numeric("actual_tds_deducted", { precision: 14, scale: 2 }).default("0"),
        requestedBy: bigint("requested_by", { mode: "number" }),
        createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
        updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    },
    table => [
        index("idx_pr_request_no").on(table.requestNo),
        check(
            "chk_pr_source",
            sql`(${table.source} IS NULL AND ${table.sourceId} IS NULL) OR (${table.source} IN ('po', 'vwo', 'fixed_expense_history') AND ${table.sourceId} IS NOT NULL)`
        ),
        index("idx_pr_project_id").on(table.projectId),
        index("idx_pr_status").on(table.status),
        index("idx_pr_actual_tds").on(table.actualTdsDeducted),
        index("idx_pr_source_source_id").on(table.source, table.sourceId),
    ]
);

export type PaymentRequest = typeof paymentRequests.$inferSelect;
export type NewPaymentRequest = typeof paymentRequests.$inferInsert;
