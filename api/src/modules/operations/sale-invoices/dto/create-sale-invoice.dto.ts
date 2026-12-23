import { z } from "zod";

export const createSaleInvoiceSchema = z.object({
    projectId: z.number(),
    woDetailId: z.number().optional(),
    invoiceDate: z.string().min(1, "Invoice date is required"),
    projectManagerName: z.string().optional().default(""),
    projectManagerPhone: z.string().optional().default(""),
    projectManagerEmail: z.string().optional().default(""),
    billingCustomerName: z.string().min(1, "Billing customer name is required"),
    billingAddress: z.string().min(1, "Billing address is required"),
    billingGst: z.string().optional().default(""),
    billingPin: z
        .string()
        .trim()
        .regex(/^(?:[1-9][0-9]{5})?$/, "Enter a valid 6-digit PIN code")
        .optional()
        .default(""),
    billingStateName: z.string().optional().default(""),
    billingPlaceOfSupply: z.string().optional().default(""),
    billingContactPerson: z.string().optional().default(""),
    billingPhone: z.string().optional().default(""),
    billingEmail: z.string().optional().default(""),
    billingPanNo: z.string().optional().default(""),
    billingAddressId: z.number().optional().nullable().default(null),
    shippingCustomerName: z.string().min(1, "Shipping customer name is required"),
    shippingAddress: z.string().min(1, "Shipping address is required"),
    shippingGst: z.string().optional().default(""),
    shippingPin: z
        .string()
        .trim()
        .regex(/^(?:[1-9][0-9]{5})?$/, "Enter a valid 6-digit PIN code")
        .optional()
        .default(""),
    shippingStateName: z.string().optional().default(""),
    shippingPlaceOfSupply: z.string().optional().default(""),
    shippingContactPerson: z.string().optional().default(""),
    shippingPhone: z.string().optional().default(""),
    shippingPanNo: z.string().optional().default(""),
    shippingAddressId: z.number().optional().nullable().default(null),
    transporterId: z.number().optional().nullable().default(null),
    transportVia: z.string().optional().default(""),
    dispatchFromName: z.string().optional().default(""),
    dispatchFromAddress: z.string().optional().default(""),
    dispatchFromGst: z.string().optional().default(""),
    dispatchVehicleNo: z.string().optional().default(""),
    dispatchLrNo: z.string().optional().default(""),
    freight: z.number().optional().default(0),
    otherCharges: z.number().optional().default(0),
    roundOff: z.number().optional().default(0),
    items: z
        .array(
            z.object({
                lineItemSrNo: z.number().int().min(0, "Line item is required"),
                purchaseOrderProductId: z.number().nullable().optional(),
                inventoryId: z.number().int().positive().optional(),
                inventoryQuantity: z.number().positive().optional(),
                inventoryUnit: z.string().optional(),
                conversionFactor: z.number().positive().optional(),
                srNo: z.number().optional(),
                itemDescription: z.string().min(1, "Description is required"),
                qty: z.number().positive("Qty must be greater than 0"),
                rate: z.number().min(0, "Rate is required"),
                discountPercent: z.number().min(0).max(100).optional().default(0),
                gstRate: z.number().default(18),
                unit: z.string().optional(),
                hsnSac: z.string().optional(),
            })
        )
        .min(1, "At least one item is required"),
    remarks: z.string().optional().default(""),
});

export type CreateSaleInvoiceDto = z.infer<typeof createSaleInvoiceSchema>;
