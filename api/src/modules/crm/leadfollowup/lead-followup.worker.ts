import { Inject, Injectable, OnModuleDestroy, OnModuleInit, Optional } from "@nestjs/common";
import { Processor, WorkerHost, OnWorkerEvent } from "@nestjs/bullmq";
import { Job } from "bullmq";
import type IORedis from "ioredis";
import { ConfigService } from "@nestjs/config";
import { WINSTON_MODULE_PROVIDER } from "nest-winston";
import { Logger } from "winston";
import { LeadFollowupsService } from "./leadfollowups.service";
import { startHeartbeat, type HeartbeatHandle } from "@/infra/queue/worker-heartbeat";
import { QUEUE_DEFINITION_BY_NAME, QUEUE_NAMES } from "@/infra/queue/queue.constants";
import { REDIS_CONNECTION } from "@/infra/redis/redis.module";

export interface LeadFollowupJobData {
    followupId: number;
}

@Processor(QUEUE_NAMES.leadFollowup, { concurrency: 2 })
@Injectable()
export class LeadFollowupWorker extends WorkerHost implements OnModuleInit, OnModuleDestroy {
    private heartbeat?: HeartbeatHandle;

    constructor(
        private readonly leadFollowupsService: LeadFollowupsService,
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
        const def = QUEUE_DEFINITION_BY_NAME.get(QUEUE_NAMES.leadFollowup);
        this.heartbeat = startHeartbeat({
            key: def?.heartbeatKey ?? "worker:lead-followup",
            queue: QUEUE_NAMES.leadFollowup,
            redis: this.redis,
            host: this.configService.get<string>("redis.host"),
            port: this.configService.get<number>("redis.port"),
        });
        this.logger.info("Lead followup worker started and listening to queue");
    }

    onModuleDestroy() {
        this.heartbeat?.stop();
    }

    async process(job: Job<LeadFollowupJobData>): Promise<void> {
        const { followupId } = job.data;

        this.logger.info("Processing lead follow-up mail job", {
            jobId: job.id,
            followupId,
        });

        try {
            await this.leadFollowupsService.processLeadFollowupMail(followupId);

            this.logger.info("Lead follow-up mail job completed", {
                jobId: job.id,
                followupId,
            });
        } catch (err: any) {
            this.logger.error("Lead follow-up mail job failed", {
                jobId: job.id,
                followupId,
                error: err.message,
                stack: err.stack,
            });
            throw err;
        }
    }

    @OnWorkerEvent("failed")
    onFailed(job: Job<LeadFollowupJobData> | undefined, err: Error) {
        this.logger.error("BullMQ job failed", {
            jobId: job?.id,
            error: err.message,
        });
    }

    @OnWorkerEvent("error")
    onError(err: Error) {
        this.logger.error("BullMQ worker error", {
            queue: QUEUE_NAMES.leadFollowup,
            error: err.message,
        });
    }
}
