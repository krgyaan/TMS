import type { TallyConfig } from "@/config/tally.config";
import type { TallyClient, TallyLogger } from "../client/tally.client";
import type { ImprestVoucherSource } from "../sources/imprest-voucher.source";
import type { VoucherSnapshot } from "../sources/voucher-snapshot.builder";
import type { TallyVoucherRecord } from "../xml/response-parser";
import { TallyVoucherReconciler } from "./tally-voucher-reconciler";
import type { TallySyncLedgerRow, TallySyncLedgerStore } from "./tally-sync-ledger.store";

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
    lines: [{ imprestId: 12566, ledger: "X", ledgerGroup: "Y", costCentre: "Z", amountPaise: 97200 }],
    totalPaise: 97200,
    storedAmountPaise: 97200,
    fingerprint: "test-fingerprint",
    legacyFingerprint: "test-fingerprint-legacy",
    postable: true,
    problems: [],
    ...overrides,
});

const unknownRow = (overrides: Partial<TallySyncLedgerRow> = {}): TallySyncLedgerRow => ({
    entityId: "1470",
    status: "unknown_outcome",
    sourceFingerprint: "test-fingerprint",
    amountPaise: 97200,
    attempts: 1,
    ...overrides,
});

function buildReconciler(options: { snapshot?: VoucherSnapshot | null; rows?: TallySyncLedgerRow[] } = {}) {
    const source = { getSnapshot: jest.fn().mockResolvedValue(options.snapshot === undefined ? snapshot() : options.snapshot) };
    const client = { findVoucher: jest.fn<Promise<TallyVoucherRecord | null>, [{ voucherNumber: string; date: string; voucherType?: string }]>() };
    const store = {
        listByStatus: jest.fn().mockResolvedValue(options.rows ?? [unknownRow()]),
        recordPosted: jest.fn().mockResolvedValue(undefined),
        recordFailure: jest.fn().mockResolvedValue(undefined),
    };

    client.findVoucher.mockResolvedValue(null);

    const reconciler = new TallyVoucherReconciler(
        source as unknown as ImprestVoucherSource,
        client as unknown as TallyClient,
        store as unknown as TallySyncLedgerStore,
        config,
        logger
    );

    return { reconciler, source, client, store };
}

describe("TallyVoucherReconciler", () => {
    it("marks a voucher posted when Tally has it", async () => {
        const { reconciler, client, store } = buildReconciler();
        client.findVoucher.mockResolvedValue({
            date: "20261123",
            voucherNumber: "VE/26/V581",
            voucherType: "Journal",
            guid: "guid-1",
            optional: false,
            reference: "VE/26/V581",
            narration: "Being imprest booked from 23-11-2026 to 29-11-2026",
        });

        const results = await reconciler.reconcileUnknownOutcomes();

        expect(results).toEqual([expect.objectContaining({ voucherId: 1470, status: "posted", tallyVoucherGuid: "guid-1" })]);
        expect(store.recordPosted).toHaveBeenCalledWith(
            expect.objectContaining({ voucherId: 1470, fingerprint: "test-fingerprint", tallyVoucherGuid: "guid-1", status: "posted" })
        );
        expect(store.recordFailure).not.toHaveBeenCalled();
    });

    it("marks a voucher posted_optional when Tally has it as optional", async () => {
        const { reconciler, client, store } = buildReconciler();
        client.findVoucher.mockResolvedValue({
            date: "20261123",
            voucherNumber: "VE/26/V581",
            voucherType: "Journal",
            guid: "guid-1",
            optional: true,
            reference: "VE/26/V581",
            narration: "Being imprest booked from 23-11-2026 to 29-11-2026",
        });

        const results = await reconciler.reconcileUnknownOutcomes();

        expect(results[0].status).toBe("posted_optional");
        expect(store.recordPosted).toHaveBeenCalledWith(expect.objectContaining({ status: "posted_optional" }));
    });

    it("flips a regularized optional voucher to posted", async () => {
        const { reconciler, client, store } = buildReconciler({ rows: [unknownRow({ status: "posted_optional" })] });
        client.findVoucher.mockResolvedValue({
            date: "20261123",
            voucherNumber: "1",
            voucherType: "Journal",
            guid: "guid-1",
            optional: false,
            reference: "VE/26/V581",
            narration: "Being imprest booked from 23-11-2026 to 29-11-2026",
        });

        const results = await reconciler.reconcileUnknownOutcomes();

        expect(results[0].status).toBe("posted");
        expect(results[0].message).toMatch(/regularized/);
        expect(store.recordPosted).toHaveBeenCalledWith(expect.objectContaining({ status: "posted" }));
    });

    it("keeps a still-optional voucher as posted_optional and refreshes its number", async () => {
        const { reconciler, client, store } = buildReconciler({ rows: [unknownRow({ status: "posted_optional" })] });
        client.findVoucher.mockResolvedValue({
            date: "20261123",
            voucherNumber: "2",
            voucherType: "Journal",
            guid: "guid-2",
            optional: true,
            reference: "VE/26/V581",
            narration: "Being imprest booked from 23-11-2026 to 29-11-2026",
        });

        const results = await reconciler.reconcileUnknownOutcomes();

        expect(results[0].status).toBe("posted_optional");
        expect(store.recordPosted).toHaveBeenCalledWith(expect.objectContaining({ status: "posted_optional", tallyVoucherNumber: "2" }));
    });

    it("leaves an optional voucher unchanged when Tally cannot find it", async () => {
        const { reconciler, store } = buildReconciler({ rows: [unknownRow({ status: "posted_optional" })] });

        const results = await reconciler.reconcileUnknownOutcomes();

        expect(results[0].status).toBe("skipped");
        expect(store.recordFailure).not.toHaveBeenCalled();
        expect(store.recordPosted).not.toHaveBeenCalled();
    });

    it("marks a voucher failed when Tally does not have it", async () => {
        const { reconciler, store } = buildReconciler();

        const results = await reconciler.reconcileUnknownOutcomes();

        expect(results[0].status).toBe("failed");
        expect(store.recordFailure).toHaveBeenCalledWith(expect.objectContaining({ status: "failed", errorCode: "NOT_FOUND" }));
        expect(store.recordPosted).not.toHaveBeenCalled();
    });

    it("does not write in dry-run mode", async () => {
        const { reconciler, client, store } = buildReconciler();
        client.findVoucher.mockResolvedValue({
            date: "20261123",
            voucherNumber: "VE/26/V581",
            voucherType: "Journal",
            guid: "guid-1",
            optional: false,
            reference: "VE/26/V581",
            narration: "Being imprest booked from 23-11-2026 to 29-11-2026",
        });

        const results = await reconciler.reconcileUnknownOutcomes({ dryRun: true });

        expect(results[0].status).toBe("posted");
        expect(store.recordPosted).not.toHaveBeenCalled();
        expect(store.recordFailure).not.toHaveBeenCalled();
    });

    it("marks failed when the voucher cannot be loaded", async () => {
        const { reconciler, store } = buildReconciler({ snapshot: null });

        const results = await reconciler.reconcileUnknownOutcomes();

        expect(results[0].status).toBe("failed");
        expect(store.recordFailure).toHaveBeenCalledWith(expect.objectContaining({ errorCode: "VOUCHER_NOT_FOUND" }));
    });

    it("reports invalid entity ids without querying Tally", async () => {
        const { reconciler, source, client } = buildReconciler({ rows: [unknownRow({ entityId: "not-a-number" })] });

        const results = await reconciler.reconcileUnknownOutcomes();

        expect(results[0]).toEqual(expect.objectContaining({ status: "failed" }));
        expect(source.getSnapshot).not.toHaveBeenCalled();
        expect(client.findVoucher).not.toHaveBeenCalled();
    });
});
