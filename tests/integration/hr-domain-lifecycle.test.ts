import { afterAll, describe, expect, it } from 'vitest';
import {
  closeFixture,
  enableTenantModulesForFixture,
  fixture,
  headers,
  login,
  seed,
} from './authorization-proof-fixtures.js';
import { HR_PERMISSION_INVENTORY } from '../../src/application/services/hr-service.js';
import { TenantBootstrapService } from '../../src/application/services/tenant-bootstrap-service.js';
import { PostgresPlatformRepository } from '../../src/infrastructure/database/repositories/postgres-platform-repository.js';
import { BcryptPasswordHasher } from '../../src/infrastructure/security/bcrypt-password-hasher.js';

const hrPermissions = [
  ...HR_PERMISSION_INVENTORY.flatMap((entry) =>
    entry.split('.').length === 3
      ? [entry]
      : [`${entry}.create`, `${entry}.read`, `${entry}.update`, `${entry}.delete`],
  ),
  'branch.read',
];

describe('HR domain validation and lifecycle PostgreSQL suite', () => {
  let value: Awaited<ReturnType<typeof fixture>>;

  afterAll(async () => {
    if (value) await closeFixture(value);
  });

  it('enforces employee, recruitment, attendance, leave, and payroll business rules', async () => {
    value = await fixture();
    const repo = new PostgresPlatformRepository(value.pool);
    const bootstrap = new TenantBootstrapService(repo, new BcryptPasswordHasher());
    const tenantSeed = seed('HR Domain', hrPermissions);
    const tenant = await bootstrap.bootstrapTenant(tenantSeed);
    await enableTenantModulesForFixture(value.pool, tenant.tenantId, ['hr']);
    const token = await login(value.app, tenantSeed, tenant.tenantId);

    const hrService = value.app.hrService;
    const ctx = {
      tenantId: tenant.tenantId,
      branchId: tenant.branchId,
      userId: tenant.userId,
    };

    const dept = await hrService.create(ctx, 'departments', { code: 'ENG', name: 'Engineering' });
    const dept2 = await hrService.create(ctx, 'departments', { code: 'OPS', name: 'Operations' });

    // Employee lifecycle: probation -> active -> transfer -> exit -> rejoin
    const emp = await hrService.create(ctx, 'employees', {
      employee_no: 'EMP-DOM-1',
      first_name: 'Domain',
      last_name: 'User',
      joining_date: '2026-01-10',
      employment_status: 'PROBATION',
      employment_type: 'PERMANENT',
      department_id: dept.id,
      branch_id: tenant.branchId,
    });
    const confirmed = await hrService.transitionEmployeeStatus(
      ctx,
      emp.id,
      'ACTIVE',
      '2026-04-10',
      'Probation complete',
    );
    expect(confirmed.employment_status).toBe('ACTIVE');

    const transferred = await hrService.transferEmployee(ctx, emp.id, {
      departmentId: dept2.id,
      effectiveDate: '2026-05-01',
      reason: 'Reorg',
    });
    expect(transferred.department_id).toBe(dept2.id);

    const exited = await hrService.employeeExit(ctx, emp.id, '2026-06-01', 'Resigned', 'RESIGNATION');
    expect(exited.employment_status).toBe('RESIGNED');
    await expect(hrService.punch(ctx, emp.id, 'IN', '2026-06-02T09:00:00Z')).rejects.toThrow('active or probation');

    const rejoined = await hrService.rejoinEmployee(ctx, emp.id, '2026-07-01', 'Rehired');
    expect(rejoined.employment_status).toBe('ACTIVE');
    expect(rejoined.exit_date).toBeNull();

    // Attendance rules: duplicate punch, out < in, finalized lock, missing punch guard
    const attIn = await hrService.punch(ctx, emp.id, 'IN', '2026-07-02T09:00:00Z');
    await expect(hrService.punch(ctx, emp.id, 'IN', '2026-07-02T09:00:00Z')).rejects.toThrow(
      'Duplicate attendance punch',
    );
    await expect(hrService.punch(ctx, emp.id, 'OUT', '2026-07-02T08:00:00Z')).rejects.toThrow(
      'cannot precede check-in',
    );
    await hrService.punch(ctx, emp.id, 'OUT', '2026-07-02T18:00:00Z');
    await hrService.finalizeAttendance(ctx, attIn.id);
    await expect(hrService.punch(ctx, emp.id, 'OUT', '2026-07-02T19:00:00Z')).rejects.toThrow('Finalized attendance');

    // Leave rules: overlap, non-encashable check, policy max days
    const nonEncashableType = await hrService.create(ctx, 'leaveTypes', {
      code: 'SL-DOM',
      name: 'Sick Leave',
      accrual_method: 'ANNUAL',
      annual_entitlement: 5,
      encashable: false,
    });
    await hrService.create(ctx, 'leavePolicies', {
      leave_type_id: nonEncashableType.id,
      name: 'Sick Policy',
      max_consecutive_days: 3,
      allow_half_day: false,
    });
    await hrService.initializeLeaveBalances(ctx, emp.id, 2026);

    await expect(
      hrService.create(ctx, 'leaveRequests', {
        employee_id: emp.id,
        leave_type_id: nonEncashableType.id,
        start_date: '2026-08-01',
        end_date: '2026-08-04',
        days: 4,
      }),
    ).rejects.toThrow('maximum consecutive days');

    await hrService.create(ctx, 'leaveRequests', {
      employee_id: emp.id,
      leave_type_id: nonEncashableType.id,
      start_date: '2026-08-10',
      end_date: '2026-08-11',
      days: 2,
    });
    await expect(
      hrService.create(ctx, 'leaveRequests', {
        employee_id: emp.id,
        leave_type_id: nonEncashableType.id,
        start_date: '2026-08-11',
        end_date: '2026-08-12',
        days: 2,
      }),
    ).rejects.toThrow('Overlapping leave request');
    await expect(hrService.encashLeave(ctx, emp.id, nonEncashableType.id, 2026, 1, 500)).rejects.toThrow(
      'not encashable',
    );

    // Recruitment rules: requisition must be APPROVED before application, vacancy limit enforced
    const draftReq = await hrService.create(ctx, 'requisitions', {
      requisition_no: 'REQ-DOM-1',
      title: 'QA Engineer',
      vacancies: 1,
    });
    const cand = await hrService.create(ctx, 'candidates', {
      candidate_no: 'CAND-1',
      name: 'Jane Candidate',
      email: 'jane@example.com',
    });
    await expect(
      hrService.create(ctx, 'applications', {
        candidate_id: cand.id,
        requisition_id: draftReq.id,
      }),
    ).rejects.toThrow('APPROVED requisition');

    const recruitmentWorkflow = value.app.workflowService;
    const financialYearId = (
      await value.adminPool.query<{ id: string }>(
        `SELECT id FROM financial_years WHERE tenant_id=$1 AND is_active=true AND is_deleted=false LIMIT 1`,
        [tenant.tenantId],
      )
    ).rows[0].id;
    const workflowContext = { ...ctx, financialYearId };
    const unconfiguredSubmission = await value.app.inject({
      method: 'POST',
      url: `/api/v1/hr/requisitions/${draftReq.id}/submit`,
      headers: headers(token, tenant.tenantId),
      payload: { expectedVersion: 1 },
    });
    expect(unconfiguredSubmission.statusCode).toBe(400);
    expect(unconfiguredSubmission.json().error.message).toContain(
      'active branch-specific Workflow configuration is required',
    );
    expect((await hrService.get(ctx, 'requisitions', draftReq.id)).status).toBe('DRAFT');

    const recruitmentDefinition = await recruitmentWorkflow.createDefinition(workflowContext, {
      documentType: 'HR_RECRUITMENT_REQUISITION',
      name: 'Explicit no-approval recruitment policy',
      approvalRequired: false,
      allowCorrection: false,
      allowDelegation: false,
      levels: [],
    });
    await recruitmentWorkflow.validateDefinition(workflowContext, recruitmentDefinition.versionId);
    await recruitmentWorkflow.activateDefinition(workflowContext, recruitmentDefinition.versionId);
    const requisitionSubmission = await value.app.inject({
      method: 'POST',
      url: `/api/v1/hr/requisitions/${draftReq.id}/submit`,
      headers: headers(token, tenant.tenantId),
      payload: { expectedVersion: 1 },
    });
    expect(requisitionSubmission.statusCode).toBe(200);
    expect(requisitionSubmission.json().workflow.result.status).toBe('APPROVED');
    expect((await hrService.get(ctx, 'requisitions', draftReq.id)).status).toBe('APPROVED');

    const app = await hrService.create(ctx, 'applications', {
      candidate_id: cand.id,
      requisition_id: draftReq.id,
    });
    const offer = await hrService.create(ctx, 'jobOffers', {
      application_id: app.id,
      offer_no: 'OFF-1',
      offered_on: '2026-08-01',
      joining_date: '2026-09-01',
      salary: 70000,
    });
    await hrService.acceptOffer(ctx, offer.id);
    const onboarded = await hrService.onboardingFromOffer(ctx, offer.id);
    expect(onboarded.employee.branch_id).toBe(tenant.branchId);

    // Payroll rules: loan reduction on close, period close blocks recalculation
    const structure = await hrService.create(ctx, 'salaryStructures', {
      code: 'STR-DOM',
      name: 'Domain Structure',
      effective_from: '2026-01-01',
    });
    await hrService.create(ctx, 'employeeSalary', {
      employee_id: emp.id,
      salary_structure_id: structure.id,
      effective_from: '2026-01-01',
      gross_monthly: 50000,
    });
    await hrService.create(ctx, 'employeeSalary', {
      employee_id: onboarded.employee.id,
      salary_structure_id: structure.id,
      effective_from: '2026-01-01',
      gross_monthly: 50000,
    });
    const loan = await hrService.create(ctx, 'payrollLoans', {
      employee_id: emp.id,
      loan_type: 'ADVANCE',
      principal: 3000,
      installment_amount: 1000,
      outstanding: 3000,
      start_date: '2026-09-01',
    });
    await hrService.applyWorkflowDecision(ctx, 'HR_PAYROLL_LOAN', loan.id, 'APPROVED');

    const period = await hrService.create(ctx, 'payrollPeriods', {
      code: '2026-09-DOM',
      period_start: '2026-09-01',
      period_end: '2026-09-30',
    });
    const run = await hrService.create(ctx, 'payrollRuns', { payroll_period_id: period.id });
    await hrService.calculatePayroll(ctx, run.id);
    await hrService.validatePayroll(ctx, run.id);
    await hrService.applyWorkflowDecision(ctx, 'HR_PAYROLL_RUN', run.id, 'APPROVED');
    const closedRun = await hrService.closePayroll(ctx, run.id);
    expect(closedRun.status).toBe('CLOSED');

    const updatedLoan = await hrService.get(ctx, 'payrollLoans', loan.id);
    expect(Number(updatedLoan.outstanding)).toBe(2000);

    // HTTP route check for employee status endpoint
    const statusRes = await value.app.inject({
      method: 'POST',
      url: `/api/v1/hr/employees/${emp.id}/status`,
      headers: headers(token, tenant.tenantId),
      payload: { status: 'SUSPENDED', effectiveDate: '2026-10-01', reason: 'Audit check' },
    });
    expect(statusRes.statusCode).toBe(200);
    expect(statusRes.json().employee.employment_status).toBe('SUSPENDED');

    const employeeWithoutSalary = await hrService.create(ctx, 'employees', {
      employee_no: 'EMP-DOM-NOSAL',
      first_name: 'Missing',
      last_name: 'Salary',
      joining_date: '2026-01-10',
      employment_status: 'ACTIVE',
      employment_type: 'PERMANENT',
      branch_id: tenant.branchId,
    });
    const validationPeriod = await hrService.create(ctx, 'payrollPeriods', {
      code: '2026-10-DOM',
      period_start: '2026-10-01',
      period_end: '2026-10-31',
    });
    const validationRun = await hrService.create(ctx, 'payrollRuns', {
      payroll_period_id: validationPeriod.id,
    });
    const blockedCalculation = await value.app.inject({
      method: 'POST',
      url: `/api/v1/hr/payroll-runs/${validationRun.id}/calculate`,
      headers: headers(token, tenant.tenantId),
    });
    expect(blockedCalculation.statusCode).toBe(400);
    expect(blockedCalculation.json().error.message).toContain('EMP-DOM-NOSAL');
    expect(blockedCalculation.json().error.message).toContain('covering the entire payroll period');

    const salaryValidation = await hrService.validatePayroll(ctx, validationRun.id);
    expect(salaryValidation.status).toBe('FAILED');
    expect(salaryValidation.issues).toContainEqual(
      expect.arrayContaining(['ERROR', 'SALARY_ASSIGNMENT_INVALID', expect.stringContaining('EMP-DOM-NOSAL')]),
    );

    await hrService.create(ctx, 'employeeSalary', {
      employee_id: employeeWithoutSalary.id,
      salary_structure_id: structure.id,
      effective_from: '2026-10-15',
      gross_monthly: 25000,
    });
    await expect(hrService.calculatePayroll(ctx, validationRun.id)).rejects.toThrow(
      'covering the entire payroll period',
    );

    await hrService.create(ctx, 'employeeSalary', {
      employee_id: employeeWithoutSalary.id,
      salary_structure_id: structure.id,
      effective_from: '2026-10-01',
      effective_to: '2026-10-20',
      gross_monthly: 24000,
    });
    await expect(hrService.calculatePayroll(ctx, validationRun.id)).rejects.toThrow('exactly one salary assignment');

    const payrollState = await value.adminPool.query<{ status: string; payslips: number }>(
      `SELECT r.status,
              (SELECT count(*)::int
                 FROM public.hr_payslips p
                WHERE p.payroll_run_id=r.id AND p.tenant_id=r.tenant_id) AS payslips
         FROM public.hr_payroll_runs r
        WHERE r.id=$1 AND r.tenant_id=$2`,
      [validationRun.id, tenant.tenantId],
    );
    expect(payrollState.rows[0]).toEqual({ status: 'DRAFT', payslips: 0 });

    await value.adminPool.query('DELETE FROM public.hr_employee_salary WHERE tenant_id=$1 AND employee_id=$2', [
      tenant.tenantId,
      employeeWithoutSalary.id,
    ]);
    await hrService.create(ctx, 'employeeSalary', {
      employee_id: employeeWithoutSalary.id,
      salary_structure_id: structure.id,
      effective_from: '2026-10-01',
      gross_monthly: 25000,
    });
    await hrService.calculatePayroll(ctx, validationRun.id);
    await value.adminPool.query(
      `UPDATE public.hr_employee_salary
          SET effective_to='2026-10-15'
        WHERE tenant_id=$1 AND employee_id=$2`,
      [tenant.tenantId, employeeWithoutSalary.id],
    );
    await expect(hrService.calculatePayroll(ctx, validationRun.id)).rejects.toThrow(
      'covering the entire payroll period',
    );
    const recalculationState = await value.adminPool.query<{
      status: string;
      payslips: number;
    }>(
      `SELECT r.status,
              (SELECT count(*)::int
                 FROM public.hr_payslips p
                WHERE p.payroll_run_id=r.id AND p.tenant_id=r.tenant_id) AS payslips
         FROM public.hr_payroll_runs r
        WHERE r.id=$1 AND r.tenant_id=$2`,
      [validationRun.id, tenant.tenantId],
    );
    expect(recalculationState.rows[0]).toEqual({
      status: 'CALCULATED',
      payslips: 2,
    });
    await value.adminPool.query(
      `UPDATE public.hr_employee_salary
          SET effective_to=NULL
        WHERE tenant_id=$1 AND employee_id=$2`,
      [tenant.tenantId, employeeWithoutSalary.id],
    );
    await hrService.calculatePayroll(ctx, validationRun.id);
    await hrService.validatePayroll(ctx, validationRun.id);
    await hrService.applyWorkflowDecision(ctx, 'HR_PAYROLL_RUN', validationRun.id, 'APPROVED');
    await value.adminPool.query(
      `UPDATE public.hr_employee_salary
          SET effective_to='2026-10-15'
        WHERE tenant_id=$1 AND employee_id=$2`,
      [tenant.tenantId, employeeWithoutSalary.id],
    );
    await expect(hrService.closePayroll(ctx, validationRun.id)).rejects.toThrow('Payroll closing blocked');

    const unclosedRun = await value.adminPool.query<{ status: string }>(
      'SELECT status FROM public.hr_payroll_runs WHERE id=$1 AND tenant_id=$2',
      [validationRun.id, tenant.tenantId],
    );
    expect(unclosedRun.rows[0].status).toBe('APPROVED');
  });
});
