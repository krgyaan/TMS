-- 4-Table Item Master Refactor
-- 1. Create normalized inventory_item_specifications table
CREATE TABLE IF NOT EXISTS "inventory_item_specifications" (
    "id" bigserial PRIMARY KEY NOT NULL,
    "item_id" bigint NOT NULL REFERENCES "inventory_items"("id") ON DELETE CASCADE,
    "spec_key" varchar(80) NOT NULL,
    "spec_value" varchar(255) NOT NULL,
    "numeric_value" numeric(20, 6),
    "unit_suffix" varchar(40),
    "created_at" timestamp with time zone DEFAULT now() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS "inventory_item_specs_item_key_uidx"
    ON "inventory_item_specifications" ("item_id", "spec_key");

CREATE INDEX IF NOT EXISTS "inventory_item_specs_key_value_idx"
    ON "inventory_item_specifications" ("spec_key", "spec_value");

-- 2. Backfill existing inventory_items.specifications JSONB into inventory_item_specifications
DO $$
BEGIN
    IF EXISTS (
        SELECT 1
        FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'inventory_items'
          AND column_name = 'specifications'
    ) THEN
        INSERT INTO "inventory_item_specifications" ("item_id", "spec_key", "spec_value", "numeric_value")
        SELECT
            i."id",
            kv."key",
            left(trim(kv."value"), 255),
            CASE
                WHEN trim(kv."value") ~ '^[0-9]+(\.[0-9]+)?$' THEN trim(kv."value")::numeric(20, 6)
                ELSE NULL
            END
        FROM "inventory_items" i
        CROSS JOIN LATERAL jsonb_each_text(COALESCE(i."specifications", '{}'::jsonb)) AS kv("key", "value")
        WHERE trim(COALESCE(kv."value", '')) <> ''
        ON CONFLICT ("item_id", "spec_key") DO UPDATE
        SET
            "spec_value" = EXCLUDED."spec_value",
            "numeric_value" = EXCLUDED."numeric_value",
            "updated_at" = now();
    END IF;
END $$;

-- 3. Drop legacy JSONB columns from inventory_items
ALTER TABLE "inventory_items" DROP COLUMN IF EXISTS "specifications";
ALTER TABLE "inventory_items" DROP COLUMN IF EXISTS "conversion";

-- 4. Create item_templates table (Catalog items & categories)
CREATE TABLE IF NOT EXISTS "item_templates" (
    "id" bigserial PRIMARY KEY NOT NULL,
    "item_group" varchar(20) NOT NULL,
    "category" varchar(80) NOT NULL,
    "item_name" varchar(120) NOT NULL,
    "code_template" varchar(200),
    "default_hsn" varchar(30),
    "default_hsn_by_field" jsonb,
    "default_unit" varchar(80),
    "unit_options" text,
    "unit_options_by_field" jsonb,
    "default_unit_by_field" jsonb,
    "conversion_pairs" text,
    "conversion_pairs_by_field" jsonb,
    "pending" boolean DEFAULT false NOT NULL,
    "hsn_not_applicable" boolean DEFAULT false NOT NULL,
    "sort_order" integer DEFAULT 0 NOT NULL,
    "is_active" boolean DEFAULT true NOT NULL,
    "created_at" timestamp with time zone DEFAULT now() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS "item_templates_category_item_uidx"
    ON "item_templates" ("category", "item_name");

CREATE INDEX IF NOT EXISTS "item_templates_group_category_idx"
    ON "item_templates" ("item_group", "category");

-- 5. Create item_template_fields table (Dynamic specification fields & dropdown options)
CREATE TABLE IF NOT EXISTS "item_template_fields" (
    "id" bigserial PRIMARY KEY NOT NULL,
    "template_id" bigint NOT NULL REFERENCES "item_templates"("id") ON DELETE CASCADE,
    "field_key" varchar(80) NOT NULL,
    "label" varchar(120) NOT NULL,
    "kind" varchar(20) NOT NULL,
    "is_required" boolean DEFAULT false NOT NULL,
    "options" text,
    "min_value" numeric(20, 6),
    "min_exclusive" boolean DEFAULT false NOT NULL,
    "max_value" numeric(20, 6),
    "is_integer" boolean DEFAULT false NOT NULL,
    "suffix" varchar(40),
    "list_column" varchar(40),
    "visibility_rules" text,
    "sort_order" integer DEFAULT 0 NOT NULL,
    "created_at" timestamp with time zone DEFAULT now() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS "item_template_fields_template_key_uidx"
    ON "item_template_fields" ("template_id", "field_key");

CREATE INDEX IF NOT EXISTS "item_template_fields_template_sort_idx"
    ON "item_template_fields" ("template_id", "sort_order");
