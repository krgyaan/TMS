-- Adds the bond validity date to surety bond instrument details.
-- Non-destructive: the column is nullable so existing rows stay valid.

ALTER TABLE "instrument_surety_bond_details"
    ADD COLUMN IF NOT EXISTS "bond_validity" date;


-- Bond start/end dates are no longer captured on the surety bond request form.
-- They will be filled later, so allow them to be NULL.

ALTER TABLE "instrument_surety_bond_details"
    ALTER COLUMN "bond_start_date" DROP NOT NULL;

ALTER TABLE "instrument_surety_bond_details"
    ALTER COLUMN "bond_end_date" DROP NOT NULL;
