import { z } from "zod";
import { getTermDefinition } from "./purchaseOrderTerms";

export const productItemSchema = z
    .object({
        inventoryItemId: z.number().int().positive().nullable().optional(),
        itemCode: z.string().max(80).nullable().optional(),
        hsnSac: z.string().max(100).nullable().optional(),
        description: z.string().min(1, "Description is required"),
        qty: z
            .number()
            .nullable()
            .refine(v => v !== null && v > 0, "Qty must be greater than 0"),
        unit: z.string(),
        rate: z
            .number()
            .nullable()
            .refine(v => v !== null && v >= 0, "Rate is required"),
        gstRate: z.number(),
    })
    .superRefine((data, ctx) => {
        if (!data.inventoryItemId || !data.itemCode?.trim()) {
            ctx.addIssue({
                code: z.ZodIssueCode.custom,
                path: ["itemCode"],
                message: "Select an item code",
            });
        }
    });

const termRowSchema = z.object({
    key: z.string().optional(),
    field: z.string().min(1, "Field is required"),
    value: z.string(),
    values: z.array(z.string()).optional(),
});

export const purchaseOrderFormSchema = z
    .object({
        poType: z.enum(["new", "pi"]),
        piAttachments: z.array(z.string()),
        category: z.string().min(1, "Category is required"),
        poDate: z.string().min(1, "PO date is required"),

        sellerId: z.string(),
        sellerGstId: z.string(),
        sellerName: z.string().min(1, "Seller name is required"),
        sellerEmail: z.string(),
        sellerAddress: z.string(),
        sellerGstNo: z.string(),
        sellerPanNo: z.string(),
        sellerMsmeNo: z.string(),
        sellerCinNo: z.string(),
        // Our-side contact, filled by "Quick Fill from Team Member".
        contactPersonName: z.string(),
        contactPersonPhone: z.string(),
        contactPersonEmail: z.string(),
        // Vendor-side contact, filled by the seller's contact person picker.
        vendorPersonId: z.string(),
        vendorContactPersonName: z.string(),
        vendorContactPersonPhone: z.string(),
        vendorContactPersonEmail: z.string(),

        partyId: z.string(),
        selectedUserId: z.string(),
        selectedCertRecipients: z.array(z.string()).min(1, "At least one certificate recipient is required"),
        shipToName: z.string().min(1, "Ship to name is required"),
        shippingAddress: z.string().min(1, "Shipping address is required"),
        shipToGst: z.string(),
        shipToPan: z.string(),
        shipToContactPerson: z.string(),
        shipToContactPhone: z.string(),
        shipToContactEmail: z.string(),

        products: z.array(productItemSchema).min(1, "At least one product is required"),

        quotationNo: z.string(),
        quotationDate: z.string(),
        termsAndConditions: z.array(termRowSchema),
        technicalSpecsAttachments: z.array(z.string()),
        accessoriesPackagingListAttachments: z.array(z.string()),
        remarks: z.string(),
    })
    .superRefine((data, ctx) => {
        if (data.poType === "pi" && data.piAttachments.length === 0) {
            ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["piAttachments"], message: "Invoice copy is required for PI-based PO" });
        }

        data.termsAndConditions.forEach((term, index) => {
            const definition = getTermDefinition(term.key);
            if (!definition) return;

            if (definition.input === "invoiceDocuments") {
                if (!term.values?.length && !term.value.trim()) {
                    ctx.addIssue({
                        code: z.ZodIssueCode.custom,
                        path: ["termsAndConditions", index, "values"],
                        message: "Select at least one document needed with invoice",
                    });
                }
                return;
            }

            const value = term.value.trim();
            if (definition.required && !value) {
                ctx.addIssue({
                    code: z.ZodIssueCode.custom,
                    path: ["termsAndConditions", index, "value"],
                    message: `${definition.label} is required`,
                });
                return;
            }

            if (definition.options && value && !definition.options.includes(value)) {
                ctx.addIssue({
                    code: z.ZodIssueCode.custom,
                    path: ["termsAndConditions", index, "value"],
                    message: `Select a valid option for ${definition.label}`,
                });
            }
        });
    });

export type PurchaseOrderFormValues = z.infer<typeof purchaseOrderFormSchema>;
export type ProductFormItem = z.infer<typeof productItemSchema>;
export type TermFormItem = z.infer<typeof termRowSchema>;
