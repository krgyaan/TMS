-- Stores the actual payment date and time captured in the Surety Bond
-- accounts action form.

ALTER TABLE "instrument_surety_bond_details"
    ADD COLUMN IF NOT EXISTS "payment_date_time" timestamp;
