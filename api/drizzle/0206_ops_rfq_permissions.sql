-- Adds the Operations RFQ permission module.
-- Grants are not backfilled: assign them via the Permissions UI.
-- Admin / Super User keep full access through the built-in bypass in PermissionService.
--
-- Delete is intentionally omitted: Operations RFQs cannot be deleted once sent
-- (they carry vendor quotations). Mistakes are corrected by editing the RFQ.

INSERT INTO "permissions" ("module", "action", "description")
VALUES
	('ops.rfqs', 'read',   'View project RFQs'),
	('ops.rfqs', 'create', 'Send project RFQs'),
	('ops.rfqs', 'update', 'Edit project RFQs')
ON CONFLICT ("module", "action") DO NOTHING;
