import { Inject, Injectable, OnModuleInit } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Job, Worker } from "bullmq";
import { WINSTON_MODULE_PROVIDER } from "nest-winston";
import { Logger } from "winston";
import type { TallyConfig } from "@/config/tally.config";
import { startHeartbeat } from "@/infra/queue/worker-heartbeat";
import { TallyLedgersService } from "../ledgers/tally-ledgers.service";
import { TallyVoucherPreflightService } from "../preflight/tally-voucher-preflight.service";
import { TallyVoucherPostingService } from "./tally-voucher-posting.service";
import { TALLY_POST_VOUCHER_JOB, TALLY_RECONCILE_JOB, TALLY_SYNC_LEDGERS_JOB, TALLY_VOUCHER_QUEUE_NAME } from "./tally-queue.constants";
import { TallyVoucherReconciler } from "./tally-voucher-reconciler";
import { TallySyncLedgerStore } from "./tally-sync-ledger.store";
import { ImprestVoucherSource } from "../sources/imprest-voucher.source";
import { TALLY_CONFIG } from "../tally.constants";
import { TallyDisabledError, TallyValidationError } from "../errors/tally.errors";

type TallyJobData = { voucherId?: number; company?: string };

@Injectable()
export class TallyVoucherWorker implements OnModuleInit {
    constructor(
        private readonly configService: ConfigService,
        private readonly source: ImprestVoucherSource,
        private readonly preflight: TallyVoucherPreflightService,
        private readonly posting: TallyVoucherPostingService,
        private readonly store: TallySyncLedgerStore,
        private readonly reconciler: TallyVoucherReconciler,
        private readonly ledgers: TallyLedgersService,
        @Inject(TALLY_CONFIG) private readonly config: TallyConfig,
        @Inject(WINSTON_MODULE_PROVIDER) private readonly logger: Logger
    ) {}

    onModuleInit(): void {
        const host = this.configService.get<string>("redis.host") || "127.0.0.1";
        const port = this.configService.get<number>("redis.port") || 6379;

        startHeartbeat({ key: "worker:tally", host, port, queue: TALLY_VOUCHER_QUEUE_NAME });

        const worker = new Worker<TallyJobData>(TALLY_VOUCHER_QUEUE_NAME, async job => this.processJob(job), {
            connection: { host, port, maxRetriesPerRequest: null },
            concurrency: 1,
            lockDuration: 300_000,
        });

        worker.on("failed", (job, error) => {
            this.logger.error("Tally queue job failed", {
                jobId: job?.id,
                jobName: job?.name,
                attemptsMade: job?.attemptsMade,
                error: error.message,
            });
        });

        worker.on("error", () => {
            // Suppress unhandled error crash when Redis is offline in local development
        });

        this.logger.info("Tally voucher worker started", { queue: TALLY_VOUCHER_QUEUE_NAME });
    }

    async processJob(job: Job<TallyJobData>): Promise<unknown> {
        switch (job.name) {
            case TALLY_POST_VOUCHER_JOB:
                return this.processVoucher(job);
            case TALLY_RECONCILE_JOB:
                return this.reconciler.reconcileUnknownOutcomes();
            case TALLY_SYNC_LEDGERS_JOB:
                return this.ledgers.sync(this.requireCompany());
            default:
                throw new Error(`Unknown Tally queue job: ${job.name}`);
        }
    }

    private async processVoucher(job: Job<TallyJobData>) {
        const voucherId = Number(job.data?.voucherId);

        if (!Number.isInteger(voucherId) || voucherId <= 0) {
            throw new TallyValidationError(`Invalid voucher id in Tally queue job: ${String(job.data?.voucherId)}`);
        }

        const company = this.requireCompany();
        const snapshot = await this.source.getSnapshot(voucherId);

        if (!snapshot) {
            throw new TallyValidationError(`Voucher ${voucherId} not found`);
        }

        const preflight = await this.preflight.checkSnapshot(snapshot);

        // A retry means the previous worker attempt stopped after claiming the
        // row. It may have reached Tally, so never resend blindly: defer to the
        // reconciler, which looks the voucher up before changing state.
        if (job.attemptsMade > 0) {
            const existing = await this.store.findByVoucher(company, voucherId);

            if (existing?.status === "processing") {
                await this.store.recordFailure({
                    company,
                    voucherId,
                    fingerprint: snapshot.fingerprint,
                    amountPaise: snapshot.totalPaise,
                    status: "unknown_outcome",
                    errorCode: "INTERRUPTED",
                    attempts: existing.attempts,
                });

                this.logger.warn("Tally voucher retry deferred to reconciliation", { voucherId });

                return { voucherId, status: "unknown_outcome", reason: "INTERRUPTED" };
            }
        }

        if (!preflight.ready) {
            const detail = preflight.problems.map(problem => problem.code).join(", ");

            await this.store.failQueued(company, voucherId, "PREFLIGHT_FAILED");

            this.logger.warn("Tally voucher blocked by preflight", { voucherId, problems: detail });

            return { voucherId, status: "failed", reason: "PREFLIGHT_FAILED", detail };
        }

        await this.store.markProcessing(company, voucherId);

        try {
            const result = await this.posting.postVoucher(voucherId);

            if (result.status === "refused" || result.status === "blocked") {
                await this.store.failQueued(company, voucherId, result.status.toUpperCase());
            }

            return result;
        } catch (error) {
            const attempts = job.attemptsMade + 1;
            const maxAttempts = job.opts.attempts ?? 1;

            if (attempts >= maxAttempts) {
                // The throw may have happened after Tally accepted the voucher,
                // so keep the safe terminal state and let reconciliation decide.
                await this.store.recordFailure({
                    company,
                    voucherId,
                    fingerprint: snapshot.fingerprint,
                    amountPaise: snapshot.totalPaise,
                    status: "unknown_outcome",
                    errorCode: "WORKER_ERROR",
                    attempts,
                });
            }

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
