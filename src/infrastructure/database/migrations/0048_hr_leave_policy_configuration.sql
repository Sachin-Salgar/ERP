BEGIN;

CREATE TABLE IF NOT EXISTS public.hr_leave_standard_catalog (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code varchar(50) NOT NULL UNIQUE,
  name varchar(100) NOT NULL,
  category varchar(50) NOT NULL,
  paid boolean NOT NULL DEFAULT true,
  default_entitlement numeric(10,2) NOT NULL DEFAULT 0,
  default_accrual_method varchar(30) NOT NULL DEFAULT 'ANNUAL',
  status varchar(20) NOT NULL DEFAULT 'ACTIVE',
  created_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.hr_leave_standard_catalog
  (code,name,category,paid,default_entitlement,default_accrual_method,status)
VALUES
  ('ANNUAL','Annual Leave','PAID',true,12,'ANNUAL','ACTIVE'),
  ('SICK','Sick Leave','PAID',true,12,'ANNUAL','ACTIVE'),
  ('CASUAL','Casual Leave','PAID',true,7,'ANNUAL','ACTIVE'),
  ('MATERNITY','Maternity Leave','PAID',true,180,'ANNUAL','ACTIVE'),
  ('PATERNITY','Paternity Leave','PAID',true,15,'ANNUAL','ACTIVE'),
  ('COMP_OFF','Compensatory Off','PAID',true,0,'NONE','ACTIVE'),
  ('LWP','Leave Without Pay','UNPAID',false,0,'NONE','ACTIVE')
ON CONFLICT(code) DO UPDATE SET
  name=EXCLUDED.name,
  category=EXCLUDED.category,
  paid=EXCLUDED.paid,
  default_entitlement=EXCLUDED.default_entitlement,
  default_accrual_method=EXCLUDED.default_accrual_method,
  status=EXCLUDED.status;

ALTER TABLE public.hr_leave_types
  ADD COLUMN IF NOT EXISTS is_standard boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS standard_code varchar(50),
  ADD COLUMN IF NOT EXISTS entitlement_method varchar(30) NOT NULL DEFAULT 'FIXED',
  ADD COLUMN IF NOT EXISTS periodic_accrual_days numeric(10,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS employee_specific_entitlement boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS employee_entitlement_config jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS leave_year_code varchar(50),
  ADD COLUMN IF NOT EXISTS leave_year_start_month integer,
  ADD COLUMN IF NOT EXISTS leave_year_start_day integer,
  ADD COLUMN IF NOT EXISTS pro_rata_joining_method varchar(30) NOT NULL DEFAULT 'NONE',
  ADD COLUMN IF NOT EXISTS pro_rata_leaving_method varchar(30) NOT NULL DEFAULT 'NONE',
  ADD COLUMN IF NOT EXISTS pro_rata_rounding varchar(30) NOT NULL DEFAULT 'NONE',
  ADD COLUMN IF NOT EXISTS carry_forward_mode varchar(30) NOT NULL DEFAULT 'NONE',
  ADD COLUMN IF NOT EXISTS carry_forward_expiry_months integer,
  ADD COLUMN IF NOT EXISTS encashment_mode varchar(30) NOT NULL DEFAULT 'NONE',
  ADD COLUMN IF NOT EXISTS insufficient_balance_mode varchar(30) NOT NULL DEFAULT 'REJECT',
  ADD COLUMN IF NOT EXISTS max_negative_balance numeric(10,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS lwp_leave_type_id uuid,
  ADD COLUMN IF NOT EXISTS allow_half_day boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS allow_hourly boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS min_duration_days numeric(10,2),
  ADD COLUMN IF NOT EXISTS max_duration_days numeric(10,2),
  ADD COLUMN IF NOT EXISTS advance_notice_days integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS max_consecutive_days numeric(10,2),
  ADD COLUMN IF NOT EXISTS effective_from date,
  ADD COLUMN IF NOT EXISTS effective_to date,
  ADD COLUMN IF NOT EXISTS policy_config jsonb NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE public.hr_leave_policies
  ADD COLUMN IF NOT EXISTS leave_year_code varchar(50),
  ADD COLUMN IF NOT EXISTS leave_year_start_month integer,
  ADD COLUMN IF NOT EXISTS leave_year_start_day integer,
  ADD COLUMN IF NOT EXISTS employee_group_config jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS workflow_config jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS restriction_config jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS effective_from date,
  ADD COLUMN IF NOT EXISTS effective_to date,
  ADD COLUMN IF NOT EXISTS version integer NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS policy_config jsonb NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE public.hr_leave_types
  ADD CONSTRAINT ck_hr_leave_entitlement_method
  CHECK (entitlement_method IN ('FIXED','PERIODIC','EMPLOYEE_SPECIFIC')),
  ADD CONSTRAINT ck_hr_leave_pro_rata_joining
  CHECK (pro_rata_joining_method IN ('NONE','FULL','MONTHLY','DAILY','WORKING_DAYS')),
  ADD CONSTRAINT ck_hr_leave_pro_rata_leaving
  CHECK (pro_rata_leaving_method IN ('NONE','FULL','MONTHLY','DAILY','WORKING_DAYS')),
  ADD CONSTRAINT ck_hr_leave_rounding
  CHECK (pro_rata_rounding IN ('NONE','UP','DOWN','NEAREST')),
  ADD CONSTRAINT ck_hr_leave_carry_mode
  CHECK (carry_forward_mode IN ('NONE','FULL','LIMITED','LIMITED_EXPIRY')),
  ADD CONSTRAINT ck_hr_leave_encashment_mode
  CHECK (encashment_mode IN ('NONE','MANUAL','AUTOMATIC','APPROVAL')),
  ADD CONSTRAINT ck_hr_leave_insufficient_mode
  CHECK (insufficient_balance_mode IN ('REJECT','NEGATIVE','LWP')),
  ADD CONSTRAINT ck_hr_leave_negative_limit
  CHECK (max_negative_balance >= 0),
  ADD CONSTRAINT ck_hr_leave_year_start_month
  CHECK (leave_year_start_month IS NULL OR (leave_year_start_month BETWEEN 1 AND 12)),
  ADD CONSTRAINT ck_hr_leave_year_start_day
  CHECK (leave_year_start_day IS NULL OR (leave_year_start_day BETWEEN 1 AND 31)),
  ADD CONSTRAINT ck_hr_leave_duration
  CHECK (min_duration_days IS NULL OR min_duration_days >= 0),
  ADD CONSTRAINT ck_hr_leave_max_duration
  CHECK (max_duration_days IS NULL OR max_duration_days >= 0);

ALTER TABLE public.hr_leave_policies
  ADD CONSTRAINT ck_hr_leave_policy_year_start_month
  CHECK (leave_year_start_month IS NULL OR (leave_year_start_month BETWEEN 1 AND 12)),
  ADD CONSTRAINT ck_hr_leave_policy_year_start_day
  CHECK (leave_year_start_day IS NULL OR (leave_year_start_day BETWEEN 1 AND 31));

CREATE UNIQUE INDEX IF NOT EXISTS uq_hr_leave_standard_code_per_tenant
  ON public.hr_leave_types(tenant_id, standard_code)
  WHERE is_standard=true AND standard_code IS NOT NULL;

CREATE INDEX IF NOT EXISTS ix_hr_leave_types_policy_effective
  ON public.hr_leave_types(tenant_id,status,effective_from,effective_to);

CREATE INDEX IF NOT EXISTS ix_hr_leave_policies_effective
  ON public.hr_leave_policies(tenant_id,leave_type_id,status,effective_from,effective_to);

ALTER TABLE public.hr_leave_standard_catalog ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hr_leave_standard_catalog FORCE ROW LEVEL SECURITY;
CREATE POLICY hr_leave_standard_catalog_read ON public.hr_leave_standard_catalog
  FOR SELECT USING (true);

GRANT SELECT ON public.hr_leave_standard_catalog TO erp_app;
GRANT SELECT,INSERT,UPDATE ON public.hr_leave_types TO erp_app;
GRANT SELECT,INSERT,UPDATE ON public.hr_leave_policies TO erp_app;

COMMIT;
