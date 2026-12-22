import { Inject, Injectable, OnModuleDestroy, OnModuleInit, Optional } from "@nestjs/common";
import { Processor, WorkerHost, OnWorkerEvent } from "@nestjs/bullmq";
import { Job } from "bullmq";
import type IORedis from "ioredis";
import { ConfigService } from "@nestjs/config";
import { WINSTON_MODULE_PROVIDER } from "nest-winston";
import { Logger } from "winston";
import { startHeartbeat, type HeartbeatHandle } from "@/infra/queue/worker-heartbeat";
import { QUEUE_DEFINITION_BY_NAME, QUEUE_NAMES } from "@/infra/queue/queue.constants";
import { REDIS_CONNECTION } from "@/infra/redis/redis.module";
import { OperationNotificationSender } from "./operation-notification.service";
import { isOperationNotificationMethod, type OperationNotificationJobData } from "./operation-notification.jobs";

/**
 * Runs operation notifications outside the API process.
 *
 * Notifications used to be fire-and-forget calls inside the request: the HTTP
 * response finished while the WhatsApp round-trip was still open, which the
 * Observe agent reported as an unfinished span. Here the API only enqueues, and
 * this worker performs the send.
 */
@Processor(QUEUE_NAMES.operationNotification, { concurrency: 2 })
@Injectable()
export class OperationNotificationWorker extends WorkerHost implements OnModuleInit, OnModuleDestroy {
    private heartbeat?: HeartbeatHandle;

    constructor(
        private readonly sender: OperationNotificationSender,
        private readonly configService: ConfigService,
        @Inject(WINSTON_MODULE_PROVIDER) private readonly logger: Logger,
        @Optional()
        @Inject(REDIS_CONNECTION)
        private readonly redis?: IORedis | null,
    ) {
        super();
    }

    onModuleInit(): void {
        const def = QUEUE_DEFINITION_BY_NAME.get(QUEUE_NAMES.operationNotification);
        this.heartbeat = startHeartbeat({
            key: def?.heartbeatKey ?? "worker:operation-notification",
            queue: QUEUE_NAMES.operationNotification,
            redis: this.redis,
            host: this.configService.get<string>("redis.host"),
            port: this.configService.get<number>("redis.port"),
        });
        this.logger.info("Operation notification worker started and listening to queue");
    }

    onModuleDestroy(): void {
        this.heartbeat?.stop();
    }

    async process(job: Job<OperationNotificationJobData>): Promise<void> {
        const data = job.data;
        if (!data || typeof data.method !== "string" || !isOperationNotificationMethod(data.method)) {
            throw new Error(`Unknown operation notification method: ${String(data?.method)}`);
        }

        this.logger.info("Processing operation notification job", { jobId: job.id, method: data.method });

        // eslint-disable-next-line @typescript-eslint/unbound-method -- invoked immediately with the sender as receiver
        const handler = this.sender[data.method];
        await Reflect.apply(handler, this.sender, data.args ?? []);

        this.logger.info("Operation notification job completed", { jobId: job.id, method: data.method });
    }

    @OnWorkerEvent("failed")
    onFailed(job: Job<OperationNotificationJobData> | undefined, err: Error) {
        const data = job?.data as OperationNotificationJobData | undefined;
        this.logger.error("Operation notification job failed", {
            jobId: job?.id,
            method: data?.method,
            error: err.message,
        });
    }

    @OnWorkerEvent("error")
    onError(err: Error) {
        this.logger.error("BullMQ worker error", {
            queue: QUEUE_NAMES.operationNotification,
            error: err.message,
        });
    }
}
