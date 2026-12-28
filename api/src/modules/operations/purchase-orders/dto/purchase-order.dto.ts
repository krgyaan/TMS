import { z } from "zod";

const purchaseOrderProductSchema = z
    .object({
        inventoryItemId: z.coerce.number().int().positive("Select an item code"),
        itemCode: z.string().trim().min(1, "Item code is required"),
    })
    .passthrough();

export const upsertPurchaseOrderSchema = z
    .object({
        products: z
            .array(purchaseOrderProductSchema)
            .min(1, "At least one product is required"),
    })
    .passthrough();
