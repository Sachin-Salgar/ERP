BEGIN;

CREATE TABLE IF NOT EXISTS public.hr_leave_calendar_definitions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  code varchar(50) NOT NULL,
  name varchar(150) NOT NULL,
  scope_type varchar(30) NOT NULL DEFAULT 'COMPANY',
  scope_id uuid,
  weekly_off_days integer[] NOT NULL DEFAULT ARRAY[0,6],
  rotational_weekly_offs boolean NOT NULL DEFAULT false,
  optional_holiday_policy varchar(30) NOT NULL DEFAULT 'NOT_WORKING',
  status varchar(20) NOT NULL DEFAULT 'ACTIVE',
  effective_from date,
  effective_to date,
  policy_config jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz
);

CREATE TABLE IF NOT EXISTS public.hr_leave_calendar_assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  employee_id uuid NOT NULL,
  calendar_id uuid NOT NULL,
  effective_from date NOT NULL,
  effective_to date,
  reason text,
  status varchar(20) NOT NULL DEFAULT 'ACTIVE',
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.hr_leave_calendar_holidays (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  calendar_id uuid NOT NULL,
  holiday_date date NOT NULL,
  name varchar(150) NOT NULL,
  holiday_type varchar(30) NOT NULL DEFAULT 'PUBLIC',
  is_optional boolean NOT NULL DEFAULT false,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.hr_leave_calendar_definitions
  ADD CONSTRAINT ck_hr_leave_calendar_scope
  CHECK (scope_type IN ('COMPANY','BRANCH','DEPARTMENT','EMPLOYEE_GROUP')),
  ADD CONSTRAINT ck_hr_leave_calendar_optional_policy
  CHECK (optional_holiday_policy IN ('NOT_WORKING','EMPLOYEE_CHOICE','NONE')),
  ADD CONSTRAINT ck_hr_leave_calendar_status
  CHECK (status IN ('ACTIVE','INACTIVE')),
  ADD CONSTRAINT ck_hr_leave_calendar_effective
  CHECK (effective_to IS NULL OR effective_to >= effective_from);

ALTER TABLE public.hr_leave_calendar_holidays
  ADD CONSTRAINT ck_hr_leave_calendar_holiday_type
  CHECK (holiday_type IN ('PUBLIC','RESTRICTED','OPTIONAL')),
  ADD CONSTRAINT ck_hr_leave_calendar_holiday_optional
  CHECK ((holiday_type='OPTIONAL') = is_optional);

ALTER TABLE public.hr_leave_calendar_assignments
  ADD CONSTRAINT ck_hr_leave_calendar_assignment_effective
  CHECK (effective_to IS NULL OR effective_to >= effective_from),
  ADD CONSTRAINT ck_hr_leave_calendar_assignment_status
  CHECK (status IN ('ACTIVE','INACTIVE','EXPIRED'));

CREATE UNIQUE INDEX IF NOT EXISTS uq_hr_leave_calendar_code
  ON public.hr_leave_calendar_definitions(tenant_id,code);
CREATE UNIQUE INDEX IF NOT EXISTS uq_hr_leave_calendar_holiday
  ON public.hr_leave_calendar_holidays(tenant_id,calendar_id,holiday_date,holiday_type);
CREATE UNIQUE INDEX IF NOT EXISTS uq_hr_leave_calendar_assignment_period
  ON public.hr_leave_calendar_assignments(tenant_id,employee_id,effective_from)
  WHERE status='ACTIVE';
CREATE UNIQUE INDEX IF NOT EXISTS uq_hr_leave_calendar_definition_tenant
  ON public.hr_leave_calendar_definitions(id,tenant_id);

ALTER TABLE public.hr_leave_calendar_assignments
  ADD CONSTRAINT fk_hr_leave_calendar_assignment_employee
  FOREIGN KEY(employee_id, tenant_id) REFERENCES public.hr_employees(id, tenant_id),
  ADD CONSTRAINT fk_hr_leave_calendar_assignment_calendar
  FOREIGN KEY(calendar_id, tenant_id) REFERENCES public.hr_leave_calendar_definitions(id, tenant_id);

ALTER TABLE public.hr_leave_calendar_holidays
  ADD CONSTRAINT fk_hr_leave_calendar_holiday_calendar
  FOREIGN KEY(calendar_id, tenant_id) REFERENCES public.hr_leave_calendar_definitions(id, tenant_id);

ALTER TABLE public.hr_leave_calendar_definitions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hr_leave_calendar_definitions FORCE ROW LEVEL SECURITY;
ALTER TABLE public.hr_leave_calendar_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hr_leave_calendar_assignments FORCE ROW LEVEL SECURITY;
ALTER TABLE public.hr_leave_calendar_holidays ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hr_leave_calendar_holidays FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS hr_leave_calendar_definitions_tenant_policy ON public.hr_leave_calendar_definitions;
CREATE POLICY hr_leave_calendar_definitions_tenant_policy ON public.hr_leave_calendar_definitions
  USING (tenant_id = current_setting('app.current_tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.current_tenant_id', true)::uuid);
DROP POLICY IF EXISTS hr_leave_calendar_assignments_tenant_policy ON public.hr_leave_calendar_assignments;
CREATE POLICY hr_leave_calendar_assignments_tenant_policy ON public.hr_leave_calendar_assignments
  USING (tenant_id = current_setting('app.current_tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.current_tenant_id', true)::uuid);
DROP POLICY IF EXISTS hr_leave_calendar_holidays_tenant_policy ON public.hr_leave_calendar_holidays;
CREATE POLICY hr_leave_calendar_holidays_tenant_policy ON public.hr_leave_calendar_holidays
  USING (tenant_id = current_setting('app.current_tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.current_tenant_id', true)::uuid);

GRANT SELECT,INSERT,UPDATE ON public.hr_leave_calendar_definitions TO erp_app;
GRANT SELECT,INSERT,UPDATE ON public.hr_leave_calendar_assignments TO erp_app;
GRANT SELECT,INSERT,UPDATE ON public.hr_leave_calendar_holidays TO erp_app;

COMMIT;
