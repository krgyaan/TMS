export interface VolksAiExtractionPayload {
    tenderId: number;
    pdfPath: string;
    mainTenderPath: string;
    atcPaths: string[];
    boqPath: string | null;
    supportingPaths?: string[];
    userId: number;
    force?: boolean;
    documentHash?: string;
    extractionVersion?: string;
    isNonCacheable?: boolean;
}

export interface PdfExtractionJobData {
    tenderId: number;
    pdfPath: string;
    mainTenderPath?: string;
    atcPaths?: string[];
    boqPath?: string | null;
    supportingPaths?: string[];
    userId: number;
    force?: boolean;
    documentHash?: string;
    extractionVersion?: string;
    isNonCacheable?: boolean;
}

export interface FieldSourceCitation {
    value: unknown;
    raw_value: string | null;
    /** null when no verified page is known -- never a guessed page. */
    page: number | null;
    snippet: string | null;
    confidence?: number;
    status?: string;
    located?: boolean;
    unlocated_reason?: 'no_source_record' | 'value_changed_after_extraction' | 'no_page_recorded' | null;
    document?: 'main_tender' | 'atc' | null;
}

export interface FieldSources {
    self_classified_atc: boolean;
    has_conflict: boolean;
    main_tender: FieldSourceCitation | null;
    atc: FieldSourceCitation | null;
    located?: boolean;
    unlocated?: FieldSourceCitation | null;
}

export interface ExtractionFieldFlag {
    code: string;
    message: string;
    rawValue: string | null;
}

export interface PdfExtractionFieldValue<T = unknown> {
    value: T;
    confidence: 'high' | 'medium' | 'low' | 'not_applicable' | string;
    source: string | null;
    sources?: FieldSources;
    flags?: ExtractionFieldFlag[];
    /** Additive trust metadata for historical/unverified extraction values. */
    trust_status?: 'historical_unverified' | 'user_reviewed_historical' | string;
    evidence?: {
        value?: unknown;
        candidate_value?: unknown;
        quote?: string;
        page?: number | null;
        document?: 'main' | 'atc' | null;
        document_hash?: string;
        verified?: boolean;
        status?: string;
        reason?: string;
        [key: string]: unknown;
    };
}

export type ExtractionOutcome =
    | 'FULL_SUCCESS'
    | 'PARTIAL_SUCCESS'
    | 'DETERMINISTIC_FALLBACK'
    | 'FAILED';

export interface DocumentExtractionStatus {
    filename: string;
    role: string;
    status: 'pending' | 'done' | 'failed';
    pages?: number;
    elapsed_ms?: number;
    reason?: string | null;
}

export interface PdfExtractionJobResult {
    extraction_version: string;
    fields: Record<string, PdfExtractionFieldValue>;
    missing_fields: string[];
    processing_time_ms: number;
    documents?: DocumentExtractionStatus[];
    partial?: boolean;
    skipped_stages?: string[];
    llm_usage?: Record<string, any>;
    llm_status?: string;
    extraction_outcome?: ExtractionOutcome;
    extraction_outcome_reason?: string | null;
    request_id?: string | null;
    llm_diagnostics?: {
        status?: string;
        error_code?: string | null;
        circuit_state?: string | null;
        llm_skipped?: boolean;
    };
    failed_categories?: string[];
    last_error?: {
        code?: string;
        status?: number | null;
        type?: string;
        message?: string;
        detail?: string;
        class?: string;
    } | null;
    self_classified_atc?: boolean;
    has_atc?: boolean;
    ambiguous_field_conflicts?: Record<string, any>;
    documentIdentityCheck?: DocumentIdentityCheck;
    policy_resolution?: Record<string, unknown>;
    resolution_history?: Record<string, any>;
    replay?: {
        available?: boolean;
        mode?: string;
        extraction_id?: string;
        policy_version?: string | null;
    };
}

/**
 * Main tender vs ATC self-stated identity (GeM bid number / tender number),
 * computed by VolksAI on every extraction. `match` is null when unverifiable.
 */
export interface DocumentIdentityCheck {
    mainDocumentNumber: string | null;
    atcDocumentNumber: string | null;
    match: boolean | null;
    status: 'match' | 'mismatch' | 'unverifiable' | 'no_atc' | 'same_document';
    basis: 'gem_bid_number' | 'tender_number' | null;
    mainNumbersFound: Record<string, number>;
    atcNumbersFound: Record<string, number>;
}


export type PdfExtractionJobState =
    | 'waiting'
    | 'active'
    | 'completed'
    | 'failed'
    | 'delayed'
    | 'unknown';

export interface PdfExtractionJobStatusResponse {
    jobId: string;
    state: PdfExtractionJobState;
    progress?: unknown;
    data?: PdfExtractionJobData;
    result?: PdfExtractionJobResult | null;
    failedReason?: string | null;
}
