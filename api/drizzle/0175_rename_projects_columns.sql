ALTER TABLE "projects" RENAME COLUMN "team_name" TO "team";--> statement-breakpoint
ALTER TABLE "projects" RENAME COLUMN "org_id" TO "organisation_id";--> statement-breakpoint
ALTER TABLE "projects" RENAME COLUMN "po_upload" TO "po_documents";--> statement-breakpoint
ALTER TABLE "projects" RENAME COLUMN "po_received_status" TO "sap_po_status";--> statement-breakpoint
ALTER TABLE "projects" RENAME COLUMN "sap_po_upload" TO "sap_po_documents";--> statement-breakpoint
DROP INDEX "idx_projects_org_id";--> statement-breakpoint
CREATE INDEX "idx_projects_org_id" ON "projects" USING btree ("organisation_id");