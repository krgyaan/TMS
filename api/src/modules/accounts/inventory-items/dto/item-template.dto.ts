import { z } from "zod";
import { isValidConversionFormulaSyntax } from "../conversion-rules";
import { parseConversionPairs } from "../item-catalog-mapper";

const conversionPairSchema = z.object({
    from: z.string().trim().min(1, "From unit is required").max(80),
    to: z.string().trim().min(1, "To unit is required").max(80),
    factor: z.number().positive("Factor must be greater than 0").optional(),
    formula: z
        .string()
        .trim()
        .max(160)
        .refine(v => isValidConversionFormulaSyntax(v), "Invalid conversion formula syntax")
        .optional(),
}).refine(pair => pair.from !== pair.to, "From unit and To unit must differ");

const conversionPairsTextSchema = z
    .string()
    .trim()
    .max(1000)
    .refine(value => {
        if (!value || value.toUpperCase() === "NONE") return true;
        const rawEntries = value.split(",").map(s => s.trim()).filter(Boolean);
        const parsed = parseConversionPairs(value);
        if (!parsed || parsed.length !== rawEntries.length) return false;
        return parsed.every(pair => {
            if (pair.from === pair.to) return false;
            if (pair.formula !== undefined && !isValidConversionFormulaSyntax(pair.formula)) return false;
            if (pair.factor !== undefined && (!Number.isFinite(pair.factor) || pair.factor <= 0)) return false;
            return true;
        });
    }, "Invalid conversion rules format (use NONE, From->To, From->To=Factor, or From->To=formula:expr)")
    .nullable()
    .optional();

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
    itemGroup: z.enum(["AC", "DC", "Common"]),
    category: z.string().trim().min(1, "Category is required").max(80),
    itemName: z.string().trim().min(1, "Item name is required").max(120),
    codeTemplate: z.string().trim().max(200).nullable().optional(),
    defaultHsn: z.string().trim().max(30).refine(v => !v || /^\d{4,8}$/.test(v), "HSN code must contain 4 to 8 digits").nullable().optional(),
    defaultHsnByField: z
        .record(
            z.string().trim().min(1),
            z.record(
                z.string().trim().min(1),
                z.string().trim().regex(/^\d{4,8}$/, "HSN code must contain 4 to 8 digits"),
            ),
        )
        .nullable()
        .optional(),
    defaultUnit: z.string().trim().max(80).nullable().optional(),
    unitOptions: z.string().trim().max(500).nullable().optional(),
    conversionPairs: conversionPairsTextSchema,
    conversionPairsByField: z.record(z.string(), z.record(z.string(), z.array(conversionPairSchema))).nullable().optional(),
    pending: z.boolean().default(false),
    hsnNotApplicable: z.boolean().default(false),
    sortOrder: z.number().int().min(0).optional(),
    isActive: z.boolean().default(true),
    fields: z.array(templateFieldInputSchema).default([]),
});

export const updateTemplateSchema = createTemplateSchema.partial();

export type CreateTemplateInput = z.infer<typeof createTemplateSchema>;
export type UpdateTemplateInput = z.infer<typeof updateTemplateSchema>;
