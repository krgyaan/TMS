-- Idempotent seed of all Item Master catalog templates and fields into PostgreSQL
-- Ensures production databases receive the full catalog via migrations without hardcoded TS catalog files

INSERT INTO "item_templates" ("item_group", "category", "item_name", "code_template", "default_hsn", "default_hsn_by_field", "default_unit", "unit_options", "unit_options_by_field", "default_unit_by_field", "conversion_pairs", "conversion_pairs_by_field", "pending", "hsn_not_applicable", "sort_order", "is_active")
VALUES ('DC', 'Batteries', 'Ni-Cd Battery', 'NICD/{type}{discharge}/{capacity}', '85072000', NULL, NULL, NULL, NULL, NULL, NULL, NULL, false, false, 1, true)
ON CONFLICT ("category", "item_name") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'type', 'Type', 'select', true, 'KP; RGS; RGP', NULL, false, NULL, false, NULL, 'type', NULL, 1
FROM "item_templates" WHERE "category" = 'Batteries' AND "item_name" = 'Ni-Cd Battery'
ON CONFLICT ("template_id", "field_key") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'discharge', 'Discharge', 'select', true, 'L; M; H', NULL, false, NULL, false, NULL, NULL, NULL, 2
FROM "item_templates" WHERE "category" = 'Batteries' AND "item_name" = 'Ni-Cd Battery'
ON CONFLICT ("template_id", "field_key") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'capacity', 'Capacity', 'number', true, NULL, 0::numeric(20,6), true, NULL, false, 'Ah', NULL, NULL, 3
FROM "item_templates" WHERE "category" = 'Batteries' AND "item_name" = 'Ni-Cd Battery'
ON CONFLICT ("template_id", "field_key") DO NOTHING;

INSERT INTO "item_templates" ("item_group", "category", "item_name", "code_template", "default_hsn", "default_hsn_by_field", "default_unit", "unit_options", "unit_options_by_field", "default_unit_by_field", "conversion_pairs", "conversion_pairs_by_field", "pending", "hsn_not_applicable", "sort_order", "is_active")
VALUES ('DC', 'Batteries', 'VRLA Battery', 'VRLA/{type}/{voltage}/{capacity}', '85072000', NULL, NULL, NULL, NULL, NULL, NULL, NULL, false, false, 2, true)
ON CONFLICT ("category", "item_name") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'type', 'Type', 'select', true, 'AGM; SMF; TGel:TGEL; OPZs', NULL, false, NULL, false, NULL, 'type', NULL, 1
FROM "item_templates" WHERE "category" = 'Batteries' AND "item_name" = 'VRLA Battery'
ON CONFLICT ("template_id", "field_key") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'voltage', 'Voltage', 'select', true, '2V; 12V', NULL, false, NULL, false, NULL, NULL, NULL, 2
FROM "item_templates" WHERE "category" = 'Batteries' AND "item_name" = 'VRLA Battery'
ON CONFLICT ("template_id", "field_key") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'capacity', 'Capacity', 'number', true, NULL, 0::numeric(20,6), true, NULL, false, 'Ah', NULL, NULL, 3
FROM "item_templates" WHERE "category" = 'Batteries' AND "item_name" = 'VRLA Battery'
ON CONFLICT ("template_id", "field_key") DO NOTHING;

INSERT INTO "item_templates" ("item_group", "category", "item_name", "code_template", "default_hsn", "default_hsn_by_field", "default_unit", "unit_options", "unit_options_by_field", "default_unit_by_field", "conversion_pairs", "conversion_pairs_by_field", "pending", "hsn_not_applicable", "sort_order", "is_active")
VALUES ('DC', 'Batteries', 'Flooded Lead-Acid (FLA) Battery', 'FLA/{type}/{capacity}', '85072000', NULL, NULL, NULL, NULL, NULL, NULL, NULL, false, false, 3, true)
ON CONFLICT ("category", "item_name") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'type', 'Type', 'select', true, 'LMLA; OPZs:OPZs; Plante:PLANTE', NULL, false, NULL, false, NULL, 'type', NULL, 1
FROM "item_templates" WHERE "category" = 'Batteries' AND "item_name" = 'Flooded Lead-Acid (FLA) Battery'
ON CONFLICT ("template_id", "field_key") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'capacity', 'Capacity', 'number', true, NULL, 0::numeric(20,6), true, NULL, false, 'Ah', NULL, NULL, 2
FROM "item_templates" WHERE "category" = 'Batteries' AND "item_name" = 'Flooded Lead-Acid (FLA) Battery'
ON CONFLICT ("template_id", "field_key") DO NOTHING;

INSERT INTO "item_templates" ("item_group", "category", "item_name", "code_template", "default_hsn", "default_hsn_by_field", "default_unit", "unit_options", "unit_options_by_field", "default_unit_by_field", "conversion_pairs", "conversion_pairs_by_field", "pending", "hsn_not_applicable", "sort_order", "is_active")
VALUES ('DC', 'Battery Accessories', 'ICC', 'ICC/{insulation}/{mRating}/{coating}', '85079090', NULL, NULL, NULL, NULL, NULL, NULL, NULL, false, false, 4, true)
ON CONFLICT ("category", "item_name") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'mRating', 'M Rating (Hole Diameter)', 'select', true, 'M10; M20', NULL, false, NULL, false, NULL, NULL, NULL, 1
FROM "item_templates" WHERE "category" = 'Battery Accessories' AND "item_name" = 'ICC'
ON CONFLICT ("template_id", "field_key") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'insulation', 'Insulation', 'select', true, 'Insulated:I; Non-Insulated:NI', NULL, false, NULL, false, NULL, NULL, NULL, 2
FROM "item_templates" WHERE "category" = 'Battery Accessories' AND "item_name" = 'ICC'
ON CONFLICT ("template_id", "field_key") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'coating', 'Coating', 'select', true, 'Nickel-Coated:NC; Tin-Coated:TC', NULL, false, NULL, false, NULL, NULL, NULL, 3
FROM "item_templates" WHERE "category" = 'Battery Accessories' AND "item_name" = 'ICC'
ON CONFLICT ("template_id", "field_key") DO NOTHING;

INSERT INTO "item_templates" ("item_group", "category", "item_name", "code_template", "default_hsn", "default_hsn_by_field", "default_unit", "unit_options", "unit_options_by_field", "default_unit_by_field", "conversion_pairs", "conversion_pairs_by_field", "pending", "hsn_not_applicable", "sort_order", "is_active")
VALUES ('DC', 'Battery Accessories', 'IPP', 'IPP/P{numberOfPoles}/{mRating}/{insulation}/{coating}', '85079090', NULL, NULL, NULL, NULL, NULL, NULL, NULL, false, false, 5, true)
ON CONFLICT ("category", "item_name") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'numberOfPoles', 'Number of Poles', 'number', true, NULL, 1::numeric(20,6), false, 6::numeric(20,6), true, NULL, NULL, NULL, 1
FROM "item_templates" WHERE "category" = 'Battery Accessories' AND "item_name" = 'IPP'
ON CONFLICT ("template_id", "field_key") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'mRating', 'M Rating', 'select', true, 'M10; M20', NULL, false, NULL, false, NULL, NULL, NULL, 2
FROM "item_templates" WHERE "category" = 'Battery Accessories' AND "item_name" = 'IPP'
ON CONFLICT ("template_id", "field_key") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'insulation', 'Insulation', 'select', true, 'Insulated:I; Non-Insulated:NI', NULL, false, NULL, false, NULL, NULL, NULL, 3
FROM "item_templates" WHERE "category" = 'Battery Accessories' AND "item_name" = 'IPP'
ON CONFLICT ("template_id", "field_key") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'coating', 'Coating', 'select', true, 'Nickel-Coated:NC; Tin-Coated:TC', NULL, false, NULL, false, NULL, NULL, NULL, 4
FROM "item_templates" WHERE "category" = 'Battery Accessories' AND "item_name" = 'IPP'
ON CONFLICT ("template_id", "field_key") DO NOTHING;

INSERT INTO "item_templates" ("item_group", "category", "item_name", "code_template", "default_hsn", "default_hsn_by_field", "default_unit", "unit_options", "unit_options_by_field", "default_unit_by_field", "conversion_pairs", "conversion_pairs_by_field", "pending", "hsn_not_applicable", "sort_order", "is_active")
VALUES ('DC', 'Battery Accessories', 'Vent Plug', 'Vent/{type}/{mRating}', '85079090', NULL, NULL, NULL, NULL, NULL, NULL, NULL, false, false, 6, true)
ON CONFLICT ("category", "item_name") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'mRating', 'M Rating', 'select', true, 'M10; M20', NULL, false, NULL, false, NULL, NULL, NULL, 1
FROM "item_templates" WHERE "category" = 'Battery Accessories' AND "item_name" = 'Vent Plug'
ON CONFLICT ("template_id", "field_key") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'type', 'Type', 'select', true, 'Flip-Flop:FF; Vented:V', NULL, false, NULL, false, NULL, 'type', NULL, 2
FROM "item_templates" WHERE "category" = 'Battery Accessories' AND "item_name" = 'Vent Plug'
ON CONFLICT ("template_id", "field_key") DO NOTHING;

INSERT INTO "item_templates" ("item_group", "category", "item_name", "code_template", "default_hsn", "default_hsn_by_field", "default_unit", "unit_options", "unit_options_by_field", "default_unit_by_field", "conversion_pairs", "conversion_pairs_by_field", "pending", "hsn_not_applicable", "sort_order", "is_active")
VALUES ('DC', 'Battery Accessories', 'Electrolyte', 'Electrolyte/{type}', '28070010', NULL, 'Litre', 'Litre', NULL, NULL, 'Litre->Can', NULL, false, false, 7, true)
ON CONFLICT ("category", "item_name") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'type', 'Type / Material', 'select', true, 'H2SO4:H2SO4; KOH:KOH; DM Water:DM', NULL, false, NULL, false, NULL, 'type', NULL, 1
FROM "item_templates" WHERE "category" = 'Battery Accessories' AND "item_name" = 'Electrolyte'
ON CONFLICT ("template_id", "field_key") DO NOTHING;

INSERT INTO "item_templates" ("item_group", "category", "item_name", "code_template", "default_hsn", "default_hsn_by_field", "default_unit", "unit_options", "unit_options_by_field", "default_unit_by_field", "conversion_pairs", "conversion_pairs_by_field", "pending", "hsn_not_applicable", "sort_order", "is_active")
VALUES ('DC', 'Battery Accessories', 'Shrouds', 'Shrouds/{type}/{numberOfPoles}', '85079090', NULL, NULL, NULL, NULL, NULL, NULL, NULL, false, false, 8, true)
ON CONFLICT ("category", "item_name") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'type', 'Type', 'select', true, 'Linear:L; Horizontal:H', NULL, false, NULL, false, NULL, 'type', NULL, 1
FROM "item_templates" WHERE "category" = 'Battery Accessories' AND "item_name" = 'Shrouds'
ON CONFLICT ("template_id", "field_key") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'numberOfPoles', 'Number of Poles', 'number', true, NULL, 1::numeric(20,6), false, 6::numeric(20,6), true, NULL, NULL, 'showWhen: type=Linear', 2
FROM "item_templates" WHERE "category" = 'Battery Accessories' AND "item_name" = 'Shrouds'
ON CONFLICT ("template_id", "field_key") DO NOTHING;

INSERT INTO "item_templates" ("item_group", "category", "item_name", "code_template", "default_hsn", "default_hsn_by_field", "default_unit", "unit_options", "unit_options_by_field", "default_unit_by_field", "conversion_pairs", "conversion_pairs_by_field", "pending", "hsn_not_applicable", "sort_order", "is_active")
VALUES ('DC', 'Battery Accessories', 'Cell Lifter', 'CellLifter/{type}', '82055990', NULL, NULL, NULL, NULL, NULL, NULL, NULL, false, false, 9, true)
ON CONFLICT ("category", "item_name") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'type', 'Type', 'select', true, 'Non-Insulated:NI; Insulated:I', NULL, false, NULL, false, NULL, 'type', NULL, 1
FROM "item_templates" WHERE "category" = 'Battery Accessories' AND "item_name" = 'Cell Lifter'
ON CONFLICT ("template_id", "field_key") DO NOTHING;

INSERT INTO "item_templates" ("item_group", "category", "item_name", "code_template", "default_hsn", "default_hsn_by_field", "default_unit", "unit_options", "unit_options_by_field", "default_unit_by_field", "conversion_pairs", "conversion_pairs_by_field", "pending", "hsn_not_applicable", "sort_order", "is_active")
VALUES ('DC', 'Battery Accessories', 'Battery Stand', 'BStand/{material}/S{steps}/T{tiers}/{colourCode}', '73269099', NULL, NULL, NULL, NULL, NULL, NULL, NULL, false, false, 10, true)
ON CONFLICT ("category", "item_name") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'material', 'Material', 'select', true, 'MS; FR', NULL, false, NULL, false, NULL, NULL, NULL, 1
FROM "item_templates" WHERE "category" = 'Battery Accessories' AND "item_name" = 'Battery Stand'
ON CONFLICT ("template_id", "field_key") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'steps', 'Number of Steps', 'number', true, NULL, 1::numeric(20,6), false, NULL, true, NULL, NULL, NULL, 2
FROM "item_templates" WHERE "category" = 'Battery Accessories' AND "item_name" = 'Battery Stand'
ON CONFLICT ("template_id", "field_key") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'tiers', 'Number of Tiers', 'number', true, NULL, 1::numeric(20,6), false, NULL, true, NULL, NULL, NULL, 3
FROM "item_templates" WHERE "category" = 'Battery Accessories' AND "item_name" = 'Battery Stand'
ON CONFLICT ("template_id", "field_key") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'colourCode', 'Colour Code', 'text', true, NULL, NULL, false, NULL, false, NULL, NULL, NULL, 4
FROM "item_templates" WHERE "category" = 'Battery Accessories' AND "item_name" = 'Battery Stand'
ON CONFLICT ("template_id", "field_key") DO NOTHING;

INSERT INTO "item_templates" ("item_group", "category", "item_name", "code_template", "default_hsn", "default_hsn_by_field", "default_unit", "unit_options", "unit_options_by_field", "default_unit_by_field", "conversion_pairs", "conversion_pairs_by_field", "pending", "hsn_not_applicable", "sort_order", "is_active")
VALUES ('DC', 'Battery Accessories', 'Battery Terminal Box', 'BTerminal/P{numberOfPoles}/{mRating}', '85369090', NULL, NULL, NULL, NULL, NULL, NULL, NULL, false, false, 11, true)
ON CONFLICT ("category", "item_name") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'numberOfPoles', 'Number of Poles', 'number', true, NULL, 1::numeric(20,6), false, 6::numeric(20,6), true, NULL, NULL, NULL, 1
FROM "item_templates" WHERE "category" = 'Battery Accessories' AND "item_name" = 'Battery Terminal Box'
ON CONFLICT ("template_id", "field_key") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'mRating', 'M Rating (Lug Hole Diameter)', 'select', true, 'M10; M20', NULL, false, NULL, false, NULL, NULL, NULL, 2
FROM "item_templates" WHERE "category" = 'Battery Accessories' AND "item_name" = 'Battery Terminal Box'
ON CONFLICT ("template_id", "field_key") DO NOTHING;

INSERT INTO "item_templates" ("item_group", "category", "item_name", "code_template", "default_hsn", "default_hsn_by_field", "default_unit", "unit_options", "unit_options_by_field", "default_unit_by_field", "conversion_pairs", "conversion_pairs_by_field", "pending", "hsn_not_applicable", "sort_order", "is_active")
VALUES ('DC', 'Battery Accessories', 'Eye Wash Bottle', 'EyeWashBottle', '39269099', NULL, NULL, NULL, NULL, NULL, NULL, NULL, false, false, 12, true)
ON CONFLICT ("category", "item_name") DO NOTHING;

INSERT INTO "item_templates" ("item_group", "category", "item_name", "code_template", "default_hsn", "default_hsn_by_field", "default_unit", "unit_options", "unit_options_by_field", "default_unit_by_field", "conversion_pairs", "conversion_pairs_by_field", "pending", "hsn_not_applicable", "sort_order", "is_active")
VALUES ('DC', 'Battery Accessories', 'Eye Wash Station', 'EyeWashStation', '84248990', NULL, NULL, NULL, NULL, NULL, NULL, NULL, false, false, 13, true)
ON CONFLICT ("category", "item_name") DO NOTHING;

INSERT INTO "item_templates" ("item_group", "category", "item_name", "code_template", "default_hsn", "default_hsn_by_field", "default_unit", "unit_options", "unit_options_by_field", "default_unit_by_field", "conversion_pairs", "conversion_pairs_by_field", "pending", "hsn_not_applicable", "sort_order", "is_active")
VALUES ('DC', 'Battery Accessories', 'Goggles', 'Goggles', '90049090', NULL, NULL, NULL, NULL, NULL, NULL, NULL, false, false, 14, true)
ON CONFLICT ("category", "item_name") DO NOTHING;

INSERT INTO "item_templates" ("item_group", "category", "item_name", "code_template", "default_hsn", "default_hsn_by_field", "default_unit", "unit_options", "unit_options_by_field", "default_unit_by_field", "conversion_pairs", "conversion_pairs_by_field", "pending", "hsn_not_applicable", "sort_order", "is_active")
VALUES ('DC', 'Battery Accessories', 'Gloves', 'Gloves', '40151900', NULL, 'Pair', NULL, NULL, NULL, NULL, NULL, false, false, 15, true)
ON CONFLICT ("category", "item_name") DO NOTHING;

INSERT INTO "item_templates" ("item_group", "category", "item_name", "code_template", "default_hsn", "default_hsn_by_field", "default_unit", "unit_options", "unit_options_by_field", "default_unit_by_field", "conversion_pairs", "conversion_pairs_by_field", "pending", "hsn_not_applicable", "sort_order", "is_active")
VALUES ('DC', 'Battery Accessories', 'Apron', 'Apron', '40159000', NULL, NULL, NULL, NULL, NULL, NULL, NULL, false, false, 16, true)
ON CONFLICT ("category", "item_name") DO NOTHING;

INSERT INTO "item_templates" ("item_group", "category", "item_name", "code_template", "default_hsn", "default_hsn_by_field", "default_unit", "unit_options", "unit_options_by_field", "default_unit_by_field", "conversion_pairs", "conversion_pairs_by_field", "pending", "hsn_not_applicable", "sort_order", "is_active")
VALUES ('DC', 'Battery Accessories', 'Shoes', 'Shoes', '64034000', NULL, 'Pair', NULL, NULL, NULL, NULL, NULL, false, false, 17, true)
ON CONFLICT ("category", "item_name") DO NOTHING;

INSERT INTO "item_templates" ("item_group", "category", "item_name", "code_template", "default_hsn", "default_hsn_by_field", "default_unit", "unit_options", "unit_options_by_field", "default_unit_by_field", "conversion_pairs", "conversion_pairs_by_field", "pending", "hsn_not_applicable", "sort_order", "is_active")
VALUES ('DC', 'Battery Accessories', 'Rubber Boots', 'RubberBoots', '64019290', NULL, 'Pair', NULL, NULL, NULL, NULL, NULL, false, false, 18, true)
ON CONFLICT ("category", "item_name") DO NOTHING;

INSERT INTO "item_templates" ("item_group", "category", "item_name", "code_template", "default_hsn", "default_hsn_by_field", "default_unit", "unit_options", "unit_options_by_field", "default_unit_by_field", "conversion_pairs", "conversion_pairs_by_field", "pending", "hsn_not_applicable", "sort_order", "is_active")
VALUES ('DC', 'Battery Accessories', 'Helmet', 'Helmet', '65061010', NULL, 'Nos.', NULL, NULL, NULL, NULL, NULL, false, false, 19, true)
ON CONFLICT ("category", "item_name") DO NOTHING;

INSERT INTO "item_templates" ("item_group", "category", "item_name", "code_template", "default_hsn", "default_hsn_by_field", "default_unit", "unit_options", "unit_options_by_field", "default_unit_by_field", "conversion_pairs", "conversion_pairs_by_field", "pending", "hsn_not_applicable", "sort_order", "is_active")
VALUES ('DC', 'Battery Accessories', 'Boric Acid', 'BoricAcid', '28100020', NULL, 'Kg', NULL, NULL, NULL, NULL, NULL, false, false, 20, true)
ON CONFLICT ("category", "item_name") DO NOTHING;

INSERT INTO "item_templates" ("item_group", "category", "item_name", "code_template", "default_hsn", "default_hsn_by_field", "default_unit", "unit_options", "unit_options_by_field", "default_unit_by_field", "conversion_pairs", "conversion_pairs_by_field", "pending", "hsn_not_applicable", "sort_order", "is_active")
VALUES ('DC', 'Battery Accessories', 'Petroleum Jelly', 'PJelly', '27121090', NULL, 'Kg', NULL, NULL, NULL, NULL, NULL, false, false, 21, true)
ON CONFLICT ("category", "item_name") DO NOTHING;

INSERT INTO "item_templates" ("item_group", "category", "item_name", "code_template", "default_hsn", "default_hsn_by_field", "default_unit", "unit_options", "unit_options_by_field", "default_unit_by_field", "conversion_pairs", "conversion_pairs_by_field", "pending", "hsn_not_applicable", "sort_order", "is_active")
VALUES ('DC', 'Battery Accessories', 'Shroud Bristles', 'ShroudBristles', '96035000', NULL, NULL, NULL, NULL, NULL, NULL, NULL, false, false, 22, true)
ON CONFLICT ("category", "item_name") DO NOTHING;

INSERT INTO "item_templates" ("item_group", "category", "item_name", "code_template", "default_hsn", "default_hsn_by_field", "default_unit", "unit_options", "unit_options_by_field", "default_unit_by_field", "conversion_pairs", "conversion_pairs_by_field", "pending", "hsn_not_applicable", "sort_order", "is_active")
VALUES ('DC', 'Battery Accessories', 'PP Sheet', 'PPSheet/{thickness}/{dimensions}', '39202090', NULL, 'Sq. Mtr.', NULL, NULL, NULL, NULL, NULL, false, false, 23, true)
ON CONFLICT ("category", "item_name") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'thickness', 'Thickness', 'text', true, NULL, NULL, false, NULL, false, NULL, NULL, NULL, 1
FROM "item_templates" WHERE "category" = 'Battery Accessories' AND "item_name" = 'PP Sheet'
ON CONFLICT ("template_id", "field_key") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'dimensions', 'Dimensions', 'text', true, NULL, NULL, false, NULL, false, NULL, NULL, NULL, 2
FROM "item_templates" WHERE "category" = 'Battery Accessories' AND "item_name" = 'PP Sheet'
ON CONFLICT ("template_id", "field_key") DO NOTHING;

INSERT INTO "item_templates" ("item_group", "category", "item_name", "code_template", "default_hsn", "default_hsn_by_field", "default_unit", "unit_options", "unit_options_by_field", "default_unit_by_field", "conversion_pairs", "conversion_pairs_by_field", "pending", "hsn_not_applicable", "sort_order", "is_active")
VALUES ('DC', 'Testing & Measuring Instruments', 'Multimeter', 'MultiM/{measurementType}/{voltageRange}/{currentRange}', '90303100', NULL, NULL, NULL, NULL, NULL, NULL, NULL, false, false, 24, true)
ON CONFLICT ("category", "item_name") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'measurementType', 'Measurement Type', 'select', true, 'AC; DC; AC-DC', NULL, false, NULL, false, NULL, 'type', NULL, 1
FROM "item_templates" WHERE "category" = 'Testing & Measuring Instruments' AND "item_name" = 'Multimeter'
ON CONFLICT ("template_id", "field_key") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'voltageRange', 'Voltage Range (V)', 'number', true, NULL, 1::numeric(20,6), false, 2000::numeric(20,6), true, NULL, NULL, NULL, 2
FROM "item_templates" WHERE "category" = 'Testing & Measuring Instruments' AND "item_name" = 'Multimeter'
ON CONFLICT ("template_id", "field_key") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'currentRange', 'Current Range (A)', 'number', true, NULL, 1::numeric(20,6), false, 2000::numeric(20,6), true, NULL, NULL, NULL, 3
FROM "item_templates" WHERE "category" = 'Testing & Measuring Instruments' AND "item_name" = 'Multimeter'
ON CONFLICT ("template_id", "field_key") DO NOTHING;

INSERT INTO "item_templates" ("item_group", "category", "item_name", "code_template", "default_hsn", "default_hsn_by_field", "default_unit", "unit_options", "unit_options_by_field", "default_unit_by_field", "conversion_pairs", "conversion_pairs_by_field", "pending", "hsn_not_applicable", "sort_order", "is_active")
VALUES ('DC', 'Testing & Measuring Instruments', 'Clamp Meter', 'ClampM/{measurementType}/{voltageRange}/{currentRange}', '90303100', NULL, NULL, NULL, NULL, NULL, NULL, NULL, false, false, 25, true)
ON CONFLICT ("category", "item_name") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'measurementType', 'Measurement Type', 'select', true, 'AC; DC; AC-DC', NULL, false, NULL, false, NULL, 'type', NULL, 1
FROM "item_templates" WHERE "category" = 'Testing & Measuring Instruments' AND "item_name" = 'Clamp Meter'
ON CONFLICT ("template_id", "field_key") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'voltageRange', 'Voltage Range (V)', 'number', true, NULL, 1::numeric(20,6), false, 2000::numeric(20,6), true, NULL, NULL, NULL, 2
FROM "item_templates" WHERE "category" = 'Testing & Measuring Instruments' AND "item_name" = 'Clamp Meter'
ON CONFLICT ("template_id", "field_key") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'currentRange', 'Current Range (A)', 'number', true, NULL, 1::numeric(20,6), false, 2000::numeric(20,6), true, NULL, NULL, NULL, 3
FROM "item_templates" WHERE "category" = 'Testing & Measuring Instruments' AND "item_name" = 'Clamp Meter'
ON CONFLICT ("template_id", "field_key") DO NOTHING;

INSERT INTO "item_templates" ("item_group", "category", "item_name", "code_template", "default_hsn", "default_hsn_by_field", "default_unit", "unit_options", "unit_options_by_field", "default_unit_by_field", "conversion_pairs", "conversion_pairs_by_field", "pending", "hsn_not_applicable", "sort_order", "is_active")
VALUES ('DC', 'Testing & Measuring Instruments', 'Torque Wrench', 'TorqueWrench/{torqueRange}', '82041100', NULL, NULL, NULL, NULL, NULL, NULL, NULL, false, false, 26, true)
ON CONFLICT ("category", "item_name") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'torqueRange', 'Torque Range (Nm)', 'text', true, NULL, NULL, false, NULL, false, NULL, NULL, NULL, 1
FROM "item_templates" WHERE "category" = 'Testing & Measuring Instruments' AND "item_name" = 'Torque Wrench'
ON CONFLICT ("template_id", "field_key") DO NOTHING;

INSERT INTO "item_templates" ("item_group", "category", "item_name", "code_template", "default_hsn", "default_hsn_by_field", "default_unit", "unit_options", "unit_options_by_field", "default_unit_by_field", "conversion_pairs", "conversion_pairs_by_field", "pending", "hsn_not_applicable", "sort_order", "is_active")
VALUES ('DC', 'Testing & Measuring Instruments', 'Thermometer', 'Thermometer', '90251990', NULL, NULL, NULL, NULL, NULL, NULL, NULL, false, false, 27, true)
ON CONFLICT ("category", "item_name") DO NOTHING;

INSERT INTO "item_templates" ("item_group", "category", "item_name", "code_template", "default_hsn", "default_hsn_by_field", "default_unit", "unit_options", "unit_options_by_field", "default_unit_by_field", "conversion_pairs", "conversion_pairs_by_field", "pending", "hsn_not_applicable", "sort_order", "is_active")
VALUES ('DC', 'Testing & Measuring Instruments', 'Thermometer Stand', 'ThermometerStand', '73269099', NULL, NULL, NULL, NULL, NULL, NULL, NULL, false, false, 28, true)
ON CONFLICT ("category", "item_name") DO NOTHING;

INSERT INTO "item_templates" ("item_group", "category", "item_name", "code_template", "default_hsn", "default_hsn_by_field", "default_unit", "unit_options", "unit_options_by_field", "default_unit_by_field", "conversion_pairs", "conversion_pairs_by_field", "pending", "hsn_not_applicable", "sort_order", "is_active")
VALUES ('DC', 'Testing & Measuring Instruments', 'Temperature Gun', 'TemperatureGun', '90251990', NULL, NULL, NULL, NULL, NULL, NULL, NULL, false, false, 29, true)
ON CONFLICT ("category", "item_name") DO NOTHING;

INSERT INTO "item_templates" ("item_group", "category", "item_name", "code_template", "default_hsn", "default_hsn_by_field", "default_unit", "unit_options", "unit_options_by_field", "default_unit_by_field", "conversion_pairs", "conversion_pairs_by_field", "pending", "hsn_not_applicable", "sort_order", "is_active")
VALUES ('DC', 'Testing & Measuring Instruments', 'Hydrometer', 'Hydrometer', '90258090', NULL, NULL, NULL, NULL, NULL, NULL, NULL, false, false, 30, true)
ON CONFLICT ("category", "item_name") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'measurementRange', 'Measurement Range', 'text', true, NULL, NULL, false, NULL, false, NULL, NULL, NULL, 1
FROM "item_templates" WHERE "category" = 'Testing & Measuring Instruments' AND "item_name" = 'Hydrometer'
ON CONFLICT ("template_id", "field_key") DO NOTHING;

INSERT INTO "item_templates" ("item_group", "category", "item_name", "code_template", "default_hsn", "default_hsn_by_field", "default_unit", "unit_options", "unit_options_by_field", "default_unit_by_field", "conversion_pairs", "conversion_pairs_by_field", "pending", "hsn_not_applicable", "sort_order", "is_active")
VALUES ('DC', 'Testing & Measuring Instruments', 'Hydrometer Stand', 'HydrometerStand', '90279090', NULL, NULL, NULL, NULL, NULL, NULL, NULL, false, false, 31, true)
ON CONFLICT ("category", "item_name") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'specification', 'Specification', 'text', true, NULL, NULL, false, NULL, false, NULL, NULL, NULL, 1
FROM "item_templates" WHERE "category" = 'Testing & Measuring Instruments' AND "item_name" = 'Hydrometer Stand'
ON CONFLICT ("template_id", "field_key") DO NOTHING;

INSERT INTO "item_templates" ("item_group", "category", "item_name", "code_template", "default_hsn", "default_hsn_by_field", "default_unit", "unit_options", "unit_options_by_field", "default_unit_by_field", "conversion_pairs", "conversion_pairs_by_field", "pending", "hsn_not_applicable", "sort_order", "is_active")
VALUES ('DC', 'Testing & Measuring Instruments', 'Earth Fault Locator', 'EarthFaultLocator', '90303390', NULL, NULL, NULL, NULL, NULL, NULL, NULL, false, false, 32, true)
ON CONFLICT ("category", "item_name") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'measurementRange', 'Measurement / Detection Range', 'text', true, NULL, NULL, false, NULL, false, NULL, NULL, NULL, 1
FROM "item_templates" WHERE "category" = 'Testing & Measuring Instruments' AND "item_name" = 'Earth Fault Locator'
ON CONFLICT ("template_id", "field_key") DO NOTHING;

INSERT INTO "item_templates" ("item_group", "category", "item_name", "code_template", "default_hsn", "default_hsn_by_field", "default_unit", "unit_options", "unit_options_by_field", "default_unit_by_field", "conversion_pairs", "conversion_pairs_by_field", "pending", "hsn_not_applicable", "sort_order", "is_active")
VALUES ('DC', 'Testing & Measuring Instruments', 'Impedance Tester', 'ImpedanceTester', '90303390', NULL, NULL, NULL, NULL, NULL, NULL, NULL, false, false, 33, true)
ON CONFLICT ("category", "item_name") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'measurementRange', 'Measurement Range', 'text', true, NULL, NULL, false, NULL, false, NULL, NULL, NULL, 1
FROM "item_templates" WHERE "category" = 'Testing & Measuring Instruments' AND "item_name" = 'Impedance Tester'
ON CONFLICT ("template_id", "field_key") DO NOTHING;

INSERT INTO "item_templates" ("item_group", "category", "item_name", "code_template", "default_hsn", "default_hsn_by_field", "default_unit", "unit_options", "unit_options_by_field", "default_unit_by_field", "conversion_pairs", "conversion_pairs_by_field", "pending", "hsn_not_applicable", "sort_order", "is_active")
VALUES ('DC', 'Testing & Measuring Instruments', 'Impact Wrench', 'ImpactWrench', '82041100', NULL, 'Nos.', 'Nos.', NULL, NULL, 'NONE', NULL, false, false, 34, true)
ON CONFLICT ("category", "item_name") DO NOTHING;

INSERT INTO "item_templates" ("item_group", "category", "item_name", "code_template", "default_hsn", "default_hsn_by_field", "default_unit", "unit_options", "unit_options_by_field", "default_unit_by_field", "conversion_pairs", "conversion_pairs_by_field", "pending", "hsn_not_applicable", "sort_order", "is_active")
VALUES ('DC', 'Testing & Measuring Instruments', 'Impact Socket Wrench', 'ImpactSocketWrench/{size}', '82041100', NULL, 'Nos.', 'Nos.', NULL, NULL, 'NONE', NULL, false, false, 35, true)
ON CONFLICT ("category", "item_name") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'size', 'Size of Socket (mm)', 'number', true, NULL, 0::numeric(20,6), false, 30::numeric(20,6), false, NULL, NULL, NULL, 1
FROM "item_templates" WHERE "category" = 'Testing & Measuring Instruments' AND "item_name" = 'Impact Socket Wrench'
ON CONFLICT ("template_id", "field_key") DO NOTHING;

INSERT INTO "item_templates" ("item_group", "category", "item_name", "code_template", "default_hsn", "default_hsn_by_field", "default_unit", "unit_options", "unit_options_by_field", "default_unit_by_field", "conversion_pairs", "conversion_pairs_by_field", "pending", "hsn_not_applicable", "sort_order", "is_active")
VALUES ('DC', 'Hardware & Fasteners', 'Washer', 'Washer/{type}/{material}/{mRating}', '73182200', NULL, NULL, NULL, NULL, NULL, NULL, NULL, false, false, 36, true)
ON CONFLICT ("category", "item_name") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'type', 'Type', 'select', true, 'Plain:P; Spring:S; Belleville:B', NULL, false, NULL, false, NULL, 'type', NULL, 1
FROM "item_templates" WHERE "category" = 'Hardware & Fasteners' AND "item_name" = 'Washer'
ON CONFLICT ("template_id", "field_key") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'material', 'Material', 'select', true, 'SS; GI', NULL, false, NULL, false, NULL, NULL, NULL, 2
FROM "item_templates" WHERE "category" = 'Hardware & Fasteners' AND "item_name" = 'Washer'
ON CONFLICT ("template_id", "field_key") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'mRating', 'M Rating', 'select', true, 'M6; M8; M10; M12; M20', NULL, false, NULL, false, NULL, NULL, NULL, 3
FROM "item_templates" WHERE "category" = 'Hardware & Fasteners' AND "item_name" = 'Washer'
ON CONFLICT ("template_id", "field_key") DO NOTHING;

INSERT INTO "item_templates" ("item_group", "category", "item_name", "code_template", "default_hsn", "default_hsn_by_field", "default_unit", "unit_options", "unit_options_by_field", "default_unit_by_field", "conversion_pairs", "conversion_pairs_by_field", "pending", "hsn_not_applicable", "sort_order", "is_active")
VALUES ('DC', 'Hardware & Fasteners', 'Bolt', 'Bolt/{material}/{mRating}/{length}', '73181500', NULL, NULL, NULL, NULL, NULL, NULL, NULL, false, false, 37, true)
ON CONFLICT ("category", "item_name") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'material', 'Material', 'select', true, 'SS; GI', NULL, false, NULL, false, NULL, NULL, NULL, 1
FROM "item_templates" WHERE "category" = 'Hardware & Fasteners' AND "item_name" = 'Bolt'
ON CONFLICT ("template_id", "field_key") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'mRating', 'M Rating', 'select', true, 'M6; M8; M10; M12; M20', NULL, false, NULL, false, NULL, NULL, NULL, 2
FROM "item_templates" WHERE "category" = 'Hardware & Fasteners' AND "item_name" = 'Bolt'
ON CONFLICT ("template_id", "field_key") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'length', 'Length (mm)', 'number', true, NULL, 0::numeric(20,6), true, NULL, false, NULL, NULL, NULL, 3
FROM "item_templates" WHERE "category" = 'Hardware & Fasteners' AND "item_name" = 'Bolt'
ON CONFLICT ("template_id", "field_key") DO NOTHING;

INSERT INTO "item_templates" ("item_group", "category", "item_name", "code_template", "default_hsn", "default_hsn_by_field", "default_unit", "unit_options", "unit_options_by_field", "default_unit_by_field", "conversion_pairs", "conversion_pairs_by_field", "pending", "hsn_not_applicable", "sort_order", "is_active")
VALUES ('DC', 'Hardware & Fasteners', 'Nut', 'Nut/{material}/{mRating}', '73181600', NULL, NULL, NULL, NULL, NULL, NULL, NULL, false, false, 38, true)
ON CONFLICT ("category", "item_name") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'material', 'Material', 'select', true, 'SS; GI', NULL, false, NULL, false, NULL, NULL, NULL, 1
FROM "item_templates" WHERE "category" = 'Hardware & Fasteners' AND "item_name" = 'Nut'
ON CONFLICT ("template_id", "field_key") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'mRating', 'M Rating', 'select', true, 'M6; M8; M10; M12; M20', NULL, false, NULL, false, NULL, NULL, NULL, 2
FROM "item_templates" WHERE "category" = 'Hardware & Fasteners' AND "item_name" = 'Nut'
ON CONFLICT ("template_id", "field_key") DO NOTHING;

INSERT INTO "item_templates" ("item_group", "category", "item_name", "code_template", "default_hsn", "default_hsn_by_field", "default_unit", "unit_options", "unit_options_by_field", "default_unit_by_field", "conversion_pairs", "conversion_pairs_by_field", "pending", "hsn_not_applicable", "sort_order", "is_active")
VALUES ('DC', 'Battery Chargers', 'Battery Charger', '{chargerType}/{technology}/{regulationType}/{voltage}V/{current}A/{pulse}/{moduleType}', '85044030', NULL, NULL, NULL, NULL, NULL, NULL, NULL, false, false, 39, true)
ON CONFLICT ("category", "item_name") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'chargerType', 'Charger Type', 'select', true, 'FCBC; FC; BC; GC', NULL, false, NULL, false, NULL, 'type', NULL, 1
FROM "item_templates" WHERE "category" = 'Battery Chargers' AND "item_name" = 'Battery Charger'
ON CONFLICT ("template_id", "field_key") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'technology', 'Technology', 'select', true, 'SCR; IGBT; SMPS', NULL, false, NULL, false, NULL, NULL, NULL, 2
FROM "item_templates" WHERE "category" = 'Battery Chargers' AND "item_name" = 'Battery Charger'
ON CONFLICT ("template_id", "field_key") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'regulationType', 'Regulation Type', 'select', true, 'CC; CV', NULL, false, NULL, false, NULL, NULL, NULL, 3
FROM "item_templates" WHERE "category" = 'Battery Chargers' AND "item_name" = 'Battery Charger'
ON CONFLICT ("template_id", "field_key") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'voltage', 'Voltage (V)', 'select', true, '24; 30; 48; 96; 110; 220; 440', NULL, false, NULL, false, NULL, NULL, NULL, 4
FROM "item_templates" WHERE "category" = 'Battery Chargers' AND "item_name" = 'Battery Charger'
ON CONFLICT ("template_id", "field_key") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'current', 'Current (A)', 'number', true, NULL, 0::numeric(20,6), true, NULL, false, NULL, NULL, NULL, 5
FROM "item_templates" WHERE "category" = 'Battery Chargers' AND "item_name" = 'Battery Charger'
ON CONFLICT ("template_id", "field_key") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'pulse', 'Pulse', 'select', true, '6; 12', NULL, false, NULL, false, NULL, NULL, 'showWhen: technology=IGBT', 6
FROM "item_templates" WHERE "category" = 'Battery Chargers' AND "item_name" = 'Battery Charger'
ON CONFLICT ("template_id", "field_key") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'moduleType', 'Module Type', 'select', true, 'Non-Modular:NM; Modular:M; Hot-Swappable:HS', NULL, false, NULL, false, NULL, NULL, 'showWhen: technology=SMPS', 7
FROM "item_templates" WHERE "category" = 'Battery Chargers' AND "item_name" = 'Battery Charger'
ON CONFLICT ("template_id", "field_key") DO NOTHING;

INSERT INTO "item_templates" ("item_group", "category", "item_name", "code_template", "default_hsn", "default_hsn_by_field", "default_unit", "unit_options", "unit_options_by_field", "default_unit_by_field", "conversion_pairs", "conversion_pairs_by_field", "pending", "hsn_not_applicable", "sort_order", "is_active")
VALUES ('DC', 'UPS', 'UPS', 'UPS/{topology}/{phaseConfiguration}/{capacity}', '85044090', NULL, 'Nos.', 'Nos.', NULL, NULL, 'NONE', NULL, false, false, 40, true)
ON CONFLICT ("category", "item_name") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'topology', 'Topology / Type', 'select', true, 'Offline:OF||Switches to battery operation during power failure.; Line-Interactive:LI||AVR + Battery Backup.; Online (Double Conversion):ON||AC to DC to AC.; Delta Conversion:DC||Online UPS with Delta Conversion Technology.; Modular:M||Rack-based power modules with hot-swappable modules, N+1 redundancy and scalability.', NULL, false, NULL, false, NULL, 'type', NULL, 1
FROM "item_templates" WHERE "category" = 'UPS' AND "item_name" = 'UPS'
ON CONFLICT ("template_id", "field_key") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'phaseConfiguration', 'Phase Configuration', 'select', true, '1:1; 3:1; 3:3', NULL, false, NULL, false, NULL, NULL, NULL, 2
FROM "item_templates" WHERE "category" = 'UPS' AND "item_name" = 'UPS'
ON CONFLICT ("template_id", "field_key") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'capacity', 'Capacity (kVA)', 'number', true, NULL, 0::numeric(20,6), true, NULL, false, 'kVA', NULL, NULL, 3
FROM "item_templates" WHERE "category" = 'UPS' AND "item_name" = 'UPS'
ON CONFLICT ("template_id", "field_key") DO NOTHING;

INSERT INTO "item_templates" ("item_group", "category", "item_name", "code_template", "default_hsn", "default_hsn_by_field", "default_unit", "unit_options", "unit_options_by_field", "default_unit_by_field", "conversion_pairs", "conversion_pairs_by_field", "pending", "hsn_not_applicable", "sort_order", "is_active")
VALUES ('DC', 'Solar Power', 'SPV (Solar Photovoltaic)', 'SPV/{type}/{manufacturing}/{wattage}', '85414300', NULL, NULL, NULL, NULL, NULL, NULL, NULL, false, false, 41, true)
ON CONFLICT ("category", "item_name") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'type', 'Type', 'select', true, 'N-Topcon (NT):NT; Mono Perc (MP):MP', NULL, false, NULL, false, NULL, NULL, NULL, 1
FROM "item_templates" WHERE "category" = 'Solar Power' AND "item_name" = 'SPV (Solar Photovoltaic)'
ON CONFLICT ("template_id", "field_key") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'manufacturing', 'Manufacturing', 'select', true, 'DCR:D; Non-DCR:ND; Imported:I', NULL, false, NULL, false, NULL, NULL, NULL, 2
FROM "item_templates" WHERE "category" = 'Solar Power' AND "item_name" = 'SPV (Solar Photovoltaic)'
ON CONFLICT ("template_id", "field_key") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'wattage', 'Wattage (Wp)', 'number', true, NULL, 0::numeric(20,6), true, NULL, false, NULL, NULL, NULL, 3
FROM "item_templates" WHERE "category" = 'Solar Power' AND "item_name" = 'SPV (Solar Photovoltaic)'
ON CONFLICT ("template_id", "field_key") DO NOTHING;

INSERT INTO "item_templates" ("item_group", "category", "item_name", "code_template", "default_hsn", "default_hsn_by_field", "default_unit", "unit_options", "unit_options_by_field", "default_unit_by_field", "conversion_pairs", "conversion_pairs_by_field", "pending", "hsn_not_applicable", "sort_order", "is_active")
VALUES ('DC', 'Solar Power', 'MC4 Connector (in Pairs)', 'MC4', NULL, NULL, 'Pairs', 'Pairs, Pair', NULL, NULL, NULL, NULL, false, false, 42, true)
ON CONFLICT ("category", "item_name") DO NOTHING;

INSERT INTO "item_templates" ("item_group", "category", "item_name", "code_template", "default_hsn", "default_hsn_by_field", "default_unit", "unit_options", "unit_options_by_field", "default_unit_by_field", "conversion_pairs", "conversion_pairs_by_field", "pending", "hsn_not_applicable", "sort_order", "is_active")
VALUES ('DC', 'Solar Power', 'Earthing Insulator', 'EarthingInsulator', '85469090', NULL, NULL, NULL, NULL, NULL, NULL, NULL, false, false, 43, true)
ON CONFLICT ("category", "item_name") DO NOTHING;

INSERT INTO "item_templates" ("item_group", "category", "item_name", "code_template", "default_hsn", "default_hsn_by_field", "default_unit", "unit_options", "unit_options_by_field", "default_unit_by_field", "conversion_pairs", "conversion_pairs_by_field", "pending", "hsn_not_applicable", "sort_order", "is_active")
VALUES ('DC', 'Solar Power', 'PCU (Power Conditioning Unit)', NULL, '85044010', NULL, NULL, NULL, NULL, NULL, NULL, NULL, true, false, 44, true)
ON CONFLICT ("category", "item_name") DO NOTHING;

INSERT INTO "item_templates" ("item_group", "category", "item_name", "code_template", "default_hsn", "default_hsn_by_field", "default_unit", "unit_options", "unit_options_by_field", "default_unit_by_field", "conversion_pairs", "conversion_pairs_by_field", "pending", "hsn_not_applicable", "sort_order", "is_active")
VALUES ('DC', 'Solar Power', 'Structure', NULL, '76109010', NULL, NULL, NULL, NULL, NULL, NULL, NULL, true, false, 45, true)
ON CONFLICT ("category", "item_name") DO NOTHING;

INSERT INTO "item_templates" ("item_group", "category", "item_name", "code_template", "default_hsn", "default_hsn_by_field", "default_unit", "unit_options", "unit_options_by_field", "default_unit_by_field", "conversion_pairs", "conversion_pairs_by_field", "pending", "hsn_not_applicable", "sort_order", "is_active")
VALUES ('DC', 'Solar Power', 'ACDB (AC Distribution Box)', NULL, '85371000', NULL, NULL, NULL, NULL, NULL, NULL, NULL, true, false, 46, true)
ON CONFLICT ("category", "item_name") DO NOTHING;

INSERT INTO "item_templates" ("item_group", "category", "item_name", "code_template", "default_hsn", "default_hsn_by_field", "default_unit", "unit_options", "unit_options_by_field", "default_unit_by_field", "conversion_pairs", "conversion_pairs_by_field", "pending", "hsn_not_applicable", "sort_order", "is_active")
VALUES ('DC', 'Solar Power', 'DCDB (DC Distribution Box)', NULL, '85371000', NULL, NULL, NULL, NULL, NULL, NULL, NULL, true, false, 47, true)
ON CONFLICT ("category", "item_name") DO NOTHING;

INSERT INTO "item_templates" ("item_group", "category", "item_name", "code_template", "default_hsn", "default_hsn_by_field", "default_unit", "unit_options", "unit_options_by_field", "default_unit_by_field", "conversion_pairs", "conversion_pairs_by_field", "pending", "hsn_not_applicable", "sort_order", "is_active")
VALUES ('DC', 'Cables', 'Cable', 'Cable/{currentType}/{voltage}/{material}/{armouring}/{fireRating}/{cores}/{thickness}', '85444999', NULL, NULL, NULL, NULL, NULL, NULL, NULL, false, false, 48, true)
ON CONFLICT ("category", "item_name") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'currentType', 'Current Type', 'select', true, 'AC; DC', NULL, false, NULL, false, NULL, NULL, NULL, 1
FROM "item_templates" WHERE "category" = 'Cables' AND "item_name" = 'Cable'
ON CONFLICT ("template_id", "field_key") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'voltage', 'Voltage', 'select', true, 'LT; 11 KV HT:11HT; 33 KV HT:33HT', NULL, false, NULL, false, NULL, NULL, NULL, 2
FROM "item_templates" WHERE "category" = 'Cables' AND "item_name" = 'Cable'
ON CONFLICT ("template_id", "field_key") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'material', 'Material', 'select', true, 'Copper:Cu; Aluminium:Al; Galvanized Iron:GI', NULL, false, NULL, false, NULL, NULL, NULL, 3
FROM "item_templates" WHERE "category" = 'Cables' AND "item_name" = 'Cable'
ON CONFLICT ("template_id", "field_key") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'armouring', 'Armouring', 'select', true, 'Non Shielded:NS; Shielded:S; Armoured:A; Unarmoured:UA', NULL, false, NULL, false, NULL, NULL, NULL, 4
FROM "item_templates" WHERE "category" = 'Cables' AND "item_name" = 'Cable'
ON CONFLICT ("template_id", "field_key") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'fireRating', 'Fire Rating', 'select', true, 'NFRLS; FRLS; FRLSH; LSZH', NULL, false, NULL, false, NULL, NULL, NULL, 5
FROM "item_templates" WHERE "category" = 'Cables' AND "item_name" = 'Cable'
ON CONFLICT ("template_id", "field_key") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'cores', 'Number of Cores', 'select', true, '1; 2; 3; 3.5; 4; 5; 6; 8; 10; 12', NULL, false, NULL, false, NULL, NULL, NULL, 6
FROM "item_templates" WHERE "category" = 'Cables' AND "item_name" = 'Cable'
ON CONFLICT ("template_id", "field_key") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'thickness', 'Cable Thickness (sq. mm.)', 'select', true, '0.5; 0.75; 1; 1.5; 2.5; 4; 6; 10; 16; 25; 35; 50; 70; 95; 120; 150; 185; 240; 300; 400', NULL, false, NULL, false, NULL, NULL, NULL, 7
FROM "item_templates" WHERE "category" = 'Cables' AND "item_name" = 'Cable'
ON CONFLICT ("template_id", "field_key") DO NOTHING;

INSERT INTO "item_templates" ("item_group", "category", "item_name", "code_template", "default_hsn", "default_hsn_by_field", "default_unit", "unit_options", "unit_options_by_field", "default_unit_by_field", "conversion_pairs", "conversion_pairs_by_field", "pending", "hsn_not_applicable", "sort_order", "is_active")
VALUES ('DC', 'Lugs', 'Lug', 'Lug/{type}/{insulation}/{material}/{cableSize}/{studHole}', '85369090', NULL, NULL, NULL, NULL, NULL, NULL, NULL, false, false, 49, true)
ON CONFLICT ("category", "item_name") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'type', 'Type', 'select', true, 'Ring; Pin; Reducer; Palm; Hex Snap; Fork', NULL, false, NULL, false, NULL, NULL, NULL, 1
FROM "item_templates" WHERE "category" = 'Lugs' AND "item_name" = 'Lug'
ON CONFLICT ("template_id", "field_key") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'insulation', 'Insulation', 'select', true, 'Insulated:I; Non-Insulated:NI', NULL, false, NULL, false, NULL, NULL, NULL, 2
FROM "item_templates" WHERE "category" = 'Lugs' AND "item_name" = 'Lug'
ON CONFLICT ("template_id", "field_key") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'material', 'Material', 'select', true, 'Copper:Cu; Aluminium:Al; Bimetallic:BM', NULL, false, NULL, false, NULL, NULL, NULL, 3
FROM "item_templates" WHERE "category" = 'Lugs' AND "item_name" = 'Lug'
ON CONFLICT ("template_id", "field_key") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'cableSize', 'Cable Size (mm)', 'number', true, NULL, 0::numeric(20,6), true, NULL, false, NULL, NULL, NULL, 4
FROM "item_templates" WHERE "category" = 'Lugs' AND "item_name" = 'Lug'
ON CONFLICT ("template_id", "field_key") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'studHole', 'Stud Hole (mm)', 'number', true, NULL, 0::numeric(20,6), true, NULL, false, NULL, NULL, 'hideWhen: type=Pin | type=Reducer | type=Hex Snap', 5
FROM "item_templates" WHERE "category" = 'Lugs' AND "item_name" = 'Lug'
ON CONFLICT ("template_id", "field_key") DO NOTHING;

INSERT INTO "item_templates" ("item_group", "category", "item_name", "code_template", "default_hsn", "default_hsn_by_field", "default_unit", "unit_options", "unit_options_by_field", "default_unit_by_field", "conversion_pairs", "conversion_pairs_by_field", "pending", "hsn_not_applicable", "sort_order", "is_active")
VALUES ('DC', 'Glands', 'Gland', NULL, '85369090', NULL, NULL, NULL, NULL, NULL, NULL, NULL, true, false, 50, true)
ON CONFLICT ("category", "item_name") DO NOTHING;

INSERT INTO "item_templates" ("item_group", "category", "item_name", "code_template", "default_hsn", "default_hsn_by_field", "default_unit", "unit_options", "unit_options_by_field", "default_unit_by_field", "conversion_pairs", "conversion_pairs_by_field", "pending", "hsn_not_applicable", "sort_order", "is_active")
VALUES ('DC', 'Ferrules', 'Ferrule', 'Ferrule/{type}', '85369090', NULL, NULL, NULL, NULL, NULL, NULL, NULL, false, false, 51, true)
ON CONFLICT ("category", "item_name") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'type', 'Type', 'select', true, 'Alphabet:A; Numeric:N', NULL, false, NULL, false, NULL, 'type', NULL, 1
FROM "item_templates" WHERE "category" = 'Ferrules' AND "item_name" = 'Ferrule'
ON CONFLICT ("template_id", "field_key") DO NOTHING;

INSERT INTO "item_templates" ("item_group", "category", "item_name", "code_template", "default_hsn", "default_hsn_by_field", "default_unit", "unit_options", "unit_options_by_field", "default_unit_by_field", "conversion_pairs", "conversion_pairs_by_field", "pending", "hsn_not_applicable", "sort_order", "is_active")
VALUES ('AC', 'AC Accessories', 'Copper', 'CU/{type}/{strength}/{thickness}/{diameter}', NULL, '{"type":{"Tee":"74121000","Pipe":"74111000","Elbow":"74121000","Socket":"74121000","U-Bend":"74121000"}}'::jsonb, NULL, NULL, '{"type":{"Tee":["Nos."],"Pipe":["Kgs.","Kg","Mtr","Ft"],"Elbow":["Nos."],"Socket":["Nos."],"U-Bend":["Nos."]}}'::jsonb, '{"type":{"Tee":"Nos.","Pipe":"Kgs.","Elbow":"Nos.","Socket":"Nos.","U-Bend":"Nos."}}'::jsonb, NULL, '{"type":{"Tee":[],"Pipe":[{"to":"Mtr","from":"Kgs."},{"to":"Ft","from":"Kgs."},{"to":"Mtr","from":"Kg"},{"to":"Ft","from":"Kg"}],"Elbow":[],"Socket":[],"U-Bend":[]}}'::jsonb, false, false, 52, true)
ON CONFLICT ("category", "item_name") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'type', 'Type', 'select', true, 'Pipe:Pipe; Elbow:Elbow; Socket:Socket; U-Bend:U-Bend; Tee:Tee', NULL, false, NULL, false, NULL, 'type', NULL, 1
FROM "item_templates" WHERE "category" = 'AC Accessories' AND "item_name" = 'Copper'
ON CONFLICT ("template_id", "field_key") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'diameter', 'Diameter (mm)', 'number', true, NULL, 0::numeric(20,6), true, NULL, false, NULL, NULL, NULL, 2
FROM "item_templates" WHERE "category" = 'AC Accessories' AND "item_name" = 'Copper'
ON CONFLICT ("template_id", "field_key") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'thickness', 'Thickness (Gauge)', 'number', true, NULL, 0::numeric(20,6), true, NULL, false, NULL, NULL, NULL, 3
FROM "item_templates" WHERE "category" = 'AC Accessories' AND "item_name" = 'Copper'
ON CONFLICT ("template_id", "field_key") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'strength', 'Strength', 'select', true, 'Hard:H; Soft:S', NULL, false, NULL, false, NULL, NULL, 'showWhen: type=Pipe', 4
FROM "item_templates" WHERE "category" = 'AC Accessories' AND "item_name" = 'Copper'
ON CONFLICT ("template_id", "field_key") DO NOTHING;

INSERT INTO "item_templates" ("item_group", "category", "item_name", "code_template", "default_hsn", "default_hsn_by_field", "default_unit", "unit_options", "unit_options_by_field", "default_unit_by_field", "conversion_pairs", "conversion_pairs_by_field", "pending", "hsn_not_applicable", "sort_order", "is_active")
VALUES ('AC', 'AC Accessories', 'PVC Pipe', 'PVC/{type}/{strength}/{thickness}/{diameter}', '39174000', NULL, NULL, NULL, '{"type":{"Tee":["Nos.","Mtr","Ft","Length (3M)","Length (6M)"],"Pipe":["Mtr","Ft","Length (3M)","Length (6M)"],"Elbow":["Nos.","Mtr","Ft","Length (3M)","Length (6M)"],"Socket":["Nos.","Mtr","Ft","Length (3M)","Length (6M)"],"U-Bend":["Nos.","Mtr","Ft","Length (3M)","Length (6M)"]}}'::jsonb, '{"type":{"Tee":"Nos.","Pipe":"Mtr","Elbow":"Nos.","Socket":"Nos.","U-Bend":"Nos."}}'::jsonb, NULL, '{"type":{"Tee":[{"to":"Ft","from":"Mtr"},{"to":"Mtr","from":"Length (3M)"},{"to":"Mtr","from":"Length (6M)"}],"Pipe":[{"to":"Ft","from":"Mtr"},{"to":"Mtr","from":"Length (3M)"},{"to":"Mtr","from":"Length (6M)"}],"Elbow":[{"to":"Ft","from":"Mtr"},{"to":"Mtr","from":"Length (3M)"},{"to":"Mtr","from":"Length (6M)"}],"Socket":[{"to":"Ft","from":"Mtr"},{"to":"Mtr","from":"Length (3M)"},{"to":"Mtr","from":"Length (6M)"}],"U-Bend":[{"to":"Ft","from":"Mtr"},{"to":"Mtr","from":"Length (3M)"},{"to":"Mtr","from":"Length (6M)"}]}}'::jsonb, false, false, 53, true)
ON CONFLICT ("category", "item_name") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'type', 'Type', 'select', true, 'Pipe:Pipe; Elbow:Elbow; Socket:Socket; U-Bend:U-Bend; Tee:Tee', NULL, false, NULL, false, NULL, 'type', NULL, 1
FROM "item_templates" WHERE "category" = 'AC Accessories' AND "item_name" = 'PVC Pipe'
ON CONFLICT ("template_id", "field_key") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'diameter', 'Diameter (mm)', 'number', true, NULL, 0::numeric(20,6), true, NULL, false, NULL, NULL, NULL, 2
FROM "item_templates" WHERE "category" = 'AC Accessories' AND "item_name" = 'PVC Pipe'
ON CONFLICT ("template_id", "field_key") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'thickness', 'Thickness (kg/psi)', 'number', true, NULL, 0::numeric(20,6), true, NULL, false, NULL, NULL, NULL, 3
FROM "item_templates" WHERE "category" = 'AC Accessories' AND "item_name" = 'PVC Pipe'
ON CONFLICT ("template_id", "field_key") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'strength', 'Strength', 'select', true, 'Hard:H; Soft:S', NULL, false, NULL, false, NULL, NULL, NULL, 4
FROM "item_templates" WHERE "category" = 'AC Accessories' AND "item_name" = 'PVC Pipe'
ON CONFLICT ("template_id", "field_key") DO NOTHING;

INSERT INTO "item_templates" ("item_group", "category", "item_name", "code_template", "default_hsn", "default_hsn_by_field", "default_unit", "unit_options", "unit_options_by_field", "default_unit_by_field", "conversion_pairs", "conversion_pairs_by_field", "pending", "hsn_not_applicable", "sort_order", "is_active")
VALUES ('AC', 'AC Accessories', 'UPVC Pipe', 'UPVC/{type}/{strength}/{thickness}/{diameter}', '39172390', NULL, NULL, NULL, '{"type":{"Tee":["Mtr","Ft","Nos.","Length (3M)","Length (6M)"],"Pipe":["Mtr","Ft","Length (3M)","Length (6M)"],"Elbow":["Mtr","Ft","Nos.","Length (3M)","Length (6M)"],"Socket":["Mtr","Ft","Nos.","Length (3M)","Length (6M)"],"U-Bend":["Mtr","Ft","Nos.","Length (3M)","Length (6M)"],"Reducer":["Mtr","Ft","Nos.","Length (3M)","Length (6M)"]}}'::jsonb, '{"type":{"Tee":"Nos.","Pipe":"Mtr","Elbow":"Nos.","Socket":"Nos.","U-Bend":"Nos.","Reducer":"Nos."}}'::jsonb, NULL, '{"type":{"Tee":[{"to":"Ft","from":"Mtr"},{"to":"Mtr","from":"Length (3M)"},{"to":"Mtr","from":"Length (6M)"}],"Pipe":[{"to":"Ft","from":"Mtr"},{"to":"Mtr","from":"Length (3M)"},{"to":"Mtr","from":"Length (6M)"}],"Elbow":[{"to":"Ft","from":"Mtr"},{"to":"Mtr","from":"Length (3M)"},{"to":"Mtr","from":"Length (6M)"}],"Socket":[{"to":"Ft","from":"Mtr"},{"to":"Mtr","from":"Length (3M)"},{"to":"Mtr","from":"Length (6M)"}],"U-Bend":[{"to":"Ft","from":"Mtr"},{"to":"Mtr","from":"Length (3M)"},{"to":"Mtr","from":"Length (6M)"}],"Reducer":[{"to":"Ft","from":"Mtr"},{"to":"Mtr","from":"Length (3M)"},{"to":"Mtr","from":"Length (6M)"}]}}'::jsonb, false, false, 54, true)
ON CONFLICT ("category", "item_name") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'type', 'Type', 'select', true, 'Pipe:Pipe; Elbow:Elbow; Socket:Socket; Reducer:Reducer; U-Bend:U-Bend; Tee:Tee', NULL, false, NULL, false, NULL, 'type', NULL, 1
FROM "item_templates" WHERE "category" = 'AC Accessories' AND "item_name" = 'UPVC Pipe'
ON CONFLICT ("template_id", "field_key") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'diameter', 'Diameter (mm)', 'number', true, NULL, 0::numeric(20,6), true, NULL, false, NULL, NULL, NULL, 2
FROM "item_templates" WHERE "category" = 'AC Accessories' AND "item_name" = 'UPVC Pipe'
ON CONFLICT ("template_id", "field_key") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'thickness', 'Thickness (kg/psi)', 'number', true, NULL, 0::numeric(20,6), true, NULL, false, NULL, NULL, NULL, 3
FROM "item_templates" WHERE "category" = 'AC Accessories' AND "item_name" = 'UPVC Pipe'
ON CONFLICT ("template_id", "field_key") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'strength', 'Strength', 'select', true, 'Hard:H; Soft:S', NULL, false, NULL, false, NULL, NULL, NULL, 4
FROM "item_templates" WHERE "category" = 'AC Accessories' AND "item_name" = 'UPVC Pipe'
ON CONFLICT ("template_id", "field_key") DO NOTHING;

INSERT INTO "item_templates" ("item_group", "category", "item_name", "code_template", "default_hsn", "default_hsn_by_field", "default_unit", "unit_options", "unit_options_by_field", "default_unit_by_field", "conversion_pairs", "conversion_pairs_by_field", "pending", "hsn_not_applicable", "sort_order", "is_active")
VALUES ('AC', 'AC Accessories', 'CPVC Pipe', 'CPVC/{type}/{strength}/{thickness}/{diameter}', '39172390', NULL, NULL, NULL, '{"type":{"Tee":["Mtr","Ft","Nos.","Length (3M)","Length (6M)"],"Pipe":["Mtr","Ft","Length (3M)","Length (6M)"],"Elbow":["Mtr","Ft","Nos.","Length (3M)","Length (6M)"],"Socket":["Mtr","Ft","Nos.","Length (3M)","Length (6M)"],"U-Bend":["Mtr","Ft","Nos.","Length (3M)","Length (6M)"],"Reducer":["Mtr","Ft","Nos.","Length (3M)","Length (6M)"]}}'::jsonb, '{"type":{"Tee":"Nos.","Pipe":"Mtr","Elbow":"Nos.","Socket":"Nos.","U-Bend":"Nos.","Reducer":"Nos."}}'::jsonb, NULL, '{"type":{"Tee":[{"to":"Ft","from":"Mtr"},{"to":"Mtr","from":"Length (3M)"},{"to":"Mtr","from":"Length (6M)"}],"Pipe":[{"to":"Ft","from":"Mtr"},{"to":"Mtr","from":"Length (3M)"},{"to":"Mtr","from":"Length (6M)"}],"Elbow":[{"to":"Ft","from":"Mtr"},{"to":"Mtr","from":"Length (3M)"},{"to":"Mtr","from":"Length (6M)"}],"Socket":[{"to":"Ft","from":"Mtr"},{"to":"Mtr","from":"Length (3M)"},{"to":"Mtr","from":"Length (6M)"}],"U-Bend":[{"to":"Ft","from":"Mtr"},{"to":"Mtr","from":"Length (3M)"},{"to":"Mtr","from":"Length (6M)"}],"Reducer":[{"to":"Ft","from":"Mtr"},{"to":"Mtr","from":"Length (3M)"},{"to":"Mtr","from":"Length (6M)"}]}}'::jsonb, false, false, 55, true)
ON CONFLICT ("category", "item_name") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'type', 'Type', 'select', true, 'Pipe:Pipe; Elbow:Elbow; Socket:Socket; Reducer:Reducer; U-Bend:U-Bend; Tee:Tee', NULL, false, NULL, false, NULL, 'type', NULL, 1
FROM "item_templates" WHERE "category" = 'AC Accessories' AND "item_name" = 'CPVC Pipe'
ON CONFLICT ("template_id", "field_key") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'diameter', 'Diameter (mm)', 'number', true, NULL, 0::numeric(20,6), true, NULL, false, NULL, NULL, NULL, 2
FROM "item_templates" WHERE "category" = 'AC Accessories' AND "item_name" = 'CPVC Pipe'
ON CONFLICT ("template_id", "field_key") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'thickness', 'Thickness (SDR)', 'number', true, NULL, 0::numeric(20,6), true, NULL, false, NULL, NULL, NULL, 3
FROM "item_templates" WHERE "category" = 'AC Accessories' AND "item_name" = 'CPVC Pipe'
ON CONFLICT ("template_id", "field_key") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'strength', 'Strength', 'select', true, 'Hard:H; Soft:S', NULL, false, NULL, false, NULL, NULL, NULL, 4
FROM "item_templates" WHERE "category" = 'AC Accessories' AND "item_name" = 'CPVC Pipe'
ON CONFLICT ("template_id", "field_key") DO NOTHING;

INSERT INTO "item_templates" ("item_group", "category", "item_name", "code_template", "default_hsn", "default_hsn_by_field", "default_unit", "unit_options", "unit_options_by_field", "default_unit_by_field", "conversion_pairs", "conversion_pairs_by_field", "pending", "hsn_not_applicable", "sort_order", "is_active")
VALUES ('AC', 'AC Accessories', 'MS', 'MS/{type}/{strength}/{thickness}/{diameter}', '73063090', NULL, NULL, NULL, '{"type":{"Tee":["Mtr","Ft","Nos.","Length (3M)","Length (6M)"],"Pipe":["Mtr","Ft","Length (3M)","Length (6M)"],"Elbow":["Mtr","Ft","Nos.","Length (3M)","Length (6M)"],"Socket":["Mtr","Ft","Nos.","Length (3M)","Length (6M)"],"U-Bend":["Mtr","Ft","Nos.","Length (3M)","Length (6M)"],"Reducer":["Mtr","Ft","Nos.","Length (3M)","Length (6M)"]}}'::jsonb, '{"type":{"Tee":"Nos.","Pipe":"Mtr","Elbow":"Nos.","Socket":"Nos.","U-Bend":"Nos.","Reducer":"Nos."}}'::jsonb, NULL, '{"type":{"Tee":[{"to":"Ft","from":"Mtr"},{"to":"Mtr","from":"Length (3M)"},{"to":"Mtr","from":"Length (6M)"}],"Pipe":[{"to":"Ft","from":"Mtr"},{"to":"Mtr","from":"Length (3M)"},{"to":"Mtr","from":"Length (6M)"}],"Elbow":[{"to":"Ft","from":"Mtr"},{"to":"Mtr","from":"Length (3M)"},{"to":"Mtr","from":"Length (6M)"}],"Socket":[{"to":"Ft","from":"Mtr"},{"to":"Mtr","from":"Length (3M)"},{"to":"Mtr","from":"Length (6M)"}],"U-Bend":[{"to":"Ft","from":"Mtr"},{"to":"Mtr","from":"Length (3M)"},{"to":"Mtr","from":"Length (6M)"}],"Reducer":[{"to":"Ft","from":"Mtr"},{"to":"Mtr","from":"Length (3M)"},{"to":"Mtr","from":"Length (6M)"}]}}'::jsonb, false, false, 56, true)
ON CONFLICT ("category", "item_name") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'type', 'Type', 'select', true, 'Pipe:Pipe; Elbow:Elbow; Socket:Socket; Reducer:Reducer; U-Bend:U-Bend; Tee:Tee', NULL, false, NULL, false, NULL, 'type', NULL, 1
FROM "item_templates" WHERE "category" = 'AC Accessories' AND "item_name" = 'MS'
ON CONFLICT ("template_id", "field_key") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'diameter', 'Diameter (mm)', 'number', true, NULL, 0::numeric(20,6), true, NULL, false, NULL, NULL, NULL, 2
FROM "item_templates" WHERE "category" = 'AC Accessories' AND "item_name" = 'MS'
ON CONFLICT ("template_id", "field_key") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'thickness', 'Thickness (mm)', 'number', true, NULL, 0::numeric(20,6), true, NULL, false, NULL, NULL, NULL, 3
FROM "item_templates" WHERE "category" = 'AC Accessories' AND "item_name" = 'MS'
ON CONFLICT ("template_id", "field_key") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'strength', 'Strength', 'select', true, 'Hard:H; Soft:S', NULL, false, NULL, false, NULL, NULL, NULL, 4
FROM "item_templates" WHERE "category" = 'AC Accessories' AND "item_name" = 'MS'
ON CONFLICT ("template_id", "field_key") DO NOTHING;

INSERT INTO "item_templates" ("item_group", "category", "item_name", "code_template", "default_hsn", "default_hsn_by_field", "default_unit", "unit_options", "unit_options_by_field", "default_unit_by_field", "conversion_pairs", "conversion_pairs_by_field", "pending", "hsn_not_applicable", "sort_order", "is_active")
VALUES ('AC', 'AC Accessories', 'Sleeve Insulation', 'Sleeve Ins./{class}/{diameter}/{thickness}', '85472000', NULL, 'Nos.', 'Nos.', NULL, NULL, 'Nos.->Mtr', NULL, false, false, 57, true)
ON CONFLICT ("category", "item_name") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'diameter', 'Diameter (mm)', 'number', true, NULL, 0::numeric(20,6), true, NULL, false, NULL, NULL, NULL, 1
FROM "item_templates" WHERE "category" = 'AC Accessories' AND "item_name" = 'Sleeve Insulation'
ON CONFLICT ("template_id", "field_key") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'thickness', 'Thickness (mm)', 'number', true, NULL, 0::numeric(20,6), true, NULL, false, NULL, NULL, NULL, 2
FROM "item_templates" WHERE "category" = 'AC Accessories' AND "item_name" = 'Sleeve Insulation'
ON CONFLICT ("template_id", "field_key") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'class', 'Class', 'select', true, 'O; 1', NULL, false, NULL, false, NULL, NULL, NULL, 3
FROM "item_templates" WHERE "category" = 'AC Accessories' AND "item_name" = 'Sleeve Insulation'
ON CONFLICT ("template_id", "field_key") DO NOTHING;

INSERT INTO "item_templates" ("item_group", "category", "item_name", "code_template", "default_hsn", "default_hsn_by_field", "default_unit", "unit_options", "unit_options_by_field", "default_unit_by_field", "conversion_pairs", "conversion_pairs_by_field", "pending", "hsn_not_applicable", "sort_order", "is_active")
VALUES ('AC', 'AC Accessories', 'Round Duct with Aluminium Foil', 'RoundDuct/{construction}/{insulationStatus}/{insulationThickness}', '76169990', NULL, 'Mtrs.', 'Mtrs.', NULL, NULL, 'NONE', NULL, false, false, 58, true)
ON CONFLICT ("category", "item_name") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'diameter', 'Diameter (mm)', 'number', true, NULL, 0::numeric(20,6), true, NULL, false, NULL, NULL, NULL, 1
FROM "item_templates" WHERE "category" = 'AC Accessories' AND "item_name" = 'Round Duct with Aluminium Foil'
ON CONFLICT ("template_id", "field_key") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'construction', 'Type', 'select', true, 'Rigid:R; Soft:S', NULL, false, NULL, false, NULL, NULL, NULL, 2
FROM "item_templates" WHERE "category" = 'AC Accessories' AND "item_name" = 'Round Duct with Aluminium Foil'
ON CONFLICT ("template_id", "field_key") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'insulationStatus', 'Insulation Status', 'select', true, 'Insulated:I; Non-Insulated:NI', NULL, false, NULL, false, NULL, NULL, NULL, 3
FROM "item_templates" WHERE "category" = 'AC Accessories' AND "item_name" = 'Round Duct with Aluminium Foil'
ON CONFLICT ("template_id", "field_key") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'insulationThickness', 'Insulation Thickness (mm)', 'select', true, '25; 50', NULL, false, NULL, false, NULL, NULL, 'showWhen: insulationStatus=Insulated', 4
FROM "item_templates" WHERE "category" = 'AC Accessories' AND "item_name" = 'Round Duct with Aluminium Foil'
ON CONFLICT ("template_id", "field_key") DO NOTHING;

INSERT INTO "item_templates" ("item_group", "category", "item_name", "code_template", "default_hsn", "default_hsn_by_field", "default_unit", "unit_options", "unit_options_by_field", "default_unit_by_field", "conversion_pairs", "conversion_pairs_by_field", "pending", "hsn_not_applicable", "sort_order", "is_active")
VALUES ('AC', 'AC Accessories', 'GI Duct / MS Duct', 'Duct/{material}/{shape}/{fabrication}/{thickness}G/{coating}/{insulationStatus}/{insulationThickness}', '73089090', NULL, 'Sq. Mtrs.', 'Sq. Mtrs.', NULL, NULL, 'NONE', NULL, false, false, 59, true)
ON CONFLICT ("category", "item_name") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'material', 'Material', 'select', true, 'GI; MS', NULL, false, NULL, false, NULL, NULL, NULL, 1
FROM "item_templates" WHERE "category" = 'AC Accessories' AND "item_name" = 'GI Duct / MS Duct'
ON CONFLICT ("template_id", "field_key") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'shape', 'Shape', 'select', true, 'Round:Rd; Oval:Ov; Rectangular:Re', NULL, false, NULL, false, NULL, NULL, NULL, 2
FROM "item_templates" WHERE "category" = 'AC Accessories' AND "item_name" = 'GI Duct / MS Duct'
ON CONFLICT ("template_id", "field_key") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'fabrication', 'Fabrication', 'select', true, 'Hand:H; Factory:F', NULL, false, NULL, false, NULL, NULL, NULL, 3
FROM "item_templates" WHERE "category" = 'AC Accessories' AND "item_name" = 'GI Duct / MS Duct'
ON CONFLICT ("template_id", "field_key") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'thickness', 'Thickness of Sheet (Gauge)', 'select', true, '16; 18; 20; 22; 24; 26', NULL, false, NULL, false, NULL, NULL, NULL, 4
FROM "item_templates" WHERE "category" = 'AC Accessories' AND "item_name" = 'GI Duct / MS Duct'
ON CONFLICT ("template_id", "field_key") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'coating', 'Coating (GSM)', 'select', true, '120; 150; 180; 200; 220; 250', NULL, false, NULL, false, NULL, NULL, 'showWhen: material=GI', 5
FROM "item_templates" WHERE "category" = 'AC Accessories' AND "item_name" = 'GI Duct / MS Duct'
ON CONFLICT ("template_id", "field_key") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'insulationStatus', 'Insulation Status', 'select', true, 'Insulated:I; Non-Insulated:NI', NULL, false, NULL, false, NULL, NULL, 'showWhenAll: fabrication=Factory; showWhenAny: shape=Round | shape=Oval', 6
FROM "item_templates" WHERE "category" = 'AC Accessories' AND "item_name" = 'GI Duct / MS Duct'
ON CONFLICT ("template_id", "field_key") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'insulationThickness', 'Insulation Thickness (mm)', 'number', true, NULL, 0::numeric(20,6), true, NULL, false, NULL, NULL, 'showWhenAll: fabrication=Factory & insulationStatus=Insulated; showWhenAny: shape=Round | shape=Oval', 7
FROM "item_templates" WHERE "category" = 'AC Accessories' AND "item_name" = 'GI Duct / MS Duct'
ON CONFLICT ("template_id", "field_key") DO NOTHING;

INSERT INTO "item_templates" ("item_group", "category", "item_name", "code_template", "default_hsn", "default_hsn_by_field", "default_unit", "unit_options", "unit_options_by_field", "default_unit_by_field", "conversion_pairs", "conversion_pairs_by_field", "pending", "hsn_not_applicable", "sort_order", "is_active")
VALUES ('AC', 'AC Accessories', 'GI Sheet / MS Sheet', 'Sheet/{material}/{width}/{coating}/{thickness}G', NULL, '{"material":{"GI":"72104900","MS":"72085290","Aluminium":"76061200"}}'::jsonb, 'Pcs', 'Pcs, Sq. Mtr.', NULL, NULL, 'Pcs->Sq. Mtr., Sq. Mtr.->Pcs', NULL, false, false, 60, true)
ON CONFLICT ("category", "item_name") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'material', 'Material', 'select', true, 'GI; MS; Aluminium:Al; Stainless Steel:SS', NULL, false, NULL, false, NULL, NULL, NULL, 1
FROM "item_templates" WHERE "category" = 'AC Accessories' AND "item_name" = 'GI Sheet / MS Sheet'
ON CONFLICT ("template_id", "field_key") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'width', 'Width (mm)', 'select', true, '900 mm:900; 1000 mm:1000; 1200 mm:1200', NULL, false, NULL, false, NULL, NULL, NULL, 2
FROM "item_templates" WHERE "category" = 'AC Accessories' AND "item_name" = 'GI Sheet / MS Sheet'
ON CONFLICT ("template_id", "field_key") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'coating', 'Coating (GSM)', 'number', true, NULL, 0::numeric(20,6), true, NULL, false, NULL, NULL, NULL, 3
FROM "item_templates" WHERE "category" = 'AC Accessories' AND "item_name" = 'GI Sheet / MS Sheet'
ON CONFLICT ("template_id", "field_key") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'thickness', 'Thickness (Gauge)', 'number', true, NULL, 0::numeric(20,6), true, NULL, false, NULL, NULL, NULL, 4
FROM "item_templates" WHERE "category" = 'AC Accessories' AND "item_name" = 'GI Sheet / MS Sheet'
ON CONFLICT ("template_id", "field_key") DO NOTHING;

INSERT INTO "item_templates" ("item_group", "category", "item_name", "code_template", "default_hsn", "default_hsn_by_field", "default_unit", "unit_options", "unit_options_by_field", "default_unit_by_field", "conversion_pairs", "conversion_pairs_by_field", "pending", "hsn_not_applicable", "sort_order", "is_active")
VALUES ('AC', 'AC Accessories', 'Canvas', 'Canvas/{type}', '59019090', NULL, 'RMtr.', 'RMtr.', NULL, NULL, 'NONE', NULL, false, false, 61, true)
ON CONFLICT ("category", "item_name") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'type', 'Type', 'select', true, 'Cloth:C; Readymade:RM; Roll:R', NULL, false, NULL, false, NULL, 'type', NULL, 1
FROM "item_templates" WHERE "category" = 'AC Accessories' AND "item_name" = 'Canvas'
ON CONFLICT ("template_id", "field_key") DO NOTHING;

INSERT INTO "item_templates" ("item_group", "category", "item_name", "code_template", "default_hsn", "default_hsn_by_field", "default_unit", "unit_options", "unit_options_by_field", "default_unit_by_field", "conversion_pairs", "conversion_pairs_by_field", "pending", "hsn_not_applicable", "sort_order", "is_active")
VALUES ('AC', 'AC Accessories', 'Nitrile Insulation Sheet / XLPE Insulation Sheet', 'Ins.Sheet/{material}/{coating}/{class}/{thickness}', '85469090', NULL, 'Sq. Mtr.', 'Sq. Mtr.', NULL, NULL, 'NONE', NULL, false, false, 62, true)
ON CONFLICT ("category", "item_name") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'material', 'Material', 'select', true, 'Nitrile:N; XLPE:X', NULL, false, NULL, false, NULL, NULL, NULL, 1
FROM "item_templates" WHERE "category" = 'AC Accessories' AND "item_name" = 'Nitrile Insulation Sheet / XLPE Insulation Sheet'
ON CONFLICT ("template_id", "field_key") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'thickness', 'Thickness (mm)', 'number', true, NULL, 0::numeric(20,6), true, NULL, false, NULL, NULL, NULL, 2
FROM "item_templates" WHERE "category" = 'AC Accessories' AND "item_name" = 'Nitrile Insulation Sheet / XLPE Insulation Sheet'
ON CONFLICT ("template_id", "field_key") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'coating', 'Coating', 'select', true, 'Plain:P; Aluminium Foil:AF', NULL, false, NULL, false, NULL, NULL, NULL, 3
FROM "item_templates" WHERE "category" = 'AC Accessories' AND "item_name" = 'Nitrile Insulation Sheet / XLPE Insulation Sheet'
ON CONFLICT ("template_id", "field_key") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'class', 'Class', 'select', true, 'O; 1', NULL, false, NULL, false, NULL, NULL, NULL, 4
FROM "item_templates" WHERE "category" = 'AC Accessories' AND "item_name" = 'Nitrile Insulation Sheet / XLPE Insulation Sheet'
ON CONFLICT ("template_id", "field_key") DO NOTHING;

INSERT INTO "item_templates" ("item_group", "category", "item_name", "code_template", "default_hsn", "default_hsn_by_field", "default_unit", "unit_options", "unit_options_by_field", "default_unit_by_field", "conversion_pairs", "conversion_pairs_by_field", "pending", "hsn_not_applicable", "sort_order", "is_active")
VALUES ('AC', 'AC Accessories', 'Acoustic Insulation', 'AccousticIns./{type}/{thickness}', '68061000', NULL, NULL, 'Sq. Mtr.', NULL, NULL, 'NONE', NULL, false, false, 63, true)
ON CONFLICT ("category", "item_name") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'type', 'Type', 'select', true, 'Open Cell (Accousound):O; Glasswool:G; Rigid Board:R', NULL, false, NULL, false, NULL, 'type', NULL, 1
FROM "item_templates" WHERE "category" = 'AC Accessories' AND "item_name" = 'Acoustic Insulation'
ON CONFLICT ("template_id", "field_key") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'thickness', 'Thickness (mm)', 'select', true, '10; 12; 15; 19; 25', NULL, false, NULL, false, NULL, NULL, NULL, 2
FROM "item_templates" WHERE "category" = 'AC Accessories' AND "item_name" = 'Acoustic Insulation'
ON CONFLICT ("template_id", "field_key") DO NOTHING;

INSERT INTO "item_templates" ("item_group", "category", "item_name", "code_template", "default_hsn", "default_hsn_by_field", "default_unit", "unit_options", "unit_options_by_field", "default_unit_by_field", "conversion_pairs", "conversion_pairs_by_field", "pending", "hsn_not_applicable", "sort_order", "is_active")
VALUES ('AC', 'AC Accessories', 'Underdeck Insulation', 'UnderdeckIns./{type}/{thickness}', '68061000', NULL, NULL, 'Sq. Mtr.', NULL, NULL, 'NONE', NULL, false, false, 64, true)
ON CONFLICT ("category", "item_name") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'type', 'Type', 'select', true, 'Nitrile:N; PUF:P; Glasswool (Roll):Gr; Glasswool (Bag):Gb; Rigid Board:R; Sheet:S', NULL, false, NULL, false, NULL, 'type', NULL, 1
FROM "item_templates" WHERE "category" = 'AC Accessories' AND "item_name" = 'Underdeck Insulation'
ON CONFLICT ("template_id", "field_key") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'thickness', 'Thickness (mm)', 'number', true, NULL, 0::numeric(20,6), true, NULL, false, NULL, NULL, NULL, 2
FROM "item_templates" WHERE "category" = 'AC Accessories' AND "item_name" = 'Underdeck Insulation'
ON CONFLICT ("template_id", "field_key") DO NOTHING;

INSERT INTO "item_templates" ("item_group", "category", "item_name", "code_template", "default_hsn", "default_hsn_by_field", "default_unit", "unit_options", "unit_options_by_field", "default_unit_by_field", "conversion_pairs", "conversion_pairs_by_field", "pending", "hsn_not_applicable", "sort_order", "is_active")
VALUES ('AC', 'AC Accessories', 'Aluminium Perforated Sheet', 'AlP/{thickness}', '76061200', NULL, NULL, 'Sq. Mtr.', NULL, NULL, 'NONE', NULL, false, false, 65, true)
ON CONFLICT ("category", "item_name") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'thickness', 'Thickness (Gauge)', 'number', true, NULL, 0::numeric(20,6), true, NULL, false, NULL, NULL, NULL, 1
FROM "item_templates" WHERE "category" = 'AC Accessories' AND "item_name" = 'Aluminium Perforated Sheet'
ON CONFLICT ("template_id", "field_key") DO NOTHING;

INSERT INTO "item_templates" ("item_group", "category", "item_name", "code_template", "default_hsn", "default_hsn_by_field", "default_unit", "unit_options", "unit_options_by_field", "default_unit_by_field", "conversion_pairs", "conversion_pairs_by_field", "pending", "hsn_not_applicable", "sort_order", "is_active")
VALUES ('AC', 'AC Accessories', 'Tissue Paper', 'Tissue/{thickness}', '48182000', NULL, NULL, 'Sq. Mtr.', NULL, NULL, 'NONE', NULL, false, false, 66, true)
ON CONFLICT ("category", "item_name") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'thickness', 'Thickness (Mil)', 'number', true, NULL, 0::numeric(20,6), true, NULL, false, NULL, NULL, NULL, 1
FROM "item_templates" WHERE "category" = 'AC Accessories' AND "item_name" = 'Tissue Paper'
ON CONFLICT ("template_id", "field_key") DO NOTHING;

INSERT INTO "item_templates" ("item_group", "category", "item_name", "code_template", "default_hsn", "default_hsn_by_field", "default_unit", "unit_options", "unit_options_by_field", "default_unit_by_field", "conversion_pairs", "conversion_pairs_by_field", "pending", "hsn_not_applicable", "sort_order", "is_active")
VALUES ('AC', 'AC Accessories', 'AC Stand', 'ACStand/{type}/{mounting}/{size}', '73269099', NULL, 'Nos.', 'Nos., Kgs.', NULL, NULL, 'NONE', NULL, false, false, 67, true)
ON CONFLICT ("category", "item_name") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'type', 'Type', 'select', true, 'Powder Coated:PC; Mild Steel:MS', NULL, false, NULL, false, NULL, NULL, NULL, 1
FROM "item_templates" WHERE "category" = 'AC Accessories' AND "item_name" = 'AC Stand'
ON CONFLICT ("template_id", "field_key") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'mounting', 'Mounting', 'select', true, 'Wall:W; Floor:F; Ceiling suspended:CS; Long Wall:LW', NULL, false, NULL, false, NULL, NULL, NULL, 2
FROM "item_templates" WHERE "category" = 'AC Accessories' AND "item_name" = 'AC Stand'
ON CONFLICT ("template_id", "field_key") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'size', 'Size (in Inch)', 'select', true, '18; 24; 36', NULL, false, NULL, false, NULL, NULL, NULL, 3
FROM "item_templates" WHERE "category" = 'AC Accessories' AND "item_name" = 'AC Stand'
ON CONFLICT ("template_id", "field_key") DO NOTHING;

INSERT INTO "item_templates" ("item_group", "category", "item_name", "code_template", "default_hsn", "default_hsn_by_field", "default_unit", "unit_options", "unit_options_by_field", "default_unit_by_field", "conversion_pairs", "conversion_pairs_by_field", "pending", "hsn_not_applicable", "sort_order", "is_active")
VALUES ('AC', 'AC Accessories', 'Rubber Pad', 'RubberPad/{thickness}/{size}', '40169990', NULL, NULL, 'Nos.', NULL, NULL, 'NONE', NULL, false, false, 68, true)
ON CONFLICT ("category", "item_name") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'thickness', 'Thickness (mm)', 'number', true, NULL, 0::numeric(20,6), true, NULL, false, NULL, NULL, NULL, 1
FROM "item_templates" WHERE "category" = 'AC Accessories' AND "item_name" = 'Rubber Pad'
ON CONFLICT ("template_id", "field_key") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'size', 'Size (inches)', 'number', true, NULL, 0::numeric(20,6), true, NULL, false, NULL, NULL, NULL, 2
FROM "item_templates" WHERE "category" = 'AC Accessories' AND "item_name" = 'Rubber Pad'
ON CONFLICT ("template_id", "field_key") DO NOTHING;

INSERT INTO "item_templates" ("item_group", "category", "item_name", "code_template", "default_hsn", "default_hsn_by_field", "default_unit", "unit_options", "unit_options_by_field", "default_unit_by_field", "conversion_pairs", "conversion_pairs_by_field", "pending", "hsn_not_applicable", "sort_order", "is_active")
VALUES ('AC', 'AC Accessories', 'Refrigerant Gas', 'RGas/{type}', '38276300', NULL, 'Kgs.', 'Kgs.', NULL, NULL, 'NONE', NULL, false, false, 69, true)
ON CONFLICT ("category", "item_name") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'type', 'Type', 'select', true, 'R410; R22; R32; R134; R34', NULL, false, NULL, false, NULL, 'type', NULL, 1
FROM "item_templates" WHERE "category" = 'AC Accessories' AND "item_name" = 'Refrigerant Gas'
ON CONFLICT ("template_id", "field_key") DO NOTHING;

INSERT INTO "item_templates" ("item_group", "category", "item_name", "code_template", "default_hsn", "default_hsn_by_field", "default_unit", "unit_options", "unit_options_by_field", "default_unit_by_field", "conversion_pairs", "conversion_pairs_by_field", "pending", "hsn_not_applicable", "sort_order", "is_active")
VALUES ('AC', 'AC Accessories', 'Refrigerant Gas Cylinder', 'RGasCylinder/{size}', '73110020', NULL, 'Nos.', 'Nos.', NULL, NULL, 'NONE', NULL, false, false, 70, true)
ON CONFLICT ("category", "item_name") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'size', 'Size', 'select', true, 'Small:Small; Big:Big', NULL, false, NULL, false, NULL, NULL, NULL, 1
FROM "item_templates" WHERE "category" = 'AC Accessories' AND "item_name" = 'Refrigerant Gas Cylinder'
ON CONFLICT ("template_id", "field_key") DO NOTHING;

INSERT INTO "item_templates" ("item_group", "category", "item_name", "code_template", "default_hsn", "default_hsn_by_field", "default_unit", "unit_options", "unit_options_by_field", "default_unit_by_field", "conversion_pairs", "conversion_pairs_by_field", "pending", "hsn_not_applicable", "sort_order", "is_active")
VALUES ('AC', 'AC Accessories', 'Stand Insulator', NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, true, false, 71, true)
ON CONFLICT ("category", "item_name") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'specification', 'Specification', 'text', false, NULL, NULL, false, NULL, false, NULL, NULL, NULL, 1
FROM "item_templates" WHERE "category" = 'AC Accessories' AND "item_name" = 'Stand Insulator'
ON CONFLICT ("template_id", "field_key") DO NOTHING;

INSERT INTO "item_templates" ("item_group", "category", "item_name", "code_template", "default_hsn", "default_hsn_by_field", "default_unit", "unit_options", "unit_options_by_field", "default_unit_by_field", "conversion_pairs", "conversion_pairs_by_field", "pending", "hsn_not_applicable", "sort_order", "is_active")
VALUES ('AC', 'HVAC', 'Split AC', 'SAC/{type}/{operation}/{tonnage}T/{btu}/{starRating}', NULL, NULL, 'Nos.', 'Nos.', NULL, NULL, NULL, NULL, false, false, 72, true)
ON CONFLICT ("category", "item_name") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'type', 'Type', 'select', true, 'Fixed Speed:F; Inverter:I', NULL, false, NULL, false, NULL, NULL, NULL, 1
FROM "item_templates" WHERE "category" = 'HVAC' AND "item_name" = 'Split AC'
ON CONFLICT ("template_id", "field_key") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'operation', 'Operation Type', 'select', true, 'Cooling:C; Hot & Cold:HC', NULL, false, NULL, false, NULL, NULL, NULL, 2
FROM "item_templates" WHERE "category" = 'HVAC' AND "item_name" = 'Split AC'
ON CONFLICT ("template_id", "field_key") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'tonnage', 'Tonnage (T)', 'number', true, NULL, 0::numeric(20,6), true, NULL, false, NULL, NULL, NULL, 3
FROM "item_templates" WHERE "category" = 'HVAC' AND "item_name" = 'Split AC'
ON CONFLICT ("template_id", "field_key") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'btu', 'BTU', 'number', true, NULL, 0::numeric(20,6), true, NULL, false, NULL, NULL, NULL, 4
FROM "item_templates" WHERE "category" = 'HVAC' AND "item_name" = 'Split AC'
ON CONFLICT ("template_id", "field_key") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'starRating', 'Star Rating', 'number', true, NULL, 0::numeric(20,6), true, NULL, true, NULL, NULL, NULL, 5
FROM "item_templates" WHERE "category" = 'HVAC' AND "item_name" = 'Split AC'
ON CONFLICT ("template_id", "field_key") DO NOTHING;

INSERT INTO "item_templates" ("item_group", "category", "item_name", "code_template", "default_hsn", "default_hsn_by_field", "default_unit", "unit_options", "unit_options_by_field", "default_unit_by_field", "conversion_pairs", "conversion_pairs_by_field", "pending", "hsn_not_applicable", "sort_order", "is_active")
VALUES ('AC', 'HVAC', 'Window AC', 'WAC/{type}/{operation}/{tonnage}T/{btu}/{starRating}', NULL, NULL, 'Nos.', 'Nos.', NULL, NULL, NULL, NULL, false, false, 73, true)
ON CONFLICT ("category", "item_name") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'type', 'Type', 'select', true, 'Fixed Speed:F; Inverter:I', NULL, false, NULL, false, NULL, NULL, NULL, 1
FROM "item_templates" WHERE "category" = 'HVAC' AND "item_name" = 'Window AC'
ON CONFLICT ("template_id", "field_key") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'operation', 'Operation Type', 'select', true, 'Cooling:C; Hot & Cold:HC', NULL, false, NULL, false, NULL, NULL, NULL, 2
FROM "item_templates" WHERE "category" = 'HVAC' AND "item_name" = 'Window AC'
ON CONFLICT ("template_id", "field_key") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'tonnage', 'Tonnage (T)', 'number', true, NULL, 0::numeric(20,6), true, NULL, false, NULL, NULL, NULL, 3
FROM "item_templates" WHERE "category" = 'HVAC' AND "item_name" = 'Window AC'
ON CONFLICT ("template_id", "field_key") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'btu', 'BTU', 'number', true, NULL, 0::numeric(20,6), true, NULL, false, NULL, NULL, NULL, 4
FROM "item_templates" WHERE "category" = 'HVAC' AND "item_name" = 'Window AC'
ON CONFLICT ("template_id", "field_key") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'starRating', 'Star Rating', 'number', true, NULL, 0::numeric(20,6), true, NULL, true, NULL, NULL, NULL, 5
FROM "item_templates" WHERE "category" = 'HVAC' AND "item_name" = 'Window AC'
ON CONFLICT ("template_id", "field_key") DO NOTHING;

INSERT INTO "item_templates" ("item_group", "category", "item_name", "code_template", "default_hsn", "default_hsn_by_field", "default_unit", "unit_options", "unit_options_by_field", "default_unit_by_field", "conversion_pairs", "conversion_pairs_by_field", "pending", "hsn_not_applicable", "sort_order", "is_active")
VALUES ('AC', 'HVAC', 'Tower AC', 'TAC/{type}/{operation}/{tonnage}T/{btu}/{starRating}', NULL, NULL, 'Nos.', 'Nos.', NULL, NULL, NULL, NULL, false, false, 74, true)
ON CONFLICT ("category", "item_name") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'type', 'Type', 'select', true, 'Fixed Speed:F; Inverter:I', NULL, false, NULL, false, NULL, NULL, NULL, 1
FROM "item_templates" WHERE "category" = 'HVAC' AND "item_name" = 'Tower AC'
ON CONFLICT ("template_id", "field_key") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'operation', 'Operation Type', 'select', true, 'Cooling:C; Hot & Cold:HC', NULL, false, NULL, false, NULL, NULL, NULL, 2
FROM "item_templates" WHERE "category" = 'HVAC' AND "item_name" = 'Tower AC'
ON CONFLICT ("template_id", "field_key") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'tonnage', 'Tonnage (T)', 'number', true, NULL, 0::numeric(20,6), true, NULL, false, NULL, NULL, NULL, 3
FROM "item_templates" WHERE "category" = 'HVAC' AND "item_name" = 'Tower AC'
ON CONFLICT ("template_id", "field_key") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'btu', 'BTU', 'number', true, NULL, 0::numeric(20,6), true, NULL, false, NULL, NULL, NULL, 4
FROM "item_templates" WHERE "category" = 'HVAC' AND "item_name" = 'Tower AC'
ON CONFLICT ("template_id", "field_key") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'starRating', 'Star Rating', 'number', true, NULL, 0::numeric(20,6), true, NULL, true, NULL, NULL, NULL, 5
FROM "item_templates" WHERE "category" = 'HVAC' AND "item_name" = 'Tower AC'
ON CONFLICT ("template_id", "field_key") DO NOTHING;

INSERT INTO "item_templates" ("item_group", "category", "item_name", "code_template", "default_hsn", "default_hsn_by_field", "default_unit", "unit_options", "unit_options_by_field", "default_unit_by_field", "conversion_pairs", "conversion_pairs_by_field", "pending", "hsn_not_applicable", "sort_order", "is_active")
VALUES ('AC', 'HVAC', 'Cassette AC', 'CAC/{type}/{operation}/{tonnage}T/{btu}/{starRating}', NULL, NULL, 'Nos.', 'Nos.', NULL, NULL, NULL, NULL, false, false, 75, true)
ON CONFLICT ("category", "item_name") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'type', 'Type', 'select', true, 'Fixed Speed:F; Inverter:I', NULL, false, NULL, false, NULL, NULL, NULL, 1
FROM "item_templates" WHERE "category" = 'HVAC' AND "item_name" = 'Cassette AC'
ON CONFLICT ("template_id", "field_key") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'operation', 'Operation Type', 'select', true, 'Cooling:C; Hot & Cold:HC', NULL, false, NULL, false, NULL, NULL, NULL, 2
FROM "item_templates" WHERE "category" = 'HVAC' AND "item_name" = 'Cassette AC'
ON CONFLICT ("template_id", "field_key") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'tonnage', 'Tonnage (T)', 'number', true, NULL, 0::numeric(20,6), true, NULL, false, NULL, NULL, NULL, 3
FROM "item_templates" WHERE "category" = 'HVAC' AND "item_name" = 'Cassette AC'
ON CONFLICT ("template_id", "field_key") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'btu', 'BTU', 'number', true, NULL, 0::numeric(20,6), true, NULL, false, NULL, NULL, NULL, 4
FROM "item_templates" WHERE "category" = 'HVAC' AND "item_name" = 'Cassette AC'
ON CONFLICT ("template_id", "field_key") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'starRating', 'Star Rating', 'number', true, NULL, 0::numeric(20,6), true, NULL, true, NULL, NULL, NULL, 5
FROM "item_templates" WHERE "category" = 'HVAC' AND "item_name" = 'Cassette AC'
ON CONFLICT ("template_id", "field_key") DO NOTHING;

INSERT INTO "item_templates" ("item_group", "category", "item_name", "code_template", "default_hsn", "default_hsn_by_field", "default_unit", "unit_options", "unit_options_by_field", "default_unit_by_field", "conversion_pairs", "conversion_pairs_by_field", "pending", "hsn_not_applicable", "sort_order", "is_active")
VALUES ('AC', 'AC Accessories', 'Threading Rod', 'ThreadRod/{size}', '73110020', NULL, 'Mtrs.', 'Mtrs.', NULL, NULL, 'NONE', NULL, false, false, 76, true)
ON CONFLICT ("category", "item_name") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'size', 'Size', 'select', true, 'M6; M8; M10; M12; M20', NULL, false, NULL, false, NULL, NULL, NULL, 1
FROM "item_templates" WHERE "category" = 'AC Accessories' AND "item_name" = 'Threading Rod'
ON CONFLICT ("template_id", "field_key") DO NOTHING;

INSERT INTO "item_templates" ("item_group", "category", "item_name", "code_template", "default_hsn", "default_hsn_by_field", "default_unit", "unit_options", "unit_options_by_field", "default_unit_by_field", "conversion_pairs", "conversion_pairs_by_field", "pending", "hsn_not_applicable", "sort_order", "is_active")
VALUES ('AC', 'AC Accessories', 'Paint', 'Paint', '73110020', NULL, 'Ltrs.', 'Ltrs.', NULL, NULL, 'NONE', NULL, false, false, 77, true)
ON CONFLICT ("category", "item_name") DO NOTHING;

INSERT INTO "item_templates" ("item_group", "category", "item_name", "code_template", "default_hsn", "default_hsn_by_field", "default_unit", "unit_options", "unit_options_by_field", "default_unit_by_field", "conversion_pairs", "conversion_pairs_by_field", "pending", "hsn_not_applicable", "sort_order", "is_active")
VALUES ('AC', 'AC Accessories', 'Paint Brush', 'PaintBrush', '73110020', NULL, 'Nos.', 'Nos.', NULL, NULL, 'NONE', NULL, false, false, 78, true)
ON CONFLICT ("category", "item_name") DO NOTHING;

INSERT INTO "item_templates" ("item_group", "category", "item_name", "code_template", "default_hsn", "default_hsn_by_field", "default_unit", "unit_options", "unit_options_by_field", "default_unit_by_field", "conversion_pairs", "conversion_pairs_by_field", "pending", "hsn_not_applicable", "sort_order", "is_active")
VALUES ('AC', 'AC Accessories', 'PCB', 'PCB/{type}', '84159000', NULL, 'Nos.', 'Nos.', NULL, NULL, 'NONE', NULL, false, false, 79, true)
ON CONFLICT ("category", "item_name") DO NOTHING;
INSERT INTO "item_template_fields" ("template_id", "field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "max_value", "is_integer", "suffix", "list_column", "visibility_rules", "sort_order")
SELECT id, 'type', 'Type', 'select', true, 'Indoor:I; Outdoor:O', NULL, false, NULL, false, NULL, 'type', NULL, 1
FROM "item_templates" WHERE "category" = 'AC Accessories' AND "item_name" = 'PCB'
ON CONFLICT ("template_id", "field_key") DO NOTHING;
