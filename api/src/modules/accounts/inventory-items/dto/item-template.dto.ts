import { z } from "zod";

export const templateFieldInputSchema = z.object({
    fieldKey: z.string().trim().min(1, "Field key is required").max(80).regex(/^[A-Za-z][A-Za-z0-9_]*$/, "Field key must start with a letter and contain only letters, numbers, or underscores"),
    label: z.string().trim().min(1, "Label is required").max(120),
    kind: z.enum(["select", "number", "text"]),
    isRequired: z.boolean().default(false),
    options: z.string().trim().max(2000).nullable().optional(),
    minValue: z.union([z.number(), z.string()]).nullable().optional(),
    minExclusive: z.boolean().default(false),
    maxValue: z.union([z.number(), z.string()]).nullable().optional(),
    isInteger: z.boolean().default(false),
    suffix: z.string().trim().max(40).nullable().optional(),
    listColumn: z.enum(["type"]).nullable().optional(),
    visibilityRules: z.string().trim().max(500).nullable().optional(),
    sortOrder: z.number().int().min(0).optional(),
});

export const createTemplateSchema = z.object({
    itemGroup: z.enum(["AC", "DC"]),
    category: z.string().trim().min(1, "Category is required").max(80),
    itemName: z.string().trim().min(1, "Item name is required").max(120),
    codeTemplate: z.string().trim().max(200).nullable().optional(),
    defaultHsn: z.string().trim().max(30).refine(v => !v || /^\d{4,8}$/.test(v), "HSN code must contain 4 to 8 digits").nullable().optional(),
    defaultUnit: z.string().trim().max(80).nullable().optional(),
    unitOptions: z.string().trim().max(500).nullable().optional(),
    conversionPairs: z.string().trim().max(500).nullable().optional(),
    pending: z.boolean().default(false),
    hsnNotApplicable: z.boolean().default(false),
    sortOrder: z.number().int().min(0).optional(),
    isActive: z.boolean().default(true),
    fields: z.array(templateFieldInputSchema).default([]),
});

export const updateTemplateSchema = createTemplateSchema.partial();

export type CreateTemplateInput = z.infer<typeof createTemplateSchema>;
export type UpdateTemplateInput = z.infer<typeof updateTemplateSchema>;
