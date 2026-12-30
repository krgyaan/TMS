export const CURRENT_EVIDENCE_EXTRACTION_VERSION = '1.2.0';

export function isCurrentEvidenceExtractionVersion(version: unknown): boolean {
    return typeof version === 'string' &&
        (version === CURRENT_EVIDENCE_EXTRACTION_VERSION || version.startsWith(`${CURRENT_EVIDENCE_EXTRACTION_VERSION}:`));
}

/** Preserve historical values while removing any implication that old evidence is current. */
export function markHistoricalExtractionUnverified(fields: unknown): Record<string, any> {
    if (!fields || typeof fields !== 'object' || Array.isArray(fields)) return {};
    const result: Record<string, any> = { ...(fields as Record<string, any>) };
    for (const [key, field] of Object.entries(result)) {
        if (key === 'metadata' || key === 'biddingRequirementsAnalysis' || !field || typeof field !== 'object' || Array.isArray(field)) continue;
        if (!Object.prototype.hasOwnProperty.call(field, 'value') || field.value === null || field.value === undefined) continue;

        const evidence = field.evidence && typeof field.evidence === 'object' ? field.evidence : {};
        result[key] = {
            ...field,
            trust_status: field.reviewed === true ? 'user_reviewed_historical' : 'historical_unverified',
            evidence: {
                ...evidence,
                candidate_value: evidence.candidate_value ?? field.value,
                verified: false,
                status: 'historical_unverified',
                reason: 'source_unavailable_for_current_revalidation',
            },
        };
    }
    return result;
}
