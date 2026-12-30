import { sql } from "drizzle-orm";
import { bigserial, bigint, boolean, check, date, index, numeric, pgTable, text, timestamp, uniqueIndex, varchar } from "drizzle-orm/pg-core";
import { users } from "@db/schemas/auth/users.schema";
import { projects } from "@db/schemas/master/projects.schema";

/**
 * Credit cards master (security constraint: stores ONLY label/bank name and last 4 digits;
 * never stores full card numbers, CVV, or expiry dates).
 */
export const creditCards = pgTable(
    "credit_cards",
    {
        id: bigserial("id", { mode: "number" }).primaryKey(),
        name: varchar("name", { length: 120 }).notNull(),
        last4: varchar("last4", { length: 4 }).notNull(),
        isActive: boolean("is_active").notNull().default(true),
        createdBy: bigint("created_by", { mode: "number" }).references(() => users.id, { onDelete: "set null" }),
        createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
        updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    },
    table => [
        uniqueIndex("uq_credit_cards_name_last4").on(table.name, table.last4),
        check("chk_credit_cards_last4_digits", sql`${table.last4} ~ '^[0-9]{4}$'`),
    ]
);

/**
 * Card charges (Card Spend source of truth).
 * - PROJECT_EXPENSE: requires projectId + invoiceFile; counts toward both Card Spend and Project Cost.
 * - VOUCHER_PURCHASE: no projectId/invoiceFile; counts ONCE toward Card Spend and initializes a voucher row.
 */
export const creditCardExpenses = pgTable(
    "credit_card_expenses",
    {
        id: bigserial("id", { mode: "number" }).primaryKey(),
        creditCardId: bigint("credit_card_id", { mode: "number" })
            .notNull()
            .references(() => creditCards.id, { onDelete: "restrict" }),
        expenseType: varchar("expense_type", { length: 30 }).notNull(),
        expenseDate: date("expense_date").notNull(),
        amount: numeric("amount", { precision: 14, scale: 2 }).notNull(),
        projectId: bigint("project_id", { mode: "number" }).references(() => projects.id, { onDelete: "set null" }),
        invoiceFile: text("invoice_file"),
        remarks: varchar("remarks", { length: 500 }),
        createdBy: bigint("created_by", { mode: "number" }).references(() => users.id, { onDelete: "set null" }),
        createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
        updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    },
    table => [
        index("idx_cc_expenses_card_id").on(table.creditCardId),
        index("idx_cc_expenses_type").on(table.expenseType),
        index("idx_cc_expenses_project_id").on(table.projectId),
        index("idx_cc_expenses_date").on(table.expenseDate),
        check("chk_cc_expenses_type", sql`${table.expenseType} IN ('PROJECT_EXPENSE', 'VOUCHER_PURCHASE')`),
        check("chk_cc_expenses_amount_positive", sql`${table.amount} > 0`),
    ]
);

/**
 * Purchased vouchers initialized from a VOUCHER_PURCHASE card expense.
 * Tracks original purchaseAmount and live remainingBalance (locked FOR UPDATE on redemption).
 */
export const creditCardVouchers = pgTable(
    "credit_card_vouchers",
    {
        id: bigserial("id", { mode: "number" }).primaryKey(),
        sourceExpenseId: bigint("source_expense_id", { mode: "number" })
            .notNull()
            .references(() => creditCardExpenses.id, { onDelete: "cascade" }),
        voucherName: varchar("voucher_name", { length: 150 }).notNull(),
        purchaseAmount: numeric("purchase_amount", { precision: 14, scale: 2 }).notNull(),
        remainingBalance: numeric("remaining_balance", { precision: 14, scale: 2 }).notNull(),
        createdBy: bigint("created_by", { mode: "number" }).references(() => users.id, { onDelete: "set null" }),
        createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
        updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    },
    table => [
        uniqueIndex("uq_cc_vouchers_source_expense_id").on(table.sourceExpenseId),
        index("idx_cc_vouchers_remaining_balance").on(table.remainingBalance),
        check("chk_cc_vouchers_purchase_positive", sql`${table.purchaseAmount} > 0`),
        check("chk_cc_vouchers_remaining_bounds", sql`${table.remainingBalance} >= 0 AND ${table.remainingBalance} <= ${table.purchaseAmount}`),
    ]
);

/**
 * Voucher redemptions (counts toward Project Cost, NEVER re-counted in Card Spend).
 */
export const creditCardVoucherUsages = pgTable(
    "credit_card_voucher_usages",
    {
        id: bigserial("id", { mode: "number" }).primaryKey(),
        voucherId: bigint("voucher_id", { mode: "number" })
            .notNull()
            .references(() => creditCardVouchers.id, { onDelete: "restrict" }),
        usageDate: date("usage_date").notNull(),
        amountUsed: numeric("amount_used", { precision: 14, scale: 2 }).notNull(),
        projectId: bigint("project_id", { mode: "number" })
            .notNull()
            .references(() => projects.id, { onDelete: "restrict" }),
        invoiceFile: text("invoice_file").notNull(),
        remarks: varchar("remarks", { length: 500 }),
        createdBy: bigint("created_by", { mode: "number" }).references(() => users.id, { onDelete: "set null" }),
        createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    },
    table => [
        index("idx_cc_voucher_usages_voucher_id").on(table.voucherId),
        index("idx_cc_voucher_usages_project_id").on(table.projectId),
        index("idx_cc_voucher_usages_date").on(table.usageDate),
        check("chk_cc_voucher_usages_amount_positive", sql`${table.amountUsed} > 0`),
    ]
);

export type CreditCard = typeof creditCards.$inferSelect;
export type NewCreditCard = typeof creditCards.$inferInsert;
export type CreditCardExpense = typeof creditCardExpenses.$inferSelect;
export type NewCreditCardExpense = typeof creditCardExpenses.$inferInsert;
export type CreditCardVoucher = typeof creditCardVouchers.$inferSelect;
export type NewCreditCardVoucher = typeof creditCardVouchers.$inferInsert;
export type CreditCardVoucherUsage = typeof creditCardVoucherUsages.$inferSelect;
export type NewCreditCardVoucherUsage = typeof creditCardVoucherUsages.$inferInsert;
