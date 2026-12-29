import { BadRequestException } from "@nestjs/common";

/**
 * Fixed-expense categories whose Maker Done confirmation must capture the full
 * invoice breakdown (Basic, GST, TDS, Total + invoice upload) instead of just
 * an amount. Matched case-insensitively against fixed_expenses.type.
 */
export const MAKER_DONE_BREAKDOWN_TYPES = ["communication", "loan", "professional", "rent"] as const;

export function isMakerDoneBreakdownType(type?: string | null): boolean {
    if (!type) return false;
    return (MAKER_DONE_BREAKDOWN_TYPES as readonly string[]).includes(type.trim().toLowerCase());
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

const FIELDS: Array<{ key: keyof MakerDoneBreakdown; label: string }> = [
    { key: "basicAmount", label: "Basic Amount" },
    { key: "gstPercentage", label: "GST %" },
    { key: "gstAmount", label: "GST Amount" },
    { key: "tdsPercentage", label: "TDS %" },
    { key: "tdsAmount", label: "TDS Amount" },
    { key: "totalAmount", label: "Total" },
];

/** Validate and normalise the breakdown supplied on Maker Done. */
export function parseMakerDoneBreakdown(body: MakerDoneBreakdownInput): MakerDoneBreakdown {
    const result = {} as MakerDoneBreakdown;

    for (const { key, label } of FIELDS) {
        const raw = body[key];
        if (raw === undefined || raw === null || String(raw).trim() === "") {
            throw new BadRequestException(`${label} is required`);
        }
        const value = Number(raw);
        if (!Number.isFinite(value) || value < 0) {
            throw new BadRequestException(`${label} must be a non-negative number`);
        }
        result[key] = value.toFixed(2);
    }

    return result;
}
