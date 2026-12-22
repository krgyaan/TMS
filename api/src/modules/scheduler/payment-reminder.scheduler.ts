import { Injectable, Logger } from "@nestjs/common";
import { InjectQueue } from "@nestjs/bullmq";
import { Cron } from "@nestjs/schedule";
import { Queue } from "bullmq";
import { getIstDateKey } from "@/utils/ist-date";
import { QUEUE_NAMES } from "@/infra/queue/queue.constants";
import type { GenericMailJobData } from "./generic-mail.worker";

@Injectable()
export class PaymentReminderScheduler {
    private readonly logger = new Logger(PaymentReminderScheduler.name);

    constructor(
        @InjectQueue(QUEUE_NAMES.genericMail)
        private readonly queue: Queue<GenericMailJobData>,
    ) {}

    private async enqueue(type: GenericMailJobData["type"], jobIdPrefix: string): Promise<void> {
        try {
            await this.queue.add(type, { type }, {
                jobId: `${jobIdPrefix}-${getIstDateKey()}`,
            });
        } catch (err: unknown) {
            this.logger.error(`Failed to enqueue ${type} reminder`, {
                error: err instanceof Error ? err.message : String(err),
            });
        }
    }

    // Cheque due date reminder: Mon-Fri 17:10
    @Cron("10 17 * * 1-5")
    async handleChequeDueDateReminder() {
        await this.enqueue("cheque_due_date", "cheque-due-date");
    }

    // BG claim period check: Mon-Fri 16:20
    @Cron("20 16 * * 1-5")
    async handleBgClaimPeriod() {
        await this.enqueue("bg_claim_period", "bg-claim-period");
    }

    // BG expiry reminder: Mon-Fri 17:20
    @Cron("20 17 * * 1-5")
    async handleBgExpiryReminder() {
        await this.enqueue("bg_expiry", "bg-expiry");
    }
}