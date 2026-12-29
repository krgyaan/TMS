-- Maker Done breakdown for Communication / Loan / Professional / Rent fixed
-- expenses. Total (= amount), TDS % and TDS amount already live on the linked
-- project_payment_requests row; only Basic and GST are new.
ALTER TABLE fixed_expenses_history
  ADD COLUMN IF NOT EXISTS basic_amount numeric(15, 2),
  ADD COLUMN IF NOT EXISTS gst_percentage numeric(5, 2),
  ADD COLUMN IF NOT EXISTS gst_amount numeric(15, 2);
