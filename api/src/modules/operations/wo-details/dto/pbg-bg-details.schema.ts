import { z } from "zod";

const optionalTrimmedText = (max: number) =>
  z.preprocess(
    (value) => {
      if (value === null || value === undefined) return undefined;
      if (typeof value === "number") {
        return Number.isFinite(value) ? String(value) : undefined;
      }
      if (typeof value === "string") {
        const trimmed = value.trim();
        return trimmed === "" ? undefined : trimmed;
      }
      return value;
    },
    z.string().max(max).optional(),
  );

const optionalNumberValue = (schema: z.ZodNumber = z.number()) =>
  z.preprocess(
    (value) => {
      if (value === null || value === undefined || value === "") return undefined;
      if (typeof value === "string") {
        const parsed = Number(value);
        return Number.isNaN(parsed) ? value : parsed;
      }
      return value;
    },
    schema.optional(),
  );

const optionalEmail = () =>
  z.preprocess(
    (value) => {
      if (value === null || value === undefined) return undefined;
      if (typeof value === "string") {
        const trimmed = value.trim();
        return trimmed === "" ? undefined : trimmed;
      }
      return value;
    },
    z.string().email().max(255).optional(),
  );

const optionalStringArray = () =>
  z.preprocess(
    (value) => {
      if (value === null || value === undefined) return undefined;
      if (!Array.isArray(value)) return value;
      return value
        .filter((item): item is string => typeof item === "string")
        .map((item) => item.trim())
        .filter((item) => item !== "");
    },
    z.array(z.string()).optional(),
  );

/**
 * Full project dashboard BG request form payload stored on wo_details.pbg_bg_details.
 * Draft saves tolerate partial data; submit/acceptance uses PbgBgDetailsSchema.
 */
export const PbgBgDetailsBaseSchema = z.object({
  bgPurpose: optionalTrimmedText(255),
  bgAmount: optionalNumberValue(z.number().min(0)),
  bgNeededIn: optionalTrimmedText(100),
  bgFavouring: optionalTrimmedText(255),
  bgAddress: optionalTrimmedText(2000),
  bgExpiryDate: optionalTrimmedText(100),
  bgClaimPeriod: optionalTrimmedText(100),
  bgStampValue: optionalNumberValue(z.number().min(0)),
  bgFormatFiles: optionalStringArray(),
  bgPoFiles: optionalStringArray(),
  uniqueCode: optionalTrimmedText(255),
  uniqueAdviceMessage: optionalTrimmedText(2000),
  bgClientUserEmail: optionalEmail(),
  bgClientCpEmail: optionalEmail(),
  bgClientFinanceEmail: optionalEmail(),
  bgCourierAddress: optionalTrimmedText(2000),
  bgCourierDays: optionalNumberValue(z.number().int().min(1).max(10)),
  bgBank: optionalTrimmedText(255),
  bgBankAccountName: optionalTrimmedText(255),
  bgBankAccountNo: optionalTrimmedText(100),
  bgBankIfsc: optionalTrimmedText(50),
  bgCourierOrg: optionalTrimmedText(255),
  bgCourierName: optionalTrimmedText(255),
  bgCourierPhone: optionalTrimmedText(50),
  bgCourierAddrLine1: optionalTrimmedText(1000),
  bgCourierAddrLine2: optionalTrimmedText(1000),
  bgCourierCity: optionalTrimmedText(100),
  bgCourierState: optionalTrimmedText(100),
  bgCourierPincode: optionalTrimmedText(20),
  bgCourierEmpFrom: optionalNumberValue(),
  bgCourierDelDate: optionalTrimmedText(100),
  bgCourierUrgency: optionalNumberValue(),
  bgCourierDocs: optionalStringArray(),
  bgDate: optionalTrimmedText(100),
});

const REQUIRED_PBG_TEXT_FIELDS: Array<[string, string]> = [
  ["bgPurpose", "Purpose of BG"],
  ["bgNeededIn", "BG Needed In"],
  ["bgFavouring", "BG in Favour of"],
  ["bgAddress", "BG Address"],
  ["bgExpiryDate", "BG Expiry Date"],
  ["bgClaimPeriod", "BG Claim Period"],
  ["bgBank", "BG Bank"],
  ["bgBankIfsc", "Bank IFSC Code"],
  ["bgCourierOrg", "Organization Name"],
  ["bgCourierName", "Recipient Name"],
  ["bgCourierPhone", "Phone"],
  ["bgCourierAddrLine1", "Address Line 1"],
  ["bgCourierCity", "City"],
  ["bgCourierState", "State"],
  ["bgCourierPincode", "Pin Code"],
  ["bgCourierDelDate", "Expected Delivery Date"],
];

export const PbgBgDetailsSchema = PbgBgDetailsBaseSchema.superRefine(
  (data, ctx) => {
    const values = data as Record<string, unknown>;

    for (const [key, label] of REQUIRED_PBG_TEXT_FIELDS) {
      const value = values[key];
      if (
        value === undefined ||
        value === null ||
        (typeof value === "string" && value.trim() === "")
      ) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `${label} is required`,
          path: [key],
        });
      }
    }

    if (data.bgAmount === undefined || data.bgAmount <= 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "BG Amount must be greater than 0",
        path: ["bgAmount"],
      });
    }

    if (data.bgCourierEmpFrom === undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Courier From is required",
        path: ["bgCourierEmpFrom"],
      });
    }

    if (data.bgCourierUrgency === undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Dispatch Urgency is required",
        path: ["bgCourierUrgency"],
      });
    }

    if (
      typeof data.bgCourierPincode === "string" &&
      data.bgCourierPincode.trim() !== "" &&
      !/^\d{6}$/.test(data.bgCourierPincode.trim())
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Pin Code must be 6 digits",
        path: ["bgCourierPincode"],
      });
    }
  },
);

export type PbgBgDetails = z.infer<typeof PbgBgDetailsBaseSchema>;
