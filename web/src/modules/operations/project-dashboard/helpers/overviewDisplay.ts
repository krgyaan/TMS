import { formatINR } from "@/hooks/useINRFormatter";

export const UNAVAILABLE_AMOUNT = "0";

/**
 * Converts an API numeric value (number or decimal string) to a finite number.
 * Empty/whitespace strings, null, undefined, non-finite numbers and non-numeric
 * values are treated as unavailable — never coerced to zero.
 */
export function toFiniteAmount(value: unknown): number | null {
    if (value === null || value === undefined) return null;

    if (typeof value === "string") {
        if (value.trim() === "") return null;
    } else if (typeof value !== "number") {
        return null;
    }

    const numeric = Number(value);
    return Number.isFinite(numeric) ? numeric : null;
}

/**
 * Formats a project financial value using the application's existing INR
 * convention. Explicit zero renders as zero currency; missing/invalid values
 * render as an em dash.
 */
export function formatProjectAmount(value: unknown): string {
    const numeric = toFiniteAmount(value);
    return numeric === null ? UNAVAILABLE_AMOUNT : formatINR(numeric);
}

/**
 * Extracts an HTTP status from an Axios-like error without assuming a shape.
 */
export function getHttpStatus(error: unknown): number | null {
    const status = (error as { response?: { status?: unknown } } | null)?.response
        ?.status;
    return typeof status === "number" && Number.isFinite(status)
        ? status
        : null;
}

/**
 * Authentication, authorization and project-not-found failures must not keep
 * showing cached project data. Other failures can fall back to cached data with
 * a stale-data warning.
 */
export function isBlockingOverviewError(error: unknown): boolean {
    const status = getHttpStatus(error);
    return status === 401 || status === 403 || status === 404;
}

export function isForbiddenError(error: unknown): boolean {
    return getHttpStatus(error) === 403;
}
