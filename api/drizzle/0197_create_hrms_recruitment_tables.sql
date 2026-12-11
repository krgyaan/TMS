CREATE TABLE IF NOT EXISTS "hrms_recruitment_vacancies" (
    "id" varchar(64) PRIMARY KEY NOT NULL,
    "vacancy_code" varchar(32) NOT NULL UNIQUE,
    "position" varchar(255) NOT NULL,
    "function_name" varchar(100) NOT NULL,
    "location" varchar(255),
    "start_date" varchar(32) NOT NULL,
    "total_vacancies" integer NOT NULL DEFAULT 1,
    "reporting_to" varchar(255) NOT NULL,
    "salary_min" numeric(14, 2),
    "salary_max" numeric(14, 2),
    "salary_period" varchar(32) NOT NULL DEFAULT 'Per Month',
    "status" varchar(32) NOT NULL DEFAULT 'Active',
    "jd_status" varchar(32) NOT NULL DEFAULT 'Not Started',
    "jd_file_name" varchar(255),
    "assigned_hr" varchar(255),
    "initial_remarks" text,
    "status_reason" text,
    "status_effective_date" varchar(32),
    "override_filled_reason" text,
    "progress" jsonb NOT NULL,
    "search_strings" jsonb NOT NULL,
    "activity_log" jsonb NOT NULL DEFAULT '[]'::jsonb,
    "is_sample" boolean NOT NULL DEFAULT false,
    "created_at" timestamp with time zone NOT NULL DEFAULT now(),
    "updated_at" timestamp with time zone NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "idx_hrms_recruitment_vacancies_status"
    ON "hrms_recruitment_vacancies" ("status");
CREATE INDEX IF NOT EXISTS "idx_hrms_recruitment_vacancies_function"
    ON "hrms_recruitment_vacancies" ("function_name");

CREATE TABLE IF NOT EXISTS "hrms_recruitment_candidates" (
    "id" varchar(64) PRIMARY KEY NOT NULL,
    "candidate_code" varchar(32) NOT NULL UNIQUE,
    "vacancy_id" varchar(64) REFERENCES "hrms_recruitment_vacancies"("id") ON DELETE SET NULL,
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
    "is_closed" boolean NOT NULL DEFAULT false,
    "assigned_hr" varchar(255),
    "assigned_tl" varchar(255),
    "screening" jsonb,
    "call_logs" jsonb NOT NULL DEFAULT '[]'::jsonb,
    "interviews" jsonb NOT NULL DEFAULT '[]'::jsonb,
    "offer" jsonb,
    "joining" jsonb,
    "closure" jsonb,
    "messages_sent" jsonb NOT NULL DEFAULT '[]'::jsonb,
    "activity_log" jsonb NOT NULL DEFAULT '[]'::jsonb,
    "is_sample" boolean NOT NULL DEFAULT false,
    "created_at" timestamp with time zone NOT NULL DEFAULT now(),
    "updated_at" timestamp with time zone NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "idx_hrms_recruitment_candidates_vacancy"
    ON "hrms_recruitment_candidates" ("vacancy_id");
CREATE INDEX IF NOT EXISTS "idx_hrms_recruitment_candidates_email"
    ON "hrms_recruitment_candidates" ("email");
CREATE INDEX IF NOT EXISTS "idx_hrms_recruitment_candidates_stage"
    ON "hrms_recruitment_candidates" ("stage_bucket");

CREATE TABLE IF NOT EXISTS "hrms_recruitment_referrals" (
    "id" varchar(64) PRIMARY KEY NOT NULL,
    "candidate_id" varchar(64) NOT NULL REFERENCES "hrms_recruitment_candidates"("id") ON DELETE CASCADE,
    "candidate_code" varchar(32) NOT NULL,
    "candidate_name" varchar(255) NOT NULL,
    "applied_role" varchar(255) NOT NULL,
    "referrer" varchar(255) NOT NULL,
    "referral_amount" numeric(14, 2),
    "joining_date" varchar(32),
    "payment_due_date" varchar(32),
    "payment_status" varchar(32) NOT NULL DEFAULT 'Pending',
    "payment_date" varchar(32),
    "remarks" text,
    "is_sample" boolean NOT NULL DEFAULT false,
    "created_at" timestamp with time zone NOT NULL DEFAULT now(),
    "updated_at" timestamp with time zone NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "idx_hrms_recruitment_referrals_candidate"
    ON "hrms_recruitment_referrals" ("candidate_id");

CREATE TABLE IF NOT EXISTS "hrms_recruitment_whatsapp_templates" (
    "id" varchar(64) PRIMARY KEY NOT NULL,
    "title" varchar(255) NOT NULL,
    "target_status" varchar(128) NOT NULL,
    "body" text NOT NULL,
    "created_at" timestamp with time zone NOT NULL DEFAULT now(),
    "updated_at" timestamp with time zone NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS "hrms_recruitment_reference" (
    "key" varchar(64) PRIMARY KEY NOT NULL,
    "data" jsonb NOT NULL,
    "updated_at" timestamp with time zone NOT NULL DEFAULT now()
);
