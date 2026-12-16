-- Allow cancelled e-invoice history rows while keeping one active e-invoice per
-- sale invoice and document tuple. Cancelled rows retain their IRN for audit.

DROP INDEX IF EXISTS "uq_sandbox_e_invoices_sale_invoice";
DROP INDEX IF EXISTS "uq_sandbox_e_invoices_document";

CREATE UNIQUE INDEX IF NOT EXISTS "uq_sandbox_e_invoices_active_sale_invoice"
    ON "sandbox_e_invoices" ("sale_invoice_id")
    WHERE "status" <> 'cancelled';

CREATE UNIQUE INDEX IF NOT EXISTS "uq_sandbox_e_invoices_active_document"
    ON "sandbox_e_invoices" ("environment", "seller_gstin", "doc_type", "doc_number", "doc_date")
    WHERE "status" <> 'cancelled';

CREATE INDEX IF NOT EXISTS "idx_sandbox_e_invoices_sale_invoice"
    ON "sandbox_e_invoices" ("sale_invoice_id");
