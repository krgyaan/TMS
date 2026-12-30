CREATE TABLE IF NOT EXISTS "ho_packaging_list" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"pl_number" varchar(30) NOT NULL,
	"direction" varchar(10) NOT NULL,
	"destination_warehouse" varchar(20),
	"party_type" varchar(20) NOT NULL,
	"vendor_id" bigint,
	"project_id" bigint,
	"party_address" text,
	"proof_file_url" text,
	"subtotal_taxable" numeric(20, 2) DEFAULT '0.00' NOT NULL,
	"total_gst" numeric(20, 2) DEFAULT '0.00' NOT NULL,
	"grand_total" numeric(20, 2) DEFAULT '0.00' NOT NULL,
	"created_by" bigint,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chk_ho_packaging_list_direction" CHECK ("ho_packaging_list"."direction" IN ('IN', 'OUT')),
	CONSTRAINT "chk_ho_packaging_list_party_type" CHECK ("ho_packaging_list"."party_type" IN ('VENDOR', 'PROJECT'))
);
--> statement-breakpoint
ALTER TABLE "ho_in_out" ADD COLUMN IF NOT EXISTS "packaging_list_id" bigint;--> statement-breakpoint
ALTER TABLE "ho_in_out" ADD COLUMN IF NOT EXISTS "hsn_sac" varchar(100);--> statement-breakpoint
ALTER TABLE "ho_in_out" ADD COLUMN IF NOT EXISTS "unit" varchar(40);--> statement-breakpoint
ALTER TABLE "ho_in_out" ADD COLUMN IF NOT EXISTS "rate" numeric(20, 2);--> statement-breakpoint
ALTER TABLE "ho_in_out" ADD COLUMN IF NOT EXISTS "gst_percent" numeric(5, 2);--> statement-breakpoint
ALTER TABLE "ho_in_out" ADD COLUMN IF NOT EXISTS "taxable_amount" numeric(20, 2);--> statement-breakpoint
ALTER TABLE "ho_in_out" ADD COLUMN IF NOT EXISTS "gst_amount" numeric(20, 2);--> statement-breakpoint
ALTER TABLE "ho_in_out" ADD COLUMN IF NOT EXISTS "total_amount" numeric(20, 2);--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "ho_packaging_list" ADD CONSTRAINT "ho_packaging_list_vendor_id_vendor_organizations_id_fk" FOREIGN KEY ("vendor_id") REFERENCES "public"."vendor_organizations"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "ho_packaging_list" ADD CONSTRAINT "ho_packaging_list_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "ho_packaging_list" ADD CONSTRAINT "ho_packaging_list_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "uq_ho_packaging_list_pl_number" ON "ho_packaging_list" USING btree ("pl_number");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_ho_packaging_list_direction" ON "ho_packaging_list" USING btree ("direction");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_ho_packaging_list_created_at" ON "ho_packaging_list" USING btree ("created_at");--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "ho_in_out" ADD CONSTRAINT "ho_in_out_packaging_list_id_ho_packaging_list_id_fk" FOREIGN KEY ("packaging_list_id") REFERENCES "public"."ho_packaging_list"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_ho_in_out_packaging_list_id" ON "ho_in_out" USING btree ("packaging_list_id");
