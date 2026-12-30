import { BadRequestException } from "@nestjs/common";

/**
 * Fixed-expense categories whose Maker Done confirmation must capture the full
 * invoice breakdown (Basic, GST, TDS, Total + invoice upload) instead of just
 * an amount. Matched case-insensitively against fixed_expenses.type.
 */
export const MAKER_DONE_BREAKDOWN_TYPES = ["communication", "loan", "professional", "rent"] as const;

/** EMI fixed expenses capture Principal, Interest and TDS on Maker Done. */
export const EMI_BREAKDOWN_TYPE = "emi";

export type MakerDoneBreakdownKind = "invoice" | "emi";

export function getMakerDoneBreakdownKind(type?: string | null): MakerDoneBreakdownKind | null {
    if (!type) return null;
    const normalized = type.trim().toLowerCase();
    if (normalized === EMI_BREAKDOWN_TYPE) return "emi";
    if ((MAKER_DONE_BREAKDOWN_TYPES as readonly string[]).includes(normalized)) return "invoice";
    return null;
}

/** Communication / Loan / Professional / Rent invoice-breakdown categories. */
export function isMakerDoneBreakdownType(type?: string | null): boolean {
    return getMakerDoneBreakdownKind(type) === "invoice";
}

export function isEmiMakerDoneBreakdownType(type?: string | null): boolean {
    return getMakerDoneBreakdownKind(type) === "emi";
}

/** Loan captures the breakdown but does not require an invoice upload. */
export function isLoanMakerDoneBreakdownType(type?: string | null): boolean {
    return type?.trim().toLowerCase() === "loan";
}

/** Whether Maker Done must have at least one invoice file uploaded. */
export function isMakerDoneInvoiceRequired(type?: string | null): boolean {
    return getMakerDoneBreakdownKind(type) === "invoice" && !isLoanMakerDoneBreakdownType(type);
}

export function hasMakerDoneBreakdown(type?: string | null): boolean {
    return getMakerDoneBreakdownKind(type) != null;
}

export interface MakerDoneBreakdownInput {
    basicAmount?: number | string | null;
    gstPercentage?: number | string | null;
    gstAmount?: number | string | null;
    tdsPercentage?: number | string | null;
    tdsAmount?: number | string | null;
    totalAmount?: number | string | null;
}

export interface MakerDoneBreakdown {
    basicAmount: string;
    gstPercentage: string;
    gstAmount: string;
    tdsPercentage: string;
    tdsAmount: string;
    totalAmount: string;
}

export interface EmiMakerDoneBreakdownInput {
    principalAmount?: number | string | null;
    interestAmount?: number | string | null;
    tdsPercentage?: number | string | null;
    tdsAmount?: number | string | null;
    totalAmount?: number | string | null;
}

export interface EmiMakerDoneBreakdown {
    principalAmount: string;
    interestAmount: string;
    tdsPercentage: string;
    tdsAmount: string;
    totalAmount: string;
}

const FIELDS: Array<{ key: keyof MakerDoneBreakdown; label: string }> = [
    { key: "basicAmount", label: "Basic Amount" },
    { key: "gstPercentage", label: "GST %" },
    { key: "gstAmount", label: "GST Amount" },
    { key: "tdsPercentage", label: "TDS %" },
    { key: "tdsAmount", label: "TDS Amount" },
    { key: "totalAmount", label: "Total" },
];

const toCents = (value: number): number => Math.round((value + Number.EPSILON) * 100);

function requireNonNegativeNumber(raw: number | string | null | undefined, label: string): number {
    if (raw === undefined || raw === null || String(raw).trim() === "") {
        throw new BadRequestException(`${label} is required`);
    }
    const value = Number(raw);
    if (!Number.isFinite(value) || value < 0) {
        throw new BadRequestException(`${label} must be a non-negative number`);
    }
    return value;
}

/** Validate and normalise the breakdown supplied on Maker Done. */
export function parseMakerDoneBreakdown(body: MakerDoneBreakdownInput): MakerDoneBreakdown {
    const result = {} as MakerDoneBreakdown;

    for (const { key, label } of FIELDS) {
        const raw = body[key];
        const value = requireNonNegativeNumber(raw, label);
        result[key] = value.toFixed(2);
    }

    return result;
}

/**
 * Validate EMI Maker Done values. TDS is always calculated on the Interest
 * amount, and Total is Principal + Interest - TDS (at cent precision).
 */
export function parseEmiMakerDoneBreakdown(body: EmiMakerDoneBreakdownInput): EmiMakerDoneBreakdown {
    const principal = requireNonNegativeNumber(body.principalAmount, "Principal");
    const interest = requireNonNegativeNumber(body.interestAmount, "Interest");
    const tdsPercentage = requireNonNegativeNumber(body.tdsPercentage, "TDS %");
    const tdsAmount = requireNonNegativeNumber(body.tdsAmount, "TDS Amount");
    const totalAmount = requireNonNegativeNumber(body.totalAmount, "Total");

    const principalCents = toCents(principal);
    const interestCents = toCents(interest);
    const expectedTdsCents = Math.round((interestCents * tdsPercentage) / 100);
    if (toCents(tdsAmount) !== expectedTdsCents) {
        throw new BadRequestException("TDS amount must be calculated from the interest amount");
    }

    const expectedTotalCents = principalCents + interestCents - expectedTdsCents;
    if (expectedTotalCents < 0) {
        throw new BadRequestException("Total cannot be negative");
    }
    if (toCents(totalAmount) !== expectedTotalCents) {
        throw new BadRequestException("Total must equal Principal + Interest - TDS Amount");
    }

    return {
        principalAmount: (principalCents / 100).toFixed(2),
        interestAmount: (interestCents / 100).toFixed(2),
        tdsPercentage: tdsPercentage.toFixed(2),
        tdsAmount: (expectedTdsCents / 100).toFixed(2),
        totalAmount: (expectedTotalCents / 100).toFixed(2),
    };
}
