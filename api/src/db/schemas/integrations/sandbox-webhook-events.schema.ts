import { bigserial, index, integer, pgTable, text, timestamp, uniqueIndex, varchar } from "drizzle-orm/pg-core";

/**
 * Minimal audit record for Sandbox webhook deliveries. The full payload is not
 * stored: only the event, provider identifiers, a body hash for dedupe and the
 * processing outcome.
 */
export const sandboxWebhookEvents = pgTable(
    "sandbox_webhook_events",
    {
        id: bigserial("id", { mode: "number" }).primaryKey(),
        environment: varchar("environment", { length: 20 }).notNull(),
        event: varchar("event", { length: 150 }).notNull(),
        payloadHash: varchar("payload_hash", { length: 64 }).notNull(),
        status: varchar("status", { length: 20 }).notNull().default("received"),
        transactionId: varchar("transaction_id", { length: 100 }),
        providerJobId: varchar("provider_job_id", { length: 100 }),
        errorMessage: text("error_message"),
        attempts: integer("attempts").notNull().default(1),
        receivedAt: timestamp("received_at", { withTimezone: true }).notNull().defaultNow(),
        processedAt: timestamp("processed_at", { withTimezone: true }),
    },
    table => [
        uniqueIndex("uq_sandbox_webhook_events_payload").on(table.environment, table.payloadHash),
        index("idx_sandbox_webhook_events_status").on(table.status, table.receivedAt),
        index("idx_sandbox_webhook_events_event").on(table.event, table.receivedAt),
    ]
);

export const SANDBOX_WEBHOOK_STATUSES = ["received", "processed", "failed", "ignored"] as const;
export type SandboxWebhookStatus = (typeof SANDBOX_WEBHOOK_STATUSES)[number];

export type SandboxWebhookEvent = typeof sandboxWebhookEvents.$inferSelect;
export type NewSandboxWebhookEvent = typeof sandboxWebhookEvents.$inferInsert;
