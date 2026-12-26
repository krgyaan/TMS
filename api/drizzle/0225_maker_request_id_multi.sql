-- payment_instruments.maker_request_id can now hold one id ("42") or a
-- comma-separated list ("9,56,16") for instruments that spawn multiple
-- auto-created maker requests (e.g. BG FDR + charges makers).
ALTER TABLE payment_instruments
  ALTER COLUMN maker_request_id TYPE varchar(255)
  USING maker_request_id::text;
