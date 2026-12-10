-- Clear the tally_blocked flag for category 22 (Team Member Transfer),
-- so that category 22 can post without being blocked by the per-row flag.
-- The code now handles transfer category 22 as a first-class posting type
-- instead of a blocked category, using the receiver's imprest ledger.
UPDATE "imprest_categories" SET "tally_blocked" = false WHERE "id" = 22;
