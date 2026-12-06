BEGIN;

ALTER TABLE public.hr_leave_policies
  ADD COLUMN IF NOT EXISTS approval_required boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS auto_approve boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS approval_config jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS allow_delegation boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS allow_cancellation_pending boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS allow_cancellation_approved boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS cancellation_deadline_days integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS allow_modification boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS modification_approval_required boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS emergency_exception_permission varchar(100),
  ADD COLUMN IF NOT EXISTS minimum_staffing_config jsonb NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE public.hr_leave_requests
  ADD COLUMN IF NOT EXISTS duration_kind varchar(20) NOT NULL DEFAULT 'FULL_DAY',
  ADD COLUMN IF NOT EXISTS first_half boolean,
  ADD COLUMN IF NOT EXISTS second_half boolean,
  ADD COLUMN IF NOT EXISTS hourly_start_time time,
  ADD COLUMN IF NOT EXISTS hourly_end_time time,
  ADD COLUMN IF NOT EXISTS is_mixed boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS mixed_leave_types jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS emergency_exception boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS emergency_exception_reason text,
  ADD COLUMN IF NOT EXISTS blackout_period_id uuid;

ALTER TABLE public.hr_leave_requests
  ADD CONSTRAINT ck_hr_leave_duration_kind
  CHECK (duration_kind IN ('FULL_DAY','FIRST_HALF','SECOND_HALF','HOURLY','MIXED')),
  ADD CONSTRAINT ck_hr_leave_half_selection
  CHECK (
    (duration_kind NOT IN ('FIRST_HALF','SECOND_HALF'))
    OR ((duration_kind='FIRST_HALF' AND first_half=true AND second_half IS NOT TRUE)
        OR (duration_kind='SECOND_HALF' AND second_half=true AND first_half IS NOT TRUE))
  ),
  ADD CONSTRAINT ck_hr_leave_hourly_window
  CHECK (duration_kind <> 'HOURLY' OR (hourly_start_time IS NOT NULL AND hourly_end_time IS NOT NULL AND hourly_end_time > hourly_start_time)),
  ADD CONSTRAINT ck_hr_leave_mixed
  CHECK ((is_mixed=false AND mixed_leave_types='[]'::jsonb) OR is_mixed=true);

ALTER TABLE public.hr_leave_policies
  ADD CONSTRAINT ck_hr_leave_cancellation_deadline
  CHECK (cancellation_deadline_days >= 0);

CREATE INDEX IF NOT EXISTS ix_hr_leave_requests_duration
  ON public.hr_leave_requests(tenant_id,employee_id,status,duration_kind,start_date,end_date);

INSERT INTO public.permissions(id,module_code,resource,action,scope,permission_key,display_name,description,is_system)
VALUES
  (gen_random_uuid(),'hr','leave_emergency_exception','create','tenant','hr.leave_emergency_exception.create','HR leave emergency exception','Authorize an emergency leave exception',false),
  (gen_random_uuid(),'hr','leave_calendar','create','tenant','hr.leave_calendar.create','HR leave calendar create','Create leave calendars',false),
  (gen_random_uuid(),'hr','leave_calendar','read','tenant','hr.leave_calendar.read','HR leave calendar read','Read leave calendars',false),
  (gen_random_uuid(),'hr','leave_calendar','update','tenant','hr.leave_calendar.update','HR leave calendar update','Update leave calendars',false),
  (gen_random_uuid(),'hr','leave_calendar_assignment','create','tenant','hr.leave_calendar_assignment.create','HR leave calendar assignment create','Assign leave calendars',false),
  (gen_random_uuid(),'hr','leave_calendar_assignment','read','tenant','hr.leave_calendar_assignment.read','HR leave calendar assignment read','Read leave calendar assignments',false),
  (gen_random_uuid(),'hr','leave_calendar_assignment','update','tenant','hr.leave_calendar_assignment.update','HR leave calendar assignment update','Update leave calendar assignments',false)
ON CONFLICT(permission_key) DO UPDATE SET module_code='hr';

COMMIT;
