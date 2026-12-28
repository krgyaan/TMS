import { sql } from "drizzle-orm";
import { bigint, bigserial, date, index, integer, pgTable, text, timestamp, uniqueIndex, varchar } from "drizzle-orm/pg-core";
import { saleInvoices } from "../operations/sale-invoices.schema";

/**
 * Every Sandbox HTTP call, successful or not. Payloads and credentials are
 * never stored; only routing metadata, identifiers and error codes.
 */
export const sandboxApiLogs = pgTable(
    "sandbox_api_logs",
    {
        id: bigserial("id", { mode: "number" }).primaryKey(),
        environment: varchar("environment", { length: 20 }).notNull(),
        operation: varchar("operation", { length: 100 }).notNull(),
        endpoint: varchar("endpoint", { length: 255 }).notNull(),
        method: varchar("method", { length: 10 }).notNull(),
        status: varchar("status", { length: 20 }).notNull(),
        httpStatus: integer("http_status"),
        latencyMs: integer("latency_ms"),
        providerTransactionId: varchar("provider_transaction_id", { length: 100 }),
        errorCode: varchar("error_code", { length: 50 }),
        errorMessage: text("error_message"),
        createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    },
    table => [
        index("idx_sandbox_api_logs_operation").on(table.operation, table.createdAt),
        index("idx_sandbox_api_logs_status").on(table.status, table.createdAt),
    ]
);

/**
 * One active row per sale invoice, plus any number of cancelled history rows.
 * Cancelled IRNs stay stored so a cancelled e-invoice can be re-generated with
 * the same document details while the previous IRN remains auditable.
 */
export const sandboxEInvoices = pgTable(
    "sandbox_e_invoices",
    {
        id: bigserial("id", { mode: "number" }).primaryKey(),
        saleInvoiceId: bigint("sale_invoice_id", { mode: "number" })
            .notNull()
            .references(() => saleInvoices.id, { onDelete: "cascade" }),
        environment: varchar("environment", { length: 20 }).notNull(),
        sellerGstin: varchar("seller_gstin", { length: 15 }).notNull(),
        docType: varchar("doc_type", { length: 10 }).notNull().default("INV"),
        docNumber: varchar("doc_number", { length: 255 }).notNull(),
        docDate: date("doc_date").notNull(),
        buyerGstin: varchar("buyer_gstin", { length: 15 }),
        status: varchar("status", { length: 20 }).notNull().default("pending"),
        irn: varchar("irn", { length: 64 }),
        ackNo: varchar("ack_no", { length: 30 }),
        ackDate: varchar("ack_date", { length: 30 }),
        signedInvoice: text("signed_invoice"),
        signedQr: text("signed_qr"),
        providerTransactionId: varchar("provider_transaction_id", { length: 100 }),
        errorCode: varchar("error_code", { length: 50 }),
        errorMessage: text("error_message"),
        attempts: integer("attempts").notNull().default(0),
        generatedAt: timestamp("generated_at", { withTimezone: true }),
        cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
        createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
        updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    },
    table => [
        uniqueIndex("uq_sandbox_e_invoices_active_sale_invoice")
            .on(table.saleInvoiceId)
            .where(sql`${table.status} <> 'cancelled'`),
        uniqueIndex("uq_sandbox_e_invoices_active_document")
            .on(table.environment, table.sellerGstin, table.docType, table.docNumber, table.docDate)
            .where(sql`${table.status} <> 'cancelled'`),
        index("idx_sandbox_e_invoices_sale_invoice").on(table.saleInvoiceId),
        index("idx_sandbox_e_invoices_status").on(table.status, table.createdAt),
        index("idx_sandbox_e_invoices_irn").on(table.irn),
    ]
);

export const SANDBOX_E_INVOICE_STATUSES = ["pending", "generated", "cancelled", "failed"] as const;
export type SandboxEInvoiceStatus = (typeof SANDBOX_E_INVOICE_STATUSES)[number];

export type SandboxApiLog = typeof sandboxApiLogs.$inferSelect;
export type NewSandboxApiLog = typeof sandboxApiLogs.$inferInsert;
export type SandboxEInvoice = typeof sandboxEInvoices.$inferSelect;
export type NewSandboxEInvoice = typeof sandboxEInvoices.$inferInsert;
