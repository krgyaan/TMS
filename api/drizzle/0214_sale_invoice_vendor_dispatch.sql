-- Sale invoice customer copy recipients (mirrors PO/VWO vendor dispatch columns).

ALTER TABLE "sale_invoices" ADD COLUMN IF NOT EXISTS "vendor_send_emails" jsonb NOT NULL DEFAULT '{"tl":[],"accounts":[]}'::jsonb;
ALTER TABLE "sale_invoices" ADD COLUMN IF NOT EXISTS "vendor_send_numbers" jsonb NOT NULL DEFAULT '{"tl":[],"accounts":[]}'::jsonb;
ALTER TABLE "sale_invoices" ADD COLUMN IF NOT EXISTS "vendor_copy_sent_at" timestamp with time zone;
