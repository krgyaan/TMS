-- Normalize existing pending sale invoice placeholders to VE/T/YY-YY/xxxx
-- using the invoice date (financial year starts 1 April).
WITH pending AS (
    SELECT
        id,
        COALESCE(invoice_date, created_at::date) AS doc_date
    FROM "sale_invoices"
    WHERE invoice_number LIKE 'SI/PENDING/%'
)
UPDATE "sale_invoices" AS si
SET
    invoice_number = 'VE/T/'
        || to_char(
            make_date(
                CASE
                    WHEN EXTRACT(MONTH FROM p.doc_date) >= 4
                        THEN EXTRACT(YEAR FROM p.doc_date)::int
                    ELSE EXTRACT(YEAR FROM p.doc_date)::int - 1
                END,
                4,
                1
            ),
            'YY'
        )
        || '-'
        || to_char(
            make_date(
                CASE
                    WHEN EXTRACT(MONTH FROM p.doc_date) >= 4
                        THEN EXTRACT(YEAR FROM p.doc_date)::int + 1
                    ELSE EXTRACT(YEAR FROM p.doc_date)::int
                END,
                4,
                1
            ),
            'YY'
        )
        || '/xxxx',
    updated_at = now()
FROM pending p
WHERE si.id = p.id;
