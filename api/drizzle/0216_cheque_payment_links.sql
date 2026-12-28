ALTER TABLE instrument_cheque_details
    ADD COLUMN IF NOT EXISTS payment_against varchar(50),
    ADD COLUMN IF NOT EXISTS purchase_order_id bigint,
    ADD COLUMN IF NOT EXISTS vendor_work_order_id bigint,
    ADD COLUMN IF NOT EXISTS handover_to varchar(200);

CREATE INDEX IF NOT EXISTS instrument_cheque_details_payment_against_idx
    ON instrument_cheque_details (payment_against);
CREATE INDEX IF NOT EXISTS instrument_cheque_details_purchase_order_id_idx
    ON instrument_cheque_details (purchase_order_id);
CREATE INDEX IF NOT EXISTS instrument_cheque_details_vendor_work_order_id_idx
    ON instrument_cheque_details (vendor_work_order_id);
