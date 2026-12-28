import {
    CURRENT_EVIDENCE_EXTRACTION_VERSION,
    isCurrentEvidenceExtractionVersion,
    markHistoricalExtractionUnverified,
} from './extraction-trust';

describe('historical extraction trust', () => {
    it('recognizes only results persisted under the current evidence version', () => {
        expect(isCurrentEvidenceExtractionVersion('1.1.0:abc')).toBe(false);
        expect(isCurrentEvidenceExtractionVersion('1.2.0:abc')).toBe(true);
        expect(isCurrentEvidenceExtractionVersion(CURRENT_EVIDENCE_EXTRACTION_VERSION)).toBe(true);
    });

    it('preserves historical values but removes the old verified claim when sources are unavailable', () => {
        const fields = markHistoricalExtractionUnverified({
            tenderValue: { value: 125000, confidence: 'high', evidence: { quote: 'Tender value Rs 1,25,000', verified: true, status: 'verified' } },
            metadata: { llm_status: 'ok' },
        });
        expect(fields.tenderValue.value).toBe(125000);
        expect(fields.tenderValue.trust_status).toBe('historical_unverified');
        expect(fields.tenderValue.evidence).toMatchObject({
            quote: 'Tender value Rs 1,25,000', candidate_value: 125000,
            verified: false, status: 'historical_unverified',
        });
        expect(fields.metadata).toEqual({ llm_status: 'ok' });
    });

    it('preserves a reviewed user value and labels it as user-reviewed, not document-verified', () => {
        const fields = markHistoricalExtractionUnverified({
            emdAmount: { value: 999, reviewed: true, evidence: { verified: true, status: 'verified' } },
        });
        expect(fields.emdAmount.value).toBe(999);
        expect(fields.emdAmount.reviewed).toBe(true);
        expect(fields.emdAmount.trust_status).toBe('user_reviewed_historical');
        expect(fields.emdAmount.evidence.verified).toBe(false);
    });
});
