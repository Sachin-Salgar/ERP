BEGIN;

CREATE TABLE IF NOT EXISTS public.hr_leave_request_modifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  leave_request_id uuid NOT NULL,
  employee_id uuid NOT NULL,
  leave_type_id uuid NOT NULL,
  start_date date NOT NULL,
  end_date date NOT NULL,
  days numeric(10,2) NOT NULL,
  reason text NOT NULL,
  status varchar(20) NOT NULL DEFAULT 'PENDING',
  workflow_instance_id uuid,
  requested_by uuid,
  reviewed_by uuid,
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz
);

ALTER TABLE public.hr_leave_request_modifications
  ADD CONSTRAINT ck_hr_leave_modification_dates
  CHECK (end_date >= start_date),
  ADD CONSTRAINT ck_hr_leave_modification_days
  CHECK (days >= 0),
  ADD CONSTRAINT ck_hr_leave_modification_status
  CHECK (status IN ('PENDING','APPROVED','REJECTED','CANCELLED'));

CREATE UNIQUE INDEX IF NOT EXISTS uq_hr_leave_modification_request_pending
  ON public.hr_leave_request_modifications(tenant_id,leave_request_id)
  WHERE status='PENDING';

ALTER TABLE public.hr_leave_request_modifications
  ADD CONSTRAINT fk_hr_leave_modification_request
  FOREIGN KEY(leave_request_id, tenant_id) REFERENCES public.hr_leave_requests(id, tenant_id),
  ADD CONSTRAINT fk_hr_leave_modification_employee
  FOREIGN KEY(employee_id, tenant_id) REFERENCES public.hr_employees(id, tenant_id),
  ADD CONSTRAINT fk_hr_leave_modification_leave_type
  FOREIGN KEY(leave_type_id, tenant_id) REFERENCES public.hr_leave_types(id, tenant_id);

ALTER TABLE public.hr_leave_request_modifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hr_leave_request_modifications FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS hr_leave_request_modifications_tenant_policy
  ON public.hr_leave_request_modifications;
CREATE POLICY hr_leave_request_modifications_tenant_policy
  ON public.hr_leave_request_modifications
  USING (tenant_id = current_setting('app.current_tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.current_tenant_id', true)::uuid);

GRANT SELECT,INSERT,UPDATE ON public.hr_leave_request_modifications TO erp_app;

INSERT INTO public.permissions(id,module_code,resource,action,scope,permission_key,display_name,description,is_system)
VALUES
  (gen_random_uuid(),'hr','leave_request_modification','read','tenant','hr.leave_request_modification.read','HR leave request modification read','Read leave modification proposals',false),
  (gen_random_uuid(),'hr','leave_request_modification','update','tenant','hr.leave_request_modification.update','HR leave request modification update','Approve or reject leave modification proposals',false)
ON CONFLICT(permission_key) DO UPDATE SET module_code='hr';

COMMIT;

COMMIT;
