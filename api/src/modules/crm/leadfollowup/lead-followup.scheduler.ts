import { Injectable, Logger } from "@nestjs/common";
import { InjectQueue } from "@nestjs/bullmq";
import { Cron } from "@nestjs/schedule";
import { Queue } from "bullmq";
import { getIstDateKey } from "@/utils/ist-date";
import { LeadFollowupsService } from "./leadfollowups.service";
import { LeadFollowupWhatsappNotifier } from "./lead-followup-whatsapp.notifier";
import { QUEUE_NAMES } from "@/infra/queue/queue.constants";
import type { LeadFollowupJobData } from "./lead-followup.worker";

@Injectable()
export class LeadFollowupScheduler {
    private readonly logger = new Logger(LeadFollowupScheduler.name);

    constructor(
        @InjectQueue(QUEUE_NAMES.leadFollowup)
        private readonly queue: Queue<LeadFollowupJobData>,
        private readonly leadFollowupsService: LeadFollowupsService,
        private readonly notifier: LeadFollowupWhatsappNotifier,
    ) {}

    // Daily at 9:00 AM Mon-Sat
    @Cron("0 9 * * 1-6")
    async handleDaily() {
        this.logger.log("Lead followup scheduler: checking for due followups");

        try {
            const today = getIstDateKey();
            const due = await this.leadFollowupsService.getDueLeadFollowups();
            this.logger.log(`Found ${due.length} due lead followups to enqueue`);

            for (const fu of due) {
                await this.queue.add(
                    "send-lead-followup",
                    { followupId: fu.id },
                    {
                        jobId: `lead-followup-${fu.id}-${today}`,
                        attempts: 5,
                        backoff: { type: "exponential", delay: 30000 },
                    },
                );
            }
        } catch (error: any) {
            this.logger.error("Lead followup scheduler error", { error: error.message });
        }
    }

    @Cron("0 20 * * *", { timeZone: "Asia/Kolkata" })
    async handleDailyDigest() {
        this.logger.log("Lead followup scheduler: sending daily Happy Calling digest");

        try {
            await this.notifier.sendDailyDigest();
        } catch (error) {
            this.logger.error("Lead followup daily digest error", {
                error: error instanceof Error ? error.message : String(error),
            });
        }
    }
}