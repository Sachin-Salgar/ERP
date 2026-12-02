BEGIN;

ALTER TABLE public.hr_payroll_runs
  ADD COLUMN IF NOT EXISTS prepared_by uuid,
  ADD COLUMN IF NOT EXISTS finalized_by uuid;

ALTER TABLE public.hr_payslips
  ADD COLUMN IF NOT EXISTS release_version integer NOT NULL DEFAULT 0;

ALTER TABLE public.hr_payslips
  ALTER COLUMN status SET DEFAULT 'DRAFT';

UPDATE public.hr_payslips
   SET status = 'DRAFT'
 WHERE status = 'CALCULATED';

ALTER TABLE public.hr_payslips
  ADD CONSTRAINT chk_hr_payslips_release_version CHECK (release_version >= 0);

ALTER TABLE public.hr_payslips
  ADD CONSTRAINT uq_hr_payslips_id_tenant UNIQUE (id, tenant_id);

CREATE TABLE public.hr_payslip_release_policies (
  tenant_id uuid PRIMARY KEY REFERENCES public.tenants(id) ON DELETE CASCADE,
  separation_of_duties_enabled boolean NOT NULL,
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  updated_by uuid NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.hr_payslip_release_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
  payslip_id uuid NOT NULL,
  payroll_run_id uuid NOT NULL,
  payroll_period_id uuid NOT NULL,
  employee_id uuid NOT NULL,
  event_type varchar(20) NOT NULL CHECK (event_type IN ('RELEASED', 'WITHDRAWN')),
  release_version integer NOT NULL CHECK (release_version > 0),
  actor_user_id uuid NOT NULL,
  policy_version integer NOT NULL CHECK (policy_version > 0),
  authorization_context jsonb NOT NULL,
  snapshot jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT fk_hr_payslip_release_history_payslip_tenant
    FOREIGN KEY (payslip_id, tenant_id)
    REFERENCES public.hr_payslips(id, tenant_id) ON DELETE RESTRICT,
  CONSTRAINT fk_hr_payslip_release_history_run_tenant
    FOREIGN KEY (payroll_run_id, tenant_id)
    REFERENCES public.hr_payroll_runs(id, tenant_id) ON DELETE RESTRICT,
  CONSTRAINT fk_hr_payslip_release_history_period_tenant
    FOREIGN KEY (payroll_period_id, tenant_id)
    REFERENCES public.hr_payroll_periods(id, tenant_id) ON DELETE RESTRICT,
  CONSTRAINT fk_hr_payslip_release_history_employee_tenant
    FOREIGN KEY (employee_id, tenant_id)
    REFERENCES public.hr_employees(id, tenant_id) ON DELETE RESTRICT,
  CONSTRAINT uq_hr_payslip_release_history_event
    UNIQUE (tenant_id, payslip_id, release_version, event_type)
);

CREATE INDEX idx_hr_payslip_release_history_period
  ON public.hr_payslip_release_history (tenant_id, employee_id, payroll_period_id, release_version DESC);

CREATE OR REPLACE FUNCTION public.prevent_hr_payslip_release_history_mutation() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'hr_payslip_release_history is append-only';
END;
$$;

DROP TRIGGER IF EXISTS trg_hr_payslip_release_history_no_update
  ON public.hr_payslip_release_history;
CREATE TRIGGER trg_hr_payslip_release_history_no_update
BEFORE UPDATE OR DELETE ON public.hr_payslip_release_history
FOR EACH ROW EXECUTE FUNCTION public.prevent_hr_payslip_release_history_mutation();

ALTER TABLE public.hr_payslip_release_policies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hr_payslip_release_policies FORCE ROW LEVEL SECURITY;
CREATE POLICY hr_payslip_release_policies_tenant_policy
  ON public.hr_payslip_release_policies
  USING (tenant_id = current_setting('app.current_tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.current_tenant_id', true)::uuid);

ALTER TABLE public.hr_payslip_release_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hr_payslip_release_history FORCE ROW LEVEL SECURITY;
CREATE POLICY hr_payslip_release_history_tenant_policy
  ON public.hr_payslip_release_history
  USING (tenant_id = current_setting('app.current_tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.current_tenant_id', true)::uuid);

INSERT INTO public.permissions (
  id, module_code, resource, action, scope, permission_key, display_name, description, is_system
)
VALUES
  (gen_random_uuid(),'hr','payslip','release','branch','hr.payroll.payslip.release','Release Finalized Payslips','Explicitly release finalized and approved payslips to linked employees',false),
  (gen_random_uuid(),'hr','payslip','withdraw','branch','hr.payroll.payslip.withdraw','Withdraw Released Payslips','Withdraw a released payslip while retaining its release history',false),
  (gen_random_uuid(),'hr','payslip_release_policy','read','tenant','hr.payroll.payslip.release_policy.read','Read Payslip Release Policy','Read tenant payslip release policy',false),
  (gen_random_uuid(),'hr','payslip_release_policy','update','tenant','hr.payroll.payslip.release_policy.update','Update Payslip Release Policy','Configure tenant payslip release separation of duties',false)
ON CONFLICT (permission_key) DO UPDATE
SET module_code=EXCLUDED.module_code,
    resource=EXCLUDED.resource,
    action=EXCLUDED.action,
    scope=EXCLUDED.scope,
    display_name=EXCLUDED.display_name,
    description=EXCLUDED.description;

COMMIT;
