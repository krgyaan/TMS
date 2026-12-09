import { round2 } from "@/utils/money";

import { toFiniteAmount } from "./overviewDisplay";

/**
 * Sums financial values only when every input is a valid amount.
 *
 * Returns `null` when any input is missing or invalid so callers keep rendering
 * the existing "unavailable" marker instead of silently substituting zero.
 */
export function sumAvailableAmounts(values: readonly unknown[]): number | null {
    if (values.length === 0) return null;

    let total = 0;
    for (const value of values) {
        const numeric = toFiniteAmount(value);
        if (numeric === null) return null;
        total += numeric;
    }

    return round2(total);
}

/**
 * Project-level approved procurement total built from the two existing
 * GST-inclusive overview aggregates (`poRaised` + `woRaised`).
 *
 * The total is unavailable unless both aggregates are valid amounts.
 */
export function approvedProcurementTotal(
    poRaised: unknown,
    woRaised: unknown,
): number | null {
    return sumAvailableAmounts([poRaised, woRaised]);
}
