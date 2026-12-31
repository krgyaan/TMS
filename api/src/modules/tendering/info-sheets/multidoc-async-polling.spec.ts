import * as fs from 'fs';
import * as path from 'path';
import { PdfExtractionProcessor } from './pdf-extraction.processor';

jest.mock('uuid', () => ({
    v4: () => 'mock-uuid-v4',
}));

describe('PdfExtractionProcessor async jobs polling & multi-document scaling', () => {
    const tempPdf = path.join(__dirname, 'temp_async_poll_test.pdf');
    let mockLogger: any;
    let mockConfigService: any;
    let mockFileUploadService: any;
    let mockClaudeUsageService: any;
    let originalFetch: typeof global.fetch;

    beforeAll(() => {
        fs.writeFileSync(tempPdf, '%PDF-1.4 async polling test');
        originalFetch = global.fetch;
    });

    afterAll(() => {
        if (fs.existsSync(tempPdf)) fs.unlinkSync(tempPdf);
        global.fetch = originalFetch;
    });

    beforeEach(() => {
        mockLogger = { info: jest.fn(), warn: jest.fn(), error: jest.fn() };
        mockConfigService = { get: jest.fn(() => undefined) };
        mockFileUploadService = { getAbsolutePath: jest.fn((p: string) => p) };
        mockClaudeUsageService = { recordUsage: jest.fn().mockResolvedValue(undefined) };
    });

    it('polls a long-running job until complete and updates per-document progress', async () => {
        const updateProgress = jest.fn().mockResolvedValue(undefined);
        const fetchMock = jest
            .fn()
            .mockResolvedValueOnce({
                ok: true,
                status: 202,
                json: async () => ({
                    job_id: 'job_abc',
                    status: 'queued',
                    documents: [
                        { filename: 'main.pdf', role: 'main', status: 'pending' },
                        { filename: 'boq.pdf', role: 'boq', status: 'pending' },
                    ],
                }),
            })
            .mockResolvedValueOnce({
                ok: true,
                status: 200,
                json: async () => ({
                    job_id: 'job_abc',
                    status: 'running',
                    stage: 'field_extractor:atc',
                    progress: 0.65,
                    documents: [
                        { filename: 'main.pdf', role: 'main', status: 'done' },
                        { filename: 'boq.pdf', role: 'boq', status: 'pending' },
                    ],
                }),
            })
            .mockResolvedValueOnce({
                ok: true,
                status: 200,
                json: async () => ({
                    job_id: 'job_abc',
                    status: 'complete',
                    stage: 'complete',
                    progress: 1.0,
                    documents: [
                        { filename: 'main.pdf', role: 'main', status: 'done' },
                        { filename: 'boq.pdf', role: 'boq', status: 'done' },
                    ],
                    result: {
                        extraction_version: '1.1.0',
                        fields: { emdAmount: { value: 56000, confidence: 'high', source: 'main_tender' } },
                        missing_fields: [],
                        processing_time_ms: 230000,
                        llm_status: 'ok',
                        extraction_outcome: 'FULL_SUCCESS',
                        llm_usage: { stages: { missing_field_fallback: { calls_count: 1 } } },
                    },
                }),
            });
        global.fetch = fetchMock as any;

        const processor = new PdfExtractionProcessor(
            mockConfigService,
            mockFileUploadService,
            mockClaudeUsageService,
            mockLogger,
        );
        const result = await processor.processJob(
            { id: 'extract-tender-901', data: { tenderId: 901, pdfPath: tempPdf, userId: 1 }, updateProgress } as any,
            'http://localhost:8001',
            120000,
            60000,
        );

        expect(fetchMock).toHaveBeenCalledTimes(3);
        expect(fetchMock.mock.calls[0][0]).toBe('http://localhost:8001/extract/jobs');
        expect(fetchMock.mock.calls[1][0]).toBe('http://localhost:8001/extract/jobs/job_abc');
        expect(result.extraction_outcome).toBe('FULL_SUCCESS');
        expect(result.documents).toHaveLength(2);
        expect(updateProgress).toHaveBeenCalledWith(
            expect.objectContaining({ progress: 65, stage: 'field_extractor:atc' }),
        );
    });

    it('never reports FULL_SUCCESS when one document failed in the result', () => {
        const processor = new PdfExtractionProcessor(
            mockConfigService,
            mockFileUploadService,
            mockClaudeUsageService,
            mockLogger,
        );
        const outcome = processor.resolveExtractionOutcome({
            extraction_version: '1.1.0',
            fields: { emdAmount: { value: 1000, confidence: 'high', source: 'main_tender' } },
            missing_fields: [],
            processing_time_ms: 5000,
            llm_status: 'ok',
            extraction_outcome: 'FULL_SUCCESS',
            documents: [
                { filename: 'main.pdf', role: 'main', status: 'done' },
                { filename: 'atc3.pdf', role: 'atc', status: 'failed', reason: 'doc_timeout_after_180s' },
            ],
        });
        expect(outcome.outcome).toBe('PARTIAL_SUCCESS');
        expect(outcome.reason).toBe('document_extraction_incomplete');
    });

    it('retries VolksAI HTTP 503 respecting Retry-After header', async () => {
        const fetchMock = jest
            .fn()
            .mockResolvedValueOnce({
                ok: false,
                status: 503,
                statusText: 'Service Unavailable',
                headers: new Headers({ 'Retry-After': '0.01' }),
                text: async () => 'at capacity',
            })
            .mockResolvedValueOnce({
                ok: true,
                status: 202,
                json: async () => ({ job_id: 'job_retry', status: 'queued' }),
            })
            .mockResolvedValueOnce({
                ok: true,
                status: 200,
                json: async () => ({
                    job_id: 'job_retry',
                    status: 'complete',
                    progress: 1.0,
                    result: {
                        extraction_version: '1.1.0',
                        fields: { emdAmount: { value: 5000, confidence: 'high', source: 'main_tender' } },
                        missing_fields: [],
                        processing_time_ms: 1200,
                        llm_status: 'ok',
                    },
                }),
            });
        global.fetch = fetchMock as any;

        const processor = new PdfExtractionProcessor(
            mockConfigService,
            mockFileUploadService,
            mockClaudeUsageService,
            mockLogger,
        );
        const result = await processor.processJob(
            { id: 'extract-tender-902', data: { tenderId: 902, pdfPath: tempPdf, userId: 1 } } as any,
            'http://localhost:8001',
            120000,
            60000,
        );

        expect(fetchMock).toHaveBeenCalledTimes(3);
        expect(result.fields.emdAmount.value).toBe(5000);
        expect(mockLogger.warn).toHaveBeenCalledWith(
            expect.stringContaining('HTTP 503'),
            expect.objectContaining({ status: 503 }),
        );
    });

    it('throws clear timeout error when polling exceeds asyncMaxWaitMs', async () => {
        global.fetch = jest
            .fn()
            .mockResolvedValueOnce({
                ok: true,
                status: 202,
                json: async () => ({ job_id: 'job_slow', status: 'queued' }),
            })
            .mockResolvedValue({
                ok: true,
                status: 200,
                json: async () => ({ job_id: 'job_slow', status: 'running', stage: 'page_ocr_engine', progress: 0.35 }),
            }) as any;

        const processor = new PdfExtractionProcessor(
            mockConfigService,
            mockFileUploadService,
            mockClaudeUsageService,
            mockLogger,
        );
        await expect(
            processor.processJob(
                { id: 'extract-tender-903', data: { tenderId: 903, pdfPath: tempPdf, userId: 1 } } as any,
                'http://localhost:8001',
                120000,
                500,
            ),
        ).rejects.toThrow('timed out after 500ms waiting for job');
    });

    it('falls back to legacy POST /extract when /extract/jobs returns 404', async () => {
        const fetchMock = jest
            .fn()
            .mockResolvedValueOnce({
                ok: false,
                status: 404,
                statusText: 'Not Found',
                text: async () => 'Not Found',
            })
            .mockResolvedValueOnce({
                ok: true,
                status: 200,
                json: async () => ({
                    extraction_version: '1.0.0',
                    fields: { tenderValue: { value: 1200000, confidence: 'high', source: 'regex' } },
                    missing_fields: [],
                    processing_time_ms: 850,
                }),
            });
        global.fetch = fetchMock as any;

        const processor = new PdfExtractionProcessor(
            mockConfigService,
            mockFileUploadService,
            mockClaudeUsageService,
            mockLogger,
        );
        const result = await processor.processJob(
            { id: 'extract-tender-904', data: { tenderId: 904, pdfPath: tempPdf, userId: 1 } } as any,
            'http://localhost:8001',
            120000,
            60000,
        );

        expect(fetchMock).toHaveBeenCalledTimes(2);
        expect(fetchMock.mock.calls[1][0]).toBe('http://localhost:8001/extract');
        expect(result.fields.tenderValue.value).toBe(1200000);
        expect(result.extraction_outcome).toBe('DETERMINISTIC_FALLBACK');
    });
});
