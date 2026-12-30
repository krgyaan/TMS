import { z } from "zod";
import type { CreditCardExpenseType } from "./creditCardExpenses.types";

export const EXPENSE_TYPE_LABELS: Record<CreditCardExpenseType, string> = {
    PROJECT_EXPENSE: "Project Expense",
    VOUCHER_PURCHASE: "Voucher Purchase",
};

export type AddExpenseModalType = "PROJECT_EXPENSE" | "VOUCHER_EXPENSE";

export const ADD_EXPENSE_MODAL_LABELS: Record<AddExpenseModalType, string> = {
    PROJECT_EXPENSE: "Project Expense",
    VOUCHER_EXPENSE: "Voucher Expense",
};

export function formatCreditCardLabel(name: string, last4: string): string {
    return `${name} (•••• ${last4})`;
}

export const addCreditCardFormSchema = z.object({
    name: z
        .string()
        .trim()
        .min(1, "Card name / bank label is required")
        .max(120, "Card name must be at most 120 characters"),
    last4: z
        .string()
        .trim()
        .regex(/^\d{4}$/, "Enter exactly 4 numeric digits"),
});

export type AddCreditCardFormValues = z.infer<typeof addCreditCardFormSchema>;

export const addVoucherFormSchema = z
    .object({
        creditCardId: z.number().int().positive().nullable(),
        expenseDate: z.string().trim().min(1, "Date of purchase is required"),
        amount: z.number().nullable(),
        voucherName: z
            .string()
            .trim()
            .min(1, "Voucher name is required (e.g., MMT Voucher)")
            .max(150, "Voucher name must be at most 150 characters"),
        remarks: z.string().trim().max(500).optional(),
    })
    .superRefine((values, ctx) => {
        if (!values.creditCardId || values.creditCardId <= 0) {
            ctx.addIssue({
                code: "custom",
                path: ["creditCardId"],
                message: "Credit card is required",
            });
        }
        if (values.amount === null || !Number.isFinite(values.amount) || values.amount <= 0) {
            ctx.addIssue({
                code: "custom",
                path: ["amount"],
                message: "Amount must be greater than 0",
            });
        }
    });

export type AddVoucherFormValues = z.infer<typeof addVoucherFormSchema>;

export const addExpenseFormSchema = z
    .object({
        expenseType: z.enum(["PROJECT_EXPENSE", "VOUCHER_EXPENSE"]),
        creditCardId: z.number().int().positive().nullable().optional(),
        voucherId: z.number().int().positive().nullable().optional(),
        expenseDate: z.string().trim().min(1, "Date is required"),
        amount: z.number().nullable(),
        projectId: z.number().int().positive().nullable(),
        invoiceFile: z.string().trim().min(1, "Invoice upload is required").max(1000),
        remarks: z.string().trim().max(500).optional(),
    })
    .superRefine((values, ctx) => {
        if (values.amount === null || !Number.isFinite(values.amount) || values.amount <= 0) {
            ctx.addIssue({
                code: "custom",
                path: ["amount"],
                message: "Amount must be greater than 0",
            });
        }
        if (!values.projectId || values.projectId <= 0) {
            ctx.addIssue({
                code: "custom",
                path: ["projectId"],
                message: "Project Code is required",
            });
        }
        if (values.expenseType === "PROJECT_EXPENSE") {
            if (!values.creditCardId || values.creditCardId <= 0) {
                ctx.addIssue({
                    code: "custom",
                    path: ["creditCardId"],
                    message: "Credit card is required",
                });
            }
        } else {
            if (!values.voucherId || values.voucherId <= 0) {
                ctx.addIssue({
                    code: "custom",
                    path: ["voucherId"],
                    message: "Select a voucher",
                });
            }
        }
    });

export type AddExpenseFormValues = z.infer<typeof addExpenseFormSchema>;
