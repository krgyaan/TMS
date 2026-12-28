-- Source bank account the payment is being sent from (e.g. AU_9589).
ALTER TABLE project_payment_requests
  ADD COLUMN IF NOT EXISTS from_account varchar(255);
