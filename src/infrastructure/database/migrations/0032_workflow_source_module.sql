SET search_path = public;

ALTER TABLE workflow_definitions
  ADD COLUMN source_module varchar(100);

UPDATE workflow_definitions
   SET source_module = CASE
     WHEN document_type IN ('PURCHASE_ORDER', 'PROCUREMENT.PURCHASE_ORDER') THEN 'purchase'
     WHEN document_type IN (
       'HR_LEAVE_REQUEST',
       'HR_RECRUITMENT_REQUISITION',
       'HR_PAYROLL_RUN',
       'HR_ATTENDANCE_CORRECTION',
       'HR_EMPLOYEE_REQUEST',
       'HR_PAYROLL_REIMBURSEMENT',
       'HR_PAYROLL_LOAN'
     ) THEN 'hr'
     WHEN document_type IN (
       'SALES_QUOTATION',
       'SALES_ORDER',
       'SALES_RETURN',
       'SALES_INVOICE',
       'SALES_CREDIT_NOTE'
     ) THEN 'sales'
     ELSE NULL
   END;

DO $$
DECLARE
  unsupported_document_types text;
BEGIN
  SELECT string_agg(DISTINCT document_type, ', ' ORDER BY document_type)
    INTO unsupported_document_types
    FROM workflow_definitions
   WHERE source_module IS NULL;

  IF unsupported_document_types IS NOT NULL THEN
    RAISE EXCEPTION
      'Cannot assign source modules to existing Workflow document types: %',
      unsupported_document_types;
  END IF;
END $$;

ALTER TABLE workflow_definitions
  ALTER COLUMN source_module SET NOT NULL,
  ADD CONSTRAINT workflow_definitions_source_module_fk
    FOREIGN KEY (source_module) REFERENCES modules(code),
  ADD CONSTRAINT workflow_definitions_tenant_source_unique
    UNIQUE (tenant_id, id, source_module);

ALTER TABLE workflow_definition_versions
  ADD COLUMN source_module varchar(100);

UPDATE workflow_definition_versions v
   SET source_module = d.source_module
  FROM workflow_definitions d
 WHERE d.id = v.workflow_definition_id
   AND d.tenant_id = v.tenant_id;

ALTER TABLE workflow_definition_versions
  ALTER COLUMN source_module SET NOT NULL,
  ADD CONSTRAINT workflow_definition_versions_tenant_source_unique
    UNIQUE (tenant_id, id, source_module),
  ADD CONSTRAINT workflow_definition_versions_source_module_fk
    FOREIGN KEY (tenant_id, workflow_definition_id, source_module)
    REFERENCES workflow_definitions (tenant_id, id, source_module);

ALTER TABLE workflow_instances
  ADD COLUMN source_module varchar(100);

UPDATE workflow_instances i
   SET source_module = v.source_module
  FROM workflow_definition_versions v
 WHERE v.id = i.definition_version_id
   AND v.tenant_id = i.tenant_id;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
      FROM workflow_instances i
      JOIN workflow_definition_versions v
        ON v.id = i.definition_version_id AND v.tenant_id = i.tenant_id
      JOIN workflow_definitions d
        ON d.id = v.workflow_definition_id AND d.tenant_id = v.tenant_id
     WHERE i.source_module IS NULL OR i.document_type <> d.document_type
  ) THEN
    RAISE EXCEPTION
      'Cannot assign source modules to existing Workflow instances with missing or mismatched definition document types.';
  END IF;
END $$;

ALTER TABLE workflow_instances
  ALTER COLUMN source_module SET NOT NULL,
  ADD CONSTRAINT workflow_instances_definition_source_fk
    FOREIGN KEY (tenant_id, definition_version_id, source_module)
    REFERENCES workflow_definition_versions (tenant_id, id, source_module);
