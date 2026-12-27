export interface ChecklistListFilters {
    page?: number;
    limit?: number;
    sortBy?: string;
    sortOrder?: "asc" | "desc";
    search?: string;
    year?: number;
    month?: number;
    fromDate?: string;
    toDate?: string;
    tdsSection?: string;
}

/**
 * Builds inclusive [start, endExclusive) bounds for an explicit YYYY-MM-DD
 * date range. Returns null unless both dates are valid and fromDate <= toDate.
 */
export function buildExplicitDateRange(
    fromDate?: string,
    toDate?: string
): { start: string; endExclusive: string } | null {
    if (!fromDate || !toDate) return null;

    const parseDateOnly = (value: string): Date | null => {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
        const [year, month, day] = value.split("-").map(Number);
        const date = new Date(Date.UTC(year, month - 1, day));
        if (
            date.getUTCFullYear() !== year ||
            date.getUTCMonth() !== month - 1 ||
            date.getUTCDate() !== day
        ) {
            return null;
        }
        return date;
    };

    const start = parseDateOnly(fromDate);
    const end = parseDateOnly(toDate);
    if (!start || !end || start.getTime() > end.getTime()) return null;

    const endExclusive = new Date(end.getTime());
    endExclusive.setUTCDate(endExclusive.getUTCDate() + 1);

    return {
        start: fromDate,
        endExclusive: endExclusive.toISOString().slice(0, 10),
    };
}

/**
 * Build [start, end) date bounds for a year (and optional month).
 * Returns null when no valid year is provided. An out-of-range month is
 * ignored (the whole year is used) so bad query params cannot produce
 * invalid dates.
 */
export function buildDateRange(year?: number, month?: number): { start: string; end: string } | null {
    if (!year || !Number.isInteger(year) || year < 1900 || year > 3000) return null;
    const pad = (n: number) => String(n).padStart(2, "0");
    const validMonth = month != null && Number.isInteger(month) && month >= 1 && month <= 12 ? month : undefined;
    if (validMonth) {
        const nextMonth = validMonth === 12 ? 1 : validMonth + 1;
        const nextYear = validMonth === 12 ? year + 1 : year;
        return {
            start: `${year}-${pad(validMonth)}-01`,
            end: `${nextYear}-${pad(nextMonth)}-01`,
        };
    }
    return {
        start: `${year}-01-01`,
        end: `${year + 1}-01-01`,
    };
}