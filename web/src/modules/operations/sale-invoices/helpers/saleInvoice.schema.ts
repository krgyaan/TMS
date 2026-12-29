import { z } from "zod";
import { isValidGstin } from "@/utils/gst";

const REQUIRED_GSTIN = z
    .string()
    .trim()
    .min(1, "GST number is required")
    .transform((value) => value.toUpperCase())
    .refine(isValidGstin, "Enter a valid 15-character GSTIN");
const REQUIRED_PIN = z.string().trim().regex(/^[1-9][0-9]{5}$/, "Enter a valid 6-digit PIN code");
const REQUIRED_ADDRESS = z
    .string()
    .min(1, "Address is required")
    .max(100, "Address must be 100 characters or fewer")
    .refine((value) => value.trim().length > 0, "Address is required");
const REQUIRED_NAME = z.string().min(1, "Customer name is required");
const REQUIRED_STATE = z.string().refine((value) => value.trim().length > 0, "State name is required");
const REQUIRED_CONTACT = z.string().min(1, "Select a contact person");

const saleInvoiceItemSchema = z.object({
    id: z.number().int().positive().optional(),
    lineItemSrNo: z.number().int(),
    purchaseOrderProductId: z.number().int().positive().nullable().optional(),
    inventoryId: z.number().int().positive().optional(),
    inventoryQuantity: z.number().positive().optional(),
    inventoryUnit: z.string().optional(),
    conversionFactor: z.number().positive().optional(),
    isBillable: z.boolean().optional().default(true),
    itemDescription: z.string().min(1, "Description is required"),
    itemCode: z.string().trim().optional().default(""),
    qty: z.number().nullable().refine((v) => v !== null && v > 0, "Qty must be greater than 0"),
    rate: z.number().nullable().refine((v) => v !== null && v >= 0, "Rate is required"),
    gstRate: z.coerce.number().default(18),
    discountPercent: z.coerce.number().min(0).max(100).default(0),
    unit: z.string().optional(),
    hsnSac: z.string().optional(),
});

export function buildSaleInvoiceFormSchema(requireItemMapping = true) {
    return z
    .object({
        invoiceDate: z.string().min(1, "Invoice date is required"),
        selectedProjectManagerId: z.string().min(1, "Select a project manager").default(""),
        projectManagerName: z.string().min(1, "Project manager name is required").default(""),
        projectManagerPhone: z.string().default(""),
        projectManagerEmail: z.string().default(""),

        selectedLineSrNos: z.array(z.number().int()),

        items: z.array(saleInvoiceItemSchema),

        selectedBillingAddressId: z.string().default(""),
        billingCustomerName: REQUIRED_NAME,
        billingAddress: REQUIRED_ADDRESS,
        billingGst: REQUIRED_GSTIN,
        billingPin: REQUIRED_PIN,
        billingStateName: REQUIRED_STATE,
        billingPlaceOfSupply: z.string().default(""),
        billingContactPerson: REQUIRED_CONTACT,
        billingPhone: z.string().default(""),
        billingEmail: z.string().default(""),
        billingPanNo: z.string().default(""),

        selectedShippingAddressId: z.string().default(""),
        shippingCustomerName: z.string().min(1, "Shipping customer name is required"),
        shippingAddress: REQUIRED_ADDRESS,
        shippingGst: REQUIRED_GSTIN,
        shippingPin: REQUIRED_PIN,
        shippingStateName: REQUIRED_STATE,
        shippingPlaceOfSupply: z.string().default(""),
        shippingContactPerson: REQUIRED_CONTACT,
        shippingPhone: z.string().default(""),
        shippingPanNo: z.string().default(""),

        transporterId: z.string().default(""),
        transportVia: z.string().default(""),

        dispatchFromName: z.string().default(""),
        dispatchFromAddress: z.string().default(""),
        dispatchFromGst: z.string().default(""),
        dispatchVehicleNo: z.string().default(""),
        dispatchLrNo: z.string().default(""),

        freight: z.number().nullable().default(0),
        otherCharges: z.number().nullable().default(0),
        roundOff: z.number().nullable().default(0),

        remarks: z.string().default(""),
    })
    .superRefine((values, ctx) => {
        if (!requireItemMapping) return;
        if (values.selectedLineSrNos.length === 0) {
            ctx.addIssue({
                code: z.ZodIssueCode.custom,
                path: ["selectedLineSrNos"],
                message: "Select at least one WO Billing BOQ line item",
            });
        }
        if (values.items.length === 0) {
            ctx.addIssue({
                code: z.ZodIssueCode.custom,
                path: ["items"],
                message: "Map at least one PO item to a line item",
            });
        }
        const selected = new Set(values.selectedLineSrNos);
        const mappedCounts = new Map<number, number>();
        const seenProducts = new Set<number>();

        values.items.forEach((item, index) => {
            mappedCounts.set(item.lineItemSrNo, (mappedCounts.get(item.lineItemSrNo) ?? 0) + 1);
            const poProductId = item.purchaseOrderProductId ?? null;
            const hasLinkedSource = (poProductId != null && poProductId > 0) || item.inventoryId != null;
            if (!hasLinkedSource) {
                ctx.addIssue({
                    code: z.ZodIssueCode.custom,
                    path: ["items", index, "purchaseOrderProductId"],
                    message: "Map this item to inventory or a PO item before submitting",
                });
            }
            if (poProductId != null && poProductId > 0) {
                if (seenProducts.has(poProductId)) {
                    ctx.addIssue({
                        code: z.ZodIssueCode.custom,
                        path: ["items", index, "purchaseOrderProductId"],
                        message: "This PO item is already mapped — remove the duplicate",
                    });
                }
                seenProducts.add(poProductId);
            }
            if (!selected.has(item.lineItemSrNo)) {
                ctx.addIssue({
                    code: z.ZodIssueCode.custom,
                    path: ["items", index, "lineItemSrNo"],
                    message: `Line item ${item.lineItemSrNo} is not selected`,
                });
            }
        });

        const unmapped = values.selectedLineSrNos.filter((srNo) => !mappedCounts.get(srNo));
        if (unmapped.length > 0) {
            ctx.addIssue({
                code: z.ZodIssueCode.custom,
                path: ["selectedLineSrNos"],
                message: `Line item${unmapped.length > 1 ? "s" : ""} ${unmapped.join(", ")} need${unmapped.length > 1 ? "" : "s"} at least one mapped PO item`,
            });
        }
    });
}

export const saleInvoiceFormSchema = buildSaleInvoiceFormSchema(true);

export type SaleInvoiceFormValues = z.infer<typeof saleInvoiceFormSchema>;
export type SaleInvoiceItemForm = z.infer<typeof saleInvoiceItemSchema>;

export const stepOneFields = ["selectedLineSrNos", "items"] as const;
export const stepTwoFields = [
    "invoiceDate",
    "selectedProjectManagerId",
    "projectManagerName",
    "billingCustomerName",
    "billingAddress",
    "billingGst",
    "billingPin",
    "billingStateName",
    "billingContactPerson",
    "shippingCustomerName",
    "shippingAddress",
    "shippingGst",
    "shippingPin",
    "shippingStateName",
    "shippingContactPerson",
] as const;
export const stepThreeFields = ["freight", "otherCharges", "roundOff"] as const;
