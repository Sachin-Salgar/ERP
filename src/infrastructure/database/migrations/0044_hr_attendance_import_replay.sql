BEGIN;

CREATE UNIQUE INDEX IF NOT EXISTS ux_hr_attendance_punch_replay
  ON public.hr_attendance_punches (tenant_id, employee_id, direction, punched_at);

CREATE UNIQUE INDEX IF NOT EXISTS ux_hr_attendance_import_external_reference
  ON public.hr_attendance_import_rows (tenant_id, employee_id, punch_at, direction, external_reference)
  WHERE external_reference IS NOT NULL;

COMMIT;
