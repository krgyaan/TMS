import { z } from 'zod';

// ===================== ENUM VALUES =====================

export const FIXED_EXPENSE_FREQUENCIES = [
    'monthly',
    'quarterly',
    'half_yearly',
    'annual',
] as const;

export const FIXED_EXPENSE_PAYMENT_MODES = ['auto_debit', 'bank_transfer', 'pay_on_portal'] as const;

export const FIXED_EXPENSE_AMOUNT_TYPES = ['fixed', 'variable'] as const;

// ===================== FORM SCHEMA =====================

const fixedExpenseFormBaseSchema = z.object({
    partyName: z.string().trim().min(1, 'Party name is required').max(255),
    amountType: z.enum(FIXED_EXPENSE_AMOUNT_TYPES).default('fixed'),
    amount: z.string().default(''),
    paymentMode: z.enum(FIXED_EXPENSE_PAYMENT_MODES).default('auto_debit'),
    selectedBeneficiaryId: z.string().default(''),
    accountName: z.string().max(255).optional(),
    accountNumber: z.string().max(100).optional(),
    ifscCode: z.string().max(50).optional(),
    portalLink: z.string().max(2048).default(''),
    categoryId: z.string().min(1, 'Type is required'),
    subCategoryId: z.string().optional(),
    dueDate: z.string().min(1, 'Due date is required'),
    lastDate: z.string().default(''),
    paymentFrequency: z.enum(FIXED_EXPENSE_FREQUENCIES).default('monthly'),
});

function refineFixedExpenseForm(
    data: z.infer<typeof fixedExpenseFormBaseSchema>,
    ctx: z.RefinementCtx,
    options?: { minDueDate?: string; allowedPastDueDate?: string }
) {
    if (options?.minDueDate && data.dueDate < options.minDueDate && data.dueDate !== options.allowedPastDueDate) {
        ctx.addIssue({
            code: 'custom',
            path: ['dueDate'],
            message: 'Due date cannot be in the past',
        });
    }

    if (data.lastDate && data.dueDate && data.lastDate < data.dueDate) {
        ctx.addIssue({
            code: 'custom',
            path: ['lastDate'],
            message: 'Last date cannot be before due date',
        });
    }

    // Variable expenses have no fixed amount; the UI hides the field and the
    // mapper saves 0, so only validate the amount for fixed expenses.
    if (data.amountType === 'fixed') {
        if (!data.amount.trim()) {
            ctx.addIssue({
                code: 'custom',
                path: ['amount'],
                message: 'Amount is required',
            });
        } else if (!/^\d+(\.\d{1,2})?$/.test(data.amount)) {
            ctx.addIssue({
                code: 'custom',
                path: ['amount'],
                message: 'Invalid amount format (up to 2 decimals)',
            });
        }
    }

    if (data.paymentMode === 'pay_on_portal' && !data.portalLink.trim()) {
        ctx.addIssue({
            code: 'custom',
            path: ['portalLink'],
            message: 'Portal link is required for Pay on Portal',
        });
    }

    if (data.paymentMode !== 'bank_transfer') return;

    const requiredFields: Array<[keyof typeof data, string]> = [
        ['accountName', 'Account name'],
        ['accountNumber', 'Account number'],
        ['ifscCode', 'IFSC code'],
    ];

    for (const [field, label] of requiredFields) {
        const value = data[field];
        if (!value || String(value).trim() === '') {
            ctx.addIssue({
                code: 'custom',
                path: [field],
                message: `${label} is required for bank transfer`,
            });
        }
    }
}

export const FixedExpenseFormSchema = fixedExpenseFormBaseSchema.superRefine((data, ctx) => {
    refineFixedExpenseForm(data, ctx);
});

export const createFixedExpenseFormSchema = (today: string, allowedPastDueDate?: string) =>
    fixedExpenseFormBaseSchema.superRefine((data, ctx) => {
        refineFixedExpenseForm(data, ctx, {
            minDueDate: today,
            allowedPastDueDate,
        });
    });

export type FixedExpenseFormValues = z.infer<typeof FixedExpenseFormSchema>;
