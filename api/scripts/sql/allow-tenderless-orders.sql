-- Allow purchase orders and vendor work orders without a linked tender.
--
-- Deliberately NOT part of the Drizzle migration chain (DB-001 remains
-- deferred and the historical replay is broken). Apply this reviewed script
-- manually to the target database before deploying the release that removes
-- the frontend tender requirement.
--
-- Operational notes:
--   * No data rewrite; existing tender ids are preserved.
--   * Restoring NOT NULL later requires backfilling every NULL row first.
--   * Take a schema backup / run inside a transaction where supported.

BEGIN;

ALTER TABLE "purchase_orders" ALTER COLUMN "tender_id" DROP NOT NULL;
ALTER TABLE "vendor_work_orders" ALTER COLUMN "tender_id" DROP NOT NULL;

COMMIT;
