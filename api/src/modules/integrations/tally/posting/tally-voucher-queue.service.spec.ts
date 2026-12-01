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

function build(overrides: { ready?: boolean; marked?: boolean; existing?: unknown } = {}) {
    const queueAdd = jest.fn().mockResolvedValue({ id: "job-1" });
    const queue = { add: queueAdd } as unknown as Queue;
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
    };

    const service = new TallyVoucherQueueService(queue, source as never, preflight as never, store as never, config);

    return { service, queueAdd, source, preflight, store };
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
            reason: "Voucher is already queued, processing, or posted",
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
        expect(jobOptions.jobId).toContain("tally-voucher-42-fp");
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
