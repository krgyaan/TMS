-- Add Common category with Hardware & Fasteners (Washer, Bolt, Nut) and Earthing Material items

-- 1. Washer
INSERT INTO "item_templates" (
    "item_group", "category", "item_name", "code_template", "default_hsn",
    "default_unit", "unit_options", "conversion_pairs", "pending", "hsn_not_applicable", "sort_order", "is_active"
)
VALUES (
    'DC', 'Common', 'Washer', 'Washer/{type}/{material}/{mRating}', '73182200',
    'Nos.', 'Nos.', 'NONE', false, false, 83, true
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
--> statement-breakpoint

INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "list_column", "sort_order")
SELECT t."id", f."field_key", f."label", f."kind", f."is_required", f."options", f."list_column", f."sort_order"
FROM "item_templates" t
CROSS JOIN (
    VALUES
        ('type', 'Type', 'select', true, 'Plain:P; Spring:S; Belleville:B', 'type', 1),
        ('material', 'Material', 'select', true, 'Stainless Steel:SS; Galvanized Iron:GI', NULL, 2),
        ('mRating', 'M Rating (Hole Diameter)', 'select', true, 'M6; M8; M10; M12; M20', NULL, 3)
) AS f("field_key", "label", "kind", "is_required", "options", "list_column", "sort_order")
WHERE t."category" = 'Common' AND t."item_name" = 'Washer'
ON CONFLICT ("template_id", "field_key") DO UPDATE SET
    "label" = EXCLUDED."label", "kind" = EXCLUDED."kind", "is_required" = EXCLUDED."is_required",
    "options" = EXCLUDED."options", "list_column" = EXCLUDED."list_column", "sort_order" = EXCLUDED."sort_order", "updated_at" = now();
--> statement-breakpoint

-- 2. Bolt
INSERT INTO "item_templates" (
    "item_group", "category", "item_name", "code_template", "default_hsn",
    "default_unit", "unit_options", "conversion_pairs", "pending", "hsn_not_applicable", "sort_order", "is_active"
)
VALUES (
    'DC', 'Common', 'Bolt', 'Bolt/{material}/{mRating}/{length}', '73181500',
    'Nos.', 'Nos.', 'NONE', false, false, 84, true
)
ON CONFLICT ("category", "item_name") DO UPDATE SET
    "item_group" = EXCLUDED."item_group", "code_template" = EXCLUDED."code_template", "default_hsn" = EXCLUDED."default_hsn",
    "default_unit" = EXCLUDED."default_unit", "unit_options" = EXCLUDED."unit_options", "conversion_pairs" = EXCLUDED."conversion_pairs",
    "pending" = false, "is_active" = true, "updated_at" = now();
--> statement-breakpoint

INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "sort_order")
SELECT t."id", f."field_key", f."label", f."kind", f."is_required", f."options", f."min_value", f."min_exclusive", f."sort_order"
FROM "item_templates" t
CROSS JOIN (
    VALUES
        ('material', 'Material', 'select', true, 'Stainless Steel:SS; Galvanized Iron:GI', NULL::numeric, false, 1),
        ('mRating', 'M Rating (Diameter)', 'select', true, 'M6; M8; M10; M12; M20', NULL::numeric, false, 2),
        ('length', 'Length (mm)', 'number', true, NULL::text, 0::numeric, true, 3)
) AS f("field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "sort_order")
WHERE t."category" = 'Common' AND t."item_name" = 'Bolt'
ON CONFLICT ("template_id", "field_key") DO UPDATE SET
    "label" = EXCLUDED."label", "kind" = EXCLUDED."kind", "is_required" = EXCLUDED."is_required",
    "options" = EXCLUDED."options", "min_value" = EXCLUDED."min_value", "min_exclusive" = EXCLUDED."min_exclusive",
    "sort_order" = EXCLUDED."sort_order", "updated_at" = now();
--> statement-breakpoint

-- 3. Nut
INSERT INTO "item_templates" (
    "item_group", "category", "item_name", "code_template", "default_hsn",
    "default_unit", "unit_options", "conversion_pairs", "pending", "hsn_not_applicable", "sort_order", "is_active"
)
VALUES (
    'DC', 'Common', 'Nut', 'Nut/{material}/{mRating}', '73181600',
    'Nos.', 'Nos.', 'NONE', false, false, 85, true
)
ON CONFLICT ("category", "item_name") DO UPDATE SET
    "item_group" = EXCLUDED."item_group", "code_template" = EXCLUDED."code_template", "default_hsn" = EXCLUDED."default_hsn",
    "default_unit" = EXCLUDED."default_unit", "unit_options" = EXCLUDED."unit_options", "conversion_pairs" = EXCLUDED."conversion_pairs",
    "pending" = false, "is_active" = true, "updated_at" = now();
--> statement-breakpoint

INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "sort_order")
SELECT t."id", f."field_key", f."label", f."kind", f."is_required", f."options", f."sort_order"
FROM "item_templates" t
CROSS JOIN (
    VALUES
        ('material', 'Material', 'select', true, 'Stainless Steel:SS; Galvanized Iron:GI', 1),
        ('mRating', 'M Rating (Diameter)', 'select', true, 'M6; M8; M10; M12; M20', 2)
) AS f("field_key", "label", "kind", "is_required", "options", "sort_order")
WHERE t."category" = 'Common' AND t."item_name" = 'Nut'
ON CONFLICT ("template_id", "field_key") DO UPDATE SET
    "label" = EXCLUDED."label", "kind" = EXCLUDED."kind", "is_required" = EXCLUDED."is_required",
    "options" = EXCLUDED."options", "sort_order" = EXCLUDED."sort_order", "updated_at" = now();
--> statement-breakpoint

-- 4. Cu Bonded Rod
INSERT INTO "item_templates" (
    "item_group", "category", "item_name", "code_template", "default_hsn",
    "default_unit", "unit_options", "conversion_pairs", "pending", "hsn_not_applicable", "sort_order", "is_active"
)
VALUES (
    'DC', 'Common', 'Cu Bonded Rod', 'CuEarthing/{rodDia}/{length}', '73181600',
    'Nos.', 'Nos.', 'NONE', false, false, 86, true
)
ON CONFLICT ("category", "item_name") DO UPDATE SET
    "item_group" = EXCLUDED."item_group", "code_template" = EXCLUDED."code_template", "default_hsn" = EXCLUDED."default_hsn",
    "default_unit" = EXCLUDED."default_unit", "unit_options" = EXCLUDED."unit_options", "conversion_pairs" = EXCLUDED."conversion_pairs",
    "pending" = false, "is_active" = true, "updated_at" = now();
--> statement-breakpoint

INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "min_value", "min_exclusive", "sort_order")
SELECT t."id", f."field_key", f."label", f."kind", f."is_required", f."min_value", f."min_exclusive", f."sort_order"
FROM "item_templates" t
CROSS JOIN (
    VALUES
        ('rodDia', 'Rod Diameter (mm)', 'number', true, 0::numeric, true, 1),
        ('length', 'Length (mm)', 'number', true, 0::numeric, true, 2)
) AS f("field_key", "label", "kind", "is_required", "min_value", "min_exclusive", "sort_order")
WHERE t."category" = 'Common' AND t."item_name" = 'Cu Bonded Rod'
ON CONFLICT ("template_id", "field_key") DO UPDATE SET
    "label" = EXCLUDED."label", "kind" = EXCLUDED."kind", "is_required" = EXCLUDED."is_required",
    "min_value" = EXCLUDED."min_value", "min_exclusive" = EXCLUDED."min_exclusive", "sort_order" = EXCLUDED."sort_order", "updated_at" = now();
--> statement-breakpoint

-- 5. Earthing Plate
INSERT INTO "item_templates" (
    "item_group", "category", "item_name", "code_template", "default_hsn",
    "default_unit", "unit_options", "conversion_pairs", "pending", "hsn_not_applicable", "sort_order", "is_active"
)
VALUES (
    'DC', 'Common', 'Earthing Plate', 'EarthingPlate/{material}/{lengthXWidth}/{thickness}', '73181600',
    'Nos.', 'Nos.', 'NONE', false, false, 87, true
)
ON CONFLICT ("category", "item_name") DO UPDATE SET
    "item_group" = EXCLUDED."item_group", "code_template" = EXCLUDED."code_template", "default_hsn" = EXCLUDED."default_hsn",
    "default_unit" = EXCLUDED."default_unit", "unit_options" = EXCLUDED."unit_options", "conversion_pairs" = EXCLUDED."conversion_pairs",
    "pending" = false, "is_active" = true, "updated_at" = now();
--> statement-breakpoint

INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "sort_order")
SELECT t."id", f."field_key", f."label", f."kind", f."is_required", f."options", f."min_value", f."min_exclusive", f."sort_order"
FROM "item_templates" t
CROSS JOIN (
    VALUES
        ('material', 'Material', 'select', true, 'Copper:Cu; Galvanized Iron:GI', NULL::numeric, false, 1),
        ('lengthXWidth', 'Length x Width (mm)', 'text', true, NULL::text, NULL::numeric, false, 2),
        ('thickness', 'Thickness (mm)', 'number', true, NULL::text, 0::numeric, true, 3)
) AS f("field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "sort_order")
WHERE t."category" = 'Common' AND t."item_name" = 'Earthing Plate'
ON CONFLICT ("template_id", "field_key") DO UPDATE SET
    "label" = EXCLUDED."label", "kind" = EXCLUDED."kind", "is_required" = EXCLUDED."is_required",
    "options" = EXCLUDED."options", "min_value" = EXCLUDED."min_value", "min_exclusive" = EXCLUDED."min_exclusive",
    "sort_order" = EXCLUDED."sort_order", "updated_at" = now();
--> statement-breakpoint

-- 6. Earthing Strip
INSERT INTO "item_templates" (
    "item_group", "category", "item_name", "code_template", "default_hsn",
    "default_unit", "unit_options", "conversion_pairs", "pending", "hsn_not_applicable", "sort_order", "is_active"
)
VALUES (
    'DC', 'Common', 'Earthing Strip', 'EarthingStrip/{material}/{width}/{thickness}', '73181600',
    'Nos.', 'Nos.', 'NONE', false, false, 88, true
)
ON CONFLICT ("category", "item_name") DO UPDATE SET
    "item_group" = EXCLUDED."item_group", "code_template" = EXCLUDED."code_template", "default_hsn" = EXCLUDED."default_hsn",
    "default_unit" = EXCLUDED."default_unit", "unit_options" = EXCLUDED."unit_options", "conversion_pairs" = EXCLUDED."conversion_pairs",
    "pending" = false, "is_active" = true, "updated_at" = now();
--> statement-breakpoint

INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "sort_order")
SELECT t."id", f."field_key", f."label", f."kind", f."is_required", f."options", f."min_value", f."min_exclusive", f."sort_order"
FROM "item_templates" t
CROSS JOIN (
    VALUES
        ('material', 'Material', 'select', true, 'Copper:Cu; Galvanized Iron:GI', NULL::numeric, false, 1),
        ('width', 'Width (mm)', 'number', true, NULL::text, 0::numeric, true, 2),
        ('thickness', 'Thickness (mm)', 'number', true, NULL::text, 0::numeric, true, 3)
) AS f("field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "sort_order")
WHERE t."category" = 'Common' AND t."item_name" = 'Earthing Strip'
ON CONFLICT ("template_id", "field_key") DO UPDATE SET
    "label" = EXCLUDED."label", "kind" = EXCLUDED."kind", "is_required" = EXCLUDED."is_required",
    "options" = EXCLUDED."options", "min_value" = EXCLUDED."min_value", "min_exclusive" = EXCLUDED."min_exclusive",
    "sort_order" = EXCLUDED."sort_order", "updated_at" = now();
--> statement-breakpoint

-- 7. Earthing Pipe
INSERT INTO "item_templates" (
    "item_group", "category", "item_name", "code_template", "default_hsn",
    "default_unit", "unit_options", "conversion_pairs", "pending", "hsn_not_applicable", "sort_order", "is_active"
)
VALUES (
    'DC', 'Common', 'Earthing Pipe', 'EarthingPipe/{material}/{funnel}/{diameter}/{length}', '73181600',
    'Nos.', 'Nos.', 'NONE', false, false, 89, true
)
ON CONFLICT ("category", "item_name") DO UPDATE SET
    "item_group" = EXCLUDED."item_group", "code_template" = EXCLUDED."code_template", "default_hsn" = EXCLUDED."default_hsn",
    "default_unit" = EXCLUDED."default_unit", "unit_options" = EXCLUDED."unit_options", "conversion_pairs" = EXCLUDED."conversion_pairs",
    "pending" = false, "is_active" = true, "updated_at" = now();
--> statement-breakpoint

INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "sort_order")
SELECT t."id", f."field_key", f."label", f."kind", f."is_required", f."options", f."min_value", f."min_exclusive", f."sort_order"
FROM "item_templates" t
CROSS JOIN (
    VALUES
        ('material', 'Material', 'select', true, 'Galvanized Iron:GI; Cast Iron:CI', NULL::numeric, false, 1),
        ('funnel', 'Funnel', 'select', true, 'With Funnel:wF; Without Funnel:woF', NULL::numeric, false, 2),
        ('diameter', 'Diameter (mm)', 'number', true, NULL::text, 0::numeric, true, 3),
        ('length', 'Length (mm)', 'number', true, NULL::text, 0::numeric, true, 4)
) AS f("field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "sort_order")
WHERE t."category" = 'Common' AND t."item_name" = 'Earthing Pipe'
ON CONFLICT ("template_id", "field_key") DO UPDATE SET
    "label" = EXCLUDED."label", "kind" = EXCLUDED."kind", "is_required" = EXCLUDED."is_required",
    "options" = EXCLUDED."options", "min_value" = EXCLUDED."min_value", "min_exclusive" = EXCLUDED."min_exclusive",
    "sort_order" = EXCLUDED."sort_order", "updated_at" = now();
--> statement-breakpoint

-- 8. Earthing Chamber
INSERT INTO "item_templates" (
    "item_group", "category", "item_name", "code_template", "default_hsn",
    "default_unit", "unit_options", "conversion_pairs", "pending", "hsn_not_applicable", "sort_order", "is_active"
)
VALUES (
    'DC', 'Common', 'Earthing Chamber', 'EarthingPipe/{material}/{funnel}/{diameter}/{length}', '73181600',
    'Nos.', 'Nos.', 'NONE', false, false, 90, true
)
ON CONFLICT ("category", "item_name") DO UPDATE SET
    "item_group" = EXCLUDED."item_group", "code_template" = EXCLUDED."code_template", "default_hsn" = EXCLUDED."default_hsn",
    "default_unit" = EXCLUDED."default_unit", "unit_options" = EXCLUDED."unit_options", "conversion_pairs" = EXCLUDED."conversion_pairs",
    "pending" = false, "is_active" = true, "updated_at" = now();
--> statement-breakpoint

INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "sort_order")
SELECT t."id", f."field_key", f."label", f."kind", f."is_required", f."options", f."min_value", f."min_exclusive", f."sort_order"
FROM "item_templates" t
CROSS JOIN (
    VALUES
        ('material', 'Material', 'select', true, 'Galvanized Iron:GI; Cast Iron:CI', NULL::numeric, false, 1),
        ('funnel', 'Funnel', 'select', true, 'With Funnel:wF; Without Funnel:woF', NULL::numeric, false, 2),
        ('diameter', 'Diameter (mm)', 'number', true, NULL::text, 0::numeric, true, 3),
        ('length', 'Length (mm)', 'number', true, NULL::text, 0::numeric, true, 4)
) AS f("field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "sort_order")
WHERE t."category" = 'Common' AND t."item_name" = 'Earthing Chamber'
ON CONFLICT ("template_id", "field_key") DO UPDATE SET
    "label" = EXCLUDED."label", "kind" = EXCLUDED."kind", "is_required" = EXCLUDED."is_required",
    "options" = EXCLUDED."options", "min_value" = EXCLUDED."min_value", "min_exclusive" = EXCLUDED."min_exclusive",
    "sort_order" = EXCLUDED."sort_order", "updated_at" = now();
