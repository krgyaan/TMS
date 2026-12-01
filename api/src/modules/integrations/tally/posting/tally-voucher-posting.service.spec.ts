import type { TallyConfig } from "@/config/tally.config";
import type { TallyClient, TallyLogger } from "../client/tally.client";
import { TallyDisabledError, TallyLineError, TallyTimeout, TallyValidationError } from "../errors/tally.errors";
import type { ImprestVoucherSource } from "../sources/imprest-voucher.source";
import type { VoucherSnapshot } from "../sources/voucher-snapshot.builder";
import type { TallyImportResult, TallyVoucherRecord } from "../xml/response-parser";
import { TallyVoucherPostingService } from "./tally-voucher-posting.service";
import type { TallySyncLedgerSnapshot, TallySyncLedgerStore } from "./tally-sync-ledger.store";

const config: TallyConfig = {
    enabled: true,
    baseUrl: "https://tally.example.com:25989",
    authToken: "token",
    company: "VEPL 2025-26",
    caCertificate: null,
    connectTimeoutMs: 1000,
    httpTimeoutMs: 2000,
    rateLimitRps: 2,
    maxConcurrency: 1,
    maxRetries: 3,
    retryBaseDelayMs: 500,
    voucherOptional: true,
    voucherQueueEnabled: false,
};

const logger: TallyLogger = { info: () => {}, warn: () => {}, error: () => {} };

const snapshot = (overrides: Partial<VoucherSnapshot> = {}): VoucherSnapshot => ({
    voucherId: 1470,
    voucherCode: "VE/26/V581",
    employeeId: 23,
    employeeName: "Sarfaraz",
    creditLedger: "Sarfaraz Imprest",
    creditGroup: "Sundry Creditors",
    voucherDate: "20261123",
    validFrom: "2026-11-23",
    validTo: "2026-11-29",
    lines: [{ imprestId: 12566, ledger: "Consumable Stores & Tools", ledgerGroup: "PROJECT EXPENSES", costCentre: "AAI Darbhanga AMC", amountPaise: 97200 }],
    totalPaise: 97200,
    storedAmountPaise: 97200,
    fingerprint: "test-fingerprint",
    legacyFingerprint: "test-fingerprint-legacy",
    postable: true,
    problems: [],
    ...overrides,
});

const importResult = (overrides: Partial<TallyImportResult> = {}): TallyImportResult => ({
    created: 1,
    altered: 0,
    ignored: 0,
    errors: 0,
    cancelled: 0,
    exceptions: 0,
    voucherNumber: "VE/26/V581",
    lineErrors: [],
    alreadyExists: false,
    ...overrides,
});

const postedRow = (overrides: Partial<TallySyncLedgerSnapshot> = {}): TallySyncLedgerSnapshot => ({
    status: "posted",
    sourceFingerprint: "test-fingerprint",
    amountPaise: 97200,
    tallyVoucherNumber: "VE/26/V581",
    tallyVoucherGuid: "guid-1",
    attempts: 1,
    lastErrorCode: null,
    ...overrides,
});

function buildService(options: { snapshot?: VoucherSnapshot | null; existing?: TallySyncLedgerSnapshot | null; config?: TallyConfig } = {}) {
    const source = { getSnapshot: jest.fn().mockResolvedValue(options.snapshot === undefined ? snapshot() : options.snapshot) };
    const client = {
        postVouchers: jest.fn<Promise<TallyImportResult>, [string[]]>(),
        findVoucher: jest.fn<Promise<TallyVoucherRecord | null>, [{ voucherNumber: string; date: string; voucherType?: string }]>(),
    };
    const store = {
        findByVoucher: jest.fn().mockResolvedValue(options.existing ?? null),
        recordPosted: jest.fn().mockResolvedValue(undefined),
        recordFailure: jest.fn().mockResolvedValue(undefined),
    };

    client.findVoucher.mockResolvedValue(null);

    const service = new TallyVoucherPostingService(
        source as unknown as ImprestVoucherSource,
        client as unknown as TallyClient,
        store as unknown as TallySyncLedgerStore,
        options.config ?? config,
        logger
    );

    return { service, source, client, store };
}

describe("TallyVoucherPostingService", () => {
    it("refuses an unpostable voucher without calling Tally", async () => {
        const { service, client } = buildService({
            snapshot: snapshot({ postable: false, problems: [{ code: "UNMAPPED_CATEGORY", message: "no ledger" }] }),
        });

        const result = await service.postVoucher(1470);

        expect(result.status).toBe("refused");
        expect(result.problems).toEqual([{ code: "UNMAPPED_CATEGORY", message: "no ledger" }]);
        expect(client.postVouchers).not.toHaveBeenCalled();
    });

    it("skips a voucher already posted with the same fingerprint", async () => {
        const { service, client, store } = buildService({ existing: postedRow() });

        const result = await service.postVoucher(1470);

        expect(result.status).toBe("skipped");
        expect(result.tallyVoucherNumber).toBe("VE/26/V581");
        expect(client.postVouchers).not.toHaveBeenCalled();
        expect(store.recordPosted).not.toHaveBeenCalled();
    });

    it("skips a posted voucher recorded under the legacy fingerprint", async () => {
        const { service, client } = buildService({ existing: postedRow({ sourceFingerprint: "test-fingerprint-legacy" }) });

        const result = await service.postVoucher(1470);

        expect(result.status).toBe("skipped");
        expect(client.postVouchers).not.toHaveBeenCalled();
    });

    it("skips a voucher already created as optional with the same fingerprint", async () => {
        const { service, client, store } = buildService({ existing: postedRow({ status: "posted_optional" }) });

        const result = await service.postVoucher(1470);

        expect(result.status).toBe("skipped");
        expect(result.message).toMatch(/optional/);
        expect(client.postVouchers).not.toHaveBeenCalled();
        expect(store.recordPosted).not.toHaveBeenCalled();
    });

    it("blocks a posted voucher whose source data changed", async () => {
        const { service, client } = buildService({ existing: postedRow({ sourceFingerprint: "old-fingerprint" }) });

        const result = await service.postVoucher(1470);

        expect(result.status).toBe("blocked");
        expect(result.message).toMatch(/source data has changed/);
        expect(client.postVouchers).not.toHaveBeenCalled();
    });

    it("posts an optional voucher by default and records posted_optional", async () => {
        const { service, client, store } = buildService();

        client.postVouchers.mockResolvedValue(importResult());

        const result = await service.postVoucher(1470);

        expect(result.status).toBe("posted_optional");
        expect(result.tallyVoucherNumber).toBe("VE/26/V581");
        expect(result.tallyVoucherGuid).toBeNull();
        expect(result.message).toMatch(/optional/);
        expect(client.findVoucher).not.toHaveBeenCalled();
        expect(client.postVouchers).toHaveBeenCalledWith([expect.stringContaining("<ISOPTIONAL>Yes</ISOPTIONAL>")]);
        expect(store.recordPosted).toHaveBeenCalledWith(
            expect.objectContaining({ voucherId: 1470, attempts: 1, fingerprint: "test-fingerprint", tallyVoucherGuid: null, status: "posted_optional" })
        );
    });

    it("resolves the auto voucher number via lookup when the import response omits it", async () => {
        const { service, client, store } = buildService();

        client.postVouchers.mockResolvedValue(importResult({ voucherNumber: null }));
        client.findVoucher.mockResolvedValue({
            date: "20261123",
            voucherNumber: "1",
            voucherType: "Journal",
            guid: "guid-auto",
            optional: true,
            reference: "VE/26/V581",
            narration: "Being imprest booked from 23-11-2026 to 29-11-2026",
        });

        const result = await service.postVoucher(1470);

        expect(result.status).toBe("posted_optional");
        expect(result.tallyVoucherNumber).toBe("1");
        expect(result.tallyVoucherGuid).toBe("guid-auto");
        expect(client.findVoucher).toHaveBeenCalledWith({
            reference: "VE/26/V581",
            voucherNumber: "VE/26/V581",
            date: "20261123",
            fallbackDate: "20261123",
            voucherType: "Journal",
            preferOptional: true,
        });
        expect(store.recordPosted).toHaveBeenCalledWith(expect.objectContaining({ tallyVoucherNumber: "1", tallyVoucherGuid: "guid-auto", status: "posted_optional" }));
    });

    it("posts a regular voucher when optional mode is off", async () => {
        const { service, client, store } = buildService({ config: { ...config, voucherOptional: false } });

        client.postVouchers.mockResolvedValue(importResult());

        const result = await service.postVoucher(1470);

        expect(result.status).toBe("posted");
        expect(result.message).toMatch(/posted to Tally/);
        expect(client.postVouchers).toHaveBeenCalledWith([expect.not.stringContaining("<ISOPTIONAL>")]);
        expect(store.recordPosted).toHaveBeenCalledWith(expect.objectContaining({ status: "posted" }));
    });

    it("records posted_optional when Tally reports the voucher already exists and the lookup matches", async () => {
        const { service, client, store } = buildService();

        client.postVouchers.mockResolvedValue(importResult({ created: 0, errors: 1, alreadyExists: true, voucherNumber: null, lineErrors: ["Voucher already exists"] }));
        client.findVoucher.mockResolvedValue({
            date: "20261123",
            voucherNumber: "VE/26/V581",
            voucherType: "Journal",
            guid: "guid-dup",
            optional: true,
            reference: "VE/26/V581",
            narration: "Being imprest booked from 23-11-2026 to 29-11-2026",
        });

        const result = await service.postVoucher(1470);

        expect(result.status).toBe("posted_optional");
        expect(result.message).toMatch(/already existed/);
        expect(client.findVoucher).toHaveBeenCalled();
        expect(store.recordPosted).toHaveBeenCalledWith(expect.objectContaining({ tallyVoucherNumber: "VE/26/V581", tallyVoucherGuid: "guid-dup", status: "posted_optional" }));
    });

    it("records unknown_outcome when Tally reports an existing voucher but the lookup misses", async () => {
        const { service, client, store } = buildService();

        client.postVouchers.mockResolvedValue(importResult({ created: 0, errors: 1, alreadyExists: true, voucherNumber: null, lineErrors: ["Voucher already exists"] }));
        client.findVoucher.mockResolvedValue(null);

        const result = await service.postVoucher(1470);

        expect(result.status).toBe("unknown_outcome");
        expect(client.findVoucher).toHaveBeenCalled();
        expect(store.recordPosted).not.toHaveBeenCalled();
        expect(store.recordFailure).toHaveBeenCalledWith(expect.objectContaining({ status: "unknown_outcome", errorCode: "UNVERIFIED" }));
    });

    it("blocks a retry while the previous outcome is unknown until reconciliation runs", async () => {
        const { service, client, store } = buildService({ existing: postedRow({ status: "unknown_outcome", tallyVoucherNumber: null, tallyVoucherGuid: null }) });

        const result = await service.postVoucher(1470);

        expect(result.status).toBe("blocked");
        expect(result.message).toMatch(/reconciliation/);
        expect(client.postVouchers).not.toHaveBeenCalled();
        expect(store.recordPosted).not.toHaveBeenCalled();
        expect(store.recordFailure).not.toHaveBeenCalled();
    });

    it("records unknown_outcome when the response is ambiguous and the lookup misses", async () => {
        const { service, client, store } = buildService();

        client.postVouchers.mockRejectedValue(new TallyTimeout("timed out"));
        client.findVoucher.mockResolvedValue(null);

        const result = await service.postVoucher(1470);

        expect(result.status).toBe("unknown_outcome");
        expect(store.recordFailure).toHaveBeenCalledWith(expect.objectContaining({ status: "unknown_outcome", errorCode: "TIMEOUT" }));
        expect(store.recordPosted).not.toHaveBeenCalled();
    });

    it("records posted when the lookup finds the voucher after an ambiguous failure", async () => {
        const { service, client, store } = buildService();

        client.postVouchers.mockRejectedValue(new TallyTimeout("timed out"));
        client.findVoucher.mockResolvedValue({
            date: "20261123",
            voucherNumber: "VE/26/V581",
            voucherType: "Journal",
            guid: "guid-found",
            optional: false,
            reference: "VE/26/V581",
            narration: "Being imprest booked from 23-11-2026 to 29-11-2026",
        });

        const result = await service.postVoucher(1470);

        expect(result.status).toBe("posted");
        expect(result.tallyVoucherGuid).toBe("guid-found");
        expect(store.recordPosted).toHaveBeenCalledWith(expect.objectContaining({ status: "posted" }));
        expect(store.recordFailure).not.toHaveBeenCalled();
    });

    it("records posted_optional when the lookup finds an optional voucher", async () => {
        const { service, client, store } = buildService();

        client.postVouchers.mockRejectedValue(new TallyTimeout("timed out"));
        client.findVoucher.mockResolvedValue({
            date: "20261123",
            voucherNumber: "VE/26/V581",
            voucherType: "Journal",
            guid: "guid-found",
            optional: true,
            reference: "VE/26/V581",
            narration: "Being imprest booked from 23-11-2026 to 29-11-2026",
        });

        const result = await service.postVoucher(1470);

        expect(result.status).toBe("posted_optional");
        expect(store.recordPosted).toHaveBeenCalledWith(expect.objectContaining({ status: "posted_optional" }));
    });

    it("records failed on a definite Tally line error without a lookup", async () => {
        const { service, client, store } = buildService();

        client.postVouchers.mockRejectedValue(new TallyLineError("LEDGER does not exist"));

        const result = await service.postVoucher(1470);

        expect(result.status).toBe("failed");
        expect(result.errorCode).toBe("LINE_ERROR");
        expect(client.findVoucher).not.toHaveBeenCalled();
        expect(store.recordFailure).toHaveBeenCalledWith(expect.objectContaining({ status: "failed", errorCode: "LINE_ERROR" }));
    });

    it("throws when the voucher does not exist", async () => {
        const { service } = buildService({ snapshot: null });

        await expect(service.postVoucher(999)).rejects.toBeInstanceOf(TallyValidationError);
    });

    it("throws when Tally is disabled", async () => {
        const { service } = buildService({ config: { ...config, enabled: false } });

        await expect(service.postVoucher(1470)).rejects.toBeInstanceOf(TallyDisabledError);
    });
});
