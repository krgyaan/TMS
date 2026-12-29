-- Item-level purchase invoice receipts so partial receipts can be tracked
-- across multiple invoices against the same PO / Vendor Work Order.
CREATE TABLE IF NOT EXISTS purchase_invoice_items (
  id bigserial PRIMARY KEY,
  purchase_invoice_id bigint NOT NULL REFERENCES project_purchase_invoices(id) ON DELETE CASCADE,
  purchase_order_product_id bigint REFERENCES purchase_order_products(id) ON DELETE SET NULL,
  vendor_work_order_item_id bigint REFERENCES vendor_work_order_items(id) ON DELETE SET NULL,
  description text,
  hsn_sac varchar(100),
  unit varchar(20),
  qty_received numeric(10, 2) NOT NULL,
  rate numeric(12, 2) NOT NULL,
  gst_rate numeric(5, 2) NOT NULL,
  taxable_amount numeric(14, 2) NOT NULL,
  gst_amount numeric(14, 2) NOT NULL,
  total_amount numeric(14, 2) NOT NULL,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_pii_invoice_id ON purchase_invoice_items (purchase_invoice_id);
CREATE INDEX IF NOT EXISTS idx_pii_po_product_id ON purchase_invoice_items (purchase_order_product_id);
CREATE INDEX IF NOT EXISTS idx_pii_vwo_item_id ON purchase_invoice_items (vendor_work_order_item_id);

-- Existing invoices have no line-level allocations. Treat existing PO items as
-- fully received on the earliest invoice for each PO that already has one.
INSERT INTO purchase_invoice_items (
  purchase_invoice_id,
  purchase_order_product_id,
  description,
  hsn_sac,
  unit,
  qty_received,
  rate,
  gst_rate,
  taxable_amount,
  gst_amount,
  total_amount
)
SELECT
  first_invoice.id,
  pop.id,
  pop.description,
  pop.hsn_sac,
  pop.unit,
  pop.qty,
  pop.rate,
  pop.gst_rate,
  pop.taxable_amount,
  pop.gst_amount,
  pop.total_amount
FROM purchase_order_products pop
JOIN LATERAL (
  SELECT pi.id
  FROM project_purchase_invoices pi
  WHERE pi.purchase_order_id = pop.purchase_order_id
    AND pi.vendor_work_order_id IS NULL
  ORDER BY pi.id ASC
  LIMIT 1
) first_invoice ON true
WHERE NOT EXISTS (
  SELECT 1 FROM purchase_invoice_items existing
  WHERE existing.purchase_order_product_id = pop.id
);

-- Same backfill for Vendor Work Order items.
INSERT INTO purchase_invoice_items (
  purchase_invoice_id,
  vendor_work_order_item_id,
  description,
  hsn_sac,
  unit,
  qty_received,
  rate,
  gst_rate,
  taxable_amount,
  gst_amount,
  total_amount
)
SELECT
  first_invoice.id,
  vwoi.id,
  vwoi.description,
  vwoi.hsn_sac,
  NULL,
  vwoi.qty,
  vwoi.rate,
  vwoi.gst_rate,
  vwoi.taxable_amount,
  vwoi.gst_amount,
  vwoi.total_amount
FROM vendor_work_order_items vwoi
JOIN LATERAL (
  SELECT pi.id
  FROM project_purchase_invoices pi
  WHERE pi.vendor_work_order_id = vwoi.vendor_work_order_id
    AND pi.purchase_order_id IS NULL
  ORDER BY pi.id ASC
  LIMIT 1
) first_invoice ON true
WHERE NOT EXISTS (
  SELECT 1 FROM purchase_invoice_items existing
  WHERE existing.vendor_work_order_item_id = vwoi.id
);
