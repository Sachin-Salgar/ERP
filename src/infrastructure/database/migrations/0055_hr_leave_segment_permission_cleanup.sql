BEGIN;

DELETE FROM public.role_permissions
WHERE permission_id IN (
  SELECT id FROM public.permissions
  WHERE permission_key IN (
    'hr.leave_request_segment.read',
    'hr.leave_request_segment.create'
  )
);

DELETE FROM public.user_permissions
WHERE permission_id IN (
  SELECT id FROM public.permissions
  WHERE permission_key IN (
    'hr.leave_request_segment.read',
    'hr.leave_request_segment.create'
  )
);

DELETE FROM public.permissions
WHERE permission_key IN (
  'hr.leave_request_segment.read',
  'hr.leave_request_segment.create'
);

COMMIT;
