-- EMI fixed expenses: final EMI date. Once the next cycle's due date would be
-- after last_date, the rollover scheduler stops creating new history rows.
ALTER TABLE fixed_expenses
  ADD COLUMN IF NOT EXISTS last_date date;
