import { z } from "zod";
import { BooleanSchema, PercentageSchema, PositiveIntSchema } from "./wo-details.dto";
import { PbgBgDetailsBaseSchema, PbgBgDetailsSchema } from "./pbg-bg-details.schema";
// PAGE 2: COMPLIANCE OBLIGATIONS
/**
 * Save Page 2 data (all fields optional for drafts)
 */
export const SavePage2Schema = z.object({
  ldApplicable: z.boolean().optional(),
  maxLd: PercentageSchema.nullable().optional(),
  ldStartDate: z.string().date().nullable().optional(),
  maxLdDate: z.string().date().nullable().optional(),

  isPbgApplicable: z.boolean().optional(),
  filledBgFormat: z.array(z.string()).nullable().optional(),
  pbgBgDetails: PbgBgDetailsBaseSchema.nullable().optional(),
  pbgBgId: PositiveIntSchema.nullable().optional(),

  isContractAgreement: z.boolean().optional(),
  contractAgreementFormat: z.array(z.string()).nullable().optional(),

  detailedPoApplicable: z.boolean().optional(),
  detailedPoFollowupId: PositiveIntSchema.nullable().optional(),
});

export type SavePage2Dto = z.infer<typeof SavePage2Schema>;

/**
 * Submit Page 2 (validates conditional requirements)
 */
export const SubmitPage2Schema = z
  .object({
    ldApplicable: BooleanSchema,
    maxLd: PercentageSchema.nullable().optional(),
    ldStartDate: z.string().date().nullable().optional(),
    maxLdDate: z.string().date().nullable().optional(),

    isPbgApplicable: BooleanSchema,
    filledBgFormat: z.array(z.string()).nullable().optional(),
    pbgBgDetails: PbgBgDetailsBaseSchema.nullable().optional(),
    pbgBgId: PositiveIntSchema.nullable().optional(),

    isContractAgreement: BooleanSchema,
    contractAgreementFormat: z.array(z.string()).nullable().optional(),

    detailedPoApplicable: BooleanSchema,
    detailedPoFollowupId: PositiveIntSchema.nullable().optional(),
  })
  .superRefine((data, ctx) => {
    // Validate LD fields
    if (data.ldApplicable) {
      if (!data.maxLd) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Max LD% is required when LD is applicable",
          path: ["maxLd"],
        });
      }

    }

    // Validate PBG fields
    if (data.isPbgApplicable) {
      if (!data.pbgBgDetails) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "BG details are required when PBG is applicable",
          path: ["pbgBgDetails"],
        });
      } else {
        const pbgResult = PbgBgDetailsSchema.safeParse(data.pbgBgDetails);
        if (!pbgResult.success) {
          for (const issue of pbgResult.error.issues) {
            // Structural/type issues are already reported by the base field schema.
            if (issue.code !== z.ZodIssueCode.custom) continue;
            ctx.addIssue({
              code: z.ZodIssueCode.custom,
              message: issue.message,
              path: ["pbgBgDetails", ...issue.path],
            });
          }
        }
      }
    }

    // Validate Contract Agreement
    if (data.isContractAgreement && !data.contractAgreementFormat?.length) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Contract agreement format is required",
        path: ["contractAgreementFormat"],
      });
    }
  });

export type SubmitPage2Dto = z.infer<typeof SubmitPage2Schema>;

/**
 * Page 2 response
 */
export const Page2ResponseSchema = z.object({
  ldApplicable: z.boolean(),
  maxLd: z.string().nullable(),
  ldStartDate: z.string().nullable(),
  maxLdDate: z.string().nullable(),

  isPbgApplicable: z.boolean(),
  filledBgFormat: z.array(z.string()).nullable(),
  pbgBgDetails: PbgBgDetailsBaseSchema.nullable(),
  pbgBgId: z.number().nullable(),

  isContractAgreement: z.boolean(),
  contractAgreementFormat: z.array(z.string()).nullable(),

  detailedPoApplicable: z.boolean(),
  detailedPoFollowupId: z.number().nullable(),
});

export type Page2ResponseDto = z.infer<typeof Page2ResponseSchema>;
