jest.mock('@/modules/email/email.service', () => ({ EmailService: class {} }));

import { TenderInfoSheetsService } from './info-sheets.service';

describe('stored extraction policy replay', () => {
    it('replays saved claims without replacing field values and persists replay history in JSONB metadata', async () => {
        const originalFields = {
            emdAmount: { value: 12345, reviewed: true, source: 'user' },
            metadata: {
                resolution_history: {
                    schema_version: 1,
                    latest_extraction_id: 'extract-1',
                    extractions: [{ extraction_id: 'extract-1', fields: { emdAmount: { claims: [] } } }],
                },
            },
        };
        let persisted: any;
        const db: any = {
            select: jest.fn().mockReturnValue({
                from: () => ({ where: () => ({ limit: async () => [{ fields: originalFields }] }) }),
            }),
            update: jest.fn().mockReturnValue({
                set: (value: any) => {
                    persisted = value;
                    return { where: async () => undefined };
                },
            }),
        };
        const service = Object.create(TenderInfoSheetsService.prototype) as any;
        service.db = db;
        service.configService = { get: (key: string) => key === 'volksAi.serviceUrl' ? 'http://volksai:8001' : 10000 };
        service.logger = { info: jest.fn() };

        const originalFetch = global.fetch;
        const replayHistory = {
            extraction_id: 'extract-1', fields: { emdAmount: { claims: [], replay_history: [{ replay_id: 'replay-1' }] } },
        };
        global.fetch = jest.fn().mockResolvedValue({
            ok: true,
            json: async () => ({ replay: { replay_id: 'replay-1', policy_version: '2.0.0' }, resolution_history: replayHistory }),
        } as any);

        try {
            const result = await service.replaySavedExtraction(44, 8);
            expect(result.replay.replay_id).toBe('replay-1');
            expect(global.fetch).toHaveBeenCalledWith(
                'http://volksai:8001/extract/replay',
                expect.objectContaining({ method: 'POST', body: expect.stringContaining('resolution_history') }),
            );
            expect(persisted.fields.emdAmount).toEqual(originalFields.emdAmount);
            expect(persisted.fields.metadata.resolution_history.extractions[0].fields.emdAmount.replay_history).toHaveLength(1);
        } finally {
            global.fetch = originalFetch;
        }
    });
});
