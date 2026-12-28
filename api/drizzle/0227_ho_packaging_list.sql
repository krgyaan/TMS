-- Migration: 0227_ho_packaging_list.sql
-- Adds ho_packaging_list parent batch table (PLI### / PLO###) and nullable
-- packaging_list_id + PO-style pricing/tax columns on ho_in_out.
-- Existing ho_in_out rows remain completely intact.

CREATE TABLE IF NOT EXISTS "ho_packaging_list" (
    "id" bigserial PRIMARY KEY NOT NULL,
    "pl_number" varchar(30) NOT NULL,
    "direction" varchar(10) NOT NULL,
    "destination_warehouse" varchar(20),
    "party_type" varchar(20) NOT NULL,
    "vendor_id" bigint REFERENCES "vendor_organizations"("id") ON DELETE SET NULL,
    "project_id" bigint REFERENCES "projects"("id") ON DELETE SET NULL,
    "party_address" text,
    "proof_file_url" text,
    "subtotal_taxable" numeric(20, 2) NOT NULL DEFAULT 0.00,
    "total_gst" numeric(20, 2) NOT NULL DEFAULT 0.00,
    "grand_total" numeric(20, 2) NOT NULL DEFAULT 0.00,
    "created_by" bigint REFERENCES "users"("id") ON DELETE SET NULL,
    "created_at" timestamp with time zone NOT NULL DEFAULT now(),
    CONSTRAINT "chk_ho_packaging_list_direction" CHECK ("direction" IN ('IN', 'OUT')),
    CONSTRAINT "chk_ho_packaging_list_party_type" CHECK ("party_type" IN ('VENDOR', 'PROJECT'))
);

CREATE UNIQUE INDEX IF NOT EXISTS "uq_ho_packaging_list_pl_number" ON "ho_packaging_list" ("pl_number");
CREATE INDEX IF NOT EXISTS "idx_ho_packaging_list_direction" ON "ho_packaging_list" ("direction");
CREATE INDEX IF NOT EXISTS "idx_ho_packaging_list_created_at" ON "ho_packaging_list" ("created_at");

ALTER TABLE "ho_in_out" ADD COLUMN IF NOT EXISTS "packaging_list_id" bigint REFERENCES "ho_packaging_list"("id") ON DELETE SET NULL;
ALTER TABLE "ho_in_out" ADD COLUMN IF NOT EXISTS "hsn_sac" varchar(100);
ALTER TABLE "ho_in_out" ADD COLUMN IF NOT EXISTS "unit" varchar(40);
ALTER TABLE "ho_in_out" ADD COLUMN IF NOT EXISTS "rate" numeric(20, 2);
ALTER TABLE "ho_in_out" ADD COLUMN IF NOT EXISTS "gst_percent" numeric(5, 2);
ALTER TABLE "ho_in_out" ADD COLUMN IF NOT EXISTS "taxable_amount" numeric(20, 2);
ALTER TABLE "ho_in_out" ADD COLUMN IF NOT EXISTS "gst_amount" numeric(20, 2);
ALTER TABLE "ho_in_out" ADD COLUMN IF NOT EXISTS "total_amount" numeric(20, 2);

CREATE INDEX IF NOT EXISTS "idx_ho_in_out_packaging_list_id" ON "ho_in_out" ("packaging_list_id");
