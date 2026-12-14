-- Bond validity is now stored as a number of days, not a date.
-- Existing date values are converted to the number of days between the bond
-- start date and the validity date when both are available; otherwise NULL.

ALTER TABLE "instrument_surety_bond_details"
    ALTER COLUMN "bond_validity" TYPE integer
    USING (
        CASE
            WHEN "bond_validity" IS NULL THEN NULL
            WHEN "bond_start_date" IS NOT NULL THEN ("bond_validity" - "bond_start_date")
            ELSE NULL
        END
    );
