import { z } from "zod";

// Numeric form fields: null / undefined / '' / unparseable strings (e.g. 'NA', 'N/A')
// mean "not stated" and must stay undefined. z.coerce.number() on its own turns null and
// '' into 0, so an unset field used to validate -- and save -- as 0.
const optionalNumber = <T extends z.ZodTypeAny>(schema: T) =>
    z.preprocess(v => {
        if (v === null || v === undefined) return undefined;
        if (typeof v === "number") return Number.isNaN(v) ? undefined : v;
        if (typeof v === "string") {
            const trimmed = v.trim();
            if (trimmed === "") return undefined;
            const num = Number(trimmed);
            if (Number.isNaN(num)) return undefined;
            return num;
        }
        return v;
    }, schema);

export const TenderInformationFormSchema = z
    .object({
        // TE Recommendation
        teRecommendation: z.enum(["YES", "NO"]),
        teRejectionReason: z.coerce.number().int().min(1).nullable().optional(),
        teRejectionRemarks: z.string().max(1000).optional(),
        teRejectionProof: z.array(z.string()).default([]),

        // Processing Fee
        processingFeeRequired: z.enum(["YES", "NO"]).optional(),
        processingFeeModes: z.array(z.string()).optional(),
        processingFeeAmount: optionalNumber(z.coerce.number().nonnegative().optional()),

        // Tender Fee
        tenderFeeRequired: z.enum(["YES", "NO"]).optional(),
        tenderFeeModes: z.array(z.string()).optional(),
        tenderFeeAmount: optionalNumber(z.coerce.number().nonnegative().optional()),

        // EMD
        emdRequired: z.enum(["YES", "NO", "EXEMPT"]).optional(),
        emdModes: z.array(z.string()).optional(),
        emdAmount: optionalNumber(z.coerce.number().nonnegative().optional()),

        // Tender Value
        tenderValue: optionalNumber(
            z.coerce
                .number()
                .nonnegative()
                .optional()
                .refine(val => val === undefined || val === null || val >= 0, {
                    message: "Tender value must be positive",
                })
        ),

        // OEM Experience
        oemExperience: z.enum(["YES", "NO"]).nullable().optional(),

        // Bid & Commercial
        bidValidityDays: optionalNumber(z.coerce.number().int().min(0).max(366).optional()),
        commercialEvaluation: z.enum(["ITEM_WISE_GST_INCLUSIVE", "ITEM_WISE_PRE_GST", "OVERALL_GST_INCLUSIVE", "OVERALL_PRE_GST"]).optional(),
        mafRequired: z.enum(["YES_GENERAL", "YES_PROJECT_SPECIFIC", "NO"]).optional(),
        reverseAuctionApplicable: z.enum(["YES", "NO"]).optional(),

        // Payment Terms
        paymentTermsSupply: optionalNumber(z.coerce.number().min(0).max(100).optional()),
        paymentTermsInstallation: optionalNumber(z.coerce.number().min(0).max(100).optional()),

        // Delivery Time
        deliveryTimeSupply: z.preprocess(v => {
            if (v === null || v === undefined || v === "" || v === 0) return null;
            const num = typeof v === "number" ? v : Number(v);
            if (isNaN(num) || num <= 0) return null;
            return num;
        }, z.number().int().positive().nullable().optional()),
        deliveryTimeInstallationInclusive: z.boolean().default(false),
        deliveryTimeInstallation: z.preprocess(v => {
            if (v === null || v === undefined || v === "" || v === 0) return undefined;
            const num = typeof v === "number" ? v : Number(v);
            if (isNaN(num) || num <= 0) return undefined;
            return num;
        }, z.number().int().positive().optional()),

        // PBG
        pbgRequired: z.enum(["YES", "NO"]).optional(),
        pbgForm: z.array(z.string()).optional(),
        pbgPercentage: optionalNumber(z.coerce.number().min(0).max(100).optional()),
        pbgDurationMonths: optionalNumber(z.coerce.number().int().min(0).max(120).optional()),

        // Security Deposit
        sdRequired: z.enum(["YES", "NO"]).optional(),
        sdForm: z.array(z.string()).optional(),
        securityDepositPercentage: optionalNumber(z.coerce.number().min(0).max(100).optional()),
        sdDurationMonths: optionalNumber(z.coerce.number().int().min(0).max(120).optional()),

        // LD
        ldRequired: z.enum(["YES", "NO"]).optional(),
        ldPercentagePerWeek: optionalNumber(z.coerce.number().min(0).max(5).optional()),
        maxLdPercentage: optionalNumber(z.coerce.number().min(0).max(100).optional()),

        // Physical Docs
        physicalDocsRequired: z.enum(["YES", "NO"]).optional(),
        physicalDocType: z.enum(["ONLY_EMD", "ONLY_OTHER_DOCUMENT", "EMD_AND_OTHER_DOCUMENTS"]).optional(),
        physicalDocsDeadline: z.string().optional(),

        // Pre-Bid Meeting (free text: date/time, venue, MS Teams details)
        preBidMeeting: z.string().max(2000).optional(),

        // Site Visit / Survey (free text: mandatory/deemed/advisory + details)
        siteVisit: z.string().max(2000).optional(),

        // Sample Submission / Testing (free text: requirement + qty/deadline/lab details)
        sampleSubmission: z.string().max(2000).optional(),

        // Technical Eligibility
        techEligibilityAgeYears: optionalNumber(z.coerce.number().int().nonnegative().optional()),

        // Work Value Type
        workValueType: z.enum(["WORKS_VALUES", "CUSTOM"]).optional(),
        orderValue1: optionalNumber(z.coerce.number().nonnegative().optional()),
        orderValue2: optionalNumber(z.coerce.number().nonnegative().optional()),
        orderValue3: optionalNumber(z.coerce.number().nonnegative().optional()),
        customEligibilityCriteria: z.string().max(1000).optional(),

        // Documents
        technicalWorkOrders: z.array(z.string()).optional(),
        commercialDocuments: z.array(z.string()).optional(),

        // Financial Requirements
        avgAnnualTurnoverCriteria: z.enum(["NOT_APPLICABLE", "POSITIVE", "AMOUNT"]).optional(),
        avgAnnualTurnoverValue: optionalNumber(z.coerce.number().nonnegative().optional()),
        workingCapitalCriteria: z.enum(["NOT_APPLICABLE", "POSITIVE", "AMOUNT"]).optional(),
        workingCapitalValue: optionalNumber(z.coerce.number().nonnegative().optional()),
        solvencyCertificateCriteria: z.enum(["NOT_APPLICABLE", "POSITIVE", "AMOUNT"]).optional(),
        solvencyCertificateValue: optionalNumber(z.coerce.number().nonnegative().optional()),
        netWorthCriteria: z.enum(["NOT_APPLICABLE", "POSITIVE", "AMOUNT"]).optional(),
        netWorthValue: optionalNumber(z.coerce.number().nonnegative().optional()),

        clients: z.array(
            z.object({
                clientName: z.string().optional(),
                clientDesignation: z.string().optional(),
                clientMobile: z.string().max(200).optional(),
                clientEmail: z.string().email("Invalid email").optional().or(z.literal("")),
            })
        ),

        // Address & Remarks
        courierAddress: z.string().max(1000).optional(),
        courierName: z.string().max(255).optional(),
        courierPhone: z.string().max(20).optional(),
        courierAddressLine1: z.string().max(1000).optional(),
        courierAddressLine2: z.string().max(1000).optional(),
        courierCity: z.string().max(100).optional(),
        courierState: z.string().max(100).optional(),
        courierPincode: z.string().max(20).optional(),

        clientDetailsPresent: z.enum(["YES", "NO"]).optional(),
        customerInContact: z.enum(["YES", "NO"]).optional(),
        courierDetailsPresent: z.enum(["YES", "NO"]).optional(),

        teRemark: z.string().max(1000).optional(),
    })
    .superRefine((data, ctx) => {
        if (data.teRecommendation === "NO") {
            // ── Rejection fields are required when NO ──────────────────────
            if (!data.teRejectionReason) {
                ctx.addIssue({
                    code: z.ZodIssueCode.custom,
                    message: "Rejection reason is required",
                    path: ["teRejectionReason"],
                });
            }
            if (!data.teRejectionRemarks?.trim()) {
                ctx.addIssue({
                    code: z.ZodIssueCode.custom,
                    message: "Rejection remarks are required",
                    path: ["teRejectionRemarks"],
                });
            }
            if (!data.teRejectionProof?.length) {
                ctx.addIssue({
                    code: z.ZodIssueCode.custom,
                    message: "Proof of rejection is required",
                    path: ["teRejectionProof"],
                });
            }
            // ── Skip ALL YES-branch validation when NO ─────────────────────
            return;
        }

        // ── Only run these checks when teRecommendation === 'YES' ──────────

        // Processing fee sub-fields
        if (data.processingFeeRequired === "YES") {
            if (!data.processingFeeModes?.length) {
                ctx.addIssue({
                    code: z.ZodIssueCode.custom,
                    message: "At least one processing fee mode is required",
                    path: ["processingFeeModes"],
                });
            }
        }

        // Tender fee sub-fields
        if (data.tenderFeeRequired === "YES") {
            if (!data.tenderFeeModes?.length) {
                ctx.addIssue({
                    code: z.ZodIssueCode.custom,
                    message: "At least one tender fee mode is required",
                    path: ["tenderFeeModes"],
                });
            }
        }

        // EMD sub-fields
        if (data.emdRequired === "YES") {
            if (data.emdAmount === undefined || data.emdAmount === null || data.emdAmount <= 0) {
                ctx.addIssue({
                    code: z.ZodIssueCode.custom,
                    message: "EMD amount must be a positive number when EMD is required",
                    path: ["emdAmount"],
                });
            }
            if (!data.emdModes?.length) {
                ctx.addIssue({
                    code: z.ZodIssueCode.custom,
                    message: "At least one EMD mode is required",
                    path: ["emdModes"],
                });
            }
        }

        // PBG sub-fields
        if (data.pbgRequired === "YES") {
            if (!data.pbgForm?.length) {
                ctx.addIssue({
                    code: z.ZodIssueCode.custom,
                    message: "PBG form is required",
                    path: ["pbgForm"],
                });
            }
        }

        // SD sub-fields
        if (data.sdRequired === "YES") {
            if (!data.sdForm?.length) {
                ctx.addIssue({
                    code: z.ZodIssueCode.custom,
                    message: "SD form is required",
                    path: ["sdForm"],
                });
            }
        }

        // Physical docs sub-fields
        if (data.physicalDocsRequired === "YES") {
            if (!data.physicalDocType) {
                ctx.addIssue({
                    code: z.ZodIssueCode.custom,
                    message: "Physical document type is required",
                    path: ["physicalDocType"],
                });
            }
            if (!data.physicalDocsDeadline?.trim()) {
                ctx.addIssue({
                    code: z.ZodIssueCode.custom,
                    message: "Physical docs submission deadline is required",
                    path: ["physicalDocsDeadline"],
                });
            }
        }

        // Work value sub-fields
        if (data.workValueType === "CUSTOM") {
            if (!data.customEligibilityCriteria?.trim()) {
                ctx.addIssue({
                    code: z.ZodIssueCode.custom,
                    message: "Custom eligibility criteria is required",
                    path: ["customEligibilityCriteria"],
                });
            }
        }

        // Delivery time: installation required when not inclusive
        if (!data.deliveryTimeInstallationInclusive && (data.deliveryTimeInstallation === undefined || data.deliveryTimeInstallation === null)) {
            // Only warn if supply time is set — installation days are then expected
            if (data.deliveryTimeSupply) {
                ctx.addIssue({
                    code: z.ZodIssueCode.custom,
                    message: "Installation days are required when not inclusive in supply time",
                    path: ["deliveryTimeInstallation"],
                });
            }
        }

        // Client and Courier Details Presence
        if (!data.clientDetailsPresent) {
            ctx.addIssue({
                code: z.ZodIssueCode.custom,
                message: "Please select an option",
                path: ["clientDetailsPresent"],
            });
        }
        if (!data.customerInContact) {
            ctx.addIssue({
                code: z.ZodIssueCode.custom,
                message: "Please select an option",
                path: ["customerInContact"],
            });
        }
        if (!data.courierDetailsPresent) {
            ctx.addIssue({
                code: z.ZodIssueCode.custom,
                message: "Please select an option",
                path: ["courierDetailsPresent"],
            });
        }

        // Clients
        data.clients?.forEach((client, index) => {
            if (!client.clientName?.trim()) {
                ctx.addIssue({
                    code: z.ZodIssueCode.custom,
                    message: "Client name is required",
                    path: ["clients", index, "clientName"],
                });
            }
            const hasEmail = !!client.clientEmail?.trim();
            const hasPhone = !!client.clientMobile?.trim();
            if (!hasEmail && !hasPhone) {
                ctx.addIssue({
                    code: z.ZodIssueCode.custom,
                    message: "Either email or phone is required",
                    path: ["clients", index, "clientMobile"],
                });
            }
        });
    });
