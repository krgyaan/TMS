INSERT INTO "permissions" ("module", "action", "description") VALUES
  -- CRM Happy Calling
  ('crm.happy_calling', 'create', 'Create happy calling entries'),
  ('crm.happy_calling', 'read', 'View happy calling entries'),
  ('crm.happy_calling', 'update', 'Edit happy calling entries'),
  ('crm.happy_calling', 'delete', 'Delete happy calling entries'),

  -- Accounts Insurance
  ('accounts.insurance', 'create', 'Create insurance policies'),
  ('accounts.insurance', 'read', 'View insurance policies'),
  ('accounts.insurance', 'update', 'Edit insurance policies'),
  ('accounts.insurance', 'delete', 'Delete insurance policies'),

  -- Accounts TDS Returns
  ('accounts.tds-returns', 'read', 'View TDS returns'),

  -- Operations BI Requests
  ('ops.bi-requests', 'read', 'View operations BI requests'),

  -- Accounts Checklist Admin
  ('accounts.checklist-admin', 'delete', 'Delete checklist admin entries'),

  -- Accounts Imprest Admin
  ('accounts.imprest-admin', 'read', 'View imprest admin'),
  ('accounts.imprest-admin', 'update', 'Update imprest admin entries'),
  ('accounts.imprest-admin', 'delete', 'Delete imprest admin entries'),

  -- Services Feedback
  ('services.feedbacks', 'read', 'View service feedback'),

  -- HRMS Office Inventory
  ('hrms.office-inventory', 'read', 'View HRMS office inventory')
ON CONFLICT ("module", "action") DO NOTHING;
