-- Sandbox webhook deliveries: minimal metadata only, no full payload.

CREATE TABLE IF NOT EXISTS "sandbox_webhook_events" (
    "id" bigserial NOT NULL PRIMARY KEY,
    "environment" varchar(20) NOT NULL,
    "event" varchar(150) NOT NULL,
    "payload_hash" varchar(64) NOT NULL,
    "status" varchar(20) NOT NULL DEFAULT 'received',
    "transaction_id" varchar(100),
    "provider_job_id" varchar(100),
    "error_message" text,
    "attempts" integer NOT NULL DEFAULT 1,
    "received_at" timestamp with time zone NOT NULL DEFAULT now(),
    "processed_at" timestamp with time zone
);

CREATE UNIQUE INDEX IF NOT EXISTS "uq_sandbox_webhook_events_payload" ON "sandbox_webhook_events" ("environment", "payload_hash");
CREATE INDEX IF NOT EXISTS "idx_sandbox_webhook_events_status" ON "sandbox_webhook_events" ("status", "received_at");
CREATE INDEX IF NOT EXISTS "idx_sandbox_webhook_events_event" ON "sandbox_webhook_events" ("event", "received_at");
