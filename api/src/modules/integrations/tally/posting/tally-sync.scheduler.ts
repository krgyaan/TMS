import { Inject, Injectable, Optional } from "@nestjs/common";
import { InjectQueue } from "@nestjs/bullmq";
import { Cron } from "@nestjs/schedule";
import type { Queue } from "bullmq";
import { sql } from "drizzle-orm";
import { WINSTON_MODULE_PROVIDER } from "nest-winston";
import { Logger } from "winston";
import type { TallyConfig } from "@/config/tally.config";
import { DRIZZLE } from "@/db/database.module";
import type { DbInstance } from "@db";
import { toIstIsoDate } from "../dates/ist-date";
import { TALLY_CONFIG } from "../tally.constants";
import { TALLY_RECONCILE_JOB, TALLY_SYNC_LEDGERS_JOB } from "./tally-queue.constants";
import { TallyVoucherQueueService } from "./tally-voucher-queue.service";
import { QUEUE_NAMES } from "@/infra/queue/queue.constants";

const RECONCILE_LOCK = "tally-reconcile-cron";
const LEDGER_SYNC_LOCK = "tally-ledger-sync-cron";
const RECONCILE_SLOT_MS = 10 * 60 * 1000;

/**
 * Periodic Tally maintenance jobs. Enqueueing is guarded by a Postgres
 * advisory lock, and the BullMQ job id is stable per time slot, so multiple
 * API replicas cannot run the same job twice.
 */
@Injectable()
export class TallySyncScheduler {
    constructor(
        @InjectQueue(QUEUE_NAMES.tallyVoucher) private readonly queue: Queue,
        @Inject(DRIZZLE) private readonly db: DbInstance,
        @Inject(TALLY_CONFIG) private readonly config: TallyConfig,
        @Inject(WINSTON_MODULE_PROVIDER) private readonly logger: Logger,
        @Optional() private readonly voucherQueue?: TallyVoucherQueueService
    ) {}

    /** Optional regularization: promotes optionals that were made regular in Tally. */
    @Cron("*/10 * * * *")
    async handleReconcile(): Promise<void> {
        const slot = Math.floor(Date.now() / RECONCILE_SLOT_MS);

        await this.recoverStaleClaims();
        await this.enqueue(TALLY_RECONCILE_JOB, `tally-reconcile-${slot}`, RECONCILE_LOCK);
    }

    private async recoverStaleClaims(): Promise<void> {
        if (!this.voucherQueue) {
            return;
        }

        try {
            const recovered = await this.voucherQueue.recoverStaleClaims();

            if (recovered > 0) {
                this.logger.info("Tally scheduler recovered stale voucher queue claims", { recovered });
            }
        } catch (error) {
            this.logger.error("Tally scheduler failed to recover stale voucher queue claims", {
                error: error instanceof Error ? error.message : String(error),
            });
        }
    }

    /** Refreshes `tally_ledgers` so preflight sees current masters. */
    @Cron("0 2 * * *")
    async handleLedgerSync(): Promise<void> {
        const day = toIstIsoDate(new Date());

        await this.enqueue(TALLY_SYNC_LEDGERS_JOB, `tally-sync-ledgers-${day}`, LEDGER_SYNC_LOCK);
    }

    private async enqueue(jobName: string, jobId: string, lockKey: string): Promise<void> {
        if (!this.config.enabled || !this.config.company) {
            return;
        }

        if (!this.queue) {
            this.logger.warn("Tally scheduler skipped; queue is not available", { jobName });
            return;
        }

        try {
            await this.db.transaction(async tx => {
                const { rows } = await tx.execute(sql`SELECT pg_try_advisory_xact_lock(hashtext(${lockKey})::bigint) AS locked`);

                if (!rows?.[0]?.locked) {
                    this.logger.info("Tally scheduler skipped; another run is in progress", { jobName });
                    return;
                }

                await this.queue!.add(jobName, {}, { jobId, removeOnComplete: { count: 100 }, removeOnFail: { count: 100 } });

                this.logger.info("Tally scheduler enqueued job", { jobName, jobId });
            });
        } catch (error) {
            this.logger.error("Tally scheduler failed to enqueue job", {
                jobName,
                error: error instanceof Error ? error.message : String(error),
            });
        }
    }
}
