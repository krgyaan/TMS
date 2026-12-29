-- Rename the post-Accounts-approval Sale Invoice status to "approved".
-- The "draft" status is now reserved for pre-plan Sale Invoices created
-- without BOQ / PO / inventory item mapping.
UPDATE sale_invoices
SET status = 'approved'
WHERE status = 'draft';
