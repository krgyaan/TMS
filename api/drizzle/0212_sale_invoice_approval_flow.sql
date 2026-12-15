-- Sale invoice two-stage approval: TL (stage 1) then Accounts (stage 2, replaces Finalize).

ALTER TABLE "sale_invoices" ADD COLUMN IF NOT EXISTS "tl_status" smallint NOT NULL DEFAULT 0;
ALTER TABLE "sale_invoices" ADD COLUMN IF NOT EXISTS "tl_comment" text;
ALTER TABLE "sale_invoices" ADD COLUMN IF NOT EXISTS "tl_feedback" jsonb;
ALTER TABLE "sale_invoices" ADD COLUMN IF NOT EXISTS "accounts_approval_remark" text;

-- Existing approved rows were awaiting Accounts finalization; move them into
-- the new pending-Accounts-approval state (draft + TL approved).
UPDATE "sale_invoices"
SET "status" = 'draft', "tl_status" = 1
WHERE "status" = 'approved';

-- Already-finalized rows are treated as having completed both approval stages.
UPDATE "sale_invoices"
SET "tl_status" = 1
WHERE "status" IN ('invoiced', 'credit_note', 'payment_received', 'completed');

-- Approval permissions, mirroring the PO/VWO approval migration.
INSERT INTO "permissions" ("module", "action", "description")
VALUES
  ('accounts.sale-invoices', 'approve', 'Approve accounts sale invoices'),
  ('ops.sale-invoices', 'approve', 'Approve operations sale invoices')
ON CONFLICT (module, action) DO NOTHING;

INSERT INTO "user_permissions" ("user_id", "permission_id", "granted")
SELECT up."user_id", tgt."id", true
FROM "user_permissions" up
JOIN "permissions" src ON src."id" = up."permission_id"
JOIN "permissions" tgt ON tgt."module" = src."module" AND tgt."action" = 'approve'
WHERE src."action" = 'read'
  AND src."module" IN ('accounts.sale-invoices', 'ops.sale-invoices')
  AND up."granted" = true
ON CONFLICT (user_id, permission_id) DO NOTHING;
