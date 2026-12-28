INSERT INTO "permissions" ("module", "action", "description") VALUES
  ('ops.delivery-challans', 'create', 'Create ops delivery challans'),
  ('ops.delivery-challans', 'read', 'View ops delivery challans'),
  ('ops.delivery-challans', 'update', 'Update ops delivery challans'),
  ('ops.delivery-challans', 'delete', 'Delete ops delivery challans'),
  ('ops.delivery-challans', 'approve', 'Approve ops delivery challans'),
  ('accounts.delivery-challans', 'create', 'Create accounts delivery challans'),
  ('accounts.delivery-challans', 'read', 'View accounts delivery challans'),
  ('accounts.delivery-challans', 'update', 'Update accounts delivery challans'),
  ('accounts.delivery-challans', 'delete', 'Delete accounts delivery challans'),
  ('accounts.delivery-challans', 'approve', 'Approve accounts delivery challans')
ON CONFLICT DO NOTHING;
