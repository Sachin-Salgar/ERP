BEGIN;

REVOKE ALL ON public.hr_payslip_correction_versions FROM PUBLIC;
GRANT SELECT ON public.hr_payslip_correction_versions TO erp_app;
GRANT INSERT (
  id,
  tenant_id,
  payslip_id,
  document_version,
  previous_document_version,
  reason,
  display_metadata,
  operation_key,
  request_hash,
  created_by
) ON public.hr_payslip_correction_versions TO erp_app;
GRANT UPDATE (status, released_by, released_at)
  ON public.hr_payslip_correction_versions TO erp_app;

COMMIT;
