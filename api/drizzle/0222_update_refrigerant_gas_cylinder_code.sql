-- Update Refrigerant Gas Cylinder item code template from RGasCylinder/{size} to RGasCyl/{size}

UPDATE "item_templates"
SET
    "code_template" = 'RGasCyl/{size}',
    "default_hsn" = '73110020',
    "default_unit" = 'Nos.',
    "unit_options" = 'Nos.',
    "conversion_pairs" = 'NONE',
    "pending" = false,
    "is_active" = true,
    "updated_at" = now()
WHERE "category" = 'AC Accessories' AND "item_name" = 'Refrigerant Gas Cylinder';
--> statement-breakpoint

INSERT INTO "item_template_fields" (
    "template_id", "field_key", "label", "kind", "is_required", "options", "sort_order"
)
SELECT
    t."id", 'size', 'Size', 'select', true, 'Small:Small; Big:Big', 1
FROM "item_templates" t
WHERE t."category" = 'AC Accessories' AND t."item_name" = 'Refrigerant Gas Cylinder'
ON CONFLICT ("template_id", "field_key") DO UPDATE SET
    "label" = EXCLUDED."label",
    "kind" = EXCLUDED."kind",
    "is_required" = EXCLUDED."is_required",
    "options" = EXCLUDED."options",
    "sort_order" = EXCLUDED."sort_order",
    "updated_at" = now();
