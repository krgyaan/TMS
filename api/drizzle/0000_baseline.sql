CREATE SEQUENCE IF NOT EXISTS "inventory_item_code_seq";--> statement-breakpoint
CREATE TYPE "public"."contact_source" AS ENUM('call_followup', 'visit_followup', 'quotation', 'enquiry');--> statement-breakpoint
CREATE TYPE "public"."followup_type" AS ENUM('mail', 'call', 'visit', 'letter', 'whatsapp');--> statement-breakpoint
CREATE TYPE "public"."mail_frequency" AS ENUM('daily', 'weekly', 'monthly', 'custom');--> statement-breakpoint
CREATE TYPE "public"."recent_follow_up_type" AS ENUM('visit', 'whatsapp', 'letter', 'mail', 'call');--> statement-breakpoint
CREATE TYPE "public"."amc_bill_type" AS ENUM('constant', 'variable');--> statement-breakpoint
CREATE TYPE "public"."assignment_status" AS ENUM('assigned', 'initiated');--> statement-breakpoint
CREATE TYPE "public"."frequency_type" AS ENUM('daily', 'alternate', 'weekly', 'biweekly', 'monthly', 'stopped');--> statement-breakpoint
CREATE TYPE "public"."stop_reason_type" AS ENUM('party_angry', 'objective_achieved', 'not_reachable', 'other');--> statement-breakpoint
CREATE TYPE "public"."user_role" AS ENUM('admin', 'manager', 'user');--> statement-breakpoint
CREATE TYPE "public"."user_team" AS ENUM('AC', 'DC');--> statement-breakpoint
CREATE TYPE "public"."bid_submission_status" AS ENUM('Submission Pending', 'Bid Submitted', 'Tender Missed');--> statement-breakpoint
CREATE TYPE "public"."surety_bond_type" AS ENUM('OFFLINE', 'ONLINE');--> statement-breakpoint
CREATE TYPE "public"."instrument_type" AS ENUM('DD', 'FDR', 'BG', 'Cheque', 'Bank Transfer', 'Portal Payment', 'Surety Bond');--> statement-breakpoint
CREATE TYPE "public"."payment_purpose" AS ENUM('EMD', 'Tender Fee', 'Processing Fee', 'Security Deposit', 'Performance BG', 'Advance Payment', 'Security Bond/Deposit', 'Surety Bond', 'Other Payment', 'Financial', 'Counter Guarantee', 'DD', 'FDR', 'Bank Guarantee', 'Other Security');--> statement-breakpoint
CREATE TYPE "public"."payment_request_type" AS ENUM('TMS', 'Other Than TMS', 'Old Entries', 'Other Than Tender');--> statement-breakpoint
CREATE TYPE "public"."costing_sheet_status" AS ENUM('Pending', 'Submitted', 'Approved', 'Rejected/Redo');--> statement-breakpoint
CREATE TYPE "public"."incomplete_field_status" AS ENUM('pending', 'resolved');--> statement-breakpoint
CREATE TYPE "public"."tq_status" AS ENUM('TQ Received', 'TQ Replied', 'Disqualified, TQ missed', 'Qualified, No TQ received', 'TQ Replied, Qualified');--> statement-breakpoint
CREATE TYPE "public"."entity_type" AS ENUM('TENDER', 'COURIER', 'EMD', 'SERVICE', 'OPERATION');--> statement-breakpoint
CREATE TYPE "public"."timer_status" AS ENUM('not_started', 'running', 'paused', 'completed', 'overdue', 'cancelled', 'stopped');--> statement-breakpoint
CREATE TABLE "employee_imprest_voucher_items" (
	"voucher_id" bigint NOT NULL,
	"imprest_id" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "employee_imprest_voucher_items_voucher_id_imprest_id_pk" PRIMARY KEY("voucher_id","imprest_id")
);
--> statement-breakpoint
CREATE TABLE "fixed_expenses_history" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"expense_id" bigint NOT NULL,
	"party_name" varchar(255) NOT NULL,
	"amount_type" varchar(20) DEFAULT 'fixed' NOT NULL,
	"amount" numeric(15, 2) NOT NULL,
	"payment_mode" varchar(30) DEFAULT 'auto_debit' NOT NULL,
	"account_name" varchar(255),
	"account_number" varchar(100),
	"ifsc_code" varchar(50),
	"category_id" bigint,
	"due_date" date NOT NULL,
	"payment_frequency" varchar(20) DEFAULT 'monthly' NOT NULL,
	"maker_id" bigint,
	"status" varchar(30) DEFAULT 'Awaited Maker' NOT NULL,
	"updated_by" bigint,
	"approved_by" bigint,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "fixed_expenses" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"party_name" varchar(255) NOT NULL,
	"amount_type" varchar(20) DEFAULT 'fixed' NOT NULL,
	"amount" numeric(15, 2) NOT NULL,
	"payment_mode" varchar(30) DEFAULT 'auto_debit' NOT NULL,
	"account_name" varchar(255),
	"account_number" varchar(100),
	"ifsc_code" varchar(50),
	"type" varchar(100) NOT NULL,
	"sub_category" varchar(100),
	"category_id" bigint,
	"due_date" date NOT NULL,
	"payment_frequency" varchar(20) DEFAULT 'monthly' NOT NULL,
	"delete_status" boolean DEFAULT false NOT NULL,
	"maker_id" bigint,
	"created_by" bigint NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "imprest_categories" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"name" varchar(100) NOT NULL,
	"heading" varchar(100),
	"status" boolean DEFAULT true NOT NULL,
	"tally_ledger_id" bigint,
	"project_ledger_id" bigint,
	"business_development_ledger_id" bigint,
	"tally_blocked" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "imprest_categories_name_unique" UNIQUE("name")
);
--> statement-breakpoint
CREATE TABLE "insurance_policies" (
	"id" serial PRIMARY KEY NOT NULL,
	"imprest_id" integer,
	"maker_request_id" integer,
	"project_id" bigint,
	"payment_request_id" integer,
	"insurance_type" varchar(30) NOT NULL,
	"policy_number" varchar(255),
	"insurer_name" varchar(255),
	"start_date" date NOT NULL,
	"end_date" date NOT NULL,
	"policy_document" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"sum_assured" numeric(15, 2) NOT NULL,
	"no_of_manpower" integer,
	"manpower_names" text,
	"location" varchar(255),
	"items_covered" text,
	"lr_copy" jsonb,
	"created_by" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "insurance_policy_links" (
	"id" serial PRIMARY KEY NOT NULL,
	"insurance_policy_id" integer NOT NULL,
	"link_type" varchar(30) DEFAULT 'purchase' NOT NULL,
	"payment_request_id" bigint,
	"maker_request_id" bigint,
	"imprest_id" integer,
	"created_by" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "inventory_item_specifications" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"item_id" bigint NOT NULL,
	"spec_key" varchar(80) NOT NULL,
	"spec_value" varchar(255) NOT NULL,
	"numeric_value" numeric(20, 6),
	"unit_suffix" varchar(40),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "inventory_items" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"item_code" varchar(80) NOT NULL,
	"item_group" varchar(40),
	"team_id" bigint,
	"category" varchar(80),
	"model_number" varchar(120),
	"make_brand" varchar(120),
	"created_by" bigint,
	"updated_by" bigint,
	"item_name" varchar(120) NOT NULL,
	"item_type" varchar(80),
	"description" varchar(500),
	"unit" varchar(80) NOT NULL,
	"conversion_unit" varchar(80),
	"conversion_factor" numeric(20, 10),
	"hsn_code" varchar(30),
	"is_active" boolean DEFAULT true NOT NULL,
	"deleted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "inventory_items_item_code_unique" UNIQUE("item_code")
);
--> statement-breakpoint
CREATE TABLE "item_template_fields" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"template_id" bigint NOT NULL,
	"field_key" varchar(80) NOT NULL,
	"label" varchar(120) NOT NULL,
	"kind" varchar(20) NOT NULL,
	"is_required" boolean DEFAULT false NOT NULL,
	"options" text,
	"min_value" numeric(20, 6),
	"min_exclusive" boolean DEFAULT false NOT NULL,
	"max_value" numeric(20, 6),
	"is_integer" boolean DEFAULT false NOT NULL,
	"suffix" varchar(40),
	"list_column" varchar(40),
	"visibility_rules" text,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "item_templates" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"item_group" varchar(20) NOT NULL,
	"category" varchar(80) NOT NULL,
	"item_name" varchar(120) NOT NULL,
	"code_template" varchar(200),
	"default_hsn" varchar(30),
	"default_hsn_by_field" jsonb,
	"default_unit" varchar(80),
	"unit_options" text,
	"unit_options_by_field" jsonb,
	"default_unit_by_field" jsonb,
	"conversion_pairs" text,
	"conversion_pairs_by_field" jsonb,
	"pending" boolean DEFAULT false NOT NULL,
	"hsn_not_applicable" boolean DEFAULT false NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "loan_advances" (
	"id" serial PRIMARY KEY NOT NULL,
	"loan_party_name" varchar(255) NOT NULL,
	"bank_name" varchar(255) NOT NULL,
	"loan_acc_no" varchar(100) NOT NULL,
	"type_of_loan" varchar(255) NOT NULL,
	"loan_amount" numeric(15, 2) NOT NULL,
	"sanction_letter_date" date NOT NULL,
	"emi_payment_date" date,
	"last_emi_date" date,
	"sanction_letter" jsonb,
	"bank_loan_schedule" jsonb,
	"loan_schedule" text,
	"charge_mca_website" varchar(10) DEFAULT 'No' NOT NULL,
	"tds_to_be_deducted_on_interest" varchar(10) DEFAULT 'No' NOT NULL,
	"loan_close_status" varchar(20) DEFAULT 'Active' NOT NULL,
	"closure_created_mca" jsonb,
	"bank_noc_document" jsonb,
	"principle_outstanding" numeric(15, 2) DEFAULT '0',
	"total_interest_paid" numeric(15, 2) DEFAULT '0',
	"total_penal_charges_paid" numeric(15, 2) DEFAULT '0',
	"total_tds_to_recover" numeric(15, 2) DEFAULT '0',
	"no_of_emis_paid" integer DEFAULT 0,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "loan_advances_loan_acc_no_unique" UNIQUE("loan_acc_no")
);
--> statement-breakpoint
CREATE TABLE "loan_bank_contacts" (
	"id" serial PRIMARY KEY NOT NULL,
	"loan_id" integer NOT NULL,
	"org_name" varchar(255) NOT NULL,
	"person_name" varchar(255) NOT NULL,
	"designation" varchar(255),
	"phone" varchar(20) NOT NULL,
	"email" varchar(255),
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "loan_due_emis" (
	"id" serial PRIMARY KEY NOT NULL,
	"loan_id" integer NOT NULL,
	"emi_date" date NOT NULL,
	"principle_paid" numeric(15, 2) DEFAULT '0' NOT NULL,
	"interest_paid" numeric(15, 2) DEFAULT '0' NOT NULL,
	"tds_to_be_recovered" numeric(15, 2) DEFAULT '0' NOT NULL,
	"penal_charges_paid" numeric(15, 2) DEFAULT '0' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "loan_tds_recoveries" (
	"id" serial PRIMARY KEY NOT NULL,
	"loan_id" integer NOT NULL,
	"tds_amount" numeric(15, 2) NOT NULL,
	"tds_document" jsonb,
	"tds_date" date NOT NULL,
	"tds_recovery_bank_details" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "loan_parties" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"name" varchar(100) NOT NULL,
	"description" text,
	"status" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "loan_parties_name_unique" UNIQUE("name")
);
--> statement-breakpoint
CREATE TABLE "oauth_accounts" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"user_id" bigint NOT NULL,
	"provider" varchar(50) NOT NULL,
	"provider_user_id" varchar(255) NOT NULL,
	"provider_email" varchar(255),
	"avatar" varchar(255),
	"access_token" text NOT NULL,
	"refresh_token" text,
	"expires_at" timestamp with time zone,
	"scopes" text,
	"raw_payload" json,
	"last_refreshed_at" timestamp with time zone,
	"refresh_failure_count" integer DEFAULT 0,
	"is_active" boolean DEFAULT true,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "password_reset_otps" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"user_id" bigint NOT NULL,
	"email" varchar(255) NOT NULL,
	"otp" varchar(6) NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"used" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "permissions" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"module" varchar(100) NOT NULL,
	"action" varchar(50) NOT NULL,
	"description" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "role_permissions" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"role_id" bigint NOT NULL,
	"permission_id" bigint NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "roles" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"name" varchar(255) NOT NULL,
	"guard_name" varchar(50) DEFAULT 'web' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "user_permissions" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"user_id" bigint NOT NULL,
	"permission_id" bigint NOT NULL,
	"granted" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "user_profiles" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"user_id" bigint NOT NULL,
	"first_name" varchar(255),
	"last_name" varchar(255),
	"date_of_birth" date,
	"gender" varchar(20),
	"employee_code" varchar(50),
	"alt_email" varchar(255),
	"emergency_contact_name" varchar(255),
	"emergency_contact_phone" varchar(20),
	"image" varchar(255),
	"signature" varchar(255),
	"date_of_joining" date,
	"date_of_exit" date,
	"timezone" varchar(50) DEFAULT 'Asia/Kolkata' NOT NULL,
	"locale" varchar(10) DEFAULT 'en' NOT NULL,
	"middle_name" varchar(255),
	"phone" varchar(20),
	"marital_status" varchar(20),
	"nationality" varchar(100),
	"aadhar_number" varchar(20),
	"pan_number" varchar(20),
	"current_address" jsonb DEFAULT '{}'::jsonb,
	"permanent_address" jsonb DEFAULT '{}'::jsonb,
	"emergency_contact" jsonb DEFAULT '{}'::jsonb,
	"blood_group" varchar(10),
	"linkedin_profile" varchar(255),
	"pf_number" varchar(50),
	"profile_completed" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_profiles_employee_code_unique" UNIQUE("employee_code")
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"name" varchar(255) NOT NULL,
	"username" varchar(100),
	"email" varchar(255) NOT NULL,
	"mobile" varchar(20),
	"password" varchar(255) NOT NULL,
	"team" integer,
	"primary_team_id" bigint,
	"role_id" bigint,
	"email_verified_at" timestamp with time zone,
	"last_login_at" timestamp with time zone,
	"is_active" boolean DEFAULT true NOT NULL,
	"imprest_ledger_id" bigint,
	"salary_ledger_id" bigint,
	"salary_payable_ledger_id" bigint,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "users_username_unique" UNIQUE("username"),
	CONSTRAINT "users_email_unique" UNIQUE("email")
);
--> statement-breakpoint
CREATE TABLE "broadcasts" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"name" varchar(255) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "broadcasts_name_unique" UNIQUE("name")
);
--> statement-breakpoint
CREATE TABLE "followup_categories" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"name" varchar(100) NOT NULL,
	"status" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "followup_categories_name_unique" UNIQUE("name")
);
--> statement-breakpoint
CREATE TABLE "happy_calling" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"c_d_id" bigint,
	"organization" varchar(255),
	"name" varchar(255) NOT NULL,
	"designation" varchar(255),
	"email" varchar(255),
	"phone" varchar(200),
	"status" varchar(50),
	"lead_priority" varchar(50),
	"broadcast" integer DEFAULT 0 NOT NULL,
	"details" text,
	"created_by" bigint,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "lead_contacts" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "lead_contacts_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"lead_id" bigint,
	"followup_id" bigint,
	"enquiry_id" bigint,
	"name" varchar(255) NOT NULL,
	"designation" varchar(255),
	"phone" varchar(50),
	"email" varchar(255),
	"source" "contact_source" NOT NULL,
	"is_primary" boolean DEFAULT false,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "lead_enquiries" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"lead_id" bigint,
	"happy_calling_id" bigint,
	"tender_id" bigint,
	"team" varchar(29),
	"enq_name" varchar(255) NOT NULL,
	"organisation_id" bigint,
	"item_id" bigint NOT NULL,
	"location_code" varchar(255) NOT NULL,
	"approx_value" numeric(15, 2) NOT NULL,
	"due_date" timestamp with time zone,
	"site_visit_required" boolean DEFAULT false NOT NULL,
	"created_by" bigint NOT NULL,
	"updated_by" bigint,
	"org_abb_name" varchar(50),
	"enquiry_file" text,
	"enquiry_photos" text,
	"organization_name" varchar(255),
	"enquiry_number" varchar(255),
	"rejection_reason" varchar(255),
	"status" varchar(50),
	"enquiry_type" varchar(50),
	"costing_document" varchar(500),
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "lead_followups" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "lead_followups_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"lead_id" bigint,
	"happy_calling_id" bigint,
	"enquiry_id" bigint,
	"source_type" varchar(50) DEFAULT 'lead' NOT NULL,
	"type" "followup_type" NOT NULL,
	"body" text,
	"ve_responsibility" text,
	"attachments" json DEFAULT '[]'::json,
	"next_followup_date" timestamp with time zone,
	"frequency" "mail_frequency",
	"subject" varchar(500),
	"courier_id" bigint,
	"status" varchar(50) DEFAULT 'active' NOT NULL,
	"stop_reason" varchar(255),
	"stopped_at" timestamp with time zone,
	"created_by" bigint,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "lead_types" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"name" varchar(255),
	"status" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now(),
	"updated_at" timestamp with time zone DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "leads" (
	"id" bigint PRIMARY KEY NOT NULL,
	"company_name" varchar(255),
	"name" varchar(255),
	"designation" varchar(255),
	"phone" varchar(255),
	"email" varchar(255),
	"address" varchar(255),
	"live_location" jsonb,
	"country" varchar(2000),
	"state" varchar(255),
	"type" varchar(255),
	"industry" varchar(255),
	"item_id" bigint,
	"team" varchar(255),
	"bd_person" integer,
	"allocated_te" bigint,
	"allocated_by" bigint,
	"allocation_notes" text,
	"allocated_at" timestamp with time zone,
	"points_discussed" text,
	"ve_responsibility" text,
	"mail_followup_count" integer DEFAULT 0,
	"call_followup_count" integer DEFAULT 0,
	"visit_followup_count" integer DEFAULT 0,
	"letter_sent_count" integer DEFAULT 0,
	"whatsapp_followup_count" integer DEFAULT 0,
	"enquiry_received_at" timestamp with time zone,
	"last_mail_sent_at" timestamp with time zone,
	"last_call_at" timestamp with time zone,
	"last_visit_at" timestamp with time zone,
	"last_letter_sent_at" timestamp with time zone,
	"last_whatsapp_sent_at" timestamp with time zone,
	"lead_priority" varchar(50),
	"recent_follow_up" "recent_follow_up_type",
	"is_deleted" boolean DEFAULT false NOT NULL,
	"delete_reason" text,
	"deleted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "site_visit_contacts" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"site_visit_id" bigint NOT NULL,
	"name" varchar(255) NOT NULL,
	"designation" varchar(255),
	"phone" varchar(255),
	"email" varchar(255),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "site_visits" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"enquiry_id" bigint NOT NULL,
	"assigned_to" bigint,
	"scheduled_at" timestamp with time zone,
	"conducted_at" timestamp with time zone,
	"information" text,
	"additional_notes" text,
	"documents" text,
	"status" varchar(50) DEFAULT 'scheduled' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "email_labels" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"user_id" bigint NOT NULL,
	"label_name" varchar(255) NOT NULL,
	"gmail_label_id" varchar(100) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "email_logs" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"reference_type" varchar(50),
	"reference_id" bigint,
	"event_type" varchar(100),
	"from_user_id" bigint,
	"from_email" varchar(255) NOT NULL,
	"to_emails" jsonb NOT NULL,
	"cc_emails" jsonb,
	"subject" varchar(500) NOT NULL,
	"template_name" varchar(100),
	"template_data" jsonb,
	"body_html" text,
	"label_path" varchar(255),
	"status" varchar(20) DEFAULT 'pending',
	"gmail_message_id" varchar(100),
	"gmail_thread_id" varchar(100),
	"error_message" text,
	"attempts" integer DEFAULT 0,
	"last_attempt_at" timestamp with time zone,
	"sent_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "email_threads" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"reference_type" varchar(50) NOT NULL,
	"reference_id" bigint NOT NULL,
	"gmail_thread_id" varchar(100),
	"message_id" varchar(255),
	"created_at" timestamp with time zone DEFAULT now(),
	"updated_at" timestamp with time zone DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "hrms_asset_tracking_history" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"asset_id" bigint NOT NULL,
	"previous_status" varchar(50),
	"new_status" varchar(50) NOT NULL,
	"action_type" varchar(50) NOT NULL,
	"assigned_to_user_id" bigint,
	"assigned_by_user_id" bigint,
	"assigned_date" date,
	"expected_return_date" date,
	"purpose" text,
	"asset_location" varchar(255),
	"return_date" date,
	"return_condition" varchar(20),
	"damage_date" date,
	"damage_type" varchar(100),
	"damage_description" text,
	"is_repairable" varchar(10),
	"lost_date" date,
	"lost_location" varchar(255),
	"lost_circumstances" text,
	"police_report_number" varchar(100),
	"police_report_date" date,
	"repair_start_date" date,
	"repair_end_date" date,
	"repair_estimated_cost" numeric(12, 2),
	"repair_actual_cost" numeric(12, 2),
	"repair_vendor" varchar(255),
	"repair_description" text,
	"deduction_amount" numeric(12, 2),
	"deduction_reason" text,
	"asset_condition_after" varchar(20),
	"disposal_date" date,
	"disposal_type" varchar(50),
	"disposal_reason" text,
	"disposal_amount" numeric(12, 2),
	"disposal_approved_by" varchar(255),
	"remarks" text,
	"changed_by_user_id" bigint,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "hrms_complaints" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"complaint_code" varchar(50) NOT NULL,
	"complainant_id" bigint NOT NULL,
	"created_by" bigint,
	"complaint_type" varchar(100) NOT NULL,
	"complaint_against_type" varchar(50),
	"complaint_against_id" bigint,
	"complaint_against_dept" varchar(255),
	"subject" varchar(500) NOT NULL,
	"description" text NOT NULL,
	"priority" varchar(20) DEFAULT 'medium' NOT NULL,
	"incident_at" timestamp with time zone,
	"incident_location" varchar(255),
	"previous_attempts" text,
	"witnesses" text,
	"supporting_docs" jsonb DEFAULT '[]'::jsonb,
	"expected_resolution" text,
	"status" varchar(50) DEFAULT 'submitted' NOT NULL,
	"assigned_to" bigint,
	"acknowledgment_date" timestamp with time zone,
	"investigation_start_date" date,
	"target_resolution_date" date,
	"status_updated_at" timestamp with time zone,
	"resolution_summary" text,
	"action_taken" text,
	"corrective_measures" text,
	"preventive_measures" text,
	"resolved_by" bigint,
	"resolved_at" timestamp with time zone,
	"satisfaction_rating" integer,
	"feedback_comments" text,
	"reopen_requested" boolean DEFAULT false,
	"reopen_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "hrms_complaints_complaint_code_unique" UNIQUE("complaint_code")
);
--> statement-breakpoint
CREATE TABLE "hrms_employee_assets" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"user_id" bigint,
	"asset_code" varchar(100) NOT NULL,
	"asset_type" varchar(50) NOT NULL,
	"asset_category" varchar(50),
	"brand" varchar(255),
	"model" varchar(255),
	"specifications" text,
	"serial_number" varchar(255),
	"imei_number" varchar(50),
	"license_key" varchar(500),
	"asset_value" numeric(15, 2),
	"asset_condition" varchar(20) DEFAULT 'new',
	"purchase_date" date,
	"purchase_price" numeric(15, 2),
	"purchase_from" varchar(255),
	"assigned_date" date,
	"assigned_by" bigint,
	"expected_return_date" date,
	"purpose" text,
	"asset_location" varchar(255),
	"warranty_from" date,
	"warranty_to" date,
	"insurance_details" text,
	"accessories" jsonb DEFAULT '[]'::jsonb,
	"type_specs" jsonb DEFAULT '{}'::jsonb,
	"asset_photos" jsonb DEFAULT '[]'::jsonb,
	"purchase_invoice_url" varchar(500),
	"warranty_card_url" varchar(500),
	"assignment_form_url" varchar(500),
	"asset_status" varchar(50) DEFAULT 'available' NOT NULL,
	"return_date" date,
	"return_condition" varchar(20),
	"damage_remarks" text,
	"deduction_amount" numeric(15, 2),
	"disposal_date" date,
	"disposal_type" varchar(50),
	"disposal_reason" text,
	"disposal_amount" numeric(12, 2),
	"disposal_approved_by" varchar(255),
	"remarks" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "hrms_employee_assets_asset_code_unique" UNIQUE("asset_code")
);
--> statement-breakpoint
CREATE TABLE "hrms_employee_bank_details" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"user_id" bigint NOT NULL,
	"bank_name" varchar(255) NOT NULL,
	"account_holder_name" varchar(255) NOT NULL,
	"account_number" varchar(50) NOT NULL,
	"ifsc_code" varchar(20) NOT NULL,
	"branch_name" varchar(255),
	"branch_address" text,
	"upi_id" varchar(100),
	"is_primary" boolean DEFAULT false,
	"status" varchar(50) DEFAULT 'active',
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "hrms_employee_documents" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"user_id" bigint NOT NULL,
	"doc_category" varchar(50) NOT NULL,
	"doc_type" varchar(100) NOT NULL,
	"doc_number" varchar(100),
	"file_url" varchar(500) NOT NULL,
	"issue_date" date,
	"expiry_date" date,
	"verification_status" varchar(50) DEFAULT 'pending' NOT NULL,
	"verified_by" bigint,
	"verification_date" date,
	"remarks" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "hrms_employee_education" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"user_id" bigint NOT NULL,
	"degree" varchar(255) NOT NULL,
	"institution" varchar(255) NOT NULL,
	"field_of_study" varchar(255),
	"year_of_completion" integer NOT NULL,
	"grade" varchar(50),
	"status" varchar(50) DEFAULT 'verified',
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "hrms_employee_experience" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"user_id" bigint NOT NULL,
	"company_name" varchar(255),
	"designation" varchar(255),
	"from_date" date,
	"to_date" date,
	"currently_working" boolean DEFAULT false,
	"responsibilities" text,
	"status" varchar(50) DEFAULT 'verified',
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "hrms_employee_profiles" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"user_id" bigint NOT NULL,
	"employee_type" varchar(50) DEFAULT 'full_time' NOT NULL,
	"employee_status" varchar(50) DEFAULT 'active' NOT NULL,
	"work_location" varchar(255),
	"official_email" varchar(255),
	"reporting_tl" bigint,
	"probation_months" integer,
	"probation_end_date" date,
	"salary_type" varchar(20),
	"basic_salary" numeric(12, 2),
	"uan_number" varchar(50),
	"pf_number" varchar(50),
	"esic_number" varchar(50),
	"offer_letter_date" date,
	"joining_letter_issued" boolean DEFAULT false,
	"induction_completed" boolean DEFAULT false,
	"induction_date" date,
	"id_card_issued" boolean DEFAULT false,
	"id_card_issued_date" date,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "hrms_employee_profiles_user_id_unique" UNIQUE("user_id")
);
--> statement-breakpoint
CREATE TABLE "hrms_exit_workflows" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"user_id" bigint NOT NULL,
	"resignation_date" date NOT NULL,
	"last_working_day" date NOT NULL,
	"notice_period_days" integer,
	"exit_reason" varchar(50) NOT NULL,
	"exit_reason_detail" text,
	"resignation_email_url" varchar(500),
	"acceptance_email_url" varchar(500),
	"clearance_status" jsonb DEFAULT '{}'::jsonb,
	"handover_doc_url" varchar(500),
	"project_status_url" varchar(500),
	"client_transition_url" varchar(500),
	"handover_approved_by" bigint,
	"handover_approved_at" timestamp with time zone,
	"assets_returned" boolean DEFAULT false,
	"asset_return_remarks" text,
	"salary_till_lwd" boolean DEFAULT false,
	"leave_encashment" boolean DEFAULT false,
	"incentives_settled" boolean DEFAULT false,
	"notice_period_recovery" boolean DEFAULT false,
	"ff_status" varchar(20) DEFAULT 'pending' NOT NULL,
	"ff_completed_at" timestamp with time zone,
	"exit_interview_done" boolean DEFAULT false,
	"exit_feedback_url" varchar(500),
	"exit_reason_category" varchar(100),
	"experience_letter_url" varchar(500),
	"relieving_letter_url" varchar(500),
	"documents_issued_at" timestamp with time zone,
	"initiated_by" bigint,
	"exit_completed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "hrms_exit_workflows_user_id_unique" UNIQUE("user_id")
);
--> statement-breakpoint
CREATE TABLE "hrms_office_appliance_cleanings" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"cleaning_date" date NOT NULL,
	"appliance_id" bigint NOT NULL,
	"cleaning_type" varchar(80) NOT NULL,
	"done_by" varchar(255),
	"cost" numeric(12, 2) DEFAULT '0',
	"notes" text,
	"created_by" bigint,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "hrms_office_appliance_services" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"service_date" date NOT NULL,
	"appliance_id" bigint NOT NULL,
	"visit_type" varchar(80) NOT NULL,
	"vendor_technician" varchar(255),
	"expense" numeric(12, 2) DEFAULT '0' NOT NULL,
	"next_service_due" date,
	"notes" text,
	"created_by" bigint,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "hrms_office_appliances" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"appliance_code" varchar(50) NOT NULL,
	"appliance_name" varchar(255) NOT NULL,
	"brand_model" varchar(255),
	"location" varchar(255),
	"purchase_date" date,
	"purchase_cost" numeric(12, 2),
	"warranty_expiry" date,
	"service_frequency" varchar(50) DEFAULT 'As Needed' NOT NULL,
	"cleaning_frequency" varchar(50) DEFAULT 'Weekly' NOT NULL,
	"status" varchar(50) DEFAULT 'In Service' NOT NULL,
	"discard_date" date,
	"notes" text,
	"created_by" bigint,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "hrms_office_appliances_appliance_code_unique" UNIQUE("appliance_code")
);
--> statement-breakpoint
CREATE TABLE "hrms_office_equipment" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"category" varchar(50) NOT NULL,
	"equipment_code" varchar(50) NOT NULL,
	"item_name" varchar(255) NOT NULL,
	"unit" varchar(50) NOT NULL,
	"location" varchar(255),
	"opening_qty" numeric(12, 2) DEFAULT '0' NOT NULL,
	"unit_cost" numeric(12, 2) DEFAULT '0' NOT NULL,
	"condition" varchar(50) DEFAULT 'Good' NOT NULL,
	"remarks" text,
	"created_by" bigint,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "hrms_office_equipment_equipment_code_unique" UNIQUE("equipment_code")
);
--> statement-breakpoint
CREATE TABLE "hrms_office_equipment_logs" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"log_date" date NOT NULL,
	"equipment_id" bigint NOT NULL,
	"movement_type" varchar(80) NOT NULL,
	"qty" numeric(12, 2) NOT NULL,
	"cost" numeric(12, 2),
	"reason_notes" text,
	"approved_by" varchar(255),
	"created_by" bigint,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "hrms_office_inventory_consumptions" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"consumption_date" date NOT NULL,
	"item_id" bigint NOT NULL,
	"qty_issued" numeric(12, 2) NOT NULL,
	"issued_to" varchar(255),
	"notes" text,
	"created_by" bigint,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "hrms_office_inventory_items" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"category" varchar(50) NOT NULL,
	"item_code" varchar(50) NOT NULL,
	"item_name" varchar(255) NOT NULL,
	"unit" varchar(50) NOT NULL,
	"min_stock_level" numeric(12, 2) DEFAULT '0' NOT NULL,
	"opening_stock" numeric(12, 2) DEFAULT '0' NOT NULL,
	"created_by" bigint,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "hrms_office_inventory_items_item_code_unique" UNIQUE("item_code")
);
--> statement-breakpoint
CREATE TABLE "hrms_office_inventory_purchases" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"purchase_date" date NOT NULL,
	"item_id" bigint NOT NULL,
	"qty_purchased" numeric(12, 2) NOT NULL,
	"rate" numeric(12, 2) DEFAULT '0' NOT NULL,
	"amount" numeric(14, 2) DEFAULT '0' NOT NULL,
	"supplier" varchar(255),
	"notes" text,
	"created_by" bigint,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "hrms_recruitment_candidates" (
	"id" varchar(64) PRIMARY KEY NOT NULL,
	"candidate_code" varchar(32) NOT NULL,
	"vacancy_id" varchar(64),
	"applied_role" varchar(255) NOT NULL,
	"source" varchar(64) NOT NULL,
	"referrer" varchar(255),
	"start_date" varchar(32) NOT NULL,
	"candidate_name" varchar(255) NOT NULL,
	"employer" varchar(255),
	"designation" varchar(255),
	"contact_no" varchar(64) NOT NULL,
	"email" varchar(255) NOT NULL,
	"annual_salary" numeric(14, 2),
	"experience" numeric(6, 2),
	"current_location" varchar(255),
	"preferred_location" varchar(255),
	"education" varchar(255),
	"company_turnover" varchar(128),
	"cv_file_name" varchar(255),
	"initial_note" text,
	"current_status" varchar(128) NOT NULL,
	"stage_bucket" varchar(64) NOT NULL,
	"next_action" varchar(255),
	"is_closed" boolean DEFAULT false NOT NULL,
	"assigned_hr" varchar(255),
	"assigned_tl" varchar(255),
	"screening" jsonb,
	"call_logs" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"interviews" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"offer" jsonb,
	"joining" jsonb,
	"closure" jsonb,
	"messages_sent" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"activity_log" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"is_sample" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "hrms_recruitment_candidates_candidate_code_unique" UNIQUE("candidate_code")
);
--> statement-breakpoint
CREATE TABLE "hrms_recruitment_reference" (
	"key" varchar(64) PRIMARY KEY NOT NULL,
	"data" jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "hrms_recruitment_referrals" (
	"id" varchar(64) PRIMARY KEY NOT NULL,
	"candidate_id" varchar(64) NOT NULL,
	"candidate_code" varchar(32) NOT NULL,
	"candidate_name" varchar(255) NOT NULL,
	"applied_role" varchar(255) NOT NULL,
	"referrer" varchar(255) NOT NULL,
	"referral_amount" numeric(14, 2),
	"joining_date" varchar(32),
	"payment_due_date" varchar(32),
	"payment_status" varchar(32) DEFAULT 'Pending' NOT NULL,
	"payment_date" varchar(32),
	"remarks" text,
	"is_sample" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "hrms_recruitment_vacancies" (
	"id" varchar(64) PRIMARY KEY NOT NULL,
	"vacancy_code" varchar(32) NOT NULL,
	"position" varchar(255) NOT NULL,
	"function_name" varchar(100) NOT NULL,
	"location" varchar(255),
	"start_date" varchar(32) NOT NULL,
	"total_vacancies" integer DEFAULT 1 NOT NULL,
	"reporting_to" varchar(255) NOT NULL,
	"salary_min" numeric(14, 2),
	"salary_max" numeric(14, 2),
	"salary_period" varchar(32) DEFAULT 'Per Month' NOT NULL,
	"status" varchar(32) DEFAULT 'Active' NOT NULL,
	"jd_status" varchar(32) DEFAULT 'Not Started' NOT NULL,
	"jd_file_name" varchar(255),
	"assigned_hr" varchar(255),
	"initial_remarks" text,
	"status_reason" text,
	"status_effective_date" varchar(32),
	"override_filled_reason" text,
	"progress" jsonb NOT NULL,
	"search_strings" jsonb NOT NULL,
	"activity_log" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"is_sample" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "hrms_recruitment_vacancies_vacancy_code_unique" UNIQUE("vacancy_code")
);
--> statement-breakpoint
CREATE TABLE "hrms_recruitment_whatsapp_templates" (
	"id" varchar(64) PRIMARY KEY NOT NULL,
	"title" varchar(255) NOT NULL,
	"target_status" varchar(128) NOT NULL,
	"body" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "hrms_training_assignments" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"video_id" bigint NOT NULL,
	"user_id" bigint NOT NULL,
	"assigned_by" bigint NOT NULL,
	"status" varchar(50) DEFAULT 'Assigned' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "hrms_training_comments" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"video_id" bigint NOT NULL,
	"user_id" bigint NOT NULL,
	"parent_comment_id" bigint,
	"depth_level" integer DEFAULT 0 NOT NULL,
	"body" text NOT NULL,
	"is_edited" boolean DEFAULT false NOT NULL,
	"edited_at" timestamp with time zone,
	"original_body" text,
	"is_deleted" boolean DEFAULT false NOT NULL,
	"deleted_at" timestamp with time zone,
	"deleted_by" bigint,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "hrms_training_video_events" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"video_id" bigint NOT NULL,
	"user_id" bigint NOT NULL,
	"event_type" varchar(50) NOT NULL,
	"position" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "hrms_training_video_reactions" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"video_id" bigint NOT NULL,
	"user_id" bigint NOT NULL,
	"reaction" varchar(50) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "hrms_training_video_reactions_user_id_video_id_reaction_unique" UNIQUE("user_id","video_id","reaction")
);
--> statement-breakpoint
CREATE TABLE "hrms_training_videos" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"video_code" varchar(50) NOT NULL,
	"title" varchar(500) NOT NULL,
	"description" text,
	"filename" varchar(255) NOT NULL,
	"filepath" varchar(500) NOT NULL,
	"filesize" bigint NOT NULL,
	"duration_seconds" integer,
	"resolution" varchar(50),
	"thumbnail_path" varchar(500),
	"status" varchar(50) DEFAULT 'processing' NOT NULL,
	"storage_provider" varchar(50) DEFAULT 'VPS' NOT NULL,
	"storage_key" varchar(500) NOT NULL,
	"completion_threshold" integer DEFAULT 90 NOT NULL,
	"category" varchar(255),
	"sub_category" varchar(255),
	"tags" jsonb DEFAULT '[]'::jsonb,
	"is_published" boolean DEFAULT true NOT NULL,
	"uploaded_by" bigint,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "hrms_training_videos_video_code_unique" UNIQUE("video_code")
);
--> statement-breakpoint
CREATE TABLE "hrms_training_watch_history" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"user_id" bigint NOT NULL,
	"video_id" bigint NOT NULL,
	"last_position_secs" integer DEFAULT 0 NOT NULL,
	"total_watch_secs" integer DEFAULT 0 NOT NULL,
	"watch_count" integer DEFAULT 0 NOT NULL,
	"completion_pct" numeric(5, 2) DEFAULT '0',
	"is_completed" boolean DEFAULT false NOT NULL,
	"first_watched_at" timestamp with time zone,
	"last_watched_at" timestamp with time zone,
	"completed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "hrms_training_watch_history_user_id_video_id_unique" UNIQUE("user_id","video_id")
);
--> statement-breakpoint
CREATE TABLE "sandbox_webhook_events" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"environment" varchar(20) NOT NULL,
	"event" varchar(150) NOT NULL,
	"payload_hash" varchar(64) NOT NULL,
	"status" varchar(20) DEFAULT 'received' NOT NULL,
	"transaction_id" varchar(100),
	"provider_job_id" varchar(100),
	"error_message" text,
	"attempts" integer DEFAULT 1 NOT NULL,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	"processed_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "sandbox_api_logs" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"environment" varchar(20) NOT NULL,
	"operation" varchar(100) NOT NULL,
	"endpoint" varchar(255) NOT NULL,
	"method" varchar(10) NOT NULL,
	"status" varchar(20) NOT NULL,
	"http_status" integer,
	"latency_ms" integer,
	"provider_transaction_id" varchar(100),
	"error_code" varchar(50),
	"error_message" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sandbox_e_invoices" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"sale_invoice_id" bigint NOT NULL,
	"environment" varchar(20) NOT NULL,
	"seller_gstin" varchar(15) NOT NULL,
	"doc_type" varchar(10) DEFAULT 'INV' NOT NULL,
	"doc_number" varchar(255) NOT NULL,
	"doc_date" date NOT NULL,
	"buyer_gstin" varchar(15),
	"status" varchar(20) DEFAULT 'pending' NOT NULL,
	"irn" varchar(64),
	"ack_no" varchar(30),
	"ack_date" varchar(30),
	"signed_invoice" text,
	"signed_qr" text,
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
CREATE TABLE "tally_ledgers" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"company" varchar(255) NOT NULL,
	"name" varchar(255) NOT NULL,
	"name_normalized" varchar(255) NOT NULL,
	"parent" varchar(255),
	"guid" varchar(100),
	"is_active" boolean DEFAULT true NOT NULL,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "tally_sync_jobs" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"company" varchar(255) NOT NULL,
	"operation" varchar(50) NOT NULL,
	"entity_type" varchar(50) NOT NULL,
	"entity_id" varchar(100) NOT NULL,
	"payload" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"status" varchar(20) DEFAULT 'queued' NOT NULL,
	"priority" integer DEFAULT 0 NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"max_attempts" integer DEFAULT 3 NOT NULL,
	"run_after" timestamp with time zone DEFAULT now() NOT NULL,
	"locked_at" timestamp with time zone,
	"locked_by" varchar(255),
	"depends_on_job_id" bigint,
	"last_error_code" varchar(50),
	"last_error_message" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "tally_sync_ledger" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"company" varchar(255) NOT NULL,
	"entity_type" varchar(50) NOT NULL,
	"entity_id" varchar(100) NOT NULL,
	"source_fingerprint" varchar(64) NOT NULL,
	"amount_paise" bigint NOT NULL,
	"status" varchar(20) DEFAULT 'pending' NOT NULL,
	"tally_voucher_number" varchar(255),
	"tally_voucher_guid" varchar(100),
	"attempts" integer DEFAULT 0 NOT NULL,
	"last_error_code" varchar(50),
	"posted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "whatsapp_logs" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"chat_id" varchar(100) NOT NULL,
	"is_group" boolean DEFAULT false NOT NULL,
	"recipient_phone" varchar(22),
	"message_type" varchar(20) NOT NULL,
	"body" text DEFAULT '' NOT NULL,
	"attachment_name" varchar(255),
	"event_type" varchar(100),
	"reference_type" varchar(50),
	"reference_id" bigint,
	"sent_by" bigint,
	"status" varchar(20) NOT NULL,
	"provider_message_id" varchar(100),
	"attempts" integer DEFAULT 0 NOT NULL,
	"error" text,
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"sent_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "circulars" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"title" varchar(255) NOT NULL,
	"file" varchar(255) NOT NULL,
	"status" boolean DEFAULT true NOT NULL,
	"valid_from" timestamp with time zone NOT NULL,
	"expires_on" timestamp with time zone NOT NULL,
	"uploaded_by" varchar(255) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "documents_submitted" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"name" varchar(100) NOT NULL,
	"status" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "documents_submitted_name_unique" UNIQUE("name")
);
--> statement-breakpoint
CREATE TABLE "industries" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"name" varchar(100) NOT NULL,
	"description" text,
	"status" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "industries_name_unique" UNIQUE("name")
);
--> statement-breakpoint
CREATE TABLE "item_headings" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"name" varchar(100) NOT NULL,
	"team_id" bigint,
	"status" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "item_headings_name_unique" UNIQUE("name")
);
--> statement-breakpoint
CREATE TABLE "items" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"name" varchar(100) NOT NULL,
	"team_id" bigint,
	"heading_id" bigint,
	"status" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "items_name_unique" UNIQUE("name")
);
--> statement-breakpoint
CREATE TABLE "lead_industries" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"name" varchar(255),
	"status" char(1) DEFAULT '1' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now(),
	"updated_at" timestamp with time zone DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "locations" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"name" varchar(100) NOT NULL,
	"state" varchar(100),
	"region" varchar(100),
	"acronym" varchar(20),
	"status" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "locations_name_unique" UNIQUE("name")
);
--> statement-breakpoint
CREATE TABLE "organizations" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"name" varchar(255) NOT NULL,
	"acronym" varchar(50),
	"industry_id" bigint,
	"status" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "organizations_name_unique" UNIQUE("name")
);
--> statement-breakpoint
CREATE TABLE "payment_category" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"purpose" varchar(50) NOT NULL,
	"category" varchar(100) NOT NULL,
	"sub_category" varchar(100),
	"status" varchar(20) DEFAULT 'active' NOT NULL,
	"created_by" bigint NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "projects" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"team_name" varchar(255) NOT NULL,
	"org_id" bigint,
	"item_id" bigint NOT NULL,
	"location_id" bigint,
	"po_no" varchar(255),
	"project_code" varchar(255),
	"project_name" varchar(255),
	"po_upload" jsonb,
	"po_date" date,
	"order_nature" varchar(20),
	"po_received_status" varchar(20),
	"sap_po_upload" jsonb,
	"performance_proof" jsonb,
	"performance_date" date,
	"completion_proof" jsonb,
	"completion_date" date,
	"sap_po_date" date,
	"sap_po_no" varchar(255),
	"tender_id" integer,
	"enquiry_id" bigint,
	"insurance_required" boolean DEFAULT true NOT NULL,
	"insurance_required_remark" varchar(500),
	"wo_basic_detail_id" bigint,
	"created_at" timestamp with time zone,
	"updated_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "states" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"name" varchar(255),
	"status" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now(),
	"updated_at" timestamp with time zone DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "statuses" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"name" varchar(100) NOT NULL,
	"tender_category" varchar(100) DEFAULT 'prep' NOT NULL,
	"status" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "statuses_name_unique" UNIQUE("name")
);
--> statement-breakpoint
CREATE TABLE "teams" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"name" varchar(100) NOT NULL,
	"category" varchar(20),
	"parent_id" bigint,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "transporters" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"name" varchar(255) NOT NULL,
	"gst_no" varchar(15),
	"phone" varchar(50),
	"address" text,
	"status" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "websites" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"name" varchar(255) NOT NULL,
	"url" varchar(255),
	"status" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now(),
	"updated_at" timestamp with time zone DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "project_beneficiaries" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"name" varchar(255),
	"user_id" integer,
	"account_number" varchar(100),
	"ifsc" varchar(50),
	"bank_name" varchar(255),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "gst2b_reco" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"project_id" bigint NOT NULL,
	"po_id" bigint,
	"vwo_id" bigint,
	"invoice_id" bigint NOT NULL,
	"invoice_date" date NOT NULL,
	"invoice_uploaded_at" timestamp NOT NULL,
	"gst_amount" numeric(14, 2) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chk_gr_document" CHECK (("gst2b_reco"."po_id" IS NOT NULL AND "gst2b_reco"."vwo_id" IS NULL) OR ("gst2b_reco"."po_id" IS NULL AND "gst2b_reco"."vwo_id" IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE "inventory_movements" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"inventory_id" bigint,
	"project_id" bigint NOT NULL,
	"movement_type" varchar(50) NOT NULL,
	"reference_id" bigint,
	"warehouse_id" bigint,
	"from_project_id" bigint,
	"to_project_id" bigint,
	"from_warehouse_id" bigint,
	"to_warehouse_id" bigint,
	"po_id" bigint,
	"qty" numeric(20, 2) NOT NULL,
	"price" numeric(20, 2) NOT NULL,
	"item_name" varchar(255) NOT NULL,
	"hsn" varchar(100),
	"created_by" bigint,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "inventory_transfers" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"item_id" bigint NOT NULL,
	"from_project" bigint NOT NULL,
	"to_project" bigint NOT NULL,
	"qty" numeric(20, 2) NOT NULL,
	"price" numeric(20, 2) NOT NULL,
	"remark" text,
	"transferred_by" bigint,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "inventory" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"project_id" bigint NOT NULL,
	"warehouse_id" bigint,
	"item_name" varchar(255) NOT NULL,
	"hsn" varchar(100),
	"price" numeric(20, 2) NOT NULL,
	"qty" numeric(20, 2) NOT NULL,
	"remaining_qty" numeric(20, 2) NOT NULL,
	"line_item" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "wo_kickoff_meetings" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"wo_detail_id" bigint NOT NULL,
	"meeting_date" timestamp with time zone,
	"meeting_link" varchar(500),
	"mom_file_path" varchar(500),
	"mom_uploaded_at" timestamp with time zone,
	"mom_uploaded_by" bigint,
	"status" varchar(50) DEFAULT 'scheduled',
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" bigint,
	"updated_by" bigint,
	CONSTRAINT "wo_kickoff_meetings_wo_detail_id_unique" UNIQUE("wo_detail_id")
);
--> statement-breakpoint
CREATE TABLE "maker_requests" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"request_no" varchar(255),
	"party_name" varchar(255),
	"account_number" varchar(100),
	"bank_name" varchar(255),
	"ifsc" varchar(50),
	"amount" numeric(20, 2),
	"category" varchar(100),
	"payment_mode" varchar(50) DEFAULT 'BANK_TRANSFER' NOT NULL,
	"portal_link" text,
	"bill_files" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"remark" text,
	"status" varchar(50) DEFAULT 'pending' NOT NULL,
	"utr_number" text,
	"rejection_reason" text,
	"requested_by" bigint,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "order_extra_charges" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"project_id" bigint NOT NULL,
	"purchase_order_id" bigint,
	"vendor_work_order_id" bigint,
	"label" varchar(100) NOT NULL,
	"gst_rate" numeric(5, 2) DEFAULT '0' NOT NULL,
	"taxable_amount" numeric(14, 2) NOT NULL,
	"gst_amount" numeric(14, 2) DEFAULT '0' NOT NULL,
	"total_amount" numeric(14, 2) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "project_payment_requests" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"project_id" bigint,
	"beneficiary_id" integer,
	"request_no" varchar(255),
	"party_name" varchar(255),
	"account_number" varchar(100),
	"bank_name" varchar(255),
	"ifsc" varchar(50),
	"amount" numeric(20, 2),
	"payment_against" varchar(50),
	"purchase_invoice_id" bigint,
	"purchase_order_id" bigint,
	"vendor_work_order_id" bigint,
	"uploaded_invoice_file" varchar(500),
	"po_file" varchar(500),
	"payment_mode" varchar(50) DEFAULT 'BANK_TRANSFER' NOT NULL,
	"portal_link" text,
	"bill_files" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"upload_invoice" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"upload_pi" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"upload_invoice_after_payment" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"remark" text,
	"utr_number" text,
	"rejection_reason" text,
	"status" varchar(50) DEFAULT 'pending' NOT NULL,
	"tds_percentage" numeric(5, 2),
	"actual_tds_deducted" numeric(14, 2) DEFAULT '0',
	"requested_by" bigint,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "project_cash_flows" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"project_id" bigint NOT NULL,
	"event_type" varchar(50) NOT NULL,
	"amount" numeric(20, 2) NOT NULL,
	"direction" varchar(20) DEFAULT 'outflow' NOT NULL,
	"reference_type" varchar(50),
	"reference_id" bigint,
	"reference_no" varchar(255),
	"tds_percentage" numeric(5, 2),
	"tds_amount" numeric(14, 2),
	"gst_amount" numeric(14, 2),
	"remark" text,
	"created_by" bigint,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "project_closure_documents" (
	"id" serial PRIMARY KEY NOT NULL,
	"project_id" bigint NOT NULL,
	"category" varchar(64) NOT NULL,
	"document_name" varchar(64) NOT NULL,
	"files" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"uploaded_by" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "project_parties" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"name" varchar(255),
	"alias" varchar(255),
	"gst_no" varchar(50),
	"msme" varchar(50),
	"pan" varchar(100),
	"address" text,
	"email" varchar(100),
	"contact_person" varchar(255),
	"mobile_number" varchar(20),
	"type" varchar(20) DEFAULT 'ship_to' NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "project_parties_type_ship_to_check" CHECK ("project_parties"."type" = 'ship_to')
);
--> statement-breakpoint
CREATE TABLE "project_purchase_invoices" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"project_id" bigint NOT NULL,
	"invoice_no" varchar(255),
	"category" varchar(100),
	"party_name" varchar(255),
	"value_pre_gst" numeric(20, 2),
	"gst_amount" numeric(20, 2),
	"invoice_date" date,
	"uploaded_by" bigint,
	"invoice_file" varchar(500),
	"purchase_order_id" bigint,
	"vendor_work_order_id" bigint,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "purchase_order_products" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"purchase_order_id" bigint NOT NULL,
	"inventory_item_id" bigint,
	"item_code" varchar(80),
	"description" text,
	"hsn_sac" varchar(100),
	"qty" numeric(5, 2) NOT NULL,
	"unit" varchar(20),
	"rate" numeric(12, 2) NOT NULL,
	"taxable_amount" numeric(14, 2) NOT NULL,
	"gst_rate" numeric(5, 2) NOT NULL,
	"gst_amount" numeric(14, 2) NOT NULL,
	"total_amount" numeric(14, 2) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "purchase_orders" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"ship_to_name" varchar(255),
	"shipping_address" text,
	"ship_to_gst" varchar(50),
	"ship_to_pan" varchar(50),
	"project_name" varchar(255),
	"contact_person_name" varchar(255),
	"contact_person_phone" varchar(20),
	"contact_person_email" varchar(255),
	"vendor_contact_person_name" varchar(255),
	"vendor_contact_person_phone" varchar(20),
	"vendor_contact_person_email" varchar(255),
	"seller_organization_id" bigint,
	"seller_gst_id" bigint,
	"vendor_person_id" bigint,
	"ship_to_party_id" bigint,
	"seller_name" varchar(255),
	"seller_address" text,
	"seller_email" varchar(255),
	"seller_gst_no" varchar(50),
	"seller_pan_no" varchar(50),
	"seller_cin_no" varchar(50),
	"seller_msme_no" varchar(50),
	"quotation_no" varchar(100),
	"quotation_date" date,
	"po_type" varchar(20) DEFAULT 'new' NOT NULL,
	"pi_attachments" text,
	"category" varchar(100),
	"po_date" date,
	"po_number" varchar(255),
	"terms_and_conditions" jsonb DEFAULT '[]' NOT NULL,
	"po_raised_by" bigint,
	"cert_recipient" bigint,
	"cert_recipients" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"remarks" text,
	"technical_specs_attachments" text,
	"accessories_packaging_list_attachments" text,
	"team" bigint,
	"tender_id" bigint,
	"project_id" bigint NOT NULL,
	"tds_percentage" numeric(5, 2),
	"tds_section" varchar(20),
	"tds_amount" numeric(14, 2),
	"amount_after_tds" numeric(14, 2),
	"tl_status" smallint DEFAULT 0 NOT NULL,
	"tl_comment" text,
	"tl_feedback" jsonb,
	"po_approved" boolean,
	"po_approval_remark" text,
	"closed_at" timestamp with time zone,
	"closed_by" bigint,
	"closure_note" text,
	"vendor_send_emails" jsonb DEFAULT '{"tl":[],"accounts":[]}'::jsonb NOT NULL,
	"vendor_send_numbers" jsonb DEFAULT '{"tl":[],"accounts":[]}'::jsonb NOT NULL,
	"vendor_copy_sent_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"generated_pdf_versions" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sale_invoice_items" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"sale_invoice_id" bigint NOT NULL,
	"purchase_order_product_id" bigint,
	"line_item_sr_no" integer,
	"unit" varchar(20),
	"hsn_sac" varchar(100),
	"sr_no" integer,
	"item_description" text,
	"quantity" numeric(20, 2),
	"rate" numeric(20, 2),
	"amount" numeric(20, 2),
	"discount_percent" numeric(5, 2) DEFAULT '0' NOT NULL,
	"discount_amount" numeric(20, 2) DEFAULT '0' NOT NULL,
	"purchase_rate" numeric(12, 2),
	"purchase_amount" numeric(20, 2),
	"gst_rate" numeric(5, 2),
	"gst_amount" numeric(14, 2),
	"total_amount" numeric(14, 2),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sale_invoices" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"project_id" bigint NOT NULL,
	"tender_id" bigint,
	"wo_detail_id" bigint,
	"invoice_number" varchar(255),
	"invoice_date" date,
	"project_manager_name" varchar(255),
	"project_manager_phone" varchar(50),
	"project_manager_email" varchar(255),
	"billing_customer_name" varchar(255),
	"billing_address" text,
	"billing_gst" varchar(15),
	"billing_pin" varchar(10),
	"billing_state_name" varchar(100),
	"billing_place_of_supply" varchar(100),
	"billing_contact_person" varchar(255),
	"billing_phone" varchar(50),
	"billing_email" varchar(255),
	"billing_pan_no" varchar(50),
	"billing_address_id" bigint,
	"shipping_customer_name" varchar(255),
	"shipping_address" text,
	"shipping_gst" varchar(15),
	"shipping_pin" varchar(10),
	"shipping_state_name" varchar(100),
	"shipping_place_of_supply" varchar(100),
	"shipping_contact_person" varchar(255),
	"shipping_phone" varchar(50),
	"shipping_pan_no" varchar(50),
	"shipping_address_id" bigint,
	"transporter_id" bigint,
	"transporter_details" jsonb,
	"transport_via" varchar(100),
	"dispatch_from_name" varchar(255),
	"dispatch_from_address" text,
	"dispatch_from_gst" varchar(15),
	"dispatch_vehicle_no" varchar(50),
	"dispatch_lr_no" varchar(100),
	"total_pre_gst" numeric(20, 2),
	"total_gst" numeric(20, 2),
	"freight" numeric(20, 2) DEFAULT '0',
	"other_charges" numeric(20, 2) DEFAULT '0',
	"round_off" numeric(20, 2) DEFAULT '0',
	"grand_total" numeric(20, 2),
	"invoice_taxable_amount" numeric(20, 2),
	"invoice_igst" numeric(14, 2),
	"invoice_cgst" numeric(14, 2),
	"invoice_sgst" numeric(14, 2),
	"invoice_total" numeric(20, 2),
	"invoice_doc_paths" jsonb DEFAULT '[]'::jsonb,
	"cn_taxable" numeric(20, 2),
	"cn_igst" numeric(14, 2),
	"cn_cgst" numeric(14, 2),
	"cn_sgst" numeric(14, 2),
	"cn_total" numeric(20, 2),
	"credit_note_doc_paths" jsonb DEFAULT '[]'::jsonb,
	"payment_advice_doc_paths" jsonb DEFAULT '[]'::jsonb,
	"payment_advice_requested_at" timestamp with time zone,
	"payment_advice_received_at" timestamp with time zone,
	"buyback_invoice_doc_paths" jsonb DEFAULT '[]'::jsonb,
	"gst_tds" numeric(14, 2),
	"it_tds" numeric(14, 2),
	"ld_deduction" numeric(14, 2),
	"other_deduction" numeric(14, 2),
	"net_received" numeric(20, 2),
	"hold_gst_igst" numeric(14, 2),
	"hold_gst_cgst" numeric(14, 2),
	"hold_gst_sgst" numeric(14, 2),
	"hold_itc" numeric(14, 2),
	"hold_retention" numeric(14, 2),
	"hold_buyback" numeric(14, 2),
	"hold_other" numeric(14, 2),
	"total_hold_amount" numeric(20, 2),
	"hold_released_amount" numeric(20, 2),
	"hold_released_at" timestamp with time zone,
	"status" varchar(50) DEFAULT 'tl_pending',
	"tl_status" smallint DEFAULT 0 NOT NULL,
	"tl_comment" text,
	"tl_feedback" jsonb,
	"accounts_approval_remark" text,
	"raised_by" bigint,
	"team" bigint,
	"remarks" text,
	"approved_by" bigint,
	"approved_at" timestamp with time zone,
	"changes_remark" text,
	"vendor_send_emails" jsonb DEFAULT '{"tl":[],"accounts":[]}'::jsonb NOT NULL,
	"vendor_send_numbers" jsonb DEFAULT '{"tl":[],"accounts":[]}'::jsonb NOT NULL,
	"vendor_copy_sent_at" timestamp with time zone,
	"generated_pdf_versions" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"action_logs" jsonb DEFAULT '[]'::jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "tds_returns" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"project_id" bigint NOT NULL,
	"po_id" bigint,
	"vwo_id" bigint,
	"pr_id" bigint NOT NULL,
	"tds_amount" numeric(14, 2) NOT NULL,
	"tds_return_date" date NOT NULL,
	"invoice_date" date,
	"invoice_uploaded_at" timestamp,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chk_tr_document" CHECK (("tds_returns"."po_id" IS NOT NULL AND "tds_returns"."vwo_id" IS NULL) OR ("tds_returns"."po_id" IS NULL AND "tds_returns"."vwo_id" IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE "vendor_work_order_items" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"vendor_work_order_id" bigint NOT NULL,
	"inventory_item_id" bigint,
	"item_code" varchar(80),
	"description" text,
	"hsn_sac" varchar(100),
	"qty" numeric(10, 2) NOT NULL,
	"rate" numeric(12, 2) NOT NULL,
	"taxable_amount" numeric(14, 2) NOT NULL,
	"gst_rate" numeric(5, 2) NOT NULL,
	"gst_amount" numeric(14, 2) NOT NULL,
	"total_amount" numeric(14, 2) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "vendor_work_orders" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"ship_to_name" varchar(255),
	"shipping_address" text,
	"ship_to_gst" varchar(50),
	"ship_to_pan" varchar(50),
	"category" varchar(100),
	"project_name" varchar(255),
	"contact_person_name" varchar(255),
	"contact_person_phone" varchar(20),
	"contact_person_email" varchar(255),
	"vendor_contact_person_name" varchar(255),
	"vendor_contact_person_phone" varchar(20),
	"vendor_contact_person_email" varchar(255),
	"seller_organization_id" bigint,
	"seller_gst_id" bigint,
	"vendor_person_id" bigint,
	"ship_to_party_id" bigint,
	"seller_name" varchar(255),
	"seller_address" text,
	"seller_email" varchar(255),
	"seller_gst_no" varchar(50),
	"seller_pan_no" varchar(50),
	"seller_cin_no" varchar(50),
	"seller_msme_no" varchar(50),
	"wo_date" date,
	"wo_number" varchar(255),
	"terms_and_conditions" jsonb DEFAULT '[]' NOT NULL,
	"wo_raised_by" bigint,
	"cert_recipient" bigint,
	"cert_recipients" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"remarks" text,
	"scope_of_work" text,
	"accessories_packaging_list_attachments" text,
	"team" bigint,
	"tender_id" bigint,
	"project_id" bigint NOT NULL,
	"tds_percentage" numeric(5, 2),
	"tds_section" varchar(20),
	"tds_amount" numeric(14, 2),
	"amount_after_tds" numeric(14, 2),
	"tl_status" smallint DEFAULT 0 NOT NULL,
	"tl_comment" text,
	"tl_feedback" jsonb,
	"wo_approved" boolean,
	"wo_approval_remark" text,
	"closed_at" timestamp with time zone,
	"closed_by" bigint,
	"closure_note" text,
	"vendor_send_emails" jsonb DEFAULT '{"tl":[],"accounts":[]}'::jsonb NOT NULL,
	"vendor_send_numbers" jsonb DEFAULT '{"tl":[],"accounts":[]}'::jsonb NOT NULL,
	"vendor_copy_sent_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"generated_pdf_versions" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "warehouses" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"name" varchar(255) NOT NULL,
	"type" varchar(50) NOT NULL,
	"project_id" bigint,
	"parent_id" bigint,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "wo_acceptance" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"wo_detail_id" bigint NOT NULL,
	"query_raised_at" timestamp with time zone,
	"query_responded_at" timestamp with time zone,
	"final_decision_at" timestamp with time zone,
	"decision" varchar(50),
	"decision_remarks" text,
	"has_amendments_to_review" boolean DEFAULT false,
	"amendments_reviewed_at" timestamp with time zone,
	"followup_id" bigint,
	"followup_initiated_at" timestamp with time zone,
	"amended_wo_received_at" timestamp with time zone,
	"amended_wo_file_path" varchar(500),
	"re_review_count" integer DEFAULT 0,
	"accepted_at" timestamp with time zone,
	"oe_signature_required" boolean DEFAULT true,
	"oe_signed_at" timestamp with time zone,
	"oe_signed_by" bigint,
	"oe_signature_file_path" varchar(500),
	"tl_signature_required" boolean DEFAULT true,
	"tl_signed_at" timestamp with time zone,
	"tl_signed_by" bigint,
	"tl_signature_file_path" varchar(500),
	"authority_letter_generated" boolean DEFAULT false,
	"authority_letter_path" varchar(500),
	"authority_letter_generated_at" timestamp with time zone,
	"signed_wo_file_path" varchar(500),
	"signed_wo_uploaded_at" timestamp with time zone,
	"signed_wo_uploaded_by" bigint,
	"courier_id" bigint,
	"status" varchar(50) DEFAULT 'pending_review',
	"is_completed" boolean DEFAULT false,
	"completed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" bigint,
	"updated_by" bigint,
	CONSTRAINT "wo_acceptance_wo_detail_id_unique" UNIQUE("wo_detail_id")
);
--> statement-breakpoint
CREATE TABLE "wo_amendments" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"wo_detail_id" bigint NOT NULL,
	"created_by_role" varchar(10) NOT NULL,
	"page_no" varchar(100),
	"clause_no" varchar(100),
	"current_statement" text,
	"corrected_statement" text,
	"tl_approved" boolean,
	"tl_remarks" text,
	"tl_reviewed_at" timestamp with time zone,
	"status" varchar(50) DEFAULT 'draft',
	"communicated_at" timestamp with time zone,
	"communicated_by" bigint,
	"client_response" text,
	"client_proof" text,
	"resolved_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" bigint NOT NULL,
	"updated_by" bigint
);
--> statement-breakpoint
CREATE TABLE "wo_basic_details" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"tender_id" bigint,
	"enquiry_id" bigint,
	"team" bigint,
	"wo_number" varchar(255),
	"wo_date" date,
	"project_code" varchar(100),
	"project_name" varchar(255),
	"order_type" varchar(20) DEFAULT 'single',
	"order_sequence" integer DEFAULT 1,
	"order_nature" varchar(20),
	"po_received_status" varchar(20),
	"sap_po_upload" jsonb,
	"current_stage" varchar(50),
	"wo_value_pre_gst" numeric(20, 2),
	"wo_value_gst_amt" numeric(20, 2),
	"receipt_pre_gst" numeric(20, 2),
	"budget_pre_gst" numeric(20, 2),
	"gross_margin" numeric(5, 2),
	"final_price" numeric(20, 2),
	"budget_supply" numeric(20, 2),
	"budget_service" numeric(20, 2),
	"budget_freight" numeric(20, 2),
	"budget_admin" numeric(20, 2),
	"budget_buyback_sale" numeric(20, 2),
	"budget_gem_charges" numeric(20, 2),
	"gem_charges_pre_gst_amount" numeric(20, 2),
	"gem_charges_gst_amount" numeric(20, 2),
	"gem_charges_total_payable" numeric(20, 2),
	"gem_charges_tds_amount" numeric(20, 2),
	"gem_charges_net_payable" numeric(20, 2),
	"wo_draft" varchar(255),
	"tms_documents" jsonb,
	"oe_first" bigint,
	"oe_first_assigned_at" timestamp with time zone,
	"oe_first_assigned_by" bigint,
	"oe_site_visit" bigint,
	"oe_site_visit_assigned_at" timestamp with time zone,
	"oe_site_visit_assigned_by" bigint,
	"oe_docs_prep" bigint,
	"oe_docs_prep_assigned_at" timestamp with time zone,
	"oe_docs_prep_assigned_by" bigint,
	"is_workflow_paused" boolean DEFAULT false,
	"workflow_paused_at" timestamp with time zone,
	"workflow_resumed_at" timestamp with time zone,
	"status" integer DEFAULT 0,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" bigint,
	"updated_by" bigint,
	CONSTRAINT "wo_basic_details_project_code_unique" UNIQUE("project_code")
);
--> statement-breakpoint
CREATE TABLE "wo_billing_addresses" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"wo_detail_id" bigint NOT NULL,
	"sr_nos" jsonb NOT NULL,
	"customer_name" varchar(255) NOT NULL,
	"address" text NOT NULL,
	"gst" varchar(15),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "wo_billing_boq" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"wo_detail_id" bigint NOT NULL,
	"sr_no" integer NOT NULL,
	"inventory_item_id" bigint,
	"item_code" varchar(80),
	"item_description" text NOT NULL,
	"hsn_sac" varchar(100),
	"quantity" numeric(20, 2) NOT NULL,
	"rate" numeric(20, 2) NOT NULL,
	"amount" numeric(20, 2),
	"gst_rate" numeric(5, 2) DEFAULT '0' NOT NULL,
	"gst_amount" numeric(20, 2),
	"total_amount" numeric(20, 2),
	"sort_order" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "wo_buyback_boq" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"wo_detail_id" bigint NOT NULL,
	"sr_no" integer NOT NULL,
	"inventory_item_id" bigint,
	"item_code" varchar(80),
	"item_description" text NOT NULL,
	"hsn_sac" varchar(100),
	"quantity" numeric(20, 2) NOT NULL,
	"rate" numeric(20, 2) NOT NULL,
	"amount" numeric(20, 2),
	"gst_rate" numeric(5, 2) DEFAULT '0' NOT NULL,
	"gst_amount" numeric(20, 2),
	"total_amount" numeric(20, 2),
	"sort_order" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "wo_contacts" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"wo_basic_detail_id" bigint,
	"organization" varchar(100),
	"departments" varchar(20),
	"name" varchar(255),
	"designation" varchar(50),
	"phone" varchar(20),
	"phones" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"email" varchar(255),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "wo_details" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"wo_basic_detail_id" bigint NOT NULL,
	"tender_documents_checklist" jsonb,
	"checklist_completed_at" timestamp with time zone,
	"checklist_incomplete_notified_at" timestamp with time zone,
	"ld_applicable" boolean DEFAULT false,
	"max_ld" numeric(5, 2),
	"ld_start_date" date,
	"max_ld_date" date,
	"is_pbg_applicable" boolean DEFAULT false,
	"filled_bg_format" jsonb,
	"pbg_bg_id" bigint,
	"is_contract_agreement" boolean DEFAULT false,
	"contract_agreement_format" jsonb,
	"detailed_po_applicable" boolean DEFAULT false,
	"detailed_po_followup_id" bigint,
	"swot_strengths" text,
	"swot_weaknesses" text,
	"swot_opportunities" text,
	"swot_threats" text,
	"swot_completed_at" timestamp with time zone,
	"buyback_boq_applicable" boolean DEFAULT false,
	"site_visit_needed" boolean DEFAULT false,
	"site_visit_person" jsonb,
	"documents_from_tendering" jsonb,
	"documents_needed" jsonb,
	"documents_in_house" jsonb,
	"costing_sheet_link" varchar(500),
	"has_discrepancies" boolean DEFAULT false,
	"discrepancy_comments" text,
	"discrepancy_notified_at" timestamp with time zone,
	"oe_wo_amendment_needed" boolean,
	"oe_amendment_submitted_at" timestamp with time zone,
	"oe_signature_prepared" boolean DEFAULT false,
	"courier_request_prepared" boolean DEFAULT false,
	"courier_request_prepared_at" timestamp with time zone,
	"current_page" integer DEFAULT 1,
	"completed_pages" jsonb DEFAULT '[]'::jsonb,
	"skipped_pages" jsonb DEFAULT '[]'::jsonb,
	"started_at" timestamp with time zone,
	"completed_at" timestamp with time zone,
	"status" varchar(50) DEFAULT 'draft',
	"ve_signed" varchar(500),
	"ve_signed_date" date,
	"client_and_ve_signed" varchar(500),
	"client_and_ve_signed_date" date,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" bigint,
	"updated_by" bigint
);
--> statement-breakpoint
CREATE TABLE "wo_details_history" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"wo_detail_id" bigint NOT NULL,
	"page_no" integer,
	"action" varchar(50) NOT NULL,
	"status_after" varchar(50),
	"remarks" text,
	"metadata" jsonb,
	"actor_id" bigint,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "wo_documents" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"wo_detail_id" bigint,
	"type" varchar(50),
	"version" integer,
	"file_path" varchar(500),
	"uploaded_at" timestamp with time zone DEFAULT now() NOT NULL,
	"uploaded_by" bigint
);
--> statement-breakpoint
CREATE TABLE "wo_order_revisions" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"wo_basic_detail_id" bigint NOT NULL,
	"wo_number" varchar(255),
	"wo_date" date,
	"wo_value_pre_gst" numeric(20, 2),
	"wo_value_gst_amt" numeric(20, 2),
	"wo_draft" varchar(255),
	"revision_number" integer NOT NULL,
	"revision_date" timestamp with time zone DEFAULT now() NOT NULL,
	"revised_by" bigint,
	"revision_notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "wo_queries" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"wo_details_id" bigint NOT NULL,
	"query_by" bigint NOT NULL,
	"query_to" varchar(50) NOT NULL,
	"query_to_user_ids" jsonb,
	"query_text" text NOT NULL,
	"query_raised_at" timestamp with time zone DEFAULT now() NOT NULL,
	"response_text" text,
	"responded_by" bigint,
	"responded_at" timestamp with time zone,
	"status" varchar(50) DEFAULT 'pending',
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "wo_shipping_addresses" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"wo_detail_id" bigint NOT NULL,
	"sr_nos" jsonb NOT NULL,
	"customer_name" varchar(255) NOT NULL,
	"address" text NOT NULL,
	"gst" varchar(15),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "amc_bill" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"amc_id" bigint NOT NULL,
	"amc_site_id" bigint NOT NULL,
	"bill_no" integer NOT NULL,
	"bill_due_date" date NOT NULL,
	"status" varchar(50) DEFAULT 'Pending' NOT NULL,
	"invoices" jsonb DEFAULT '[]' NOT NULL,
	"payment_receipts" jsonb DEFAULT '[]' NOT NULL,
	"amount" numeric(10, 2),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "amc_contacts" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"amc_id" bigint NOT NULL,
	"amc_site_id" bigint,
	"name" varchar(255) NOT NULL,
	"organization" varchar(255),
	"mobile" varchar(255) NOT NULL,
	"email" varchar(255),
	"source" varchar(50) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "amc_products" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"amc_id" bigint NOT NULL,
	"item_id" bigint NOT NULL,
	"description" text,
	"make" varchar(255),
	"model" varchar(255),
	"serial_no" varchar(255),
	"quantity" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "amc_services" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"amc_id" bigint NOT NULL,
	"amc_site_id" bigint NOT NULL,
	"bill_id" bigint,
	"service_no" integer NOT NULL,
	"service_due_date" date NOT NULL,
	"status" varchar(50) DEFAULT 'Pending' NOT NULL,
	"service_completed_date" timestamp with time zone,
	"filled_report" varchar(255),
	"signed_report" varchar(255),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "amc_sites" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"amc_id" bigint NOT NULL,
	"name" varchar(255) NOT NULL,
	"address" text NOT NULL,
	"map_link" varchar(255),
	"status" varchar(50) DEFAULT 'Pending' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "amc" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"team_name" varchar(255) NOT NULL,
	"project_id" bigint NOT NULL,
	"created_by" bigint,
	"allocated_te" bigint,
	"service_frequency" varchar(255) NOT NULL,
	"amc_start_date" date NOT NULL,
	"next_service_due" date DEFAULT '2025-06-30' NOT NULL,
	"amc_end_date" date NOT NULL,
	"bill_frequency" varchar(255) NOT NULL,
	"bill_type" "amc_bill_type" DEFAULT 'constant' NOT NULL,
	"bill_value" numeric(10, 2),
	"variable_bills" jsonb,
	"amc_po_path" varchar(255),
	"service_report_path" jsonb DEFAULT '[]'::jsonb,
	"signed_service_report_path" varchar(255),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "service_conference_call_reports" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"complaint_id" bigint NOT NULL,
	"issue_description" text NOT NULL,
	"materials_required" text,
	"actions_planned" text,
	"voice_recording_path" varchar(255),
	"attachments" jsonb,
	"created_by" bigint,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "customer_complaints" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"name" varchar(255) NOT NULL,
	"organization" varchar(255),
	"designation" varchar(255),
	"phone" varchar(20) NOT NULL,
	"email" varchar(255) NOT NULL,
	"site_project_name" varchar(255) NOT NULL,
	"po_no" varchar(100),
	"site_location" varchar(255) NOT NULL,
	"attachment" varchar(255),
	"issue_faced" text,
	"status" varchar(50) DEFAULT 'Pending',
	"ticket_no" varchar(50),
	"created_by" bigint,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "service_customer_feedback" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"complaint_id" bigint NOT NULL,
	"problem_resolved" varchar(1) NOT NULL,
	"satisfaction" integer,
	"suggestions" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "service_engineers" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"complaint_id" bigint NOT NULL,
	"name" varchar(255) NOT NULL,
	"phone" varchar(20) NOT NULL,
	"email" varchar(255) NOT NULL,
	"alloted_by" bigint,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "service_reports" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"complaint_id" bigint NOT NULL,
	"service_engineer_id" bigint,
	"remarks" text NOT NULL,
	"resolution_done" varchar(1),
	"unsigned_photo" jsonb,
	"signed_photo" jsonb,
	"resolved_photo" jsonb,
	"visit_date" timestamp with time zone,
	"uploaded_by" bigint,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "claude_token_usage" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"user_id" bigint,
	"tender_id" bigint,
	"job_id" varchar(100),
	"call_type" varchar(50) DEFAULT 'main_extraction' NOT NULL,
	"model" varchar(100) DEFAULT 'claude-haiku-4-5-20251001' NOT NULL,
	"input_tokens" integer DEFAULT 0 NOT NULL,
	"output_tokens" integer DEFAULT 0 NOT NULL,
	"cache_creation_tokens" integer DEFAULT 0 NOT NULL,
	"cache_read_tokens" integer DEFAULT 0 NOT NULL,
	"total_tokens" integer DEFAULT 0 NOT NULL,
	"estimated_cost_usd" numeric(10, 6) DEFAULT '0' NOT NULL,
	"duration_ms" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "client_directory" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"name" varchar(255) NOT NULL,
	"designation" varchar(255),
	"address" jsonb,
	"email" varchar(255),
	"phone" varchar(200),
	"organization" varchar(255),
	"gifting_tier" varchar(10),
	"remarks" jsonb,
	"created_by" bigint,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "unique_client_email" UNIQUE("email"),
	CONSTRAINT "unique_client_phone" UNIQUE("phone")
);
--> statement-breakpoint
CREATE TABLE "couriers" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" integer NOT NULL,
	"to_org" varchar(255) NOT NULL,
	"to_name" varchar(255) NOT NULL,
	"to_addr" text NOT NULL,
	"to_pin" varchar(255) NOT NULL,
	"to_mobile" varchar(255) NOT NULL,
	"emp_from" integer NOT NULL,
	"del_date" timestamp with time zone NOT NULL,
	"urgency" integer NOT NULL,
	"courier_docs" jsonb DEFAULT '[]'::jsonb,
	"status" integer DEFAULT 0,
	"tracking_number" varchar(255),
	"courier_provider" varchar(255),
	"pickup_date" timestamp with time zone,
	"docket_no" varchar(255),
	"docket_slip" varchar(255),
	"delivery_date" timestamp with time zone,
	"delivery_pod" varchar(255),
	"within_time" boolean,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "employee_imprest_transactions" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" integer NOT NULL,
	"txn_date" date NOT NULL,
	"team_member_name" varchar(255) NOT NULL,
	"amount" integer,
	"project_name" varchar(255) NOT NULL,
	"status" integer DEFAULT 1 NOT NULL,
	"imprest_id" integer,
	"created_at" timestamp with time zone,
	"updated_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "employee_imprests" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" integer,
	"category_id" bigint,
	"team_id" integer,
	"party_name" varchar(255),
	"project_id" bigint,
	"project_name" varchar(255),
	"amount" integer,
	"remark" text NOT NULL,
	"invoice_proof" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"approval_status" integer DEFAULT 0 NOT NULL,
	"tally_status" integer DEFAULT 0 NOT NULL,
	"tally_ledger_id" bigint,
	"tally_ledger_source" varchar(10) DEFAULT 'auto' NOT NULL,
	"tally_ledger_reviewed_by" bigint,
	"tally_ledger_reviewed_at" timestamp with time zone,
	"tally_ledger_note" varchar(500),
	"proof_status" integer DEFAULT 0 NOT NULL,
	"status" integer DEFAULT 1 NOT NULL,
	"date_of_expense" timestamp with time zone NOT NULL,
	"acc_remark" text,
	"approved_date" timestamp with time zone,
	"insurance_policy_id" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "finance_documents" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"document_name" varchar(255),
	"document_type" bigint,
	"financial_year" bigint,
	"document_path" jsonb,
	"created_at" timestamp,
	"updated_at" timestamp
);
--> statement-breakpoint
CREATE TABLE "finance_doc_types" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"document_type" varchar(255) NOT NULL,
	"status" boolean DEFAULT true NOT NULL,
	"created_at" timestamp,
	"updated_at" timestamp
);
--> statement-breakpoint
CREATE TABLE "financial_years" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"financial_year" varchar(255) NOT NULL,
	"status" boolean DEFAULT true NOT NULL,
	"created_at" timestamp,
	"updated_at" timestamp
);
--> statement-breakpoint
CREATE TABLE "follow_up_persons" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "follow_up_persons_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"follow_up_id" bigint NOT NULL,
	"name" varchar(255),
	"email" varchar(255),
	"phone" varchar(20),
	"organization" varchar(255),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "follow_ups" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"emd_id" bigint,
	"area" varchar(255) NOT NULL,
	"party_name" varchar(255) NOT NULL,
	"amount" numeric(15, 2) DEFAULT '0.00' NOT NULL,
	"followup_for" varchar(255),
	"assigned_to_id" bigint,
	"created_by_id" bigint,
	"assignment_status" varchar(255),
	"comment" text,
	"details" text,
	"latest_comment" text,
	"contacts" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"frequency" smallint,
	"start_from" date,
	"next_follow_up_date" date,
	"follow_up_history" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"reminder_count" smallint DEFAULT 1 NOT NULL,
	"stop_reason" smallint,
	"proof_text" text,
	"proof_image_path" varchar(500),
	"stop_remarks" text,
	"attachments" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"last_reminder_sent_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "ho_in_out" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"ho_item_id" bigint NOT NULL,
	"movement_type" varchar(10) NOT NULL,
	"qty" numeric(20, 2) NOT NULL,
	"price" numeric(20, 2) NOT NULL,
	"make" varchar(255),
	"model" varchar(255),
	"proof" text,
	"remark" text,
	"created_by" bigint,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chk_ho_in_out_movement_type" CHECK ("ho_in_out"."movement_type" IN ('IN', 'OUT')),
	CONSTRAINT "chk_ho_in_out_qty_pos" CHECK ("ho_in_out"."qty" > 0),
	CONSTRAINT "chk_ho_in_out_price_nonneg" CHECK ("ho_in_out"."price" >= 0)
);
--> statement-breakpoint
CREATE TABLE "ho_item" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"item_code" bigint NOT NULL,
	"item_description" varchar(500) NOT NULL,
	"warehouse" varchar(20) NOT NULL,
	"project_id" bigint,
	"price" numeric(20, 2) NOT NULL,
	"created_by" bigint,
	"updated_by" bigint,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chk_ho_item_warehouse" CHECK ("ho_item"."warehouse" IN ('HO', 'Project')),
	CONSTRAINT "chk_ho_item_warehouse_project" CHECK (("ho_item"."warehouse" = 'HO' AND "ho_item"."project_id" IS NULL) OR ("ho_item"."warehouse" = 'Project' AND "ho_item"."project_id" IS NOT NULL)),
	CONSTRAINT "chk_ho_item_price_nonneg" CHECK ("ho_item"."price" >= 0)
);
--> statement-breakpoint
CREATE TABLE "other_contacts" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"name" varchar(255) NOT NULL,
	"designation" varchar(255),
	"email" varchar(255),
	"phone" varchar(20),
	"purpose" varchar(255),
	"created_by" bigint,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "pqr_documents" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"team_id" bigint,
	"project_name" varchar(255),
	"value" varchar(255),
	"item" varchar(255),
	"po_date" date,
	"po_document" jsonb,
	"sap_gem_po_date" date,
	"sap_gem_po_document" jsonb,
	"completion_date" date,
	"completion_document" jsonb,
	"performance_certificate" jsonb,
	"remarks" varchar(255),
	"created_at" timestamp,
	"updated_at" timestamp
);
--> statement-breakpoint
CREATE TABLE "url_shorteners" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"token" varchar(12) NOT NULL,
	"url" text NOT NULL,
	"purpose" varchar(50),
	"expires_at" timestamp with time zone,
	"visit_count" integer DEFAULT 0 NOT NULL,
	"created_by" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "url_shorteners_token_unique" UNIQUE("token")
);
--> statement-breakpoint
CREATE TABLE "bid_submissions" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"tender_id" bigint NOT NULL,
	"status" "bid_submission_status" DEFAULT 'Submission Pending' NOT NULL,
	"submission_datetime" timestamp with time zone,
	"final_bidding_price" numeric(15, 2),
	"documents" jsonb,
	"submitted_by" bigint,
	"reason_for_missing" text,
	"reason_status" integer,
	"prevention_measures" text,
	"tms_improvements" text,
	"status_history_metatag" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "bidding_requirements_jobs" (
	"id" serial PRIMARY KEY NOT NULL,
	"tender_id" integer NOT NULL,
	"document_hash" varchar(64) NOT NULL,
	"status" varchar(20) DEFAULT 'pending' NOT NULL,
	"result" jsonb,
	"error_code" varchar(50),
	"error_message" text,
	"user_id" bigint,
	"processing_time_ms" integer,
	"started_at" timestamp with time zone,
	"heartbeat_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "instrument_surety_bond_details" (
	"id" serial PRIMARY KEY NOT NULL,
	"instrument_id" integer NOT NULL,
	"application_no" varchar(100),
	"bond_no" varchar(100),
	"bond_type" "surety_bond_type" NOT NULL,
	"payment_link" varchar(500),
	"total_charges" numeric(15, 2) NOT NULL,
	"stamp_charges" numeric(15, 2),
	"premium_charges" numeric(15, 2),
	"processing_charges" numeric(15, 2),
	"bond_date" date,
	"bond_start_date" date,
	"bond_end_date" date,
	"bond_validity" integer,
	"payment_date_time" timestamp,
	"nbi_document" jsonb,
	"indemnity_agreement" jsonb,
	"surety_authorization_letter" jsonb,
	"surety_proposal" jsonb,
	"surety_bond" jsonb,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "instrument_bg_details" (
	"id" serial PRIMARY KEY NOT NULL,
	"instrument_id" integer NOT NULL,
	"bg_no" varchar(100),
	"bg_date" date,
	"validity_date" date,
	"claim_expiry_date" date,
	"bg_claim" date,
	"bg_expiry_date" date,
	"beneficiary_name" varchar(500),
	"beneficiary_address" text,
	"bank_name" varchar(300),
	"cash_margin_percent" numeric(15, 2),
	"fdr_margin_percent" numeric(15, 2),
	"stamp_charges" numeric(15, 2),
	"sfms_charges" numeric(15, 2),
	"stamp_charges_deducted" numeric(15, 2),
	"sfms_charges_deducted" numeric(15, 2),
	"other_charges_deducted" numeric(15, 2),
	"extended_amount" numeric(15, 2),
	"extended_validity_date" date,
	"extended_claim_expiry_date" date,
	"extended_bank_name" varchar(300),
	"extension_letter_path" varchar(500),
	"cancellation_letter_path" varchar(500),
	"prefilled_signed_bg" text,
	"cover_letter_docx" varchar(500),
	"prefilled_app_docx" varchar(500),
	"authorization_letter_docx" varchar(500),
	"authorization_persons" jsonb,
	"envelope_slip" varchar(500),
	"bg_upload" varchar(500),
	"bg_signed_covering_letter" varchar(500),
	"bg_needs" varchar(255),
	"bg_purpose" varchar(255),
	"bg_soft_copy" varchar(255),
	"bg_po" varchar(255),
	"unique_code" varchar(255),
	"unique_advice_message" text,
	"bg_client_user" varchar(255),
	"bg_client_cp" varchar(255),
	"bg_client_fin" varchar(255),
	"bank_mail_ids" jsonb,
	"bank_mail_ids_cc" jsonb,
	"bg_bank_acc" varchar(255),
	"bg_bank_ifsc" varchar(255),
	"bg_bank_acc_name" varchar(255),
	"courier_no" varchar(255),
	"extension_letter" varchar(500),
	"new_bg_claim" numeric(15, 2),
	"approve_bg" varchar(255),
	"bg_format_te" varchar(255),
	"bg_format_tl" varchar(255),
	"sfms_conf" varchar(255),
	"fdr_amt" numeric(15, 2),
	"fdr_per" numeric(15, 2),
	"fdr_copy" varchar(255),
	"fdr_no" varchar(255),
	"fdr_validity" date,
	"fdr_roi" numeric(15, 2),
	"bg_charge_deducted" numeric(15, 2),
	"new_stamp_charge_deducted" numeric(15, 2),
	"stamp_covering_letter" varchar(255),
	"cancel_remark" text,
	"cancell_confirm" text,
	"bg_fdr_cancel_date" varchar(255),
	"bg_fdr_cancel_amount" numeric(15, 2),
	"bg_fdr_cancel_ref_no" varchar(255),
	"bg2_remark" text,
	"reason_req" text,
	"tl_approval_status" varchar(20) DEFAULT 'PENDING' NOT NULL,
	"tl_approval_remarks" text,
	"tl_rejected_remarks" text,
	"tl_incomplete_remarks" text,
	"tl_approved_by" integer,
	"tl_approved_at" timestamp with time zone,
	"updated_by" integer,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "instrument_cheque_details" (
	"id" serial PRIMARY KEY NOT NULL,
	"instrument_id" integer NOT NULL,
	"cheque_no" varchar(50),
	"cheque_date" date,
	"bank_name" varchar(300),
	"cheque_image_path" varchar(500),
	"cancelled_image_path" varchar(500),
	"linked_dd_id" integer,
	"linked_fdr_id" integer,
	"req_type" varchar(255),
	"cheque_needs" varchar(255),
	"cheque_reason" varchar(255),
	"due_date" date,
	"transfer_date" date,
	"bt_transfer_date" date,
	"handover" varchar(200),
	"confirmation" varchar(200),
	"reference" varchar(200),
	"stop_reason_text" text,
	"cheque_given_from_account" varchar(500),
	"proof_image" varchar(500),
	"remarks" text,
	"amount" numeric(15, 2),
	"delivery_method" varchar(50),
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "instrument_dd_details" (
	"id" serial PRIMARY KEY NOT NULL,
	"instrument_id" integer NOT NULL,
	"dd_no" varchar(100),
	"dd_date" date,
	"req_no" varchar(100),
	"dd_needs" varchar(255),
	"dd_purpose" varchar(255),
	"dd_purpose_reason" text,
	"dd_remarks" text,
	"dd_copy_path" varchar(500),
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "instrument_fdr_details" (
	"id" serial PRIMARY KEY NOT NULL,
	"instrument_id" integer NOT NULL,
	"fdr_no" varchar(100),
	"fdr_date" date,
	"fdr_source" varchar(200),
	"roi" numeric(15, 2),
	"margin_percent" numeric(15, 2),
	"fdr_purpose" varchar(500),
	"fdr_expiry_date" date,
	"fdr_validity" date,
	"fdr_needs" varchar(255),
	"fdr_remark" text,
	"prefilled_signed_fdr" text,
	"upload_documents" text,
	"fdr_copy" text,
	"cover_letter_path" varchar(500),
	"authorization_letter_path" varchar(500),
	"request_letter_path" varchar(500),
	"fdr_form_path" varchar(500),
	"envelope_slip" varchar(500),
	"bank_mail_ids" jsonb,
	"bank_mail_ids_cc" jsonb,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "instrument_status_history" (
	"id" serial PRIMARY KEY NOT NULL,
	"instrument_id" integer NOT NULL,
	"from_status" varchar(100) NOT NULL,
	"to_status" varchar(100) NOT NULL,
	"from_action" integer NOT NULL,
	"to_action" integer NOT NULL,
	"from_stage" integer NOT NULL,
	"to_stage" integer NOT NULL,
	"form_data" jsonb,
	"remarks" text,
	"rejection_reason" text,
	"is_resubmission" boolean DEFAULT false NOT NULL,
	"previous_instrument_id" integer,
	"changed_by" integer NOT NULL,
	"changed_by_name" varchar(200) NOT NULL,
	"changed_by_role" varchar(200) NOT NULL,
	"ip_address" varchar(200) NOT NULL,
	"user_agent" varchar(200) NOT NULL,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "instrument_transfer_details" (
	"id" serial PRIMARY KEY NOT NULL,
	"instrument_id" integer NOT NULL,
	"portal_name" varchar(200),
	"account_name" varchar(500),
	"account_number" varchar(50),
	"ifsc" varchar(20),
	"transaction_date" timestamp,
	"payment_method" varchar(50),
	"utr_msg" text,
	"utr_num" varchar(200),
	"is_netbanking" varchar(255),
	"is_debit" varchar(255),
	"return_transfer_date" date,
	"return_utr" varchar(200),
	"reason" text,
	"remarks" text,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "payment_instruments" (
	"id" serial PRIMARY KEY NOT NULL,
	"request_id" integer NOT NULL,
	"maker_request_id" bigint,
	"instrument_type" "instrument_type" NOT NULL,
	"purpose" varchar(255),
	"amount" numeric(15, 2) NOT NULL,
	"favouring" varchar(500),
	"payable_at" varchar(500),
	"issue_date" date,
	"expiry_date" date,
	"validity_date" date,
	"claim_expiry_date" date,
	"utr" varchar(255),
	"docket_no" varchar(255),
	"courier_address" text,
	"courier_address_json" jsonb,
	"courier_deadline" integer,
	"action" integer DEFAULT 0,
	"status" varchar(100) DEFAULT 'PENDING' NOT NULL,
	"is_active" boolean DEFAULT true,
	"generated_pdf" varchar(500),
	"cancel_pdf" varchar(500),
	"docket_slip" varchar(500),
	"covering_letter" varchar(500),
	"extra_pdf_paths" text,
	"extension_request_pdf" varchar(500),
	"cancellation_request_pdf" varchar(500),
	"req_no" varchar(200),
	"req_receive" varchar(500),
	"reference_no" varchar(200),
	"transfer_date" date,
	"cancelled_date" date,
	"amount_credited" numeric(15, 2),
	"legacy_dd_id" integer,
	"legacy_fdr_id" integer,
	"legacy_bg_id" integer,
	"legacy_cheque_id" integer,
	"legacy_bt_id" integer,
	"legacy_portal_id" integer,
	"legacy_data" jsonb,
	"rejection_reason" text,
	"consent_for_pay" varchar(255) DEFAULT '',
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "payment_request_mom" (
	"id" serial PRIMARY KEY NOT NULL,
	"request_id" integer NOT NULL,
	"instrument_id" integer,
	"remark" text NOT NULL,
	"added_by" integer NOT NULL,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "payment_requests" (
	"id" serial PRIMARY KEY NOT NULL,
	"tender_id" integer DEFAULT 0 NOT NULL,
	"project_id" bigint,
	"type" "payment_request_type" DEFAULT 'TMS',
	"team" integer,
	"tender_no" varchar(500) DEFAULT 'NA',
	"project_name" varchar(500),
	"due_date" timestamp,
	"requested_by" integer,
	"purpose" "payment_purpose" NOT NULL,
	"amount_required" numeric(15, 2) NOT NULL,
	"status" varchar(50) DEFAULT 'Pending',
	"remarks" text,
	"meeting_remarks" jsonb,
	"legacy_emd_id" integer,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "physical_docs" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"tender_id" integer NOT NULL,
	"courier_no" integer NOT NULL,
	"submitted_docs" varchar(2000),
	"created_at" timestamp with time zone DEFAULT now(),
	"updated_at" timestamp with time zone DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "physical_docs_persons" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"physical_doc_id" bigint NOT NULL,
	"name" varchar(255) NOT NULL,
	"email" varchar(255) NOT NULL,
	"phone" varchar(255) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now(),
	"updated_at" timestamp with time zone DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "request_extensions" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"tender_id" bigint NOT NULL,
	"days" integer NOT NULL,
	"reason" text NOT NULL,
	"clients" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"status" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp,
	"updated_at" timestamp
);
--> statement-breakpoint
CREATE TABLE "reverse_auctions" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"tender_id" bigint NOT NULL,
	"tender_no" varchar(255) NOT NULL,
	"bid_submission_date" timestamp,
	"status" varchar(50) DEFAULT 'Under Evaluation' NOT NULL,
	"technically_qualified" varchar(50),
	"disqualification_reason" text,
	"qualified_parties_count" varchar(50),
	"qualified_parties_names" jsonb,
	"ra_start_time" timestamp with time zone,
	"ra_end_time" timestamp with time zone,
	"scheduled_at" timestamp with time zone,
	"ra_result" varchar(50),
	"ve_l1_at_start" varchar(50),
	"ra_start_price" numeric(15, 2),
	"ra_close_price" numeric(15, 2),
	"ra_close_price_l2" numeric(15, 2),
	"ra_our_price" numeric(15, 2),
	"ra_close_time" timestamp with time zone,
	"result_reason" text,
	"screenshot_qualified_parties" text,
	"screenshot_decrements" text,
	"final_result_screenshot" text,
	"result_uploaded_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now(),
	"updated_at" timestamp with time zone DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "rfq_documents" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"rfq_id" bigint NOT NULL,
	"doc_type" varchar(50) NOT NULL,
	"path" text NOT NULL,
	"metadata" jsonb DEFAULT '{}',
	"created_at" timestamp with time zone DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "rfq_items" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"rfq_id" bigint NOT NULL,
	"inventory_item_id" bigint,
	"item_code" varchar(80),
	"hsn_sac" varchar(100),
	"requirement" text NOT NULL,
	"unit" varchar(64),
	"qty" numeric,
	"created_at" timestamp with time zone DEFAULT now(),
	"updated_at" timestamp with time zone DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "rfq_response_documents" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"rfq_response_id" bigint NOT NULL,
	"doc_type" varchar(50) NOT NULL,
	"path" varchar(255) NOT NULL,
	"metadata" jsonb DEFAULT '{}',
	"created_at" timestamp with time zone DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "rfq_response_items" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"rfq_response_id" bigint NOT NULL,
	"item_id" bigint NOT NULL,
	"requirement" text NOT NULL,
	"unit" varchar(64),
	"qty" numeric,
	"unit_price" numeric(15, 2),
	"total_price" numeric(15, 2),
	"created_at" timestamp with time zone DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "rfq_responses" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"rfq_id" bigint NOT NULL,
	"response_status" bigint,
	"organization_id" bigint,
	"vendor_id" bigint NOT NULL,
	"receipt_datetime" timestamp with time zone NOT NULL,
	"gst_percentage" numeric(5, 2),
	"gst_type" varchar(50),
	"delivery_time" integer,
	"freight_type" varchar(50),
	"notes" text,
	"remarks" text,
	"created_at" timestamp with time zone DEFAULT now(),
	"updated_at" timestamp with time zone DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "rfqs" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"tender_id" bigint,
	"project_id" bigint,
	"created_by" bigint,
	"due_date" timestamp with time zone,
	"doc_list" text,
	"requested_organization" varchar(255),
	"requested_vendor" varchar(255),
	"created_at" timestamp with time zone DEFAULT now(),
	"updated_at" timestamp with time zone DEFAULT now(),
	CONSTRAINT "rfqs_scope_check" CHECK (("rfqs"."tender_id" IS NULL) <> ("rfqs"."project_id" IS NULL))
);
--> statement-breakpoint
CREATE TABLE "submit_queries" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"tender_id" bigint NOT NULL,
	"client_contacts" jsonb,
	"created_at" timestamp,
	"updated_at" timestamp
);
--> statement-breakpoint
CREATE TABLE "submit_queries_lists" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"submit_queries_id" bigint NOT NULL,
	"page_no" varchar(20) NOT NULL,
	"clause_no" varchar(20) NOT NULL,
	"query_type" varchar(100) NOT NULL,
	"current_statement" text NOT NULL,
	"requested_statement" text NOT NULL,
	"created_at" timestamp,
	"updated_at" timestamp
);
--> statement-breakpoint
CREATE TABLE "tender_costing_details" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"tender_costing_sheets_id" bigint NOT NULL,
	"submitted_final_price" numeric(15, 2),
	"submitted_receipt_price" numeric(15, 2),
	"submitted_budget_price" numeric(15, 2),
	"submitted_gross_margin" numeric(8, 4),
	"te_remarks" text,
	"submitted_by" bigint,
	"submitted_at" timestamp with time zone,
	"final_price" numeric(15, 2),
	"receipt_price" numeric(15, 2),
	"budget_price" numeric(15, 2),
	"gross_margin" numeric(8, 4),
	"tl_remarks" text,
	"rejection_reason" text,
	"approved_by" bigint,
	"approved_at" timestamp with time zone,
	"status" "costing_sheet_status" DEFAULT 'Pending',
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "tender_costing_sheets" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"tender_id" bigint NOT NULL,
	"google_sheet_url" varchar(500),
	"google_sheet_id" varchar(255),
	"drive_folder_id" varchar(255),
	"sheet_created_by" varchar(255),
	"sheet_created_at" timestamp with time zone,
	"sheet_title" varchar(255),
	"oem_vendor_ids" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "tender_document_checklists" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"tender_id" integer NOT NULL,
	"selected_documents" jsonb,
	"extra_documents" jsonb,
	"submitted_by" bigint,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "tender_document_checklists_tender_id_unique" UNIQUE("tender_id")
);
--> statement-breakpoint
CREATE TABLE "tender_extractions" (
	"id" serial PRIMARY KEY NOT NULL,
	"tender_id" bigint NOT NULL,
	"fields" jsonb NOT NULL,
	"missing_fields" text[],
	"extraction_version" varchar(50) DEFAULT '1.0.0',
	"processing_time_ms" integer,
	"user_id" bigint,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "tender_extractions_tender_id_unique" UNIQUE("tender_id")
);
--> statement-breakpoint
CREATE TABLE "tender_incomplete_fields" (
	"id" serial PRIMARY KEY NOT NULL,
	"tender_id" bigint NOT NULL,
	"field_name" varchar(100) NOT NULL,
	"comment" text NOT NULL,
	"status" "incomplete_field_status" DEFAULT 'pending' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "tender_clients" (
	"id" serial PRIMARY KEY NOT NULL,
	"tender_id" bigint NOT NULL,
	"client_name" varchar(255),
	"client_designation" varchar(255),
	"client_mobile" varchar(255),
	"client_email" varchar(255),
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "tender_financial_documents" (
	"id" serial PRIMARY KEY NOT NULL,
	"tender_id" bigint NOT NULL,
	"document_name" varchar(255) NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "tender_information" (
	"id" serial PRIMARY KEY NOT NULL,
	"tender_id" bigint NOT NULL,
	"oem_experience" varchar(5),
	"tender_value" numeric(15, 2),
	"te_recommendation" varchar(5) NOT NULL,
	"te_rejection_reason" integer,
	"te_rejection_remarks" text,
	"processing_fee_required" varchar(5),
	"processing_fee_amount" numeric(12, 2),
	"processing_fee_mode" text[],
	"tender_fee_required" varchar(5),
	"tender_fee_amount" numeric(12, 2),
	"tender_fee_mode" text[],
	"emd_required" varchar(10),
	"emd_amount" numeric(12, 2),
	"emd_mode" text[],
	"reverse_auction_applicable" varchar(5),
	"payment_terms_supply" integer,
	"payment_terms_installation" integer,
	"bid_validity_days" integer,
	"commercial_evaluation" varchar(50),
	"maf_required" varchar(30),
	"delivery_time_supply" integer,
	"delivery_time_installation_inclusive" boolean,
	"delivery_time_installation_days" integer,
	"pbg_required" varchar(5),
	"pbg_mode" text,
	"pbg_percentage" numeric(5, 2),
	"pbg_duration" integer,
	"sd_required" varchar(5),
	"sd_mode" text,
	"sd_percentage" numeric(5, 2),
	"sd_duration" integer,
	"ld_required" varchar(5),
	"ld_percentage_per_week" numeric(5, 2),
	"max_ld_percentage" numeric(5, 2),
	"physical_docs_required" varchar(5),
	"physical_doc_type" varchar(50),
	"physical_docs_deadline" timestamp,
	"pre_bid_meeting" text,
	"site_visit" text,
	"sample_submission" text,
	"technical_eligibility_age" integer,
	"work_value_type" varchar(50),
	"order_value_1" numeric(12, 2),
	"order_value_2" numeric(12, 2),
	"order_value_3" numeric(12, 2),
	"custom_eligibility_criteria" text,
	"avg_annual_turnover_type" varchar(50),
	"avg_annual_turnover_value" numeric(12, 2),
	"working_capital_type" varchar(50),
	"working_capital_value" numeric(12, 2),
	"solvency_certificate_type" varchar(50),
	"solvency_certificate_value" numeric(12, 2),
	"net_worth_type" varchar(50),
	"net_worth_value" numeric(12, 2),
	"courier_address" text,
	"courier_name" varchar(255),
	"courier_phone" varchar(20),
	"courier_address_line_1" text,
	"courier_address_line_2" text,
	"courier_city" varchar(100),
	"courier_state" varchar(100),
	"courier_pincode" varchar(20),
	"client_details_present" varchar(5),
	"customer_in_contact" varchar(5),
	"courier_details_present" varchar(5),
	"te_final_remark" text,
	"te_rejection_proof" text[],
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "tender_information_tender_id_unique" UNIQUE("tender_id")
);
--> statement-breakpoint
CREATE TABLE "tender_technical_documents" (
	"id" serial PRIMARY KEY NOT NULL,
	"tender_id" bigint NOT NULL,
	"document_name" varchar(255) NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "tender_queries" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"tender_id" bigint NOT NULL,
	"tq_submission_deadline" timestamp with time zone,
	"tq_document_received" varchar(500),
	"received_by" bigint,
	"received_at" timestamp with time zone,
	"status" varchar(50) DEFAULT 'TQ awaited' NOT NULL,
	"replied_datetime" timestamp with time zone,
	"replied_document" varchar(500),
	"proof_of_submission" varchar(500),
	"replied_by" bigint,
	"replied_at" timestamp with time zone,
	"missed_reason" text,
	"prevention_measures" text,
	"tms_improvements" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "tender_query_items" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"tender_query_id" bigint NOT NULL,
	"sr_no" integer NOT NULL,
	"tq_type_id" bigint,
	"query_description" text NOT NULL,
	"response" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "tender_result_details" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"tender_result_id" bigint NOT NULL,
	"result" varchar(50),
	"l1_price" numeric(15, 2),
	"l2_price" numeric(15, 2),
	"our_price" numeric(15, 2),
	"qualified_parties_screenshot" jsonb,
	"final_result_screenshot" jsonb,
	"result_uploaded_at" timestamp with time zone,
	"result_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "tender_results" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"tender_id" bigint NOT NULL,
	"status" varchar(50) DEFAULT 'Under Evaluation' NOT NULL,
	"reverse_auction_id" bigint,
	"technically_qualified" varchar(50),
	"disqualification_reason" text,
	"qualified_parties_count" varchar(50),
	"qualified_parties_names" jsonb,
	"tender_cancelled_screenshot" text,
	"ra_status" varchar(50),
	"tq_status" varchar(50),
	"created_at" timestamp with time zone DEFAULT now(),
	"updated_at" timestamp with time zone DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "tender_status_history" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"tender_id" bigint NOT NULL,
	"prev_status" bigint,
	"new_status" bigint NOT NULL,
	"comment" text,
	"changed_by" bigint NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "tender_infos" (
	"id" serial PRIMARY KEY NOT NULL,
	"team" bigint NOT NULL,
	"tender_no" varchar(255) NOT NULL,
	"organization" bigint,
	"tender_name" varchar(255) NOT NULL,
	"item" bigint NOT NULL,
	"gst_values" numeric(15, 2) DEFAULT '0' NOT NULL,
	"tender_fees" numeric(15, 2) DEFAULT '0' NOT NULL,
	"emd" numeric(15, 2) DEFAULT '0' NOT NULL,
	"team_member" bigint,
	"due_date" timestamp with time zone NOT NULL,
	"remarks" varchar(200),
	"status" bigint DEFAULT 1 NOT NULL,
	"location" bigint,
	"website" bigint,
	"courier_address" text,
	"delete_status" integer DEFAULT 0 NOT NULL,
	"documents" text,
	"tl_remarks" text,
	"tl_approval_remarks" text,
	"tl_approval_timestamp" timestamp with time zone,
	"rfq_to" varchar(200),
	"tl_status" integer DEFAULT 0 NOT NULL,
	"processing_fee_mode" varchar(100),
	"tender_fee_mode" varchar(100),
	"emd_mode" varchar(100),
	"approve_pqr_selection" varchar(50),
	"approve_finance_doc_selection" varchar(50),
	"tender_approval_status" varchar(50),
	"tl_rejection_remarks" text,
	"tl_incomplete_remarks" text,
	"oem_not_allowed" text[],
	"rfq_required" varchar(10),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "tq_types" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"name" varchar(100) NOT NULL,
	"status" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "tq_types_name_unique" UNIQUE("name")
);
--> statement-breakpoint
CREATE TABLE "vendor_accs" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"org_id" bigint NOT NULL,
	"bank_account_name" varchar(255) NOT NULL,
	"account_num" varchar(255) NOT NULL,
	"ifsc_code" varchar(255) NOT NULL,
	"branch" varchar(255),
	"swift_code" varchar(50),
	"created_at" timestamp with time zone,
	"updated_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "vendor_files" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"org_id" bigint NOT NULL,
	"name" varchar(255) NOT NULL,
	"file_path" varchar(255) NOT NULL,
	"created_at" timestamp with time zone,
	"updated_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "vendor_gsts" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"org_id" bigint NOT NULL,
	"gst_state" varchar(255),
	"gst_no" varchar(255),
	"address" text,
	"created_at" timestamp with time zone,
	"updated_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "vendor_organizations" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"name" varchar(255) NOT NULL,
	"category" varchar(50),
	"msme" varchar(50),
	"msme_size" varchar(10),
	"msme_type" varchar(1),
	"major_activity" varchar(50),
	"registration_type" varchar(20),
	"credit_period_days" integer,
	"credit_amount" numeric(14, 2),
	"pan" varchar(100),
	"address" text,
	"status" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "vendor_organizations_name_unique" UNIQUE("name")
);
--> statement-breakpoint
CREATE TABLE "vendors" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"org_id" bigint,
	"name" varchar(255),
	"email" varchar(255),
	"mobile" varchar(22),
	"address" varchar(255),
	"created_at" timestamp with time zone,
	"updated_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "timer_events" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"tracker_id" bigint NOT NULL,
	"event_type" varchar(50) NOT NULL,
	"previous_status" timer_status,
	"new_status" timer_status,
	"performed_by_user_id" bigint,
	"reason" text,
	"duration_change_ms" bigint,
	"snapshot" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "timers" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"entity_type" varchar(50) NOT NULL,
	"entity_id" bigint NOT NULL,
	"stage" varchar(100) NOT NULL,
	"assigned_user_id" bigint,
	"allocated_time_ms" bigint NOT NULL,
	"status" timer_status DEFAULT 'not_started' NOT NULL,
	"started_at" timestamp with time zone,
	"ended_at" timestamp with time zone,
	"paused_at" timestamp with time zone,
	"deadline_at" timestamp with time zone,
	"total_paused_duration_ms" bigint DEFAULT 0 NOT NULL,
	"total_extension_ms" bigint DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by_user_id" bigint,
	"metadata" jsonb DEFAULT '{}'::jsonb
);
--> statement-breakpoint
CREATE TABLE "hrms_onboarding_logs" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"onboarding_id" bigint NOT NULL,
	"action" varchar(100) NOT NULL,
	"performed_by" bigint,
	"metadata" jsonb DEFAULT '{}'::jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "hrms_onboarding_bank_details" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"onboarding_id" bigint NOT NULL,
	"bank_name" varchar(255) NOT NULL,
	"account_holder_name" varchar(255) NOT NULL,
	"account_number" varchar(50) NOT NULL,
	"ifsc_code" varchar(20) NOT NULL,
	"branch_name" varchar(255),
	"branch_address" text,
	"upi_id" varchar(100),
	"is_primary" boolean DEFAULT false,
	"status" varchar(50) DEFAULT 'pending',
	"hr_status" varchar(50) DEFAULT 'pending',
	"hr_remark" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "hrms_onboarding_documents" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"onboarding_id" bigint NOT NULL,
	"doc_category" varchar(50),
	"doc_type" varchar(100),
	"doc_number" varchar(100),
	"file_url" varchar(500) NOT NULL,
	"issue_date" date,
	"expiry_date" date,
	"status" varchar(50) DEFAULT 'pending',
	"hr_status" varchar(50) DEFAULT 'pending',
	"hr_remark" text,
	"verified_by" bigint,
	"verification_date" date,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "hrms_onboarding_education" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"onboarding_id" bigint NOT NULL,
	"degree" varchar(255) NOT NULL,
	"institution" varchar(255) NOT NULL,
	"field_of_study" varchar(255),
	"start_date" date,
	"end_date" date,
	"grade" varchar(50),
	"status" varchar(50) DEFAULT 'pending',
	"hr_status" varchar(50) DEFAULT 'pending',
	"hr_remark" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "hrms_onboarding_experience" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"onboarding_id" bigint NOT NULL,
	"company_name" varchar(255),
	"designation" varchar(255),
	"from_date" date,
	"to_date" date,
	"currently_working" boolean DEFAULT false,
	"responsibilities" text,
	"status" varchar(50) DEFAULT 'pending',
	"hr_status" varchar(50) DEFAULT 'pending',
	"hr_remark" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "hrms_onboarding_induction" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"onboarding_id" bigint NOT NULL,
	"task_name" varchar(255),
	"task_type" varchar(50),
	"assigned_to" bigint,
	"status" varchar(50) DEFAULT 'pending',
	"completed_at" timestamp with time zone,
	"remarks" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "hrms_onboarding_profiles" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"onboarding_id" bigint NOT NULL,
	"first_name" varchar(255),
	"middle_name" varchar(255),
	"last_name" varchar(255),
	"dob" date,
	"gender" varchar(20),
	"marital_status" varchar(20),
	"nationality" varchar(100),
	"email" varchar(255),
	"phone" varchar(20),
	"aadhar_number" varchar(20),
	"pan_number" varchar(20),
	"blood_group" varchar(10),
	"linkedin_profile" varchar(255),
	"pf_number" varchar(50),
	"current_address" jsonb DEFAULT '{}'::jsonb,
	"permanent_address" jsonb DEFAULT '{}'::jsonb,
	"emergency_contact" jsonb DEFAULT '{}'::jsonb,
	"employee_type" varchar(50),
	"employee_status" varchar(50) DEFAULT 'Active',
	"designation_id" bigint,
	"department_id" bigint,
	"reporting_tl" bigint,
	"work_location" varchar(255),
	"date_of_joining" date,
	"probation_months" integer,
	"probation_end_date" date,
	"salary_type" varchar(20),
	"basic_salary" numeric(12, 2),
	"hra" numeric(12, 2),
	"allowances" numeric(12, 2),
	"bonus" numeric(12, 2),
	"pf_applicable" boolean DEFAULT false,
	"esic_applicable" boolean DEFAULT false,
	"status" varchar(50) DEFAULT 'pending',
	"hr_status" varchar(50) DEFAULT 'pending',
	"hr_remark" text,
	"hr_completed" boolean DEFAULT false,
	"employee_completed" boolean DEFAULT false,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "hrms_onboarding_requests" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"user_id" bigint,
	"request_type" varchar(50) DEFAULT 'new_hire' NOT NULL,
	"name" varchar(255) NOT NULL,
	"email" varchar(255) NOT NULL,
	"phone" varchar(20),
	"status" varchar(50) DEFAULT 'pending' NOT NULL,
	"hr_status" varchar(50) DEFAULT 'pending' NOT NULL,
	"profile_status" varchar(50) DEFAULT 'pending',
	"bank_status" varchar(50) DEFAULT 'pending',
	"education_status" varchar(50) DEFAULT 'pending',
	"experience_status" varchar(50) DEFAULT 'pending',
	"document_status" varchar(50) DEFAULT 'pending',
	"induction_status" varchar(50) DEFAULT 'pending',
	"progress" varchar(50) DEFAULT 'pending',
	"approved_by" bigint,
	"approved_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "account_checklist" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"task_name" varchar(255) NOT NULL,
	"frequency" varchar(255) NOT NULL,
	"frequency_condition" integer,
	"responsibility" varchar(255) NOT NULL,
	"accountability" varchar(255) NOT NULL,
	"description" text,
	"created_at" timestamp with time zone DEFAULT now(),
	"updated_at" timestamp with time zone DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "account_checklist_report" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"checklist_id" bigint NOT NULL,
	"responsible_user_id" bigint,
	"accountable_user_id" bigint,
	"due_date" timestamp with time zone,
	"resp_completed_at" timestamp with time zone,
	"acc_completed_at" timestamp with time zone,
	"resp_remark" varchar(2000),
	"resp_result_file" varchar(255),
	"acc_remark" varchar(2000),
	"acc_result_file" varchar(255),
	"resp_timer" varchar(300) DEFAULT '0',
	"acc_timer" varchar(300) DEFAULT '0',
	"created_at" timestamp with time zone DEFAULT now(),
	"updated_at" timestamp with time zone DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "employee_imprest_vouchers" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"voucher_code" varchar(200) NOT NULL,
	"beneficiary_name" varchar(255) NOT NULL,
	"amount" numeric(12, 2) NOT NULL,
	"valid_from" timestamp with time zone NOT NULL,
	"valid_to" timestamp with time zone NOT NULL,
	"prepared_by" varchar(255),
	"accounts_signed_by" varchar(255),
	"accounts_signed_at" timestamp with time zone,
	"admin_signed_by" varchar(255),
	"admin_signed_at" timestamp with time zone,
	"accounts_remark" varchar(500),
	"admin_remark" varchar(500),
	"metadata" jsonb DEFAULT '{}'::jsonb,
	"created_at" timestamp with time zone DEFAULT now(),
	"updated_at" timestamp with time zone DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "emd-responsibilities" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"name" varchar(255),
	"instrument_type" varchar(30),
	"assigned_user_id" bigint,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
ALTER TABLE "employee_imprest_voucher_items" ADD CONSTRAINT "employee_imprest_voucher_items_voucher_id_employee_imprest_vouchers_id_fk" FOREIGN KEY ("voucher_id") REFERENCES "public"."employee_imprest_vouchers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "employee_imprest_voucher_items" ADD CONSTRAINT "employee_imprest_voucher_items_imprest_id_employee_imprests_id_fk" FOREIGN KEY ("imprest_id") REFERENCES "public"."employee_imprests"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fixed_expenses_history" ADD CONSTRAINT "fixed_expenses_history_expense_id_fixed_expenses_id_fk" FOREIGN KEY ("expense_id") REFERENCES "public"."fixed_expenses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fixed_expenses_history" ADD CONSTRAINT "fixed_expenses_history_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fixed_expenses_history" ADD CONSTRAINT "fixed_expenses_history_approved_by_users_id_fk" FOREIGN KEY ("approved_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fixed_expenses" ADD CONSTRAINT "fixed_expenses_category_id_payment_category_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."payment_category"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fixed_expenses" ADD CONSTRAINT "fixed_expenses_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "imprest_categories" ADD CONSTRAINT "imprest_categories_tally_ledger_id_tally_ledgers_id_fk" FOREIGN KEY ("tally_ledger_id") REFERENCES "public"."tally_ledgers"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "imprest_categories" ADD CONSTRAINT "imprest_categories_project_ledger_id_tally_ledgers_id_fk" FOREIGN KEY ("project_ledger_id") REFERENCES "public"."tally_ledgers"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "imprest_categories" ADD CONSTRAINT "imprest_categories_business_development_ledger_id_tally_ledgers_id_fk" FOREIGN KEY ("business_development_ledger_id") REFERENCES "public"."tally_ledgers"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "insurance_policies" ADD CONSTRAINT "insurance_policies_imprest_id_employee_imprests_id_fk" FOREIGN KEY ("imprest_id") REFERENCES "public"."employee_imprests"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "insurance_policies" ADD CONSTRAINT "insurance_policies_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "insurance_policies" ADD CONSTRAINT "insurance_policies_payment_request_id_project_payment_requests_id_fk" FOREIGN KEY ("payment_request_id") REFERENCES "public"."project_payment_requests"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "insurance_policy_links" ADD CONSTRAINT "insurance_policy_links_insurance_policy_id_insurance_policies_id_fk" FOREIGN KEY ("insurance_policy_id") REFERENCES "public"."insurance_policies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "insurance_policy_links" ADD CONSTRAINT "insurance_policy_links_payment_request_id_project_payment_requests_id_fk" FOREIGN KEY ("payment_request_id") REFERENCES "public"."project_payment_requests"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "insurance_policy_links" ADD CONSTRAINT "insurance_policy_links_maker_request_id_project_payment_requests_id_fk" FOREIGN KEY ("maker_request_id") REFERENCES "public"."project_payment_requests"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "insurance_policy_links" ADD CONSTRAINT "insurance_policy_links_imprest_id_employee_imprests_id_fk" FOREIGN KEY ("imprest_id") REFERENCES "public"."employee_imprests"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory_item_specifications" ADD CONSTRAINT "inventory_item_specifications_item_id_inventory_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."inventory_items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory_items" ADD CONSTRAINT "inventory_items_team_id_teams_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."teams"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory_items" ADD CONSTRAINT "inventory_items_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory_items" ADD CONSTRAINT "inventory_items_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "item_template_fields" ADD CONSTRAINT "item_template_fields_template_id_item_templates_id_fk" FOREIGN KEY ("template_id") REFERENCES "public"."item_templates"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "loan_bank_contacts" ADD CONSTRAINT "loan_bank_contacts_loan_id_loan_advances_id_fk" FOREIGN KEY ("loan_id") REFERENCES "public"."loan_advances"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "loan_due_emis" ADD CONSTRAINT "loan_due_emis_loan_id_loan_advances_id_fk" FOREIGN KEY ("loan_id") REFERENCES "public"."loan_advances"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "loan_tds_recoveries" ADD CONSTRAINT "loan_tds_recoveries_loan_id_loan_advances_id_fk" FOREIGN KEY ("loan_id") REFERENCES "public"."loan_advances"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "password_reset_otps" ADD CONSTRAINT "password_reset_otps_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_team_teams_id_fk" FOREIGN KEY ("team") REFERENCES "public"."teams"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_role_id_roles_id_fk" FOREIGN KEY ("role_id") REFERENCES "public"."roles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_imprest_ledger_id_tally_ledgers_id_fk" FOREIGN KEY ("imprest_ledger_id") REFERENCES "public"."tally_ledgers"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_salary_ledger_id_tally_ledgers_id_fk" FOREIGN KEY ("salary_ledger_id") REFERENCES "public"."tally_ledgers"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_salary_payable_ledger_id_tally_ledgers_id_fk" FOREIGN KEY ("salary_payable_ledger_id") REFERENCES "public"."tally_ledgers"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lead_contacts" ADD CONSTRAINT "lead_contacts_followup_id_lead_followups_id_fk" FOREIGN KEY ("followup_id") REFERENCES "public"."lead_followups"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lead_contacts" ADD CONSTRAINT "lead_contacts_enquiry_id_lead_enquiries_id_fk" FOREIGN KEY ("enquiry_id") REFERENCES "public"."lead_enquiries"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lead_enquiries" ADD CONSTRAINT "lead_enquiries_lead_id_leads_id_fk" FOREIGN KEY ("lead_id") REFERENCES "public"."leads"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lead_enquiries" ADD CONSTRAINT "lead_enquiries_happy_calling_id_happy_calling_id_fk" FOREIGN KEY ("happy_calling_id") REFERENCES "public"."happy_calling"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lead_enquiries" ADD CONSTRAINT "lead_enquiries_tender_id_tender_infos_id_fk" FOREIGN KEY ("tender_id") REFERENCES "public"."tender_infos"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lead_followups" ADD CONSTRAINT "lead_followups_lead_id_leads_id_fk" FOREIGN KEY ("lead_id") REFERENCES "public"."leads"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lead_followups" ADD CONSTRAINT "lead_followups_happy_calling_id_happy_calling_id_fk" FOREIGN KEY ("happy_calling_id") REFERENCES "public"."happy_calling"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lead_followups" ADD CONSTRAINT "lead_followups_enquiry_id_lead_enquiries_id_fk" FOREIGN KEY ("enquiry_id") REFERENCES "public"."lead_enquiries"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lead_followups" ADD CONSTRAINT "lead_followups_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_visit_contacts" ADD CONSTRAINT "site_visit_contacts_site_visit_id_site_visits_id_fk" FOREIGN KEY ("site_visit_id") REFERENCES "public"."site_visits"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_visits" ADD CONSTRAINT "site_visits_enquiry_id_lead_enquiries_id_fk" FOREIGN KEY ("enquiry_id") REFERENCES "public"."lead_enquiries"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_visits" ADD CONSTRAINT "site_visits_assigned_to_users_id_fk" FOREIGN KEY ("assigned_to") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hrms_asset_tracking_history" ADD CONSTRAINT "hrms_asset_tracking_history_asset_id_hrms_employee_assets_id_fk" FOREIGN KEY ("asset_id") REFERENCES "public"."hrms_employee_assets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hrms_employee_education" ADD CONSTRAINT "hrms_employee_education_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hrms_employee_experience" ADD CONSTRAINT "hrms_employee_experience_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hrms_office_appliance_cleanings" ADD CONSTRAINT "hrms_office_appliance_cleanings_appliance_id_hrms_office_appliances_id_fk" FOREIGN KEY ("appliance_id") REFERENCES "public"."hrms_office_appliances"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hrms_office_appliance_services" ADD CONSTRAINT "hrms_office_appliance_services_appliance_id_hrms_office_appliances_id_fk" FOREIGN KEY ("appliance_id") REFERENCES "public"."hrms_office_appliances"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hrms_office_equipment_logs" ADD CONSTRAINT "hrms_office_equipment_logs_equipment_id_hrms_office_equipment_id_fk" FOREIGN KEY ("equipment_id") REFERENCES "public"."hrms_office_equipment"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hrms_office_inventory_consumptions" ADD CONSTRAINT "hrms_office_inventory_consumptions_item_id_hrms_office_inventory_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."hrms_office_inventory_items"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hrms_office_inventory_purchases" ADD CONSTRAINT "hrms_office_inventory_purchases_item_id_hrms_office_inventory_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."hrms_office_inventory_items"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hrms_recruitment_candidates" ADD CONSTRAINT "hrms_recruitment_candidates_vacancy_id_hrms_recruitment_vacancies_id_fk" FOREIGN KEY ("vacancy_id") REFERENCES "public"."hrms_recruitment_vacancies"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hrms_recruitment_referrals" ADD CONSTRAINT "hrms_recruitment_referrals_candidate_id_hrms_recruitment_candidates_id_fk" FOREIGN KEY ("candidate_id") REFERENCES "public"."hrms_recruitment_candidates"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hrms_training_assignments" ADD CONSTRAINT "hrms_training_assignments_video_id_hrms_training_videos_id_fk" FOREIGN KEY ("video_id") REFERENCES "public"."hrms_training_videos"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hrms_training_assignments" ADD CONSTRAINT "hrms_training_assignments_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hrms_training_assignments" ADD CONSTRAINT "hrms_training_assignments_assigned_by_users_id_fk" FOREIGN KEY ("assigned_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hrms_training_comments" ADD CONSTRAINT "hrms_training_comments_video_id_hrms_training_videos_id_fk" FOREIGN KEY ("video_id") REFERENCES "public"."hrms_training_videos"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hrms_training_comments" ADD CONSTRAINT "hrms_training_comments_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hrms_training_video_events" ADD CONSTRAINT "hrms_training_video_events_video_id_hrms_training_videos_id_fk" FOREIGN KEY ("video_id") REFERENCES "public"."hrms_training_videos"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hrms_training_video_events" ADD CONSTRAINT "hrms_training_video_events_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hrms_training_video_reactions" ADD CONSTRAINT "hrms_training_video_reactions_video_id_hrms_training_videos_id_fk" FOREIGN KEY ("video_id") REFERENCES "public"."hrms_training_videos"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hrms_training_video_reactions" ADD CONSTRAINT "hrms_training_video_reactions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hrms_training_videos" ADD CONSTRAINT "hrms_training_videos_uploaded_by_users_id_fk" FOREIGN KEY ("uploaded_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hrms_training_watch_history" ADD CONSTRAINT "hrms_training_watch_history_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hrms_training_watch_history" ADD CONSTRAINT "hrms_training_watch_history_video_id_hrms_training_videos_id_fk" FOREIGN KEY ("video_id") REFERENCES "public"."hrms_training_videos"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sandbox_e_invoices" ADD CONSTRAINT "sandbox_e_invoices_sale_invoice_id_sale_invoices_id_fk" FOREIGN KEY ("sale_invoice_id") REFERENCES "public"."sale_invoices"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tally_sync_jobs" ADD CONSTRAINT "tally_sync_jobs_depends_on_job_id_tally_sync_jobs_id_fk" FOREIGN KEY ("depends_on_job_id") REFERENCES "public"."tally_sync_jobs"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_category" ADD CONSTRAINT "payment_category_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_beneficiaries" ADD CONSTRAINT "project_beneficiaries_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gst2b_reco" ADD CONSTRAINT "gst2b_reco_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gst2b_reco" ADD CONSTRAINT "gst2b_reco_po_id_purchase_orders_id_fk" FOREIGN KEY ("po_id") REFERENCES "public"."purchase_orders"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gst2b_reco" ADD CONSTRAINT "gst2b_reco_vwo_id_vendor_work_orders_id_fk" FOREIGN KEY ("vwo_id") REFERENCES "public"."vendor_work_orders"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gst2b_reco" ADD CONSTRAINT "gst2b_reco_invoice_id_project_purchase_invoices_id_fk" FOREIGN KEY ("invoice_id") REFERENCES "public"."project_purchase_invoices"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory_movements" ADD CONSTRAINT "inventory_movements_inventory_id_inventory_id_fk" FOREIGN KEY ("inventory_id") REFERENCES "public"."inventory"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wo_kickoff_meetings" ADD CONSTRAINT "wo_kickoff_meetings_wo_detail_id_wo_details_id_fk" FOREIGN KEY ("wo_detail_id") REFERENCES "public"."wo_details"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_extra_charges" ADD CONSTRAINT "order_extra_charges_purchase_order_id_purchase_orders_id_fk" FOREIGN KEY ("purchase_order_id") REFERENCES "public"."purchase_orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_extra_charges" ADD CONSTRAINT "order_extra_charges_vendor_work_order_id_vendor_work_orders_id_fk" FOREIGN KEY ("vendor_work_order_id") REFERENCES "public"."vendor_work_orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_payment_requests" ADD CONSTRAINT "project_payment_requests_beneficiary_id_project_beneficiaries_id_fk" FOREIGN KEY ("beneficiary_id") REFERENCES "public"."project_beneficiaries"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_cash_flows" ADD CONSTRAINT "project_cash_flows_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_closure_documents" ADD CONSTRAINT "project_closure_documents_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_order_products" ADD CONSTRAINT "purchase_order_products_purchase_order_id_purchase_orders_id_fk" FOREIGN KEY ("purchase_order_id") REFERENCES "public"."purchase_orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_order_products" ADD CONSTRAINT "purchase_order_products_inventory_item_id_inventory_items_id_fk" FOREIGN KEY ("inventory_item_id") REFERENCES "public"."inventory_items"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_seller_organization_id_vendor_organizations_id_fk" FOREIGN KEY ("seller_organization_id") REFERENCES "public"."vendor_organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_seller_gst_id_vendor_gsts_id_fk" FOREIGN KEY ("seller_gst_id") REFERENCES "public"."vendor_gsts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_vendor_person_id_vendors_id_fk" FOREIGN KEY ("vendor_person_id") REFERENCES "public"."vendors"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_ship_to_party_id_project_parties_id_fk" FOREIGN KEY ("ship_to_party_id") REFERENCES "public"."project_parties"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sale_invoice_items" ADD CONSTRAINT "sale_invoice_items_sale_invoice_id_sale_invoices_id_fk" FOREIGN KEY ("sale_invoice_id") REFERENCES "public"."sale_invoices"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sale_invoice_items" ADD CONSTRAINT "sale_invoice_items_purchase_order_product_id_purchase_order_products_id_fk" FOREIGN KEY ("purchase_order_product_id") REFERENCES "public"."purchase_order_products"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sale_invoices" ADD CONSTRAINT "sale_invoices_billing_address_id_wo_billing_addresses_id_fk" FOREIGN KEY ("billing_address_id") REFERENCES "public"."wo_billing_addresses"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sale_invoices" ADD CONSTRAINT "sale_invoices_shipping_address_id_wo_shipping_addresses_id_fk" FOREIGN KEY ("shipping_address_id") REFERENCES "public"."wo_shipping_addresses"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sale_invoices" ADD CONSTRAINT "sale_invoices_transporter_id_transporters_id_fk" FOREIGN KEY ("transporter_id") REFERENCES "public"."transporters"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tds_returns" ADD CONSTRAINT "tds_returns_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tds_returns" ADD CONSTRAINT "tds_returns_po_id_purchase_orders_id_fk" FOREIGN KEY ("po_id") REFERENCES "public"."purchase_orders"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tds_returns" ADD CONSTRAINT "tds_returns_vwo_id_vendor_work_orders_id_fk" FOREIGN KEY ("vwo_id") REFERENCES "public"."vendor_work_orders"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tds_returns" ADD CONSTRAINT "tds_returns_pr_id_project_payment_requests_id_fk" FOREIGN KEY ("pr_id") REFERENCES "public"."project_payment_requests"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vendor_work_order_items" ADD CONSTRAINT "vendor_work_order_items_vendor_work_order_id_vendor_work_orders_id_fk" FOREIGN KEY ("vendor_work_order_id") REFERENCES "public"."vendor_work_orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vendor_work_order_items" ADD CONSTRAINT "vendor_work_order_items_inventory_item_id_inventory_items_id_fk" FOREIGN KEY ("inventory_item_id") REFERENCES "public"."inventory_items"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vendor_work_orders" ADD CONSTRAINT "vendor_work_orders_seller_organization_id_vendor_organizations_id_fk" FOREIGN KEY ("seller_organization_id") REFERENCES "public"."vendor_organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vendor_work_orders" ADD CONSTRAINT "vendor_work_orders_seller_gst_id_vendor_gsts_id_fk" FOREIGN KEY ("seller_gst_id") REFERENCES "public"."vendor_gsts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vendor_work_orders" ADD CONSTRAINT "vendor_work_orders_vendor_person_id_vendors_id_fk" FOREIGN KEY ("vendor_person_id") REFERENCES "public"."vendors"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vendor_work_orders" ADD CONSTRAINT "vendor_work_orders_ship_to_party_id_project_parties_id_fk" FOREIGN KEY ("ship_to_party_id") REFERENCES "public"."project_parties"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wo_acceptance" ADD CONSTRAINT "wo_acceptance_wo_detail_id_wo_details_id_fk" FOREIGN KEY ("wo_detail_id") REFERENCES "public"."wo_details"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wo_amendments" ADD CONSTRAINT "wo_amendments_wo_detail_id_wo_details_id_fk" FOREIGN KEY ("wo_detail_id") REFERENCES "public"."wo_details"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wo_billing_addresses" ADD CONSTRAINT "wo_billing_addresses_wo_detail_id_wo_details_id_fk" FOREIGN KEY ("wo_detail_id") REFERENCES "public"."wo_details"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wo_billing_boq" ADD CONSTRAINT "wo_billing_boq_wo_detail_id_wo_details_id_fk" FOREIGN KEY ("wo_detail_id") REFERENCES "public"."wo_details"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wo_billing_boq" ADD CONSTRAINT "wo_billing_boq_inventory_item_id_inventory_items_id_fk" FOREIGN KEY ("inventory_item_id") REFERENCES "public"."inventory_items"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wo_buyback_boq" ADD CONSTRAINT "wo_buyback_boq_wo_detail_id_wo_details_id_fk" FOREIGN KEY ("wo_detail_id") REFERENCES "public"."wo_details"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wo_buyback_boq" ADD CONSTRAINT "wo_buyback_boq_inventory_item_id_inventory_items_id_fk" FOREIGN KEY ("inventory_item_id") REFERENCES "public"."inventory_items"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wo_contacts" ADD CONSTRAINT "wo_contacts_wo_basic_detail_id_wo_basic_details_id_fk" FOREIGN KEY ("wo_basic_detail_id") REFERENCES "public"."wo_basic_details"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wo_details" ADD CONSTRAINT "wo_details_wo_basic_detail_id_wo_basic_details_id_fk" FOREIGN KEY ("wo_basic_detail_id") REFERENCES "public"."wo_basic_details"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wo_details_history" ADD CONSTRAINT "wo_details_history_wo_detail_id_wo_details_id_fk" FOREIGN KEY ("wo_detail_id") REFERENCES "public"."wo_details"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wo_order_revisions" ADD CONSTRAINT "wo_order_revisions_wo_basic_detail_id_wo_basic_details_id_fk" FOREIGN KEY ("wo_basic_detail_id") REFERENCES "public"."wo_basic_details"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wo_queries" ADD CONSTRAINT "wo_queries_wo_details_id_wo_details_id_fk" FOREIGN KEY ("wo_details_id") REFERENCES "public"."wo_details"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wo_shipping_addresses" ADD CONSTRAINT "wo_shipping_addresses_wo_detail_id_wo_details_id_fk" FOREIGN KEY ("wo_detail_id") REFERENCES "public"."wo_details"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "claude_token_usage" ADD CONSTRAINT "claude_token_usage_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "employee_imprests" ADD CONSTRAINT "employee_imprests_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "employee_imprests" ADD CONSTRAINT "employee_imprests_tally_ledger_id_tally_ledgers_id_fk" FOREIGN KEY ("tally_ledger_id") REFERENCES "public"."tally_ledgers"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "employee_imprests" ADD CONSTRAINT "employee_imprests_tally_ledger_reviewed_by_users_id_fk" FOREIGN KEY ("tally_ledger_reviewed_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ho_in_out" ADD CONSTRAINT "ho_in_out_ho_item_id_ho_item_id_fk" FOREIGN KEY ("ho_item_id") REFERENCES "public"."ho_item"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ho_in_out" ADD CONSTRAINT "ho_in_out_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ho_item" ADD CONSTRAINT "ho_item_item_code_inventory_items_id_fk" FOREIGN KEY ("item_code") REFERENCES "public"."inventory_items"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ho_item" ADD CONSTRAINT "ho_item_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ho_item" ADD CONSTRAINT "ho_item_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ho_item" ADD CONSTRAINT "ho_item_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pqr_documents" ADD CONSTRAINT "pqr_documents_team_id_teams_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."teams"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_request_mom" ADD CONSTRAINT "payment_request_mom_request_id_payment_requests_id_fk" FOREIGN KEY ("request_id") REFERENCES "public"."payment_requests"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_request_mom" ADD CONSTRAINT "payment_request_mom_instrument_id_payment_instruments_id_fk" FOREIGN KEY ("instrument_id") REFERENCES "public"."payment_instruments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_request_mom" ADD CONSTRAINT "payment_request_mom_added_by_users_id_fk" FOREIGN KEY ("added_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_requests" ADD CONSTRAINT "payment_requests_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_requests" ADD CONSTRAINT "payment_requests_team_teams_id_fk" FOREIGN KEY ("team") REFERENCES "public"."teams"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rfq_items" ADD CONSTRAINT "rfq_items_inventory_item_id_inventory_items_id_fk" FOREIGN KEY ("inventory_item_id") REFERENCES "public"."inventory_items"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rfqs" ADD CONSTRAINT "rfqs_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rfqs" ADD CONSTRAINT "rfqs_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "submit_queries_lists" ADD CONSTRAINT "submit_queries_lists_submit_queries_id_submit_queries_id_fk" FOREIGN KEY ("submit_queries_id") REFERENCES "public"."submit_queries"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tender_result_details" ADD CONSTRAINT "tender_result_details_tender_result_id_tender_results_id_fk" FOREIGN KEY ("tender_result_id") REFERENCES "public"."tender_results"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "timer_events" ADD CONSTRAINT "timer_events_tracker_id_timers_id_fk" FOREIGN KEY ("tracker_id") REFERENCES "public"."timers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "timer_events" ADD CONSTRAINT "timer_events_performed_by_user_id_users_id_fk" FOREIGN KEY ("performed_by_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "timers" ADD CONSTRAINT "timers_assigned_user_id_users_id_fk" FOREIGN KEY ("assigned_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "timers" ADD CONSTRAINT "timers_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "account_checklist_report" ADD CONSTRAINT "account_checklist_report_checklist_id_account_checklist_id_fk" FOREIGN KEY ("checklist_id") REFERENCES "public"."account_checklist"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "emd-responsibilities" ADD CONSTRAINT "emd-responsibilities_assigned_user_id_users_id_fk" FOREIGN KEY ("assigned_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_voucher_items_imprest" ON "employee_imprest_voucher_items" USING btree ("imprest_id");--> statement-breakpoint
CREATE INDEX "idx_voucher_items_voucher" ON "employee_imprest_voucher_items" USING btree ("voucher_id");--> statement-breakpoint
CREATE INDEX "idx_fixed_expenses_history_status" ON "fixed_expenses_history" USING btree ("status");--> statement-breakpoint
CREATE INDEX "idx_fixed_expenses_history_expense_id" ON "fixed_expenses_history" USING btree ("expense_id","id");--> statement-breakpoint
CREATE INDEX "idx_fixed_expenses_type" ON "fixed_expenses" USING btree ("type");--> statement-breakpoint
CREATE INDEX "idx_fixed_expenses_due_date" ON "fixed_expenses" USING btree ("due_date");--> statement-breakpoint
CREATE INDEX "idx_imprest_categories_tally_ledger" ON "imprest_categories" USING btree ("tally_ledger_id");--> statement-breakpoint
CREATE INDEX "idx_imprest_categories_project_ledger" ON "imprest_categories" USING btree ("project_ledger_id");--> statement-breakpoint
CREATE INDEX "idx_imprest_categories_bd_ledger" ON "imprest_categories" USING btree ("business_development_ledger_id");--> statement-breakpoint
CREATE UNIQUE INDEX "insurance_policies_imprest_id_idx" ON "insurance_policies" USING btree ("imprest_id");--> statement-breakpoint
CREATE UNIQUE INDEX "insurance_policies_maker_request_id_idx" ON "insurance_policies" USING btree ("maker_request_id");--> statement-breakpoint
CREATE UNIQUE INDEX "insurance_policies_payment_request_id_idx" ON "insurance_policies" USING btree ("payment_request_id");--> statement-breakpoint
CREATE INDEX "idx_insurance_policy_links_policy" ON "insurance_policy_links" USING btree ("insurance_policy_id");--> statement-breakpoint
CREATE UNIQUE INDEX "inventory_item_specs_item_key_uidx" ON "inventory_item_specifications" USING btree ("item_id","spec_key");--> statement-breakpoint
CREATE INDEX "inventory_item_specs_key_value_idx" ON "inventory_item_specifications" USING btree ("spec_key","spec_value");--> statement-breakpoint
CREATE INDEX "inventory_items_category_idx" ON "inventory_items" USING btree ("category");--> statement-breakpoint
CREATE INDEX "inventory_items_created_by_idx" ON "inventory_items" USING btree ("created_by");--> statement-breakpoint
CREATE UNIQUE INDEX "item_template_fields_template_key_uidx" ON "item_template_fields" USING btree ("template_id","field_key");--> statement-breakpoint
CREATE INDEX "item_template_fields_template_sort_idx" ON "item_template_fields" USING btree ("template_id","sort_order");--> statement-breakpoint
CREATE UNIQUE INDEX "item_templates_category_item_uidx" ON "item_templates" USING btree ("category","item_name");--> statement-breakpoint
CREATE INDEX "item_templates_group_category_idx" ON "item_templates" USING btree ("item_group","category");--> statement-breakpoint
CREATE INDEX "password_reset_otps_user_id_used_idx" ON "password_reset_otps" USING btree ("user_id","used");--> statement-breakpoint
CREATE UNIQUE INDEX "permissions_module_action_idx" ON "permissions" USING btree ("module","action");--> statement-breakpoint
CREATE UNIQUE INDEX "role_permissions_unique_idx" ON "role_permissions" USING btree ("role_id","permission_id");--> statement-breakpoint
CREATE INDEX "role_permissions_role_idx" ON "role_permissions" USING btree ("role_id");--> statement-breakpoint
CREATE UNIQUE INDEX "roles_name_guard_index" ON "roles" USING btree ("name","guard_name");--> statement-breakpoint
CREATE UNIQUE INDEX "user_permissions_unique_idx" ON "user_permissions" USING btree ("user_id","permission_id");--> statement-breakpoint
CREATE INDEX "user_permissions_user_idx" ON "user_permissions" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "users_mobile_idx" ON "users" USING btree ("mobile");--> statement-breakpoint
CREATE INDEX "users_imprest_ledger_idx" ON "users" USING btree ("imprest_ledger_id");--> statement-breakpoint
CREATE INDEX "users_salary_ledger_idx" ON "users" USING btree ("salary_ledger_id");--> statement-breakpoint
CREATE INDEX "users_salary_payable_ledger_idx" ON "users" USING btree ("salary_payable_ledger_id");--> statement-breakpoint
CREATE INDEX "idx_happy_calling_name" ON "happy_calling" USING btree ("name");--> statement-breakpoint
CREATE INDEX "idx_happy_calling_org" ON "happy_calling" USING btree ("organization");--> statement-breakpoint
CREATE INDEX "idx_happy_calling_priority" ON "happy_calling" USING btree ("lead_priority");--> statement-breakpoint
CREATE INDEX "idx_hrms_oi_app_cleanings_appliance_id" ON "hrms_office_appliance_cleanings" USING btree ("appliance_id");--> statement-breakpoint
CREATE INDEX "idx_hrms_oi_app_cleanings_date" ON "hrms_office_appliance_cleanings" USING btree ("cleaning_date");--> statement-breakpoint
CREATE INDEX "idx_hrms_oi_app_services_appliance_id" ON "hrms_office_appliance_services" USING btree ("appliance_id");--> statement-breakpoint
CREATE INDEX "idx_hrms_oi_app_services_date" ON "hrms_office_appliance_services" USING btree ("service_date");--> statement-breakpoint
CREATE INDEX "idx_hrms_oi_equipment_category" ON "hrms_office_equipment" USING btree ("category");--> statement-breakpoint
CREATE INDEX "idx_hrms_oi_eq_logs_equipment_id" ON "hrms_office_equipment_logs" USING btree ("equipment_id");--> statement-breakpoint
CREATE INDEX "idx_hrms_oi_eq_logs_date" ON "hrms_office_equipment_logs" USING btree ("log_date");--> statement-breakpoint
CREATE INDEX "idx_hrms_oi_consumptions_item_id" ON "hrms_office_inventory_consumptions" USING btree ("item_id");--> statement-breakpoint
CREATE INDEX "idx_hrms_oi_consumptions_date" ON "hrms_office_inventory_consumptions" USING btree ("consumption_date");--> statement-breakpoint
CREATE INDEX "idx_hrms_oi_items_category" ON "hrms_office_inventory_items" USING btree ("category");--> statement-breakpoint
CREATE INDEX "idx_hrms_oi_purchases_item_id" ON "hrms_office_inventory_purchases" USING btree ("item_id");--> statement-breakpoint
CREATE INDEX "idx_hrms_oi_purchases_date" ON "hrms_office_inventory_purchases" USING btree ("purchase_date");--> statement-breakpoint
CREATE INDEX "idx_hrms_recruitment_candidates_vacancy" ON "hrms_recruitment_candidates" USING btree ("vacancy_id");--> statement-breakpoint
CREATE INDEX "idx_hrms_recruitment_candidates_email" ON "hrms_recruitment_candidates" USING btree ("email");--> statement-breakpoint
CREATE INDEX "idx_hrms_recruitment_candidates_stage" ON "hrms_recruitment_candidates" USING btree ("stage_bucket");--> statement-breakpoint
CREATE INDEX "idx_hrms_recruitment_referrals_candidate" ON "hrms_recruitment_referrals" USING btree ("candidate_id");--> statement-breakpoint
CREATE INDEX "idx_hrms_recruitment_vacancies_status" ON "hrms_recruitment_vacancies" USING btree ("status");--> statement-breakpoint
CREATE INDEX "idx_hrms_recruitment_vacancies_function" ON "hrms_recruitment_vacancies" USING btree ("function_name");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_sandbox_webhook_events_payload" ON "sandbox_webhook_events" USING btree ("environment","payload_hash");--> statement-breakpoint
CREATE INDEX "idx_sandbox_webhook_events_status" ON "sandbox_webhook_events" USING btree ("status","received_at");--> statement-breakpoint
CREATE INDEX "idx_sandbox_webhook_events_event" ON "sandbox_webhook_events" USING btree ("event","received_at");--> statement-breakpoint
CREATE INDEX "idx_sandbox_api_logs_operation" ON "sandbox_api_logs" USING btree ("operation","created_at");--> statement-breakpoint
CREATE INDEX "idx_sandbox_api_logs_status" ON "sandbox_api_logs" USING btree ("status","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_sandbox_e_invoices_active_sale_invoice" ON "sandbox_e_invoices" USING btree ("sale_invoice_id") WHERE "sandbox_e_invoices"."status" <> 'cancelled';--> statement-breakpoint
CREATE UNIQUE INDEX "uq_sandbox_e_invoices_active_document" ON "sandbox_e_invoices" USING btree ("environment","seller_gstin","doc_type","doc_number","doc_date") WHERE "sandbox_e_invoices"."status" <> 'cancelled';--> statement-breakpoint
CREATE INDEX "idx_sandbox_e_invoices_sale_invoice" ON "sandbox_e_invoices" USING btree ("sale_invoice_id");--> statement-breakpoint
CREATE INDEX "idx_sandbox_e_invoices_status" ON "sandbox_e_invoices" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "idx_sandbox_e_invoices_irn" ON "sandbox_e_invoices" USING btree ("irn");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_tally_ledgers_name" ON "tally_ledgers" USING btree ("company","name_normalized");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_tally_ledgers_guid" ON "tally_ledgers" USING btree ("company","guid") WHERE "tally_ledgers"."guid" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "idx_tally_ledgers_parent" ON "tally_ledgers" USING btree ("company","parent");--> statement-breakpoint
CREATE INDEX "idx_tally_ledgers_active" ON "tally_ledgers" USING btree ("company","is_active");--> statement-breakpoint
CREATE INDEX "idx_tally_sync_jobs_due" ON "tally_sync_jobs" USING btree ("status","run_after");--> statement-breakpoint
CREATE INDEX "idx_tally_sync_jobs_company" ON "tally_sync_jobs" USING btree ("company","status");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_tally_sync_jobs_active" ON "tally_sync_jobs" USING btree ("company","operation","entity_type","entity_id") WHERE "tally_sync_jobs"."status" IN ('queued', 'running');--> statement-breakpoint
CREATE UNIQUE INDEX "uq_tally_sync_ledger_entity" ON "tally_sync_ledger" USING btree ("company","entity_type","entity_id");--> statement-breakpoint
CREATE INDEX "idx_tally_sync_ledger_status" ON "tally_sync_ledger" USING btree ("status");--> statement-breakpoint
CREATE INDEX "idx_wa_logs_reference" ON "whatsapp_logs" USING btree ("reference_type","reference_id");--> statement-breakpoint
CREATE INDEX "idx_wa_logs_chat_created" ON "whatsapp_logs" USING btree ("chat_id","created_at");--> statement-breakpoint
CREATE INDEX "idx_wa_logs_status" ON "whatsapp_logs" USING btree ("status");--> statement-breakpoint
CREATE INDEX "idx_payment_category_purpose" ON "payment_category" USING btree ("purpose");--> statement-breakpoint
CREATE INDEX "idx_projects_org_id" ON "projects" USING btree ("org_id");--> statement-breakpoint
CREATE INDEX "idx_projects_item_id" ON "projects" USING btree ("item_id");--> statement-breakpoint
CREATE INDEX "idx_projects_location_id" ON "projects" USING btree ("location_id");--> statement-breakpoint
CREATE INDEX "idx_projects_wo_basic_detail" ON "projects" USING btree ("wo_basic_detail_id");--> statement-breakpoint
CREATE INDEX "idx_gr_po_id" ON "gst2b_reco" USING btree ("po_id");--> statement-breakpoint
CREATE INDEX "idx_gr_vwo_id" ON "gst2b_reco" USING btree ("vwo_id");--> statement-breakpoint
CREATE INDEX "idx_gr_invoice_id" ON "gst2b_reco" USING btree ("invoice_id");--> statement-breakpoint
CREATE INDEX "idx_gr_invoice_date" ON "gst2b_reco" USING btree ("invoice_date");--> statement-breakpoint
CREATE INDEX "idx_gr_project_id" ON "gst2b_reco" USING btree ("project_id");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_gr_invoice_id" ON "gst2b_reco" USING btree ("invoice_id");--> statement-breakpoint
CREATE INDEX "idx_im_project_id" ON "inventory_movements" USING btree ("project_id");--> statement-breakpoint
CREATE INDEX "idx_im_inventory_id" ON "inventory_movements" USING btree ("inventory_id");--> statement-breakpoint
CREATE INDEX "idx_im_movement_type" ON "inventory_movements" USING btree ("movement_type");--> statement-breakpoint
CREATE INDEX "idx_im_warehouse_id" ON "inventory_movements" USING btree ("warehouse_id");--> statement-breakpoint
CREATE INDEX "idx_im_from_warehouse_id" ON "inventory_movements" USING btree ("from_warehouse_id");--> statement-breakpoint
CREATE INDEX "idx_im_to_warehouse_id" ON "inventory_movements" USING btree ("to_warehouse_id");--> statement-breakpoint
CREATE INDEX "idx_it_from_project" ON "inventory_transfers" USING btree ("from_project");--> statement-breakpoint
CREATE INDEX "idx_it_to_project" ON "inventory_transfers" USING btree ("to_project");--> statement-breakpoint
CREATE INDEX "idx_it_item_id" ON "inventory_transfers" USING btree ("item_id");--> statement-breakpoint
CREATE INDEX "idx_inventory_project_id" ON "inventory" USING btree ("project_id");--> statement-breakpoint
CREATE INDEX "idx_inventory_warehouse_id" ON "inventory" USING btree ("warehouse_id");--> statement-breakpoint
CREATE UNIQUE INDEX "idx_inventory_project_wh_item_hsn_price" ON "inventory" USING btree ("project_id","warehouse_id","item_name",COALESCE("hsn", ''),"price");--> statement-breakpoint
CREATE INDEX "idx_wo_kickoff_meeting_wo_detail" ON "wo_kickoff_meetings" USING btree ("wo_detail_id");--> statement-breakpoint
CREATE INDEX "idx_wo_kickoff_meeting_status" ON "wo_kickoff_meetings" USING btree ("status");--> statement-breakpoint
CREATE INDEX "idx_mr_request_no" ON "maker_requests" USING btree ("request_no");--> statement-breakpoint
CREATE INDEX "idx_mr_status" ON "maker_requests" USING btree ("status");--> statement-breakpoint
CREATE INDEX "idx_mr_requested_by" ON "maker_requests" USING btree ("requested_by");--> statement-breakpoint
CREATE INDEX "idx_oec_purchase_order_id" ON "order_extra_charges" USING btree ("purchase_order_id");--> statement-breakpoint
CREATE INDEX "idx_oec_vendor_work_order_id" ON "order_extra_charges" USING btree ("vendor_work_order_id");--> statement-breakpoint
CREATE INDEX "idx_oec_project_id" ON "order_extra_charges" USING btree ("project_id");--> statement-breakpoint
CREATE INDEX "idx_pr_request_no" ON "project_payment_requests" USING btree ("request_no");--> statement-breakpoint
CREATE INDEX "idx_pr_project_id" ON "project_payment_requests" USING btree ("project_id");--> statement-breakpoint
CREATE INDEX "idx_pr_status" ON "project_payment_requests" USING btree ("status");--> statement-breakpoint
CREATE INDEX "idx_pr_actual_tds" ON "project_payment_requests" USING btree ("actual_tds_deducted");--> statement-breakpoint
CREATE INDEX "idx_cf_project_id" ON "project_cash_flows" USING btree ("project_id");--> statement-breakpoint
CREATE INDEX "idx_cf_event_type" ON "project_cash_flows" USING btree ("event_type");--> statement-breakpoint
CREATE INDEX "idx_cf_reference" ON "project_cash_flows" USING btree ("reference_type","reference_id");--> statement-breakpoint
CREATE INDEX "idx_cf_created_at" ON "project_cash_flows" USING btree ("created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "project_closure_documents_project_doc_idx" ON "project_closure_documents" USING btree ("project_id","document_name");--> statement-breakpoint
CREATE INDEX "idx_pi_invoice_no" ON "project_purchase_invoices" USING btree ("invoice_no");--> statement-breakpoint
CREATE INDEX "idx_pi_project_id" ON "project_purchase_invoices" USING btree ("project_id");--> statement-breakpoint
CREATE INDEX "idx_pi_category" ON "project_purchase_invoices" USING btree ("category");--> statement-breakpoint
CREATE INDEX "idx_pi_purchase_order_id" ON "project_purchase_invoices" USING btree ("purchase_order_id");--> statement-breakpoint
CREATE INDEX "idx_pi_vendor_work_order_id" ON "project_purchase_invoices" USING btree ("vendor_work_order_id");--> statement-breakpoint
CREATE INDEX "idx_po_number" ON "purchase_orders" USING btree ("po_number");--> statement-breakpoint
CREATE INDEX "idx_po_tender_id" ON "purchase_orders" USING btree ("tender_id");--> statement-breakpoint
CREATE INDEX "idx_po_date" ON "purchase_orders" USING btree ("po_date");--> statement-breakpoint
CREATE INDEX "idx_po_seller_name" ON "purchase_orders" USING btree ("seller_name");--> statement-breakpoint
CREATE INDEX "idx_po_seller_organization_id" ON "purchase_orders" USING btree ("seller_organization_id");--> statement-breakpoint
CREATE INDEX "idx_po_seller_gst_id" ON "purchase_orders" USING btree ("seller_gst_id");--> statement-breakpoint
CREATE INDEX "idx_po_vendor_person_id" ON "purchase_orders" USING btree ("vendor_person_id");--> statement-breakpoint
CREATE INDEX "idx_po_ship_to_party_id" ON "purchase_orders" USING btree ("ship_to_party_id");--> statement-breakpoint
CREATE INDEX "idx_tr_po_id" ON "tds_returns" USING btree ("po_id");--> statement-breakpoint
CREATE INDEX "idx_tr_vwo_id" ON "tds_returns" USING btree ("vwo_id");--> statement-breakpoint
CREATE INDEX "idx_tr_pr_id" ON "tds_returns" USING btree ("pr_id");--> statement-breakpoint
CREATE INDEX "idx_tr_return_date" ON "tds_returns" USING btree ("tds_return_date");--> statement-breakpoint
CREATE INDEX "idx_tr_project_id" ON "tds_returns" USING btree ("project_id");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_tr_pr_id" ON "tds_returns" USING btree ("pr_id");--> statement-breakpoint
CREATE INDEX "idx_vwo_number" ON "vendor_work_orders" USING btree ("wo_number");--> statement-breakpoint
CREATE INDEX "idx_vwo_tender_id" ON "vendor_work_orders" USING btree ("tender_id");--> statement-breakpoint
CREATE INDEX "idx_vwo_date" ON "vendor_work_orders" USING btree ("wo_date");--> statement-breakpoint
CREATE INDEX "idx_vwo_seller_name" ON "vendor_work_orders" USING btree ("seller_name");--> statement-breakpoint
CREATE INDEX "idx_vwo_seller_organization_id" ON "vendor_work_orders" USING btree ("seller_organization_id");--> statement-breakpoint
CREATE INDEX "idx_vwo_seller_gst_id" ON "vendor_work_orders" USING btree ("seller_gst_id");--> statement-breakpoint
CREATE INDEX "idx_vwo_vendor_person_id" ON "vendor_work_orders" USING btree ("vendor_person_id");--> statement-breakpoint
CREATE INDEX "idx_vwo_ship_to_party_id" ON "vendor_work_orders" USING btree ("ship_to_party_id");--> statement-breakpoint
CREATE INDEX "idx_warehouses_project_id" ON "warehouses" USING btree ("project_id");--> statement-breakpoint
CREATE INDEX "idx_warehouses_type" ON "warehouses" USING btree ("type");--> statement-breakpoint
CREATE INDEX "idx_warehouses_parent_id" ON "warehouses" USING btree ("parent_id");--> statement-breakpoint
CREATE INDEX "idx_wo_acceptance_wo_detail" ON "wo_acceptance" USING btree ("wo_detail_id");--> statement-breakpoint
CREATE INDEX "idx_wo_acceptance_status" ON "wo_acceptance" USING btree ("status");--> statement-breakpoint
CREATE INDEX "idx_wo_acceptance_decision" ON "wo_acceptance" USING btree ("decision");--> statement-breakpoint
CREATE INDEX "idx_wo_amendments_detail" ON "wo_amendments" USING btree ("wo_detail_id");--> statement-breakpoint
CREATE INDEX "idx_wo_amendments_status" ON "wo_amendments" USING btree ("status");--> statement-breakpoint
CREATE INDEX "idx_wo_amendments_role" ON "wo_amendments" USING btree ("created_by_role");--> statement-breakpoint
CREATE INDEX "idx_billing_addr_wo_detail" ON "wo_billing_addresses" USING btree ("wo_detail_id");--> statement-breakpoint
CREATE INDEX "idx_billing_boq_wo_detail" ON "wo_billing_boq" USING btree ("wo_detail_id");--> statement-breakpoint
CREATE INDEX "idx_billing_boq_sort_order" ON "wo_billing_boq" USING btree ("sort_order");--> statement-breakpoint
CREATE INDEX "idx_billing_boq_inventory_item" ON "wo_billing_boq" USING btree ("inventory_item_id");--> statement-breakpoint
CREATE INDEX "idx_buyback_boq_wo_detail" ON "wo_buyback_boq" USING btree ("wo_detail_id");--> statement-breakpoint
CREATE INDEX "idx_buyback_boq_inventory_item" ON "wo_buyback_boq" USING btree ("inventory_item_id");--> statement-breakpoint
CREATE INDEX "idx_wo_contacts_basic_detail" ON "wo_contacts" USING btree ("wo_basic_detail_id");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_wo_details_basic_detail" ON "wo_details" USING btree ("wo_basic_detail_id");--> statement-breakpoint
CREATE INDEX "idx_wo_details_status" ON "wo_details" USING btree ("status");--> statement-breakpoint
CREATE INDEX "idx_wo_details_history_detail" ON "wo_details_history" USING btree ("wo_detail_id","created_at");--> statement-breakpoint
CREATE INDEX "idx_wo_details_history_page" ON "wo_details_history" USING btree ("wo_detail_id","page_no");--> statement-breakpoint
CREATE INDEX "idx_wo_documents_detail" ON "wo_documents" USING btree ("wo_detail_id");--> statement-breakpoint
CREATE INDEX "idx_wo_documents_type" ON "wo_documents" USING btree ("type");--> statement-breakpoint
CREATE INDEX "idx_wo_order_revisions_basic_detail" ON "wo_order_revisions" USING btree ("wo_basic_detail_id");--> statement-breakpoint
CREATE INDEX "idx_wo_queries_acceptance" ON "wo_queries" USING btree ("wo_details_id");--> statement-breakpoint
CREATE INDEX "idx_wo_queries_status" ON "wo_queries" USING btree ("status");--> statement-breakpoint
CREATE INDEX "idx_wo_queries_by" ON "wo_queries" USING btree ("query_by");--> statement-breakpoint
CREATE INDEX "idx_shipping_addr_wo_detail" ON "wo_shipping_addresses" USING btree ("wo_detail_id");--> statement-breakpoint
CREATE INDEX "amc_bill_amc_id_foreign" ON "amc_bill" USING btree ("amc_id");--> statement-breakpoint
CREATE INDEX "amc_bill_amc_site_id_foreign" ON "amc_bill" USING btree ("amc_site_id");--> statement-breakpoint
CREATE INDEX "amc_contacts_amc_id_foreign" ON "amc_contacts" USING btree ("amc_id");--> statement-breakpoint
CREATE INDEX "amc_contacts_amc_site_id_foreign" ON "amc_contacts" USING btree ("amc_site_id");--> statement-breakpoint
CREATE INDEX "amc_products_amc_id_foreign" ON "amc_products" USING btree ("amc_id");--> statement-breakpoint
CREATE INDEX "amc_products_item_id_foreign" ON "amc_products" USING btree ("item_id");--> statement-breakpoint
CREATE INDEX "amc_services_amc_id_foreign" ON "amc_services" USING btree ("amc_id");--> statement-breakpoint
CREATE INDEX "amc_services_amc_site_id_foreign" ON "amc_services" USING btree ("amc_site_id");--> statement-breakpoint
CREATE INDEX "amc_services_bill_id_foreign" ON "amc_services" USING btree ("bill_id");--> statement-breakpoint
CREATE INDEX "amc_sites_amc_id_foreign" ON "amc_sites" USING btree ("amc_id");--> statement-breakpoint
CREATE INDEX "amcs_project_id_foreign" ON "amc" USING btree ("project_id");--> statement-breakpoint
CREATE INDEX "fk_ccr_complaint_id" ON "service_conference_call_reports" USING btree ("complaint_id");--> statement-breakpoint
CREATE INDEX "customer_complaints_created_by_foreign" ON "customer_complaints" USING btree ("created_by");--> statement-breakpoint
CREATE INDEX "fk_feedback_complaint" ON "service_customer_feedback" USING btree ("complaint_id");--> statement-breakpoint
CREATE INDEX "fk_customer_service_engineers_complaint" ON "service_engineers" USING btree ("complaint_id");--> statement-breakpoint
CREATE INDEX "fk_service_reports_complaint" ON "service_reports" USING btree ("complaint_id");--> statement-breakpoint
CREATE INDEX "fk_service_reports_engineer" ON "service_reports" USING btree ("service_engineer_id");--> statement-breakpoint
CREATE INDEX "idx_claude_token_usage_created_at" ON "claude_token_usage" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "idx_claude_token_usage_user_id" ON "claude_token_usage" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "idx_claude_token_usage_tender_id" ON "claude_token_usage" USING btree ("tender_id");--> statement-breakpoint
CREATE INDEX "idx_claude_token_usage_call_type" ON "claude_token_usage" USING btree ("call_type");--> statement-breakpoint
CREATE INDEX "idx_client_directory_name" ON "client_directory" USING btree ("name");--> statement-breakpoint
CREATE INDEX "idx_client_directory_org" ON "client_directory" USING btree ("organization");--> statement-breakpoint
CREATE INDEX "idx_client_directory_email" ON "client_directory" USING btree ("email");--> statement-breakpoint
CREATE INDEX "idx_client_directory_phone" ON "client_directory" USING btree ("phone");--> statement-breakpoint
CREATE INDEX "idx_employee_imprests_tally_ledger" ON "employee_imprests" USING btree ("tally_ledger_id");--> statement-breakpoint
CREATE INDEX "idx_follow_up_persons_follow_up" ON "follow_up_persons" USING btree ("follow_up_id");--> statement-breakpoint
CREATE INDEX "idx_follow_up_persons_email" ON "follow_up_persons" USING btree ("email");--> statement-breakpoint
CREATE INDEX "idx_follow_up_persons_phone" ON "follow_up_persons" USING btree ("phone");--> statement-breakpoint
CREATE INDEX "idx_followups_start_from" ON "follow_ups" USING btree ("start_from" DESC NULLS LAST) WHERE "follow_ups"."deleted_at" IS NULL;--> statement-breakpoint
CREATE INDEX "idx_followups_assigned_to" ON "follow_ups" USING btree ("assigned_to_id") WHERE "follow_ups"."deleted_at" IS NULL;--> statement-breakpoint
CREATE INDEX "idx_followups_created_by" ON "follow_ups" USING btree ("created_by_id") WHERE "follow_ups"."deleted_at" IS NULL;--> statement-breakpoint
CREATE INDEX "idx_followups_future" ON "follow_ups" USING btree ("start_from") WHERE "follow_ups"."deleted_at" IS NULL;--> statement-breakpoint
CREATE INDEX "idx_followups_emd" ON "follow_ups" USING btree ("emd_id") WHERE "follow_ups"."emd_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "idx_ho_in_out_ho_item_id" ON "ho_in_out" USING btree ("ho_item_id");--> statement-breakpoint
CREATE INDEX "idx_ho_in_out_movement_type" ON "ho_in_out" USING btree ("movement_type");--> statement-breakpoint
CREATE INDEX "idx_ho_item_item_code" ON "ho_item" USING btree ("item_code");--> statement-breakpoint
CREATE INDEX "idx_ho_item_warehouse" ON "ho_item" USING btree ("warehouse");--> statement-breakpoint
CREATE INDEX "idx_ho_item_project_id" ON "ho_item" USING btree ("project_id");--> statement-breakpoint
CREATE INDEX "idx_other_contacts_purpose" ON "other_contacts" USING btree ("purpose");--> statement-breakpoint
CREATE UNIQUE INDEX "bidding_requirements_jobs_tender_hash_uidx" ON "bidding_requirements_jobs" USING btree ("tender_id","document_hash");--> statement-breakpoint
CREATE INDEX "bidding_requirements_jobs_tender_id_idx" ON "bidding_requirements_jobs" USING btree ("tender_id");--> statement-breakpoint
CREATE UNIQUE INDEX "instrument_surety_bond_details_instrument_unique" ON "instrument_surety_bond_details" USING btree ("instrument_id");--> statement-breakpoint
CREATE INDEX "mom_request_id_idx" ON "payment_request_mom" USING btree ("request_id");--> statement-breakpoint
CREATE INDEX "mom_instrument_id_idx" ON "payment_request_mom" USING btree ("instrument_id");--> statement-breakpoint
CREATE INDEX "mom_created_at_idx" ON "payment_request_mom" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "reverse_auctions_tender_id_idx" ON "reverse_auctions" USING btree ("tender_id");--> statement-breakpoint
CREATE INDEX "reverse_auctions_status_idx" ON "reverse_auctions" USING btree ("status");--> statement-breakpoint
CREATE INDEX "reverse_auctions_tender_no_idx" ON "reverse_auctions" USING btree ("tender_no");--> statement-breakpoint
CREATE INDEX "idx_rfq_items_inventory_item" ON "rfq_items" USING btree ("inventory_item_id");--> statement-breakpoint
CREATE INDEX "idx_rfqs_project_id" ON "rfqs" USING btree ("project_id");--> statement-breakpoint
CREATE INDEX "tender_extractions_tender_id_idx" ON "tender_extractions" USING btree ("tender_id");--> statement-breakpoint
CREATE INDEX "tender_incomplete_fields_tender_id_idx" ON "tender_incomplete_fields" USING btree ("tender_id");--> statement-breakpoint
CREATE INDEX "tender_clients_tender_id_idx" ON "tender_clients" USING btree ("tender_id");--> statement-breakpoint
CREATE INDEX "tender_fin_docs_tender_id_idx" ON "tender_financial_documents" USING btree ("tender_id");--> statement-breakpoint
CREATE INDEX "tender_info_tender_id_idx" ON "tender_information" USING btree ("tender_id");--> statement-breakpoint
CREATE INDEX "tender_tech_docs_tender_id_idx" ON "tender_technical_documents" USING btree ("tender_id");--> statement-breakpoint
CREATE INDEX "tender_result_details_result_id_idx" ON "tender_result_details" USING btree ("tender_result_id");--> statement-breakpoint
CREATE INDEX "tender_results_tender_id_idx" ON "tender_results" USING btree ("tender_id");--> statement-breakpoint
CREATE INDEX "tender_results_status_idx" ON "tender_results" USING btree ("status");--> statement-breakpoint
CREATE INDEX "tender_results_reverse_auction_id_idx" ON "tender_results" USING btree ("reverse_auction_id");--> statement-breakpoint
CREATE UNIQUE INDEX "vendor_organizations_name_norm_unique" ON "vendor_organizations" USING btree (lower(btrim("name"))) WHERE "vendor_organizations"."status";
-- Permission catalog preserved from archived migrations (Option B baseline).
-- Idempotent: safe to re-run.
-- Generated from drizzle.archive-20261217; does not include role/user grants.

-- Source: 0042_groovy_karma.sql
INSERT INTO "permissions" ("module", "action", "description") VALUES
  -- Tenders
  ('tenders', 'create', 'Create new tenders'),
  ('tenders', 'read', 'View tenders'),
  ('tenders', 'update', 'Edit tenders'),
  ('tenders', 'delete', 'Delete tenders'),
  ('tenders', 'approve', 'Approve tenders'),

  -- EMDs
  ('emds', 'create', 'Create EMD entries'),
  ('emds', 'read', 'View EMD entries'),
  ('emds', 'update', 'Edit EMD entries'),
  ('emds', 'delete', 'Delete EMD entries'),

  -- RFQs
  ('rfqs', 'create', 'Create RFQs'),
  ('rfqs', 'read', 'View RFQs'),
  ('rfqs', 'update', 'Edit RFQs'),
  ('rfqs', 'delete', 'Delete RFQs'),

  -- Physical Docs
  ('physical-docs', 'create', 'Create physical docs'),
  ('physical-docs', 'read', 'View physical docs'),
  ('physical-docs', 'update', 'Edit physical docs'),
  ('physical-docs', 'delete', 'Delete physical docs'),

  -- Info Sheets
  ('info-sheets', 'create', 'Create info sheets'),
  ('info-sheets', 'read', 'View info sheets'),
  ('info-sheets', 'update', 'Edit info sheets'),
  ('info-sheets', 'delete', 'Delete info sheets'),

  -- Checklists
  ('checklists', 'create', 'Create checklists'),
  ('checklists', 'read', 'View checklists'),
  ('checklists', 'update', 'Edit checklists'),
  ('checklists', 'delete', 'Delete checklists'),

  -- Costing Sheets
  ('costing-sheets', 'create', 'Create costing sheets'),
  ('costing-sheets', 'read', 'View costing sheets'),
  ('costing-sheets', 'update', 'Edit costing sheets'),
  ('costing-sheets', 'delete', 'Delete costing sheets'),
  ('costing-sheets', 'approve', 'Approve costing sheets'),

  -- Operations
  ('operations', 'create', 'Create operations entries'),
  ('operations', 'read', 'View operations'),
  ('operations', 'update', 'Edit operations'),
  ('operations', 'delete', 'Delete operations'),

  -- Shared (Imprests, Follow-ups, Couriers)
  ('shared.imprests', 'create', 'Create imprests'),
  ('shared.imprests', 'read', 'View imprests'),
  ('shared.imprests', 'update', 'Edit imprests'),
  ('shared.imprests', 'delete', 'Delete imprests'),

  ('shared.followups', 'create', 'Create follow-ups'),
  ('shared.followups', 'read', 'View follow-ups'),
  ('shared.followups', 'update', 'Edit follow-ups'),
  ('shared.followups', 'delete', 'Delete follow-ups'),

  ('shared.couriers', 'create', 'Create couriers'),
  ('shared.couriers', 'read', 'View couriers'),
  ('shared.couriers', 'update', 'Edit couriers'),
  ('shared.couriers', 'delete', 'Delete couriers'),

  -- Accounts
  ('accounts', 'create', 'Create account entries'),
  ('accounts', 'read', 'View accounts'),
  ('accounts', 'update', 'Edit accounts'),
  ('accounts', 'delete', 'Delete accounts'),

  -- Master Data
  ('master.users', 'create', 'Create users'),
  ('master.users', 'read', 'View users'),
  ('master.users', 'update', 'Edit users'),
  ('master.users', 'delete', 'Delete users'),

  ('master.roles', 'create', 'Create roles'),
  ('master.roles', 'read', 'View roles'),
  ('master.roles', 'update', 'Edit roles'),
  ('master.roles', 'delete', 'Delete roles'),

  ('master.teams', 'create', 'Create teams'),
  ('master.teams', 'read', 'View teams'),
  ('master.teams', 'update', 'Edit teams'),
  ('master.teams', 'delete', 'Delete teams'),

  ('master', 'create', 'Create master data'),
  ('master', 'read', 'View master data'),
  ('master', 'update', 'Edit master data'),
  ('master', 'delete', 'Delete master data')
ON CONFLICT DO NOTHING;

-- Source: 0068_add_missing_permission_modules.sql
INSERT INTO "permissions" ("module", "action", "description") VALUES
  -- Tendering sub-modules
  ('tender-approval', 'read', 'View tender approvals'),
  ('costing-approvals', 'read', 'View costing approvals'),
  ('bid-submissions', 'read', 'View bid submissions'),
  ('tq-management', 'read', 'View TQ management'),
  ('reverse-auction', 'read', 'View reverse auction'),
  ('tender-result', 'read', 'View tender results'),

  -- Operations (sidebar uses ops.* prefix)
  ('ops.work-order', 'read', 'View work orders'),
  ('ops.wo-approval', 'read', 'View WO approval'),
  ('ops.kick-off', 'read', 'View kick off meetings'),
  ('ops.contract-agreement', 'read', 'View contract agreements'),
  ('ops.dashboard', 'read', 'View operations project dashboard'),

  -- Services
  ('services.customers', 'read', 'View service customers'),
  ('services.conferences', 'read', 'View conferences'),
  ('services.visits', 'read', 'View visits'),
  ('services.amc', 'read', 'View AMC'),

  -- BI Dashboard sub-modules
  ('bi.bank-guarantee', 'read', 'View bank guarantee dashboard'),
  ('bi.demand-draft', 'read', 'View demand draft dashboard'),
  ('bi.bank-transfer', 'read', 'View bank transfer dashboard'),
  ('bi.pay-on-portal', 'read', 'View pay on portal dashboard'),
  ('bi.cheque', 'read', 'View cheque dashboard'),
  ('bi.fdr', 'read', 'View FDR dashboard'),

  -- Accounts sub-modules
  ('accounts.imprests', 'read', 'View accounts imprests'),
  ('accounts.loan-advances', 'read', 'View loan and advances'),
  ('accounts.checklists', 'read', 'View account checklists'),
  ('accounts.tds-checklists', 'read', 'View TDS checklists'),
  ('accounts.gst-checklists', 'read', 'View GST checklists'),
  ('accounts.fixed-expenses', 'read', 'View fixed expenses'),
  ('accounts.delegation', 'read', 'View delegation dashboard'),

  -- Document Dashboard
  ('document-dashboard.projects', 'read', 'View project documents'),
  ('document-dashboard.pqr', 'read', 'View PQR documents'),
  ('document-dashboard.finance-document', 'read', 'View finance documents'),

  -- CRM sub-modules
  ('crm.leads', 'read', 'View CRM leads'),
  ('crm.enquiries', 'read', 'View CRM enquiries'),
  ('crm.costings', 'read', 'View CRM costings'),
  ('crm.quotations', 'read', 'View CRM quotations'),

  -- Performance sub-modules
  ('performance.tender-executive', 'read', 'View tender executive performance'),
  ('performance.team-leader', 'read', 'View team leader performance'),
  ('performance.oem-dashboard', 'read', 'View OEM dashboard'),
  ('performance.business-dashboard', 'read', 'View business dashboard'),
  ('performance.customer-dashboard', 'read', 'View customer dashboard'),
  ('performance.location-dashboard', 'read', 'View location dashboard'),
  ('performance.operation-team', 'read', 'View operation team performance'),
  ('performance.account-team', 'read', 'View account team performance'),

  -- HRMS
  ('hrms.admin', 'read', 'View HRMS admin'),

  -- Master sub-modules
  ('master.permissions', 'read', 'View system permissions'),
  ('master.statuses', 'read', 'View statuses'),
  ('master.items', 'read', 'View items'),
  ('master.locations', 'read', 'View locations'),
  ('master.organizations', 'read', 'View organizations'),
  ('master.vendors', 'read', 'View vendors'),
  ('master.websites', 'read', 'View websites'),
  ('master.documents-submitted', 'read', 'View documents submitted'),
  ('master.imprest-categories', 'read', 'View imprest categories'),
  ('master.followup-categories', 'read', 'View followup categories'),
  ('master.emd-responsibilities', 'read', 'View EMD responsibilities'),
  ('master.lead-types', 'read', 'View lead types'),
  ('master.tq-types', 'read', 'View TQ types'),
  ('master.loan-parties', 'read', 'View loan parties'),

  -- Controller-level modules (needed by backend decorators)
  ('users', 'read', 'View users (controller-level)'),
  ('accounts.checklist-admin', 'read', 'View checklist admin'),
  ('performance.oem', 'read', 'View OEM performance'),
  ('performance.customer', 'read', 'View customer performance'),
  ('performance.business', 'read', 'View business performance'),
  ('performance.location', 'read', 'View location performance'),
  ('integrations', 'read', 'View integrations')
ON CONFLICT (module, action) DO NOTHING;

-- Source: 0097_fill_missing_crud_permissions.sql
INSERT INTO permissions (module, action, description)
SELECT m.module, a.action,
  CASE a.action
    WHEN 'create' THEN 'Create ' || m.module
    WHEN 'read'   THEN 'Read '   || m.module
    WHEN 'update' THEN 'Update ' || m.module
    WHEN 'delete' THEN 'Delete ' || m.module
  END
FROM (SELECT DISTINCT module FROM permissions) m
CROSS JOIN (VALUES ('create'), ('read'), ('update'), ('delete')) AS a(action)
WHERE NOT EXISTS (
  SELECT 1 FROM permissions p
  WHERE p.module = m.module AND p.action = a.action
);

-- Source: 0098_add_remaining_sidebar_permissions.sql
INSERT INTO "permissions" ("module", "action", "description") VALUES
  -- Operations (missing ops.* modules)
  ('ops.purchase-orders', 'create', 'Create ops purchase orders'),
  ('ops.purchase-orders', 'read', 'View ops purchase orders'),
  ('ops.purchase-orders', 'update', 'Update ops purchase orders'),
  ('ops.purchase-orders', 'delete', 'Delete ops purchase orders'),

  ('ops.vendor-work-orders', 'create', 'Create vendor work orders'),
  ('ops.vendor-work-orders', 'read', 'View vendor work orders'),
  ('ops.vendor-work-orders', 'update', 'Update vendor work orders'),
  ('ops.vendor-work-orders', 'delete', 'Delete vendor work orders'),

  ('ops.sale-invoices', 'create', 'Create ops sale invoices'),
  ('ops.sale-invoices', 'read', 'View ops sale invoices'),
  ('ops.sale-invoices', 'update', 'Update ops sale invoices'),
  ('ops.sale-invoices', 'delete', 'Delete ops sale invoices'),

  ('ops.payment-requests', 'create', 'Create ops payment requests'),
  ('ops.payment-requests', 'read', 'View ops payment requests'),
  ('ops.payment-requests', 'update', 'Update ops payment requests'),
  ('ops.payment-requests', 'delete', 'Delete ops payment requests'),

  -- BI Dashboard
  ('bi.tender-fee', 'create', 'Create tender fee dashboard entries'),
  ('bi.tender-fee', 'read', 'View tender fee dashboard'),
  ('bi.tender-fee', 'update', 'Update tender fee dashboard entries'),
  ('bi.tender-fee', 'delete', 'Delete tender fee dashboard entries'),

  -- Accounts (missing accounts.* modules)
  ('accounts.purchase-orders', 'create', 'Create accounts purchase orders'),
  ('accounts.purchase-orders', 'read', 'View accounts purchase orders'),
  ('accounts.purchase-orders', 'update', 'Update accounts purchase orders'),
  ('accounts.purchase-orders', 'delete', 'Delete accounts purchase orders'),

  ('accounts.sale-invoices', 'create', 'Create accounts sale invoices'),
  ('accounts.sale-invoices', 'read', 'View accounts sale invoices'),
  ('accounts.sale-invoices', 'update', 'Update accounts sale invoices'),
  ('accounts.sale-invoices', 'delete', 'Delete accounts sale invoices'),

  ('accounts.vendor-work-orders', 'create', 'Create accounts vendor work orders'),
  ('accounts.vendor-work-orders', 'read', 'View accounts vendor work orders'),
  ('accounts.vendor-work-orders', 'update', 'Update accounts vendor work orders'),
  ('accounts.vendor-work-orders', 'delete', 'Delete accounts vendor work orders'),

  ('accounts.payment-requests', 'create', 'Create accounts payment requests'),
  ('accounts.payment-requests', 'read', 'View accounts payment requests'),
  ('accounts.payment-requests', 'update', 'Update accounts payment requests'),
  ('accounts.payment-requests', 'delete', 'Delete accounts payment requests'),

  -- Document Dashboard
  ('shared.client-directory', 'create', 'Create client directory entries'),
  ('shared.client-directory', 'read', 'View client directory'),
  ('shared.client-directory', 'update', 'Update client directory entries'),
  ('shared.client-directory', 'delete', 'Delete client directory entries'),

  -- Settings
  ('master.circulars', 'create', 'Create circulars'),
  ('master.circulars', 'read', 'View circulars'),
  ('master.circulars', 'update', 'Update circulars'),
  ('master.circulars', 'delete', 'Delete circulars')
ON CONFLICT (module, action) DO NOTHING;

-- Source: 0106_backfill_imprest_expense_and_week_lock_permission.sql
INSERT INTO "permissions" ("module", "action", "description") VALUES
  ('shared.imprests', 'week-lock-exempt', 'Exempt from imprest week lock (accounts-approved voucher weeks)')
ON CONFLICT (module, action) DO NOTHING;

-- Source: 0148_po_vwo_approve_close_and_invoice_permissions.sql
INSERT INTO "permissions" ("module", "action", "description")
VALUES
  ('master.vendors', 'create', 'Create vendors'),
  ('master.vendors', 'update', 'Update vendors'),
  ('master.vendors', 'delete', 'Delete vendors')
ON CONFLICT (module, action) DO NOTHING;

-- Source: 0148_po_vwo_approve_close_and_invoice_permissions.sql
INSERT INTO "permissions" ("module", "action", "description")
VALUES
  ('accounts.purchase-orders',    'approve', 'Approve accounts purchase orders'),
  ('accounts.purchase-orders',    'close',   'Close accounts purchase orders'),
  ('accounts.vendor-work-orders', 'approve', 'Approve accounts vendor work orders'),
  ('accounts.vendor-work-orders', 'close',   'Close accounts vendor work orders'),
  ('ops.purchase-orders',         'approve', 'Approve operations purchase orders'),
  ('ops.purchase-orders',         'close',   'Close operations purchase orders'),
  ('ops.vendor-work-orders',      'approve', 'Approve operations vendor work orders'),
  ('ops.vendor-work-orders',      'close',   'Close operations vendor work orders')
ON CONFLICT (module, action) DO NOTHING;

-- Source: 0148_po_vwo_approve_close_and_invoice_permissions.sql
INSERT INTO "permissions" ("module", "action", "description")
SELECT m.module, a.action,
  CASE a.action
    WHEN 'create' THEN 'Create '  || m.module
    WHEN 'read'   THEN 'Read '    || m.module
    WHEN 'update' THEN 'Update '  || m.module
    WHEN 'delete' THEN 'Delete '  || m.module
  END
FROM (VALUES ('accounts.purchase-invoices'), ('ops.purchase-invoices')) AS m(module)
CROSS JOIN (VALUES ('create'), ('read'), ('update'), ('delete')) AS a(action)
WHERE NOT EXISTS (
  SELECT 1 FROM "permissions" p WHERE p.module = m.module AND p.action = a.action
);

-- Source: 0159_shared_vendor_directory_permissions.sql
INSERT INTO "permissions" ("module", "action", "description")
VALUES
  ('document-dashboard.vendors', 'read',   'View shared vendor directory (read-only)'),
  ('document-dashboard.vendors', 'create', 'Upload vendor files from the shared directory')
ON CONFLICT (module, action) DO NOTHING;

-- Source: 0165_inventory_item_permissions.sql
INSERT INTO "permissions" ("module", "action", "description")
VALUES
	('accounts.inventory-items', 'read', 'View Accounts and Operations item master'),
	('accounts.inventory-items', 'create', 'Create item master records'),
	('accounts.inventory-items', 'update', 'Edit item master records'),
	('accounts.inventory-items', 'delete', 'Deactivate item master records')
ON CONFLICT ("module", "action") DO NOTHING;

-- Source: 0169_split_inventory_item_permissions.sql
INSERT INTO "permissions" ("module", "action", "description")
SELECT module_name, action, description
FROM (
	VALUES
		('accounts.item-master', 'read', 'View Accounts item master'),
		('accounts.item-master', 'create', 'Create Accounts item master records'),
		('accounts.item-master', 'update', 'Edit Accounts item master records'),
		('accounts.item-master', 'delete', 'Deactivate Accounts item master records'),
		('operations.item-master', 'read', 'View Operations item master'),
		('operations.item-master', 'create', 'Create Operations item master records'),
		('operations.item-master', 'update', 'Edit Operations item master records'),
		('operations.item-master', 'delete', 'Deactivate Operations item master records')
) AS seeded(module_name, action, description)
ON CONFLICT ("module", "action") DO NOTHING;

-- Source: 0171_master_item_master_permissions.sql
INSERT INTO "permissions" ("module", "action", "description")
VALUES
	('master.item-master', 'read', 'View Settings Item Master'),
	('master.item-master', 'create', 'Create Settings Item Master records'),
	('master.item-master', 'update', 'Edit Settings Item Master records'),
	('master.item-master', 'delete', 'Delete Settings Item Master records')
ON CONFLICT ("module", "action") DO NOTHING;

-- Source: 0201_accounts_vendor_master_and_inventory_permissions.sql
INSERT INTO "permissions" ("module", "action", "description")
VALUES
	('accounts.vendor-master', 'read',   'View Accounts vendor master'),
	('accounts.vendor-master', 'create', 'Create Accounts vendor master records'),
	('accounts.vendor-master', 'update', 'Edit Accounts vendor master records'),
	('accounts.vendor-master', 'delete', 'Delete Accounts vendor master records'),
	('accounts.inventory',     'read',   'View Accounts inventory')
ON CONFLICT ("module", "action") DO NOTHING;

-- Source: 0202_create_ho_item_tables.sql
INSERT INTO "permissions" ("module", "action", "description")
VALUES
	('shared.item-entry', 'read',   'View Shared item entries'),
	('shared.item-entry', 'create', 'Create Shared item entries'),
	('shared.item-entry', 'update', 'Update Shared item entries'),
	('shared.item-entry', 'delete', 'Delete Shared item entries')
ON CONFLICT ("module", "action") DO NOTHING;

-- Source: 0203_bi_surety_bond_permissions.sql
INSERT INTO "permissions" ("module", "action", "description")
VALUES
	('bi.surety-bond', 'read',   'View surety bond dashboard'),
	('bi.surety-bond', 'create', 'Create surety bond dashboard entries'),
	('bi.surety-bond', 'update', 'Update surety bond dashboard entries'),
	('bi.surety-bond', 'delete', 'Delete surety bond dashboard entries')
ON CONFLICT ("module", "action") DO NOTHING;

-- Source: 0206_ops_rfq_permissions.sql
INSERT INTO "permissions" ("module", "action", "description")
VALUES
	('ops.rfqs', 'read',   'View project RFQs'),
	('ops.rfqs', 'create', 'Send project RFQs'),
	('ops.rfqs', 'update', 'Edit project RFQs')
ON CONFLICT ("module", "action") DO NOTHING;

-- Source: 0212_sale_invoice_approval_flow.sql
INSERT INTO "permissions" ("module", "action", "description")
VALUES
  ('accounts.sale-invoices', 'approve', 'Approve accounts sale invoices'),
  ('ops.sale-invoices', 'approve', 'Approve operations sale invoices')
ON CONFLICT (module, action) DO NOTHING;
