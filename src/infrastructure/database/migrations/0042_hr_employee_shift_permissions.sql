BEGIN;

INSERT INTO public.permissions (
  id,
  module_code,
  resource,
  action,
  scope,
  permission_key,
  display_name,
  description,
  is_system
)
SELECT gen_random_uuid(),
       'hr',
       'employee_shift',
       action,
       'tenant',
       'hr.employee_shift.' || action,
       'Employee Shift ' || initcap(action),
       'Manage employee shift assignments',
       false
  FROM unnest(ARRAY['create', 'read', 'update', 'delete']::text[]) AS actions(action)
ON CONFLICT (permission_key) DO NOTHING;

COMMIT;
