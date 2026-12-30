ALTER TABLE "wo_basic_details" ADD COLUMN "boq_breakup" jsonb;--> statement-breakpoint
ALTER TABLE "wo_basic_details" ADD COLUMN "swot_strengths" text;--> statement-breakpoint
ALTER TABLE "wo_basic_details" ADD COLUMN "swot_weaknesses" text;--> statement-breakpoint
ALTER TABLE "wo_basic_details" ADD COLUMN "swot_opportunities" text;--> statement-breakpoint
ALTER TABLE "wo_basic_details" ADD COLUMN "swot_threats" text;--> statement-breakpoint
UPDATE "wo_basic_details" AS b
SET
	"swot_strengths" = COALESCE(NULLIF(b."swot_strengths", ''), d."swot_strengths"),
	"swot_weaknesses" = COALESCE(NULLIF(b."swot_weaknesses", ''), d."swot_weaknesses"),
	"swot_opportunities" = COALESCE(NULLIF(b."swot_opportunities", ''), d."swot_opportunities"),
	"swot_threats" = COALESCE(NULLIF(b."swot_threats", ''), d."swot_threats")
FROM "wo_details" AS d
WHERE d."wo_basic_detail_id" = b."id"
	AND (
		(COALESCE(b."swot_strengths", '') = '' AND COALESCE(d."swot_strengths", '') <> '')
		OR (COALESCE(b."swot_weaknesses", '') = '' AND COALESCE(d."swot_weaknesses", '') <> '')
		OR (COALESCE(b."swot_opportunities", '') = '' AND COALESCE(d."swot_opportunities", '') <> '')
		OR (COALESCE(b."swot_threats", '') = '' AND COALESCE(d."swot_threats", '') <> '')
	);--> statement-breakpoint
ALTER TABLE "wo_details" DROP COLUMN "swot_strengths";--> statement-breakpoint
ALTER TABLE "wo_details" DROP COLUMN "swot_weaknesses";--> statement-breakpoint
ALTER TABLE "wo_details" DROP COLUMN "swot_opportunities";--> statement-breakpoint
ALTER TABLE "wo_details" DROP COLUMN "swot_threats";