BEGIN;

ALTER TABLE public.hr_job_openings
  ADD COLUMN is_published boolean NOT NULL DEFAULT false,
  ADD COLUMN is_active boolean NOT NULL DEFAULT false,
  ADD COLUMN accepting_applications boolean NOT NULL DEFAULT false,
  ADD COLUMN application_starts_at timestamptz,
  ADD COLUMN application_closes_at timestamptz,
  ALTER COLUMN status SET DEFAULT 'DRAFT',
  ADD CONSTRAINT chk_hr_job_opening_application_window
    CHECK (
      application_starts_at IS NULL
      OR application_closes_at IS NULL
      OR application_starts_at < application_closes_at
    );

ALTER TABLE public.hr_applications
  ADD COLUMN job_opening_id uuid;

ALTER TABLE public.hr_job_openings
  ADD CONSTRAINT uq_hr_job_openings_id_tenant UNIQUE (id, tenant_id);

WITH opening_matches AS (
  SELECT tenant_id, requisition_id, array_agg(id) AS opening_ids, count(*) AS opening_count
    FROM public.hr_job_openings
   WHERE requisition_id IS NOT NULL
   GROUP BY tenant_id, requisition_id
)
UPDATE public.hr_applications AS application
   SET job_opening_id = opening_matches.opening_ids[1]
  FROM opening_matches
 WHERE opening_matches.tenant_id = application.tenant_id
   AND opening_matches.requisition_id = application.requisition_id
   AND opening_matches.opening_count = 1;

ALTER TABLE public.hr_applications
  ADD CONSTRAINT fk_hr_applications_job_opening_tenant
    FOREIGN KEY (job_opening_id, tenant_id)
    REFERENCES public.hr_job_openings (id, tenant_id)
    ON DELETE RESTRICT;

CREATE INDEX ix_hr_applications_opening_tenant
  ON public.hr_applications (job_opening_id, tenant_id)
  WHERE job_opening_id IS NOT NULL;

CREATE FUNCTION public.enforce_hr_application_job_opening()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  opening record;
  start_at timestamptz;
  close_at timestamptz;
BEGIN
  IF NEW.job_opening_id IS NULL THEN
    IF TG_OP = 'INSERT' THEN
      RAISE EXCEPTION 'A new HR application must reference a specific job opening.'
        USING ERRCODE = '23514';
    END IF;
    IF OLD.job_opening_id IS NOT NULL THEN
      RAISE EXCEPTION 'An application job-opening relationship cannot be removed.'
        USING ERRCODE = '23514';
    END IF;
    IF NEW.requisition_id IS DISTINCT FROM OLD.requisition_id THEN
      RAISE EXCEPTION 'A legacy application requisition cannot be changed without a job opening.'
        USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' AND OLD.job_opening_id IS NOT NULL
     AND NEW.job_opening_id IS DISTINCT FROM OLD.job_opening_id THEN
    RAISE EXCEPTION 'An application cannot be moved to another job opening.'
      USING ERRCODE = '23514';
  END IF;

  SELECT jo.requisition_id,
         jo.status,
         jo.is_published,
         jo.is_active,
         jo.accepting_applications,
         jo.application_starts_at,
         jo.application_closes_at,
         jo.open_date,
         jo.close_date,
         requisition.status AS requisition_status,
         tenant.timezone
    INTO opening
    FROM public.hr_job_openings AS jo
    JOIN public.hr_recruitment_requisitions AS requisition
      ON requisition.id = jo.requisition_id
     AND requisition.tenant_id = jo.tenant_id
    JOIN public.tenants AS tenant
      ON tenant.id = jo.tenant_id
   WHERE jo.id = NEW.job_opening_id
     AND jo.tenant_id = NEW.tenant_id
   FOR UPDATE OF jo, requisition;

  IF NOT FOUND OR opening.requisition_id IS NULL THEN
    RAISE EXCEPTION 'The job opening does not exist in this tenant or has no requisition.'
      USING ERRCODE = '23503';
  END IF;

  NEW.requisition_id := opening.requisition_id;

  IF TG_OP = 'INSERT' THEN
    start_at := COALESCE(
      opening.application_starts_at,
      CASE WHEN opening.open_date IS NOT NULL
        THEN opening.open_date::timestamp AT TIME ZONE opening.timezone
      END
    );
    close_at := COALESCE(
      opening.application_closes_at,
      CASE WHEN opening.close_date IS NOT NULL
        THEN (opening.close_date + 1)::timestamp AT TIME ZONE opening.timezone
      END
    );

    IF opening.status <> 'APPROVED'
       OR opening.requisition_status <> 'APPROVED'
       OR NOT opening.is_published
       OR NOT opening.is_active
       OR NOT opening.accepting_applications
       OR (start_at IS NOT NULL AND start_at > clock_timestamp())
       OR (close_at IS NOT NULL AND close_at <= clock_timestamp()) THEN
      RAISE EXCEPTION 'The job opening is not eligible to accept applications.'
        USING ERRCODE = '23514';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

CREATE FUNCTION public.protect_hr_job_opening_requisition()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.requisition_id IS DISTINCT FROM OLD.requisition_id
     AND (
       NEW.status <> 'DRAFT'
       OR EXISTS (
         SELECT 1
           FROM public.hr_applications AS application
          WHERE application.tenant_id = OLD.tenant_id
            AND application.job_opening_id = OLD.id
       )
     ) THEN
    RAISE EXCEPTION 'A submitted job opening requisition cannot be changed.'
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_hr_job_opening_requisition_immutable
  BEFORE UPDATE OF requisition_id
  ON public.hr_job_openings
  FOR EACH ROW
  EXECUTE FUNCTION public.protect_hr_job_opening_requisition();

CREATE TRIGGER trg_hr_applications_job_opening
  BEFORE INSERT OR UPDATE OF job_opening_id, requisition_id
  ON public.hr_applications
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_hr_application_job_opening();

DO $$
DECLARE
  unresolved_count bigint;
BEGIN
  SELECT count(*) INTO unresolved_count
    FROM public.hr_applications
   WHERE job_opening_id IS NULL;
  RAISE NOTICE 'HR application opening backfill left % historical rows for reconciliation.', unresolved_count;
END
$$;

COMMIT;
