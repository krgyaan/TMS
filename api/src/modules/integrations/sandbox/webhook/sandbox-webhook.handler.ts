import { Inject, Injectable } from "@nestjs/common";
import { WINSTON_MODULE_PROVIDER } from "nest-winston";
import type { SandboxLogger } from "../audit/sandbox-api-log.store";

export interface SandboxWebhookPayload {
    event: string;
    transactionId: string | null;
    providerJobId: string | null;
    data: Record<string, unknown>;
}

type WebhookHandler = (payload: SandboxWebhookPayload) => Promise<void>;

const asObject = (value: unknown): Record<string, unknown> | null =>
    typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : null;

const asString = (value: unknown): string | null => (typeof value === "string" && value.trim().length > 0 ? value.trim() : null);

/**
 * Extracts only the identifiers needed for routing and audit. The full payload
 * is intentionally never persisted.
 */
export function parseSandboxWebhookBody(body: unknown): SandboxWebhookPayload {
    const root = asObject(body) ?? {};
    const data = asObject(root.data) ?? asObject(root.payload) ?? {};
    const event = asString(root.event) ?? asString(root.type) ?? asString(root.event_name) ?? asString(root.eventType) ?? "unknown";

    return {
        event,
        transactionId: asString(root.transaction_id) ?? asString(root.transactionId),
        providerJobId: asString(root.job_id) ?? asString(root.jobId) ?? asString(data.job_id) ?? asString(data.jobId),
        data,
    };
}

@Injectable()
export class SandboxWebhookHandler {
    /**
     * Handlers are registered as async Sandbox workflows are added (GSTR
     * filings, e-invoice list jobs, TDS certificates). Unknown events are
     * recorded and ignored rather than treated as failures.
     */
    private readonly handlers: Record<string, WebhookHandler> = {};

    constructor(@Inject(WINSTON_MODULE_PROVIDER) private readonly logger: SandboxLogger) {}

    async dispatch(payload: SandboxWebhookPayload): Promise<boolean> {
        const handler = this.handlers[payload.event];

        if (!handler) {
            this.logger.info("Sandbox webhook received with no handler", {
                event: payload.event,
                transactionId: payload.transactionId,
                jobId: payload.providerJobId,
            });

            return false;
        }

        await handler(payload);

        this.logger.info("Sandbox webhook processed", {
            event: payload.event,
            transactionId: payload.transactionId,
            jobId: payload.providerJobId,
        });

        return true;
    }
}
