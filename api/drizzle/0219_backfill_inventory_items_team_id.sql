-- Backfill inventory_items.team_id from item_templates.item_group (with category/item_name fallback) -> teams.id

UPDATE "inventory_items" i
SET
    "team_id" = t."id",
    "updated_at" = now()
FROM "teams" t
WHERE i."team_id" IS NULL
  AND t."name" = COALESCE(
      (
          SELECT tmpl."item_group"
          FROM "item_templates" tmpl
          WHERE tmpl."item_name" = i."item_name"
            AND (i."category" IS NULL OR tmpl."category" = i."category")
          ORDER BY CASE WHEN tmpl."category" = i."category" THEN 0 ELSE 1 END
          LIMIT 1
      ),
      CASE
          WHEN i."category" IN ('AC Accessories', 'HVAC') THEN 'AC'
          ELSE 'DC'
      END
  );
