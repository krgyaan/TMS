import { Inject, Injectable, OnModuleDestroy, OnModuleInit, Optional } from "@nestjs/common";
import { Processor, WorkerHost, OnWorkerEvent } from "@nestjs/bullmq";
import { Job } from "bullmq";
import type IORedis from "ioredis";
import { ConfigService } from "@nestjs/config";
import { WINSTON_MODULE_PROVIDER } from "nest-winston";
import { Logger } from "winston";
import type { TallyConfig } from "@/config/tally.config";
import { startHeartbeat, type HeartbeatHandle } from "@/infra/queue/worker-heartbeat";
import { QUEUE_DEFINITION_BY_NAME, QUEUE_NAMES } from "@/infra/queue/queue.constants";
import { REDIS_CONNECTION } from "@/infra/redis/redis.module";
import { TallyLedgersService } from "../ledgers/tally-ledgers.service";
import { TallyVoucherPreflightService } from "../preflight/tally-voucher-preflight.service";
import { TallyVoucherPostingService } from "./tally-voucher-posting.service";
import { TALLY_POST_VOUCHER_JOB, TALLY_RECONCILE_JOB, TALLY_SYNC_LEDGERS_JOB } from "./tally-queue.constants";
import { TallyVoucherReconciler } from "./tally-voucher-reconciler";
import { TallySyncLedgerStore } from "./tally-sync-ledger.store";
import { ImprestVoucherSource } from "../sources/imprest-voucher.source";
import type { VoucherSnapshot } from "../sources/voucher-snapshot.builder";
import { TALLY_CONFIG } from "../tally.constants";
import { TallyDisabledError, TallyValidationError } from "../errors/tally.errors";

type TallyJobData = { voucherId?: number; company?: string };

@Processor(QUEUE_NAMES.tallyVoucher, { concurrency: 1, lockDuration: 300_000 })
@Injectable()
export class TallyVoucherWorker extends WorkerHost implements OnModuleInit, OnModuleDestroy {
    private heartbeat?: HeartbeatHandle;

    constructor(
        private readonly configService: ConfigService,
        private readonly source: ImprestVoucherSource,
        private readonly preflight: TallyVoucherPreflightService,
        private readonly posting: TallyVoucherPostingService,
        private readonly store: TallySyncLedgerStore,
        private readonly reconciler: TallyVoucherReconciler,
        private readonly ledgers: TallyLedgersService,
        @Inject(TALLY_CONFIG) private readonly config: TallyConfig,
        @Inject(WINSTON_MODULE_PROVIDER) private readonly logger: Logger,
        @Optional() @Inject(REDIS_CONNECTION) private readonly redis?: IORedis | null,
    ) {
        super();
    }

    onModuleInit(): void {
        const host = this.configService.get<string>("redis.host") || "127.0.0.1";
        const port = this.configService.get<number>("redis.port") || 6379;
        const def = QUEUE_DEFINITION_BY_NAME.get(QUEUE_NAMES.tallyVoucher);

        this.heartbeat = startHeartbeat({
            key: def?.heartbeatKey ?? "worker:tally",
            queue: QUEUE_NAMES.tallyVoucher,
            redis: this.redis,
            host,
            port,
        });

        this.logger.info("Tally voucher worker started", { queue: QUEUE_NAMES.tallyVoucher });
    }

    onModuleDestroy(): void {
        this.heartbeat?.stop();
    }

    async process(job: Job<TallyJobData>): Promise<unknown> {
        return this.processJob(job);
    }

    @OnWorkerEvent("failed")
    onFailed(job: Job<TallyJobData> | undefined, error: Error): void {
        this.logger.error("Tally queue job failed", {
            jobId: job?.id,
            jobName: job?.name,
            attemptsMade: job?.attemptsMade,
            error: error.message,
        });
    }

    @OnWorkerEvent("error")
    onError(error: Error): void {
        this.logger.error("BullMQ worker error", {
            queue: QUEUE_NAMES.tallyVoucher,
            error: error.message,
        });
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
        const attempts = job.attemptsMade + 1;
        const maxAttempts = job.opts.attempts ?? 1;
        const terminalAttempt = attempts >= maxAttempts;
        let phase: "unclaimed" | "posting" | "reconciling" = "unclaimed";
        let snapshot: VoucherSnapshot | null | undefined;

        try {
            const existing = await this.store.findByVoucher(company, voucherId);

            // On every activation, an in-flight row means a previous worker
            // attempt stopped after claiming it. It may have reached Tally, so
            // never resend blindly: defer to reconciliation.
            if (existing?.status === "processing") {
                phase = "reconciling";

                await this.store.recordFailure({
                    company,
                    voucherId,
                    fingerprint: existing.sourceFingerprint,
                    amountPaise: existing.amountPaise,
                    status: "unknown_outcome",
                    errorCode: "INTERRUPTED",
                    attempts: existing.attempts,
                });

                this.logger.warn("Tally voucher attempt deferred to reconciliation", { voucherId });

                return { voucherId, status: "unknown_outcome", reason: "INTERRUPTED" };
            }

            snapshot = await this.source.getSnapshot(voucherId);

            if (!snapshot) {
                throw new TallyValidationError(`Voucher ${voucherId} not found`);
            }

            const preflight = await this.preflight.checkSnapshot(snapshot);

            if (!preflight.ready) {
                const detail = preflight.problems.map(problem => problem.code).join(", ");

                await this.store.failQueued(company, voucherId, "PREFLIGHT_FAILED");

                this.logger.warn("Tally voucher blocked by preflight", { voucherId, problems: detail });

                return { voucherId, status: "failed", reason: "PREFLIGHT_FAILED", detail };
            }

            await this.store.markProcessing(company, voucherId);
            phase = "posting";

            const result = await this.posting.postVoucher(voucherId);

            if (result.status === "refused" || result.status === "blocked") {
                await this.store.failQueued(company, voucherId, result.status.toUpperCase());
            }

            return result;
        } catch (error) {
            if (terminalAttempt && phase !== "reconciling") {
                try {
                    if (phase === "posting") {
                        // The throw may have happened after Tally accepted the
                        // voucher, so keep the safe terminal state and let
                        // reconciliation decide.
                        await this.store.recordFailure({
                            company,
                            voucherId,
                            fingerprint: snapshot?.fingerprint ?? "",
                            amountPaise: snapshot?.totalPaise ?? 0,
                            status: "unknown_outcome",
                            errorCode: "WORKER_ERROR",
                            attempts,
                        });
                    } else {
                        // No post was attempted; only fail the unclaimed row.
                        // The store predicate leaves posted/unknown rows alone.
                        await this.store.failQueued(company, voucherId, "WORKER_ERROR");
                    }
                } catch (recoveryError) {
                    this.logger.error("Tally worker failed to record terminal state", {
                        voucherId,
                        phase,
                        error: recoveryError instanceof Error ? recoveryError.message : String(recoveryError),
                    });
                }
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
