ALTER TABLE instrument_dd_details
    ADD COLUMN IF NOT EXISTS dd_copy_path varchar(500);
