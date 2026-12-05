BEGIN;

CREATE TABLE IF NOT EXISTS public.hr_employee_sequences (
  tenant_id uuid PRIMARY KEY REFERENCES public.tenants(id) ON DELETE CASCADE,
  last_number bigint NOT NULL DEFAULT 0 CHECK (last_number >= 0),
  created_at timestamptz NOT NULL DEFAULT NOW(),
  updated_at timestamptz NOT NULL DEFAULT NOW()
);

INSERT INTO public.hr_employee_sequences (tenant_id, last_number)
SELECT
  tenant_id,
  COALESCE(MAX(
    CASE
      WHEN employee_no ~ '^EMP-[0-9]{6,}$'
      THEN substring(employee_no FROM '^EMP-(.*)$')::bigint
      ELSE NULL
    END
  ), 0)
FROM public.hr_employees
WHERE is_deleted = false
GROUP BY tenant_id
ON CONFLICT (tenant_id) DO UPDATE
SET last_number = GREATEST(hr_employee_sequences.last_number, EXCLUDED.last_number),
    updated_at = NOW();

ALTER TABLE public.hr_employee_sequences ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hr_employee_sequences FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS hr_employee_sequences_tenant_policy ON public.hr_employee_sequences;
CREATE POLICY hr_employee_sequences_tenant_policy ON public.hr_employee_sequences
  USING (tenant_id = current_setting('app.current_tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.current_tenant_id', true)::uuid);

COMMIT;
