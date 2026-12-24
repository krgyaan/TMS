ALTER TABLE "inventory_movements" ADD COLUMN IF NOT EXISTS "direction" varchar(10) DEFAULT 'in' NOT NULL;--> statement-breakpoint
ALTER TABLE "inventory_movements" ADD COLUMN IF NOT EXISTS "reference_type" varchar(50);--> statement-breakpoint
ALTER TABLE "inventory_movements" ADD COLUMN IF NOT EXISTS "reference_line_id" bigint;--> statement-breakpoint
ALTER TABLE "inventory_movements" ADD COLUMN IF NOT EXISTS "idempotency_key" varchar(160);--> statement-breakpoint
ALTER TABLE "inventory_movements" ADD COLUMN IF NOT EXISTS "balance_after" numeric(20, 2);--> statement-breakpoint
ALTER TABLE "inventory_movements" ADD COLUMN IF NOT EXISTS "item_code" varchar(80);--> statement-breakpoint
ALTER TABLE "inventory_movements" ADD COLUMN IF NOT EXISTS "unit" varchar(20);--> statement-breakpoint
ALTER TABLE "inventory_movements" ADD COLUMN IF NOT EXISTS "remarks" text;--> statement-breakpoint
ALTER TABLE "inventory" ADD COLUMN IF NOT EXISTS "inventory_item_id" bigint;--> statement-breakpoint
ALTER TABLE "inventory" ADD COLUMN IF NOT EXISTS "item_code" varchar(80);--> statement-breakpoint
ALTER TABLE "inventory" ADD COLUMN IF NOT EXISTS "unit" varchar(20);--> statement-breakpoint
ALTER TABLE "inventory" ADD COLUMN IF NOT EXISTS "gst_rate" numeric(5, 2) DEFAULT '0' NOT NULL;--> statement-breakpoint
ALTER TABLE "inventory" ADD COLUMN IF NOT EXISTS "reserved_qty" numeric(20, 2) DEFAULT '0' NOT NULL;--> statement-breakpoint
ALTER TABLE "inventory" ADD COLUMN IF NOT EXISTS "source_po_id" bigint;--> statement-breakpoint
ALTER TABLE "inventory" ADD COLUMN IF NOT EXISTS "source_po_product_id" bigint;--> statement-breakpoint
ALTER TABLE "inventory" ADD COLUMN IF NOT EXISTS "source_purchase_invoice_id" bigint;--> statement-breakpoint
ALTER TABLE "sale_invoice_items" ADD COLUMN IF NOT EXISTS "inventory_id" bigint;--> statement-breakpoint
ALTER TABLE "sale_invoice_items" ADD COLUMN IF NOT EXISTS "inventory_unit" varchar(20);--> statement-breakpoint
ALTER TABLE "sale_invoice_items" ADD COLUMN IF NOT EXISTS "conversion_factor" numeric(20, 6) DEFAULT '1' NOT NULL;--> statement-breakpoint
ALTER TABLE "sale_invoice_items" ADD COLUMN IF NOT EXISTS "inventory_quantity" numeric(20, 2);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_im_reference" ON "inventory_movements" USING btree ("reference_type","reference_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_im_idempotency" ON "inventory_movements" USING btree ("idempotency_key");