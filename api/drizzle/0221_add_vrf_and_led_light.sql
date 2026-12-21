-- Add VRF category (VRF ODU, VRF IDU) and LED Light (AC Accessories) into item_templates & item_template_fields

-- 1. VRF -> VRF ODU
INSERT INTO "item_templates" (
    "item_group", "category", "item_name", "code_template", "default_hsn",
    "default_unit", "unit_options", "conversion_pairs", "pending", "hsn_not_applicable", "sort_order", "is_active"
)
VALUES (
    'AC', 'VRF', 'VRF ODU', 'VRFODU/{operation}/{discharge}/{modular}/{horsepower}Hp', NULL,
    'Nos.', 'Nos.', 'NONE', false, false, 80, true
)
ON CONFLICT ("category", "item_name") DO UPDATE SET
    "item_group" = EXCLUDED."item_group",
    "code_template" = EXCLUDED."code_template",
    "default_hsn" = EXCLUDED."default_hsn",
    "default_unit" = EXCLUDED."default_unit",
    "unit_options" = EXCLUDED."unit_options",
    "conversion_pairs" = EXCLUDED."conversion_pairs",
    "pending" = false,
    "hsn_not_applicable" = false,
    "sort_order" = EXCLUDED."sort_order",
    "is_active" = true,
    "updated_at" = now();
--> statement-breakpoint

INSERT INTO "item_template_fields" (
    "template_id", "field_key", "label", "kind", "is_required",
    "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order"
)
SELECT
    t."id", f."field_key", f."label", f."kind", f."is_required",
    f."options", f."min_value", f."min_exclusive", f."max_value", f."is_integer", f."suffix", f."list_column", f."visibility_rules", f."sort_order"
FROM "item_templates" t
CROSS JOIN (
    VALUES
        ('operation', 'Operation', 'select', true, 'Cooling:C; Hot & Cold:HC', NULL::numeric, false, NULL::numeric, false, NULL::varchar, NULL::varchar, NULL::text, 1),
        ('discharge', 'Discharge', 'select', true, 'Top:T; Side:S', NULL::numeric, false, NULL::numeric, false, NULL::varchar, NULL::varchar, NULL::text, 2),
        ('modular', 'Modular', 'select', true, 'Modular:M; Non-Modular:NM', NULL::numeric, false, NULL::numeric, false, NULL::varchar, NULL::varchar, NULL::text, 3),
        ('horsepower', 'Horsepower (HP)', 'number', true, NULL::text, 0::numeric, true, NULL::numeric, false, 'Hp'::varchar, NULL::varchar, NULL::text, 4)
) AS f("field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
WHERE t."category" = 'VRF' AND t."item_name" = 'VRF ODU'
ON CONFLICT ("template_id", "field_key") DO UPDATE SET
    "label" = EXCLUDED."label",
    "kind" = EXCLUDED."kind",
    "is_required" = EXCLUDED."is_required",
    "options" = EXCLUDED."options",
    "min_value" = EXCLUDED."min_value",
    "min_exclusive" = EXCLUDED."min_exclusive",
    "max_value" = EXCLUDED."max_value",
    "is_integer" = EXCLUDED."is_integer",
    "suffix" = EXCLUDED."suffix",
    "list_column" = EXCLUDED."list_column",
    "visibility_rules" = EXCLUDED."visibility_rules",
    "sort_order" = EXCLUDED."sort_order",
    "updated_at" = now();
--> statement-breakpoint

-- 2. VRF -> VRF IDU
INSERT INTO "item_templates" (
    "item_group", "category", "item_name", "code_template", "default_hsn",
    "default_unit", "unit_options", "conversion_pairs", "pending", "hsn_not_applicable", "sort_order", "is_active"
)
VALUES (
    'AC', 'VRF', 'VRF IDU', 'VRFIDU/{type}/{grill}/{remote}/{tonnage}TR', NULL,
    'Nos.', 'Nos.', 'NONE', false, false, 81, true
)
ON CONFLICT ("category", "item_name") DO UPDATE SET
    "item_group" = EXCLUDED."item_group",
    "code_template" = EXCLUDED."code_template",
    "default_hsn" = EXCLUDED."default_hsn",
    "default_unit" = EXCLUDED."default_unit",
    "unit_options" = EXCLUDED."unit_options",
    "conversion_pairs" = EXCLUDED."conversion_pairs",
    "pending" = false,
    "hsn_not_applicable" = false,
    "sort_order" = EXCLUDED."sort_order",
    "is_active" = true,
    "updated_at" = now();
--> statement-breakpoint

INSERT INTO "item_template_fields" (
    "template_id", "field_key", "label", "kind", "is_required",
    "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order"
)
SELECT
    t."id", f."field_key", f."label", f."kind", f."is_required",
    f."options", f."min_value", f."min_exclusive", f."max_value", f."is_integer", f."suffix", f."list_column", f."visibility_rules", f."sort_order"
FROM "item_templates" t
CROSS JOIN (
    VALUES
        ('type', 'Type', 'select', true, 'Wall Mounted:WM; One Way Cassette:1WC; Two Way Cassette:2WC; Three Way Cassette:3WC; Four Way Cassette Compact:4WC-c; Four Way Cassette Standard:4WC-s; Ductable - Low:D-LS; Ductable - Medium:D-MS; Ductable - High:D-HS; Treated Fresh Air:TFA', NULL::numeric, false, NULL::numeric, false, NULL::varchar, 'type'::varchar, NULL::text, 1),
        ('grill', 'Grill', 'select', true, 'Grill:G; Without Grill:WG', NULL::numeric, false, NULL::numeric, false, NULL::varchar, NULL::varchar, NULL::text, 2),
        ('remote', 'Remote', 'select', true, 'Remote Cordless:RC; Remote Corded:R; Without Remote:WR', NULL::numeric, false, NULL::numeric, false, NULL::varchar, NULL::varchar, NULL::text, 3),
        ('tonnage', 'Tonnage (TR)', 'number', true, NULL::text, 0::numeric, true, NULL::numeric, false, 'TR'::varchar, NULL::varchar, NULL::text, 4)
) AS f("field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
WHERE t."category" = 'VRF' AND t."item_name" = 'VRF IDU'
ON CONFLICT ("template_id", "field_key") DO UPDATE SET
    "label" = EXCLUDED."label",
    "kind" = EXCLUDED."kind",
    "is_required" = EXCLUDED."is_required",
    "options" = EXCLUDED."options",
    "min_value" = EXCLUDED."min_value",
    "min_exclusive" = EXCLUDED."min_exclusive",
    "max_value" = EXCLUDED."max_value",
    "is_integer" = EXCLUDED."is_integer",
    "suffix" = EXCLUDED."suffix",
    "list_column" = EXCLUDED."list_column",
    "visibility_rules" = EXCLUDED."visibility_rules",
    "sort_order" = EXCLUDED."sort_order",
    "updated_at" = now();
--> statement-breakpoint

-- 3. AC Accessories -> LED Light
INSERT INTO "item_templates" (
    "item_group", "category", "item_name", "code_template", "default_hsn",
    "default_unit", "unit_options", "conversion_pairs", "pending", "hsn_not_applicable", "sort_order", "is_active"
)
VALUES (
    'AC', 'AC Accessories', 'LED Light', 'LED/{type}/{fixtureType}/{wattage}W', '9405',
    'Nos.', 'Nos.', 'NONE', false, false, 82, true
)
ON CONFLICT ("category", "item_name") DO UPDATE SET
    "item_group" = EXCLUDED."item_group",
    "code_template" = EXCLUDED."code_template",
    "default_hsn" = EXCLUDED."default_hsn",
    "default_unit" = EXCLUDED."default_unit",
    "unit_options" = EXCLUDED."unit_options",
    "conversion_pairs" = EXCLUDED."conversion_pairs",
    "pending" = false,
    "hsn_not_applicable" = false,
    "sort_order" = EXCLUDED."sort_order",
    "is_active" = true,
    "updated_at" = now();
--> statement-breakpoint

INSERT INTO "item_template_fields" (
    "template_id", "field_key", "label", "kind", "is_required",
    "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order"
)
SELECT
    t."id", f."field_key", f."label", f."kind", f."is_required",
    f."options", f."min_value", f."min_exclusive", f."max_value", f."is_integer", f."suffix", f."list_column", f."visibility_rules", f."sort_order"
FROM "item_templates" t
CROSS JOIN (
    VALUES
        ('type', 'Mounting Type', 'select', true, 'Recessed:R; Wall Mounted:WM', NULL::numeric, false, NULL::numeric, false, NULL::varchar, 'type'::varchar, NULL::text, 1),
        ('fixtureType', 'Fixture Type', 'select', true, 'Panel 2x2:P2x2', NULL::numeric, false, NULL::numeric, false, NULL::varchar, NULL::varchar, NULL::text, 2),
        ('wattage', 'Wattage (W)', 'number', true, NULL::text, 0::numeric, true, NULL::numeric, false, 'W'::varchar, NULL::varchar, NULL::text, 3)
) AS f("field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
WHERE t."category" = 'AC Accessories' AND t."item_name" = 'LED Light'
ON CONFLICT ("template_id", "field_key") DO UPDATE SET
    "label" = EXCLUDED."label",
    "kind" = EXCLUDED."kind",
    "is_required" = EXCLUDED."is_required",
    "options" = EXCLUDED."options",
    "min_value" = EXCLUDED."min_value",
    "min_exclusive" = EXCLUDED."min_exclusive",
    "max_value" = EXCLUDED."max_value",
    "is_integer" = EXCLUDED."is_integer",
    "suffix" = EXCLUDED."suffix",
    "list_column" = EXCLUDED."list_column",
    "visibility_rules" = EXCLUDED."visibility_rules",
    "sort_order" = EXCLUDED."sort_order",
    "updated_at" = now();
