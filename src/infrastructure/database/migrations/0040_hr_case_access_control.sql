BEGIN;

CREATE TABLE public.hr_case_assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  case_type varchar(30) NOT NULL
    CHECK (case_type IN ('GRIEVANCE', 'WARNING', 'DISCIPLINARY_ACTION', 'INVESTIGATION')),
  case_id uuid NOT NULL,
  user_id uuid NOT NULL,
  employee_id uuid,
  participant_role varchar(30) NOT NULL
    CHECK (
      participant_role IN (
        'CASE_MANAGER',
        'CASE_OFFICER',
        'INVESTIGATOR',
        'APPROVER',
        'LEGAL_REVIEWER',
        'REQUESTER',
        'COMPLAINANT',
        'SUBJECT',
        'WITNESS',
        'REFERRER',
        'CONFLICTED'
      )
    ),
  reason text NOT NULL CHECK (length(btrim(reason)) > 0),
  assigned_by uuid NOT NULL,
  assigned_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz,
  revoked_by uuid,
  revoked_at timestamptz,
  CONSTRAINT fk_hr_case_assignments_user_tenant
    FOREIGN KEY (user_id, tenant_id) REFERENCES public.users(id, tenant_id),
  CONSTRAINT fk_hr_case_assignments_employee_tenant
    FOREIGN KEY (employee_id, tenant_id) REFERENCES public.hr_employees(id, tenant_id),
  CONSTRAINT fk_hr_case_assignments_assigned_by_tenant
    FOREIGN KEY (assigned_by, tenant_id) REFERENCES public.users(id, tenant_id),
  CONSTRAINT fk_hr_case_assignments_revoked_by_tenant
    FOREIGN KEY (revoked_by, tenant_id) REFERENCES public.users(id, tenant_id),
  CONSTRAINT chk_hr_case_assignment_expiry
    CHECK (expires_at IS NULL OR expires_at > assigned_at),
  CONSTRAINT chk_hr_case_assignment_revocation
    CHECK ((revoked_at IS NULL AND revoked_by IS NULL) OR (revoked_at IS NOT NULL AND revoked_by IS NOT NULL)),
  CONSTRAINT uq_hr_case_assignments_id_tenant UNIQUE (id, tenant_id)
);

CREATE UNIQUE INDEX ux_hr_case_assignments_active_role
  ON public.hr_case_assignments (tenant_id, case_type, case_id, user_id, participant_role)
  WHERE revoked_at IS NULL;

CREATE INDEX ix_hr_case_assignments_user_active
  ON public.hr_case_assignments (tenant_id, user_id, participant_role, case_type, case_id)
  WHERE revoked_at IS NULL;

ALTER TABLE public.hr_case_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hr_case_assignments FORCE ROW LEVEL SECURITY;

CREATE POLICY hr_case_assignments_tenant_policy
  ON public.hr_case_assignments
  USING (tenant_id = current_setting('app.current_tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.current_tenant_id', true)::uuid);

REVOKE ALL ON public.hr_case_assignments FROM PUBLIC;
GRANT SELECT, INSERT ON public.hr_case_assignments TO erp_app;
GRANT UPDATE (revoked_by, revoked_at) ON public.hr_case_assignments TO erp_app;

INSERT INTO public.permissions (
  id,
  module_code,
  resource,
  action,
  scope,
  permission_key,
  display_name,
  description,
  is_system
)
VALUES
  (gen_random_uuid(), 'hr', 'case', 'manage', 'tenant', 'hr.case.manage', 'HR Case Manager', 'Manage case metadata and assignments within authorized branch scope', false),
  (gen_random_uuid(), 'hr', 'case', 'officer', 'tenant', 'hr.case.officer', 'Assigned HR Case Officer', 'Access cases explicitly assigned as case officer', false),
  (gen_random_uuid(), 'hr', 'case', 'investigate', 'tenant', 'hr.case.investigator', 'Assigned HR Investigator', 'Access investigations explicitly assigned to the investigator', false),
  (gen_random_uuid(), 'hr', 'case', 'approve', 'tenant', 'hr.case.approver', 'Authorized HR Case Approver', 'Review case decisions when explicitly assigned', false),
  (gen_random_uuid(), 'hr', 'case', 'legal_review', 'tenant', 'hr.case.legal_reviewer', 'Authorized Case Legal Reviewer', 'Access case material for an explicitly assigned legal purpose', false)
ON CONFLICT (permission_key) DO UPDATE
  SET module_code = EXCLUDED.module_code,
      resource = EXCLUDED.resource,
      action = EXCLUDED.action,
      scope = EXCLUDED.scope,
      display_name = EXCLUDED.display_name,
      description = EXCLUDED.description,
      is_system = EXCLUDED.is_system;

COMMIT;
