-- Link every maker request to the fixed-expense payment cycle it belongs to.
-- A rejected maker request and the resubmitted replacement both point at the
-- same fixed_expenses_history row, so the cycle history can list all requests.
-- Only the currently active maker request is backfilled; older already
-- resubmitted requests are intentionally left unlinked.
--
-- Guarded so it is a no-op if the later source/source_id refactor (0230) has
-- already replaced the fixed_expense_history_id column.

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'project_payment_requests'
      AND column_name = 'source'
  ) THEN
    ALTER TABLE project_payment_requests
      ADD COLUMN IF NOT EXISTS fixed_expense_history_id bigint;

    ALTER TABLE project_payment_requests
      DROP CONSTRAINT IF EXISTS project_payment_requests_fixed_expense_history_id_fixed_expenses_history_id_fk;
    ALTER TABLE project_payment_requests
      ADD CONSTRAINT project_payment_requests_fixed_expense_history_id_fixed_expenses_history_id_fk
      FOREIGN KEY (fixed_expense_history_id) REFERENCES fixed_expenses_history(id)
      ON DELETE no action ON UPDATE no action;

    CREATE INDEX IF NOT EXISTS idx_pr_fixed_expense_history_id
      ON project_payment_requests (fixed_expense_history_id);
  END IF;
END $$;

-- UPDATE project_payment_requests pr
-- SET fixed_expense_history_id = h.id
-- FROM fixed_expenses_history h
-- WHERE h.maker_id = pr.id
--   AND pr.fixed_expense_history_id IS NULL;
