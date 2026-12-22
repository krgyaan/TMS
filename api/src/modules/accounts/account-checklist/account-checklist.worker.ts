import { Inject, Injectable, OnModuleDestroy, OnModuleInit, Optional } from "@nestjs/common";
import { Processor, WorkerHost, OnWorkerEvent } from "@nestjs/bullmq";
import { Job } from "bullmq";
import type IORedis from "ioredis";
import { ConfigService } from "@nestjs/config";
import { WINSTON_MODULE_PROVIDER } from "nest-winston";
import { Logger } from "winston";
import { AccountChecklistService } from "./account-checklist.service";
import { startHeartbeat, type HeartbeatHandle } from "@/infra/queue/worker-heartbeat";
import { QUEUE_DEFINITION_BY_NAME, QUEUE_NAMES } from "@/infra/queue/queue.constants";
import { REDIS_CONNECTION } from "@/infra/redis/redis.module";

export interface ChecklistMailJobData {
    accountableId: number;
    responsibleGroups: Record<string, unknown[]>;
    date: string;
}

export interface ChecklistAdminMailJobData {
    grouped: Record<string, Record<string, unknown[]>>;
    date: string;
}

@Processor(QUEUE_NAMES.checklist, { concurrency: 2 })
@Injectable()
export class AccountChecklistWorker extends WorkerHost implements OnModuleInit, OnModuleDestroy {
    private heartbeat?: HeartbeatHandle;

    constructor(
        private readonly service: AccountChecklistService,
        private readonly configService: ConfigService,
        @Inject(WINSTON_MODULE_PROVIDER)
        private readonly logger: Logger,
        @Optional()
        @Inject(REDIS_CONNECTION)
        private readonly redis?: IORedis | null,
    ) {
        super();
    }

    onModuleInit() {
        const def = QUEUE_DEFINITION_BY_NAME.get(QUEUE_NAMES.checklist);
        this.heartbeat = startHeartbeat({
            key: def?.heartbeatKey ?? "worker:account-checklist",
            queue: QUEUE_NAMES.checklist,
            redis: this.redis,
            host: this.configService.get<string>("redis.host"),
            port: this.configService.get<number>("redis.port"),
        });
        this.logger.info("Account Checklist worker started and listening to checklist-mail-queue");
    }

    onModuleDestroy() {
        this.heartbeat?.stop();
    }

    async process(job: Job<ChecklistMailJobData | ChecklistAdminMailJobData>): Promise<void> {
        this.logger.info("Processing checklist mail job", {
            jobId: job.id,
        });

        try {
            await this.service.processChecklistMail(job.data, job.name);

            this.logger.info("Checklist mail job completed", {
                jobId: job.id,
            });
        } catch (err: any) {
            this.logger.error("Checklist mail job failed", {
                jobId: job.id,
                error: err.message,
                stack: err.stack,
            });
            throw err;
        }
    }

    @OnWorkerEvent("failed")
    onFailed(job: Job | undefined, err: Error) {
        this.logger.error("BullMQ checklist job failed", {
            jobId: job?.id,
            error: err.message,
        });
    }

    @OnWorkerEvent("error")
    onError(err: Error) {
        this.logger.error("BullMQ worker error", {
            queue: QUEUE_NAMES.checklist,
            error: err.message,
        });
    }
}
