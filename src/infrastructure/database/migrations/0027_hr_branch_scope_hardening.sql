-- HR branch scope hardening and workflow metadata alignment.
BEGIN;

ALTER TABLE public.hr_recruitment_requisitions
  ADD COLUMN IF NOT EXISTS branch_id uuid REFERENCES public.branches(id),
  ADD COLUMN IF NOT EXISTS approved_by uuid,
  ADD COLUMN IF NOT EXISTS approved_at timestamptz;

ALTER TABLE public.hr_attendance_import_batches
  ADD COLUMN IF NOT EXISTS branch_id uuid REFERENCES public.branches(id);

ALTER TABLE public.hr_attendance_regularizations
  ADD COLUMN IF NOT EXISTS workflow_instance_id uuid;

ALTER TABLE public.hr_payroll_runs
  ADD COLUMN IF NOT EXISTS approved_by uuid,
  ADD COLUMN IF NOT EXISTS workflow_instance_id uuid;

ALTER TABLE public.hr_payroll_loans
  ADD COLUMN IF NOT EXISTS approved_by uuid,
  ADD COLUMN IF NOT EXISTS approved_at timestamptz,
  ADD COLUMN IF NOT EXISTS workflow_instance_id uuid;

ALTER TABLE public.hr_payroll_loans
  ALTER COLUMN status SET DEFAULT 'PENDING';

ALTER TABLE public.hr_employment_history
  ADD COLUMN IF NOT EXISTS change_type varchar(40),
  ADD COLUMN IF NOT EXISTS previous_value jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS new_value jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS reason text;

CREATE INDEX IF NOT EXISTS ix_hr_recruitment_requisitions_tenant_branch
  ON public.hr_recruitment_requisitions(tenant_id, branch_id);

CREATE INDEX IF NOT EXISTS ix_hr_attendance_import_batches_tenant_branch
  ON public.hr_attendance_import_batches(tenant_id, branch_id);

CREATE INDEX IF NOT EXISTS ix_hr_employees_tenant_branch
  ON public.hr_employees(tenant_id, branch_id)
  WHERE is_deleted = false;

COMMIT;
