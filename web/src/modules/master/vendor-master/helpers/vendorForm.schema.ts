import { z } from "zod";
import { isRealMsmeNumber } from "./msme";

const OrgFields = z.object({
    name: z.string().min(1, "Organization name is required").max(255),
    category: z.string().max(50).optional(),
    msme: z.string().max(50).optional(),
    msmeSize: z.enum(["Micro", "Small", "Medium"]).optional(),
    msmeType: z.enum(["M", "S", "T"]).optional(),
    majorActivity: z.string().max(50).optional(),
    registrationType: z.enum(["REGULAR", "UNREGISTERED"]).optional(),
    creditPeriodDays: z.number().int().nonnegative().optional(),
    creditAmount: z.number().nonnegative().optional(),
    pan: z.string().max(100).optional(),
    address: z.string().max(500).optional(),
    status: z.boolean(),
});

// Mirrors the API rule: a real MSME number must be accompanied by its type (M/S).
// Placeholder values such as "NA" or "unknown" do not require a type.
const requireMsmeType = (val: z.infer<typeof OrgFields>, ctx: z.RefinementCtx) => {
    if (isRealMsmeNumber(val.msme) && !val.msmeType) {
        ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ["msmeType"],
            message: "MSME type is required when an MSME number is present",
        });
    }
};

export const OrgFormSchema = OrgFields.superRefine(requireMsmeType);

export const GstFormSchema = z.object({
    id: z.number().optional(),
    gstState: z.string().min(1, "GST state is required"),
    gstNo: z.string().min(1, "GST number is required"),
    address: z.string().max(500).optional(),
    status: z.boolean(),
});

export const AccountFormSchema = z.object({
    id: z.number().optional(),
    bankAccountName: z.string().min(1, "Account name is required"),
    accountNum: z.string().min(1, "Account number is required"),
    ifscCode: z.string().min(1, "IFSC code is required"),
    branch: z.string().max(255).optional(),
    swiftCode: z.string().max(50).optional(),
    status: z.boolean(),
});

// Email is optional (281 of 517 person rows have none); a blank string is a valid
// "no email" value. Mobile stays required — it is what the API enforces too.
export const PersonFormSchema = z.object({
    id: z.number().optional(),
    name: z.string().min(1, "Person name is required"),
    email: z.union([z.email("Invalid email"), z.literal("")]),
    mobile: z.string().min(1, "Mobile number is required").max(22, "Mobile number is too long"),
    address: z.string().optional(),
});

export const FileFormSchema = z.object({
    id: z.number().optional(),
    name: z.string().min(1, "File name is required"),
    filePath: z.string().min(1, "Upload a file first"),
});

// The relation arrays on the organization form are display caches: GSTs,
// accounts, persons and files are edited through their own dialogs and saved by
// their own mutations, never sent with the organization payload. Keep their
// inferred types but skip validating the cached rows, otherwise a single
// incomplete legacy row silently blocks saving the organization around it.
export const VendorFormSchema = z.object({
    organization: OrgFormSchema,
    gsts: z.array(z.custom<GstFormValues>()),
    accounts: z.array(z.custom<AccountFormValues>()),
    persons: z.array(z.custom<PersonFormValues>()),
    files: z.array(z.custom<FileFormValues>()),
});

export type OrgFormValues = z.infer<typeof OrgFormSchema>;
export type GstFormValues = z.infer<typeof GstFormSchema>;
export type AccountFormValues = z.infer<typeof AccountFormSchema>;
export type PersonFormValues = z.infer<typeof PersonFormSchema>;
export type FileFormValues = z.infer<typeof FileFormSchema>;
export type VendorFormValues = z.infer<typeof VendorFormSchema>;
