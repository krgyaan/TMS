-- Replace 'Packet' and 'Box' units with 'Piece' in HRMS Office Inventory items and equipment

UPDATE "hrms_office_inventory_items"
SET "unit" = 'Piece',
    "updated_at" = now()
WHERE LOWER(TRIM("unit")) IN ('packet', 'box');

UPDATE "hrms_office_equipment"
SET "unit" = 'Piece',
    "updated_at" = now()
WHERE LOWER(TRIM("unit")) IN ('packet', 'box');
