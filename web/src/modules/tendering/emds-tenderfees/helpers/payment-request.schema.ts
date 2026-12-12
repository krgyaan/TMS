import { z } from "zod";
import { CHEQUE_DELIVERY_OPTIONS, DELIVERY_OPTIONS } from "../constants";

const emdModeMapping: Record<string, string> = {
    BT: "BANK_TRANSFER",
    POP: "PORTAL",
    SB: "SURETY_BOND",
};
const normalizeMode = (val: unknown) => (typeof val === "string" ? (emdModeMapping[val] ?? val) : val);

// Legacy courier-days field. The edit API can return it as null (it is no
// longer captured by the BG forms), so normalise null to undefined before the
// optional number validation -- otherwise z.coerce.number() turns null into 0
// and the hidden field blocks the whole edit form.
const optionalCourierDays = z.preprocess(value => (value === null ? undefined : value), z.coerce.number().min(1).max(10).optional());

const DELIVERY_OPTION_VALUES = DELIVERY_OPTIONS.map(option => option.value) as ["TENDER_DUE", "24", "36", "48"];
const CHEQUE_DELIVERY_OPTION_VALUES = CHEQUE_DELIVERY_OPTIONS.map(option => option.value) as ["3", "6", "12", "24"];

const deliveryEnumField = (values: readonly [string, ...string[]]) =>
    z.preprocess(val => {
        if (val === "" || val === null || val === undefined) {
            return undefined;
        }
        if (typeof val === "number") {
            return String(val);
        }
        return val;
    }, z.enum(values).optional());

const deliveryEnumFieldForDD = () => deliveryEnumField(DELIVERY_OPTION_VALUES);
const deliveryEnumFieldForCheque = () => deliveryEnumField(CHEQUE_DELIVERY_OPTION_VALUES);

export const PaymentDetailsSchema = z.object({
    // Common amount field (used in OLD_EMD and BI_OTHER_THAN_EMD forms) and is required
    portalAmount: z.coerce.number().optional(),
    btAmount: z.coerce.number().optional(),
    ddAmount: z.coerce.number().optional(),
    bgAmount: z.coerce.number().optional(),
    fdrAmount: z.coerce.number().optional(),
    chequeAmount: z.coerce.number().optional(),

    // DD fields
    ddFavouring: z.string().optional(),
    ddPayableAt: z.string().optional(),
    ddDeliverBy: deliveryEnumFieldForDD(),
    ddPurpose: z.string().optional(),
    ddCourierAddress: z.string().optional(),
    ddCourierName: z.string().optional(),
    ddCourierPhone: z.string().optional(),
    ddCourierAddressLine1: z.string().optional(),
    ddCourierAddressLine2: z.string().optional(),
    ddCourierCity: z.string().optional(),
    ddCourierState: z.string().optional(),
    ddCourierPincode: z.string().optional(),
    ddCourierHours: z.coerce.number().optional(),
    ddDate: z.string().optional(),
    ddRemarks: z.string().optional(),
    ddPurposeReason: z.string().optional(),
    ddCourierOrg: z.string().optional(),
    ddCourierEmpFrom: z.coerce.number().optional(),
    ddCourierDelDate: z.string().optional(),
    ddCourierUrgency: z.coerce.number().optional(),

    // FDR fields
    fdrFavouring: z.string().optional(),
    fdrExpiryDate: z.string().optional(),
    fdrPurpose: z.string().optional(),
    fdrCourierOrg: z.string().optional(),
    fdrCourierName: z.string().optional(),
    fdrCourierPhone: z.string().optional(),
    fdrCourierAddrLine1: z.string().optional(),
    fdrCourierAddrLine2: z.string().optional(),
    fdrCourierCity: z.string().optional(),
    fdrCourierState: z.string().optional(),
    fdrCourierPincode: z.string().optional(),
    fdrCourierEmpFrom: z.coerce.number().optional(),
    fdrCourierDelDate: z.string().optional(),
    fdrCourierUrgency: z.coerce.number().optional(),
    fdrCourierDocs: z.array(z.string()).optional(),
    // Legacy FDR fields kept optional so editing old records does not wipe them
    fdrDeliverBy: z.string().optional(),
    fdrCourierAddress: z.string().optional(),
    fdrCourierAddressLine1: z.string().optional(),
    fdrCourierAddressLine2: z.string().optional(),
    fdrCourierHours: z.coerce.number().optional(),
    fdrDate: z.string().optional(),

    // BG fields
    bgNeededIn: z.coerce.string().optional(),
    bgPurpose: z.string().optional(),
    bgFavouring: z.string().optional(),
    bgAddress: z.string().optional(),
    bgExpiryDate: z.string().optional(),
    bgClaimPeriod: z.string().optional(),
    bgStampValue: z.coerce.number().optional(),
    bgFormatFiles: z.array(z.string()).optional(),
    bgPoFiles: z.array(z.string()).optional(),
    uniqueCode: z.string().optional(),
    uniqueAdviceMessage: z.string().optional(),
    bgClientUserEmail: z.email().optional().or(z.literal("")),
    bgClientCpEmail: z.email().optional().or(z.literal("")),
    bgClientFinanceEmail: z.email().optional().or(z.literal("")),
    bgCourierAddress: z.string().optional(),
    bgCourierDays: optionalCourierDays,
    // Courier Dispatch (mirrors BG action form step 2)
    bgCourierOrg: z.string().optional(),
    bgCourierName: z.string().optional(),
    bgCourierPhone: z.string().optional(),
    bgCourierAddrLine1: z.string().optional(),
    bgCourierAddrLine2: z.string().optional(),
    bgCourierCity: z.string().optional(),
    bgCourierState: z.string().optional(),
    bgCourierPincode: z.string().optional(),
    bgCourierEmpFrom: z.coerce.number().optional(),
    bgCourierDelDate: z.string().optional(),
    bgCourierUrgency: z.coerce.number().optional(),
    bgCourierDocs: z.array(z.string()).optional(),
    bgBank: z.string().optional(),
    bgBankAccountName: z.string().optional(),
    bgBankAccountNo: z.string().optional(),
    bgBankIfsc: z.string().optional(),

    // Bank Transfer fields
    btPurpose: z.string().optional(),
    btAccountName: z.string().optional(),
    btAccountNo: z.string().optional(),
    btIfsc: z.string().optional(),

    // Portal fields
    portalPurpose: z.string().optional(),
    portalName: z.string().optional(),
    portalNetBanking: z.enum(["YES", "NO"]).optional(),
    portalDebitCard: z.enum(["YES", "NO"]).optional(),

    // Cheque fields
    chequeFavouring: z.string().optional(),
    chequeDate: z.string().optional(),
    chequeNeededIn: deliveryEnumFieldForCheque(),
    chequePurpose: z.string().optional(),
    chequeAccount: z.string().optional(),
    chequeDeliveryMethod: z.string().optional(),
    chequeHandoverTo: z.string().optional(),
    chequeCourierName: z.string().optional(),
    chequeCourierPhone: z.string().optional(),
    chequeCourierAddressLine1: z.string().optional(),
    chequeCourierAddressLine2: z.string().optional(),
    chequeCourierCity: z.string().optional(),
    chequeCourierState: z.string().optional(),
    chequeCourierPincode: z.string().optional(),

    // Surety Bond fields
    sbPurpose: z.string().optional(),
    sbAmount: z.coerce.number().optional(),
    applicationNo: z.string().optional(),
    bondNo: z.string().optional(),
    bondType: z.enum(["OFFLINE", "ONLINE"]).optional(),
    paymentLink: z.string().nullable().optional(),
    totalCharges: z.coerce.number().optional(),
    stampCharges: z.coerce.number().optional(),
    premiumCharges: z.coerce.number().optional(),
    processingCharges: z.coerce.number().optional(),
    bondDate: z.string().nullable().optional(),
    bondStartDate: z.string().nullable().optional(),
    bondEndDate: z.string().nullable().optional(),
    bondValidity: z.coerce.number().nullable().optional(),
    nbiDocument: z.array(z.string()).optional(),
    indemnityAgreement: z.array(z.string()).optional(),
    suretyAuthorizationLetter: z.array(z.string()).optional(),
    suretyProposal: z.array(z.string()).optional(),
    suretyBond: z.array(z.string()).optional(),
});

export const BankTransferSchema = z
    .object({
        btPurpose: z.string().optional(),
        btAmount: z.coerce.number().optional(),
        btAccountName: z.string().optional(),
        btAccountNo: z.string().optional(),
        btIfsc: z.string().optional(),
    })
    .superRefine((data, ctx) => {
        if (!data.btPurpose || (typeof data.btPurpose === "string" && data.btPurpose.trim() === "")) {
            ctx.addIssue({
                code: "custom",
                message: "Bank Transfer Purpose is required",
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
                message: "Bank Account No. is required",
                path: ["btAccountNo"],
            });
        }
        if (!data.btIfsc || (typeof data.btIfsc === "string" && data.btIfsc.trim() === "")) {
            ctx.addIssue({
                code: "custom",
                message: "Bank IFSC is required",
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

export const PayOnPortalSchema = z
    .object({
        portalPurpose: z.string().optional(),
        portalAmount: z.coerce.number().optional(),
        portalName: z.string().optional(),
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
                message: "Is Net Banking Available ?",
                path: ["portalNetBanking"],
            });
        }
        if (!data.portalDebitCard) {
            ctx.addIssue({
                code: "custom",
                message: "Is Debit Card Allowed ?",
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

const REQUIRED_COURIER_FIELDS = ["CourierName", "CourierAddressLine1", "CourierState", "CourierPincode"] as const;

const validateCourierFields = (data: any, ctx: z.RefinementCtx, prefix: string) => {
    for (const field of REQUIRED_COURIER_FIELDS) {
        const key = `${prefix}${field}`;
        if (!data[key] || (typeof data[key] === "string" && data[key].trim() === "")) {
            const label = field === "CourierName" ? "Courier Name" : field === "CourierAddressLine1" ? "Address Line 1" : field === "CourierState" ? "State" : "Pin Code";
            ctx.addIssue({
                code: "custom",
                message: `${label} is required`,
                path: [key],
            });
        }
    }
};

const DD_COURIER_REQUIRED_FIELDS = [
    ["ddCourierOrg", "Organization Name"],
    ["ddCourierName", "Recipient Name"],
    ["ddCourierPhone", "Phone"],
    ["ddCourierAddressLine1", "Address Line 1"],
    ["ddCourierCity", "City"],
    ["ddCourierState", "State"],
    ["ddCourierPincode", "Pin Code"],
    ["ddCourierEmpFrom", "Courier From"],
    ["ddCourierDelDate", "Expected Delivery Date"],
    ["ddCourierUrgency", "Dispatch Urgency"],
] as const;

export const DemandDraftSchema = z
    .object({
        ddPurpose: z.string().optional(),
        ddAmount: z.coerce.number().optional(),
        ddFavouring: z.string().optional(),
        ddPayableAt: z.string().optional(),
        ddDeliverBy: z.string().optional(),
        ddCourierAddress: z.string().optional(),
        ddCourierName: z.string().optional(),
        ddCourierPhone: z.string().optional(),
        ddCourierAddressLine1: z.string().optional(),
        ddCourierAddressLine2: z.string().optional(),
        ddCourierCity: z.string().optional(),
        ddCourierState: z.string().optional(),
        ddCourierPincode: z.string().optional(),
        ddCourierOrg: z.string().optional(),
        ddCourierEmpFrom: z.coerce.number().optional(),
        ddCourierDelDate: z.string().optional(),
        ddCourierUrgency: z.coerce.number().optional(),
        ddCourierHours: z.coerce.number().optional(),
        ddRemarks: z.string().optional(),
    })
    .superRefine((data, ctx) => {
        if (!data.ddFavouring || (typeof data.ddFavouring === "string" && data.ddFavouring.trim() === "")) {
            ctx.addIssue({
                code: "custom",
                message: "DD in Favour of is required",
                path: ["ddFavouring"],
            });
        }
        if (!data.ddPayableAt || (typeof data.ddPayableAt === "string" && data.ddPayableAt.trim() === "")) {
            ctx.addIssue({
                code: "custom",
                message: "Payable At is required",
                path: ["ddPayableAt"],
            });
        }
        if (!data.ddDeliverBy) {
            ctx.addIssue({
                code: "custom",
                message: "DD Needed In is required",
                path: ["ddDeliverBy"],
            });
        }
        if (!data.ddPurpose || (typeof data.ddPurpose === "string" && data.ddPurpose.trim() === "")) {
            ctx.addIssue({
                code: "custom",
                message: "Purpose of DD is required",
                path: ["ddPurpose"],
            });
        }
        for (const [key, label] of DD_COURIER_REQUIRED_FIELDS) {
            const value = (data as Record<string, any>)[key];
            const missing = value === undefined || value === null || (typeof value === "string" && value.trim() === "") || (typeof value === "number" && isNaN(value));
            if (missing) {
                ctx.addIssue({
                    code: "custom",
                    message: `${label} is required`,
                    path: [key],
                });
            }
        }
        if (typeof data.ddCourierPincode === "string" && data.ddCourierPincode.trim() !== "" && !/^\d{6}$/.test(data.ddCourierPincode.trim())) {
            ctx.addIssue({
                code: "custom",
                message: "Pin Code must be 6 digits",
                path: ["ddCourierPincode"],
            });
        }
        if (data.ddAmount !== undefined && data.ddAmount < 0) {
            ctx.addIssue({
                code: "custom",
                message: "Amount must be greater than 0",
                path: ["ddAmount"],
            });
        }
    });

const COURIER_DISPATCH_REQUIRED_FIELDS = [
    ["CourierOrg", "Organization Name"],
    ["CourierName", "Recipient Name"],
    ["CourierPhone", "Phone"],
    ["CourierAddrLine1", "Address Line 1"],
    ["CourierCity", "City"],
    ["CourierState", "State"],
    ["CourierPincode", "Pin Code"],
    ["CourierEmpFrom", "Courier From"],
    ["CourierDelDate", "Expected Delivery Date"],
    ["CourierUrgency", "Dispatch Urgency"],
] as const;

/**
 * Shared Courier Dispatch validation — rendered by the BG and FDR forms.
 * `fieldPrefix` matches the form field naming (`bg` / `fdr`).
 */
const addCourierDispatchIssues = (details: Record<string, any>, ctx: z.RefinementCtx, fieldPrefix: "bg" | "fdr", pathPrefix: (string | number)[] = []) => {
    for (const [suffix, label] of COURIER_DISPATCH_REQUIRED_FIELDS) {
        const key = `${fieldPrefix}${suffix}`;
        const value = details[key];
        const missing = value === undefined || value === null || (typeof value === "string" && value.trim() === "") || (typeof value === "number" && isNaN(value));
        if (missing) {
            ctx.addIssue({
                code: "custom",
                message: `${label} is required`,
                path: [...pathPrefix, key],
            });
        }
    }

    const pincode = details[`${fieldPrefix}CourierPincode`];
    if (typeof pincode === "string" && pincode.trim() !== "" && !/^\d{6}$/.test(pincode.trim())) {
        ctx.addIssue({
            code: "custom",
            message: "Pin Code must be 6 digits",
            path: [...pathPrefix, `${fieldPrefix}CourierPincode`],
        });
    }
};

export const BankGuaranteeSchema = z
    .object({
        bgPurpose: z.string().optional(),
        bgAmount: z.coerce.number().optional(),
        bgNeededIn: z.string().optional(),
        bgFavouring: z.string().optional(),
        bgAddress: z.string().optional(),
        bgExpiryDate: z.string().optional(),
        bgClaimPeriod: z.string().optional(),
        bgStampValue: z.coerce.number().optional(),
        bgFormatFiles: z.array(z.string()).optional(),
        bgPoFiles: z.array(z.string()).optional(),
        uniqueCode: z.string().optional(),
        uniqueAdviceMessage: z.string().optional(),
        bgClientUserEmail: z.email().optional().or(z.literal("")),
        bgClientCpEmail: z.email().optional().or(z.literal("")),
        bgClientFinanceEmail: z.email().optional().or(z.literal("")),
        bgCourierAddress: z.string().optional(),
        bgCourierDays: optionalCourierDays,
        bgBank: z.string().optional(),
        bgBankAccountName: z.string().optional(),
        bgBankAccountNo: z.string().optional(),
        bgBankIfsc: z.string().optional(),
        // Courier Dispatch (project-dashboard BG requests)
        bgCourierOrg: z.string().optional(),
        bgCourierName: z.string().optional(),
        bgCourierPhone: z.string().optional(),
        bgCourierAddrLine1: z.string().optional(),
        bgCourierAddrLine2: z.string().optional(),
        bgCourierCity: z.string().optional(),
        bgCourierState: z.string().optional(),
        bgCourierPincode: z.string().optional(),
        bgCourierEmpFrom: z.coerce.number().optional(),
        bgCourierDelDate: z.string().optional(),
        bgCourierUrgency: z.coerce.number().optional(),
        bgCourierDocs: z.array(z.string()).optional(),
    })
    .superRefine((data, ctx) => {
        if (!data.bgNeededIn || (typeof data.bgNeededIn === "string" && data.bgNeededIn.trim() === "")) {
            ctx.addIssue({
                code: "custom",
                message: "BG Needed In is required",
                path: ["bgNeededIn"],
            });
        }
        if (!data.bgPurpose || (typeof data.bgPurpose === "string" && data.bgPurpose.trim() === "")) {
            ctx.addIssue({
                code: "custom",
                message: "Purpose of BG is required",
                path: ["bgPurpose"],
            });
        }
        if (data.bgAmount !== undefined && data.bgAmount < 0) {
            ctx.addIssue({
                code: "custom",
                message: "BG Amount must be greater than 0",
                path: ["bgAmount"],
            });
        }
        if (!data.bgFavouring || (typeof data.bgFavouring === "string" && data.bgFavouring.trim() === "")) {
            ctx.addIssue({
                code: "custom",
                message: "BG in Favour of is required",
                path: ["bgFavouring"],
            });
        }
        if (!data.bgAddress || (typeof data.bgAddress === "string" && data.bgAddress.trim() === "")) {
            ctx.addIssue({
                code: "custom",
                message: "BG Address is required",
                path: ["bgAddress"],
            });
        }
        if (!data.bgBankIfsc || (typeof data.bgBankIfsc === "string" && data.bgBankIfsc.trim() === "")) {
            ctx.addIssue({
                code: "custom",
                message: "Bank IFSC Code is required",
                path: ["bgBankIfsc"],
            });
        }
        if (!data.bgExpiryDate || (typeof data.bgExpiryDate === "string" && data.bgExpiryDate.trim() === "")) {
            ctx.addIssue({
                code: "custom",
                message: "BG Expiry Date is required",
                path: ["bgExpiryDate"],
            });
        }
        if (!data.bgClaimPeriod || (typeof data.bgClaimPeriod === "string" && data.bgClaimPeriod.trim() === "")) {
            ctx.addIssue({
                code: "custom",
                message: "BG Claim Period is required",
                path: ["bgClaimPeriod"],
            });
        }
        if (data.bgStampValue !== undefined && data.bgStampValue < 0) {
            ctx.addIssue({
                code: "custom",
                message: "BG Stamp Value must be greater than 0",
                path: ["bgStampValue"],
            });
        }
        if (!data.bgBank || (typeof data.bgBank === "string" && data.bgBank.trim() === "")) {
            ctx.addIssue({
                code: "custom",
                message: "BG Bank is required",
                path: ["bgBank"],
            });
        }
        // Courier Dispatch replaces the legacy single "Courier Address" field.
        addCourierDispatchIssues(data as Record<string, any>, ctx, "bg");
    });

export const FdrSchema = z
    .object({
        fdrPurpose: z.string().optional(),
        fdrAmount: z.coerce.number().optional(),
        fdrFavouring: z.string().optional(),
        fdrExpiryDate: z.string().optional(),
        fdrCourierOrg: z.string().optional(),
        fdrCourierName: z.string().optional(),
        fdrCourierPhone: z.string().optional(),
        fdrCourierAddrLine1: z.string().optional(),
        fdrCourierAddrLine2: z.string().optional(),
        fdrCourierCity: z.string().optional(),
        fdrCourierState: z.string().optional(),
        fdrCourierPincode: z.string().optional(),
        fdrCourierEmpFrom: z.coerce.number().optional(),
        fdrCourierDelDate: z.string().optional(),
        fdrCourierUrgency: z.coerce.number().optional(),
        fdrCourierDocs: z.array(z.string()).optional(),
        // Legacy FDR fields kept optional so editing old records does not wipe them
        fdrDeliverBy: z.string().optional(),
        fdrCourierAddress: z.string().optional(),
        fdrCourierAddressLine1: z.string().optional(),
        fdrCourierAddressLine2: z.string().optional(),
        fdrCourierHours: z.coerce.number().optional(),
        fdrDate: z.string().optional(),
    })
    .superRefine((data, ctx) => {
        if (!data.fdrFavouring || (typeof data.fdrFavouring === "string" && data.fdrFavouring.trim() === "")) {
            ctx.addIssue({
                code: "custom",
                message: "FDR in Favour of is required",
                path: ["fdrFavouring"],
            });
        }
        if (!data.fdrExpiryDate || (typeof data.fdrExpiryDate === "string" && data.fdrExpiryDate.trim() === "")) {
            ctx.addIssue({
                code: "custom",
                message: "FDR Expiry Date is required",
                path: ["fdrExpiryDate"],
            });
        }
        if (!data.fdrPurpose || (typeof data.fdrPurpose === "string" && data.fdrPurpose.trim() === "")) {
            ctx.addIssue({
                code: "custom",
                message: "Purpose of FDR is required",
                path: ["fdrPurpose"],
            });
        }
        if (data.fdrAmount !== undefined && data.fdrAmount < 0) {
            ctx.addIssue({
                code: "custom",
                message: "FDR Amount must be greater than 0",
                path: ["fdrAmount"],
            });
        }
        // Courier Dispatch block (BG-style) replaces the legacy Deliver By / Courier Hours fields.
        addCourierDispatchIssues(data as Record<string, any>, ctx, "fdr");
    });

export const ChequeSchema = z
    .object({
        chequePurpose: z.string().optional(),
        chequeAmount: z.coerce.number().optional(),
        chequeFavouring: z.string().optional(),
        chequeDate: z.string().optional(),
        chequeNeededIn: z.string().optional(),
        chequeAccount: z.string().optional(),
        chequeDeliveryMethod: z.string().optional(),
        chequeHandoverTo: z.string().optional(),
        chequeCourierName: z.string().optional(),
        chequeCourierPhone: z.string().optional(),
        chequeCourierAddressLine1: z.string().optional(),
        chequeCourierAddressLine2: z.string().optional(),
        chequeCourierCity: z.string().optional(),
        chequeCourierState: z.string().optional(),
        chequeCourierPincode: z.string().optional(),
    })
    .superRefine((data, ctx) => {
        const hasFavouring = data.chequeFavouring && typeof data.chequeFavouring === "string" && data.chequeFavouring.trim() !== "";
        const hasAmount = data.chequeAmount !== undefined && data.chequeAmount !== null;
        const hasDate = data.chequeDate && typeof data.chequeDate === "string" && data.chequeDate.trim() !== "";

        if (!hasFavouring && !hasAmount && !hasDate) {
            ctx.addIssue({
                code: "custom",
                message: "At least one of Cheque in Favour of / Cheque Amount / Cheque Date is required",
                path: ["chequeFavouring"],
            });
        }

        if (!data.chequeNeededIn) {
            ctx.addIssue({
                code: "custom",
                message: "Cheque Needed In is required",
                path: ["chequeNeededIn"],
            });
        }
        if (!data.chequePurpose || (typeof data.chequePurpose === "string" && data.chequePurpose.trim() === "")) {
            ctx.addIssue({
                code: "custom",
                message: "Purpose of Cheque is required",
                path: ["chequePurpose"],
            });
        }
        if (!data.chequeAccount || (typeof data.chequeAccount === "string" && data.chequeAccount.trim() === "")) {
            ctx.addIssue({
                code: "custom",
                message: "Cheque Account is required",
                path: ["chequeAccount"],
            });
        }
        if (data.chequeAmount !== undefined && data.chequeAmount < 0) {
            ctx.addIssue({
                code: "custom",
                message: "Cheque Amount must be greater than 0",
                path: ["chequeAmount"],
            });
        }

        if (data.chequeDeliveryMethod === "COURIER") {
            validateCourierFields(data, ctx, "cheque");
        } else if (data.chequeDeliveryMethod === "HANDOVER") {
            if (!data.chequeHandoverTo || (typeof data.chequeHandoverTo === "string" && data.chequeHandoverTo.trim() === "")) {
                ctx.addIssue({
                    code: "custom",
                    message: "Cheque Handover to is required",
                    path: ["chequeHandoverTo"],
                });
            }
        }
    });

const SB_REQUIRED_STRING_FIELDS = [["bondType", "Bond Type"]] as const;

const SB_REQUIRED_AMOUNT_FIELDS = [
    ["sbAmount", "Amount"],
    ["totalCharges", "Net Premium Amount"],
] as const;

const SB_OPTIONAL_AMOUNT_FIELDS = [
    ["stampCharges", "Stamp Charges"],
    ["premiumCharges", "Premium Charges"],
    ["processingCharges", "Processing Charges"],
] as const;

export const SuretyBondBaseSchema = z.object({
    sbPurpose: z.string().optional(),
    sbAmount: z.coerce.number().optional(),
    applicationNo: z.string().optional(),
    bondNo: z.string().optional(),
    bondType: z.enum(["OFFLINE", "ONLINE"]).optional(),
    paymentLink: z.string().nullable().optional(),
    totalCharges: z.coerce.number().optional(),
    stampCharges: z.coerce.number().optional(),
    premiumCharges: z.coerce.number().optional(),
    processingCharges: z.coerce.number().optional(),
    bondDate: z.string().nullable().optional(),
    bondStartDate: z.string().nullable().optional(),
    bondEndDate: z.string().nullable().optional(),
    bondValidity: z.coerce.number().nullable().optional(),
    nbiDocument: z.array(z.string()).optional(),
    indemnityAgreement: z.array(z.string()).optional(),
    suretyAuthorizationLetter: z.array(z.string()).optional(),
    suretyProposal: z.array(z.string()).optional(),
    suretyBond: z.array(z.string()).optional(),
});

export const SuretyBondSchema = SuretyBondBaseSchema.superRefine((data, ctx) => {
    for (const [key, label] of SB_REQUIRED_STRING_FIELDS) {
        const value = (data as Record<string, any>)[key];
        if (value === undefined || value === null || (typeof value === "string" && value.trim() === "")) {
            ctx.addIssue({
                code: "custom",
                message: `${label} is required`,
                path: [key],
            });
        }
    }

    for (const [key, label] of SB_REQUIRED_AMOUNT_FIELDS) {
        const value = (data as Record<string, any>)[key];
        if (value === undefined || value === null || Number.isNaN(Number(value))) {
            ctx.addIssue({
                code: "custom",
                message: `${label} is required`,
                path: [key],
            });
        } else if (Number(value) < 0) {
            ctx.addIssue({
                code: "custom",
                message: `${label} cannot be negative`,
                path: [key],
            });
        }
    }

    const bondValidity = Number(data.bondValidity);
    if (data.bondValidity === undefined || data.bondValidity === null || Number.isNaN(bondValidity) || bondValidity < 1) {
        ctx.addIssue({
            code: "custom",
            message: "Bond Validity must be at least 1 day",
            path: ["bondValidity"],
        });
    }

    for (const [key, label] of SB_OPTIONAL_AMOUNT_FIELDS) {
        const value = (data as Record<string, any>)[key];
        if (value === undefined || value === null || value === "") continue;
        if (Number.isNaN(Number(value))) {
            ctx.addIssue({
                code: "custom",
                message: `${label} must be a number`,
                path: [key],
            });
        } else if (Number(value) < 0) {
            ctx.addIssue({
                code: "custom",
                message: `${label} cannot be negative`,
                path: [key],
            });
        }
    }

    if (data.bondType === "ONLINE" && (!data.paymentLink || data.paymentLink.trim() === "")) {
        ctx.addIssue({
            code: "custom",
            message: "Payment Link is required for online bonds",
            path: ["paymentLink"],
        });
    }
});

/**
 * Helper function to validate payment details based on the selected mode.
 * Simplifies the schema by using existing mode-specific schemas and fixing pathing issues.
 */
const validatePaymentMode = (data: { mode?: string; details?: any }, ctx: z.RefinementCtx) => {
    const { mode, details } = data;
    if (!mode || mode === "NA") return;

    if (!details) {
        ctx.addIssue({
            code: "custom",
            message: "Please fill in all required fields for the selected payment mode",
            path: ["details"],
        });
        return;
    }

    let schema: z.ZodSchema | undefined;
    switch (mode) {
        case "BANK_TRANSFER":
            schema = BankTransferSchema;
            break;
        case "PORTAL":
            schema = PayOnPortalSchema;
            break;
        case "DD":
            schema = DemandDraftSchema;
            break;
        case "BG":
            schema = BankGuaranteeSchema;
            break;
        case "FDR":
            schema = FdrSchema;
            break;
        case "CHEQUE":
            schema = ChequeSchema;
            break;
        case "SURETY_BOND":
            schema = SuretyBondSchema;
            break;
        default:
            return;
    }

    if (schema) {
        const result = schema.safeParse(details);
        if (!result.success) {
            result.error.issues.forEach(issue => {
                ctx.addIssue({
                    ...issue,
                    path: ["details", ...issue.path],
                });
            });
        }
    }
};

/**
 * Schema for EMD/Tender Fee/Processing Fee request form
 */
export const PaymentRequestSchema = z.object({
    tenderNo: z.string().optional(),
    tenderName: z.string().optional(),
    tenderDueDate: z.string().optional(),
    requestedBy: z.string().optional(),
    // EMD
    EMD: z
        .object({
            mode: z.preprocess(normalizeMode, z.enum(["DD", "FDR", "BG", "CHEQUE", "BANK_TRANSFER", "PORTAL", "SURETY_BOND", "NA"])).optional(),
            details: PaymentDetailsSchema.optional(),
        })
        .superRefine(validatePaymentMode)
        .optional(),

    // Tender Fee
    TENDER_FEES: z
        .object({
            mode: z.preprocess(normalizeMode, z.enum(["PORTAL", "BANK_TRANSFER", "DD", "NA"])).optional(),
            details: PaymentDetailsSchema.optional(),
        })
        .superRefine(validatePaymentMode)
        .optional(),

    // Processing Fee
    PROCESSING_FEES: z
        .object({
            mode: z.preprocess(normalizeMode, z.enum(["PORTAL", "BANK_TRANSFER", "DD", "NA"])).optional(),
            details: PaymentDetailsSchema.optional(),
        })
        .superRefine(validatePaymentMode)
        .optional(),
});

/**
 * Schema for Old EMD Request Form (includes tender details)
 */
export const OldEntryPaymentRequestSchema = z.object({
    tenderName: z.string().optional(),
    tenderNo: z.string().optional(),
    tenderDueDate: z.string().optional(),
    team: z.coerce.number().int().positive({ message: "Team is required" }),
    // EMD
    EMD: z
        .object({
            mode: z.preprocess(normalizeMode, z.enum(["DD", "FDR", "BG", "CHEQUE", "BANK_TRANSFER", "PORTAL", "SURETY_BOND", "NA"])).optional(),
            details: PaymentDetailsSchema.optional(),
        })
        .superRefine(validatePaymentMode)
        .optional(),

    // Tender Fee
    TENDER_FEES: z
        .object({
            mode: z.preprocess(normalizeMode, z.enum(["PORTAL", "BANK_TRANSFER", "DD", "NA"])).optional(),
            details: PaymentDetailsSchema.optional(),
        })
        .superRefine(validatePaymentMode)
        .optional(),

    // Processing Fee
    PROCESSING_FEES: z
        .object({
            mode: z.preprocess(normalizeMode, z.enum(["PORTAL", "BANK_TRANSFER", "DD", "NA"])).optional(),
            details: PaymentDetailsSchema.optional(),
        })
        .superRefine(validatePaymentMode)
        .optional(),
});

/**
 * Schema for BI Other Than EMD Request Form (includes tender details, only EMD)
 */
export const BiOtherThanTenderRequestSchema = z.object({
    tenderName: z.string().optional(),
    tenderNo: z.string().optional(),
    tenderDueDate: z.string().optional(),
    // EMD only
    EMD: z
        .object({
            mode: z.preprocess(normalizeMode, z.enum(["DD", "FDR", "BG", "CHEQUE"])).optional(),
            details: PaymentDetailsSchema.optional(),
        })
        .superRefine(validatePaymentMode)
        .optional(),
});

export const ProjectBgRequestSchema = BiOtherThanTenderRequestSchema.superRefine((data, ctx) => {
    if (data.EMD?.mode !== "BG") return;
    const details: Record<string, any> = data.EMD?.details ?? {};

    const BG_BANK_REQUIRED_FIELDS = [["bgBankIfsc", "Customer IFSC Code"]] as const;

    for (const [key, label] of BG_BANK_REQUIRED_FIELDS) {
        const value = details[key];
        if (value === undefined || value === null || (typeof value === "string" && value.trim() === "")) {
            ctx.addIssue({
                code: "custom",
                message: `${label} is required`,
                path: ["EMD", "details", key],
            });
        }
    }
});

export const ProjectFdrRequestSchema = BiOtherThanTenderRequestSchema.superRefine((data, ctx) => {
    if (data.EMD?.mode !== "FDR") return;
    const details: Record<string, any> = data.EMD?.details ?? {};
    if (details.fdrAmount === undefined || details.fdrAmount === null || Number(details.fdrAmount) <= 0) {
        ctx.addIssue({
            code: "custom",
            message: "FDR Amount is required",
            path: ["EMD", "details", "fdrAmount"],
        });
    }
});

const PROJECT_DD_PURPOSE_VALUES = ["SECURITY_DEPOSIT", "OTHER_PAYMENT", "OTHER_SECURITY"] as const;
const PROJECT_DD_DELIVERY_VALUES = ["TENDER_DUE", "24", "36", "48"] as const;

const ProjectDdDetailsSchema = PaymentDetailsSchema.extend({
    ddDeliverBy: deliveryEnumField(PROJECT_DD_DELIVERY_VALUES),
});

const PROJECT_DD_COURIER_REQUIRED_FIELDS = [
    ["ddCourierOrg", "Organization Name"],
    ["ddCourierName", "Recipient Name"],
    ["ddCourierPhone", "Phone"],
    ["ddCourierAddressLine1", "Address Line 1"],
    ["ddCourierCity", "City"],
    ["ddCourierState", "State"],
    ["ddCourierPincode", "Pin Code"],
    ["ddCourierEmpFrom", "Courier From"],
    ["ddCourierDelDate", "Expected Delivery Date"],
    ["ddCourierUrgency", "Dispatch Urgency"],
] as const;

/**
 * Project-dashboard Demand Draft requests are raised before the DD exists, so
 * the strict EMD DD rules (DD date / deliver-by) do not apply.
 */
export const ProjectDdRequestSchema = z
    .object({
        tenderName: z.string().optional(),
        tenderNo: z.string().optional(),
        tenderDueDate: z.string().optional(),
        EMD: z.object({
            mode: z.preprocess(normalizeMode, z.enum(["DD"])),
            details: ProjectDdDetailsSchema,
        }),
    })
    .superRefine((data, ctx) => {
        const details: Record<string, any> = data.EMD?.details ?? {};

        const requiredFields: Array<[string, string]> = [
            ["ddFavouring", "DD in Favour of"],
            ["ddPayableAt", "DD Payable At"],
            ["ddPurpose", "Purpose of the DD"],
            ["ddDeliverBy", "DD Needed In"],
        ];
        for (const [key, label] of requiredFields) {
            const value = details[key];
            if (value === undefined || value === null || (typeof value === "string" && value.trim() === "")) {
                ctx.addIssue({
                    code: "custom",
                    message: `${label} is required`,
                    path: ["EMD", "details", key],
                });
            }
        }

        if (details.ddAmount === undefined || details.ddAmount === null || Number(details.ddAmount) <= 0) {
            ctx.addIssue({
                code: "custom",
                message: "Amount is required",
                path: ["EMD", "details", "ddAmount"],
            });
        }

        if (details.ddPurpose && !(PROJECT_DD_PURPOSE_VALUES as readonly string[]).includes(String(details.ddPurpose))) {
            ctx.addIssue({
                code: "custom",
                message: "Select a valid purpose",
                path: ["EMD", "details", "ddPurpose"],
            });
        }

        const requiresReason = details.ddPurpose === "OTHER_PAYMENT" || details.ddPurpose === "OTHER_SECURITY";
        if (requiresReason && (!details.ddPurposeReason || String(details.ddPurposeReason).trim() === "")) {
            ctx.addIssue({
                code: "custom",
                message: "Reason is required for this purpose",
                path: ["EMD", "details", "ddPurposeReason"],
            });
        }

        for (const [key, label] of PROJECT_DD_COURIER_REQUIRED_FIELDS) {
            const value = details[key];
            const missing = value === undefined || value === null || (typeof value === "string" && value.trim() === "") || (typeof value === "number" && isNaN(value));
            if (missing) {
                ctx.addIssue({
                    code: "custom",
                    message: `${label} is required`,
                    path: ["EMD", "details", key],
                });
            }
        }

        const pincode = details.ddCourierPincode;
        if (typeof pincode === "string" && pincode.trim() !== "" && !/^\d{6}$/.test(pincode.trim())) {
            ctx.addIssue({
                code: "custom",
                message: "Pin Code must be 6 digits",
                path: ["EMD", "details", "ddCourierPincode"],
            });
        }
    });

export type PaymentRequestFormValues = z.infer<typeof PaymentRequestSchema>;
export type OldEntryPaymentRequestFormValues = z.infer<typeof OldEntryPaymentRequestSchema>;
export type BiOtherThanTenderRequestFormValues = z.infer<typeof BiOtherThanTenderRequestSchema>;
export type ProjectBgRequestFormValues = z.infer<typeof ProjectBgRequestSchema>;
export type ProjectFdrRequestFormValues = z.infer<typeof ProjectFdrRequestSchema>;
export type ProjectDdRequestFormValues = z.infer<typeof ProjectDdRequestSchema>;
export type PaymentDetailsFormValues = z.infer<typeof PaymentDetailsSchema>;
export type BankTransferFormValues = z.infer<typeof BankTransferSchema>;
export type PayOnPortalFormValues = z.infer<typeof PayOnPortalSchema>;
export type DemandDraftFormValues = z.infer<typeof DemandDraftSchema>;
export type BankGuaranteeFormValues = z.infer<typeof BankGuaranteeSchema>;
export type FdrFormValues = z.infer<typeof FdrSchema>;
export type ChequeFormValues = z.infer<typeof ChequeSchema>;
export type SuretyBondFormValues = z.infer<typeof SuretyBondSchema>;
