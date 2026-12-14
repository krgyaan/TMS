/**
 * Canonical financial categories for approved procurement.
 *
 * These keys are stable API identifiers. Display labels live in the frontend.
 * Mapping is exact after trimming and lower-casing; nothing is guessed or
 * fuzzy-matched. Anything else (including the legacy `GEM Charges` value and
 * the GeM budget row) becomes `uncategorised`.
 */
export const PROCUREMENT_CATEGORY_KEYS = ["supply", "service", "freight", "admin", "buybackSale", "uncategorised"] as const;

export type ProcurementCategoryKey = (typeof PROCUREMENT_CATEGORY_KEYS)[number];

const CATEGORY_BY_NORMALISED_VALUE: Record<string, ProcurementCategoryKey> = {
    supply: "supply",
    service: "service",
    freight: "freight",
    "admin/misc.": "admin",
    "admin/misc": "admin",
    "buyback/sale": "buybackSale",
    "buyback/sales": "buybackSale",
};

export function normaliseProcurementCategory(raw: string | null | undefined): ProcurementCategoryKey {
    if (raw == null) return "uncategorised";

    const normalised = raw.trim().toLowerCase();
    if (normalised === "") return "uncategorised";

    return CATEGORY_BY_NORMALISED_VALUE[normalised] ?? "uncategorised";
}

export interface ProcurementAmounts {
    preGst: string;
    gst: string;
    total: string;
}

export interface ProcurementCategoryAmounts extends ProcurementAmounts {
    approvedOrderCount: number;
}

export interface ApprovedProcurementBreakdown {
    byCategory: Record<ProcurementCategoryKey, ProcurementCategoryAmounts>;
    totals: ProcurementAmounts;
}

export interface ApprovedProcurementRow {
    category: string | null;
    preGst: string;
    gst: string;
    total: string;
    approvedOrderCount: number;
}

const DECIMAL_PATTERN = /^(-?)(\d+)(?:\.(\d+))?$/;

interface ParsedDecimal {
    negative: boolean;
    whole: bigint;
    fraction: string;
}

function parseDecimal(value: string): ParsedDecimal {
    const match = DECIMAL_PATTERN.exec(value.trim());
    if (!match) {
        throw new Error(`Invalid decimal amount: ${value}`);
    }

    return {
        negative: match[1] === "-",
        whole: BigInt(match[2]),
        fraction: match[3] ?? "",
    };
}

function scaleTo(value: ParsedDecimal, scale: number): bigint {
    const fraction = (value.fraction + "0".repeat(scale)).slice(0, scale);
    const scaled = value.whole * 10n ** BigInt(scale) + BigInt(fraction === "" ? "0" : fraction);

    return value.negative ? -scaled : scaled;
}

function roundHalfUp(value: bigint, fromScale: number, toScale: number): bigint {
    if (fromScale <= toScale) {
        return value * 10n ** BigInt(toScale - fromScale);
    }

    const divisor = 10n ** BigInt(fromScale - toScale);
    const absolute = value < 0n ? -value : value;
    const quotient = absolute / divisor;
    const remainder = absolute % divisor;
    const rounded = remainder * 2n >= divisor ? quotient + 1n : quotient;

    return value < 0n ? -rounded : rounded;
}

/**
 * Adds decimal money strings without going through JavaScript floating point.
 * Inputs come from PostgreSQL `numeric` aggregates; the result is always a
 * two-decimal string so the API contract stays stable.
 */
export function addDecimalAmounts(values: readonly string[]): string {
    if (values.length === 0) return "0.00";

    const parsed = values.map(parseDecimal);
    const scale = parsed.reduce((maximum, value) => Math.max(maximum, value.fraction.length), 2);

    let total = 0n;
    for (const value of parsed) {
        total += scaleTo(value, scale);
    }

    const minorUnits = roundHalfUp(total, scale, 2);
    const negative = minorUnits < 0n;
    const absolute = negative ? -minorUnits : minorUnits;

    return `${negative ? "-" : ""}${absolute / 100n}.${(absolute % 100n).toString().padStart(2, "0")}`;
}

function emptyCategoryAmounts(): ProcurementCategoryAmounts {
    return {
        preGst: "0.00",
        gst: "0.00",
        total: "0.00",
        approvedOrderCount: 0,
    };
}

/**
 * Groups raw per-order category rows into the canonical categories.
 * Every canonical key is always present so the client can render a stable
 * table; a recognised category with no orders is a valid zero aggregate.
 */
export function buildApprovedProcurementBreakdown(rows: readonly ApprovedProcurementRow[]): ApprovedProcurementBreakdown {
    const byCategory = PROCUREMENT_CATEGORY_KEYS.reduce(
        (accumulator, key) => {
            accumulator[key] = emptyCategoryAmounts();
            return accumulator;
        },
        {} as Record<ProcurementCategoryKey, ProcurementCategoryAmounts>
    );

    for (const row of rows) {
        const key = normaliseProcurementCategory(row.category);
        const current = byCategory[key];

        current.preGst = addDecimalAmounts([current.preGst, row.preGst]);
        current.gst = addDecimalAmounts([current.gst, row.gst]);
        current.total = addDecimalAmounts([current.total, row.total]);
        current.approvedOrderCount += row.approvedOrderCount;
    }

    const totals = PROCUREMENT_CATEGORY_KEYS.reduce(
        (accumulator, key) => {
            const category = byCategory[key];
            accumulator.preGst = addDecimalAmounts([accumulator.preGst, category.preGst]);
            accumulator.gst = addDecimalAmounts([accumulator.gst, category.gst]);
            accumulator.total = addDecimalAmounts([accumulator.total, category.total]);
            return accumulator;
        },
        { preGst: "0.00", gst: "0.00", total: "0.00" }
    );

    return { byCategory, totals };
}
