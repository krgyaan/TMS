import { pgTable, bigserial, bigint, varchar, text, numeric, timestamp, jsonb, index, integer } from "drizzle-orm/pg-core";
import { beneficiaries } from "./beneficiaries.schema";
import { fixedExpensesHistory } from "../accounts/fixed-expense-history.schema";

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
        purchaseOrderId: bigint("purchase_order_id", { mode: "number" }),
        vendorWorkOrderId: bigint("vendor_work_order_id", { mode: "number" }),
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
        // Fixed-expense payment cycle this maker request belongs to (rejected and
        // resubmitted requests share the same cycle history row).
        fixedExpenseHistoryId: bigint("fixed_expense_history_id", { mode: "number" }).references(() => fixedExpensesHistory.id),
        requestedBy: bigint("requested_by", { mode: "number" }),
        createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
        updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    },
    table => [
        index("idx_pr_request_no").on(table.requestNo),
        index("idx_pr_project_id").on(table.projectId),
        index("idx_pr_status").on(table.status),
        index("idx_pr_actual_tds").on(table.actualTdsDeducted),
        index("idx_pr_fixed_expense_history_id").on(table.fixedExpenseHistoryId),
    ]
);

export type PaymentRequest = typeof paymentRequests.$inferSelect;
export type NewPaymentRequest = typeof paymentRequests.$inferInsert;
