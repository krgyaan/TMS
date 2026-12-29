-- Fixed-expense Payment Done rows in the GST 2B reconciliation and TDS return
-- registers. Fixed expenses have no project, PO, VWO or purchase invoice, so
-- those links become nullable and the rows point at their cycle history row
-- (gst2b_reco) or fixed expense (tds_returns) instead. The old PO/VWO
-- document check is replaced by an exactly-one-source check.
--
-- Guarded so it is a no-op if the later source/source_id refactor (0230) has
-- already replaced these temporary link columns.

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'gst2b_reco'
      AND column_name = 'source'
  ) THEN
    ALTER TABLE gst2b_reco
      ALTER COLUMN project_id DROP NOT NULL,
      ALTER COLUMN invoice_id DROP NOT NULL,
      ADD COLUMN IF NOT EXISTS fixed_expense_history_id bigint;

    ALTER TABLE gst2b_reco
      DROP CONSTRAINT IF EXISTS gst2b_reco_fixed_expense_history_id_fixed_expenses_history_id_fk;
    ALTER TABLE gst2b_reco
      ADD CONSTRAINT gst2b_reco_fixed_expense_history_id_fixed_expenses_history_id_fk
      FOREIGN KEY (fixed_expense_history_id) REFERENCES fixed_expenses_history(id)
      ON DELETE no action ON UPDATE no action;

    CREATE INDEX IF NOT EXISTS idx_gr_fixed_expense_history_id ON gst2b_reco (fixed_expense_history_id);
    CREATE UNIQUE INDEX IF NOT EXISTS uq_gr_fixed_expense_history_id ON gst2b_reco (fixed_expense_history_id);

    ALTER TABLE gst2b_reco DROP CONSTRAINT IF EXISTS chk_gr_document;
    ALTER TABLE gst2b_reco
      ADD CONSTRAINT chk_gr_document CHECK (
        ((po_id IS NOT NULL)::int + (vwo_id IS NOT NULL)::int + (fixed_expense_history_id IS NOT NULL)::int) = 1
      );
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'tds_returns'
      AND column_name = 'source'
  ) THEN
    ALTER TABLE tds_returns
      ALTER COLUMN project_id DROP NOT NULL,
      ADD COLUMN IF NOT EXISTS fixed_expense_id bigint;

    ALTER TABLE tds_returns
      DROP CONSTRAINT IF EXISTS tds_returns_fixed_expense_id_fixed_expenses_id_fk;
    ALTER TABLE tds_returns
      ADD CONSTRAINT tds_returns_fixed_expense_id_fixed_expenses_id_fk
      FOREIGN KEY (fixed_expense_id) REFERENCES fixed_expenses(id)
      ON DELETE no action ON UPDATE no action;

    CREATE INDEX IF NOT EXISTS idx_tr_fixed_expense_id ON tds_returns (fixed_expense_id);

    ALTER TABLE tds_returns DROP CONSTRAINT IF EXISTS chk_tr_document;
    ALTER TABLE tds_returns
      ADD CONSTRAINT chk_tr_document CHECK (
        ((po_id IS NOT NULL)::int + (vwo_id IS NOT NULL)::int + (fixed_expense_id IS NOT NULL)::int) = 1
      );
  END IF;
END $$;
