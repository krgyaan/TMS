CREATE INDEX IF NOT EXISTS "idx_dci_purchase_order_product_id" ON "delivery_challan_items" ("purchase_order_product_id");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "idx_delivery_challans_invoice_number_unique" ON "delivery_challans" ("invoice_number") WHERE "invoice_number" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "delivery_challan_items" ADD COLUMN IF NOT EXISTS "reservation_active" boolean DEFAULT true NOT NULL;--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "delivery_challan_number_counters" (
	"financial_year" varchar(10) PRIMARY KEY NOT NULL,
	"last_number" integer DEFAULT 0 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
INSERT INTO "delivery_challan_number_counters" ("financial_year", "last_number")
SELECT split_part("invoice_number", '/', 3), MAX(split_part("invoice_number", '/', 4)::integer)
FROM "delivery_challans"
WHERE "invoice_number" ~ '^VE/DC/[0-9]{2}-[0-9]{2}/[0-9]+$'
GROUP BY 1
ON CONFLICT ("financial_year") DO UPDATE
SET "last_number" = GREATEST("delivery_challan_number_counters"."last_number", EXCLUDED."last_number"),
    "updated_at" = now();
