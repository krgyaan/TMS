DO $$
BEGIN
    IF EXISTS (
        SELECT 1
        FROM information_schema.columns
        WHERE table_name = 'ho_item'
          AND column_name = 'item_code'
          AND data_type <> 'bigint'
    ) THEN
        ALTER TABLE "ho_item"
            ALTER COLUMN "item_code" TYPE bigint USING "item_code"::bigint;
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM information_schema.table_constraints
        WHERE table_name = 'ho_item'
          AND constraint_name = 'ho_item_item_code_inventory_items_id_fk'
    ) THEN
        ALTER TABLE "ho_item"
            ADD CONSTRAINT "ho_item_item_code_inventory_items_id_fk"
            FOREIGN KEY ("item_code") REFERENCES "inventory_items"("id") ON DELETE RESTRICT;
    END IF;
END $$;
