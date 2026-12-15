-- Capture billing and shipping PIN codes explicitly for GST e-invoicing.

ALTER TABLE "sale_invoices" ADD COLUMN IF NOT EXISTS "billing_pin" varchar(10);
ALTER TABLE "sale_invoices" ADD COLUMN IF NOT EXISTS "shipping_pin" varchar(10);
