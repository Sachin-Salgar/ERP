BEGIN;

ALTER TABLE public.hr_leave_requests
  ADD COLUMN IF NOT EXISTS mixed_leave_segments jsonb NOT NULL DEFAULT '[]'::jsonb;

CREATE TABLE IF NOT EXISTS public.hr_leave_request_segments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  leave_request_id uuid NOT NULL,
  employee_id uuid NOT NULL,
  leave_type_id uuid NOT NULL,
  segment_date date NOT NULL,
  duration_kind varchar(20) NOT NULL,
  duration_days numeric(10,2) NOT NULL,
  hourly_start_time time,
  hourly_end_time time,
  ordinal integer NOT NULL,
  status varchar(20) NOT NULL DEFAULT 'PENDING',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz
);

ALTER TABLE public.hr_leave_request_segments
  ADD CONSTRAINT ck_hr_leave_segment_duration_kind
  CHECK (duration_kind IN ('FULL_DAY','FIRST_HALF','SECOND_HALF','HOURLY')),
  ADD CONSTRAINT ck_hr_leave_segment_duration
  CHECK (duration_days > 0),
  ADD CONSTRAINT ck_hr_leave_segment_half
  CHECK (
    duration_kind NOT IN ('FIRST_HALF','SECOND_HALF')
    OR (duration_days=0.5 AND hourly_start_time IS NULL AND hourly_end_time IS NULL)
  ),
  ADD CONSTRAINT ck_hr_leave_segment_hourly
  CHECK (
    duration_kind <> 'HOURLY'
    OR (hourly_start_time IS NOT NULL AND hourly_end_time IS NOT NULL AND hourly_end_time > hourly_start_time)
  ),
  ADD CONSTRAINT ck_hr_leave_segment_status
  CHECK (status IN ('PENDING','CONSUMED','RESTORED')),
  ADD CONSTRAINT ck_hr_leave_segment_ordinal
  CHECK (ordinal >= 1);

ALTER TABLE public.hr_leave_request_segments
  ADD CONSTRAINT fk_hr_leave_segment_request
  FOREIGN KEY(leave_request_id, tenant_id) REFERENCES public.hr_leave_requests(id, tenant_id),
  ADD CONSTRAINT fk_hr_leave_segment_employee
  FOREIGN KEY(employee_id, tenant_id) REFERENCES public.hr_employees(id, tenant_id),
  ADD CONSTRAINT fk_hr_leave_segment_leave_type
  FOREIGN KEY(leave_type_id, tenant_id) REFERENCES public.hr_leave_types(id, tenant_id);

CREATE UNIQUE INDEX IF NOT EXISTS uq_hr_leave_segment_request_ordinal
  ON public.hr_leave_request_segments(tenant_id,leave_request_id,ordinal);

DROP INDEX IF EXISTS public.uq_hr_leave_segment_request_date_kind;

CREATE INDEX IF NOT EXISTS ix_hr_leave_segments_request
  ON public.hr_leave_request_segments(tenant_id,leave_request_id,status);
CREATE INDEX IF NOT EXISTS ix_hr_leave_segments_employee_date
  ON public.hr_leave_request_segments(tenant_id,employee_id,segment_date);

ALTER TABLE public.hr_leave_request_segments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hr_leave_request_segments FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS hr_leave_request_segments_tenant_policy ON public.hr_leave_request_segments;
CREATE POLICY hr_leave_request_segments_tenant_policy
  ON public.hr_leave_request_segments
  USING (tenant_id = current_setting('app.current_tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.current_tenant_id', true)::uuid);

GRANT SELECT,INSERT,UPDATE ON public.hr_leave_request_segments TO erp_app;

ALTER TABLE public.hr_leave_request_modifications
  ADD COLUMN IF NOT EXISTS segment_snapshot jsonb NOT NULL DEFAULT '[]'::jsonb;

CREATE UNIQUE INDEX IF NOT EXISTS uq_hr_leave_cancellation_request_approved
  ON public.hr_leave_cancellations(tenant_id,leave_request_id)
  WHERE status='APPROVED';

INSERT INTO public.permissions(id,module_code,resource,action,scope,permission_key,display_name,description,is_system)
VALUES
  (gen_random_uuid(),'hr','leave_request_segment','read','tenant','hr.leave_request_segment.read','HR leave request segment read','Read mixed leave segment allocations',false),
  (gen_random_uuid(),'hr','leave_request_segment','create','tenant','hr.leave_request_segment.create','HR leave request segment create','Create mixed leave segment allocations',false)
ON CONFLICT(permission_key) DO UPDATE SET module_code='hr';

COMMIT;
