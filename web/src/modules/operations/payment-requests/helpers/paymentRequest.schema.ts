import { z } from "zod";

export const paymentAgainstOptions = [
    { value: "po", label: "PO" },
    { value: "vwo", label: "Work Order" }
] as const;

const chequeSchema = z.object({
    chequePurpose: z.string().default("PAYABLE"),
    chequeFavouring: z.string().default(""),
    chequeDate: z.string().nullable().default(null),
    chequeNeededIn: z.string().default(""),
    chequeDeliveryMethod: z.string().default(""),
    chequeAccount: z.string().default(""),
    chequeHandoverTo: z.string().default(""),
    chequeCourierName: z.string().default(""),
    chequeCourierPhone: z.string().default(""),
    chequeCourierAddressLine1: z.string().default(""),
    chequeCourierAddressLine2: z.string().default(""),
    chequeCourierCity: z.string().default(""),
    chequeCourierState: z.string().default(""),
    chequeCourierPincode: z.string().default(""),
});

export type PaymentChequeFormValues = z.infer<typeof chequeSchema>;

export const defaultChequeValues: PaymentChequeFormValues = {
    chequePurpose: "PAYABLE",
    chequeFavouring: "",
    chequeDate: null,
    chequeNeededIn: "",
    chequeDeliveryMethod: "",
    chequeAccount: "",
    chequeHandoverTo: "",
    chequeCourierName: "",
    chequeCourierPhone: "",
    chequeCourierAddressLine1: "",
    chequeCourierAddressLine2: "",
    chequeCourierCity: "",
    chequeCourierState: "",
    chequeCourierPincode: "",
};

/** Merge persisted chequeDetails into the form defaults (drops unknown keys). */
export function normalizeChequeFormValues(
    details?: Partial<PaymentChequeFormValues> | null,
): PaymentChequeFormValues {
    const result = { ...defaultChequeValues };
    if (!details) return result;
    for (const key of Object.keys(defaultChequeValues) as Array<keyof PaymentChequeFormValues>) {
        const value = details[key];
        if (value !== undefined && value !== null) {
            (result as Record<string, unknown>)[key] = value;
        }
    }
    return result;
}

export const paymentRequestFormSchema = z.object({
    selectedBeneficiaryId: z.string().default(""),
    paymentMode: z.enum(["BANK_TRANSFER", "PORTAL", "CHEQUE"]).default("BANK_TRANSFER"),
    portalLink: z.string().default(""),
    partyName: z.string().default(""),
    accountNumber: z.string().default(""),
    bankName: z.string().default(""),
    ifsc: z.string().default(""),
    amount: z.number().nullable().refine(v => v !== null && v >= 0, "Amount must be >= 0"),
    selectedPoId: z.string().default(""),
    selectedVwoId: z.string().default(""),
    paymentAgainst: z.string().min(1, "Payment against is required"),
    poFile: z.array(z.string()).default([]),
    remark: z.string().default(""),
    cheque: chequeSchema,
}).superRefine((data, ctx) => {
    if (data.paymentMode === "BANK_TRANSFER") {
        if (!data.partyName.trim()) {
            ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["partyName"], message: "Party name is required" });
        }
        if (!data.accountNumber.trim()) {
            ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["accountNumber"], message: "Account number is required" });
        }
        if (!data.ifsc.trim()) {
            ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["ifsc"], message: "IFSC is required" });
        }
    } else if (data.paymentMode === "PORTAL") {
        if (!data.portalLink.trim()) {
            ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["portalLink"], message: "Portal link is required" });
        }
    } else if (data.paymentMode === "CHEQUE") {
        const cheque = data.cheque;
        if (!cheque.chequePurpose.trim()) {
            ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["cheque", "chequePurpose"], message: "Purpose is required" });
        }
        if (!cheque.chequeFavouring.trim()) {
            ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["cheque", "chequeFavouring"], message: "Cheque in Favour of is required" });
        }
        if (!cheque.chequeNeededIn.trim()) {
            ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["cheque", "chequeNeededIn"], message: "Cheque Needed In is required" });
        }
        if (!cheque.chequeAccount.trim()) {
            ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["cheque", "chequeAccount"], message: "Account to be debited from is required" });
        }
        if (!cheque.chequeDeliveryMethod.trim()) {
            ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["cheque", "chequeDeliveryMethod"], message: "Cheque delivery method is required" });
        }
        if (cheque.chequeDeliveryMethod === "HANDOVER" && !cheque.chequeHandoverTo.trim()) {
            ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["cheque", "chequeHandoverTo"], message: "Cheque Handover to is required" });
        }
        if (cheque.chequeDeliveryMethod === "COURIER") {
            if (!cheque.chequeCourierName.trim()) {
                ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["cheque", "chequeCourierName"], message: "Courier name is required" });
            }
            if (!cheque.chequeCourierAddressLine1.trim()) {
                ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["cheque", "chequeCourierAddressLine1"], message: "Courier address is required" });
            }
            if (!cheque.chequeCourierState.trim()) {
                ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["cheque", "chequeCourierState"], message: "Courier state is required" });
            }
            if (!cheque.chequeCourierPincode.trim()) {
                ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["cheque", "chequeCourierPincode"], message: "Courier pincode is required" });
            }
        }
    }
    if (data.paymentAgainst === "po") {
        const hasPoSelection = !!data.selectedPoId;
        const hasPoFile = data.poFile && data.poFile.length > 0;
        if (!hasPoSelection && !hasPoFile) {
            ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["selectedPoId"], message: "Select a PO or upload a PO file" });
            ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["poFile"], message: "Upload a PO file or select a PO" });
        }
    }
    if (data.paymentAgainst === "vwo") {
        if (!data.selectedVwoId) {
            ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["selectedVwoId"], message: "Select a Work Order" });
        }
    }
    if (data.paymentAgainst === "imprest") {
        if (!data.remark?.trim()) {
            ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["remark"], message: "Remark is required for Imprest" });
        }
    }
});

export type PaymentRequestFormValues = z.infer<typeof paymentRequestFormSchema>;
