import { z } from "zod";
import { getIstDateKey } from "@/utils/ist-date";

// ===================== COMMON VALIDATORS =====================

const decimalString = z
    .string()
    .regex(/^\d+(\.\d{1,2})?$/, "Invalid decimal format. Use up to 2 decimal places")
    .or(z.number().transform(val => val.toString()));

const dateString = z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Invalid date format. Use YYYY-MM-DD")
    .or(z.date().transform(val => val.toISOString().split("T")[0]));

const optionalString = (max: number) => z.string().trim().max(max).optional().nullable();

// ===================== ENUM VALUES =====================

export const FIXED_EXPENSE_FREQUENCIES = ["monthly", "quarterly", "half_yearly", "annual"] as const;

export const FIXED_EXPENSE_PAYMENT_MODES = ["auto_debit", "bank_transfer", "pay_on_portal"] as const;

export const FIXED_EXPENSE_AMOUNT_TYPES = ["fixed", "variable"] as const;

// ===================== FIXED EXPENSE DTOs =====================

const fixedExpenseBaseSchema = z.object({
    partyName: z.string().trim().min(1, "Party name is required").max(255),
    amountType: z.enum(FIXED_EXPENSE_AMOUNT_TYPES).default("fixed"),
    amount: decimalString,
    paymentMode: z.enum(FIXED_EXPENSE_PAYMENT_MODES).default("auto_debit"),
    accountName: optionalString(255),
    accountNumber: optionalString(100),
    ifscCode: optionalString(50),
    portalLink: optionalString(2048),
    // Preferred: payment_category row (purpose = 'fixed'). The server derives `type`
    // from it. `type` is kept as a transitional fallback for older clients.
    categoryId: z.number().int().positive().optional().nullable(),
    type: z.string().trim().min(1).max(100).optional(),
    dueDate: dateString,
    // Required for EMI category; must be on or after dueDate.
    lastDate: dateString.optional().nullable(),
    paymentFrequency: z.enum(FIXED_EXPENSE_FREQUENCIES).default("monthly"),
    makerId: z.number().int().positive().optional().nullable(),
    deleteStatus: z.boolean().default(false),
});

const requireCategory = (data: { categoryId?: number | null; type?: string }, ctx: z.RefinementCtx) => {
    if (!data.categoryId && !data.type) {
        ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: "Category is required",
            path: ["categoryId"],
        });
    }
};

const requireBankDetailsWhenBankTransfer = (
    data: {
        paymentMode?: (typeof FIXED_EXPENSE_PAYMENT_MODES)[number];
        accountName?: string | null;
        accountNumber?: string | null;
        ifscCode?: string | null;
    },
    ctx: z.RefinementCtx
) => {
    if (data.paymentMode !== "bank_transfer") return;

    const requiredFields: Array<[keyof typeof data, string]> = [
        ["accountName", "Account name"],
        ["accountNumber", "Account number"],
        ["ifscCode", "IFSC code"],
    ];

    for (const [field, label] of requiredFields) {
        const value = data[field];
        if (!value || String(value).trim() === "") {
            ctx.addIssue({
                code: z.ZodIssueCode.custom,
                message: `${label} is required for bank transfer`,
                path: [field],
            });
        }
    }
};

const requirePortalLinkWhenPayOnPortal = (
    data: {
        paymentMode?: (typeof FIXED_EXPENSE_PAYMENT_MODES)[number];
        portalLink?: string | null;
    },
    ctx: z.RefinementCtx
) => {
    if (data.paymentMode !== "pay_on_portal") return;
    if (!data.portalLink || data.portalLink.trim() === "") {
        ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: "Portal link is required for pay on portal",
            path: ["portalLink"],
        });
    }
};

export const createFixedExpenseSchema = fixedExpenseBaseSchema
    .superRefine(requireBankDetailsWhenBankTransfer)
    .superRefine(requirePortalLinkWhenPayOnPortal)
    .superRefine(requireCategory)
    .superRefine((data, ctx) => {
        if (data.dueDate < getIstDateKey()) {
            ctx.addIssue({
                code: z.ZodIssueCode.custom,
                path: ["dueDate"],
                message: "Due date cannot be in the past",
            });
        }
    });

export const updateFixedExpenseSchema = fixedExpenseBaseSchema.partial();

export const archiveFixedExpenseSchema = z.object({
    deleteStatus: z.boolean(),
});

export const resubmitFixedExpenseSchema = z.object({
    cycleId: z.number().int().positive().optional(),
});

export const rejectedFixedExpenseQuerySchema = z.object({
    page: z.coerce.number().min(1).default(1),
    limit: z.coerce.number().min(1).max(100).default(10),
    search: z.string().optional(),
    sortBy: z.enum(["partyName", "amount", "type", "dueDate", "createdAt"]).default("createdAt"),
    sortOrder: z.enum(["asc", "desc"]).default("desc"),
});

export const fixedExpenseQuerySchema = z.object({
    page: z.coerce.number().min(1).default(1),
    limit: z.coerce.number().min(1).max(100).default(10),
    search: z.string().optional(),
    type: z.string().trim().max(100).optional(),
    paymentFrequency: z.enum(FIXED_EXPENSE_FREQUENCIES).optional(),
    paymentMode: z.enum(FIXED_EXPENSE_PAYMENT_MODES).optional(),
    amountType: z.enum(FIXED_EXPENSE_AMOUNT_TYPES).optional(),
    // Tab selector: Pending groups every open request, Done is payment_done.
    status: z.enum(["Pending", "Done", "Rejected"]).optional(),
    deleteStatus: z
        .union([z.boolean(), z.enum(["true", "false"])])
        .transform(value => value === true || value === "true")
        .optional(),
    sortBy: z.enum(["partyName", "amount", "type", "dueDate", "createdAt"]).default("createdAt"),
    sortOrder: z.enum(["asc", "desc"]).default("desc"),
});

// ===================== TYPES =====================

export type CreateFixedExpenseDto = z.infer<typeof createFixedExpenseSchema>;
export type UpdateFixedExpenseDto = z.infer<typeof updateFixedExpenseSchema>;
export type ArchiveFixedExpenseDto = z.infer<typeof archiveFixedExpenseSchema>;
export type ResubmitFixedExpenseDto = z.infer<typeof resubmitFixedExpenseSchema>;
export type FixedExpenseQuery = z.infer<typeof fixedExpenseQuerySchema>;
export type RejectedFixedExpenseQuery = z.infer<typeof rejectedFixedExpenseQuerySchema>;

export type FixedExpenseFrequency = (typeof FIXED_EXPENSE_FREQUENCIES)[number];
export type FixedExpensePaymentMode = (typeof FIXED_EXPENSE_PAYMENT_MODES)[number];
export type FixedExpenseAmountType = (typeof FIXED_EXPENSE_AMOUNT_TYPES)[number];

export interface FixedExpenseResponse {
    id: number;
    partyName: string;
    amountType: FixedExpenseAmountType;
    amount: string;
    paymentMode: FixedExpensePaymentMode;
    accountName: string | null;
    accountNumber: string | null;
    ifscCode: string | null;
    portalLink: string | null;
    type: string;
    categoryId: number | null;
    subCategory: string | null;
    dueDate: string;
    lastDate: string | null;
    paymentFrequency: FixedExpenseFrequency;
    deleteStatus: boolean;
    makerId: number | null;
    status: string | null;
    makerRequestNo?: string | null;
    makerRequestStatus?: string | null;
    cyclesTotal: number;
    cyclesPaid: number;
    cycleRequestNos: string[];
    hasRejectedCycle: boolean;
    lastPaymentDoneAt?: Date | string | null;
    createdBy: number;
    createdByName?: string | null;
    createdAt: Date | string;
    updatedAt: Date | string;
}

export interface FixedExpenseRejectedCycleRow {
    historyId: number;
    expenseId: number;
    partyName: string;
    type: string;
    subCategory: string | null;
    amountType: FixedExpenseAmountType;
    amount: string;
    dueDate: string;
    lastDate: string | null;
    paymentFrequency: FixedExpenseFrequency;
    paymentMode: FixedExpensePaymentMode;
    accountName: string | null;
    accountNumber: string | null;
    ifscCode: string | null;
    portalLink: string | null;
    makerRequestId: number | null;
    makerRequestNo: string | null;
    rejectionReason: string | null;
    createdAt: Date | string;
    updatedAt: Date | string;
}

export interface FixedExpenseHistoryMakerRequest {
    id: number;
    requestNo: string | null;
    status: string | null;
    rejectionReason: string | null;
    invoiceFiles: string[];
    invoiceAfterPaymentFiles: string[];
}

export interface FixedExpenseHistoryRow {
    id: number;
    cycle: number;
    dueDate: string;
    amount: string;
    amountType: FixedExpenseAmountType;
    paymentFrequency: FixedExpenseFrequency;
    portalLink: string | null;
    status: string;
    makerId: number | null;
    makerRequestNo: string | null;
    makerRequestStatus: string | null;
    makerRequestAmount: string | null;
    makerRequestTdsPercentage: string | null;
    makerRequestTdsAmount: string | null;
    makerRequestInvoiceFiles: string[];
    makerRequestInvoiceAfterPaymentFiles: string[];
    /** All maker requests linked to this cycle, oldest first (rejected + resubmitted). */
    makerRequests: FixedExpenseHistoryMakerRequest[];
    utrNumber: string | null;
    basicAmount: string | null;
    gstPercentage: string | null;
    gstAmount: string | null;
    principalAmount: string | null;
    interestAmount: string | null;
    updatedAt: Date | string;
    approvedBy: number | null;
    approvedByName: string | null;
    updatedBy: number | null;
    updatedByName: string | null;
    createdAt: Date | string;
}

export interface FixedExpenseListMeta {
    total: number;
    page: number;
    limit: number;
    totalPages: number;
    hasNext: boolean;
    hasPrev: boolean;
}
