-- Sandbox.co.in integration: API audit log and GST e-invoice state per sale invoice.

CREATE TABLE IF NOT EXISTS "sandbox_api_logs" (
    "id" bigserial NOT NULL PRIMARY KEY,
    "environment" varchar(20) NOT NULL,
    "operation" varchar(100) NOT NULL,
    "endpoint" varchar(255) NOT NULL,
    "method" varchar(10) NOT NULL,
    "status" varchar(20) NOT NULL,
    "http_status" integer,
    "latency_ms" integer,
    "provider_transaction_id" varchar(100),
    "error_code" varchar(50),
    "error_message" text,
    "created_at" timestamp with time zone NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "idx_sandbox_api_logs_operation" ON "sandbox_api_logs" ("operation", "created_at");
CREATE INDEX IF NOT EXISTS "idx_sandbox_api_logs_status" ON "sandbox_api_logs" ("status", "created_at");

CREATE TABLE IF NOT EXISTS "sandbox_e_invoices" (
    "id" bigserial NOT NULL PRIMARY KEY,
    "sale_invoice_id" bigint NOT NULL REFERENCES "sale_invoices"("id") ON DELETE CASCADE,
    "environment" varchar(20) NOT NULL,
    "seller_gstin" varchar(15) NOT NULL,
    "doc_type" varchar(10) NOT NULL DEFAULT 'INV',
    "doc_number" varchar(255) NOT NULL,
    "doc_date" date NOT NULL,
    "buyer_gstin" varchar(15),
    "status" varchar(20) NOT NULL DEFAULT 'pending',
    "irn" varchar(64),
    "ack_no" varchar(30),
    "ack_date" varchar(30),
    "signed_invoice" text,
    "signed_qr" text,
    "provider_transaction_id" varchar(100),
    "error_code" varchar(50),
    "error_message" text,
    "attempts" integer NOT NULL DEFAULT 0,
    "generated_at" timestamp with time zone,
    "cancelled_at" timestamp with time zone,
    "created_at" timestamp with time zone NOT NULL DEFAULT now(),
    "updated_at" timestamp with time zone NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS "uq_sandbox_e_invoices_sale_invoice" ON "sandbox_e_invoices" ("sale_invoice_id");
CREATE UNIQUE INDEX IF NOT EXISTS "uq_sandbox_e_invoices_document" ON "sandbox_e_invoices" ("environment", "seller_gstin", "doc_type", "doc_number", "doc_date");
CREATE INDEX IF NOT EXISTS "idx_sandbox_e_invoices_status" ON "sandbox_e_invoices" ("status", "created_at");
CREATE INDEX IF NOT EXISTS "idx_sandbox_e_invoices_irn" ON "sandbox_e_invoices" ("irn");
