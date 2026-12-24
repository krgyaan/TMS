-- Finalize UPS item template under DC (UPS category)

INSERT INTO "item_templates" (
    "item_group", "category", "item_name", "code_template", "default_hsn",
    "default_unit", "unit_options", "conversion_pairs", "pending", "hsn_not_applicable", "sort_order", "is_active"
)
VALUES (
    'DC', 'UPS', 'UPS', 'UPS/{topology}/{phaseConfiguration}/{capacity}', '85044090',
    'Nos.', 'Nos.', 'NONE', false, false, 29, true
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

DELETE FROM "item_template_fields"
WHERE "template_id" = (
    SELECT "id" FROM "item_templates" WHERE "category" = 'UPS' AND "item_name" = 'UPS'
);

INSERT INTO "item_template_fields" (
    "template_id", "field_key", "label", "kind", "is_required", "options",
    "min_value", "min_exclusive", "suffix", "list_column", "sort_order"
)
SELECT
    t."id",
    v."field_key",
    v."label",
    v."kind",
    v."is_required",
    v."options",
    v."min_value",
    v."min_exclusive",
    v."suffix",
    v."list_column",
    v."sort_order"
FROM "item_templates" t
CROSS JOIN (
    VALUES
        (
            'topology',
            'Topology / Type',
            'select',
            true,
            'Offline:OF||Switches to battery operation during power failure.; Line-Interactive:LI||AVR + Battery Backup.; Online (Double Conversion):ON||AC to DC to AC.; Delta Conversion:DC||Online UPS with Delta Conversion Technology.; Modular:M||Rack-based power modules with hot-swappable modules, N+1 redundancy and scalability.',
            NULL::numeric(20, 6),
            false,
            NULL::varchar(40),
            'type',
            1
        ),
        (
            'phaseConfiguration',
            'Phase Configuration',
            'select',
            true,
            '1:1; 3:1; 3:3',
            NULL::numeric(20, 6),
            false,
            NULL::varchar(40),
            NULL::varchar(40),
            2
        ),
        (
            'capacity',
            'Capacity (kVA)',
            'number',
            true,
            NULL::text,
            0::numeric(20, 6),
            true,
            'kVA',
            NULL::varchar(40),
            3
        )
) AS v("field_key", "label", "kind", "is_required", "options", "min_value", "min_exclusive", "suffix", "list_column", "sort_order")
WHERE t."category" = 'UPS' AND t."item_name" = 'UPS';
