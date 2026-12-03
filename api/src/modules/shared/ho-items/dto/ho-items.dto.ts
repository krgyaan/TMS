import { BadRequestException } from "@nestjs/common";
import { z } from "zod";

export const HO_WAREHOUSE_VALUES = ["HO", "Project"] as const;
export type HoWarehouse = (typeof HO_WAREHOUSE_VALUES)[number];

export const HO_MOVEMENT_TYPES = ["IN", "OUT"] as const;
export type HoMovementType = (typeof HO_MOVEMENT_TYPES)[number];

export const CreateHoItemSchema = z
    .object({
        itemCode: z.string({ required_error: "Item code is required" }).trim().min(1, "Item code is required").max(100, "Item code must be at most 100 characters"),
        itemDescription: z
            .string({ required_error: "Item description is required" })
            .trim()
            .min(1, "Item description is required")
            .max(500, "Item description must be at most 500 characters"),
        warehouse: z.enum(HO_WAREHOUSE_VALUES, {
            required_error: "Warehouse is required",
            invalid_type_error: "Warehouse must be HO or Project",
        }),
        projectId: z
            .number({ invalid_type_error: "Project ID must be a number" })
            .int("Project ID must be an integer")
            .positive("Project ID must be positive")
            .nullable()
            .optional(),
        qty: z
            .number({ required_error: "Quantity is required", invalid_type_error: "Quantity must be a number" })
            .finite("Quantity must be a valid number")
            .positive("Quantity must be greater than 0"),
        price: z
            .number({ required_error: "Price is required", invalid_type_error: "Price must be a number" })
            .finite("Price must be a valid number")
            .min(0, "Price cannot be negative"),
    })
    .superRefine((values, ctx) => {
        if (values.warehouse === "Project" && !values.projectId) {
            ctx.addIssue({
                code: z.ZodIssueCode.custom,
                path: ["projectId"],
                message: "Project is required when warehouse is Project",
            });
        }
    });

export type CreateHoItemDto = z.infer<typeof CreateHoItemSchema>;

export const UpdateHoItemSchema = z
    .object({
        itemCode: z.string().trim().min(1, "Item code is required").max(100, "Item code must be at most 100 characters").optional(),
        itemDescription: z.string().trim().min(1, "Item description is required").max(500, "Item description must be at most 500 characters").optional(),
        warehouse: z
            .enum(HO_WAREHOUSE_VALUES, {
                invalid_type_error: "Warehouse must be HO or Project",
            })
            .optional(),
        projectId: z
            .number({ invalid_type_error: "Project ID must be a number" })
            .int("Project ID must be an integer")
            .positive("Project ID must be positive")
            .nullable()
            .optional(),
        qty: z.number({ invalid_type_error: "Quantity must be a number" }).finite("Quantity must be a valid number").positive("Quantity must be greater than 0").optional(),
        price: z.number({ invalid_type_error: "Price must be a number" }).finite("Price must be a valid number").min(0, "Price cannot be negative").optional(),
    })
    .superRefine((values, ctx) => {
        if (values.warehouse === "Project" && values.projectId === null) {
            ctx.addIssue({
                code: z.ZodIssueCode.custom,
                path: ["projectId"],
                message: "Project is required when warehouse is Project",
            });
        }
    });

export type UpdateHoItemDto = z.infer<typeof UpdateHoItemSchema>;

export const HoItemSortFields = ["id", "itemCode", "itemDescription", "warehouse", "projectName", "qty", "price", "createdAt", "updatedAt"] as const;

export type HoItemSortField = (typeof HoItemSortFields)[number];

export const HoItemListQuerySchema = z.object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(200).default(50),
    search: z.string().trim().optional(),
    warehouse: z.enum(HO_WAREHOUSE_VALUES).optional(),
    projectId: z.coerce.number().int().positive().optional(),
    sortBy: z.enum(HoItemSortFields).default("createdAt"),
    sortOrder: z.enum(["asc", "desc"]).default("desc"),
});

export type HoItemListQueryDto = z.infer<typeof HoItemListQuerySchema>;

export function parseHoSchema<TOutput>(schema: z.ZodType<TOutput, z.ZodTypeDef, unknown>, input: unknown): TOutput {
    const parsed = schema.safeParse(input);
    if (!parsed.success) {
        const message = parsed.error.issues.map(issue => `${issue.path.length > 0 ? `${issue.path.join(".")}: ` : ""}${issue.message}`).join("; ");
        throw new BadRequestException(message || "Invalid request payload");
    }
    return parsed.data;
}
