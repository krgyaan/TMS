-- Adds the BI Dashboard > Surety Bond permission module.
-- Grants are not backfilled: assign them via the Permissions UI.
-- Admin / Super User keep full access through the built-in bypass in PermissionService.

INSERT INTO "permissions" ("module", "action", "description")
VALUES
	('bi.surety-bond', 'read',   'View surety bond dashboard'),
	('bi.surety-bond', 'create', 'Create surety bond dashboard entries'),
	('bi.surety-bond', 'update', 'Update surety bond dashboard entries'),
	('bi.surety-bond', 'delete', 'Delete surety bond dashboard entries')
ON CONFLICT ("module", "action") DO NOTHING;
