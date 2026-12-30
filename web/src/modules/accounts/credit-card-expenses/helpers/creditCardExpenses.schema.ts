import { z } from "zod";
import type { CreditCardExpenseType } from "./creditCardExpenses.types";

export const EXPENSE_TYPE_LABELS: Record<CreditCardExpenseType, string> = {
    PROJECT_EXPENSE: "Project Expense",
    VOUCHER_PURCHASE: "Voucher Purchase",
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

export const addExpenseFormSchema = z
    .object({
        expenseType: z.enum(["PROJECT_EXPENSE", "VOUCHER_PURCHASE"]),
        creditCardId: z.number().int().positive().nullable(),
        expenseDate: z.string().trim().min(1, "Date of expense is required"),
        amount: z.number().nullable(),
        projectId: z.number().int().positive().nullable().optional(),
        invoiceFile: z.string().trim().max(1000).optional(),
        voucherName: z.string().trim().max(150).optional(),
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
        if (values.expenseType === "PROJECT_EXPENSE") {
            if (!values.projectId || values.projectId <= 0) {
                ctx.addIssue({
                    code: "custom",
                    path: ["projectId"],
                    message: "Project Code is required for a Project Expense",
                });
            }
            if (!values.invoiceFile || !values.invoiceFile.trim()) {
                ctx.addIssue({
                    code: "custom",
                    path: ["invoiceFile"],
                    message: "Invoice upload is required for a Project Expense",
                });
            }
        }
        if (values.expenseType === "VOUCHER_PURCHASE") {
            if (!values.voucherName || !values.voucherName.trim()) {
                ctx.addIssue({
                    code: "custom",
                    path: ["voucherName"],
                    message: "Voucher name is required (e.g., MMT Voucher)",
                });
            }
        }
    });

export type AddExpenseFormValues = z.infer<typeof addExpenseFormSchema>;

export const useVoucherFormSchema = z
    .object({
        voucherId: z.number().int().positive().nullable(),
        usageDate: z.string().trim().min(1, "Date used is required"),
        amountUsed: z.number().nullable(),
        projectId: z.number().int().positive().nullable(),
        invoiceFile: z.string().trim().min(1, "Invoice upload is required").max(1000),
        remarks: z.string().trim().max(500).optional(),
    })
    .superRefine((values, ctx) => {
        if (!values.voucherId || values.voucherId <= 0) {
            ctx.addIssue({
                code: "custom",
                path: ["voucherId"],
                message: "Select a voucher",
            });
        }
        if (values.amountUsed === null || !Number.isFinite(values.amountUsed) || values.amountUsed <= 0) {
            ctx.addIssue({
                code: "custom",
                path: ["amountUsed"],
                message: "Amount used must be greater than 0",
            });
        }
        if (!values.projectId || values.projectId <= 0) {
            ctx.addIssue({
                code: "custom",
                path: ["projectId"],
                message: "Project Code is required",
            });
        }
    });

export type UseVoucherFormValues = z.infer<typeof useVoucherFormSchema>;
