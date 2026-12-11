import type { DbInstance } from "@/db";
import { sql } from "drizzle-orm";

export type PlannedGpSource = "approvedCostingSheet" | "woBasicDetails" | "unavailable";

export type PlannedGpFallbackReason = "multipleApprovedCostingDetails" | "noApprovedCostingDetails" | "noLinkedTender" | null;

export type PlannedGpUnavailableReason = "missingWoBasicDetails" | "ambiguousWoAssociation" | "missingWoMargin" | null;

export interface PlannedGpBreakdown {
    source: PlannedGpSource;
    amount: string | null;
    marginPercentage: string | null;
    revenueBase: string | null;
    approvedCostingDetailCount: number;
    fallbackReason: PlannedGpFallbackReason;
    unavailableReason: PlannedGpUnavailableReason;
}

export interface PlannedGpSelectionInput {
    hasLinkedTender: boolean;
    approvedCostingDetailCount: number;
    approvedCostingMargin: string | null;
    approvedCostingRevenue: string | null;
    woGrossMargin: string | null;
    woReceiptPreGst: string | null;
    woFallbackIssue: "missingWoBasicDetails" | "ambiguousWoAssociation" | null;
}

const DECIMAL_PATTERN = /^(-?)(\d+)(?:\.(\d+))?$/;

interface ParsedDecimal {
    negative: boolean;
    whole: bigint;
    fraction: string;
}

function parseDecimal(value: string): ParsedDecimal | null {
    const match = DECIMAL_PATTERN.exec(value.trim());
    if (!match) return null;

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

/** Half-up integer division by a power of ten, preserving sign. */
function divideByPowerOfTen(value: bigint, exponent: number): bigint {
    if (exponent <= 0) return value * 10n ** BigInt(-exponent);

    const divisor = 10n ** BigInt(exponent);
    const absolute = value < 0n ? -value : value;
    const quotient = absolute / divisor;
    const remainder = absolute % divisor;
    const rounded = remainder * 2n >= divisor ? quotient + 1n : quotient;

    return value < 0n ? -rounded : rounded;
}

function formatTwoDecimals(minorUnits: bigint): string {
    const negative = minorUnits < 0n;
    const absolute = negative ? -minorUnits : minorUnits;

    return `${negative ? "-" : ""}${absolute / 100n}.${(absolute % 100n).toString().padStart(2, "0")}`;
}

/**
 * Planned GP amount = revenue x margin% / 100.
 *
 * Uses exact integer arithmetic: the percentage keeps its full stored scale
 * (costing margins are numeric(8,4)); the result is rounded half-up to two
 * decimals. Zero revenue with a non-zero margin is inconsistent and returns
 * unavailable instead of a misleading zero profit.
 */
export function calculatePlannedGpAmount(revenue: string | null, marginPercentage: string | null): string | null {
    if (revenue === null || marginPercentage === null) return null;

    const revenueValue = parseDecimal(revenue);
    const marginValue = parseDecimal(marginPercentage);
    if (!revenueValue || !marginValue) return null;

    const revenueScale = revenueValue.fraction.length;
    const marginScale = marginValue.fraction.length;
    const revenueScaled = scaleTo(revenueValue, revenueScale);
    const marginScaled = scaleTo(marginValue, marginScale);

    if (revenueScaled === 0n) {
        return marginScaled === 0n ? "0.00" : null;
    }

    const paise = divideByPowerOfTen(revenueScaled * marginScaled, revenueScale + marginScale);

    return formatTwoDecimals(paise);
}

/**
 * Deterministic source selection. Exactly one approved costing detail uses the
 * approved costing margin; any other count uses the stored WO margin. Multiple
 * approved margins are never averaged or otherwise combined.
 */
export function buildPlannedGp(input: PlannedGpSelectionInput): PlannedGpBreakdown {
    const fallbackReason: PlannedGpFallbackReason = !input.hasLinkedTender
        ? "noLinkedTender"
        : input.approvedCostingDetailCount > 1
          ? "multipleApprovedCostingDetails"
          : "noApprovedCostingDetails";

    if (input.hasLinkedTender && input.approvedCostingDetailCount === 1) {
        const margin = input.approvedCostingMargin;
        const revenue = input.approvedCostingRevenue;

        return {
            source: "approvedCostingSheet",
            amount: calculatePlannedGpAmount(revenue, margin),
            marginPercentage: margin,
            revenueBase: revenue,
            approvedCostingDetailCount: 1,
            fallbackReason: null,
            unavailableReason: null,
        };
    }

    if (input.woFallbackIssue !== null) {
        return {
            source: "unavailable",
            amount: null,
            marginPercentage: null,
            revenueBase: null,
            approvedCostingDetailCount: input.approvedCostingDetailCount,
            fallbackReason,
            unavailableReason: input.woFallbackIssue,
        };
    }

    if (input.woGrossMargin === null) {
        return {
            source: "unavailable",
            amount: null,
            marginPercentage: null,
            revenueBase: null,
            approvedCostingDetailCount: input.approvedCostingDetailCount,
            fallbackReason,
            unavailableReason: "missingWoMargin",
        };
    }

    return {
        source: "woBasicDetails",
        amount: calculatePlannedGpAmount(input.woReceiptPreGst, input.woGrossMargin),
        marginPercentage: input.woGrossMargin,
        revenueBase: input.woReceiptPreGst,
        approvedCostingDetailCount: input.approvedCostingDetailCount,
        fallbackReason,
        unavailableReason: null,
    };
}

interface ApprovedCostingQueryRow {
    approved_count: number | string;
    only_margin: string | null;
    only_receipt: string | null;
}

interface WoCountRow {
    total: number | string;
}

export interface PlannedGpContext {
    projectTenderId: number | null;
    projectWoBasicDetailId: number | null;
    basicDetail: {
        id: number;
        tenderId: number | null;
        grossMargin: string | null;
        receiptPreGst: string | null;
    } | null;
}

/**
 * Planned GP lookup for the authorized Overview flow.
 *
 * Reuses the already-selected WO Basic Details record where possible and adds
 * at most two small queries: one aggregate over approved costing details for
 * the linked tender, and, only for legacy projects without a direct WO link,
 * one count used to distinguish a missing WO from unverifiable ownership.
 */
export async function getPlannedGp(db: DbInstance, context: PlannedGpContext): Promise<PlannedGpBreakdown> {
    const hasLinkedTender = context.projectTenderId !== null;

    let approvedCostingDetailCount = 0;
    let approvedCostingMargin: string | null = null;
    let approvedCostingRevenue: string | null = null;

    if (hasLinkedTender) {
        const result = await db.execute(sql`
            SELECT COUNT(*)::int AS approved_count,
                   (ARRAY_AGG(details.gross_margin ORDER BY details.id))[1] AS only_margin,
                   (ARRAY_AGG(details.receipt_price ORDER BY details.id))[1] AS only_receipt
            FROM tender_costing_sheets sheets
            INNER JOIN tender_costing_details details
                ON details.tender_costing_sheets_id = sheets.id
            WHERE sheets.tender_id = ${context.projectTenderId}
              AND details.status = 'Approved'
        `);

        const row = ((result.rows ?? []) as unknown as ApprovedCostingQueryRow[])[0];
        approvedCostingDetailCount = Number(row?.approved_count ?? 0);
        approvedCostingMargin = row?.only_margin ?? null;
        approvedCostingRevenue = row?.only_receipt ?? null;
    }

    const needsWoFallback = !hasLinkedTender || approvedCostingDetailCount !== 1;

    let woGrossMargin: string | null = null;
    let woReceiptPreGst: string | null = null;
    let woFallbackIssue: PlannedGpSelectionInput["woFallbackIssue"] = null;

    if (needsWoFallback) {
        const resolved = await resolveWoFallback(db, context);
        woGrossMargin = resolved.margin;
        woReceiptPreGst = resolved.revenue;
        woFallbackIssue = resolved.issue;
    }

    return buildPlannedGp({
        hasLinkedTender,
        approvedCostingDetailCount,
        approvedCostingMargin,
        approvedCostingRevenue,
        woGrossMargin,
        woReceiptPreGst,
        woFallbackIssue,
    });
}

async function resolveWoFallback(
    db: DbInstance,
    context: PlannedGpContext
): Promise<{
    margin: string | null;
    revenue: string | null;
    issue: "missingWoBasicDetails" | "ambiguousWoAssociation" | null;
}> {
    const { basicDetail } = context;

    if (context.projectWoBasicDetailId !== null) {
        if (!basicDetail || basicDetail.id !== context.projectWoBasicDetailId) {
            return { margin: null, revenue: null, issue: "missingWoBasicDetails" };
        }

        return { margin: basicDetail.grossMargin, revenue: basicDetail.receiptPreGst, issue: null };
    }

    if (context.projectTenderId !== null) {
        // A tender can be shared by several projects, so a tender-linked WO is
        // not proof that the WO belongs to this project. The count is only used
        // to distinguish "no WO at all" from "ownership cannot be established";
        // the WO margin is never borrowed without a direct project->WO link.
        const result = await db.execute(sql`
            SELECT COUNT(*)::int AS total
            FROM wo_basic_details
            WHERE tender_id = ${context.projectTenderId}
        `);
        const total = Number(((result.rows ?? []) as unknown as WoCountRow[])[0]?.total ?? 0);

        if (total === 0) {
            return { margin: null, revenue: null, issue: "missingWoBasicDetails" };
        }

        return { margin: null, revenue: null, issue: "ambiguousWoAssociation" };
    }

    return { margin: null, revenue: null, issue: "missingWoBasicDetails" };
}
