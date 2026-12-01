import { Inject, Injectable, Optional } from "@nestjs/common";
import type { Queue } from "bullmq";
import type { TallyConfig } from "@/config/tally.config";
import { TallyDisabledError, TallyValidationError } from "../errors/tally.errors";
import { ImprestVoucherSource } from "../sources/imprest-voucher.source";
import { TALLY_CONFIG } from "../tally.constants";
import { TallyVoucherPreflightService } from "../preflight/tally-voucher-preflight.service";
import { TALLY_POST_VOUCHER_JOB, TALLY_VOUCHER_QUEUE } from "./tally-queue.constants";
import { TallySyncLedgerStore } from "./tally-sync-ledger.store";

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
        @Optional() @Inject(TALLY_VOUCHER_QUEUE) private readonly queue: Queue | null,
        private readonly source: ImprestVoucherSource,
        private readonly preflight: TallyVoucherPreflightService,
        private readonly store: TallySyncLedgerStore,
        @Inject(TALLY_CONFIG) private readonly config: TallyConfig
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
            return { queued: false, jobId: null, reason: "Voucher is already queued, processing, or posted" };
        }

        try {
            const job = await this.queue.add(
                TALLY_POST_VOUCHER_JOB,
                { voucherId },
                {
                    jobId: `tally-voucher-${voucherId}-${snapshot.fingerprint}-${Date.now()}`,
                    attempts: 3,
                    backoff: { type: "exponential", delay: 30_000 },
                }
            );

            if (!job) {
                throw new TallyValidationError("Tally voucher queue did not accept the job");
            }

            return { queued: true, jobId: String(job.id) };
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

    private requireCompany(): string {
        if (!this.config.enabled || !this.config.company) {
            throw new TallyDisabledError();
        }

        return this.config.company;
    }
}
