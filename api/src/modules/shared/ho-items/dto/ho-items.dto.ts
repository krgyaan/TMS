import { BadRequestException } from "@nestjs/common";
import { z } from "zod";

export const HO_WAREHOUSE_VALUES = ["HO", "Project"] as const;
export type HoWarehouse = (typeof HO_WAREHOUSE_VALUES)[number];

export const HO_ITEM_LIST_WAREHOUSE_FILTERS = ["HO", "Project", "ho_main", "ho_sub", "project_location"] as const;
export type HoItemListWarehouseFilter = (typeof HO_ITEM_LIST_WAREHOUSE_FILTERS)[number];

export const HO_MOVEMENT_TYPES = ["IN", "OUT"] as const;
export type HoMovementType = (typeof HO_MOVEMENT_TYPES)[number];

export const HO_PARTY_TYPES = ["VENDOR", "PROJECT", "OLD_STOCK"] as const;
export type HoPartyType = (typeof HO_PARTY_TYPES)[number];

export const CreateHoItemSchema = z
    .object({
        itemCode: z
            .number({ required_error: "Item code is required", invalid_type_error: "Item code must be a valid item ID" })
            .int("Item code must be an integer")
            .positive("Item code must be positive"),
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
        itemCode: z.number({ invalid_type_error: "Item code must be a valid item ID" }).int("Item code must be an integer").positive("Item code must be positive").optional(),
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
        qty: z
            .number({ invalid_type_error: "Quantity must be a number" })
            .finite("Quantity must be a valid number")
            .min(0, "Quantity cannot be negative")
            .optional(),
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

export const CreateHoInMovementSchema = z
    .object({
        hoItemId: z.number({ invalid_type_error: "Item must be a valid ID" }).int("Item must be an integer").positive("Item must be positive").optional(),
        inventoryItemId: z
            .number({ invalid_type_error: "Item Master ID must be a valid ID" })
            .int("Item Master ID must be an integer")
            .positive("Item Master ID must be positive")
            .optional(),
        description: z.string().trim().max(500).nullable().optional(),
        hsnSac: z.string().trim().max(100).nullable().optional(),
        unit: z.string().trim().max(40).nullable().optional(),
        qty: z
            .number({ required_error: "Quantity is required", invalid_type_error: "Quantity must be a number" })
            .finite("Quantity must be a valid number")
            .positive("Quantity must be greater than 0"),
        rate: z.number({ invalid_type_error: "Rate must be a number" }).finite("Rate must be a valid number").min(0, "Rate cannot be negative").optional(),
        gstPercent: z.number({ invalid_type_error: "GST % must be a number" }).finite("GST % must be a valid number").min(0).max(100).optional().default(0),
        amount: z
            .number({ invalid_type_error: "Amount must be a number" })
            .finite("Amount must be a valid number")
            .min(0, "Amount cannot be negative")
            .optional()
            .default(0),
        make: z.string().trim().max(255, "Make must be at most 255 characters").nullable().optional(),
        model: z.string().trim().max(255, "Model must be at most 255 characters").nullable().optional(),
        proof: z.string().trim().max(1000, "Proof path must be at most 1000 characters").nullable().optional(),
        remark: z.string().trim().max(500).nullable().optional(),
    })
    .superRefine((values, ctx) => {
        if (!values.hoItemId && !values.inventoryItemId) {
            ctx.addIssue({
                code: z.ZodIssueCode.custom,
                path: ["inventoryItemId"],
                message: "Item is required",
            });
        }
    });

export type CreateHoInMovementDto = z.infer<typeof CreateHoInMovementSchema>;

export const CreateHoInBatchSchema = z.object({
    destinationWarehouse: z.enum(HO_WAREHOUSE_VALUES).optional().default("HO"),
    partyType: z.enum(HO_PARTY_TYPES).optional().default("VENDOR"),
    vendorId: z.number().int().positive().nullable().optional(),
    projectId: z.number().int().positive().nullable().optional(),
    partyAddress: z.string().trim().max(1000).nullable().optional(),
    proof: z.string().trim().max(1000, "Proof path must be at most 1000 characters").nullable().optional(),
    items: z.array(CreateHoInMovementSchema).min(1, "At least one item is required").max(100, "Maximum 100 items per submission"),
});

export type CreateHoInBatchDto = z.infer<typeof CreateHoInBatchSchema>;

export const CreateHoOutMovementSchema = z.object({
    hoItemId: z.number({ required_error: "Item is required", invalid_type_error: "Item must be a valid ID" }).int("Item must be an integer").positive("Item must be positive"),
    description: z.string().trim().max(500).nullable().optional(),
    hsnSac: z.string().trim().max(100).nullable().optional(),
    unit: z.string().trim().max(40).nullable().optional(),
    qty: z
        .number({ required_error: "Quantity is required", invalid_type_error: "Quantity must be a number" })
        .finite("Quantity must be a valid number")
        .positive("Quantity must be greater than 0"),
    rate: z.number({ invalid_type_error: "Rate must be a number" }).finite("Rate must be a valid number").min(0, "Rate cannot be negative").optional(),
    gstPercent: z.number({ invalid_type_error: "GST % must be a number" }).finite("GST % must be a valid number").min(0).max(100).optional().default(0),
    amount: z.number({ invalid_type_error: "Amount must be a number" }).finite("Amount must be a valid number").min(0, "Amount cannot be negative").optional().default(0),
    make: z.string().trim().max(255, "Make must be at most 255 characters").nullable().optional(),
    model: z.string().trim().max(255, "Model must be at most 255 characters").nullable().optional(),
    remark: z.string().trim().max(500, "Remark must be at most 500 characters").nullable().optional(),
});

export type CreateHoOutMovementDto = z.infer<typeof CreateHoOutMovementSchema>;

export const CreateHoOutBatchSchema = z.object({
    projectId: z.number().int().positive().nullable().optional(),
    partyAddress: z.string().trim().max(1000).nullable().optional(),
    items: z.array(CreateHoOutMovementSchema).min(1, "At least one item is required").max(100, "Maximum 100 items per submission"),
});

export type CreateHoOutBatchDto = z.infer<typeof CreateHoOutBatchSchema>;

export const HoItemSortFields = ["id", "itemCode", "itemDescription", "warehouse", "projectName", "qty", "price", "createdAt", "updatedAt"] as const;

export type HoItemSortField = (typeof HoItemSortFields)[number];

export const HoItemListQuerySchema = z.object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(200).default(50),
    search: z.string().trim().optional(),
    warehouse: z.enum(HO_ITEM_LIST_WAREHOUSE_FILTERS).optional(),
    projectId: z.coerce.number().int().positive().optional(),
    sortBy: z.enum(HoItemSortFields).default("createdAt"),
    sortOrder: z.enum(["asc", "desc"]).default("desc"),
});

export type HoItemListQueryDto = z.infer<typeof HoItemListQuerySchema>;

export const HoTodayMovementsQuerySchema = z.object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(200).default(50),
    type: z.enum(HO_MOVEMENT_TYPES).optional(),
    warehouse: z.enum(HO_WAREHOUSE_VALUES).optional(),
    search: z.string().trim().optional(),
    date: z
        .string()
        .trim()
        .regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be in YYYY-MM-DD format")
        .optional(),
    groupBy: z.enum(["item", "movement"]).optional().default("movement"),
});

export type HoTodayMovementsQueryDto = z.infer<typeof HoTodayMovementsQuerySchema>;

export const HoPackagingListQuerySchema = z.object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(200).default(50),
    direction: z.enum(HO_MOVEMENT_TYPES).optional(),
    warehouse: z.enum(HO_WAREHOUSE_VALUES).optional(),
    search: z.string().trim().optional(),
    date: z
        .string()
        .trim()
        .regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be in YYYY-MM-DD format")
        .optional(),
});

export type HoPackagingListQueryDto = z.infer<typeof HoPackagingListQuerySchema>;

export const UpdatePackagingListItemSchema = z
    .object({
        qty: z
            .number({ invalid_type_error: "Quantity must be a number" })
            .finite("Quantity must be a valid number")
            .positive("Quantity must be greater than 0")
            .optional(),
        rate: z
            .number({ invalid_type_error: "Rate must be a number" })
            .finite("Rate must be a valid number")
            .min(0, "Rate cannot be negative")
            .optional(),
        unit: z.string().trim().max(40, "Unit must be at most 40 characters").nullable().optional(),
        make: z.string().trim().max(255, "Make must be at most 255 characters").nullable().optional(),
        model: z.string().trim().max(255, "Model must be at most 255 characters").nullable().optional(),
    })
    .refine(val => val.qty !== undefined || val.rate !== undefined || val.unit !== undefined || val.make !== undefined || val.model !== undefined, {
        message: "At least one field must be provided to update",
    });

export type UpdatePackagingListItemDto = z.infer<typeof UpdatePackagingListItemSchema>;

export function parseHoSchema<TOutput>(schema: z.ZodType<TOutput, z.ZodTypeDef, unknown>, input: unknown): TOutput {
    const parsed = schema.safeParse(input);
    if (!parsed.success) {
        const message = parsed.error.issues.map(issue => `${issue.path.length > 0 ? `${issue.path.join(".")}: ` : ""}${issue.message}`).join("; ");
        throw new BadRequestException(message || "Invalid request payload");
    }
    return parsed.data;
}
