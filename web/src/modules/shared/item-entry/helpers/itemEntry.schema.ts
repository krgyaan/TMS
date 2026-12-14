import { z } from "zod";

export const HO_WAREHOUSE_OPTIONS = [
    { id: "HO", name: "HO" },
    { id: "Project", name: "Project" },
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
                    message: "Project is required when Warehouse is Project",
                });
            }

            if (!isEdit) {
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

export const hoInFormSchema = z
    .object({
        hoItemId: z.number().int().positive().nullable(),
        qty: z.number().nullable(),
        amount: z.number().nullable(),
        make: z.string().trim().max(255, "Make must be at most 255 characters").optional(),
        model: z.string().trim().max(255, "Model must be at most 255 characters").optional(),
        proof: z.string().trim().max(1000).optional(),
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
        if (values.amount === null || !Number.isFinite(values.amount)) {
            ctx.addIssue({
                code: "custom",
                path: ["amount"],
                message: "Amount is required",
            });
        } else if (values.amount < 0) {
            ctx.addIssue({
                code: "custom",
                path: ["amount"],
                message: "Amount cannot be negative",
            });
        }
    });

export type HoInFormValues = z.infer<typeof hoInFormSchema>;
