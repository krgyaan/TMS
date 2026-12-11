import { getHttpStatus, isBlockingOverviewError } from "./overviewDisplay";

/**
 * Why procurement creation (PO / VWO) must not be submitted right now.
 * `null` means the verified tender is available and submission is allowed.
 */
export type ProcurementCreationBlock =
    | "loading"
    | "unauthorized"
    | "notFound"
    | "error"
    | "missingTender"
    | null;

export interface ProcurementCreationState {
    isLoading: boolean;
    error: unknown;
    hasOverview: boolean;
    tenderId: unknown;
}

/**
 * Only a positive integer tender id that came from the authorized Overview
 * response may be used. Anything else (missing, zero, negative, NaN, string)
 * is rejected — there is no fallback identifier.
 */
export function resolveVerifiedTenderId(tenderId: unknown): number | null {
    if (typeof tenderId !== "number") return null;
    if (!Number.isInteger(tenderId) || tenderId <= 0) return null;
    return tenderId;
}

/**
 * Fail-closed decision for PO/VWO creation:
 * - authentication/authorization/not-found errors always block, even if a
 *   cached Overview payload is still present;
 * - a transient error may keep using already-loaded, authorized data;
 * - a missing/unverified tender always blocks.
 */
export function getProcurementCreationBlock(state: ProcurementCreationState): ProcurementCreationBlock {
    if (state.isLoading) return "loading";

    if (isBlockingOverviewError(state.error)) {
        return getHttpStatus(state.error) === 404 ? "notFound" : "unauthorized";
    }

    if (!state.hasOverview) return "error";

    if (resolveVerifiedTenderId(state.tenderId) === null) return "missingTender";

    return null;
}
