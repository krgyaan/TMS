CREATE TABLE "purchase_invoice_items" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"purchase_invoice_id" bigint NOT NULL,
	"purchase_order_product_id" bigint,
	"vendor_work_order_item_id" bigint,
	"description" text,
	"hsn_sac" varchar(100),
	"unit" varchar(20),
	"qty_received" numeric(10, 2) NOT NULL,
	"rate" numeric(12, 2) NOT NULL,
	"gst_rate" numeric(5, 2) NOT NULL,
	"taxable_amount" numeric(14, 2) NOT NULL,
	"gst_amount" numeric(14, 2) NOT NULL,
	"total_amount" numeric(14, 2) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ho_packaging_list" (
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
ALTER TABLE "ho_in_out" ADD COLUMN "packaging_list_id" bigint;--> statement-breakpoint
ALTER TABLE "ho_in_out" ADD COLUMN "hsn_sac" varchar(100);--> statement-breakpoint
ALTER TABLE "ho_in_out" ADD COLUMN "unit" varchar(40);--> statement-breakpoint
ALTER TABLE "ho_in_out" ADD COLUMN "rate" numeric(20, 2);--> statement-breakpoint
ALTER TABLE "ho_in_out" ADD COLUMN "gst_percent" numeric(5, 2);--> statement-breakpoint
ALTER TABLE "ho_in_out" ADD COLUMN "taxable_amount" numeric(20, 2);--> statement-breakpoint
ALTER TABLE "ho_in_out" ADD COLUMN "gst_amount" numeric(20, 2);--> statement-breakpoint
ALTER TABLE "ho_in_out" ADD COLUMN "total_amount" numeric(20, 2);--> statement-breakpoint
ALTER TABLE "purchase_invoice_items" ADD CONSTRAINT "purchase_invoice_items_purchase_invoice_id_project_purchase_invoices_id_fk" FOREIGN KEY ("purchase_invoice_id") REFERENCES "public"."project_purchase_invoices"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_invoice_items" ADD CONSTRAINT "purchase_invoice_items_purchase_order_product_id_purchase_order_products_id_fk" FOREIGN KEY ("purchase_order_product_id") REFERENCES "public"."purchase_order_products"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_invoice_items" ADD CONSTRAINT "purchase_invoice_items_vendor_work_order_item_id_vendor_work_order_items_id_fk" FOREIGN KEY ("vendor_work_order_item_id") REFERENCES "public"."vendor_work_order_items"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ho_packaging_list" ADD CONSTRAINT "ho_packaging_list_vendor_id_vendor_organizations_id_fk" FOREIGN KEY ("vendor_id") REFERENCES "public"."vendor_organizations"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ho_packaging_list" ADD CONSTRAINT "ho_packaging_list_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ho_packaging_list" ADD CONSTRAINT "ho_packaging_list_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_pii_invoice_id" ON "purchase_invoice_items" USING btree ("purchase_invoice_id");--> statement-breakpoint
CREATE INDEX "idx_pii_po_product_id" ON "purchase_invoice_items" USING btree ("purchase_order_product_id");--> statement-breakpoint
CREATE INDEX "idx_pii_vwo_item_id" ON "purchase_invoice_items" USING btree ("vendor_work_order_item_id");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_ho_packaging_list_pl_number" ON "ho_packaging_list" USING btree ("pl_number");--> statement-breakpoint
CREATE INDEX "idx_ho_packaging_list_direction" ON "ho_packaging_list" USING btree ("direction");--> statement-breakpoint
CREATE INDEX "idx_ho_packaging_list_created_at" ON "ho_packaging_list" USING btree ("created_at");--> statement-breakpoint
ALTER TABLE "ho_in_out" ADD CONSTRAINT "ho_in_out_packaging_list_id_ho_packaging_list_id_fk" FOREIGN KEY ("packaging_list_id") REFERENCES "public"."ho_packaging_list"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_ho_in_out_packaging_list_id" ON "ho_in_out" USING btree ("packaging_list_id");