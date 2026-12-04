import { afterAll, describe, expect, it } from 'vitest';
import { v7 as uuidV7 } from 'uuid';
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
import { withTenantContext } from '../../src/infrastructure/database/tenant-context.js';

const hrPermissions = [
  ...HR_PERMISSION_INVENTORY.flatMap((entry) =>
    entry.split('.').length === 3
      ? [entry]
      : [`${entry}.create`, `${entry}.read`, `${entry}.update`, `${entry}.delete`],
  ),
  'branch.read',
  'user.create',
  'tenant.update',
  'workflow.definition.read',
  'workflow.definition.create',
  'workflow.definition.publish',
  'workflow.task.read',
  'workflow.task.decide',
];

describe('HR workflow callback replay and idempotency regression suite', () => {
  let value: Awaited<ReturnType<typeof fixture>>;

  afterAll(async () => {
    if (value) await closeFixture(value);
  });

  it('guarantees idempotent and branch-scoped callbacks for recruitment, attendance corrections, employee requests, reimbursements, and loans', async () => {
    value = await fixture();
    const repo = new PostgresPlatformRepository(value.pool);
    const bootstrap = new TenantBootstrapService(repo, new BcryptPasswordHasher());
    const tenantSeed = seed('HR Replay', hrPermissions);
    const tenant = await bootstrap.bootstrapTenant(tenantSeed);
    await enableTenantModulesForFixture(value.pool, tenant.tenantId, ['hr']);
    const token = await login(value.app, tenantSeed, tenant.tenantId);
    expect(await value.app.moduleAccessService.isModuleEnabled(tenant.tenantId, 'workflow')).toBe(false);
    const enabledWorkflow = await value.app.inject({
      method: 'POST',
      url: '/api/v1/auth/modules/workflow/enable',
      headers: headers(token, tenant.tenantId),
    });
    expect(enabledWorkflow.statusCode).toBe(200);
    expect(await value.app.moduleAccessService.isModuleEnabled(tenant.tenantId, 'workflow')).toBe(true);
    expect(
      (
        await value.app.inject({
          method: 'GET',
          url: '/api/v1/workflow/definitions',
          headers: headers(token, tenant.tenantId),
        })
      ).statusCode,
    ).toBe(200);
    const disabledWorkflow = await value.app.inject({
      method: 'POST',
      url: '/api/v1/auth/modules/workflow/disable',
      headers: headers(token, tenant.tenantId),
    });
    expect(disabledWorkflow.statusCode).toBe(200);
    expect(await value.app.moduleAccessService.isModuleEnabled(tenant.tenantId, 'workflow')).toBe(false);
    const deniedWorkflowRead = await value.app.inject({
      method: 'GET',
      url: '/api/v1/workflow/definitions',
      headers: headers(token, tenant.tenantId),
    });
    expect(deniedWorkflowRead.statusCode).toBe(403);
    const reenabledWorkflow = await value.app.inject({
      method: 'POST',
      url: '/api/v1/auth/modules/workflow/enable',
      headers: headers(token, tenant.tenantId),
    });
    expect(reenabledWorkflow.statusCode).toBe(200);
    expect(await value.app.moduleAccessService.isModuleEnabled(tenant.tenantId, 'workflow')).toBe(true);
    expect(
      (
        await value.app.inject({
          method: 'GET',
          url: '/api/v1/workflow/definitions',
          headers: headers(token, tenant.tenantId),
        })
      ).statusCode,
    ).toBe(200);
    const reviewerUsername = `hr-replay-approver-${Date.now()}`;
    const reviewerPassword = 'ReplayApproverPassword123!';
    const reviewerEmail = `${reviewerUsername}@example.com`;
    const reviewerRegistration = await value.app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      headers: headers(token, tenant.tenantId),
      payload: {
        username: reviewerUsername,
        email: reviewerEmail,
        password: reviewerPassword,
      },
    });
    expect(reviewerRegistration.statusCode).toBe(201);
    const reviewerId = reviewerRegistration.json().user.id as string;
    await value.adminPool.query(
      `INSERT INTO role_permissions (tenant_id, role_id, permission_id)
       SELECT $1, ur.role_id, p.id
         FROM user_roles ur
         JOIN roles r ON r.id = ur.role_id AND r.tenant_id = ur.tenant_id
         JOIN permissions p ON p.permission_key = 'workflow.task.decide'
        WHERE ur.tenant_id = $1 AND ur.user_id = $2 AND r.code = 'member'
       ON CONFLICT (role_id, permission_id, tenant_id) DO NOTHING`,
      [tenant.tenantId, reviewerId],
    );
    const reviewerToken = await login(
      value.app,
      {
        ...tenantSeed,
        administrator: {
          ...tenantSeed.administrator,
          username: reviewerUsername,
          password: reviewerPassword,
        },
      },
      tenant.tenantId,
    );

    const fyId = (
      await value.adminPool.query<{ id: string }>(
        `SELECT id FROM financial_years WHERE tenant_id = $1 AND is_active = true AND is_deleted = false LIMIT 1`,
        [tenant.tenantId],
      )
    ).rows[0].id;
    const hrService = value.app.hrService;
    const workflowService = value.app.workflowService;
    const ctx = {
      tenantId: tenant.tenantId,
      branchId: tenant.branchId,
      financialYearId: fyId,
      userId: tenant.userId,
    };
    const reviewerCtx = { ...ctx, userId: reviewerId };

    const unauthorizedBranchId = uuidV7();
    await value.adminPool.query(
      `INSERT INTO branches (id, tenant_id, code, name, status, is_head_office, is_default, city, country, timezone)
       VALUES ($1, $2, $3, 'Unauthorized Replay Branch', 'active', false, false, 'Pune', 'IN', 'UTC')`,
      [unauthorizedBranchId, tenant.tenantId, `UNR-${unauthorizedBranchId.slice(0, 8)}`],
    );

    const employeeRes = await value.app.inject({
      method: 'POST',
      url: '/api/v1/hr/employees',
      headers: headers(token, tenant.tenantId),
      payload: {
        employee_no: 'EMP-REPLAY-1',
        first_name: 'Replay',
        last_name: 'Worker',
        joining_date: '2026-01-01',
        employment_status: 'ACTIVE',
        employment_type: 'PERMANENT',
        branch_id: tenant.branchId,
      },
    });
    expect(employeeRes.statusCode).toBe(200);
    const employeeId = employeeRes.json().record.id as string;

    // 1. HR_RECRUITMENT_REQUISITION (including requester self-approval denial and API replay)
    const def = await workflowService.createDefinition(ctx, {
      documentType: 'HR_RECRUITMENT_REQUISITION',
      name: 'HR Requisition Approval',
      approvalRequired: true,
      allowCorrection: true,
      allowDelegation: false,
      levels: [
        {
          levelNumber: 1,
          completionPolicy: 'ANY',
          approverUserIds: [tenant.userId, reviewerId],
        },
      ],
    });
    await workflowService.validateDefinition(ctx, def.versionId);
    await workflowService.activateDefinition(ctx, def.versionId);

    const definitionsResponse = await value.app.inject({
      method: 'GET',
      url: '/api/v1/workflow/definitions',
      headers: headers(token, tenant.tenantId),
    });
    expect(definitionsResponse.statusCode).toBe(200);
    expect(definitionsResponse.json().items).toEqual(
      expect.arrayContaining([expect.objectContaining({ documentType: 'HR_RECRUITMENT_REQUISITION' })]),
    );

    const reqRes = await value.app.inject({
      method: 'POST',
      url: '/api/v1/hr/requisitions',
      headers: headers(token, tenant.tenantId),
      payload: {
        requisition_no: 'REQ-REPLAY-1',
        title: 'Backend Engineer',
        vacancies: 2,
      },
    });
    expect(reqRes.statusCode).toBe(200);
    const requisitionId = reqRes.json().record.id as string;

    const submitReq = await hrService.submitForApproval(ctx, 'requisitions', requisitionId, 1);
    expect(submitReq.result.status).toBe('RUNNING');
    const instances = (await workflowService.listInstances(ctx, 'HR_RECRUITMENT_REQUISITION', requisitionId)) as Array<{
      id: string;
      version: number;
    }>;
    expect(instances).toHaveLength(1);
    const instancesResponse = await value.app.inject({
      method: 'GET',
      url: `/api/v1/workflow/instances?documentType=HR_RECRUITMENT_REQUISITION&documentId=${requisitionId}`,
      headers: headers(token, tenant.tenantId),
    });
    expect(instancesResponse.statusCode).toBe(200);
    expect(instancesResponse.json().workflowInstances).toHaveLength(1);
    const instanceResponse = await value.app.inject({
      method: 'GET',
      url: `/api/v1/workflow/instances/${instances[0].id}`,
      headers: headers(token, tenant.tenantId),
    });
    expect(instanceResponse.statusCode).toBe(200);
    expect(instanceResponse.json().workflow).toMatchObject({
      id: instances[0].id,
      document_type: 'HR_RECRUITMENT_REQUISITION',
    });
    const instanceDetail = (await workflowService.getInstance(ctx, instances[0].id)) as { version: number };
    const taskRows = (
      await value.adminPool.query<{ id: string; assigned_user_id: string }>(
        'SELECT id, assigned_user_id FROM workflow_tasks WHERE workflow_instance_id = $1 AND tenant_id = $2',
        [instances[0].id, tenant.tenantId],
      )
    ).rows;
    expect(taskRows).toHaveLength(2);
    const requesterTask = taskRows.find((task) => task.assigned_user_id === tenant.userId);
    const reviewerTask = taskRows.find((task) => task.assigned_user_id === reviewerId);
    expect(requesterTask).toBeDefined();
    expect(reviewerTask).toBeDefined();
    const selfApproval = await value.app.inject({
      method: 'POST',
      url: `/api/v1/workflow/instances/${instances[0].id}/tasks/${requesterTask!.id}/decision`,
      headers: headers(token, tenant.tenantId),
      payload: {
        decision: 'APPROVE',
        expectedVersion: instanceDetail.version,
        operationKey: `self-approve-${uuidV7()}`,
      },
    });
    expect(selfApproval.statusCode).toBe(403);
    expect(selfApproval.json().error.message).toContain('recorded requester different from the approver');
    await value.adminPool.query('UPDATE workflow_instances SET created_by = NULL WHERE id = $1 AND tenant_id = $2', [
      instances[0].id,
      tenant.tenantId,
    ]);
    const approvalWithoutRequester = await value.app.inject({
      method: 'POST',
      url: `/api/v1/workflow/instances/${instances[0].id}/tasks/${requesterTask!.id}/decision`,
      headers: headers(token, tenant.tenantId),
      payload: {
        decision: 'APPROVE',
        expectedVersion: instanceDetail.version,
        operationKey: `unowned-approve-${uuidV7()}`,
      },
    });
    await value.adminPool.query('UPDATE workflow_instances SET created_by = $3 WHERE id = $1 AND tenant_id = $2', [
      instances[0].id,
      tenant.tenantId,
      tenant.userId,
    ]);
    expect(approvalWithoutRequester.statusCode).toBe(403);
    const unchangedInstance = (await workflowService.getInstance(ctx, instances[0].id)) as {
      status: string;
      version: number;
    };
    expect(unchangedInstance).toMatchObject({ status: 'RUNNING', version: instanceDetail.version });
    const unchangedTask = await value.adminPool.query<{ status: string }>(
      'SELECT status FROM workflow_tasks WHERE id = $1 AND tenant_id = $2',
      [requesterTask!.id, tenant.tenantId],
    );
    expect(unchangedTask.rows[0].status).toBe('PENDING');

    // Correction -> resubmit -> approve -> replay with same operationKey and concurrent direct callback
    const corrOpKey = `corr-${uuidV7()}`;
    const correction = await value.app.inject({
      method: 'POST',
      url: `/api/v1/workflow/instances/${instances[0].id}/tasks/${reviewerTask!.id}/decision`,
      headers: headers(reviewerToken, tenant.tenantId),
      payload: {
        decision: 'CORRECTION',
        expectedVersion: instanceDetail.version,
        operationKey: corrOpKey,
      },
    });
    expect(correction.statusCode).toBe(200);
    const afterCorr = await hrService.get(ctx, 'requisitions', requisitionId);
    expect(afterCorr.status).toBe('CORRECTION');

    const resubmitReq = await hrService.submitForApproval(ctx, 'requisitions', requisitionId, 1);
    expect(resubmitReq.result.status).toBe('RUNNING');
    const instances2 = (await workflowService.listInstances(
      ctx,
      'HR_RECRUITMENT_REQUISITION',
      requisitionId,
    )) as Array<{
      id: string;
      version: number;
    }>;
    expect(instances2).toHaveLength(2);
    const activeInst2 = instances2[0];
    const activeDetail2 = (await workflowService.getInstance(ctx, activeInst2.id)) as { version: number };
    const taskRows2 = (
      await value.adminPool.query<{ id: string; assigned_user_id: string }>(
        'SELECT id, assigned_user_id FROM workflow_tasks WHERE workflow_instance_id = $1 AND tenant_id = $2',
        [activeInst2.id, tenant.tenantId],
      )
    ).rows;
    const reviewerTask2 = taskRows2.find((task) => task.assigned_user_id === reviewerId);
    expect(reviewerTask2).toBeDefined();

    const approveOpKey = `approve-${uuidV7()}`;
    const firstDecide = await value.app.inject({
      method: 'POST',
      url: `/api/v1/workflow/instances/${activeInst2.id}/tasks/${reviewerTask2!.id}/decision`,
      headers: headers(reviewerToken, tenant.tenantId),
      payload: {
        decision: 'APPROVE',
        expectedVersion: activeDetail2.version,
        operationKey: approveOpKey,
      },
    });
    const replayedDecide = await value.app.inject({
      method: 'POST',
      url: `/api/v1/workflow/instances/${activeInst2.id}/tasks/${reviewerTask2!.id}/decision`,
      headers: headers(reviewerToken, tenant.tenantId),
      payload: {
        decision: 'APPROVE',
        expectedVersion: activeDetail2.version,
        operationKey: approveOpKey,
      },
    });
    expect(firstDecide.statusCode).toBe(200);
    expect(replayedDecide.statusCode).toBe(200);
    expect(firstDecide.json().result.documentStatus).toBe('APPROVED');
    expect(replayedDecide.json().result.documentStatus).toBe('APPROVED');

    const [cReq1, cReq2] = await Promise.all([
      hrService.applyWorkflowDecision(reviewerCtx, 'HR_RECRUITMENT_REQUISITION', requisitionId, 'APPROVED'),
      hrService.applyWorkflowDecision(reviewerCtx, 'HR_RECRUITMENT_REQUISITION', requisitionId, 'APPROVED'),
    ]);
    expect(cReq1.status).toBe('APPROVED');
    expect(cReq2.status).toBe('APPROVED');
    await expect(
      hrService.applyWorkflowDecision(reviewerCtx, 'HR_RECRUITMENT_REQUISITION', requisitionId, 'REJECTED'),
    ).rejects.toThrow('different final workflow decision');

    // 2. HR_ATTENDANCE_CORRECTION (both hr_attendance_corrections & hr_attendance_regularizations)
    const corrCreate = await hrService.create(ctx, 'attendanceCorrections', {
      employee_id: employeeId,
      attendance_date: '2026-08-10',
      requested_check_in: '2026-08-10T09:00:00Z',
      requested_check_out: '2026-08-10T18:00:00Z',
      reason: 'Forgot badge',
    });
    const [corr1, corr2] = await Promise.all([
      hrService.applyWorkflowDecision(ctx, 'HR_ATTENDANCE_CORRECTION', corrCreate.id, 'APPROVED'),
      hrService.applyWorkflowDecision(ctx, 'HR_ATTENDANCE_CORRECTION', corrCreate.id, 'APPROVED'),
    ]);
    expect(corr1.status).toBe('APPROVED');
    expect(corr2.status).toBe('APPROVED');
    await expect(
      hrService.applyWorkflowDecision(ctx, 'HR_ATTENDANCE_CORRECTION', corrCreate.id, 'REJECTED'),
    ).rejects.toThrow('different final workflow decision');

    const attendanceCount = await withTenantContext(
      value.pool,
      'app.current_tenant_id',
      tenant.tenantId,
      async (client) => {
        const res = await client.query<{ count: string; source: string }>(
          `SELECT count(*)::text AS count, MAX(source) AS source
           FROM public.hr_attendance
          WHERE tenant_id = $1 AND employee_id = $2 AND attendance_date = '2026-08-10'`,
          [tenant.tenantId, employeeId],
        );
        return res.rows[0];
      },
    );
    expect(attendanceCount).toEqual({ count: '1', source: 'CORRECTION' });

    const regCreate = await hrService.create(ctx, 'attendanceRegularizations', {
      employee_id: employeeId,
      requested_date: '2026-08-11',
      requested_check_in: '2026-08-11T09:30:00Z',
      requested_check_out: '2026-08-11T17:30:00Z',
      reason: 'Remote shift',
    });
    const reg1 = await hrService.applyWorkflowDecision(ctx, 'HR_ATTENDANCE_CORRECTION', regCreate.id, 'APPROVED');
    const reg2 = await hrService.applyWorkflowDecision(ctx, 'HR_ATTENDANCE_CORRECTION', regCreate.id, 'APPROVED');
    expect(reg1.status).toBe('APPROVED');
    expect(reg2.status).toBe('APPROVED');
    await expect(
      hrService.applyWorkflowDecision(ctx, 'HR_ATTENDANCE_CORRECTION', regCreate.id, 'REJECTED'),
    ).rejects.toThrow('different final workflow decision');

    // 3. HR_EMPLOYEE_REQUEST
    const empReq = await hrService.create(ctx, 'employeeRequests', {
      employee_id: employeeId,
      request_type: 'ADDRESS_CHANGE',
      payload: { city: 'Pune' },
    });
    const [er1, er2] = await Promise.all([
      hrService.applyWorkflowDecision(ctx, 'HR_EMPLOYEE_REQUEST', empReq.id, 'APPROVED'),
      hrService.applyWorkflowDecision(ctx, 'HR_EMPLOYEE_REQUEST', empReq.id, 'APPROVED'),
    ]);
    expect(er1.status).toBe('APPROVED');
    expect(er2.status).toBe('APPROVED');
    expect(er1.resolved_at).toBeTruthy();
    await expect(hrService.applyWorkflowDecision(ctx, 'HR_EMPLOYEE_REQUEST', empReq.id, 'REJECTED')).rejects.toThrow(
      'different final workflow decision',
    );

    // 4 & 5. HR_PAYROLL_REIMBURSEMENT and HR_PAYROLL_LOAN + verify payroll calculation side effect
    const structure = await hrService.create(ctx, 'salaryStructures', {
      code: 'STR-RPL',
      name: 'Replay Structure',
      effective_from: '2026-01-01',
    });
    await hrService.create(ctx, 'employeeSalary', {
      employee_id: employeeId,
      salary_structure_id: structure.id,
      effective_from: '2026-01-01',
      gross_monthly: 40000,
    });
    const period = await hrService.create(ctx, 'payrollPeriods', {
      code: '2026-09-RPL',
      period_start: '2026-09-01',
      period_end: '2026-09-30',
    });

    const reimb = await hrService.create(ctx, 'payrollReimbursements', {
      employee_id: employeeId,
      payroll_period_id: period.id,
      category: 'TRAVEL',
      amount: 2500,
      description: 'Client visit',
    });
    const loan = await hrService.create(ctx, 'payrollLoans', {
      employee_id: employeeId,
      loan_type: 'ADVANCE',
      principal: 12000,
      installment_amount: 1500,
      outstanding: 12000,
      start_date: '2026-08-01',
    });
    expect(loan.status).toBe('PENDING');

    // Unapproved loan/reimbursement must NOT affect payroll yet
    const preRun = await hrService.create(ctx, 'payrollRuns', { payroll_period_id: period.id });
    await expect(hrService.calculatePayroll(ctx, preRun.id)).rejects.toThrow('versioned attendance/proration policy');
    const policyValidation = await hrService.validatePayroll(ctx, preRun.id);
    expect(policyValidation.status).toBe('FAILED');
    expect(policyValidation.issues).toContainEqual(
      expect.arrayContaining(['ERROR', 'ATTENDANCE_POLICY_NOT_CONFIGURED', expect.any(String)]),
    );

    // Approve both concurrently + replay sequentially
    const [reimb1, reimb2] = await Promise.all([
      hrService.applyWorkflowDecision(ctx, 'HR_PAYROLL_REIMBURSEMENT', reimb.id, 'APPROVED'),
      hrService.applyWorkflowDecision(ctx, 'HR_PAYROLL_REIMBURSEMENT', reimb.id, 'APPROVED'),
    ]);
    expect(reimb1.status).toBe('APPROVED');
    expect(reimb2.status).toBe('APPROVED');
    await expect(
      hrService.applyWorkflowDecision(ctx, 'HR_PAYROLL_REIMBURSEMENT', reimb.id, 'REJECTED'),
    ).rejects.toThrow('different final workflow decision');

    const [loan1, loan2] = await Promise.all([
      hrService.applyWorkflowDecision(ctx, 'HR_PAYROLL_LOAN', loan.id, 'APPROVED'),
      hrService.applyWorkflowDecision(ctx, 'HR_PAYROLL_LOAN', loan.id, 'APPROVED'),
    ]);
    expect(loan1.status).toBe('APPROVED');
    expect(loan2.status).toBe('APPROVED');
    await expect(hrService.applyWorkflowDecision(ctx, 'HR_PAYROLL_LOAN', loan.id, 'REJECTED')).rejects.toThrow(
      'different final workflow decision',
    );

    await expect(hrService.calculatePayroll(ctx, preRun.id)).rejects.toThrow('versioned attendance/proration policy');
    const unchangedLoan = await value.adminPool.query<{ outstanding: string }>(
      'SELECT outstanding FROM public.hr_payroll_loans WHERE tenant_id=$1 AND id=$2',
      [tenant.tenantId, loan.id],
    );
    expect(Number(unchangedLoan.rows[0].outstanding)).toBe(12000);
    const noPayslips = await value.adminPool.query<{ count: number }>(
      'SELECT count(*)::int AS count FROM public.hr_payslips WHERE tenant_id=$1 AND payroll_run_id=$2',
      [tenant.tenantId, preRun.id],
    );
    expect(noPayslips.rows[0].count).toBe(0);

    // Invalid & unauthorized callback checks across the 5 document types
    await expect(hrService.applyWorkflowDecision(ctx, 'HR_UNKNOWN_DOC', uuidV7(), 'APPROVED')).rejects.toThrow(
      'Unsupported HR workflow document',
    );
    await expect(hrService.applyWorkflowDecision(ctx, 'HR_PAYROLL_LOAN', 'not-a-uuid', 'APPROVED')).rejects.toThrow(
      'Invalid HR document id',
    );
    await expect(
      hrService.applyWorkflowDecision(
        { tenantId: tenant.tenantId, userId: tenant.userId, branchId: unauthorizedBranchId },
        'HR_PAYROLL_REIMBURSEMENT',
        reimb.id,
        'APPROVED',
      ),
    ).rejects.toThrow('not authorized for this branch');
    await expect(
      hrService.applyWorkflowDecision(
        { tenantId: tenant.tenantId, userId: tenant.userId, branchId: null },
        'HR_EMPLOYEE_REQUEST',
        empReq.id,
        'APPROVED',
      ),
    ).rejects.toThrow('Branch context is required');
  });
});
