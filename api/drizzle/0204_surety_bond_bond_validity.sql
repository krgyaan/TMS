-- Adds the bond validity date to surety bond instrument details.
-- Non-destructive: the column is nullable so existing rows stay valid.

ALTER TABLE "instrument_surety_bond_details"
    ADD COLUMN IF NOT EXISTS "bond_validity" date;
