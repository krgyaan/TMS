import { z } from 'zod';
import { PbgBgDetailsBaseSchema, PbgBgDetailsSchema } from './pbg-bg-details.schema';

// COMMON SCHEMAS

export const DecimalSchema = z
  .string()
  .regex(/^\d+(\.\d{1,2})?$/, 'Invalid decimal format')
  .or(z.number().transform(String));

export const PercentageSchema = z
  .string()
  .regex(/^(100(\.00?)?|\d{1,2}(\.\d{1,2})?)$/, 'Invalid percentage (0-100)')
  .or(z.number().min(0).max(100).transform(String));

export const PositiveIntSchema = z.number().int().positive();

// Helper for boolean transformation (handles both boolean and string)
export const BooleanSchema = z
  .union([z.boolean(), z.enum(['true', 'false'])])
  .transform((val) => (typeof val === 'boolean' ? val : val === 'true'));

const OptionalBooleanSchema = BooleanSchema.optional();

// ENUMS

export const WoDetailsStatusEnum = z.enum([
  'draft',
  'in_progress',
  'wo_details_filled',
]);

export const WoAcceptanceStatusEnum = z.enum([
  'pending_review',
  'in_review',
  'queries_pending',
  'awaiting_amendment',
  'pending_signatures',
  'pending_courier',
  'completed',
  'rejected',
]);

export type WoDetailsStatus = z.infer<typeof WoDetailsStatusEnum>;

// RESPONSE SCHEMAS

export const WoDetailsListResponseSchema = z.object({
  id: z.number().int().positive(),
  woBasicDetailId: z.number().int().positive(),
  projectName: z.string().max(255),
  woNumber: z.string().max(255),
  woDate: z.string().date(),
  woValuePreGst: DecimalSchema,
  woValueGstAmt: DecimalSchema,
  ldApplicable: z.boolean(),
  isContractAgreement: z.boolean(),
  oeWoAmendmentNeeded: z.boolean(),
  oeFirstName: z.string().nullable(),
  oeSiteVisitName: z.string().nullable(),
  oeDocsPrepName: z.string().nullable(),
  status: WoDetailsStatusEnum,
  woAcceptanceId: z.number().int().positive().nullable(),
  woAcceptanceStatus: WoAcceptanceStatusEnum.nullable(),
  woAcceptanceDecision: z.string().nullable(),
});

export type WoDetailsListResponseDto = z.infer<
  typeof WoDetailsListResponseSchema
>;

// COMMON DATA SCHEMAS

export const TenderDocumentsChecklistSchema = z.object({
  completeTenderDocuments: BooleanSchema.default(false),
  tenderInfo: BooleanSchema.default(false),
  emdInformation: BooleanSchema.default(false),
  physicalDocumentsSubmission: BooleanSchema.default(false),
  rfq: BooleanSchema.default(false),
  quotation: BooleanSchema.default(false),
  tqDocument: BooleanSchema.default(false),
  priceBreakup: BooleanSchema.default(false),
  documentChecklist: BooleanSchema.default(false),
  costingSheet: BooleanSchema.default(false),
  result: BooleanSchema.default(false),
});

export type TenderDocumentsChecklist = z.infer<
  typeof TenderDocumentsChecklistSchema
>;

export const SiteVisitPersonSchema = z.object({
  name: z.string().max(255),
  phone: z.string().max(20).default(''),
  email: z.string().max(255).default(''),
});

export type SiteVisitPerson = z.infer<typeof SiteVisitPersonSchema>;

// CREATE / UPDATE

export const CreateWoDetailSchema = z.object({
  woBasicDetailId: z.number().int().positive(),
});

export type CreateWoDetailDto = z.infer<typeof CreateWoDetailSchema>;

export const UpdateWoDetailSchema = z.object({
  // Page 1
  tenderDocumentsChecklist: TenderDocumentsChecklistSchema.optional(),

  // Page 2
  ldApplicable: OptionalBooleanSchema,
  maxLd: PercentageSchema.nullable().optional(),
  ldStartDate: z.string().date().nullable().optional(),
  maxLdDate: z.string().date().nullable().optional(),
  isPbgApplicable: OptionalBooleanSchema,
  filledBgFormat: z.array(z.string()).nullable().optional(),
  pbgBgDetails: PbgBgDetailsBaseSchema.nullable().optional(),
  pbgBgId: z.number().int().positive().nullable().optional(),
  isContractAgreement: OptionalBooleanSchema,
  contractAgreementFormat: z.array(z.string()).nullable().optional(),
  detailedPoApplicable: OptionalBooleanSchema,
  detailedPoFollowupId: z.number().int().positive().nullable().optional(),

  // Page 3 (legacy write path, forwarded to WO basic details)
  swotStrengths: z.string().nullable().optional(),
  swotWeaknesses: z.string().nullable().optional(),
  swotOpportunities: z.string().nullable().optional(),
  swotThreats: z.string().nullable().optional(),

  // Page 4
  buybackBoqApplicable: z.boolean().optional(),

  // Page 5
  siteVisitNeeded: OptionalBooleanSchema,
  siteVisitPerson: SiteVisitPersonSchema.nullable().optional(),
  documentsFromTendering: z.array(z.string()).nullable().optional(),
  documentsNeeded: z.array(z.string()).nullable().optional(),
  documentsInHouse: z.array(z.string()).nullable().optional(),

  // Page 6
  costingSheetLink: z
    .string()
    .url()
    .max(500)
    .nullable()
    .optional()
    .or(z.literal('')),
  hasDiscrepancies: OptionalBooleanSchema,
  discrepancyComments: z.string().nullable().optional(),

  // Page 7
  oeWoAmendmentNeeded: OptionalBooleanSchema,
  oeSignaturePrepared: OptionalBooleanSchema,
  courierRequestPrepared: OptionalBooleanSchema,

  // Wizard Progress
  currentPage: z.number().int().min(1).max(7).optional(),
  status: WoDetailsStatusEnum.optional(),
});

export type UpdateWoDetailDto = z.infer<typeof UpdateWoDetailSchema>;

// QUERY / FILTERS

export const WoDetailsQuerySchema = z.object({
  page: z.coerce.number().int().positive().default(1).optional(),
  limit: z.coerce.number().int().positive().max(100).default(50).optional(),
  sortBy: z
    .enum([
      'createdAt',
      'updatedAt',
      'currentPage',
      'status',
      'woNumber',
      'woDate',
      'projectName',
      'woValuePreGst',
      'woValueGstAmt',
      'oeFirstName',
      'oeSiteVisitName',
      'oeDocsPrepName',
    ])
    .default('createdAt')
    .optional(),
  sortOrder: z.enum(['asc', 'desc']).default('desc').optional(),

  search: z.string().optional(),
  woBasicDetailId: z.coerce.number().int().positive().optional(),
  status: WoDetailsStatusEnum.optional(),
  ldApplicable: z
    .enum(['true', 'false'])
    .transform((val) => val === 'true')
    .optional(),
  isPbgApplicable: z
    .enum(['true', 'false'])
    .transform((val) => val === 'true')
    .optional(),
  isContractAgreement: z
    .enum(['true', 'false'])
    .transform((val) => val === 'true')
    .optional(),
  siteVisitNeeded: z
    .enum(['true', 'false'])
    .transform((val) => val === 'true')
    .optional(),
  hasDiscrepancies: z
    .enum(['true', 'false'])
    .transform((val) => val === 'true')
    .optional(),
  createdBy: z.coerce.number().int().positive().optional(),
  createdAtFrom: z.string().datetime().optional(),
  createdAtTo: z.string().datetime().optional(),
  teamId: z.coerce.number().int().positive().optional(),
  woAcceptance: z
    .enum(['true', 'false'])
    .transform((val) => val === 'true')
    .optional(),
  woAmendmentNeeded: z
    .enum(['true', 'false'])
    .transform((val) => val === 'true')
    .optional(),
});

export type WoDetailsQueryDto = z.infer<typeof WoDetailsQuerySchema>;

// PAGE 1: PROJECT HANDOVER

export const SavePage1Schema = z.object({
  tenderDocumentsChecklist: TenderDocumentsChecklistSchema.optional(),
});

export const SubmitPage1Schema = z.object({
  tenderDocumentsChecklist: TenderDocumentsChecklistSchema,
});

export type SavePage1Dto = z.infer<typeof SavePage1Schema>;
export type SubmitPage1Dto = z.infer<typeof SubmitPage1Schema>;

// PAGE 2: COMPLIANCE

export const SavePage2Schema = z.object({
  ldApplicable: OptionalBooleanSchema,
  maxLd: PercentageSchema.nullable().optional(),
  ldStartDate: z.string().date().nullable().optional(),
  maxLdDate: z.string().date().nullable().optional(),
  isPbgApplicable: OptionalBooleanSchema,
  filledBgFormat: z.array(z.string()).nullable().optional(),
  pbgBgDetails: PbgBgDetailsBaseSchema.nullable().optional(),
  pbgBgId: z.number().int().positive().nullable().optional(),
  isContractAgreement: OptionalBooleanSchema,
  contractAgreementFormat: z.array(z.string()).nullable().optional(),
  detailedPoApplicable: OptionalBooleanSchema,
  detailedPoFollowupId: z.number().int().positive().nullable().optional(),
});

export const SubmitPage2Schema = z
  .object({
    ldApplicable: BooleanSchema,
    maxLd: PercentageSchema.nullable().optional(),
    ldStartDate: z.string().date().nullable().optional(),
    maxLdDate: z.string().date().nullable().optional(),
    isPbgApplicable: BooleanSchema,
    filledBgFormat: z.array(z.string()).nullable().optional(),
    pbgBgDetails: PbgBgDetailsBaseSchema.nullable().optional(),
    pbgBgId: z.number().int().positive().nullable().optional(),
    isContractAgreement: BooleanSchema,
    contractAgreementFormat: z.array(z.string()).nullable().optional(),
    detailedPoApplicable: BooleanSchema,
    detailedPoFollowupId: z.number().int().positive().nullable().optional(),
  })
  .superRefine((data, ctx) => {
    if (data.ldApplicable) {
      if (!data.maxLd) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Max LD% is required when LD is applicable',
          path: ['maxLd'],
        });
      }

    }

    if (data.isPbgApplicable) {
      if (!data.pbgBgDetails) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'BG details are required when PBG is applicable',
          path: ['pbgBgDetails'],
        });
      } else {
        const pbgResult = PbgBgDetailsSchema.safeParse(data.pbgBgDetails);
        if (!pbgResult.success) {
          for (const issue of pbgResult.error.issues) {
            if (issue.code !== z.ZodIssueCode.custom) continue;
            ctx.addIssue({
              code: z.ZodIssueCode.custom,
              message: issue.message,
              path: ['pbgBgDetails', ...issue.path],
            });
          }
        }
      }
    }

    if (data.isContractAgreement && !data.contractAgreementFormat?.length) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Contract agreement file is required',
        path: ['contractAgreementFormat'],
      });
    }
  });

export type SavePage2Dto = z.infer<typeof SavePage2Schema>;
export type SubmitPage2Dto = z.infer<typeof SubmitPage2Schema>;

// PAGE 3: SWOT

export const SavePage3Schema = z.object({
  swotStrengths: z.string().nullable().optional(),
  swotWeaknesses: z.string().nullable().optional(),
  swotOpportunities: z.string().nullable().optional(),
  swotThreats: z.string().nullable().optional(),
});

export const SubmitPage3Schema = SavePage3Schema;

export type SavePage3Dto = z.infer<typeof SavePage3Schema>;
export type SubmitPage3Dto = z.infer<typeof SubmitPage3Schema>;

// PAGE 4: BILLING BOQ

export const BOQItemSchema = z.object({
  id: z.number().int().positive().optional(),
  srNo: z.number().int().positive(),
  inventoryItemId: PositiveIntSchema.nullable().optional(),
  itemCode: z.string().trim().max(80).nullable().optional(),
  itemDescription: z.string().min(1, 'Item description is required'),
  hsnSac: z.string().trim().max(100).nullable().optional(),
  unit: z.string().trim().max(20).nullable().optional(),
  quantity: DecimalSchema,
  rate: DecimalSchema,
  amount: DecimalSchema.optional(),
  gstRate: DecimalSchema.optional(),
  gstAmount: DecimalSchema.optional(),
  totalAmount: DecimalSchema.optional(),
  sortOrder: z.number().int().optional(),
});

export const AddressSchema = z.object({
  id: z.number().int().positive().optional(),
  srNos: z.union([
    z.array(z.number().int().positive()).min(1),
    z.literal('all'),
  ]),
  customerName: z.string().min(1, 'Customer name is required').max(255),
  address: z.string().min(1, 'Address is required'),
  gst: z
    .string()
    .trim()
    .min(1, 'GST number is required')
    .max(15, 'GST must be at most 15 characters')
    .transform((value) => value.toUpperCase()),
});

export const AddressDraftSchema = AddressSchema.extend({
  gst: z
    .string()
    .trim()
    .transform((value) => value.toUpperCase())
    .nullable()
    .optional()
    .or(z.literal('')),
});

export const SavePage4Schema = z.object({
  orderNature: z.enum(["supply", "service", "sitc"]).optional(),
  billingBoq: z.array(BOQItemSchema).optional(),
  buybackBoq: z.array(BOQItemSchema).optional(),
  buybackBoqApplicable: z.boolean().optional(),
  billingAddresses: z.array(AddressDraftSchema).optional(),
  shippingAddresses: z.array(AddressDraftSchema).optional(),
});

export const SubmitPage4Schema = z.object({
  orderNature: z.enum(["supply", "service", "sitc"]).optional(),
  billingBoq: z
    .array(BOQItemSchema.superRefine((item, ctx) => {
      if (!item.inventoryItemId) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["itemCode"],
          message: "Select an item code",
        });
      }
    }))
    .min(1, 'At least one billing BOQ item is required'),
  buybackBoq: z
    .array(BOQItemSchema.superRefine((item, ctx) => {
      if (!item.inventoryItemId) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["itemCode"],
          message: "Select an item code",
        });
      }
    }))
    .optional()
    .default([]),
  buybackBoqApplicable: z.boolean().optional(),
  billingAddresses: z
    .array(AddressSchema)
    .min(1, 'At least one billing address is required'),
  shippingAddresses: z
    .array(AddressSchema)
    .min(1, 'At least one shipping address is required'),
});

export type SavePage4Dto = z.infer<typeof SavePage4Schema>;
export type SubmitPage4Dto = z.infer<typeof SubmitPage4Schema>;
export type BOQItemDto = z.infer<typeof BOQItemSchema>;
export type AddressDto = z.infer<typeof AddressSchema>;

// PAGE 5: EXECUTION

export const SavePage5Schema = z.object({
  siteVisitNeeded: OptionalBooleanSchema,
  siteVisitPerson: SiteVisitPersonSchema.nullable().optional(),
  documentsFromTendering: z.array(z.string()).nullable().optional(),
  documentsNeeded: z.array(z.string()).nullable().optional(),
  documentsInHouse: z.array(z.string()).nullable().optional(),
});

export const SubmitPage5Schema = z
  .object({
    siteVisitNeeded: BooleanSchema,
    siteVisitPerson: SiteVisitPersonSchema.nullable().optional(),
    documentsFromTendering: z.array(z.string()).nullable().optional(),
    documentsNeeded: z.array(z.string()).nullable().optional(),
    documentsInHouse: z.array(z.string()).nullable().optional(),
  })
  .superRefine((data, ctx) => {
    if (data.siteVisitNeeded && !data.siteVisitPerson?.name) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Site visit person details are required',
        path: ['siteVisitPerson'],
      });
    }
  });

export type SavePage5Dto = z.infer<typeof SavePage5Schema>;
export type SubmitPage5Dto = z.infer<typeof SubmitPage5Schema>;

// PAGE 6: PROFITABILITY

export const SavePage6Schema = z.object({
  costingSheetLink: z
    .string()
    .url()
    .max(500)
    .nullable()
    .optional()
    .or(z.literal('')),
  hasDiscrepancies: OptionalBooleanSchema,
  discrepancyComments: z.string().nullable().optional(),
});

export const SubmitPage6Schema = z
  .object({
    costingSheetLink: z
      .string()
      .url()
      .max(500)
      .nullable()
      .optional()
      .or(z.literal('')),
    hasDiscrepancies: BooleanSchema,
    discrepancyComments: z.string().nullable().optional(),
  })
  .superRefine((data, ctx) => {
    if (data.hasDiscrepancies && !data.discrepancyComments?.trim()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Discrepancy comments are required when discrepancies exist',
        path: ['discrepancyComments'],
      });
    }
  });

export type SavePage6Dto = z.infer<typeof SavePage6Schema>;
export type SubmitPage6Dto = z.infer<typeof SubmitPage6Schema>;

// PAGE 7: ACCEPTANCE

export const SavePage7Schema = z.object({
  oeWoAmendmentNeeded: OptionalBooleanSchema,
  oeSignaturePrepared: OptionalBooleanSchema,
  courierRequestPrepared: OptionalBooleanSchema,
});

export const SubmitPage7Schema = z
  .object({
    oeWoAmendmentNeeded: BooleanSchema,
    oeSignaturePrepared: BooleanSchema,
    courierRequestPrepared: BooleanSchema,
  })
  .superRefine((data, ctx) => {
    if (data.oeWoAmendmentNeeded) {
      if (data.oeSignaturePrepared) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Cannot prepare signature while amendments are needed',
          path: ['oeSignaturePrepared'],
        });
      }
      if (data.courierRequestPrepared) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Cannot prepare courier while amendments are needed',
          path: ['courierRequestPrepared'],
        });
      }
    }

    if (!data.oeWoAmendmentNeeded) {
      if (!data.oeSignaturePrepared) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'OE signature must be prepared',
          path: ['oeSignaturePrepared'],
        });
      }
      if (!data.courierRequestPrepared) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Courier request must be prepared',
          path: ['courierRequestPrepared'],
        });
      }
    }
  });

export type SavePage7Dto = z.infer<typeof SavePage7Schema>;
export type SubmitPage7Dto = z.infer<typeof SubmitPage7Schema>;

// SKIP PAGE

export const SkipPageSchema = z.object({
  reason: z.string().max(500).optional(),
});

export type SkipPageDto = z.infer<typeof SkipPageSchema>;

// IMPORT TENDER CONTACTS

export const ImportTenderContactsSchema = z.object({
  woBasicDetailId: z.number().int().positive(),
});

export type ImportTenderContactsDto = z.infer<
  typeof ImportTenderContactsSchema
>;

// PAGE SCHEMA MAPS

export const PageSaveSchemas = {
  1: SavePage1Schema,
  2: SavePage2Schema,
  3: SavePage3Schema,
  4: SavePage4Schema,
  5: SavePage5Schema,
  6: SavePage6Schema,
  7: SavePage7Schema,
} as const;

export const PageSubmitSchemas = {
  1: SubmitPage1Schema,
  2: SubmitPage2Schema,
  3: SubmitPage3Schema,
  4: SubmitPage4Schema,
  5: SubmitPage5Schema,
  6: SubmitPage6Schema,
  7: SubmitPage7Schema,
} as const;

// RESPONSE TYPES

export interface WizardValidationResult {
  isValid: boolean;
  missingRequiredPages: number[];
  incompletePages: number[];
  errors: Record<number, string[]>;
}

export interface ImportContactsResponse {
  contacts: Array<{
    id: number;
    name: string;
    designation: string;
    phone: string;
    email: string;
    organization: string;
    departments?: string;
  }>;
  importedCount: number;
}
