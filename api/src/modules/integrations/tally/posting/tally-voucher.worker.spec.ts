import type { Job } from "bullmq";
import type { Logger } from "winston";
import type { TallyConfig } from "@/config/tally.config";
import { TALLY_RECONCILE_JOB, TALLY_SYNC_LEDGERS_JOB } from "./tally-queue.constants";
import { TallyVoucherWorker } from "./tally-voucher.worker";

const config: TallyConfig = {
    enabled: true,
    baseUrl: "https://tally.example.com",
    authToken: "token",
    company: "VEPL 2025-26",
    caCertificate: null,
    connectTimeoutMs: 5000,
    httpTimeoutMs: 30000,
    rateLimitRps: 2,
    maxConcurrency: 1,
    maxRetries: 3,
    retryBaseDelayMs: 500,
    voucherOptional: true,
    voucherQueueEnabled: true,
};

const snapshot = { voucherId: 42, voucherCode: "VE/26/V042", fingerprint: "fp", totalPaise: 1000, postable: true, problems: [] };

function build(overrides: { ready?: boolean } = {}) {
    const configService = { get: jest.fn() };
    const source = { getSnapshot: jest.fn().mockResolvedValue(snapshot) };
    const preflight = {
        checkSnapshot: jest.fn().mockResolvedValue({
            voucherId: 42,
            voucherCode: snapshot.voucherCode,
            ready: overrides.ready ?? true,
            problems: overrides.ready === false ? [{ code: "MISSING_TALLY_LEDGER", message: "Ledger missing" }] : [],
            ledgers: [],
        }),
    };
    const posting = { postVoucher: jest.fn().mockResolvedValue({ voucherId: 42, voucherCode: snapshot.voucherCode, status: "posted", message: "ok" }) };
    const store = {
        findByVoucher: jest.fn().mockResolvedValue(null),
        markProcessing: jest.fn(),
        failQueued: jest.fn(),
        recordFailure: jest.fn(),
    };
    const reconciler = { reconcileUnknownOutcomes: jest.fn().mockResolvedValue([]) };
    const ledgers = { sync: jest.fn().mockResolvedValue({}) };
    const logger = { info: jest.fn(), warn: jest.fn(), error: jest.fn() } as unknown as Logger;

    const worker = new TallyVoucherWorker(
        configService as never,
        source as never,
        preflight as never,
        posting as never,
        store as never,
        reconciler as never,
        ledgers as never,
        config,
        logger
    );

    return { worker, source, preflight, posting, store, reconciler, ledgers };
}

function job(name: string, data: Record<string, unknown> = {}, attemptsMade = 0): Job<{ voucherId?: number; company?: string }> {
    return { name, data, attemptsMade, opts: { attempts: 3 } } as unknown as Job<{ voucherId?: number; company?: string }>;
}

describe("TallyVoucherWorker", () => {
    it("posts a preflighted voucher", async () => {
        const { worker, store, posting } = build();

        await expect(worker.processJob(job("post-voucher", { voucherId: 42 }))).resolves.toMatchObject({ status: "posted" });
        expect(store.markProcessing).toHaveBeenCalledWith(config.company, 42);
        expect(posting.postVoucher).toHaveBeenCalledWith(42);
    });

    it("marks the queue row failed when preflight rejects the voucher", async () => {
        const { worker, store, posting } = build({ ready: false });

        await expect(worker.processJob(job("post-voucher", { voucherId: 42 }))).resolves.toMatchObject({
            status: "failed",
            reason: "PREFLIGHT_FAILED",
        });
        expect(store.failQueued).toHaveBeenCalledWith(config.company, 42, "PREFLIGHT_FAILED");
        expect(posting.postVoucher).not.toHaveBeenCalled();
    });

    it("rejects an invalid voucher id", async () => {
        const { worker } = build();

        await expect(worker.processJob(job("post-voucher", { voucherId: "abc" }))).rejects.toThrow(/Invalid voucher id/);
    });

    it("defers an in-flight row to reconciliation on any activation", async () => {
        const { worker, store, posting, source } = build();
        store.findByVoucher.mockResolvedValueOnce({
            status: "processing",
            sourceFingerprint: "stored-fp",
            amountPaise: 999,
            attempts: 1,
        });

        await expect(worker.processJob(job("post-voucher", { voucherId: 42 }))).resolves.toMatchObject({
            status: "unknown_outcome",
            reason: "INTERRUPTED",
        });
        expect(store.recordFailure).toHaveBeenCalledWith(
            expect.objectContaining({
                fingerprint: "stored-fp",
                amountPaise: 999,
                status: "unknown_outcome",
                errorCode: "INTERRUPTED",
                attempts: 1,
            })
        );
        expect(source.getSnapshot).not.toHaveBeenCalled();
        expect(posting.postVoucher).not.toHaveBeenCalled();
    });

    it("marks an unclaimed row failed when the terminal activation cannot load the snapshot", async () => {
        const { worker, store, source } = build();
        source.getSnapshot.mockRejectedValueOnce(new Error("db down"));

        await expect(worker.processJob(job("post-voucher", { voucherId: 42 }, 2))).rejects.toThrow("db down");
        expect(store.failQueued).toHaveBeenCalledWith(config.company, 42, "WORKER_ERROR");
        expect(store.recordFailure).not.toHaveBeenCalled();
    });

    it("does not mark an unclaimed row failed while retries remain", async () => {
        const { worker, store, source } = build();
        source.getSnapshot.mockRejectedValueOnce(new Error("db down"));

        await expect(worker.processJob(job("post-voucher", { voucherId: 42 }, 0))).rejects.toThrow("db down");
        expect(store.failQueued).not.toHaveBeenCalled();
    });

    it("records unknown_outcome when a terminal posting attempt throws", async () => {
        const { worker, store, posting } = build();
        posting.postVoucher.mockRejectedValueOnce(new Error("worker crashed"));

        await expect(worker.processJob(job("post-voucher", { voucherId: 42 }, 2))).rejects.toThrow("worker crashed");
        expect(store.recordFailure).toHaveBeenCalledWith(
            expect.objectContaining({
                fingerprint: snapshot.fingerprint,
                amountPaise: snapshot.totalPaise,
                status: "unknown_outcome",
                errorCode: "WORKER_ERROR",
                attempts: 3,
            })
        );
    });

    it("runs the reconcile job", async () => {
        const { worker, reconciler } = build();

        await worker.processJob(job(TALLY_RECONCILE_JOB));

        expect(reconciler.reconcileUnknownOutcomes).toHaveBeenCalled();
    });

    it("runs the ledger sync job", async () => {
        const { worker, ledgers } = build();

        await worker.processJob(job(TALLY_SYNC_LEDGERS_JOB));

        expect(ledgers.sync).toHaveBeenCalledWith(config.company);
    });

    it("rejects an unknown job name", async () => {
        const { worker } = build();

        await expect(worker.processJob(job("unknown"))).rejects.toThrow(/Unknown Tally queue job/);
    });
});
