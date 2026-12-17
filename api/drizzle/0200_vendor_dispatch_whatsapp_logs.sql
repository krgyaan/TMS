-- Vendor PO/VWO copy dispatch:
--   * whatsapp_logs: central log for every app-originated WhatsApp send.
--   * vendor_send_emails / vendor_send_numbers: TL-selected recipients saved at approval.
--   * vendor_copy_sent_at: stamped once the vendor copy has been dispatched.

CREATE TABLE IF NOT EXISTS "whatsapp_logs" (
    "id" bigserial PRIMARY KEY,
    "chat_id" varchar(100) NOT NULL,
    "is_group" boolean NOT NULL DEFAULT false,
    "recipient_phone" varchar(22),
    "message_type" varchar(20) NOT NULL,
    "body" text NOT NULL DEFAULT '',
    "attachment_name" varchar(255),
    "event_type" varchar(100),
    "reference_type" varchar(50),
    "reference_id" bigint,
    "sent_by" bigint,
    "status" varchar(20) NOT NULL,
    "provider_message_id" varchar(100),
    "attempts" integer NOT NULL DEFAULT 0,
    "error" text,
    "metadata" jsonb NOT NULL DEFAULT '{}'::jsonb,
    "created_at" timestamp with time zone NOT NULL DEFAULT now(),
    "sent_at" timestamp with time zone
);

CREATE INDEX IF NOT EXISTS "idx_wa_logs_reference" ON "whatsapp_logs" ("reference_type", "reference_id");
CREATE INDEX IF NOT EXISTS "idx_wa_logs_chat_created" ON "whatsapp_logs" ("chat_id", "created_at");
CREATE INDEX IF NOT EXISTS "idx_wa_logs_status" ON "whatsapp_logs" ("status");

ALTER TABLE "purchase_orders" ADD COLUMN IF NOT EXISTS "vendor_send_emails" jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE "purchase_orders" ADD COLUMN IF NOT EXISTS "vendor_send_numbers" jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE "purchase_orders" ADD COLUMN IF NOT EXISTS "vendor_copy_sent_at" timestamp with time zone;

ALTER TABLE "vendor_work_orders" ADD COLUMN IF NOT EXISTS "vendor_send_emails" jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE "vendor_work_orders" ADD COLUMN IF NOT EXISTS "vendor_send_numbers" jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE "vendor_work_orders" ADD COLUMN IF NOT EXISTS "vendor_copy_sent_at" timestamp with time zone;
