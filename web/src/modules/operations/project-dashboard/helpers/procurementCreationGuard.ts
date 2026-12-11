import { getHttpStatus, isBlockingOverviewError } from "./overviewDisplay";

/**
 * Why procurement creation (PO / VWO) must not be submitted right now.
 * `null` means the project context is available and submission is allowed.
 * A missing tender is NOT a block: orders may be created without a tender.
 */
export type ProcurementCreationBlock =
    | "loading"
    | "unauthorized"
    | "notFound"
    | "error"
    | null;

export interface ProcurementCreationState {
    isLoading: boolean;
    error: unknown;
    hasOverview: boolean;
}

/**
 * Returns the project's linked tender when it is a valid id, otherwise null.
 * Tenderless projects are supported: no fabricated or default id is used.
 */
export function getOptionalTenderId(tenderId: unknown): number | null {
    if (typeof tenderId !== "number") return null;
    if (!Number.isInteger(tenderId) || tenderId <= 0) return null;
    return tenderId;
}

/**
 * Fail-closed decision for PO/VWO creation:
 * - authentication/authorization/not-found errors always block, even if a
 *   cached Overview payload is still present;
 * - a transient error may keep using already-loaded, authorized data;
 * - a missing tender does not block, because tenderless orders are supported.
 */
export function getProcurementCreationBlock(state: ProcurementCreationState): ProcurementCreationBlock {
    if (state.isLoading) return "loading";

    if (isBlockingOverviewError(state.error)) {
        return getHttpStatus(state.error) === 404 ? "notFound" : "unauthorized";
    }

    if (!state.hasOverview) return "error";

    return null;
}
