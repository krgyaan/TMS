import { z } from "zod";
import type { HoWarehouse } from "./itemEntry.types";

export const HO_WAREHOUSE_LABELS: Record<HoWarehouse, string> = {
    HO: "HO Central WH",
    Project: "HO Project WH",
};

export function getHoWarehouseLabel(warehouse: HoWarehouse): string {
    return HO_WAREHOUSE_LABELS[warehouse];
}

export function formatQtyWithUnit(qty: number | null | undefined, uom?: string | null): string {
    if (qty === null || qty === undefined) return "—";
    const formatted = Number(qty).toLocaleString("en-IN", { maximumFractionDigits: 2 });
    const unit = uom?.trim();
    return unit ? `${formatted} ${unit}` : formatted;
}

/**
 * Builds deduplicated unit options from an item's primary `unit` (including
 * comma-separated values like "Kgs, Mtrs"), optional `conversionUnit`, and
 * optional template `unitOptions`.
 */
export function parseUnits(...sources: Array<string | null | undefined>): string[] {
    const seen = new Set<string>();
    const options: string[] = [];
    for (const source of sources) {
        if (!source) continue;
        for (const part of source.split(",")) {
            const trimmed = part.trim();
            if (!trimmed) continue;
            const key = trimmed.toLowerCase();
            if (seen.has(key)) continue;
            seen.add(key);
            options.push(trimmed);
        }
    }
    return options;
}

export const parseUnitOptions = parseUnits;

export const HO_WAREHOUSE_OPTIONS = [
    { id: "HO", name: HO_WAREHOUSE_LABELS.HO },
    { id: "Project", name: HO_WAREHOUSE_LABELS.Project },
] as const;

export const buildHoItemFormSchema = (isEdit: boolean) =>
    z
        .object({
            itemCode: z.number().int().positive().nullable(),
            itemDescription: z
                .string()
                .trim()
                .min(1, "Item Description is required")
                .max(500, "Item Description must be at most 500 characters"),
            warehouse: z.enum(["HO", "Project"], {
                message: "Warehouse is required",
            }),
            projectId: z.number().int().positive().nullable().optional(),
            qty: z.number().nullable(),
            price: z.number().nullable(),
        })
        .superRefine((values, ctx) => {
            if (values.itemCode === null || !Number.isInteger(values.itemCode) || values.itemCode <= 0) {
                ctx.addIssue({
                    code: "custom",
                    path: ["itemCode"],
                    message: "Item Code is required",
                });
            }

            if (values.warehouse === "Project" && (!values.projectId || values.projectId <= 0)) {
                ctx.addIssue({
                    code: "custom",
                    path: ["projectId"],
                    message: `Project is required when Warehouse is ${HO_WAREHOUSE_LABELS.Project}`,
                });
            }

            if (values.qty === null || !Number.isFinite(values.qty)) {
                ctx.addIssue({
                    code: "custom",
                    path: ["qty"],
                    message: "Quantity is required",
                });
            } else if (!isEdit && values.qty <= 0) {
                ctx.addIssue({
                    code: "custom",
                    path: ["qty"],
                    message: "Quantity must be greater than 0",
                });
            } else if (isEdit && values.qty < 0) {
                ctx.addIssue({
                    code: "custom",
                    path: ["qty"],
                    message: "Quantity cannot be negative",
                });
            }

            if (values.price === null || !Number.isFinite(values.price)) {
                ctx.addIssue({
                    code: "custom",
                    path: ["price"],
                    message: "Price is required",
                });
            } else if (values.price < 0) {
                ctx.addIssue({
                    code: "custom",
                    path: ["price"],
                    message: "Price cannot be negative",
                });
            }
        });

export const hoItemFormSchema = buildHoItemFormSchema(false);
export type HoItemFormValues = z.infer<typeof hoItemFormSchema>;

export const hoInRowSchema = z
    .object({
        inventoryItemId: z.number().int().positive().nullable(),
        itemLabel: z.string().optional(),
        description: z.string().trim().max(500).optional(),
        hsnSac: z.string().trim().max(100).optional(),
        uom: z.string().trim().max(40).optional(),
        availableUnits: z.array(z.string()).optional(),
        qty: z.number().nullable(),
        rate: z.number().nullable(),
        gstPercent: z.number().min(0).max(100).optional(),
        amount: z.number().nullable().optional(),
        make: z.string().trim().max(255, "Make must be at most 255 characters").optional(),
        model: z.string().trim().max(255, "Model must be at most 255 characters").optional(),
        proof: z.string().trim().max(1000).optional(),
        remark: z.string().trim().max(500).optional(),
    })
    .superRefine((values, ctx) => {
        if (values.inventoryItemId === null || !Number.isInteger(values.inventoryItemId) || values.inventoryItemId <= 0) {
            ctx.addIssue({
                code: "custom",
                path: ["inventoryItemId"],
                message: "Item is required",
            });
        }
        if ((values.availableUnits?.length ?? 0) > 1 && (!values.uom || !values.uom.trim())) {
            ctx.addIssue({
                code: "custom",
                path: ["uom"],
                message: "Unit is required",
            });
        } else if (values.uom && values.uom.includes(",")) {
            ctx.addIssue({
                code: "custom",
                path: ["uom"],
                message: "Select a single unit from the dropdown",
            });
        }
        if (values.qty === null || !Number.isFinite(values.qty)) {
            ctx.addIssue({
                code: "custom",
                path: ["qty"],
                message: "Quantity is required",
            });
        } else if (values.qty <= 0) {
            ctx.addIssue({
                code: "custom",
                path: ["qty"],
                message: "Quantity must be greater than 0",
            });
        }
        if (values.rate !== null && values.rate !== undefined) {
            if (!Number.isFinite(values.rate)) {
                ctx.addIssue({
                    code: "custom",
                    path: ["rate"],
                    message: "Rate must be a valid number",
                });
            } else if (values.rate < 0) {
                ctx.addIssue({
                    code: "custom",
                    path: ["rate"],
                    message: "Rate cannot be negative",
                });
            }
        }
    });

export const hoInFormSchema = z
    .object({
        destinationWarehouse: z.enum(["HO", "Project"]).nullable(),
        partyType: z.enum(["VENDOR", "PROJECT", "OLD_STOCK"]).nullable(),
        vendorId: z.number().int().positive().nullable().optional(),
        projectId: z.number().int().positive().nullable().optional(),
        partyAddress: z.string().max(1000).optional(),
        proof: z.string().trim().max(1000).optional(),
        items: z.array(hoInRowSchema).min(1, "At least one item is required"),
    })
    .superRefine((values, ctx) => {
        if (!values.destinationWarehouse) {
            ctx.addIssue({
                code: "custom",
                path: ["destinationWarehouse"],
                message: "Destination Warehouse is required",
            });
        }
        if (!values.partyType) {
            ctx.addIssue({
                code: "custom",
                path: ["partyType"],
                message: "Source type is required",
            });
        }
        if (values.partyType === "VENDOR" && (!values.vendorId || values.vendorId <= 0)) {
            ctx.addIssue({
                code: "custom",
                path: ["vendorId"],
                message: "Vendor is required",
            });
        }
        if ((values.partyType === "PROJECT" || values.destinationWarehouse === "Project") && (!values.projectId || values.projectId <= 0)) {
            ctx.addIssue({
                code: "custom",
                path: ["projectId"],
                message: "Project is required",
            });
        }
    });

export type HoInRowFormValues = z.infer<typeof hoInRowSchema>;
export type HoInFormValues = z.infer<typeof hoInFormSchema>;

export const hoOutRowSchema = z
    .object({
        hoItemId: z.number().int().positive().nullable(),
        description: z.string().trim().max(500).optional(),
        hsnSac: z.string().trim().max(100).optional(),
        uom: z.string().trim().max(40).optional(),
        availableUnits: z.array(z.string()).optional(),
        qty: z.number().nullable(),
        rate: z.number().nullable(),
        gstPercent: z.number().min(0).max(100).optional(),
        amount: z.number().nullable().optional(),
        make: z.string().trim().max(255, "Make must be at most 255 characters").optional(),
        model: z.string().trim().max(255, "Model must be at most 255 characters").optional(),
        remark: z.string().trim().max(500, "Remark must be at most 500 characters").optional(),
    })
    .superRefine((values, ctx) => {
        if (values.hoItemId === null || !Number.isInteger(values.hoItemId) || values.hoItemId <= 0) {
            ctx.addIssue({
                code: "custom",
                path: ["hoItemId"],
                message: "Item is required",
            });
        }
        if (values.qty === null || !Number.isFinite(values.qty)) {
            ctx.addIssue({
                code: "custom",
                path: ["qty"],
                message: "Quantity is required",
            });
        } else if (values.qty <= 0) {
            ctx.addIssue({
                code: "custom",
                path: ["qty"],
                message: "Quantity must be greater than 0",
            });
        }
        if (values.rate !== null && values.rate !== undefined) {
            if (!Number.isFinite(values.rate)) {
                ctx.addIssue({
                    code: "custom",
                    path: ["rate"],
                    message: "Rate must be a valid number",
                });
            } else if (values.rate < 0) {
                ctx.addIssue({
                    code: "custom",
                    path: ["rate"],
                    message: "Rate cannot be negative",
                });
            }
        }
    });

export const hoOutFormSchema = z
    .object({
        projectId: z.number().int().positive().nullable(),
        partyAddress: z.string().max(1000).optional(),
        items: z.array(hoOutRowSchema).min(1, "At least one item is required"),
    })
    .superRefine((values, ctx) => {
        if (!values.projectId || values.projectId <= 0) {
            ctx.addIssue({
                code: "custom",
                path: ["projectId"],
                message: "Project is required",
            });
        }
    });

export type HoOutRowFormValues = z.infer<typeof hoOutRowSchema>;
export type HoOutFormValues = z.infer<typeof hoOutFormSchema>;
