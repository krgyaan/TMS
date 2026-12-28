import { z } from "zod";
import { isValidGstin } from "@/utils/gst.util";

const requiredGstin = z
    .string()
    .trim()
    .min(1, "GST number is required")
    .transform((value) => value.toUpperCase())
    .refine(isValidGstin, "Enter a valid 15-character GSTIN");
const requiredPin = z.string().trim().regex(/^[1-9][0-9]{5}$/, "Enter a valid 6-digit PIN code");
const requiredAddress = z.string().min(1, "Address is required").max(100, "Address must be 100 characters or fewer");

export const createSaleInvoiceSchema = z
    .object({
        projectId: z.number(),
        asDraft: z.boolean().optional().default(false),
        woDetailId: z.number().optional(),
        invoiceDate: z.string().min(1, "Invoice date is required"),
        projectManagerName: z.string().min(1, "Project manager is required"),
        projectManagerPhone: z.string().optional().default(""),
        projectManagerEmail: z.string().optional().default(""),
        billingCustomerName: z.string().min(1, "Billing customer name is required"),
        billingAddress: requiredAddress,
        billingGst: requiredGstin,
        billingPin: requiredPin,
        billingStateName: z.string().trim().min(1, "State name is required"),
        billingPlaceOfSupply: z.string().optional().default(""),
        billingContactPerson: z.string().trim().min(1, "Select a contact person"),
        billingPhone: z.string().optional().default(""),
        billingEmail: z.string().optional().default(""),
        billingPanNo: z.string().optional().default(""),
        billingAddressId: z.number().optional().nullable().default(null),
        shippingCustomerName: z.string().min(1, "Shipping customer name is required"),
        shippingAddress: requiredAddress,
        shippingGst: requiredGstin,
        shippingPin: requiredPin,
        shippingStateName: z.string().trim().min(1, "State name is required"),
        shippingPlaceOfSupply: z.string().optional().default(""),
        shippingContactPerson: z.string().trim().min(1, "Select a contact person"),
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
                    id: z.number().int().positive().optional(),
                    lineItemSrNo: z.number().int().min(0, "Line item is required").optional().default(0),
                    purchaseOrderProductId: z.number().nullable().optional(),
                    inventoryId: z.number().int().positive().optional(),
                    inventoryQuantity: z.number().positive().optional(),
                    inventoryUnit: z.string().optional(),
                    conversionFactor: z.number().positive().optional(),
                    isBillable: z.boolean().optional().default(true),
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
            .default([]),
        remarks: z.string().optional().default(""),
    })
    .superRefine((value, ctx) => {
        if (!value.asDraft && value.items.length === 0) {
            ctx.addIssue({
                code: z.ZodIssueCode.custom,
                path: ["items"],
                message: "At least one item is required",
            });
        }
    });

export type CreateSaleInvoiceDto = z.infer<typeof createSaleInvoiceSchema>;
