-- Optional Item Master linkage for RFQ and PO line items. No backfill: existing
-- free-text rows keep their values and simply have no inventory item link.

ALTER TABLE "rfq_items" ADD COLUMN IF NOT EXISTS "inventory_item_id" bigint;
ALTER TABLE "rfq_items" ADD COLUMN IF NOT EXISTS "item_code" varchar(80);
ALTER TABLE "rfq_items" ADD COLUMN IF NOT EXISTS "hsn_sac" varchar(100);

ALTER TABLE "purchase_order_products" ADD COLUMN IF NOT EXISTS "inventory_item_id" bigint;
ALTER TABLE "purchase_order_products" ADD COLUMN IF NOT EXISTS "item_code" varchar(80);

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'rfq_items_inventory_item_id_inventory_items_id_fk'
    ) THEN
        ALTER TABLE "rfq_items"
            ADD CONSTRAINT "rfq_items_inventory_item_id_inventory_items_id_fk"
            FOREIGN KEY ("inventory_item_id") REFERENCES "inventory_items"("id")
            ON DELETE SET NULL;
    END IF;
END $$;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'purchase_order_products_inventory_item_id_inventory_items_id_fk'
    ) THEN
        ALTER TABLE "purchase_order_products"
            ADD CONSTRAINT "purchase_order_products_inventory_item_id_inventory_items_id_fk"
            FOREIGN KEY ("inventory_item_id") REFERENCES "inventory_items"("id")
            ON DELETE SET NULL;
    END IF;
END $$;

CREATE INDEX IF NOT EXISTS "idx_rfq_items_inventory_item"
    ON "rfq_items" ("inventory_item_id");

CREATE INDEX IF NOT EXISTS "idx_pop_inventory_item"
    ON "purchase_order_products" ("inventory_item_id");
