import * as dotenv from "dotenv";
dotenv.config();

import { INestApplicationContext } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { FollowupWorkerModule } from "./modules/follow-up/follow-up-worker.module";
import { AccountChecklistWorkerModule } from "./modules/accounts/account-checklist/account-checklist-worker.module";
import { VideoProcessingWorkerModule } from "./modules/hrms/training/worker/video-processing-worker.module";
import { GenericMailWorkerModule } from "./modules/scheduler/generic-mail-worker.module";
import { LeadFollowupWorkerModule } from "./modules/crm/leadfollowup/lead-followup-worker.module";
import { TallyWorkerModule } from "./modules/integrations/tally/posting/tally-worker.module";
import { OperationNotificationWorkerModule } from "./modules/operations/operation-notification-worker.module";

const SHUTDOWN_TIMEOUT_MS = 30_000;

const contexts: INestApplicationContext[] = [];
let shuttingDown = false;

async function shutdown(signal: string): Promise<void> {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`${signal} received — closing worker contexts gracefully`);

    const forceExit = setTimeout(() => {
        console.error("Worker shutdown timed out; forcing exit");
        process.exit(1);
    }, SHUTDOWN_TIMEOUT_MS);
    forceExit.unref();

    const results = await Promise.allSettled(contexts.map(context => context.close()));
    results.forEach((result, index) => {
        if (result.status === "rejected") {
            console.error(`Worker context #${index} failed to close cleanly:`, result.reason);
        }
    });

    clearTimeout(forceExit);
    process.exit(0);
}

async function bootstrap() {
    const workers = [
        { name: "Followup", module: FollowupWorkerModule },
        { name: "AccountChecklist", module: AccountChecklistWorkerModule },
        { name: "VideoProcessing", module: VideoProcessingWorkerModule },
        { name: "GenericMail", module: GenericMailWorkerModule },
        { name: "LeadFollowup", module: LeadFollowupWorkerModule },
        { name: "Tally", module: TallyWorkerModule },
        { name: "OperationNotification", module: OperationNotificationWorkerModule },
    ];

    const failed: { name: string; error: string }[] = [];

    for (const { name, module } of workers) {
        try {
            const context = await NestFactory.createApplicationContext(module);
            contexts.push(context);
            console.log(`${name} worker context started`);
        } catch (err: unknown) {
            const message = err instanceof Error ? err.message : String(err);
            console.error(`${name} worker context FAILED to start: ${message}`);
            failed.push({ name, error: message });
        }
    }

    if (failed.length > 0) {
        console.error("Some workers failed to start:", JSON.stringify(failed, null, 2));
        await Promise.allSettled(contexts.map(context => context.close()));
        process.exitCode = 1;
        return;
    }
    console.log("All workers started");
}

process.on("SIGINT", () => {
    void shutdown("SIGINT");
});
process.on("SIGTERM", () => {
    void shutdown("SIGTERM");
});

void bootstrap();
