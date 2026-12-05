BEGIN;

CREATE UNIQUE INDEX IF NOT EXISTS ux_hr_attendance_provider_event
  ON public.hr_attendance_punches (
    tenant_id,
    employee_id,
    direction,
    source,
    device_reference
  )
  WHERE device_reference IS NOT NULL;

COMMIT;
