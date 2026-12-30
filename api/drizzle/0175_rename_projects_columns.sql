DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_name = 'projects' AND column_name = 'team_name'
    ) AND NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_name = 'projects' AND column_name = 'team'
    ) THEN
        ALTER TABLE "projects" RENAME COLUMN "team_name" TO "team";
    END IF;
END $$;
--> statement-breakpoint

DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_name = 'projects' AND column_name = 'org_id'
    ) AND NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_name = 'projects' AND column_name = 'organisation_id'
    ) THEN
        ALTER TABLE "projects" RENAME COLUMN "org_id" TO "organisation_id";
    END IF;
END $$;
--> statement-breakpoint

DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_name = 'projects' AND column_name = 'po_upload'
    ) AND NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_name = 'projects' AND column_name = 'po_documents'
    ) THEN
        ALTER TABLE "projects" RENAME COLUMN "po_upload" TO "po_documents";
    END IF;
END $$;
--> statement-breakpoint

DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_name = 'projects' AND column_name = 'po_received_status'
    ) AND NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_name = 'projects' AND column_name = 'sap_po_status'
    ) THEN
        ALTER TABLE "projects" RENAME COLUMN "po_received_status" TO "sap_po_status";
    END IF;
END $$;
--> statement-breakpoint

DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_name = 'projects' AND column_name = 'sap_po_upload'
    ) AND NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_name = 'projects' AND column_name = 'sap_po_documents'
    ) THEN
        ALTER TABLE "projects" RENAME COLUMN "sap_po_upload" TO "sap_po_documents";
    END IF;
END $$;
--> statement-breakpoint

DROP INDEX IF EXISTS "idx_projects_org_id";
--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "idx_projects_org_id"
ON "projects" USING btree ("organisation_id");