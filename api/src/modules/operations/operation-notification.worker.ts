import { Inject, Injectable, OnModuleInit } from "@nestjs/common";
import { Worker } from "bullmq";
import { ConfigService } from "@nestjs/config";
import { WINSTON_MODULE_PROVIDER } from "nest-winston";
import { Logger } from "winston";
import { startHeartbeat } from "@/infra/queue/worker-heartbeat";
import { OperationNotificationSender } from "./operation-notification.service";
import { isOperationNotificationMethod, OPERATION_NOTIFICATION_QUEUE_NAME, type OperationNotificationJobData } from "./operation-notification.jobs";

/**
 * Runs operation notifications outside the API process.
 *
 * Notifications used to be fire-and-forget calls inside the request: the HTTP
 * response finished while the WhatsApp round-trip was still open, which the
 * Observe agent reported as an unfinished span. Here the API only enqueues, and
 * this worker performs the send.
 */
@Injectable()
export class OperationNotificationWorker implements OnModuleInit {
    constructor(
        private readonly sender: OperationNotificationSender,
        private readonly configService: ConfigService,
        @Inject(WINSTON_MODULE_PROVIDER) private readonly logger: Logger
    ) {}

    onModuleInit(): void {
        const host = this.configService.get<string>("redis.host");
        const port = this.configService.get<number>("redis.port");

        startHeartbeat({
            key: "worker:operation-notification",
            host,
            port,
            queue: OPERATION_NOTIFICATION_QUEUE_NAME,
        });

        const worker = new Worker(
            OPERATION_NOTIFICATION_QUEUE_NAME,
            async job => {
                const data = job.data as OperationNotificationJobData | undefined;
                if (!data || typeof data.method !== "string" || !isOperationNotificationMethod(data.method)) {
                    throw new Error(`Unknown operation notification method: ${String(data?.method)}`);
                }

                this.logger.info("Processing operation notification job", { jobId: job.id, method: data.method });

                // eslint-disable-next-line @typescript-eslint/unbound-method -- invoked immediately with the sender as receiver
                const handler = this.sender[data.method];
                await Reflect.apply(handler, this.sender, data.args ?? []);

                this.logger.info("Operation notification job completed", { jobId: job.id, method: data.method });
            },
            {
                connection: { host, port, maxRetriesPerRequest: null },
                concurrency: 2,
            }
        );

        worker.on("failed", (job, err) => {
            const data = job?.data as OperationNotificationJobData | undefined;
            this.logger.error("Operation notification job failed", {
                jobId: job?.id,
                method: data?.method,
                error: err.message,
            });
        });

        this.logger.info("Operation notification worker started and listening to queue");
    }
}
