import * as fs from 'fs';
import * as path from 'path';
import { PdfExtractionProducer } from './pdf-extraction.producer';
import { PdfExtractionProcessor } from './pdf-extraction.processor';
import { PdfExtractionJobData, PdfExtractionJobResult } from './types/pdf-extraction.types';

jest.mock('uuid', () => ({
    v4: () => 'mock-uuid-v4',
}));

describe('AI Extraction Reliability & Observability Outcomes', () => {
    const tempPdf = path.join(__dirname, 'temp_outcome_test.pdf');
    let mockLogger: any;
    let mockConfigService: any;
    let mockFileUploadService: any;
    let mockClaudeUsageService: any;
    let originalFetch: typeof global.fetch;

    beforeAll(() => {
        fs.writeFileSync(tempPdf, '%PDF-1.4 outcome test');
        originalFetch = global.fetch;
    });

    afterAll(() => {
        if (fs.existsSync(tempPdf)) fs.unlinkSync(tempPdf);
        global.fetch = originalFetch;
    });

    beforeEach(() => {
        mockLogger = {
            info: jest.fn(),
            warn: jest.fn(),
            error: jest.fn(),
        };
        mockConfigService = {
            get: jest.fn(() => undefined),
        };
        mockFileUploadService = {
            getAbsolutePath: jest.fn((p: string) => p),
        };
        mockClaudeUsageService = {
            recordUsage: jest.fn().mockResolvedValue(undefined),
        };
    });

    it('logs previousFailedReason and previousAttemptsMade before removing a failed job', async () => {
        const removeMock = jest.fn().mockResolvedValue(undefined);
        const mockQueue: any = {
            getJob: jest.fn().mockResolvedValue({
                id: 'extract-tender-5351',
                getState: jest.fn().mockResolvedValue('failed'),
                failedReason: 'VolksAI extraction service timed out after 120000ms',
                attemptsMade: 1,
                finishedOn: 1700000000000,
                timestamp: 1699999880000,
                remove: removeMock,
            }),
            add: jest.fn().mockResolvedValue({ id: 'extract-tender-5351' }),
        };

        const producer = new PdfExtractionProducer(mockQueue, mockLogger);
        const data: PdfExtractionJobData = { tenderId: 5351, pdfPath: tempPdf, userId: 1 };
        const result = await producer.enqueueExtraction(data);

        expect(result.status).toBe('enqueued');
        expect(mockLogger.warn).toHaveBeenCalledWith(
            expect.stringContaining('Removing old job for fresh run'),
            expect.objectContaining({
                jobId: 'extract-tender-5351',
                previousFailedReason: 'VolksAI extraction service timed out after 120000ms',
                previousAttemptsMade: 1,
            }),
        );
        expect(removeMock).toHaveBeenCalledTimes(1);
        expect(mockLogger.warn.mock.invocationCallOrder[0]).toBeLessThan(
            removeMock.mock.invocationCallOrder[0],
        );
        // Preserve attempts: 1 (no blind retries on heavy jobs / permanent provider errors)
        expect(mockQueue.add).toHaveBeenCalledWith(
            'extract-pdf',
            data,
            expect.objectContaining({ attempts: 1 }),
        );
    });

    it('sends X-Request-ID header and records FULL_SUCCESS when Claude succeeded', async () => {
        const payload: PdfExtractionJobResult = {
            extraction_version: '1.1.0',
            fields: { emdAmount: { value: 56000, confidence: 'high', source: 'main_tender' } },
            missing_fields: [],
            processing_time_ms: 4200,
            llm_status: 'ok',
            extraction_outcome: 'FULL_SUCCESS',
            extraction_outcome_reason: 'llm_completed',
            request_id: 'extract-tender-5351',
            failed_categories: [],
            llm_usage: { stages: { missing_field_fallback: { calls_count: 2 } } },
        };
        global.fetch = jest.fn().mockResolvedValue({
            ok: true,
            status: 200,
            json: async () => payload,
        }) as any;

        const processor = new PdfExtractionProcessor(
            mockConfigService,
            mockFileUploadService,
            mockClaudeUsageService,
            mockLogger,
        );
        const result = await processor.processJob(
            { id: 'extract-tender-5351', data: { tenderId: 5351, pdfPath: tempPdf, userId: 7 } } as any,
            'http://localhost:8001',
            120000,
        );

        expect(global.fetch).toHaveBeenCalledWith(
            'http://localhost:8001/extract/jobs',
            expect.objectContaining({
                headers: { 'X-Request-ID': 'extract-tender-5351' },
            }),
        );
        expect(result.extraction_outcome).toBe('FULL_SUCCESS');
        expect(mockLogger.info).toHaveBeenCalledWith(
            expect.stringContaining('outcome=FULL_SUCCESS'),
            expect.objectContaining({
                requestId: 'extract-tender-5351',
                extractionOutcome: 'FULL_SUCCESS',
                failedCategoriesCount: 0,
            }),
        );
    });

    it('derives DETERMINISTIC_FALLBACK on insufficient credits without losing deterministic fields', async () => {
        const persistedMetadata: any[] = [];
        const mockDb: any = {
            transaction: async (fn: any) => fn(mockDb),
            insert: () => ({
                values: (v: any) => {
                    persistedMetadata.push(v.fields.metadata);
                    return { onConflictDoUpdate: jest.fn().mockResolvedValue(undefined) };
                },
            }),
            select: () => ({
                from: () => ({
                    where: () => ({
                        limit: jest.fn().mockResolvedValue([]),
                    }),
                }),
            }),
        };

        // Simulates an older volksAi response that omits extraction_outcome
        global.fetch = jest.fn().mockResolvedValue({
            ok: true,
            status: 200,
            json: async () => ({
                extraction_version: '1.1.0',
                fields: { emdAmount: { value: 56000, confidence: 'high', source: 'main_tender' } },
                missing_fields: ['pbgPercentage'],
                processing_time_ms: 2100,
                llm_status: 'insufficient_credits',
                failed_categories: ['pbg_sd', 'prs_ld'],
                last_error: { code: 'LLM_INSUFFICIENT_CREDITS', type: 'insufficient_credits' },
                llm_diagnostics: {
                    status: 'insufficient_credits',
                    error_code: 'LLM_INSUFFICIENT_CREDITS',
                    circuit_state: 'open',
                    llm_skipped: true,
                },
            }),
        }) as any;

        const processor = new PdfExtractionProcessor(
            mockConfigService,
            mockFileUploadService,
            mockClaudeUsageService,
            mockLogger,
            mockDb,
        );
        const result = await processor.processJob(
            { id: 'extract-tender-5351', data: { tenderId: 5351, pdfPath: tempPdf, userId: 7 } } as any,
            'http://localhost:8001',
            120000,
        );

        expect(result.extraction_outcome).toBe('DETERMINISTIC_FALLBACK');
        expect(result.fields.emdAmount.value).toBe(56000);
        expect(persistedMetadata[0]).toMatchObject({
            llm_status: 'insufficient_credits',
            extraction_outcome: 'DETERMINISTIC_FALLBACK',
            error_code: 'LLM_INSUFFICIENT_CREDITS',
            circuit_state: 'open',
            request_id: 'extract-tender-5351',
            failed_categories: ['pbg_sd', 'prs_ld'],
        });
        expect(mockLogger.warn).toHaveBeenCalledWith(
            expect.stringContaining('outcome=DETERMINISTIC_FALLBACK'),
            expect.objectContaining({
                errorCode: 'LLM_INSUFFICIENT_CREDITS',
                failedCategoriesCount: 2,
                circuitState: 'open',
            }),
        );
    });

    it('derives PARTIAL_SUCCESS when some LLM calls succeeded but categories failed', () => {
        const processor = new PdfExtractionProcessor(
            mockConfigService,
            mockFileUploadService,
            mockClaudeUsageService,
            mockLogger,
        );
        const resolved = processor.resolveExtractionOutcome({
            extraction_version: '1.1.0',
            fields: { emdAmount: { value: 1000, confidence: 'high', source: 'main_tender' } },
            missing_fields: [],
            processing_time_ms: 3000,
            llm_status: 'ok',
            failed_categories: ['prs_ld'],
            llm_usage: { stages: { missing_field_fallback: { calls_count: 1 } } },
        });
        expect(resolved.outcome).toBe('PARTIAL_SUCCESS');
    });

    it('throws FAILED outcome error on HTTP 500 from volksAi', async () => {
        global.fetch = jest.fn().mockResolvedValue({
            ok: false,
            status: 500,
            statusText: 'Internal Server Error',
            text: async () => 'pipeline crash',
        }) as any;

        const processor = new PdfExtractionProcessor(
            mockConfigService,
            mockFileUploadService,
            mockClaudeUsageService,
            mockLogger,
        );
        await expect(
            processor.processJob(
                { id: 'extract-tender-5351', data: { tenderId: 5351, pdfPath: tempPdf, userId: 7 } } as any,
                'http://localhost:8001',
                120000,
            ),
        ).rejects.toThrow('HTTP 500');
    });
});
