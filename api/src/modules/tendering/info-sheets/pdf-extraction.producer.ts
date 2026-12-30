import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import { forwardRef, Inject, Injectable, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Queue } from 'bullmq';
import { WINSTON_MODULE_PROVIDER } from 'nest-winston';
import { Logger } from 'winston';
import type { DbInstance } from '@db';
import { DRIZZLE } from '@db/database.module';
import { tenderExtractions } from '@db/schemas/tendering';
import { eq } from 'drizzle-orm';
import {
    DocumentIdentityCheck,
    PdfExtractionJobData,
    PdfExtractionJobResult,
    PdfExtractionJobState,
    PdfExtractionJobStatusResponse,
} from './types/pdf-extraction.types';
import { PdfExtractionProcessor } from './pdf-extraction.processor';
import { CURRENT_EVIDENCE_EXTRACTION_VERSION } from './extraction-trust';

export interface EnqueueExtractionResult {
    jobId: string;
    status: 'enqueued' | 'existing_active' | 'existing_completed';
    fields?: Record<string, any>;
    missing_fields?: string[];
    self_classified_atc?: boolean;
    has_atc?: boolean;
    ambiguous_field_conflicts?: Record<string, any>;
    documentIdentityCheck?: DocumentIdentityCheck | null;
    processing_time_ms?: number;
    llm_status?: string;
    failed_categories?: string[];
}

interface InMemoryJobRecord {
    jobId: string;
    state: PdfExtractionJobState;
    data: PdfExtractionJobData;
    progress: number | null;
    result: PdfExtractionJobResult | null;
    failedReason: string | null;
}

@Injectable()
export class PdfExtractionProducer {
    private readonly inMemoryJobs = new Map<string, InMemoryJobRecord>();

    constructor(
        @Inject('PDF_EXTRACTION_QUEUE')
        private readonly queue: Queue<PdfExtractionJobData, PdfExtractionJobResult>,
        @Inject(WINSTON_MODULE_PROVIDER)
        private readonly logger: Logger,
        @Optional()
        @Inject(forwardRef(() => PdfExtractionProcessor))
        private readonly processor?: PdfExtractionProcessor,
        @Optional()
        private readonly configService?: ConfigService,
        @Optional()
        @Inject(DRIZZLE)
        private readonly db?: DbInstance,
    ) {}

    public static readonly EXTRACTION_VERSION = CURRENT_EVIDENCE_EXTRACTION_VERSION;

    /**
     * Computes a SHA-256 hash across the main tender PDF, any ATC PDFs,
     * BOQ if present, and the extraction version.
     * Reuses the BiddingRequirementsService.computeDocumentHash approach.
     */
    public async computeDocumentHash(data: PdfExtractionJobData): Promise<string> {
        const hash = crypto.createHash('sha256');
        hash.update(`extraction_v${PdfExtractionProducer.EXTRACTION_VERSION}:`);
        let hasMissingOrUnreadable = false;

        const checkAndHashFile = async (rawPath?: string | null): Promise<void> => {
            if (!rawPath) return;
            const resolved = this.resolvePath(rawPath);
            const fileName = path.basename(resolved || rawPath);
            if (resolved && fs.existsSync(resolved)) {
                try {
                    const buf = await fs.promises.readFile(resolved);
                    hash.update(buf);
                } catch {
                    hasMissingOrUnreadable = true;
                    this.logger.warn(`[PdfExtractionProducer] File unreadable during hash computation: ${fileName}`);
                    hash.update(resolved);
                }
            } else {
                hasMissingOrUnreadable = true;
                this.logger.warn(`[PdfExtractionProducer] File missing during hash computation: ${fileName}`);
                hash.update(resolved || rawPath);
            }
        };

        await checkAndHashFile(data.mainTenderPath || data.pdfPath);

        const atcPaths = [...(data.atcPaths || [])].sort();
        for (const atcPath of atcPaths) {
            await checkAndHashFile(atcPath);
        }

        if (data.boqPath) {
            await checkAndHashFile(data.boqPath);
        }

        for (const supportingPath of [...(data.supportingPaths || [])].sort()) {
            await checkAndHashFile(supportingPath);
        }

        if (hasMissingOrUnreadable) {
            data.isNonCacheable = true;
        }

        return hash.digest('hex');
    }

    private resolvePath(filePath?: string | null): string {
        if (!filePath) return '';
        if (this.processor?.resolvePdfPath) {
            try {
                return this.processor.resolvePdfPath(filePath);
            } catch {
                // Ignore resolution error and fallback
            }
        }
        if (path.isAbsolute(filePath)) {
            return filePath;
        }
        const relativeUploads = path.resolve(
            process.cwd(),
            'uploads',
            'tendering',
            'tender-documents',
            path.basename(filePath),
        );
        if (fs.existsSync(relativeUploads)) {
            return relativeUploads;
        }
        return path.resolve(process.cwd(), filePath);
    }

    private isRedisReady(): boolean {
        const client = (this.queue as any)?.opts?.connection;
        if (client && typeof client.status === 'string') {
            return client.status === 'ready';
        }
        return true;
    }

    /**
     * Enqueues a PDF extraction job with deterministic deduplication by tenderId.
     * If a job is already waiting/active/delayed for this tender, returns the existing job.
     * If a previous job completed or failed, removes it and enqueues a fresh extraction.
     * In local development when Redis is offline, falls back to in-process execution.
     */
    async enqueueExtraction(data: PdfExtractionJobData): Promise<EnqueueExtractionResult> {
        const jobId = `extract-tender-${data.tenderId}`;
        const documentHash = await this.computeDocumentHash(data);
        const expectedVersion = `${PdfExtractionProducer.EXTRACTION_VERSION}:${documentHash.slice(0, 32)}`;
        data.documentHash = documentHash;
        data.extractionVersion = expectedVersion;

        const isCacheable = !data.isNonCacheable;

        // 1. Check PostgreSQL durable storage first (unless force re-extraction is requested or non-cacheable)
        if (!data.force && isCacheable && this.db) {
            try {
                const [saved] = await this.db
                    .select()
                    .from(tenderExtractions)
                    .where(eq(tenderExtractions.tenderId, data.tenderId))
                    .limit(1);

                if (saved && saved.fields && Object.keys(saved.fields).length > 0) {
                    if (saved.extractionVersion === expectedVersion) {
                        this.logger.info(
                            `[PdfExtractionProducer] Durable extraction already exists in database for tender ${data.tenderId} with matching hash. Returning existing completed extraction without re-running (saving Claude tokens).`,
                            { tenderId: data.tenderId, jobId },
                        );
                        let selfClassifiedAtc = false;
                        let hasAtc = false;
                        if (saved.fields && typeof saved.fields === 'object') {
                            for (const val of Object.values(saved.fields) as any[]) {
                                if (val?.sources?.self_classified_atc) {
                                    selfClassifiedAtc = true;
                                }
                                if (val?.sources?.atc) {
                                    hasAtc = true;
                                }
                            }
                        }
                        const metadata = (saved.fields as any)?.metadata;
                        return {
                            jobId,
                            status: 'existing_completed',
                            fields: saved.fields as Record<string, any>,
                            missing_fields: saved.missingFields || [],
                            self_classified_atc: selfClassifiedAtc,
                            has_atc: hasAtc,
                            llm_status: metadata?.llm_status || 'ok',
                            failed_categories: metadata?.failed_categories || [],
                            // Not persisted in tender_extractions (needs a column + migration), so a
                            // DB-cached result cannot report the identity check. null = unknown, not a match.
                            documentIdentityCheck: null,
                        };
                    } else {
                        this.logger.info(
                            `[PdfExtractionProducer] Existing DB extraction for tender ${data.tenderId} is stale (version mismatch: saved=${saved.extractionVersion}, expected=${expectedVersion}). Enqueuing fresh extraction.`,
                            { tenderId: data.tenderId, jobId, savedVersion: saved.extractionVersion, expectedVersion },
                        );
                    }
                }
            } catch (dbErr: any) {
                this.logger.warn(`[PdfExtractionProducer] Could not check existing extraction in DB: ${dbErr?.message}`);
            }
        }

        if (!this.isRedisReady()) {
            const existing = this.inMemoryJobs.get(jobId);
            if (existing && (existing.state === 'active' || existing.state === 'waiting')) {
                this.logger.info(
                    `[PdfExtractionProducer] Job ${jobId} is currently '${existing.state}' (in-memory). Returning existing job without re-queueing.`,
                    { tenderId: data.tenderId, jobId, state: existing.state },
                );
                return { jobId, status: 'existing_active' };
            }

            if (existing && existing.state === 'completed' && !data.force && isCacheable) {
                const existingVersion = existing.data?.extractionVersion || existing.result?.extraction_version;
                if (existingVersion === expectedVersion) {
                    this.logger.info(
                        `[PdfExtractionProducer] In-memory job ${jobId} already completed with matching hash. Returning existing extraction without re-queueing.`,
                        { tenderId: data.tenderId, jobId },
                    );
                    return {
                        jobId,
                        status: 'existing_completed',
                        fields: existing.result?.fields,
                        missing_fields: existing.result?.missing_fields,
                        self_classified_atc: existing.result?.self_classified_atc,
                        has_atc: existing.result?.has_atc,
                        ambiguous_field_conflicts: existing.result?.ambiguous_field_conflicts,
                        documentIdentityCheck: existing.result?.documentIdentityCheck,
                    };
                }
            }

            this.inMemoryJobs.set(jobId, {
                jobId,
                state: 'active',
                data,
                progress: 0,
                result: null,
                failedReason: null,
            });

            this.logger.info(
                `[PdfExtractionProducer] Redis is offline. Enqueued extraction job ${jobId} for tender ${data.tenderId} in-process.`,
                { tenderId: data.tenderId, jobId, pdfPath: data.pdfPath, userId: data.userId },
            );

            if (this.processor) {
                const serviceUrl =
                    this.configService?.get<string>('volksAi.serviceUrl') ||
                    this.configService?.get<string>('volksAi.VOLKS_AI_SERVICE_URL') ||
                    'http://localhost:8001';

                const timeoutMs =
                    this.configService?.get<number>('volksAi.timeoutMs') ||
                    this.configService?.get<number>('volksAi.VOLKS_AI_TIMEOUT_MS') ||
                    120000;

                setImmediate(async () => {
                    try {
                        const result = await this.processor!.processJob(
                            { id: jobId, data } as any,
                            serviceUrl,
                            timeoutMs,
                        );
                        this.inMemoryJobs.set(jobId, {
                            jobId,
                            state: 'completed',
                            data,
                            progress: 100,
                            result,
                            failedReason: null,
                        });
                        this.logger.info(
                            `[PdfExtractionProducer] In-process extraction completed for ${jobId}`,
                            { tenderId: data.tenderId, jobId },
                        );
                    } catch (err: any) {
                        this.inMemoryJobs.set(jobId, {
                            jobId,
                            state: 'failed',
                            data,
                            progress: null,
                            result: null,
                            failedReason: err?.message || 'In-process PDF extraction failed',
                        });
                        this.logger.error(
                            `[PdfExtractionProducer] In-process extraction failed for ${jobId}: ${err?.message}`,
                            { tenderId: data.tenderId, jobId, error: err?.stack },
                        );
                    }
                });
            }

            return { jobId, status: 'enqueued' };
        }

        const existingJob = await this.queue.getJob(jobId);
        if (existingJob) {
            const state = await existingJob.getState();
            if (state === 'active' || state === 'waiting' || state === 'delayed') {
                this.logger.info(
                    `[PdfExtractionProducer] Job ${jobId} is currently '${state}'. Returning existing job without re-queueing.`,
                    { tenderId: data.tenderId, jobId, state },
                );
                return { jobId, status: 'existing_active' };
            }

            if (state === 'completed' && !data.force && isCacheable) {
                const existingVersion =
                    (existingJob.data as any)?.extractionVersion ||
                    existingJob.returnvalue?.extraction_version;
                if (existingVersion === expectedVersion) {
                    this.logger.info(
                        `[PdfExtractionProducer] Job ${jobId} previously finished with state '${state}' and matching hash. Returning existing extraction without re-queueing (saving tokens).`,
                        { tenderId: data.tenderId, jobId, state },
                    );
                    return {
                        jobId,
                        status: 'existing_completed',
                        fields: existingJob.returnvalue?.fields,
                        missing_fields: existingJob.returnvalue?.missing_fields,
                        self_classified_atc: existingJob.returnvalue?.self_classified_atc,
                        has_atc: existingJob.returnvalue?.has_atc,
                        ambiguous_field_conflicts: existingJob.returnvalue?.ambiguous_field_conflicts,
                        documentIdentityCheck: existingJob.returnvalue?.documentIdentityCheck,
                    };
                }
            }

            this.logger.warn(
                `[PdfExtractionProducer] Job ${jobId} previously finished with state '${state}'. Removing old job for fresh run.`,
                {
                    tenderId: data.tenderId,
                    jobId,
                    state,
                    previousFailedReason: existingJob.failedReason || null,
                    previousAttemptsMade: existingJob.attemptsMade ?? 0,
                    previousFinishedOn: existingJob.finishedOn || null,
                    previousTimestamp: existingJob.timestamp || null,
                },
            );
            await existingJob.remove();
        }

        await this.queue.add('extract-pdf', data, {
            jobId,
            attempts: 1, // Heavy PDF extraction does not benefit from blind retries if it timed out after 120s
            backoff: {
                type: 'exponential',
                delay: 5000,
            },
            removeOnComplete: {
                age: 24 * 3600, // keep for 24 hours
                count: 1000,
            },
            removeOnFail: {
                age: 7 * 24 * 3600, // keep for 7 days
                count: 5000,
            },
        });

        this.logger.info(
            `[PdfExtractionProducer] Enqueued extraction job ${jobId} for tender ${data.tenderId}`,
            { tenderId: data.tenderId, jobId, pdfPath: data.pdfPath, userId: data.userId },
        );

        return { jobId, status: 'enqueued' };
    }

    /**
     * Retrieves the status, execution progress, results, or failure reason for a given job.
     */
    async getJobStatus(jobId: string): Promise<PdfExtractionJobStatusResponse | null> {
        const inMem = this.inMemoryJobs.get(jobId);
        if (inMem) {
            return {
                jobId,
                state: inMem.state,
                progress: inMem.progress,
                data: inMem.data,
                result: inMem.state === 'completed' ? inMem.result : null,
                failedReason: inMem.state === 'failed' ? inMem.failedReason : null,
            };
        }

        if (this.isRedisReady()) {
            const job = await this.queue.getJob(jobId);
            if (job) {
                const state = (await job.getState()) as PdfExtractionJobState;
                return {
                    jobId: (job.id as string) || jobId,
                    state,
                    progress: job.progress,
                    data: job.data,
                    result: state === 'completed' ? (job.returnvalue as PdfExtractionJobResult) : null,
                    failedReason: state === 'failed' ? job.failedReason : null,
                };
            }
        }

        // Fallback: check PostgreSQL durable storage if job is not in Redis or Redis is offline
        if (this.db) {
            const numericTenderId = Number(jobId.replace(/^extract-tender-/, ''));
            if (!Number.isNaN(numericTenderId) && numericTenderId > 0) {
                try {
                    const [saved] = await this.db
                        .select()
                        .from(tenderExtractions)
                        .where(eq(tenderExtractions.tenderId, numericTenderId))
                        .limit(1);

                    if (saved && saved.fields) {
                        const metadata = (saved.fields as any)?.metadata;
                        return {
                            jobId,
                            state: 'completed',
                            data: { tenderId: numericTenderId, pdfPath: '', userId: saved.userId || 0 },
                            result: {
                                extraction_version: saved.extractionVersion || '1.1.0',
                                fields: saved.fields as any,
                                missing_fields: saved.missingFields || [],
                                processing_time_ms: saved.processingTimeMs || 0,
                                llm_status: metadata?.llm_status || 'ok',
                                failed_categories: metadata?.failed_categories || [],
                                ...(metadata?.extraction_outcome ? { extraction_outcome: metadata.extraction_outcome } : {}),
                                ...(metadata?.extraction_outcome_reason ? { extraction_outcome_reason: metadata.extraction_outcome_reason } : {}),
                                ...(metadata?.request_id ? { request_id: metadata.request_id } : {}),
                            },
                        };
                    }
                } catch (dbErr: any) {
                    this.logger.warn(`[PdfExtractionProducer] Error querying DB in getJobStatus: ${dbErr?.message}`);
                }
            }
        }

        return null;
    }
}
