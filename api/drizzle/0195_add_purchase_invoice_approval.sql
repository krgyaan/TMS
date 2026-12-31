ALTER TABLE "project_purchase_invoices" ADD COLUMN "approval_status" varchar(20) DEFAULT 'pending' NOT NULL;--> statement-breakpoint
ALTER TABLE "project_purchase_invoices" ADD COLUMN "approved_by" bigint;--> statement-breakpoint
ALTER TABLE "project_purchase_invoices" ADD COLUMN "approved_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "project_purchase_invoices" ADD COLUMN "approval_remark" text;--> statement-breakpoint
UPDATE "project_purchase_invoices" SET "approval_status" = 'approved';--> statement-breakpoint
CREATE INDEX "idx_pi_approval_status" ON "project_purchase_invoices" USING btree ("approval_status");