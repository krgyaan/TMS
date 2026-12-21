import { Inject, Injectable, Optional } from "@nestjs/common";
import { InjectQueue } from "@nestjs/bullmq";
import type { Queue } from "bullmq";
import { WINSTON_MODULE_PROVIDER } from "nest-winston";
import type { Logger } from "winston";
import type { TallyConfig } from "@/config/tally.config";
import { TallyDisabledError, TallyValidationError } from "../errors/tally.errors";
import { ImprestVoucherSource } from "../sources/imprest-voucher.source";
import { TALLY_CONFIG } from "../tally.constants";
import { TallyVoucherPreflightService } from "../preflight/tally-voucher-preflight.service";
import { TALLY_POST_VOUCHER_JOB } from "./tally-queue.constants";
import { TallySyncLedgerStore } from "./tally-sync-ledger.store";
import { QUEUE_NAMES } from "@/infra/queue/queue.constants";

const VOUCHER_JOB_ATTEMPTS = 3;
const VOUCHER_JOB_BACKOFF_MS = 30_000;
const STALE_QUEUE_CLAIM_MS = 2 * 60 * 1000;

export interface EnqueueVoucherResult {
    queued: boolean;
    jobId: string | null;
    reason?: string;
}

/**
 * Producer for the Tally voucher queue. Preflight runs before a job is created,
 * so a voucher with a missing/inactive ledger never reaches Tally.
 */
@Injectable()
export class TallyVoucherQueueService {
    constructor(
        @InjectQueue(QUEUE_NAMES.tallyVoucher) private readonly queue: Queue,
        private readonly source: ImprestVoucherSource,
        private readonly preflight: TallyVoucherPreflightService,
        private readonly store: TallySyncLedgerStore,
        @Inject(TALLY_CONFIG) private readonly config: TallyConfig,
        @Optional() @Inject(WINSTON_MODULE_PROVIDER) private readonly logger?: Logger
    ) {}

    async enqueue(voucherId: number): Promise<EnqueueVoucherResult> {
        const company = this.requireCompany();

        if (!this.queue) {
            throw new TallyValidationError("Tally voucher queue is not available");
        }

        const preflight = await this.preflight.check(voucherId);

        if (!preflight.ready) {
            const detail = preflight.problems.map(problem => problem.code).join(", ");

            throw new TallyValidationError(`Voucher ${preflight.voucherCode} failed preflight${detail ? `: ${detail}` : ""}`);
        }

        const snapshot = await this.source.getSnapshot(voucherId);

        if (!snapshot) {
            throw new TallyValidationError(`Voucher ${voucherId} not found`);
        }

        const existing = await this.store.findByVoucher(company, voucherId);

        if (existing?.status === "unknown_outcome") {
            throw new TallyValidationError("A previous post has an unknown outcome; run Tally reconciliation before retrying");
        }

        const attempts = existing?.attempts ?? 0;
        const marked = await this.store.tryMarkQueued({
            company,
            voucherId,
            fingerprint: snapshot.fingerprint,
            amountPaise: snapshot.totalPaise,
            attempts,
        });

        if (!marked) {
            return { queued: false, jobId: null, reason: "Voucher is already queued, processing, posted, or awaiting reconciliation" };
        }

        const jobId = this.jobIdFor(voucherId, snapshot.fingerprint, attempts);

        try {
            return { queued: true, jobId: await this.publishClaimedJob(voucherId, jobId) };
        } catch (error) {
            await this.store.recordFailure({
                company,
                voucherId,
                fingerprint: snapshot.fingerprint,
                amountPaise: snapshot.totalPaise,
                status: "failed",
                errorCode: "QUEUE_ERROR",
                attempts,
            });

            throw error;
        }
    }

    /**
     * Re-publishes stale `queued` claims that were committed before a crash
     * prevented BullMQ publication. Deterministic job ids make this safe to
     * run concurrently with the original producer and across replicas.
     */
    async recoverStaleClaims(olderThanMs = STALE_QUEUE_CLAIM_MS): Promise<number> {
        if (!this.config.enabled || !this.config.company || !this.queue) {
            return 0;
        }

        const company = this.config.company;
        const rows = await this.store.listStaleQueued(company, new Date(Date.now() - olderThanMs));
        let recovered = 0;

        for (const row of rows) {
            const voucherId = Number(row.entityId);

            if (!Number.isInteger(voucherId) || voucherId <= 0) {
                this.logger?.warn("Skipping stale Tally queue claim with invalid voucher id", { entityId: row.entityId });
                continue;
            }

            const jobId = this.jobIdFor(voucherId, row.sourceFingerprint, row.attempts);

            try {
                const publishedId = await this.publishClaimedJob(voucherId, jobId);
                recovered += 1;
                this.logger?.info("Recovered stale Tally voucher queue claim", { voucherId, jobId: publishedId });
            } catch (error) {
                // Keep the row queued so the next recovery sweep can retry
                // instead of stranding it in another non-publishable state.
                this.logger?.error("Failed to recover stale Tally queue claim", {
                    voucherId,
                    error: error instanceof Error ? error.message : String(error),
                });
            }
        }

        return recovered;
    }

    private jobIdFor(voucherId: number, fingerprint: string, attempts: number): string {
        return `tally-voucher-${voucherId}-${fingerprint}-${attempts}`;
    }

    private async publishClaimedJob(voucherId: number, jobId: string): Promise<string> {
        const queue = this.queue;

        if (!queue) {
            throw new TallyValidationError("Tally voucher queue is not available");
        }

        await this.removeTerminalJob(jobId);

        const job = await queue.add(
            TALLY_POST_VOUCHER_JOB,
            { voucherId },
            {
                jobId,
                attempts: VOUCHER_JOB_ATTEMPTS,
                backoff: { type: "exponential", delay: VOUCHER_JOB_BACKOFF_MS },
            }
        );

        if (!job) {
            throw new TallyValidationError("Tally voucher queue did not accept the job");
        }

        return String(job.id ?? jobId);
    }

    private async removeTerminalJob(jobId: string): Promise<void> {
        const queue = this.queue;

        if (!queue) {
            return;
        }

        const getJob = (queue as Partial<Queue>).getJob;

        if (typeof getJob !== "function") {
            return;
        }

        const existing = await getJob.call(queue, jobId);

        if (!existing) {
            return;
        }

        const state = await existing.getState();

        if (state === "completed" || state === "failed") {
            await existing.remove();
        }
    }

    private requireCompany(): string {
        if (!this.config.enabled || !this.config.company) {
            throw new TallyDisabledError();
        }

        return this.config.company;
    }
}
