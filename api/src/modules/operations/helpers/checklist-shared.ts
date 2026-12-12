export interface ChecklistListFilters {
    page?: number;
    limit?: number;
    sortBy?: string;
    sortOrder?: "asc" | "desc";
    search?: string;
    year?: number;
    month?: number;
    tdsSection?: string;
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
