import { Inject, Injectable, OnModuleDestroy, OnModuleInit, Optional } from "@nestjs/common";
import { Processor, WorkerHost, OnWorkerEvent } from "@nestjs/bullmq";
import { Job } from "bullmq";
import type IORedis from "ioredis";
import { ConfigService } from "@nestjs/config";
import { WINSTON_MODULE_PROVIDER } from "nest-winston";
import { Logger } from "winston";
import { PaymentRequestsNotificationService } from "@/modules/tendering/payment-requests/services/payment-requests-notification.service";
import { startHeartbeat, type HeartbeatHandle } from "@/infra/queue/worker-heartbeat";
import { QUEUE_DEFINITION_BY_NAME, QUEUE_NAMES } from "@/infra/queue/queue.constants";
import { REDIS_CONNECTION } from "@/infra/redis/redis.module";

export interface GenericMailJobData {
    type: "cheque_due_date" | "bg_claim_period" | "bg_expiry";
}

@Processor(QUEUE_NAMES.genericMail, { concurrency: 2 })
@Injectable()
export class GenericMailWorker extends WorkerHost implements OnModuleInit, OnModuleDestroy {
    private heartbeat?: HeartbeatHandle;

    constructor(
        private readonly notificationService: PaymentRequestsNotificationService,
        private readonly configService: ConfigService,
        @Inject(WINSTON_MODULE_PROVIDER) private readonly logger: Logger,
        @Optional()
        @Inject(REDIS_CONNECTION)
        private readonly redis?: IORedis | null,
    ) {
        super();
    }

    onModuleInit() {
        const def = QUEUE_DEFINITION_BY_NAME.get(QUEUE_NAMES.genericMail);
        this.heartbeat = startHeartbeat({
            key: def?.heartbeatKey ?? "worker:generic-mail",
            queue: QUEUE_NAMES.genericMail,
            redis: this.redis,
            host: this.configService.get<string>("redis.host"),
            port: this.configService.get<number>("redis.port"),
        });
        this.logger.info("Generic Mail worker started and listening to generic-mail-queue");
    }

    onModuleDestroy() {
        this.heartbeat?.stop();
    }

    async process(job: Job<GenericMailJobData>): Promise<void> {
        const { type } = job.data;
        this.logger.info("Processing generic mail job", { jobId: job.id, type });

        switch (type) {
            case "cheque_due_date":
                await this.notificationService.processChequeDueDateReminders();
                break;
            case "bg_claim_period":
                await this.notificationService.processBgClaimPeriodReminders();
                break;
            case "bg_expiry":
                await this.notificationService.processBgExpiryReminders();
                break;
            default:
                this.logger.warn(`Unknown job type: ${String(type)}`);
                throw new Error(`Unknown job type: ${String(type)}`);
        }

        this.logger.info("Generic mail job completed", { jobId: job.id, type });
    }

    @OnWorkerEvent("failed")
    onFailed(job: Job<GenericMailJobData> | undefined, err: Error) {
        this.logger.error("BullMQ generic mail job failed", { jobId: job?.id, error: err.message });
    }

    @OnWorkerEvent("error")
    onError(err: Error) {
        this.logger.error("BullMQ worker error", {
            queue: QUEUE_NAMES.genericMail,
            error: err.message,
        });
    }
}
