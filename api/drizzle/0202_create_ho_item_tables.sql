-- Create parent ho_item and child ho_in_out ledger tables for Shared Item Entry & Management,
-- and seed shared.item-entry CRUD permissions.

CREATE TABLE IF NOT EXISTS "ho_item" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"item_code" varchar(100) NOT NULL,
	"item_description" varchar(500) NOT NULL,
	"warehouse" varchar(20) NOT NULL,
	"project_id" bigint REFERENCES "projects"("id") ON DELETE RESTRICT,
	"qty" numeric(20, 2) NOT NULL,
	"price" numeric(20, 2) NOT NULL,
	"created_by" bigint REFERENCES "users"("id") ON DELETE SET NULL,
	"updated_by" bigint REFERENCES "users"("id") ON DELETE SET NULL,
	"created_at" timestamptz NOT NULL DEFAULT now(),
	"updated_at" timestamptz NOT NULL DEFAULT now(),
	CONSTRAINT "chk_ho_item_warehouse" CHECK ("warehouse" IN ('HO', 'Project')),
	CONSTRAINT "chk_ho_item_warehouse_project" CHECK (
		("warehouse" = 'HO' AND "project_id" IS NULL)
		OR ("warehouse" = 'Project' AND "project_id" IS NOT NULL)
	),
	CONSTRAINT "chk_ho_item_qty_nonneg" CHECK ("qty" >= 0),
	CONSTRAINT "chk_ho_item_price_nonneg" CHECK ("price" >= 0)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_ho_item_item_code" ON "ho_item" ("item_code");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_ho_item_warehouse" ON "ho_item" ("warehouse");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_ho_item_project_id" ON "ho_item" ("project_id");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "ho_in_out" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"ho_item_id" bigint NOT NULL REFERENCES "ho_item"("id") ON DELETE CASCADE,
	"movement_type" varchar(10) NOT NULL,
	"qty" numeric(20, 2) NOT NULL,
	"price" numeric(20, 2) NOT NULL,
	"remark" text,
	"created_by" bigint REFERENCES "users"("id") ON DELETE SET NULL,
	"created_at" timestamptz NOT NULL DEFAULT now(),
	CONSTRAINT "chk_ho_in_out_movement_type" CHECK ("movement_type" IN ('IN', 'OUT')),
	CONSTRAINT "chk_ho_in_out_qty_pos" CHECK ("qty" > 0),
	CONSTRAINT "chk_ho_in_out_price_nonneg" CHECK ("price" >= 0)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_ho_in_out_ho_item_id" ON "ho_in_out" ("ho_item_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_ho_in_out_movement_type" ON "ho_in_out" ("movement_type");
--> statement-breakpoint
INSERT INTO "permissions" ("module", "action", "description")
VALUES
	('shared.item-entry', 'read',   'View Shared item entries'),
	('shared.item-entry', 'create', 'Create Shared item entries'),
	('shared.item-entry', 'update', 'Update Shared item entries'),
	('shared.item-entry', 'delete', 'Delete Shared item entries')
ON CONFLICT ("module", "action") DO NOTHING;
