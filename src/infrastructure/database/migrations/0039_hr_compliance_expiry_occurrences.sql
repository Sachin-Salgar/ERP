BEGIN;

ALTER TABLE public.hr_compliance_tasks
  ADD COLUMN IF NOT EXISTS source_type varchar(40),
  ADD COLUMN IF NOT EXISTS source_id uuid,
  ADD COLUMN IF NOT EXISTS expiry_date date;

CREATE UNIQUE INDEX IF NOT EXISTS ux_hr_compliance_task_expiry_occurrence
  ON public.hr_compliance_tasks (tenant_id, task_type, source_type, source_id, expiry_date)
  WHERE source_type IS NOT NULL AND source_id IS NOT NULL AND expiry_date IS NOT NULL;

COMMIT;
