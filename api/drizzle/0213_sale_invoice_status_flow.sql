-- Sale invoice lifecycle: Pending TL -> Account Pending -> Draft -> E-Invoiced
-- (Destination flow also: Changes Requested -> Pending TL, Rejected, Credit Note,
-- Payment Received, Completed.)

ALTER TABLE "sale_invoices" ALTER COLUMN "status" SET DEFAULT 'tl_pending';

-- Collapse legacy statuses into the new lifecycle keys.
UPDATE "sale_invoices"
SET "status" = 'tl_pending'
WHERE "status" = 'oe_request';

UPDATE "sale_invoices"
SET "status" = CASE WHEN "tl_status" = 1 THEN 'accounts_pending' ELSE 'tl_pending' END
WHERE "status" = 'draft';

UPDATE "sale_invoices"
SET "status" = 'accounts_pending', "tl_status" = 1
WHERE "status" = 'approved';

UPDATE "sale_invoices"
SET "status" = 'e_invoiced'
WHERE "status" = 'invoiced';
