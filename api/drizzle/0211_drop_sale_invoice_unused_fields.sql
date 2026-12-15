-- Remove unused sale invoice fields: billing CIN/MSME and Dispatch To.

ALTER TABLE "sale_invoices" DROP COLUMN IF EXISTS "billing_msme_no";
ALTER TABLE "sale_invoices" DROP COLUMN IF EXISTS "billing_cin_no";
ALTER TABLE "sale_invoices" DROP COLUMN IF EXISTS "dispatch_to_name";
ALTER TABLE "sale_invoices" DROP COLUMN IF EXISTS "dispatch_to_address";
ALTER TABLE "sale_invoices" DROP COLUMN IF EXISTS "dispatch_to_gst";
