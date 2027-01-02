ALTER TABLE "ho_item" ALTER COLUMN "item_code" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "dashboard_status" varchar(30) DEFAULT 'active' NOT NULL;--> statement-breakpoint
ALTER TABLE "wo_details" ADD COLUMN "pbg_bg_details" jsonb;--> statement-breakpoint
ALTER TABLE "ho_item" ADD COLUMN "legacy_item_name" text;--> statement-breakpoint
ALTER TABLE "ho_item" ADD COLUMN "legacy_hsn" text;--> statement-breakpoint
ALTER TABLE "ho_item" ADD COLUMN "reserved_qty" numeric(20, 2) DEFAULT '0' NOT NULL;--> statement-breakpoint
ALTER TABLE "ho_item" ADD COLUMN "dispatched_qty" numeric(20, 2) DEFAULT '0' NOT NULL;