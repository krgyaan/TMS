INSERT INTO "permissions" ("module", "action", "description")
VALUES ('accounts.purchase-invoices', 'approve', 'Approve accounts purchase invoices')
ON CONFLICT ("module", "action") DO NOTHING;
