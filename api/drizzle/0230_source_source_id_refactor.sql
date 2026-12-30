-- Replace the per-source link columns on gst2b_reco, tds_returns and
-- project_payment_requests with a generic (source, source_id) pair.
--
-- source values:
--   gst2b_reco              : po | vwo | fixed_expense_history
--   tds_returns             : po | vwo | fixed_expense
--   project_payment_requests: nullable; po | vwo | fixed_expense_history
--
-- source_id intentionally has no foreign key because it points at a different
-- table depending on source.
--
-- Backfill blocks are guarded so the migration stays safe if the old link
-- columns have already been dropped.

-- gst2b_reco
ALTER TABLE gst2b_reco
  ADD COLUMN IF NOT EXISTS source varchar(30),
  ADD COLUMN IF NOT EXISTS source_id bigint;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'gst2b_reco' AND column_name = 'fixed_expense_history_id'
  ) AND EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'gst2b_reco' AND column_name = 'po_id'
  ) AND EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'gst2b_reco' AND column_name = 'vwo_id'
  ) THEN
    UPDATE gst2b_reco
       SET source = CASE
                      WHEN po_id IS NOT NULL THEN 'po'
                      WHEN vwo_id IS NOT NULL THEN 'vwo'
                      WHEN fixed_expense_history_id IS NOT NULL THEN 'fixed_expense_history'
                    END,
           source_id = COALESCE(po_id, vwo_id, fixed_expense_history_id)
     WHERE source IS NULL;
  END IF;
END $$;

ALTER TABLE gst2b_reco
  ALTER COLUMN source SET NOT NULL,
  ALTER COLUMN source_id SET NOT NULL;

ALTER TABLE gst2b_reco
  DROP CONSTRAINT IF EXISTS chk_gr_document,
  DROP COLUMN IF EXISTS po_id,
  DROP COLUMN IF EXISTS vwo_id,
  DROP COLUMN IF EXISTS fixed_expense_history_id;

ALTER TABLE gst2b_reco
  DROP CONSTRAINT IF EXISTS chk_gr_source;
ALTER TABLE gst2b_reco
  ADD CONSTRAINT chk_gr_source CHECK (source IN ('po', 'vwo', 'fixed_expense_history'));

CREATE INDEX IF NOT EXISTS idx_gr_source_source_id ON gst2b_reco (source, source_id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_gr_fixed_expense_source_id
  ON gst2b_reco (source_id)
  WHERE source = 'fixed_expense_history';

-- tds_returns
ALTER TABLE tds_returns
  ADD COLUMN IF NOT EXISTS source varchar(30),
  ADD COLUMN IF NOT EXISTS source_id bigint;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'tds_returns' AND column_name = 'fixed_expense_id'
  ) AND EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'tds_returns' AND column_name = 'po_id'
  ) AND EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'tds_returns' AND column_name = 'vwo_id'
  ) THEN
    UPDATE tds_returns
       SET source = CASE
                      WHEN po_id IS NOT NULL THEN 'po'
                      WHEN vwo_id IS NOT NULL THEN 'vwo'
                      WHEN fixed_expense_id IS NOT NULL THEN 'fixed_expense'
                    END,
           source_id = COALESCE(po_id, vwo_id, fixed_expense_id)
     WHERE source IS NULL;
  END IF;
END $$;

ALTER TABLE tds_returns
  ALTER COLUMN source SET NOT NULL,
  ALTER COLUMN source_id SET NOT NULL;

ALTER TABLE tds_returns
  DROP CONSTRAINT IF EXISTS chk_tr_document,
  DROP COLUMN IF EXISTS po_id,
  DROP COLUMN IF EXISTS vwo_id,
  DROP COLUMN IF EXISTS fixed_expense_id;

ALTER TABLE tds_returns
  DROP CONSTRAINT IF EXISTS chk_tr_source;
ALTER TABLE tds_returns
  ADD CONSTRAINT chk_tr_source CHECK (source IN ('po', 'vwo', 'fixed_expense'));

CREATE INDEX IF NOT EXISTS idx_tr_source_source_id ON tds_returns (source, source_id);

-- project_payment_requests
ALTER TABLE project_payment_requests
  ADD COLUMN IF NOT EXISTS source varchar(30),
  ADD COLUMN IF NOT EXISTS source_id bigint;

-- A handful of legacy rows reference both a PO and a VWO. Keep the document
-- indicated by payment_against (defaulting to the PO) and drop the extra link.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'project_payment_requests' AND column_name = 'fixed_expense_history_id'
  ) AND EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'project_payment_requests' AND column_name = 'purchase_order_id'
  ) AND EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'project_payment_requests' AND column_name = 'vendor_work_order_id'
  ) THEN
    UPDATE project_payment_requests
       SET source = CASE
                      WHEN fixed_expense_history_id IS NOT NULL THEN 'fixed_expense_history'
                      WHEN purchase_order_id IS NOT NULL AND vendor_work_order_id IS NOT NULL THEN
                        CASE WHEN lower(btrim(COALESCE(payment_against, ''))) = 'vwo' THEN 'vwo' ELSE 'po' END
                      WHEN purchase_order_id IS NOT NULL THEN 'po'
                      WHEN vendor_work_order_id IS NOT NULL THEN 'vwo'
                      ELSE NULL
                    END,
           source_id = CASE
                         WHEN fixed_expense_history_id IS NOT NULL THEN fixed_expense_history_id
                         WHEN purchase_order_id IS NOT NULL AND vendor_work_order_id IS NOT NULL THEN
                           CASE WHEN lower(btrim(COALESCE(payment_against, ''))) = 'vwo' THEN vendor_work_order_id ELSE purchase_order_id END
                         WHEN purchase_order_id IS NOT NULL THEN purchase_order_id
                         WHEN vendor_work_order_id IS NOT NULL THEN vendor_work_order_id
                         ELSE NULL
                       END
     WHERE source IS NULL;
  END IF;
END $$;

ALTER TABLE project_payment_requests
  DROP COLUMN IF EXISTS purchase_order_id,
  DROP COLUMN IF EXISTS vendor_work_order_id,
  DROP COLUMN IF EXISTS fixed_expense_history_id;

ALTER TABLE project_payment_requests
  DROP CONSTRAINT IF EXISTS chk_pr_source;
ALTER TABLE project_payment_requests
  ADD CONSTRAINT chk_pr_source CHECK (
    (source IS NULL AND source_id IS NULL)
    OR (source IN ('po', 'vwo', 'fixed_expense_history') AND source_id IS NOT NULL)
  );

CREATE INDEX IF NOT EXISTS idx_pr_source_source_id ON project_payment_requests (source, source_id);
