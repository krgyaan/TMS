-- Add Common team group (id = 9) and assign Common category templates to item_group = 'Common'

INSERT INTO "teams" ("id", "name")
VALUES (9, 'Common')
ON CONFLICT ("id") DO NOTHING;
--> statement-breakpoint

SELECT setval(
    pg_get_serial_sequence('teams', 'id'),
    GREATEST(COALESCE((SELECT MAX("id") FROM "teams"), 1), 9),
    true
);
--> statement-breakpoint

UPDATE "item_templates"
SET "item_group" = 'Common', "updated_at" = now()
WHERE "category" = 'Common';
