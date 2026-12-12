import { z } from "zod";

export * from "./payment-response.dto";

// ============================================================================
// Helper Schemas
// ============================================================================

const VALID_PURPOSE_VALUES = [
    "PAYABLE",
    "SECURITY",
    "PERFORMANCE",
    "COUNTER_GUARANTEE",
    "FINANCIAL",
    "ADVANCE_PAYMENT",
    "SECURITY_BOND_DEPOSIT",
    "BID_BOND",
    "DD",
    "FDR",
    "EMD",
    "TENDER_FEES",
    "PROCESSING_FEES",
    "SECURITY_DEPOSIT",
    "OTHER_PAYMENT",
    "OTHER_SECURITY",
    "BANK_GUARANTEE",
] as const;

const optionalString = z.union([z.string(), z.undefined()]).transform(v => {
    if (typeof v !== "string") return undefined;
    const trimmed = v.trim();
    return trimmed.length ? trimmed : undefined;
});

const nullableOptionalString = z.union([z.string(), z.null(), z.undefined()]).transform(v => {
    if (typeof v !== "string") return undefined;
    const trimmed = v.trim();
    return trimmed.length ? trimmed : undefined;
});

const optionalNumber = (schema: z.ZodNumber = z.coerce.number()) =>
    z.union([schema, z.undefined(), z.literal("")]).transform(v => {
        if (v === "" || v === undefined) return undefined;
        const num = typeof v === "number" ? v : Number(v);
        return Number.isNaN(num) ? undefined : num;
    });

// ============================================================================
// Instrument Detail Schemas
// ============================================================================

const ddDetails = z
    .object({
        ddAmount: optionalNumber(z.coerce.number().min(0)),
        ddFavouring: optionalString,
        ddPayableAt: optionalString,
        ddDeliverBy: optionalString,
        ddPurpose: optionalString,
        ddCourierAddress: optionalString,
        ddCourierName: optionalString,
        ddCourierPhone: optionalString,
        ddCourierAddressLine1: optionalString,
        ddCourierAddressLine2: optionalString,
        ddCourierCity: optionalString,
        ddCourierState: optionalString,
        ddCourierPincode: optionalString,
        ddCourierHours: optionalNumber(z.coerce.number().min(0)),
        ddDate: optionalString,
        ddRemarks: optionalString,
        ddPurposeReason: optionalString,
        ddCourierOrg: optionalString,
        ddCourierEmpFrom: optionalNumber(z.coerce.number()),
        ddCourierDelDate: optionalString,
        ddCourierUrgency: optionalNumber(z.coerce.number()),
    })
    .superRefine((data, ctx) => {
        if (data.ddPurpose && !(VALID_PURPOSE_VALUES as readonly string[]).includes(data.ddPurpose)) {
            ctx.addIssue({
                code: "custom",
                message: `ddPurpose must be one of: ${VALID_PURPOSE_VALUES.join(", ")}`,
                path: ["ddPurpose"],
            });
        }
    });

const fdrDetails = z
    .object({
        fdrAmount: optionalNumber(z.coerce.number().min(0)),
        fdrFavouring: optionalString,
        fdrExpiryDate: optionalString,
        fdrPurpose: optionalString,
        fdrCourierOrg: optionalString,
        fdrCourierName: optionalString,
        fdrCourierPhone: optionalString,
        fdrCourierAddrLine1: optionalString,
        fdrCourierAddrLine2: optionalString,
        fdrCourierCity: optionalString,
        fdrCourierState: optionalString,
        fdrCourierPincode: optionalString,
        fdrCourierEmpFrom: optionalNumber(z.coerce.number()),
        fdrCourierDelDate: optionalString,
        fdrCourierUrgency: optionalNumber(z.coerce.number()),
        fdrCourierDocs: z.array(z.string()).optional(),
        // Legacy FDR fields kept optional so editing old records does not wipe them
        fdrDeliverBy: optionalString,
        fdrCourierAddress: optionalString,
        fdrCourierAddressLine1: optionalString,
        fdrCourierAddressLine2: optionalString,
        fdrCourierHours: optionalNumber(z.coerce.number().min(0)),
        fdrDate: optionalString,
    })
    .superRefine((data, ctx) => {
        if (data.fdrPurpose && !(VALID_PURPOSE_VALUES as readonly string[]).includes(data.fdrPurpose)) {
            ctx.addIssue({
                code: "custom",
                message: `fdrPurpose must be one of: ${VALID_PURPOSE_VALUES.join(", ")}`,
                path: ["fdrPurpose"],
            });
        }
    });

const bgDetails = z.object({
    bgAmount: optionalNumber(z.coerce.number().min(0)),
    bgNeededIn: optionalString,
    bgPurpose: optionalString,
    bgFavouring: optionalString,
    bgAddress: optionalString,
    bgExpiryDate: optionalString,
    bgClaimPeriod: optionalString,
    bgStampValue: optionalNumber(z.coerce.number().min(0)),
    bgFormatFiles: z.array(z.string()).optional(),
    bgPoFiles: z.array(z.string()).optional(),
    uniqueCode: optionalString,
    uniqueAdviceMessage: optionalString,
    bgClientUserEmail: z.string().email().optional().or(z.literal("")),
    bgClientCpEmail: z.string().email().optional().or(z.literal("")),
    bgClientFinanceEmail: z.string().email().optional().or(z.literal("")),
    bgCourierAddress: optionalString,
    // Legacy field no longer captured by the BG forms. Null is tolerated here
    // because older edit payloads may still include it from the instrument.
    bgCourierDays: z.preprocess(value => (value === null ? undefined : value), optionalNumber(z.coerce.number().min(1).max(10))),
    bgCourierOrg: optionalString,
    bgCourierName: optionalString,
    bgCourierPhone: optionalString,
    bgCourierAddrLine1: optionalString,
    bgCourierAddrLine2: optionalString,
    bgCourierCity: optionalString,
    bgCourierState: optionalString,
    bgCourierPincode: optionalString,
    bgCourierEmpFrom: optionalNumber(z.coerce.number()),
    bgCourierDelDate: optionalString,
    bgCourierUrgency: optionalNumber(z.coerce.number()),
    bgCourierDocs: z.array(z.string()).optional(),
    bgBank: optionalString,
    bgBankAccountName: optionalString,
    bgBankAccountNo: optionalString,
    bgBankIfsc: optionalString,
});

const chequeDetails = z
    .object({
        chequeAmount: optionalNumber(z.coerce.number().min(0)),
        chequeFavouring: optionalString,
        chequeDate: optionalString,
        chequeNeededIn: optionalString,
        chequePurpose: optionalString,
        chequeAccount: optionalString,
        chequeDeliveryMethod: optionalString,
        chequeHandoverTo: optionalString,
        chequeCourierName: optionalString,
        chequeCourierPhone: optionalString,
        chequeCourierAddressLine1: optionalString,
        chequeCourierAddressLine2: optionalString,
        chequeCourierCity: optionalString,
        chequeCourierState: optionalString,
        chequeCourierPincode: optionalString,
    })
    .superRefine((data, ctx) => {
        if (data.chequePurpose && !(VALID_PURPOSE_VALUES as readonly string[]).includes(data.chequePurpose)) {
            ctx.addIssue({
                code: "custom",
                message: `chequePurpose must be one of: ${VALID_PURPOSE_VALUES.join(", ")}`,
                path: ["chequePurpose"],
            });
        }
    });

const bankTransferDetails = z
    .object({
        btAmount: optionalNumber(z.coerce.number().min(0)),
        btPurpose: optionalString,
        btAccountName: optionalString,
        btAccountNo: optionalString,
        btIfsc: optionalString,
    })
    .superRefine((data, ctx) => {
        if (!data.btPurpose || (typeof data.btPurpose === "string" && data.btPurpose.trim() === "")) {
            ctx.addIssue({
                code: "custom",
                message: "Payment Purpose is required",
                path: ["btPurpose"],
            });
        }
        if (!data.btAccountName || (typeof data.btAccountName === "string" && data.btAccountName.trim() === "")) {
            ctx.addIssue({
                code: "custom",
                message: "Bank Account Name is required",
                path: ["btAccountName"],
            });
        }
        if (!data.btAccountNo || (typeof data.btAccountNo === "string" && data.btAccountNo.trim() === "")) {
            ctx.addIssue({
                code: "custom",
                message: "Bank Account Number is required",
                path: ["btAccountNo"],
            });
        }
        if (!data.btIfsc || (typeof data.btIfsc === "string" && data.btIfsc.trim() === "")) {
            ctx.addIssue({
                code: "custom",
                message: "Bank IFSC Code is required",
                path: ["btIfsc"],
            });
        }
        if (data.btAmount !== undefined && data.btAmount < 0) {
            ctx.addIssue({
                code: "custom",
                message: "Amount must be greater than 0",
                path: ["btAmount"],
            });
        }
    });

const portalDetails = z
    .object({
        portalAmount: optionalNumber(z.coerce.number().min(0)),
        portalPurpose: optionalString,
        portalName: optionalString,
        portalNetBanking: z.enum(["YES", "NO"]).optional(),
        portalDebitCard: z.enum(["YES", "NO"]).optional(),
    })
    .superRefine((data, ctx) => {
        if (!data.portalPurpose || (typeof data.portalPurpose === "string" && data.portalPurpose.trim() === "")) {
            ctx.addIssue({
                code: "custom",
                message: "Payment Purpose is required",
                path: ["portalPurpose"],
            });
        }
        if (!data.portalName || (typeof data.portalName === "string" && data.portalName.trim() === "")) {
            ctx.addIssue({
                code: "custom",
                message: "Portal Name is required",
                path: ["portalName"],
            });
        }
        if (!data.portalNetBanking) {
            ctx.addIssue({
                code: "custom",
                message: "Is Net Banking Available?",
                path: ["portalNetBanking"],
            });
        }
        if (!data.portalDebitCard) {
            ctx.addIssue({
                code: "custom",
                message: "Is Debit Card Allowed?",
                path: ["portalDebitCard"],
            });
        }
        if (data.portalAmount !== undefined && data.portalAmount < 0) {
            ctx.addIssue({
                code: "custom",
                message: "Amount must be greater than 0",
                path: ["portalAmount"],
            });
        }
    });

// ============================================================================
// Surety Bond
// ============================================================================

const requiredString = (label: string, max?: number) => {
    let schema = z.string().trim().min(1, `${label} is required`);
    if (max) schema = schema.max(max);
    return schema;
};

const requiredAmount = (label: string) => z.coerce.number({ message: `${label} is required` }).min(0, `${label} cannot be negative`);

const suretyBondDetails = z
    .object({
        // Auto-filled by the form; falls back to EMD in the command service.
        sbPurpose: optionalString,
        sbAmount: requiredAmount("Amount"),

        applicationNo: optionalString,
        bondNo: optionalString,
        bondType: z.enum(["OFFLINE", "ONLINE"], {
            message: "Bond Type must be OFFLINE or ONLINE",
        }),
        paymentLink: z.string().max(500, "Payment Link is too long").nullable().optional(),

        totalCharges: requiredAmount("Net Premium Amount"),
        stampCharges: z.coerce.number().min(0, "Stamp Charges cannot be negative").optional(),
        premiumCharges: z.coerce.number().min(0, "Premium Charges cannot be negative").optional(),
        processingCharges: z.coerce.number().min(0, "Processing Charges cannot be negative").optional(),

        bondDate: nullableOptionalString,
        bondStartDate: nullableOptionalString,
        bondEndDate: nullableOptionalString,
        bondValidity: z.coerce.number({ message: "Bond Validity is required" }).int("Bond Validity must be a whole number of days").min(1, "Bond Validity must be at least 1 day"),

        nbiDocument: z.array(z.string()).optional(),
        indemnityAgreement: z.array(z.string()).optional(),
        suretyAuthorizationLetter: z.array(z.string()).optional(),
        suretyProposal: z.array(z.string()).optional(),
        suretyBond: z.array(z.string()).optional(),
    })
    .superRefine((data, ctx) => {
        if (data.bondType === "ONLINE" && (!data.paymentLink || data.paymentLink.trim() === "")) {
            ctx.addIssue({
                code: "custom",
                message: "Payment Link is required for online bonds",
                path: ["paymentLink"],
            });
        }
    });

// ============================================================================
// Payment Section Schemas
// ============================================================================

const emdModeMapping: Record<string, string> = {
    BT: "BANK_TRANSFER",
    POP: "PORTAL",
    SB: "SURETY_BOND",
};

const normalizeMode = (data: unknown) => {
    if (data && typeof data === "object" && "mode" in (data as Record<string, unknown>)) {
        const d = data as Record<string, unknown>;
        const mapped = emdModeMapping[d.mode as string];
        return mapped ? { ...d, mode: mapped } : data;
    }
    return data;
};

const emdSection = z
    .preprocess(
        normalizeMode,
        z.discriminatedUnion("mode", [
            z.object({ mode: z.literal("DD"), details: ddDetails }),
            z.object({ mode: z.literal("FDR"), details: fdrDetails }),
            z.object({ mode: z.literal("BG"), details: bgDetails }),
            z.object({ mode: z.literal("CHEQUE"), details: chequeDetails }),
            z.object({ mode: z.literal("BANK_TRANSFER"), details: bankTransferDetails }),
            z.object({ mode: z.literal("PORTAL"), details: portalDetails }),
            z.object({ mode: z.literal("SURETY_BOND"), details: suretyBondDetails }),
        ])
    )
    .optional();

const tenderFeeSection = z
    .preprocess(
        normalizeMode,
        z.discriminatedUnion("mode", [
            z.object({ mode: z.literal("PORTAL"), details: portalDetails }),
            z.object({ mode: z.literal("BANK_TRANSFER"), details: bankTransferDetails }),
            z.object({ mode: z.literal("DD"), details: ddDetails }),
        ])
    )
    .optional();

const processingFeeSection = z
    .preprocess(
        normalizeMode,
        z.discriminatedUnion("mode", [
            z.object({ mode: z.literal("PORTAL"), details: portalDetails }),
            z.object({ mode: z.literal("BANK_TRANSFER"), details: bankTransferDetails }),
            z.object({ mode: z.literal("DD"), details: ddDetails }),
        ])
    )
    .optional();

// ============================================================================
// Create/Update Payment Request Schemas
// ============================================================================

export const CreatePaymentRequestSchema = z.object({
    type: z.enum(["TMS", "Other Than TMS", "Old Entries", "Other Than Tender"]).optional(),
    tenderNo: z.string().optional(),
    tenderName: z.string().optional(),
    dueDate: z.string().optional(),
    team: z.coerce.number().int().positive().optional(),
    projectId: z.coerce.number().int().positive().optional(),
    preserveBgPurpose: z.boolean().optional(),
    preserveFdrPurpose: z.boolean().optional(),

    EMD: emdSection,
    TENDER_FEES: tenderFeeSection,
    PROCESSING_FEES: processingFeeSection,
});

export type CreatePaymentRequestDto = z.infer<typeof CreatePaymentRequestSchema>;

export const UpdatePaymentRequestSchema = CreatePaymentRequestSchema;
export type UpdatePaymentRequestDto = z.infer<typeof UpdatePaymentRequestSchema>;

// ============================================================================
// Status Update Schema
// ============================================================================

export const UpdateStatusSchema = z.object({
    status: z.enum(["Pending", "Requested", "Sent", "Approved", "Rejected", "Issued", "Dispatched", "Received", "Returned", "Cancelled", "Refunded", "Encashed", "Extended"]),
    remarks: optionalString,
});

export type UpdateStatusDto = z.infer<typeof UpdateStatusSchema>;

// ============================================================================
// Dashboard Query Schema
// ============================================================================

export const DashboardQuerySchema = z.object({
    tab: z.enum(["pending", "sent", "paid", "rejected", "returned", "fees", "others", "dnb"]).optional().default("pending"),
    userId: z.coerce.number().optional(),
    page: z.coerce.number().int().positive().optional(),
    limit: z.coerce.number().int().positive().optional(),
    sortBy: z.string().optional(),
    sortOrder: z.enum(["asc", "desc"]).optional(),
    search: z.string().optional(),
});

export type DashboardQueryDto = z.infer<typeof DashboardQuerySchema>;

// ============================================================================
// Dashboard Response Types
// ============================================================================

export type PaymentPurpose =
    | "EMD"
    | "Tender Fee"
    | "Processing Fee"
    | "Security Deposit"
    | "Performance BG"
    | "Surety Bond"
    | "Other Payment"
    | "Advance Payment"
    | "Security Bond/Deposit"
    | "Financial"
    | "Counter Guarantee"
    | "DD"
    | "FDR"
    | "Bank Guarantee"
    | "Other Security";

export type InstrumentType = "DD" | "FDR" | "BG" | "Cheque" | "Bank Transfer" | "Portal Payment";

export type DashboardRowType = "request" | "missing";

export interface DashboardRow {
    id: number | null;
    type: DashboardRowType;
    purpose: PaymentPurpose;
    amountRequired: string;
    status: string;
    instrumentType: InstrumentType | null;
    instrumentStatus: string | null;
    createdAt: Date | null;
    tenderId: number;
    tenderNo: string;
    tenderName: string;
    dueDate: Date | null;
    teamMemberId: number | null;
    teamMember: string | null;
    requestedBy: string | null;
}

export interface DashboardCounts {
    pending: number;
    sent: number;
    paid: number;
    rejected: number;
    returned: number;
    fees: number;
    others: number;
    dnb: number;
    total: number;
}

export interface PendingTenderRow {
    tenderId: number;
    tenderNo: string;
    tenderName: string;
    gstValues: string | null;
    status: number;
    statusName: string | null;
    dueDate: Date | null;
    teamMemberId: number | null;
    teamMember: string | null;
    emd: string | null;
    emdMode: string | null;
    tenderFee: string | null;
    tenderFeeMode: string | null;
    processingFee: string | null;
    processingFeeMode: string | null;
}

export interface PaymentRequestRow {
    id: number;
    tenderId: number;
    tenderNo: string;
    tenderName: string;
    purpose: PaymentPurpose;
    amountRequired: string;
    requestType: string | null;
    dueDate: Date | null;
    bidValid: Date | null;
    bidSubmissionDate: Date | null;
    teamMember: string | null;
    instrumentId: number | null;
    instrumentType: InstrumentType | null;
    instrumentStatus: string | null;
    favouring: string | null;
    displayStatus: string;
    createdAt: Date | null;
    detailPurpose: string | null;
    paidDate: Date | null;
    tenderStatus: string | null;
    consentForPay: string;
}

export interface DashboardCounts {
    pending: number;
    sent: number;
    paid: number;
    rejected: number;
    returned: number;
    fees: number;
    others: number;
    dnb: number;
    total: number;
}

export type DashboardTab = "pending" | "sent" | "paid" | "rejected" | "returned" | "fees" | "others" | "dnb";

export interface PendingTabResponse {
    data: PendingTenderRow[];
    counts: DashboardCounts;
    meta?: {
        total: number;
        page: number;
        limit: number;
        totalPages: number;
    };
}

export interface RequestTabResponse {
    data: PaymentRequestRow[];
    counts: DashboardCounts;
    meta?: {
        total: number;
        page: number;
        limit: number;
        totalPages: number;
    };
}

export type DashboardResponse = PendingTabResponse | RequestTabResponse;
