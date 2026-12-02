BEGIN;

ALTER TABLE public.hr_payslips
  ADD COLUMN active_document_version integer NOT NULL DEFAULT 1;

ALTER TABLE public.hr_payslips
  ADD CONSTRAINT chk_hr_payslips_active_document_version
  CHECK (active_document_version > 0);

ALTER TABLE public.hr_payslip_release_history
  ADD COLUMN document_version integer NOT NULL DEFAULT 1;

ALTER TABLE public.hr_payslip_release_history
  ADD CONSTRAINT chk_hr_payslip_release_history_document_version
  CHECK (document_version > 0);

CREATE TABLE public.hr_payslip_correction_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
  payslip_id uuid NOT NULL,
  document_version integer NOT NULL CHECK (document_version > 1),
  previous_document_version integer NOT NULL CHECK (previous_document_version > 0),
  reason text NOT NULL CHECK (length(btrim(reason)) BETWEEN 1 AND 1000),
  display_metadata jsonb NOT NULL
    CHECK (
      jsonb_typeof(display_metadata) = 'object'
      AND display_metadata - ARRAY[
        'employeeDisplayName',
        'employeeCode',
        'employeeIdentificationReference',
        'description',
        'remarks',
        'presentationFormat'
      ]::text[] = '{}'::jsonb
    ),
  operation_key varchar(128) NOT NULL,
  request_hash varchar(64) NOT NULL,
  status varchar(20) NOT NULL DEFAULT 'PENDING_RELEASE'
    CHECK (status IN ('PENDING_RELEASE', 'RELEASED')),
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  released_by uuid,
  released_at timestamptz,
  CONSTRAINT fk_hr_payslip_correction_version_payslip_tenant
    FOREIGN KEY (payslip_id, tenant_id)
    REFERENCES public.hr_payslips(id, tenant_id) ON DELETE RESTRICT,
  CONSTRAINT uq_hr_payslip_correction_version
    UNIQUE (tenant_id, payslip_id, document_version),
  CONSTRAINT uq_hr_payslip_correction_operation
    UNIQUE (tenant_id, operation_key),
  CONSTRAINT chk_hr_payslip_correction_release_state
    CHECK (
      (status = 'PENDING_RELEASE' AND released_by IS NULL AND released_at IS NULL)
      OR (status = 'RELEASED' AND released_by IS NOT NULL AND released_at IS NOT NULL)
    )
);

CREATE UNIQUE INDEX uq_hr_payslip_pending_correction
  ON public.hr_payslip_correction_versions (tenant_id, payslip_id)
  WHERE status = 'PENDING_RELEASE';

CREATE INDEX idx_hr_payslip_correction_versions_history
  ON public.hr_payslip_correction_versions (tenant_id, payslip_id, document_version DESC);

CREATE OR REPLACE FUNCTION public.prevent_hr_payslip_correction_version_mutation()
RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'hr_payslip_correction_versions is append-only';
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'PENDING_RELEASE' THEN
      RAISE EXCEPTION 'Payslip correction versions must start pending release';
    END IF;
    RETURN NEW;
  END IF;

  IF OLD.status <> 'PENDING_RELEASE'
     OR NEW.status <> 'RELEASED'
     OR (NEW.id, NEW.tenant_id, NEW.payslip_id, NEW.document_version,
         NEW.previous_document_version, NEW.reason, NEW.display_metadata,
         NEW.operation_key, NEW.request_hash, NEW.created_by, NEW.created_at)
        IS DISTINCT FROM
        (OLD.id, OLD.tenant_id, OLD.payslip_id, OLD.document_version,
         OLD.previous_document_version, OLD.reason, OLD.display_metadata,
         OLD.operation_key, OLD.request_hash, OLD.created_by, OLD.created_at)
     OR NEW.released_by IS NULL
     OR NEW.released_at IS NULL THEN
    RAISE EXCEPTION 'Payslip correction version content is immutable';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_hr_payslip_correction_versions_immutable
BEFORE INSERT OR UPDATE OR DELETE ON public.hr_payslip_correction_versions
FOR EACH ROW EXECUTE FUNCTION public.prevent_hr_payslip_correction_version_mutation();

ALTER TABLE public.hr_payslip_correction_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hr_payslip_correction_versions FORCE ROW LEVEL SECURITY;
CREATE POLICY hr_payslip_correction_versions_tenant_policy
  ON public.hr_payslip_correction_versions
  USING (tenant_id = current_setting('app.current_tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.current_tenant_id', true)::uuid);

COMMIT;
