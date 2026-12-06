BEGIN;

CREATE TABLE IF NOT EXISTS public.hr_leave_entitlement_overrides (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  employee_id uuid NOT NULL,
  leave_type_id uuid NOT NULL,
  entitlement_days numeric(10,2) NOT NULL,
  effective_from date NOT NULL,
  effective_to date,
  reason text NOT NULL,
  status varchar(20) NOT NULL DEFAULT 'ACTIVE',
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz
);

ALTER TABLE public.hr_leave_balances
  ADD COLUMN IF NOT EXISTS paid_used numeric(10,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS unpaid_used numeric(10,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS negative_balance numeric(10,2) NOT NULL DEFAULT 0;

ALTER TABLE public.hr_leave_transactions
  ADD COLUMN IF NOT EXISTS balance_category varchar(20) NOT NULL DEFAULT 'PAID';

ALTER TABLE public.hr_leave_entitlement_overrides
  ADD CONSTRAINT ck_hr_leave_override_positive
  CHECK (entitlement_days >= 0),
  ADD CONSTRAINT ck_hr_leave_override_effective
  CHECK (effective_to IS NULL OR effective_to >= effective_from),
  ADD CONSTRAINT ck_hr_leave_override_status
  CHECK (status IN ('ACTIVE','INACTIVE','EXPIRED'));
ALTER TABLE public.hr_leave_entitlement_overrides
  ADD CONSTRAINT fk_hr_leave_override_employee_tenant
  FOREIGN KEY(employee_id, tenant_id) REFERENCES public.hr_employees(id, tenant_id);
ALTER TABLE public.hr_leave_entitlement_overrides
  ADD CONSTRAINT fk_hr_leave_override_type_tenant
  FOREIGN KEY(leave_type_id, tenant_id) REFERENCES public.hr_leave_types(id, tenant_id);

CREATE UNIQUE INDEX IF NOT EXISTS uq_hr_leave_entitlement_override_period
  ON public.hr_leave_entitlement_overrides(tenant_id,employee_id,leave_type_id,effective_from)
  WHERE status='ACTIVE';

CREATE INDEX IF NOT EXISTS ix_hr_leave_entitlement_override_lookup
  ON public.hr_leave_entitlement_overrides
    (tenant_id,employee_id,leave_type_id,effective_from,effective_to,status);

ALTER TABLE public.hr_leave_entitlement_overrides ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hr_leave_entitlement_overrides FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS hr_leave_entitlement_overrides_tenant_policy ON public.hr_leave_entitlement_overrides;
CREATE POLICY hr_leave_entitlement_overrides_tenant_policy
  ON public.hr_leave_entitlement_overrides
  USING (tenant_id = current_setting('app.current_tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.current_tenant_id', true)::uuid);

GRANT SELECT,INSERT,UPDATE ON public.hr_leave_entitlement_overrides TO erp_app;
GRANT SELECT,UPDATE ON public.hr_leave_balances TO erp_app;
GRANT SELECT,INSERT ON public.hr_leave_transactions TO erp_app;

COMMIT;
