-- Add Threading Rod, Paint, Paint Brush, and PCB directly into item_templates & item_template_fields

-- 1. Threading Rod
INSERT INTO "item_templates" (
    "item_group", "category", "item_name", "code_template", "default_hsn",
    "default_unit", "unit_options", "conversion_pairs", "pending", "hsn_not_applicable", "sort_order", "is_active"
)
VALUES (
    'AC', 'AC Accessories', 'Threading Rod', 'ThreadRod/{size}', '73110020',
    'Mtrs.', 'Mtrs.', 'NONE', false, false, 76, true
)
ON CONFLICT ("category", "item_name") DO UPDATE SET
    "item_group" = EXCLUDED."item_group",
    "code_template" = EXCLUDED."code_template",
    "default_hsn" = EXCLUDED."default_hsn",
    "default_unit" = EXCLUDED."default_unit",
    "unit_options" = EXCLUDED."unit_options",
    "conversion_pairs" = EXCLUDED."conversion_pairs",
    "pending" = false,
    "is_active" = true,
    "updated_at" = now();

INSERT INTO "item_template_fields" (
    "template_id", "field_key", "label", "kind", "is_required", "options", "sort_order"
)
SELECT
    t."id", 'size', 'Size', 'select', true, 'M6; M8; M10; M12; M20', 1
FROM "item_templates" t
WHERE t."category" = 'AC Accessories' AND t."item_name" = 'Threading Rod'
ON CONFLICT ("template_id", "field_key") DO UPDATE SET
    "label" = EXCLUDED."label",
    "kind" = EXCLUDED."kind",
    "is_required" = EXCLUDED."is_required",
    "options" = EXCLUDED."options",
    "sort_order" = EXCLUDED."sort_order",
    "updated_at" = now();

-- 2. Paint
INSERT INTO "item_templates" (
    "item_group", "category", "item_name", "code_template", "default_hsn",
    "default_unit", "unit_options", "conversion_pairs", "pending", "hsn_not_applicable", "sort_order", "is_active"
)
VALUES (
    'AC', 'AC Accessories', 'Paint', 'Paint', '73110020',
    'Ltrs.', 'Ltrs.', 'NONE', false, false, 77, true
)
ON CONFLICT ("category", "item_name") DO UPDATE SET
    "item_group" = EXCLUDED."item_group",
    "code_template" = EXCLUDED."code_template",
    "default_hsn" = EXCLUDED."default_hsn",
    "default_unit" = EXCLUDED."default_unit",
    "unit_options" = EXCLUDED."unit_options",
    "conversion_pairs" = EXCLUDED."conversion_pairs",
    "pending" = false,
    "is_active" = true,
    "updated_at" = now();

-- 3. Paint Brush
INSERT INTO "item_templates" (
    "item_group", "category", "item_name", "code_template", "default_hsn",
    "default_unit", "unit_options", "conversion_pairs", "pending", "hsn_not_applicable", "sort_order", "is_active"
)
VALUES (
    'AC', 'AC Accessories', 'Paint Brush', 'PaintBrush', '73110020',
    'Nos.', 'Nos.', 'NONE', false, false, 78, true
)
ON CONFLICT ("category", "item_name") DO UPDATE SET
    "item_group" = EXCLUDED."item_group",
    "code_template" = EXCLUDED."code_template",
    "default_hsn" = EXCLUDED."default_hsn",
    "default_unit" = EXCLUDED."default_unit",
    "unit_options" = EXCLUDED."unit_options",
    "conversion_pairs" = EXCLUDED."conversion_pairs",
    "pending" = false,
    "is_active" = true,
    "updated_at" = now();

-- 4. PCB
INSERT INTO "item_templates" (
    "item_group", "category", "item_name", "code_template", "default_hsn",
    "default_unit", "unit_options", "conversion_pairs", "pending", "hsn_not_applicable", "sort_order", "is_active"
)
VALUES (
    'AC', 'AC Accessories', 'PCB', 'PCB/{type}', '84159000',
    'Nos.', 'Nos.', 'NONE', false, false, 79, true
)
ON CONFLICT ("category", "item_name") DO UPDATE SET
    "item_group" = EXCLUDED."item_group",
    "code_template" = EXCLUDED."code_template",
    "default_hsn" = EXCLUDED."default_hsn",
    "default_unit" = EXCLUDED."default_unit",
    "unit_options" = EXCLUDED."unit_options",
    "conversion_pairs" = EXCLUDED."conversion_pairs",
    "pending" = false,
    "is_active" = true,
    "updated_at" = now();

INSERT INTO "item_template_fields" (
    "template_id", "field_key", "label", "kind", "is_required", "options", "list_column", "sort_order"
)
SELECT
    t."id", 'type', 'Type', 'select', true, 'Indoor:I; Outdoor:O', 'type', 1
FROM "item_templates" t
WHERE t."category" = 'AC Accessories' AND t."item_name" = 'PCB'
ON CONFLICT ("template_id", "field_key") DO UPDATE SET
    "label" = EXCLUDED."label",
    "kind" = EXCLUDED."kind",
    "is_required" = EXCLUDED."is_required",
    "options" = EXCLUDED."options",
    "list_column" = EXCLUDED."list_column",
    "sort_order" = EXCLUDED."sort_order",
    "updated_at" = now();
