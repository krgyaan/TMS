import { pgTable, bigserial, bigint, varchar, numeric, date, timestamp, text, index } from "drizzle-orm/pg-core";
import { users } from "@db/schemas/auth";
import { fixedExpenses } from "./fixed-expense.schema";

// ===================== STATUSES =====================

export const FIXED_EXPENSE_HISTORY_STATUSES = ["Awaited Maker", "Maker Created", "Maker Done", "Payment Done", "Maker Rejected"] as const;

export type FixedExpenseHistoryStatus = (typeof FIXED_EXPENSE_HISTORY_STATUSES)[number];

/** Maps a payment request status to the fixed expense history status. */
export const MR_STATUS_TO_HISTORY_STATUS: Record<string, FixedExpenseHistoryStatus> = {
    pending: "Maker Created",
    maker_done: "Maker Done",
    payment_done: "Payment Done",
    rejected: "Maker Rejected",
};

// ===================== TABLE =====================

export const fixedExpensesHistory = pgTable(
    "fixed_expenses_history",
    {
        id: bigserial("id", { mode: "number" }).primaryKey(),

        expenseId: bigint("expense_id", { mode: "number" })
            .notNull()
            .references(() => fixedExpenses.id, { onDelete: "cascade" }),

        // Snapshot of the fixed expense
        partyName: varchar("party_name", { length: 255 }).notNull(),
        amountType: varchar("amount_type", { length: 20 }).notNull().default("fixed"),
        amount: numeric("amount", { precision: 15, scale: 2 }).notNull(),
        paymentMode: varchar("payment_mode", { length: 30 }).notNull().default("auto_debit"),
        accountName: varchar("account_name", { length: 255 }),
        accountNumber: varchar("account_number", { length: 100 }),
        ifscCode: varchar("ifsc_code", { length: 50 }),
        portalLink: text("portal_link"),
        categoryId: bigint("category_id", { mode: "number" }),
        dueDate: date("due_date").notNull(),
        paymentFrequency: varchar("payment_frequency", { length: 20 }).notNull().default("monthly"),
        makerId: bigint("maker_id", { mode: "number" }),

        // Maker Done breakdown (Communication / Loan / Professional / Rent).
        // Total is stored in `amount`; TDS % and TDS amount live on the linked
        // maker request (tds_percentage / actual_tds_deducted).
        basicAmount: numeric("basic_amount", { precision: 15, scale: 2 }),
        gstPercentage: numeric("gst_percentage", { precision: 5, scale: 2 }),
        gstAmount: numeric("gst_amount", { precision: 15, scale: 2 }),
        // EMI Maker Done breakdown: Principal and Interest; Total is stored in
        // `amount` and TDS % / TDS amount live on the linked maker request.
        principalAmount: numeric("principal_amount", { precision: 15, scale: 2 }),
        interestAmount: numeric("interest_amount", { precision: 15, scale: 2 }),

        // Workflow
        status: varchar("status", { length: 30 }).notNull().default("Awaited Maker"),
        updatedBy: bigint("updated_by", { mode: "number" }).references(() => users.id),
        // Acting user for workflow status changes (set by approvals/rejections).
        approvedBy: bigint("approved_by", { mode: "number" }).references(() => users.id),

        createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
        updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    },
    table => [index("idx_fixed_expenses_history_status").on(table.status), index("idx_fixed_expenses_history_expense_id").on(table.expenseId, table.id)]
);

// ===================== TYPES =====================

export type FixedExpenseHistory = typeof fixedExpensesHistory.$inferSelect;
export type NewFixedExpenseHistory = typeof fixedExpensesHistory.$inferInsert;
