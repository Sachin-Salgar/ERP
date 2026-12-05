BEGIN;

INSERT INTO public.permissions (
  id, module_code, resource, action, scope, permission_key, display_name, description, is_system
)
VALUES (
  gen_random_uuid(),
  'workflow',
  'configuration',
  'manage',
  'tenant',
  'workflow.configuration.manage',
  'Manage Workflow Configuration',
  'Create, validate, and activate branch-scoped workflow definitions',
  true
)
ON CONFLICT (permission_key) DO UPDATE
SET module_code = EXCLUDED.module_code,
    resource = EXCLUDED.resource,
    action = EXCLUDED.action,
    scope = EXCLUDED.scope,
    display_name = EXCLUDED.display_name,
    description = EXCLUDED.description,
    is_system = EXCLUDED.is_system;

COMMIT;
