-- Vendor PO/VWO recipients now store who added them:
--   { "tl": [...], "accounts": [...] }
-- Older rows hold a flat array, which is treated as the TL's list.

UPDATE "purchase_orders"
SET "vendor_send_emails" = jsonb_build_object('tl', "vendor_send_emails", 'accounts', '[]'::jsonb)
WHERE jsonb_typeof("vendor_send_emails") = 'array';

UPDATE "purchase_orders"
SET "vendor_send_numbers" = jsonb_build_object('tl', "vendor_send_numbers", 'accounts', '[]'::jsonb)
WHERE jsonb_typeof("vendor_send_numbers") = 'array';

ALTER TABLE "purchase_orders" ALTER COLUMN "vendor_send_emails" SET DEFAULT '{"tl": [], "accounts": []}'::jsonb;
ALTER TABLE "purchase_orders" ALTER COLUMN "vendor_send_numbers" SET DEFAULT '{"tl": [], "accounts": []}'::jsonb;

UPDATE "vendor_work_orders"
SET "vendor_send_emails" = jsonb_build_object('tl', "vendor_send_emails", 'accounts', '[]'::jsonb)
WHERE jsonb_typeof("vendor_send_emails") = 'array';

UPDATE "vendor_work_orders"
SET "vendor_send_numbers" = jsonb_build_object('tl', "vendor_send_numbers", 'accounts', '[]'::jsonb)
WHERE jsonb_typeof("vendor_send_numbers") = 'array';

ALTER TABLE "vendor_work_orders" ALTER COLUMN "vendor_send_emails" SET DEFAULT '{"tl": [], "accounts": []}'::jsonb;
ALTER TABLE "vendor_work_orders" ALTER COLUMN "vendor_send_numbers" SET DEFAULT '{"tl": [], "accounts": []}'::jsonb;
