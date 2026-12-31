import { Inject, Injectable, OnModuleInit, Optional, forwardRef } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Job, Worker } from 'bullmq';
import { WINSTON_MODULE_PROVIDER } from 'nest-winston';
import { Logger } from 'winston';
import * as path from 'path';
import * as fs from 'fs';
import type { DbInstance } from '@db';
import { DRIZZLE } from '@db/database.module';
import { tenderExtractions } from '@db/schemas/tendering';
import { eq } from 'drizzle-orm';
import { FileUploadService } from '@/modules/file-upload/file-upload.service';
import { ClaudeUsageService } from '@/modules/master/claude-usage/claude-usage.service';
import { startHeartbeat } from '@/infra/queue/worker-heartbeat';
import { ExtractionOutcome, PdfExtractionJobData, PdfExtractionJobResult } from './types/pdf-extraction.types';
import { extractionFieldsUpsertValue } from './extraction-fields-merge';
import { isCurrentEvidenceExtractionVersion } from './extraction-trust';
import { BiddingRequirementsService } from '@/modules/tendering/checklists/bidding-requirements.service';

@Injectable()
export class PdfExtractionProcessor implements OnModuleInit {
    private worker: Worker<PdfExtractionJobData, PdfExtractionJobResult>;

    constructor(
        private readonly configService: ConfigService,
        private readonly fileUploadService: FileUploadService,
        private readonly claudeUsageService: ClaudeUsageService,
        @Inject(WINSTON_MODULE_PROVIDER)
        private readonly logger: Logger,
        @Optional()
        @Inject(DRIZZLE)
        private readonly db?: DbInstance,
        @Optional()
        @Inject(forwardRef(() => BiddingRequirementsService))
        private readonly biddingRequirementsService?: BiddingRequirementsService,
    ) {}


    onModuleInit() {
        const host = this.configService.get<string>('redis.host') || '127.0.0.1';
        const port = this.configService.get<number>('redis.port') || 6379;

        const serviceUrl =
            this.configService.get<string>('volksAi.serviceUrl') ||
            this.configService.get<string>('volksAi.VOLKS_AI_SERVICE_URL') ||
            'http://localhost:8001';

        const timeoutMs =
            this.configService.get<number>('volksAi.timeoutMs') ||
            this.configService.get<number>('volksAi.VOLKS_AI_TIMEOUT_MS') ||
            120000;

        const asyncMaxWaitMs =
            this.configService.get<number>('volksAi.asyncMaxWaitMs') ||
            Number(process.env.VOLKSAI_ASYNC_MAX_WAIT_MS) ||
            15 * 60 * 1000;

        startHeartbeat({
            key: 'worker:pdf-extraction',
            host,
            port,
            queue: 'pdf-extraction-queue',
        });

        this.worker = new Worker<PdfExtractionJobData, PdfExtractionJobResult>(
            'pdf-extraction-queue',
            async (job: Job<PdfExtractionJobData, PdfExtractionJobResult>) => {
                return this.processJob(job, serviceUrl, timeoutMs, asyncMaxWaitMs);
            },
            {
                connection: { host, port },
                concurrency: 2,
                lockDuration: 180000, // 3 minutes lock; BullMQ auto-renews while async handler runs
                stalledInterval: 60000,
                maxStalledCount: 1, // Avoid double-running long extractions after stall detection
            },
        );

        this.worker.on('failed', (job, err) => {
            this.logger.error('[PdfExtractionProcessor] Job failed', {
                jobId: job?.id,
                tenderId: job?.data?.tenderId,
                error: err.message,
                attemptsMade: job?.attemptsMade,
            });
        });

        this.worker.on('error', (err) => {
            this.logger.warn('[PdfExtractionProcessor] Redis worker error', {
                error: err?.message || String(err),
            });
        });

        this.logger.info(
            `[PdfExtractionProcessor] Worker initialized for 'pdf-extraction-queue' (target: ${serviceUrl}, timeout: ${timeoutMs}ms)`,
        );
    }

    /**
     * Executes the extraction workflow for a single job:
     * 1. Resolves PDF file path using FileUploadService.
     * 2. Reads PDF bytes and constructs multipart/form-data.
     * 3. Dispatches POST /extract to the VolksAI FastAPI service with timeout.
     * 4. Returns extraction result without writing to the database.
     */
    async processJob(
        job: Job<PdfExtractionJobData, PdfExtractionJobResult>,
        serviceUrl: string,
        timeoutMs: number,
        asyncMaxWaitMs?: number,
    ): Promise<PdfExtractionJobResult> {
        const { tenderId, pdfPath, mainTenderPath, atcPaths, boqPath, supportingPaths, userId } = job.data;
        const primaryPdf = mainTenderPath || pdfPath;

        this.logger.info(`[AutoExtract] Extraction started for tender ${tenderId}`, {
            event_type: 'autoextract_save',
            action: 'extraction_started',
            jobId: job.id,
            tenderId,
            primaryPdf,
            atcCount: atcPaths?.length || 0,
            hasBoq: Boolean(boqPath),
            userId,
        });

        // Resolve absolute path from existing file storage
        const resolvedPath = this.resolvePdfPath(primaryPdf);
        if (!fs.existsSync(resolvedPath)) {
            const errorMsg = `PDF file not found at path: '${primaryPdf}' (resolved to '${resolvedPath}')`;
            this.logger.error(`[PdfExtractionProcessor] ${errorMsg}`);
            throw new Error(errorMsg);
        }

        const fileStats = await fs.promises.stat(resolvedPath);
        this.logger.info(
            `[PdfExtractionProcessor] Reading PDF '${path.basename(resolvedPath)}' (${fileStats.size} bytes)`,
            { tenderId, resolvedPath, sizeBytes: fileStats.size },
        );

        const fileBuffer = await fs.promises.readFile(resolvedPath);
        const fileName = path.basename(resolvedPath);
        const blob = new Blob([fileBuffer], { type: 'application/pdf' });

        const formData = new FormData();
        formData.append('pdf_file', blob, fileName);

        // Attach ATC files if provided
        if (atcPaths && Array.isArray(atcPaths)) {
            for (const atcPath of atcPaths) {
                try {
                    const resolvedAtc = this.resolvePdfPath(atcPath);
                    if (fs.existsSync(resolvedAtc)) {
                        const atcBuffer = await fs.promises.readFile(resolvedAtc);
                        const atcBlob = new Blob([atcBuffer], { type: 'application/pdf' });
                        formData.append('atc_files', atcBlob, path.basename(resolvedAtc));
                    }
                } catch (atcErr) {
                    this.logger.warn(`[PdfExtractionProcessor] Could not load ATC file '${atcPath}': ${(atcErr as Error).message}`);
                }
            }
        }

        // Attach BOQ file if provided
        if (boqPath) {
            try {
                const resolvedBoq = this.resolvePdfPath(boqPath);
                if (fs.existsSync(resolvedBoq)) {
                    const boqBuffer = await fs.promises.readFile(resolvedBoq);
                    const boqBlob = new Blob([boqBuffer], { type: 'application/pdf' });
                    formData.append('boq_file', boqBlob, path.basename(resolvedBoq));
                }
            } catch (boqErr) {
                this.logger.warn(`[PdfExtractionProcessor] Could not load BOQ file '${boqPath}': ${(boqErr as Error).message}`);
            }
        }

        for (const supportingPath of supportingPaths || []) {
            try {
                const resolvedSupporting = this.resolvePdfPath(supportingPath);
                if (fs.existsSync(resolvedSupporting) && resolvedSupporting.toLowerCase().endsWith('.pdf')) {
                    const supportingBuffer = await fs.promises.readFile(resolvedSupporting);
                    formData.append('supporting_files', new Blob([supportingBuffer], { type: 'application/pdf' }), path.basename(resolvedSupporting));
                }
            } catch (supportingErr) {
                this.logger.warn(`[PdfExtractionProcessor] Could not load supporting PDF '${supportingPath}': ${(supportingErr as Error).message}`);
            }
        }

        if (userId) {
            formData.append('user_id', String(userId));
        }

        const baseUrl = serviceUrl.replace(/\/+$/, '');
        const jobsEndpoint = `${baseUrl}/extract/jobs`;
        const legacyEndpoint = `${baseUrl}/extract`;
        const correlationId = String(job.id || `extract-tender-${tenderId}`);
        const maxWaitMs =
            asyncMaxWaitMs ??
            (Number(process.env.VOLKSAI_ASYNC_MAX_WAIT_MS) || 15 * 60 * 1000);
        const deadline = Date.now() + maxWaitMs;
        const sleep = (ms: number): Promise<void> => new Promise<void>((resolve) => setTimeout(resolve, ms));

        this.logger.info(`[PdfExtractionProcessor] Submitting async extraction job to ${jobsEndpoint} (maxWaitMs=${maxWaitMs}ms)...`, {
            tenderId,
            jobId: correlationId,
            requestId: correlationId,
            endpoint: jobsEndpoint,
            maxWaitMs,
        });

        const extractionResult = await this.dispatchExtractionWithAsyncPolling({
            job,
            jobsEndpoint,
            legacyEndpoint,
            formData,
            correlationId,
            tenderId,
            timeoutMs,
            deadline,
            maxWaitMs,
            sleep,
        });
        const persistedExtractionVersion = isCurrentEvidenceExtractionVersion(extractionResult.extraction_version)
            ? (job.data as any)?.extractionVersion || extractionResult.extraction_version
            : extractionResult.extraction_version || 'legacy-unverified';

        const fieldCount = Object.keys(extractionResult.fields || {}).length;
        const missingCount = (extractionResult.missing_fields || []).length;
        const resolvedOutcome = this.resolveExtractionOutcome(extractionResult);
        const failedCats = extractionResult.failed_categories ?? (extractionResult.fields as any)?.metadata?.failed_categories ?? [];
        const errorCode =
            extractionResult.llm_diagnostics?.error_code ??
            extractionResult.last_error?.code ??
            null;
        const circuitState = extractionResult.llm_diagnostics?.circuit_state ?? null;
        const responseRequestId = extractionResult.request_id || correlationId;
        const effectiveLogFn = resolvedOutcome.outcome === 'FULL_SUCCESS'
            ? this.logger.info.bind(this.logger)
            : this.logger.warn.bind(this.logger);

        effectiveLogFn(
            `[AutoExtract] Extraction result received for tender ${tenderId}: outcome=${resolvedOutcome.outcome} (${resolvedOutcome.reason}), llm_status=${extractionResult.llm_status ?? 'unknown'}, ${fieldCount} fields resolved, ${missingCount} missing, ${failedCats.length} failed categories, ${extractionResult.processing_time_ms}ms server time`,
            {
                event_type: 'autoextract_save',
                action: 'extraction_result_received',
                tenderId,
                jobId: job.id,
                requestId: responseRequestId,
                extractionOutcome: resolvedOutcome.outcome,
                outcomeReason: resolvedOutcome.reason,
                llmStatus: extractionResult.llm_status ?? null,
                errorCode,
                circuitState,
                failedCategories: failedCats,
                failedCategoriesCount: failedCats.length,
                hasAtc: Boolean(extractionResult.has_atc),
                selfClassifiedAtc: Boolean(extractionResult.self_classified_atc),
                fieldsCount: fieldCount,
                missingCount,
                processingTimeMs: extractionResult.processing_time_ms,
            },
        );

        // Record Claude API token usage & per-stage metrics into claude_token_usage & sliding window TPM
        if (extractionResult.llm_usage) {
            try {
                await this.claudeUsageService.recordUsage({
                    userId,
                    tenderId,
                    jobId: job.id,
                    durationMs: extractionResult.processing_time_ms,
                    usage: extractionResult.llm_usage,
                });
            } catch (usageErr: unknown) {
                const fallbackUsagePayload = {
                    tag: 'CLAUDE_USAGE_FALLBACK_RECOVERY',
                    tenderId,
                    jobId: job.id,
                    userId: userId || null,
                    failureTimestamp: new Date().toISOString(),
                    error: (usageErr as Error).message,
                    llm_usage: extractionResult.llm_usage,
                };
                this.logger.error(
                    `[CLAUDE_USAGE_FALLBACK_RECOVERY] Failed to record Claude usage for job ${job.id}: ${JSON.stringify(fallbackUsagePayload)}`,
                    {
                        event_type: 'claude_usage_save',
                        action: 'processor_usage_failure_fallback_logged',
                        tenderId,
                        jobId: job.id,
                        error: (usageErr as Error).message,
                        stack: (usageErr as Error).stack,
                        fallbackUsagePayload,
                    },
                );
            }
        }

        // Durable Database Persistence: Save extraction result to tender_extractions table (if db is provided)
        if (this.db) {
            let existingMetadata: any = null;
            const callerLlmStatus = extractionResult.llm_status ?? (extractionResult.fields as any)?.metadata?.llm_status;
            const callerFailedCats = extractionResult.failed_categories ?? (extractionResult.fields as any)?.metadata?.failed_categories;

            if (callerLlmStatus === undefined || callerFailedCats === undefined || extractionResult.policy_resolution) {
                try {
                    const [storedRow] = await this.db
                        .select({ fields: tenderExtractions.fields })
                        .from(tenderExtractions)
                        .where(eq(tenderExtractions.tenderId, tenderId))
                        .limit(1);
                    if (storedRow && storedRow.fields && typeof storedRow.fields === 'object') {
                        existingMetadata = (storedRow.fields as any)?.metadata;
                    }
                } catch {
                    // Ignore DB read error on missing table or initial write
                }
            }

            const effectiveLlmStatus =
                callerLlmStatus !== undefined
                    ? callerLlmStatus
                    : existingMetadata?.llm_status !== undefined
                    ? existingMetadata.llm_status
                    : null; // NEVER default to "ok"

            const effectiveFailedCategories =
                callerFailedCats !== undefined
                    ? callerFailedCats
                    : existingMetadata?.failed_categories !== undefined
                    ? existingMetadata.failed_categories
                    : [];

            const fieldsToPersist: Record<string, any> = {};
            for (const [key, fieldVal] of Object.entries(extractionResult.fields || {})) {
                if (key === 'metadata' || key === 'biddingRequirementsAnalysis') {
                    fieldsToPersist[key] = fieldVal;
                } else if (fieldVal && typeof fieldVal === 'object') {
                    fieldsToPersist[key] = {
                        ...(fieldVal as any),
                        reviewed: false,
                    };
                } else {
                    fieldsToPersist[key] = fieldVal;
                }
            }
            const callerLastError =
                extractionResult.last_error ??
                (extractionResult.fields as any)?.metadata?.last_error;
            const effectiveLastError =
                callerLastError !== undefined
                    ? callerLastError
                    : existingMetadata?.last_error !== undefined
                    ? existingMetadata.last_error
                    : null;

            const policyResolution = extractionResult.policy_resolution;
            const policyEntries = policyResolution
                ? Object.values(policyResolution as Record<string, any>)
                    .filter((entry) => entry && typeof entry === 'object' && typeof entry.policy_version === 'string')
                : [];
            const existingPolicyHistory = Array.isArray(existingMetadata?.policy_history)
                ? existingMetadata.policy_history
                : [];
            const incomingResolutionHistory = extractionResult.resolution_history;
            const seenPolicyVersions = new Set(existingPolicyHistory.map((entry: any) => `${entry?.policy_version}:${entry?.policy_hash}`));
            const policyHistory = [...existingPolicyHistory];
            for (const entry of policyEntries) {
                const versionKey = `${entry.policy_version}:${entry.policy_hash}`;
                if (!seenPolicyVersions.has(versionKey)) {
                    policyHistory.push({
                        policy_version: entry.policy_version,
                        policy_hash: entry.policy_hash,
                        first_seen_at: new Date().toISOString(),
                        ...(incomingResolutionHistory?.policy_snapshot ? { policy_snapshot: incomingResolutionHistory.policy_snapshot } : {}),
                    });
                    seenPolicyVersions.add(versionKey);
                }
            }
            const existingPolicyAudit = Array.isArray(existingMetadata?.policy_audit)
                ? existingMetadata.policy_audit
                : [];
            const resolutionFields = incomingResolutionHistory?.fields && typeof incomingResolutionHistory.fields === 'object'
                ? Object.values(incomingResolutionHistory.fields as Record<string, any>)
                : [];
            const policyAudit = policyResolution
                ? [...existingPolicyAudit, {
                    request_id: responseRequestId,
                    extraction_id: incomingResolutionHistory?.extraction_id ?? responseRequestId,
                    extraction_version: extractionResult.extraction_version ?? null,
                    recorded_at: new Date().toISOString(),
                    resolution_ids: resolutionFields.map((entry: any) => entry?.resolution_id).filter(Boolean),
                    policy_versions: [...new Set(policyEntries.map((entry: any) => `${entry.policy_version}:${entry.policy_hash}`))],
                    outcome_counts: policyEntries.reduce((counts: Record<string, number>, entry: any) => {
                        const outcome = String(entry.outcome ?? 'unknown');
                        counts[outcome] = (counts[outcome] ?? 0) + 1;
                        return counts;
                    }, {}),
                }].slice(-10)
                : existingPolicyAudit;
            const existingResolutionHistory = existingMetadata?.resolution_history;
            const priorExtractions = Array.isArray(existingResolutionHistory?.extractions)
                ? existingResolutionHistory.extractions
                : existingResolutionHistory && typeof existingResolutionHistory === 'object'
                ? [existingResolutionHistory]
                : [];
            let resolutionHistory = existingResolutionHistory;
            if (incomingResolutionHistory && typeof incomingResolutionHistory === 'object') {
                const incomingId = incomingResolutionHistory.extraction_id;
                const alreadyStored = priorExtractions.some((entry: any) => entry?.extraction_id === incomingId);
                resolutionHistory = {
                    schema_version: incomingResolutionHistory.schema_version ?? 1,
                    latest_extraction_id: alreadyStored ? existingResolutionHistory?.latest_extraction_id ?? incomingId : incomingId,
                    extractions: alreadyStored ? priorExtractions : [...priorExtractions, incomingResolutionHistory],
                };
            }

            const existingDocuments = Array.isArray(extractionResult.documents) ? extractionResult.documents : [];
            fieldsToPersist.metadata = {
                llm_status: effectiveLlmStatus,
                failed_categories: effectiveFailedCategories,
                extraction_outcome: resolvedOutcome.outcome,
                extraction_outcome_reason: resolvedOutcome.reason,
                ...(existingDocuments.length > 0 ? { documents: existingDocuments } : {}),
                ...(extractionResult.partial ? { partial: true, skipped_stages: extractionResult.skipped_stages || [] } : {}),
                ...(policyResolution ? { policy_resolution: policyResolution, policy_history: policyHistory, policy_audit: policyAudit } : {}),
                ...(resolutionHistory ? { resolution_history: resolutionHistory } : {}),
                ...(effectiveLastError !== null && effectiveLastError !== undefined ? { last_error: effectiveLastError } : {}),
                ...(errorCode ? { error_code: errorCode } : {}),
                ...(circuitState ? { circuit_state: circuitState } : {}),
                request_id: responseRequestId,
            };
            extractionResult.fields = fieldsToPersist as any;
            const totalPersistFieldCount = Object.keys(fieldsToPersist).length;

            try {
                this.logger.info(`[AutoExtract] Sending save request to persist extraction in single transaction for tender ${tenderId}`, {
                    event_type: 'autoextract_save',
                    action: 'save_request_sent',
                    tenderId,
                    fieldsCount: totalPersistFieldCount,
                });

                const runner = this.db.transaction ? this.db.transaction.bind(this.db) : async (fn: any) => fn(this.db);
                await runner(async (tx: any) => {
                    await tx
                        .insert(tenderExtractions)
                        .values({
                            tenderId,
                            fields: fieldsToPersist,
                            missingFields: extractionResult.missing_fields,
                            extractionVersion: persistedExtractionVersion,
                            processingTimeMs: extractionResult.processing_time_ms,
                            userId: userId || null,
                            updatedAt: new Date(),
                        })
                        .onConflictDoUpdate({
                            target: tenderExtractions.tenderId,
                            set: {
                                // Replace the extraction data but keep other features' cached keys
                                // (the bidding-requirements analysis) instead of wiping them.
                                fields: extractionFieldsUpsertValue(fieldsToPersist),
                                missingFields: extractionResult.missing_fields,
                                extractionVersion: persistedExtractionVersion,
                                processingTimeMs: extractionResult.processing_time_ms,
                                userId: userId || null,
                                updatedAt: new Date(),
                            },
                        });
                });

                this.logger.info(`[AutoExtract] Extraction result saved successfully for tender ${tenderId}`, {
                    event_type: 'autoextract_save',
                    action: 'save_success',
                    tenderId,
                    fieldsCount: totalPersistFieldCount,
                });

                // Follow-up check: confirm persisted data matches
                const [persistedRow] = await this.db
                    .select()
                    .from(tenderExtractions)
                    .where(eq(tenderExtractions.tenderId, tenderId))
                    .limit(1);

                const persistedFieldsCount = persistedRow ? Object.keys(persistedRow.fields || {}).length : 0;
                const matches = Boolean(persistedRow && persistedFieldsCount === totalPersistFieldCount);

                this.logger.info(`[AutoExtract] Follow-up check for tender ${tenderId}: verified=${matches}`, {
                    event_type: 'autoextract_save',
                    action: 'followup_check',
                    tenderId,
                    verified: matches,
                    persistedFieldsCount,
                });

                // AUTO_ENQUEUE_CHECKLIST_ANALYSIS: Behind a flag (default off), enqueue checklist analysis when extraction completes successfully
                const autoEnqueue =
                    this.configService.get<boolean>('volksAi.autoEnqueueChecklistAnalysis') ??
                    (this.configService.get<string>('AUTO_ENQUEUE_CHECKLIST_ANALYSIS') === 'true' ||
                     process.env.AUTO_ENQUEUE_CHECKLIST_ANALYSIS === 'true');

                if (autoEnqueue && this.biddingRequirementsService) {
                    try {
                        this.logger.info(
                            `[AutoExtract] Auto-enqueueing checklist analysis for tender ${tenderId} (flag AUTO_ENQUEUE_CHECKLIST_ANALYSIS enabled)`,
                            { event_type: 'autoextract_save', action: 'auto_enqueue_checklist', tenderId },
                        );
                        await this.biddingRequirementsService.startOrGetAnalysis(tenderId, false, userId);
                    } catch (enqueueErr: any) {
                        this.logger.error(
                            `[AutoExtract] Failed to auto-enqueue checklist analysis for tender ${tenderId}: ${enqueueErr?.message || enqueueErr}`,
                            {
                                error: enqueueErr?.message || enqueueErr,
                                stack: enqueueErr?.stack,
                            },
                        );
                    }
                }
            } catch (dbErr: any) {
                const underlyingError = dbErr?.cause?.message || dbErr?.message || String(dbErr);
                const fallbackRecoveryPayload = {
                    tag: 'EXTRACTION_FALLBACK_RECOVERY',
                    tenderId,
                    jobId: job.id,
                    userId: userId || null,
                    failureTimestamp: new Date().toISOString(),
                    error: underlyingError,
                    rawExtraction: {
                        fields: fieldsToPersist,
                        missing_fields: extractionResult.missing_fields,
                        extraction_version: extractionResult.extraction_version || 'legacy-unverified',
                        processing_time_ms: extractionResult.processing_time_ms,
                    },
                };

                this.logger.error(
                    `[EXTRACTION_FALLBACK_RECOVERY] Failed to persist extraction to database: ${JSON.stringify(fallbackRecoveryPayload)}`,
                    {
                        event_type: 'autoextract_save',
                        action: 'save_failure_fallback_logged',
                        tenderId,
                        jobId: job.id,
                        error: underlyingError,
                        stack: dbErr?.stack,
                        fallbackRecoveryPayload,
                    },
                );

                const saveErrorMsg = `EXTRACTION_SAVE_FAILED: Failed to persist extraction result for tender ${tenderId} to database: ${underlyingError}`;
                throw new Error(saveErrorMsg);
            }
        }

        return {
            ...extractionResult,
            extraction_outcome: extractionResult.extraction_outcome ?? resolvedOutcome.outcome,
            extraction_outcome_reason: extractionResult.extraction_outcome_reason ?? resolvedOutcome.reason,
            request_id: responseRequestId,
        };

    }

    private async dispatchExtractionWithAsyncPolling(params: {
        job: Job<PdfExtractionJobData, PdfExtractionJobResult>;
        jobsEndpoint: string;
        legacyEndpoint: string;
        formData: FormData;
        correlationId: string;
        tenderId: number;
        timeoutMs: number;
        deadline: number;
        maxWaitMs: number;
        sleep: (ms: number) => Promise<void>;
    }): Promise<PdfExtractionJobResult> {
        const { job, jobsEndpoint, legacyEndpoint, formData, correlationId, tenderId, timeoutMs, deadline, maxWaitMs, sleep } = params;
        const maxSubmitRetries = 3;

        let submitRes: Response | null = null;
        for (let attempt = 1; attempt <= maxSubmitRetries; attempt++) {
            try {
                submitRes = await fetch(jobsEndpoint, {
                    method: 'POST',
                    headers: { 'X-Request-ID': correlationId },
                    body: formData,
                    signal: AbortSignal.timeout(Math.min(timeoutMs, 60000)),
                });
            } catch (err: unknown) {
                const error = err as Error;
                if (error.name === 'TimeoutError' || error.name === 'AbortError') {
                    const timeoutMsg = `VolksAI extraction service timed out after ${timeoutMs}ms for tender ${tenderId} (URL: ${jobsEndpoint})`;
                    this.logger.error(`[PdfExtractionProcessor] ${timeoutMsg}`);
                    throw new Error(timeoutMsg);
                }
                const networkMsg = `Failed to connect to VolksAI service at ${jobsEndpoint}: ${error.message}`;
                this.logger.error(`[PdfExtractionProcessor] ${networkMsg}`, { error: error.stack });
                throw new Error(networkMsg);
            }

            if (submitRes.status === 503 || submitRes.status === 429) {
                const retryAfterHeader = submitRes.headers?.get?.('retry-after');
                const retryAfterSec = retryAfterHeader ? Number(retryAfterHeader) : NaN;
                const waitMs = Number.isFinite(retryAfterSec) && retryAfterSec > 0
                    ? Math.min(retryAfterSec * 1000, 30000)
                    : Math.min(2000 * attempt, 10000);
                if (attempt < maxSubmitRetries && Date.now() + waitMs < deadline) {
                    this.logger.warn(
                        `[PdfExtractionProcessor] VolksAI returned HTTP ${submitRes.status} on submit (attempt ${attempt}/${maxSubmitRetries}); retrying in ${waitMs}ms`,
                        { tenderId, jobId: correlationId, status: submitRes.status, waitMs },
                    );
                    await sleep(waitMs);
                    continue;
                }
            }
            break;
        }

        if (!submitRes) {
            throw new Error(`Failed to submit extraction job to VolksAI at ${jobsEndpoint}`);
        }

        // Backward compatibility: older VolksAI containers without POST /extract/jobs
        if (submitRes.status === 404 || submitRes.status === 405) {
            this.logger.warn(
                `[PdfExtractionProcessor] Async jobs endpoint returned HTTP ${submitRes.status}; falling back to legacy POST ${legacyEndpoint}`,
                { tenderId, jobId: correlationId },
            );
            let legacyRes: Response;
            try {
                legacyRes = await fetch(legacyEndpoint, {
                    method: 'POST',
                    headers: { 'X-Request-ID': correlationId },
                    body: formData,
                    signal: AbortSignal.timeout(timeoutMs),
                });
            } catch (err: unknown) {
                const error = err as Error;
                if (error.name === 'TimeoutError' || error.name === 'AbortError') {
                    throw new Error(`VolksAI extraction service timed out after ${timeoutMs}ms for tender ${tenderId} (URL: ${legacyEndpoint})`);
                }
                throw new Error(`Failed to connect to VolksAI service at ${legacyEndpoint}: ${error.message}`);
            }
            if (!legacyRes.ok) {
                const text = await legacyRes.text();
                throw new Error(`VolksAI extraction failed with HTTP ${legacyRes.status} (${legacyRes.statusText}): ${text}`);
            }
            return (await legacyRes.json()) as PdfExtractionJobResult;
        }

        if (!submitRes.ok) {
            const responseText = await submitRes.text();
            const failureMsg = `VolksAI extraction failed with HTTP ${submitRes.status} (${submitRes.statusText}): ${responseText}`;
            this.logger.error(`[PdfExtractionProcessor] ${failureMsg}`, { tenderId, status: submitRes.status });
            throw new Error(failureMsg);
        }

        const submitPayload = (await submitRes.json()) as any;
        // Handle synchronous old-contract 200 response returning fields directly
        if (submitPayload && submitPayload.fields && !submitPayload.job_id) {
            return submitPayload as PdfExtractionJobResult;
        }

        const remoteJobId = submitPayload?.job_id;
        if (!remoteJobId) {
            throw new Error(`VolksAI async submit response missing job_id for tender ${tenderId}`);
        }

        const pollUrl = `${jobsEndpoint}/${encodeURIComponent(remoteJobId)}`;
        if (typeof (job as any).updateProgress === 'function') {
            await (job as any).updateProgress({
                progress: 0,
                stage: 'queued',
                documents: submitPayload?.documents || [],
            });
        }

        let backoffMs = 1000;
        while (Date.now() < deadline) {
            await sleep(backoffMs);
            backoffMs = Math.min(backoffMs * 2, 5000);

            let pollRes: Response;
            try {
                pollRes = await fetch(pollUrl, {
                    method: 'GET',
                    headers: { 'X-Request-ID': correlationId },
                    signal: AbortSignal.timeout(Math.min(timeoutMs, 30000)),
                });
            } catch (pollErr: unknown) {
                const error = pollErr as Error;
                this.logger.warn(`[PdfExtractionProcessor] Transient error polling ${pollUrl}: ${error.message}`, {
                    tenderId,
                    jobId: correlationId,
                });
                continue;
            }

            if (pollRes.status === 503 || pollRes.status === 429) {
                const retryAfterHeader = pollRes.headers?.get?.('retry-after');
                const retryAfterSec = retryAfterHeader ? Number(retryAfterHeader) : NaN;
                if (Number.isFinite(retryAfterSec) && retryAfterSec > 0) {
                    await sleep(Math.min(retryAfterSec * 1000, 15000));
                }
                continue;
            }

            if (!pollRes.ok) {
                const text = await pollRes.text();
                throw new Error(`VolksAI extraction poll failed with HTTP ${pollRes.status} (${pollRes.statusText}): ${text}`);
            }

            const pollData = (await pollRes.json()) as any;
            if (typeof (job as any).updateProgress === 'function') {
                await (job as any).updateProgress({
                    progress: Math.round(Number(pollData?.progress ?? 0) * 100),
                    stage: pollData?.stage || pollData?.status || 'running',
                    documents: Array.isArray(pollData?.documents) ? pollData.documents : [],
                    partial: Boolean(pollData?.partial),
                });
            }

            if (pollData?.status === 'complete' && pollData?.result) {
                const resultObj = pollData.result as PdfExtractionJobResult;
                if (Array.isArray(pollData.documents) && !resultObj.documents) {
                    resultObj.documents = pollData.documents;
                }
                if (pollData.partial && resultObj.partial === undefined) {
                    resultObj.partial = true;
                }
                return resultObj;
            }

            if (pollData?.status === 'failed') {
                throw new Error(pollData?.error || `VolksAI background extraction job '${remoteJobId}' failed`);
            }
        }

        const timeoutMsg = `VolksAI extraction service timed out after ${maxWaitMs}ms waiting for job '${remoteJobId}' (tender ${tenderId})`;
        this.logger.error(`[PdfExtractionProcessor] ${timeoutMsg}`, { tenderId, jobId: correlationId });
        throw new Error(timeoutMsg);
    }

    /**
     * Conservatively derives an explicit ExtractionOutcome so NestJS never
     * reports FULL_SUCCESS when Claude was not successfully invoked.
     */
    public resolveExtractionOutcome(result: PdfExtractionJobResult): { outcome: ExtractionOutcome; reason: string } {
        const hasFailedDoc = Array.isArray(result.documents) && result.documents.some((d) => d.status !== 'done');
        if (result.partial || hasFailedDoc) {
            return {
                outcome: 'PARTIAL_SUCCESS',
                reason: hasFailedDoc ? 'document_extraction_incomplete' : 'pipeline_partial',
            };
        }
        const declared = result.extraction_outcome;
        if (
            declared === 'FULL_SUCCESS' ||
            declared === 'PARTIAL_SUCCESS' ||
            declared === 'DETERMINISTIC_FALLBACK' ||
            declared === 'FAILED'
        ) {
            return {
                outcome: declared,
                reason: result.extraction_outcome_reason || 'declared_by_volksai',
            };
        }

        const llmStatus = String(result.llm_status || 'unknown');
        const failedCats = result.failed_categories || [];
        const hasError = Boolean(result.last_error || result.llm_diagnostics?.error_code);
        const usableFieldsCount = Object.values(result.fields || {}).filter(
            (f: any) => f && typeof f === 'object' && f.value !== null && f.value !== undefined && f.value !== '',
        ).length;

        const stages = result.llm_usage?.stages || {};
        let llmCalls = 0;
        if (stages && typeof stages === 'object') {
            for (const st of Object.values(stages) as any[]) {
                if (st && typeof st === 'object') {
                    llmCalls += Number(st.calls_count || 0);
                }
            }
        }
        if (
            llmCalls === 0 &&
            (result.llm_usage?.input_tokens || result.llm_usage?.output_tokens || result.llm_usage?.total_input_tokens)
        ) {
            llmCalls = 1;
        }

        if (usableFieldsCount === 0 && (hasError || (llmStatus !== 'ok' && llmStatus !== 'unknown'))) {
            return { outcome: 'FAILED', reason: result.llm_diagnostics?.error_code || llmStatus };
        }
        if (llmCalls > 0 && llmStatus === 'ok' && failedCats.length === 0 && !hasError) {
            return { outcome: 'FULL_SUCCESS', reason: 'llm_completed' };
        }
        if (llmCalls > 0 && (failedCats.length > 0 || hasError || llmStatus !== 'ok')) {
            return { outcome: 'PARTIAL_SUCCESS', reason: llmStatus !== 'ok' ? `llm_partial:${llmStatus}` : 'llm_failed_categories' };
        }
        if (llmStatus !== 'ok' && llmStatus !== 'unknown') {
            return {
                outcome: 'DETERMINISTIC_FALLBACK',
                reason: llmStatus.startsWith('llm_') ? llmStatus : `llm_${llmStatus}`,
            };
        }
        if (hasError) {
            return { outcome: 'DETERMINISTIC_FALLBACK', reason: result.llm_diagnostics?.error_code || 'llm_error' };
        }
        return { outcome: 'DETERMINISTIC_FALLBACK', reason: 'no_llm_calls_needed' };
    }

    /**
     * Resolves the given PDF path to an absolute filesystem path using
     * FileUploadService or fallback local path resolution.
     */
    resolvePdfPath(pdfPath: string): string {
        if (path.isAbsolute(pdfPath)) {
            return pdfPath;
        }

        try {
            const uploadPath = this.fileUploadService.getAbsolutePath(pdfPath);
            if (fs.existsSync(uploadPath)) {
                return uploadPath;
            }
        } catch {
            // Ignore resolution errors and fallback to cwd resolution
        }

        return path.resolve(pdfPath);
    }
}
