import type { Queue } from "bullmq";
import type { TallyConfig } from "@/config/tally.config";
import { TallyValidationError } from "../errors/tally.errors";
import { TallyVoucherQueueService } from "./tally-voucher-queue.service";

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

const snapshot = {
    voucherId: 42,
    voucherCode: "VE/26/V042",
    fingerprint: "fp",
    totalPaise: 10_000,
    problems: [],
    postable: true,
};

function build(overrides: { ready?: boolean; marked?: boolean; existing?: unknown; stale?: unknown[]; existingJob?: unknown } = {}) {
    const queueAdd = jest.fn().mockResolvedValue({ id: "job-1" });
    const queueGetJob = jest.fn().mockResolvedValue(overrides.existingJob ?? null);
    const queue = { add: queueAdd, getJob: queueGetJob } as unknown as Queue;
    const source = { getSnapshot: jest.fn().mockResolvedValue(snapshot) };
    const preflight = {
        check: jest.fn().mockResolvedValue({
            voucherId: 42,
            voucherCode: snapshot.voucherCode,
            ready: overrides.ready ?? true,
            problems: overrides.ready === false ? [{ code: "MISSING_TALLY_LEDGER", message: "Ledger missing" }] : [],
            ledgers: [],
        }),
    };
    const store = {
        findByVoucher: jest.fn().mockResolvedValue(overrides.existing ?? null),
        tryMarkQueued: jest.fn().mockResolvedValue(overrides.marked ?? true),
        recordFailure: jest.fn().mockResolvedValue(undefined),
        listStaleQueued: jest.fn().mockResolvedValue(overrides.stale ?? []),
    };

    const service = new TallyVoucherQueueService(queue, source as never, preflight as never, store as never, config);

    return { service, queueAdd, queueGetJob, source, preflight, store };
}

describe("TallyVoucherQueueService", () => {
    it("rejects a voucher that fails preflight without enqueueing", async () => {
        const { service, queueAdd } = build({ ready: false });

        await expect(service.enqueue(42)).rejects.toBeInstanceOf(TallyValidationError);
        expect(queueAdd).not.toHaveBeenCalled();
    });

    it("does not enqueue the same voucher twice", async () => {
        const { service, queueAdd } = build({ marked: false });

        await expect(service.enqueue(42)).resolves.toEqual({
            queued: false,
            jobId: null,
            reason: "Voucher is already queued, processing, posted, or awaiting reconciliation",
        });
        expect(queueAdd).not.toHaveBeenCalled();
    });

    it("enqueues a preflighted voucher", async () => {
        const { service, queueAdd, store } = build();

        await expect(service.enqueue(42)).resolves.toEqual({ queued: true, jobId: "job-1" });
        expect(store.tryMarkQueued).toHaveBeenCalledWith({
            company: config.company,
            voucherId: 42,
            fingerprint: snapshot.fingerprint,
            amountPaise: snapshot.totalPaise,
            attempts: 0,
        });
        expect(queueAdd).toHaveBeenCalledTimes(1);

        const [jobName, jobData, jobOptions] = queueAdd.mock.calls[0] as [string, { voucherId: number }, { jobId: string }];
        expect(jobName).toBe("post-voucher");
        expect(jobData).toEqual({ voucherId: 42 });
        expect(queueAdd.mock.calls[0]?.[2]).toMatchObject({
            jobId: "tally-voucher-42-fp-0",
            attempts: 3,
        });
    });

    it("removes a retained terminal job before retrying the same deterministic job id", async () => {
        const existingJob = { getState: jest.fn().mockResolvedValue("failed"), remove: jest.fn().mockResolvedValue(undefined) };
        const { service, queueAdd } = build({ existingJob });

        await service.enqueue(42);

        expect(existingJob.remove).toHaveBeenCalled();
        expect(queueAdd).toHaveBeenCalled();
    });

    it("recovers a stale queued claim without changing its identity", async () => {
        const { service, queueAdd, store } = build({
            stale: [{ entityId: "42", sourceFingerprint: "fp", amountPaise: 10_000, attempts: 1, status: "queued" }],
        });

        await expect(service.recoverStaleClaims(0)).resolves.toBe(1);
        expect(store.listStaleQueued).toHaveBeenCalledWith(config.company, expect.any(Date));
        expect(queueAdd).toHaveBeenCalledWith(
            "post-voucher",
            { voucherId: 42 },
            expect.objectContaining({ jobId: "tally-voucher-42-fp-1" })
        );
    });

    it("leaves a stale claim queued when republishing fails", async () => {
        const { service, queueAdd, store } = build({
            stale: [{ entityId: "42", sourceFingerprint: "fp", amountPaise: 10_000, attempts: 0, status: "queued" }],
        });
        queueAdd.mockRejectedValueOnce(new Error("redis down"));

        await expect(service.recoverStaleClaims(0)).resolves.toBe(0);
        expect(store.recordFailure).not.toHaveBeenCalled();
    });

    it("rejects an unknown outcome before queueing", async () => {
        const { service, queueAdd } = build({ existing: { status: "unknown_outcome", attempts: 1 } });

        await expect(service.enqueue(42)).rejects.toBeInstanceOf(TallyValidationError);
        expect(queueAdd).not.toHaveBeenCalled();
    });

    it("marks the row failed when enqueueing fails", async () => {
        const { service, queueAdd, store } = build();
        queueAdd.mockRejectedValueOnce(new Error("redis down"));

        await expect(service.enqueue(42)).rejects.toThrow("redis down");
        expect(store.recordFailure).toHaveBeenCalledWith(
            expect.objectContaining({
                voucherId: 42,
                status: "failed",
                errorCode: "QUEUE_ERROR",
            })
        );
    });
});
