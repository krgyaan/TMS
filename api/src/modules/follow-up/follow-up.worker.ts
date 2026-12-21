import { Inject, Injectable, OnModuleDestroy, OnModuleInit, Optional } from "@nestjs/common";
import { Processor, WorkerHost, OnWorkerEvent } from "@nestjs/bullmq";
import { Job } from "bullmq";
import type IORedis from "ioredis";
import { ConfigService } from "@nestjs/config";
import { WINSTON_MODULE_PROVIDER } from "nest-winston";
import { Logger } from "winston";
import { FollowUpService } from "./follow-up.service";
import { startHeartbeat, type HeartbeatHandle } from "@/infra/queue/worker-heartbeat";
import { QUEUE_DEFINITION_BY_NAME, QUEUE_NAMES } from "@/infra/queue/queue.constants";
import { REDIS_CONNECTION } from "@/infra/redis/redis.module";

export interface FollowupJobData {
    followupId: number;
    frequency: number;
    slot?: string;
}

@Processor(QUEUE_NAMES.followup, { concurrency: 2 })
@Injectable()
export class FollowupWorker extends WorkerHost implements OnModuleInit, OnModuleDestroy {
    private heartbeat?: HeartbeatHandle;

    constructor(
        private readonly followUpService: FollowUpService,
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
        const def = QUEUE_DEFINITION_BY_NAME.get(QUEUE_NAMES.followup);
        this.heartbeat = startHeartbeat({
            key: def?.heartbeatKey ?? "worker:followup",
            queue: QUEUE_NAMES.followup,
            redis: this.redis,
            host: this.configService.get<string>("redis.host"),
            port: this.configService.get<number>("redis.port"),
        });
        this.logger.info("Followup worker started and listening to queue", { queue: QUEUE_NAMES.followup });
    }

    onModuleDestroy() {
        this.heartbeat?.stop();
    }

    async process(job: Job<FollowupJobData>): Promise<void> {
        const { followupId, frequency } = job.data;

        this.logger.info("Processing follow-up mail job", {
            jobId: job.id,
            followupId,
            frequency,
        });

        try {
            await this.followUpService.processFollowupMail(followupId, frequency);

            this.logger.info("Follow-up mail job completed", {
                jobId: job.id,
                followupId,
            });
        } catch (err: any) {
            this.logger.error("Follow-up mail job failed", {
                jobId: job.id,
                followupId,
                error: err.message,
                stack: err.stack,
            });
            throw err;
        }
    }

    @OnWorkerEvent("failed")
    onFailed(job: Job<FollowupJobData> | undefined, err: Error) {
        this.logger.error("BullMQ job failed", {
            jobId: job?.id,
            error: err.message,
        });
    }

    @OnWorkerEvent("error")
    onError(err: Error) {
        this.logger.error("BullMQ worker error", {
            queue: QUEUE_NAMES.followup,
            error: err.message,
        });
    }
}
