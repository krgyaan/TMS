-- ALTER TABLE "payment_instruments" ALTER COLUMN "maker_request_id" SET DATA TYPE varchar(255);--> statement-breakpoint
-- ALTER TABLE "hrms_recruitment_candidates" ADD COLUMN "current_ctc" varchar(64);--> statement-breakpoint
-- ALTER TABLE "hrms_recruitment_candidates" ADD COLUMN "expected_ctc" varchar(64);--> statement-breakpoint
-- ALTER TABLE "hrms_recruitment_candidates" ADD COLUMN "notice_period" varchar(64);--> statement-breakpoint
-- ALTER TABLE "hrms_recruitment_candidates" ADD COLUMN "skills" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
-- ALTER TABLE "hrms_recruitment_candidates" ADD COLUMN "summary" text;--> statement-breakpoint
-- ALTER TABLE "hrms_recruitment_candidates" ADD COLUMN "resume_raw_text" text;--> statement-breakpoint
-- ALTER TABLE "hrms_recruitment_candidates" ADD COLUMN "resume_file_path" varchar(512);--> statement-breakpoint
-- ALTER TABLE "hrms_recruitment_candidates" ADD COLUMN "resume_extraction_meta" jsonb;--> statement-breakpoint
-- ALTER TABLE "project_payment_requests" ADD COLUMN "from_account" varchar(255);--> statement-breakpoint
ALTER TABLE "sale_invoice_items" ADD COLUMN "is_billable" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "sale_invoices" DROP COLUMN "cn_taxable";--> statement-breakpoint
ALTER TABLE "sale_invoices" DROP COLUMN "cn_igst";--> statement-breakpoint
ALTER TABLE "sale_invoices" DROP COLUMN "cn_cgst";--> statement-breakpoint
ALTER TABLE "sale_invoices" DROP COLUMN "cn_sgst";--> statement-breakpoint
ALTER TABLE "sale_invoices" DROP COLUMN "cn_total";--> statement-breakpoint
ALTER TABLE "sale_invoices" DROP COLUMN "credit_note_doc_paths";--> statement-breakpoint
ALTER TABLE "sale_invoices" DROP COLUMN "payment_advice_doc_paths";--> statement-breakpoint
ALTER TABLE "sale_invoices" DROP COLUMN "payment_advice_requested_at";--> statement-breakpoint
ALTER TABLE "sale_invoices" DROP COLUMN "payment_advice_received_at";--> statement-breakpoint
ALTER TABLE "sale_invoices" DROP COLUMN "buyback_invoice_doc_paths";--> statement-breakpoint
ALTER TABLE "sale_invoices" DROP COLUMN "gst_tds";--> statement-breakpoint
ALTER TABLE "sale_invoices" DROP COLUMN "it_tds";--> statement-breakpoint
ALTER TABLE "sale_invoices" DROP COLUMN "ld_deduction";--> statement-breakpoint
ALTER TABLE "sale_invoices" DROP COLUMN "other_deduction";--> statement-breakpoint
ALTER TABLE "sale_invoices" DROP COLUMN "net_received";--> statement-breakpoint
ALTER TABLE "sale_invoices" DROP COLUMN "hold_gst_igst";--> statement-breakpoint
ALTER TABLE "sale_invoices" DROP COLUMN "hold_gst_cgst";--> statement-breakpoint
ALTER TABLE "sale_invoices" DROP COLUMN "hold_gst_sgst";--> statement-breakpoint
ALTER TABLE "sale_invoices" DROP COLUMN "hold_itc";--> statement-breakpoint
ALTER TABLE "sale_invoices" DROP COLUMN "hold_retention";--> statement-breakpoint
ALTER TABLE "sale_invoices" DROP COLUMN "hold_buyback";--> statement-breakpoint
ALTER TABLE "sale_invoices" DROP COLUMN "hold_other";--> statement-breakpoint
ALTER TABLE "sale_invoices" DROP COLUMN "total_hold_amount";--> statement-breakpoint
ALTER TABLE "sale_invoices" DROP COLUMN "hold_released_amount";--> statement-breakpoint
ALTER TABLE "sale_invoices" DROP COLUMN "hold_released_at";