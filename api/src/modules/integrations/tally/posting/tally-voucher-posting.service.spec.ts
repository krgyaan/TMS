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

    it("blocks a posted voucher whose source data changed", async () => {
        const { service, client } = buildService({ existing: postedRow({ sourceFingerprint: "old-fingerprint" }) });

        const result = await service.postVoucher(1470);

        expect(result.status).toBe("blocked");
        expect(result.message).toMatch(/source data has changed/);
        expect(client.postVouchers).not.toHaveBeenCalled();
    });

    it("posts, records the sync ledger and returns the Tally GUID", async () => {
        const { service, client, store } = buildService();

        client.postVouchers.mockResolvedValue(importResult());
        client.findVoucher.mockResolvedValue({ date: "20261123", voucherNumber: "VE/26/V581", voucherType: "Journal", guid: "guid-1" });

        const result = await service.postVoucher(1470);

        expect(result.status).toBe("posted");
        expect(result.tallyVoucherNumber).toBe("VE/26/V581");
        expect(result.tallyVoucherGuid).toBe("guid-1");
        expect(client.postVouchers).toHaveBeenCalledWith([expect.stringContaining("<VOUCHERNUMBER>VE/26/V581</VOUCHERNUMBER>")]);
        expect(store.recordPosted).toHaveBeenCalledWith(expect.objectContaining({ voucherId: 1470, attempts: 1, fingerprint: "test-fingerprint", tallyVoucherGuid: "guid-1" }));
    });

    it("records posted when Tally reports the voucher already exists", async () => {
        const { service, client, store } = buildService();

        client.postVouchers.mockResolvedValue(importResult({ created: 0, errors: 1, alreadyExists: true, lineErrors: ["Voucher already exists"] }));
        client.findVoucher.mockResolvedValue(null);

        const result = await service.postVoucher(1470);

        expect(result.status).toBe("posted");
        expect(result.message).toMatch(/already existed/);
        expect(store.recordPosted).toHaveBeenCalledWith(expect.objectContaining({ tallyVoucherNumber: "VE/26/V581", tallyVoucherGuid: null }));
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
        client.findVoucher.mockResolvedValue({ date: "20261123", voucherNumber: "VE/26/V581", voucherType: "Journal", guid: "guid-found" });

        const result = await service.postVoucher(1470);

        expect(result.status).toBe("posted");
        expect(result.tallyVoucherGuid).toBe("guid-found");
        expect(store.recordPosted).toHaveBeenCalled();
        expect(store.recordFailure).not.toHaveBeenCalled();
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
