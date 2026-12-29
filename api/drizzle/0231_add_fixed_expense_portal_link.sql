-- Portal payment mode for fixed expenses: store the portal payment link on
-- both the expense master and each payment-cycle history snapshot.
ALTER TABLE fixed_expenses
  ADD COLUMN IF NOT EXISTS portal_link text;

ALTER TABLE fixed_expenses_history
  ADD COLUMN IF NOT EXISTS portal_link text;
