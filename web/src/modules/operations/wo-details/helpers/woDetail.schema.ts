import { z } from "zod";

const optionalContactText = (max: number) =>
  z.preprocess(
    (value) => (value == null ? "" : typeof value === "string" ? value.trim() : value),
    z.string().max(max)
  ).optional();

export const ContactSchema = z.object({
  id: z.number().optional(),
  organization: optionalContactText(100),
  departments: z.enum(["EIC", "User", "C&P", "Finance"]).optional(),
  name: optionalContactText(255),
  designation: optionalContactText(50),
  phone: optionalContactText(20),
  email: z.preprocess(
    (value) => (value == null ? "" : typeof value === "string" ? value.trim() : value),
    z.union([z.literal(""), z.email("Enter a valid email address").max(255)])
  ).optional(),
});

const optionalChecklistText = z.preprocess(
  (value) => {
    if (typeof value === "boolean") return String(value);
    if (value == null) return undefined;
    return value;
  },
  z.string().optional()
);

export const TenderChecklistSchema = z.object({
  completeTenderDocuments: optionalChecklistText,
  tenderInfo: optionalChecklistText,
  emdInformation: optionalChecklistText,
  physicalDocumentsSubmission: optionalChecklistText,
  rfq: optionalChecklistText,
  quotation: optionalChecklistText,
  tqDocument: optionalChecklistText,
  priceBreakup: optionalChecklistText,
  documentChecklist: optionalChecklistText,
  costingSheet: optionalChecklistText,
  result: optionalChecklistText,
});

export const Page1FormSchema = z.object({
  contacts: z.array(ContactSchema).optional().default([]),
  tenderDocumentsChecklist: TenderChecklistSchema.optional(),
});

export const Page1SubmitSchema = Page1FormSchema.superRefine((data, ctx) => {
  const contacts = data.contacts ?? [];
  if (contacts.length === 0) {
    ctx.addIssue({
      code: "custom",
      path: ["contacts"],
      message: "At least one contact is required",
    });
    return;
  }

  contacts.forEach((contact, index) => {
    if (!contact.name?.trim()) {
      ctx.addIssue({
        code: "custom",
        path: ["contacts", index, "name"],
        message: "Name is required",
      });
    }
  });
});

// Full project-dashboard BG request details, stored in wo_details.pbg_bg_details.
// Kept permissive on the client; the API validates completeness on submit/acceptance.
export const PbgBgDetailsFormSchema = z.record(z.string(), z.unknown());

export const Page2FormSchema = z.object({
  ldApplicable: z.string().optional(),
  maxLd: z.string().optional(),
  ldStartDate: z.string().optional(),
  maxLdDate: z.string().optional(),
  isPbgApplicable: z.string().optional(),
  filledBgFormat: z.array(z.string()),
  pbgBgDetails: PbgBgDetailsFormSchema.nullable().optional(),
  pbgBgId: z.number().nullable().optional(),
  isContractAgreement: z.string().optional(),
  contractAgreementFormat: z.array(z.string()),
  detailedPoApplicable: z.string().optional(),
  detailedPoFollowupId: z.number().optional(),
});

export const Page3FormSchema = z.object({
  swotStrengths: z.string().optional(),
  swotWeaknesses: z.string().optional(),
  swotOpportunities: z.string().optional(),
  swotThreats: z.string().optional(),
});

export const BOQItemSchema = z.object({
  id: z.number().optional(),
  srNo: z.number().int().positive().optional(),
  inventoryItemId: z.number().int().positive().nullable().optional(),
  itemCode: z.string().max(80).nullable().optional(),
  itemDescription: z.string().optional(),
  hsnSac: z.string().max(100).nullable().optional(),
  unit: z.string().trim().max(20).nullable().optional(),
  quantity: z.number().optional(),
  rate: z.number().optional(),
  amount: z.number().optional(),
  gstRate: z.number().min(0).max(100).optional(),
  gstAmount: z.number().optional(),
  totalAmount: z.number().optional(),
  sortOrder: z.number().optional(),
}).superRefine((item, ctx) => {
  if (!item.inventoryItemId || !item.itemCode?.trim()) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["itemCode"],
      message: "Select an item code",
    });
  }
});

export const AddressSchema = z.object({
  id: z.number().optional(),
  srNos: z.union([
    z.array(z.number().int().positive()).min(1),
    z.literal("all"),
  ]).optional(),
  customerName: z.string().max(255).optional(),
  address: z.string().optional(),
  gst: z
  .string()
  .trim()
  .min(1, "GST number is required")
  .max(15, "GST must be at most 15 characters")
  .transform((value) => value.toUpperCase()),
});

export const Page4FormSchema = z.object({
  orderNature: z.enum(["supply", "service", "sitc"]).or(z.literal("")).optional(),
  billingBoq: z.array(BOQItemSchema).optional().default([]),
  buybackBoq: z.array(BOQItemSchema).optional().default([]),
  buybackBoqApplicable: z.string().optional(),
  billingAddresses: z.array(AddressSchema).optional().default([]),
  shippingAddresses: z.array(AddressSchema).optional().default([]),
});

export const SiteVisitPersonSchema = z.object({
  name: z.string().max(255).optional(),
  phone: z.string().max(20).optional(),
  email: z.string().max(255).optional().or(z.literal("")),
});

export const Page5FormSchema = z.object({
  siteVisitNeeded: z.string().optional(),
  siteVisitPerson: SiteVisitPersonSchema.optional(),
  documentsFromTendering: z.array(z.string()).optional().default([]),
  documentsNeeded: z.array(z.string()).optional().default([]),
  documentsInHouse: z.array(z.string()).optional().default([]),
});

export const Page6FormSchema = z.object({
  costingSheetLink: z.string().optional().or(z.literal("")),
  hasDiscrepancies: z.string().optional(),
  discrepancyComments: z.string().optional(),
});

export const AmendmentSchema = z.object({
  id: z.number().optional(),
  pageNo: z.string().max(100).optional(),
  clauseNo: z.string().max(100).optional(),
  currentStatement: z.string().optional(),
  correctedStatement: z.string().optional(),
});

export const Page7FormSchema = z.object({
  oeWoAmendmentNeeded: z.string().optional(),
  amendments: z.array(AmendmentSchema).optional().default([]),
  oeSignaturePrepared: z.string().optional(),
  courierRequestPrepared: z.string().optional(),
});
