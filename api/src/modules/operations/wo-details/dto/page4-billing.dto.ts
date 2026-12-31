import { z } from "zod";
import { DecimalSchema, PositiveIntSchema } from "./wo-details.dto";
// PAGE 4: BILLING
/**
 * BOQ Item Schema
 */
export const BOQItemSchema = z.object({
  id: PositiveIntSchema.optional(),
  srNo: z.number().int().positive("SR No must be positive"),
  inventoryItemId: PositiveIntSchema.nullable().optional(),
  itemCode: z.string().trim().max(80).nullable().optional(),
  itemDescription: z.string().min(1, "Item description is required"),
  hsnSac: z.string().trim().max(100).nullable().optional(),
  unit: z.string().trim().max(20).nullable().optional(),
  quantity: DecimalSchema,
  rate: DecimalSchema,
  amount: DecimalSchema.optional(), // Basic amount (qty * rate), calculated server-side
  gstRate: DecimalSchema.optional(), // GST percentage input
  gstAmount: DecimalSchema.optional(), // Calculated server-side (basic * gstRate / 100)
  totalAmount: DecimalSchema.optional(), // Calculated server-side (basic + gstAmount)
  sortOrder: z.number().int().optional(),
});

export type BOQItemDto = z.infer<typeof BOQItemSchema>;

const SubmittedBOQItemSchema = BOQItemSchema.superRefine((item, ctx) => {
  if (!item.inventoryItemId) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["itemCode"],
      message: "Select an item code",
    });
  }
});

const OptionalDraftDecimalSchema = z
  .union([DecimalSchema, z.literal(""), z.null()])
  .optional();

const DraftBOQItemSchema = z.object({
  id: PositiveIntSchema.optional(),
  srNo: z.number().int().positive().optional(),
  inventoryItemId: PositiveIntSchema.nullable().optional(),
  itemCode: z.string().trim().max(80).nullable().optional(),
  itemDescription: z.string().nullable().optional().transform((value) => value ?? ""),
  hsnSac: z.string().trim().max(100).nullable().optional(),
  unit: z.string().trim().max(20).nullable().optional(),
  quantity: OptionalDraftDecimalSchema,
  rate: OptionalDraftDecimalSchema,
  amount: DecimalSchema.optional(),
  gstRate: OptionalDraftDecimalSchema,
  gstAmount: DecimalSchema.optional(),
  totalAmount: DecimalSchema.optional(),
  sortOrder: z.number().int().optional(),
});

/**
 * SR Nos type (array of numbers or 'all')
 */
export const SrNosSchema = z.union([
  z.array(z.number().int().positive()).min(1, "At least one SR No is required"),
  z.literal("all"),
]);

export type SrNosDto = z.infer<typeof SrNosSchema>;

/**
 * GST Number Schema
 */
export const GSTSchema = z
  .string()
  .trim()
  .max(15, "GST must be at most 15 characters")
  .transform((value) => value.toUpperCase());
export const RequiredGSTSchema = z
  .string()
  .trim()
  .min(1, "GST number is required")
  .max(15, "GST must be at most 15 characters")
  .transform((value) => value.toUpperCase());
/**
 * Address Schema
 */
export const AddressDraftSchema = z.object({
  id: PositiveIntSchema.optional(),
  srNos: SrNosSchema,
  customerName: z.string().min(1, "Customer name is required").max(255),
  address: z.string().min(1, "Address is required"),
  gst: GSTSchema.nullable().optional().or(z.literal("")),
});

const DraftAddressSchema = AddressDraftSchema.extend({
  customerName: z.string().max(255).optional().default(""),
  address: z.string().optional().default(""),
});

export const AddressSchema = AddressDraftSchema.extend({
  gst: RequiredGSTSchema,
});

export type AddressDto = z.infer<typeof AddressSchema>;

/**
 * Save Page 4 data (all optional for drafts)
 */
export const SavePage4Schema = z.object({
  orderNature: z.enum(["supply", "service", "sitc"]).optional(),
  billingBoq: z.array(DraftBOQItemSchema).optional(),
  buybackBoq: z.array(DraftBOQItemSchema).optional(),
  buybackBoqApplicable: z.boolean().optional(),
  billingAddresses: z.array(DraftAddressSchema).optional(),
  shippingAddresses: z.array(DraftAddressSchema).optional(),
});

export type SavePage4Dto = z.infer<typeof SavePage4Schema>;

/**
 * Submit Page 4 (validates required fields)
 */
export const SubmitPage4Schema = z.object({
  orderNature: z.enum(["supply", "service", "sitc"]).optional(),
  billingBoq: z
    .array(SubmittedBOQItemSchema)
    .min(1, "At least one billing BOQ item is required"),
  buybackBoq: z.array(SubmittedBOQItemSchema).optional().default([]),
  buybackBoqApplicable: z.boolean().optional(),
  billingAddresses: z
    .array(AddressSchema)
    .min(1, "At least one billing address is required"),
  shippingAddresses: z
    .array(AddressSchema)
    .min(1, "At least one shipping address is required"),
});

export type SubmitPage4Dto = z.infer<typeof SubmitPage4Schema>;

/**
 * Page 4 response
 */
export const Page4ResponseSchema = z.object({
  billingBoq: z.array(
    BOQItemSchema.extend({
      id: z.number(),
      amount: z.string(),
      createdAt: z.string(),
      updatedAt: z.string(),
    })
  ),
  buybackBoq: z.array(
    BOQItemSchema.extend({
      id: z.number(),
      amount: z.string(),
      createdAt: z.string(),
      updatedAt: z.string(),
    })
  ),
  billingAddresses: z.array(
    AddressDraftSchema.extend({
      id: z.number(),
      createdAt: z.string(),
      updatedAt: z.string(),
    })
  ),
  shippingAddresses: z.array(
    AddressDraftSchema.extend({
      id: z.number(),
      createdAt: z.string(),
      updatedAt: z.string(),
    })
  ),
  billingTotal: z.string(),
  buybackTotal: z.string(),
});

export type Page4ResponseDto = z.infer<typeof Page4ResponseSchema>;
