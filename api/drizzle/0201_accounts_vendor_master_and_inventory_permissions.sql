-- Adds the Accounts-area permission modules referenced by the sidebar/pages.
--
-- accounts.vendor-master separates Accounts > Vendor Master from Settings >
-- Vendors (which stays on `master.vendors`). The module was retired in
-- 0148_po_vwo_approve_close_and_invoice_permissions.sql when both areas were
-- collapsed onto `master.vendors`; this re-introduces it as a distinct grant.
--
-- accounts.inventory is already checked by the Accounts > Inventory sidebar
-- entry (web/src/lib/nav-config.ts) but was never seeded, so it could not be
-- granted to anyone.
--
-- No grants are backfilled: assign these in the Permissions UI. Admin / Super
-- User keep full access through the built-in bypass in PermissionService.

INSERT INTO "permissions" ("module", "action", "description")
VALUES
	('accounts.vendor-master', 'read',   'View Accounts vendor master'),
	('accounts.vendor-master', 'create', 'Create Accounts vendor master records'),
	('accounts.vendor-master', 'update', 'Edit Accounts vendor master records'),
	('accounts.vendor-master', 'delete', 'Delete Accounts vendor master records'),
	('accounts.inventory',     'read',   'View Accounts inventory')
ON CONFLICT ("module", "action") DO NOTHING;
