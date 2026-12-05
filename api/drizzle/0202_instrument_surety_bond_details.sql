-- Surety Bond instrument details
-- Recreates the enum and detail table backing payment_instruments rows whose
-- instrument_type is 'Surety Bond'.

DROP TABLE IF EXISTS "instrument_surety_bond_details";
DROP TYPE IF EXISTS "surety_bond_type";

CREATE TYPE "surety_bond_type" AS ENUM ('OFFLINE', 'ONLINE');

CREATE TABLE "instrument_surety_bond_details" (
    "id" serial PRIMARY KEY,
    "instrument_id" integer NOT NULL,

    "application_no" varchar(100) NOT NULL,
    "bond_no" varchar(100) NOT NULL,
    "bond_type" "surety_bond_type" NOT NULL,

    "total_charges" numeric(15, 2) NOT NULL,
    "stamp_charges" numeric(15, 2) NOT NULL,
    "premium_charges" numeric(15, 2) NOT NULL,
    "processing_charges" numeric(15, 2) NOT NULL,

    "bond_date" date NOT NULL,
    "bond_start_date" date NOT NULL,
    "bond_end_date" date NOT NULL,

    "nbi_document" jsonb NOT NULL,
    "indemnity_agreement" jsonb NOT NULL,
    "surety_authorization_letter" jsonb NOT NULL,
    "surety_proposal" jsonb NOT NULL,
    "surety_bond" jsonb NOT NULL,

    "created_at" timestamp DEFAULT now(),
    "updated_at" timestamp DEFAULT now()
);

CREATE UNIQUE INDEX "instrument_surety_bond_details_instrument_unique"
    ON "instrument_surety_bond_details" ("instrument_id");
