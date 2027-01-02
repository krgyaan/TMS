CREATE TABLE "sandbox_eway_bills" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"source_type" varchar(20) NOT NULL,
	"sale_invoice_id" bigint,
	"delivery_challan_id" bigint,
	"project_id" bigint NOT NULL,
	"environment" varchar(20) NOT NULL,
	"seller_gstin" varchar(15) NOT NULL,
	"doc_type" varchar(10) NOT NULL,
	"doc_number" varchar(255) NOT NULL,
	"doc_date" date NOT NULL,
	"buyer_gstin" varchar(15),
	"status" varchar(20) DEFAULT 'pending' NOT NULL,
	"eway_bill_no" varchar(20),
	"eway_bill_date" timestamp with time zone,
	"valid_until" timestamp with time zone,
	"transport_mode" varchar(10),
	"vehicle_number" varchar(30),
	"transporter_gstin" varchar(15),
	"transporter_name" varchar(255),
	"distance_km" integer,
	"consignment_value" numeric(20, 2),
	"provider_transaction_id" varchar(100),
	"error_code" varchar(50),
	"error_message" text,
	"attempts" integer DEFAULT 0 NOT NULL,
	"generated_at" timestamp with time zone,
	"cancelled_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "sale_invoices" ADD COLUMN "eway_bill_no" varchar(100);--> statement-breakpoint
ALTER TABLE "sandbox_eway_bills" ADD CONSTRAINT "sandbox_eway_bills_sale_invoice_id_sale_invoices_id_fk" FOREIGN KEY ("sale_invoice_id") REFERENCES "public"."sale_invoices"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sandbox_eway_bills" ADD CONSTRAINT "sandbox_eway_bills_delivery_challan_id_delivery_challans_id_fk" FOREIGN KEY ("delivery_challan_id") REFERENCES "public"."delivery_challans"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "uq_sandbox_eway_bills_active_sale_invoice" ON "sandbox_eway_bills" USING btree ("sale_invoice_id") WHERE "sandbox_eway_bills"."sale_invoice_id" IS NOT NULL AND "sandbox_eway_bills"."status" <> 'cancelled';--> statement-breakpoint
CREATE UNIQUE INDEX "uq_sandbox_eway_bills_active_delivery_challan" ON "sandbox_eway_bills" USING btree ("delivery_challan_id") WHERE "sandbox_eway_bills"."delivery_challan_id" IS NOT NULL AND "sandbox_eway_bills"."status" <> 'cancelled';--> statement-breakpoint
CREATE UNIQUE INDEX "uq_sandbox_eway_bills_active_document" ON "sandbox_eway_bills" USING btree ("environment","seller_gstin","doc_type","doc_number","doc_date") WHERE "sandbox_eway_bills"."status" <> 'cancelled';--> statement-breakpoint
CREATE INDEX "idx_sandbox_eway_bills_sale_invoice" ON "sandbox_eway_bills" USING btree ("sale_invoice_id");--> statement-breakpoint
CREATE INDEX "idx_sandbox_eway_bills_delivery_challan" ON "sandbox_eway_bills" USING btree ("delivery_challan_id");--> statement-breakpoint
CREATE INDEX "idx_sandbox_eway_bills_project" ON "sandbox_eway_bills" USING btree ("project_id","created_at");--> statement-breakpoint
CREATE INDEX "idx_sandbox_eway_bills_status" ON "sandbox_eway_bills" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "idx_sandbox_eway_bills_number" ON "sandbox_eway_bills" USING btree ("eway_bill_no");