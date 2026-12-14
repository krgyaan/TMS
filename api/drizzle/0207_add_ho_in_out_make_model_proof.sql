ALTER TABLE "ho_in_out"
    ADD COLUMN IF NOT EXISTS "make" varchar(255),
    ADD COLUMN IF NOT EXISTS "model" varchar(255),
    ADD COLUMN IF NOT EXISTS "proof" text;
