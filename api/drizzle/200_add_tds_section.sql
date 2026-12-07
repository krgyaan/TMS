ALTER TABLE "purchase_orders" ADD COLUMN IF NOT EXISTS "tds_section" varchar(20);
ALTER TABLE "vendor_work_orders" ADD COLUMN IF NOT EXISTS "tds_section" varchar(20);