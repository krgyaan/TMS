import { BadRequestException } from "@nestjs/common";
import { z } from "zod";

export const CREDIT_CARD_EXPENSE_TYPES = ["PROJECT_EXPENSE", "VOUCHER_PURCHASE"] as const;
export type CreditCardExpenseType = (typeof CREDIT_CARD_EXPENSE_TYPES)[number];

const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

export const CreateCreditCardSchema = z.object({
    name: z
        .string({ required_error: "Card name is required" })
        .trim()
        .min(1, "Card name is required")
        .max(120, "Card name must be at most 120 characters"),
    last4: z
        .string({ required_error: "Last 4 digits are required" })
        .trim()
        .regex(/^\d{4}$/, "Last 4 digits must be exactly 4 numeric digits"),
});

export type CreateCreditCardDto = z.infer<typeof CreateCreditCardSchema>;

export const CreateCreditCardExpenseSchema = z
    .object({
        creditCardId: z
            .number({ required_error: "Credit card is required", invalid_type_error: "Credit card must be a valid ID" })
            .int("Credit card ID must be an integer")
            .positive("Credit card ID must be positive"),
        expenseType: z.enum(CREDIT_CARD_EXPENSE_TYPES, {
            required_error: "Expense type is required",
            invalid_type_error: "Expense type must be PROJECT_EXPENSE or VOUCHER_PURCHASE",
        }),
        expenseDate: z
            .string({ required_error: "Date of expense is required" })
            .trim()
            .regex(DATE_REGEX, "Date of expense must be in YYYY-MM-DD format"),
        amount: z
            .number({ required_error: "Amount is required", invalid_type_error: "Amount must be a number" })
            .finite("Amount must be a valid number")
            .positive("Amount must be greater than 0"),
        projectId: z
            .number({ invalid_type_error: "Project ID must be a number" })
            .int("Project ID must be an integer")
            .positive("Project ID must be positive")
            .nullable()
            .optional(),
        invoiceFile: z.string().trim().max(1000, "Invoice file path is too long").nullable().optional(),
        voucherName: z.string().trim().max(150, "Voucher name must be at most 150 characters").nullable().optional(),
        remarks: z.string().trim().max(500, "Remarks must be at most 500 characters").nullable().optional(),
    })
    .superRefine((values, ctx) => {
        if (values.expenseType === "PROJECT_EXPENSE") {
            if (!values.projectId || values.projectId <= 0) {
                ctx.addIssue({
                    code: z.ZodIssueCode.custom,
                    path: ["projectId"],
                    message: "Project Code is required for a Project Expense",
                });
            }
            if (!values.invoiceFile || !values.invoiceFile.trim()) {
                ctx.addIssue({
                    code: z.ZodIssueCode.custom,
                    path: ["invoiceFile"],
                    message: "Invoice upload is required for a Project Expense",
                });
            }
        }
        if (values.expenseType === "VOUCHER_PURCHASE") {
            if (!values.voucherName || !values.voucherName.trim()) {
                ctx.addIssue({
                    code: z.ZodIssueCode.custom,
                    path: ["voucherName"],
                    message: "Voucher name is required for a Voucher Purchase (e.g., MMT Voucher)",
                });
            }
        }
    });

export type CreateCreditCardExpenseDto = z.infer<typeof CreateCreditCardExpenseSchema>;

export const CreateVoucherUsageSchema = z.object({
    voucherId: z
        .number({ required_error: "Voucher is required", invalid_type_error: "Voucher must be a valid ID" })
        .int("Voucher ID must be an integer")
        .positive("Voucher ID must be positive"),
    usageDate: z
        .string({ required_error: "Date used is required" })
        .trim()
        .regex(DATE_REGEX, "Date used must be in YYYY-MM-DD format"),
    amountUsed: z
        .number({ required_error: "Amount used is required", invalid_type_error: "Amount used must be a number" })
        .finite("Amount used must be a valid number")
        .positive("Amount used must be greater than 0"),
    projectId: z
        .number({ required_error: "Project Code is required", invalid_type_error: "Project ID must be a number" })
        .int("Project ID must be an integer")
        .positive("Project ID must be positive"),
    invoiceFile: z
        .string({ required_error: "Invoice upload is required" })
        .trim()
        .min(1, "Invoice upload is required")
        .max(1000, "Invoice file path is too long"),
    remarks: z.string().trim().max(500, "Remarks must be at most 500 characters").nullable().optional(),
});

export type CreateVoucherUsageDto = z.infer<typeof CreateVoucherUsageSchema>;

export const CreditCardExpenseQuerySchema = z.object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(200).default(50),
    expenseType: z.enum(CREDIT_CARD_EXPENSE_TYPES).optional(),
    creditCardId: z.coerce.number().int().positive().optional(),
    projectId: z.coerce.number().int().positive().optional(),
    search: z.string().trim().optional(),
});

export type CreditCardExpenseQueryDto = z.infer<typeof CreditCardExpenseQuerySchema>;

export const VoucherListQuerySchema = z.object({
    availableOnly: z
        .union([z.boolean(), z.string()])
        .optional()
        .transform(val => val === true || val === "true"),
});

export type VoucherListQueryDto = z.infer<typeof VoucherListQuerySchema>;

export const VoucherUsageQuerySchema = z.object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(200).default(50),
    voucherId: z.coerce.number().int().positive().optional(),
    projectId: z.coerce.number().int().positive().optional(),
    search: z.string().trim().optional(),
});

export type VoucherUsageQueryDto = z.infer<typeof VoucherUsageQuerySchema>;

export const UpdateCreditCardExpenseSchema = z.object({
    creditCardId: z.number().int().positive().optional(),
    expenseDate: z.string().trim().regex(DATE_REGEX, "Date of expense must be in YYYY-MM-DD format").optional(),
    amount: z.number().finite("Amount must be a valid number").positive("Amount must be greater than 0").optional(),
    projectId: z.number().int().positive().nullable().optional(),
    invoiceFile: z.string().trim().max(1000, "Invoice file path is too long").nullable().optional(),
    voucherName: z.string().trim().min(1, "Voucher name cannot be empty").max(150).optional(),
    remarks: z.string().trim().max(500).nullable().optional(),
});

export type UpdateCreditCardExpenseDto = z.infer<typeof UpdateCreditCardExpenseSchema>;

export const UpdateVoucherUsageSchema = z.object({
    usageDate: z.string().trim().regex(DATE_REGEX, "Date used must be in YYYY-MM-DD format").optional(),
    amountUsed: z.number().finite("Amount used must be a valid number").positive("Amount used must be greater than 0").optional(),
    projectId: z.number().int().positive().optional(),
    invoiceFile: z.string().trim().min(1, "Invoice upload is required").max(1000).optional(),
    remarks: z.string().trim().max(500).nullable().optional(),
});

export type UpdateVoucherUsageDto = z.infer<typeof UpdateVoucherUsageSchema>;

export function parseCreditCardSchema<TOutput>(schema: z.ZodType<TOutput, z.ZodTypeDef, unknown>, input: unknown): TOutput {
    const parsed = schema.safeParse(input);
    if (!parsed.success) {
        const message = parsed.error.issues
            .map(issue => `${issue.path.length > 0 ? `${issue.path.join(".")}: ` : ""}${issue.message}`)
            .join("; ");
        throw new BadRequestException(message || "Invalid request payload");
    }
    return parsed.data;
}
