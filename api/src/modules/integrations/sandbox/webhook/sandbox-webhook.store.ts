import { Inject, Injectable } from "@nestjs/common";
import { and, eq } from "drizzle-orm";
import { DRIZZLE } from "@/db/database.module";
import { sandboxWebhookEvents, type SandboxWebhookEvent, type SandboxWebhookStatus } from "@/db/schemas/integrations/sandbox-webhook-events.schema";
import type { DbInstance } from "@db";

export interface RecordWebhookParams {
    environment: string;
    event: string;
    payloadHash: string;
    transactionId: string | null;
    providerJobId: string | null;
}

export interface RecordWebhookResult {
    row: SandboxWebhookEvent;
    duplicate: boolean;
}

@Injectable()
export class SandboxWebhookStore {
    constructor(@Inject(DRIZZLE) private readonly db: DbInstance) {}

    async recordReceived(params: RecordWebhookParams): Promise<RecordWebhookResult> {
        const [inserted] = await this.db
            .insert(sandboxWebhookEvents)
            .values({
                environment: params.environment,
                event: params.event,
                payloadHash: params.payloadHash,
                status: "received",
                transactionId: params.transactionId,
                providerJobId: params.providerJobId,
            })
            .onConflictDoNothing({
                target: [sandboxWebhookEvents.environment, sandboxWebhookEvents.payloadHash],
            })
            .returning();

        if (inserted) {
            return { row: inserted, duplicate: false };
        }

        const [existing] = await this.db
            .select()
            .from(sandboxWebhookEvents)
            .where(and(eq(sandboxWebhookEvents.environment, params.environment), eq(sandboxWebhookEvents.payloadHash, params.payloadHash)))
            .limit(1);

        if (!existing) {
            throw new Error("Sandbox webhook event could not be loaded after a duplicate insert");
        }

        return { row: existing, duplicate: true };
    }

    async mark(id: number, status: SandboxWebhookStatus, errorMessage: string | null = null): Promise<void> {
        await this.db.update(sandboxWebhookEvents).set({ status, errorMessage, processedAt: new Date() }).where(eq(sandboxWebhookEvents.id, id));
    }
}
