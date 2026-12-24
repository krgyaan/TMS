-- Add structured resume extraction & inline-pipeline columns to hrms_recruitment_candidates
ALTER TABLE "hrms_recruitment_candidates"
    ADD COLUMN IF NOT EXISTS "current_ctc" varchar(64),
    ADD COLUMN IF NOT EXISTS "expected_ctc" varchar(64),
    ADD COLUMN IF NOT EXISTS "notice_period" varchar(64),
    ADD COLUMN IF NOT EXISTS "skills" jsonb NOT NULL DEFAULT '[]'::jsonb,
    ADD COLUMN IF NOT EXISTS "summary" text,
    ADD COLUMN IF NOT EXISTS "resume_raw_text" text,
    ADD COLUMN IF NOT EXISTS "resume_file_path" varchar(512),
    ADD COLUMN IF NOT EXISTS "resume_extraction_meta" jsonb;
