BEGIN;

INSERT INTO public.permissions (
  id, module_code, resource, action, scope, permission_key, display_name, description, is_system
)
VALUES
  (gen_random_uuid(),'hr','employee','personal.read','branch','hr.employee.personal.read','Read Employee Personal Information','Read employee personal and contact fields',false),
  (gen_random_uuid(),'hr','employee','personal.update','branch','hr.employee.personal.update','Update Employee Personal Information','Update employee personal fields',false),
  (gen_random_uuid(),'hr','employee','bank.read','branch','hr.employee.bank.read','Read Masked Employee Bank Information','Read masked bank account information',false),
  (gen_random_uuid(),'hr','employee','bank.update','branch','hr.employee.bank.update','Update Employee Bank Information','Update employee bank details through authorized HR operations',false),
  (gen_random_uuid(),'hr','employee','government_id.read','branch','hr.employee.government_id.read','Read Masked Employee Government Identifiers','Read masked statutory identifiers',false),
  (gen_random_uuid(),'hr','employee','government_id.update','branch','hr.employee.government_id.update','Update Employee Government Identifiers','Update employee statutory identifiers through authorized HR operations',false),
  (gen_random_uuid(),'hr','manager_employee','read','branch','hr.manager_employee.read','Read Direct Reports','Read employees in the manager direct-report scope',false),
  (gen_random_uuid(),'hr','manager_employee','personal.read','branch','hr.manager_employee.personal.read','Read Direct Report Personal Information','Read personal fields for employees in the manager direct-report scope',false),
  (gen_random_uuid(),'hr','ess_profile','read','own','ess.profile.read','Read Own ESS Profile','Read the authenticated employee own profile',false),
  (gen_random_uuid(),'hr','ess_profile','personal.read','own','ess.profile.personal.read','Read Own ESS Personal Information','Read own personal and contact fields',false),
  (gen_random_uuid(),'hr','ess_profile','bank.read','own','ess.profile.bank.read','Read Own Masked Bank Information','Read masked own bank account information',false),
  (gen_random_uuid(),'hr','ess_profile','government_id.read','own','ess.profile.government_id.read','Read Own Masked Government Identifiers','Read masked own statutory identifiers',false),
  (gen_random_uuid(),'hr','ess','leave.read','own','ess.leave.read','Read Own Leave Information','Read own leave balances and history',false),
  (gen_random_uuid(),'hr','ess','attendance.read','own','ess.attendance.read','Read Own Attendance Information','Read own attendance and shift assignments',false),
  (gen_random_uuid(),'hr','ess','payslip.read','own','ess.payslip.read','Read Released Own Payslips','Read only payslips explicitly released to the employee',false),
  (gen_random_uuid(),'hr','ess_employee_request','read','own','ess.employee_request.read','Read Own Employee Requests','Read employee requests linked to the authenticated employee',false),
  (gen_random_uuid(),'hr','ess_employee_request','create','own','ess.employee_request.create','Create Own Employee Requests','Create requests for the authenticated employee',false),
  (gen_random_uuid(),'hr','ess_employee_request','submit','own','ess.employee_request.submit','Submit Own Employee Requests','Submit requests linked to the authenticated employee',false)
ON CONFLICT (permission_key) DO UPDATE
SET module_code=EXCLUDED.module_code,
    resource=EXCLUDED.resource,
    action=EXCLUDED.action,
    scope=EXCLUDED.scope,
    display_name=EXCLUDED.display_name,
    description=EXCLUDED.description;

COMMIT;
