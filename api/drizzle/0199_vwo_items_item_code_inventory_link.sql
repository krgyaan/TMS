-- Optional Item Master linkage and item code for VWO line items. No backfill:
-- existing rows keep NULL and simply have no inventory item link.

ALTER TABLE "vendor_work_order_items" ADD COLUMN IF NOT EXISTS "inventory_item_id" bigint;
ALTER TABLE "vendor_work_order_items" ADD COLUMN IF NOT EXISTS "item_code" varchar(80);

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'vendor_work_order_items_inventory_item_id_inventory_items_id_fk'
    ) THEN
        ALTER TABLE "vendor_work_order_items"
            ADD CONSTRAINT "vendor_work_order_items_inventory_item_id_inventory_items_id_fk"
            FOREIGN KEY ("inventory_item_id") REFERENCES "inventory_items"("id")
            ON DELETE SET NULL;
    END IF;
END $$;

CREATE INDEX IF NOT EXISTS "idx_vwoi_inventory_item"
    ON "vendor_work_order_items" ("inventory_item_id");
