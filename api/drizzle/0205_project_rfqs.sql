-- Project-scoped RFQs (Operations).
--
-- An RFQ now belongs to exactly one scope:
--   * tender_id  -> Tendering RFQ (existing behaviour)
--   * project_id -> Operations RFQ (new)
--
-- `tender_id` is relaxed to nullable so Operations RFQs are automatically
-- excluded from every tender-scoped query (dashboards, timers, OEM reports,
-- bid-submission gates). The check constraint enforces exactly one scope.
--
-- `created_by` records which Operations user sent the RFQ; existing tender
-- RFQs keep NULL.

ALTER TABLE "rfqs" ALTER COLUMN "tender_id" DROP NOT NULL;--> statement-breakpoint

ALTER TABLE "rfqs" ADD COLUMN "project_id" bigint;--> statement-breakpoint
ALTER TABLE "rfqs" ADD COLUMN "created_by" bigint;--> statement-breakpoint

ALTER TABLE "rfqs" ADD CONSTRAINT "rfqs_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rfqs" ADD CONSTRAINT "rfqs_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint

CREATE INDEX "idx_rfqs_project_id" ON "rfqs" USING btree ("project_id");--> statement-breakpoint

ALTER TABLE "rfqs" ADD CONSTRAINT "rfqs_scope_check" CHECK (("tender_id" IS NULL) <> ("project_id" IS NULL));
