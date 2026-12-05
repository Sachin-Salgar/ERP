import Fastify from 'fastify';
import type { Pool } from 'pg';
import { describe, expect, it, vi } from 'vitest';
import { v7 as uuidV7 } from 'uuid';

import { ValidationError } from '../../src/domain/errors.js';
import { buildErrorHandler } from '../../src/infrastructure/http/error-handler.js';
import { HrService } from '../../src/application/services/hr-service.js';
import { HR_RESOURCE_REGISTRY, requiresBranchContext } from '../../src/application/services/hr-scope.js';
import hrRoutes from '../../src/presentation/http/routes/hr.js';

function createService(overrides?: {
  hasPermission?: (tenantId: string, userId: string, key: string) => Promise<boolean>;
  hasBranchAccess?: (tenantId: string, userId: string, branchId: string) => Promise<boolean>;
  isModuleEnabled?: (tenantId: string, moduleCode: string) => Promise<boolean>;
}) {
  const transactionRunner = {
    runInTransaction: <T>(callback: () => Promise<T>) => callback(),
  };
  const authorization = {
    hasPermission: vi.fn(overrides?.hasPermission ?? (async () => true)),
    hasBranchAccess: vi.fn(overrides?.hasBranchAccess ?? (async () => true)),
  };
  const modules = {
    isModuleEnabled: vi.fn(overrides?.isModuleEnabled ?? (async () => true)),
  };
  const audit = { record: vi.fn(async () => undefined) };
  const service = new HrService({} as Pool, 'app.current_tenant_id', authorization, modules, transactionRunner, audit);
  return { service, authorization, modules };
}

describe('HR generic mutation safeguards', () => {
  const contextNoBranch = {
    tenantId: uuidV7(),
    userId: uuidV7(),
    branchId: null,
  };
  const branchContext = {
    tenantId: contextNoBranch.tenantId,
    userId: contextNoBranch.userId,
    branchId: uuidV7(),
  };

  it('does not allow generic employee creation to assign a login identity', async () => {
    const { service } = createService();

    await expect(
      service.create(branchContext, 'employees', {
        employee_no: 'EMP-001',
        user_id: uuidV7(),
      }),
    ).rejects.toThrow('System-managed HR fields');
  });

  it('revalidates the current branch access before HR reads', async () => {
    const { service } = createService({ hasBranchAccess: async () => false });

    await expect(service.list({ ...contextNoBranch, branchId: uuidV7() }, 'employees')).rejects.toThrow(
      'not authorized for this branch',
    );
  });

  it('fails closed when branch context is missing for branch-scoped and employee-scoped resources', async () => {
    const { service } = createService();

    await expect(service.list(contextNoBranch, 'employees')).rejects.toThrow('Branch context is required');
    await expect(service.list(contextNoBranch, 'payslips')).rejects.toThrow('Branch context is required');
    await expect(service.get(contextNoBranch, 'leaveRequests', uuidV7())).rejects.toThrow('Branch context is required');
    await expect(
      service.create(contextNoBranch, 'employeeSalary', { employee_id: uuidV7(), gross_monthly: 1000 }),
    ).rejects.toThrow('Branch context is required');
    await expect(
      service.applyWorkflowDecision(contextNoBranch, 'HR_PAYROLL_LOAN', uuidV7(), 'APPROVED'),
    ).rejects.toThrow('Branch context is required');
  });

  it('does not allow generic HR updates to reassign branch ownership', async () => {
    const { service } = createService();

    await expect(
      service.update(branchContext, 'employees', uuidV7(), {
        branch_id: uuidV7(),
      }),
    ).rejects.toThrow('System-managed HR fields');
  });

  it('blocks generic mutation and ordinary read access for confidential legacy employee relations', async () => {
    const { service, authorization } = createService({
      hasPermission: async (_tenantId, _userId, permission) => permission === 'hr.employee_relation.read',
    });

    await expect(
      service.create(branchContext, 'employeeRelations', {
        employee_id: uuidV7(),
        subject: 'Confidential relation',
      }),
    ).rejects.toThrow('HR permission denied');
    await expect(service.list(branchContext, 'employeeRelations')).rejects.toThrow('HR permission denied');
    await expect(service.get(branchContext, 'employeeRelations', uuidV7())).rejects.toThrow('HR permission denied');
    expect(authorization.hasPermission).toHaveBeenCalledWith(
      branchContext.tenantId,
      branchContext.userId,
      'hr.case.manage',
    );
  });

  it('does not allow generic updates to bypass attendance import batch workflow state', async () => {
    const { service } = createService();

    await expect(
      service.update(branchContext, 'attendanceImportBatches', uuidV7(), {
        status: 'COMMITTED',
      }),
    ).rejects.toThrow('System-managed HR fields');
  });

  it('scopes attendance import rows to a batch and protects preview-managed rows', async () => {
    const { service } = createService();

    await expect(service.list(branchContext, 'attendanceImportRows')).rejects.toThrow('filtered by batchId');
    await expect(
      service.create(branchContext, 'attendanceImportRows', {
        batch_id: uuidV7(),
        status: 'VALID',
      }),
    ).rejects.toThrow('read-only');
    await expect(
      service.update(branchContext, 'attendanceImportRows', uuidV7(), {
        status: 'VALID',
      }),
    ).rejects.toThrow('read-only');
    await expect(service.remove(branchContext, 'attendanceImportRows', uuidV7())).rejects.toThrow('read-only');
  });

  it('does not allow generic HR creation to target another branch', async () => {
    const { service } = createService();

    await expect(
      service.create(branchContext, 'employees', {
        employee_no: 'EMP-002',
        branch_id: uuidV7(),
      }),
    ).rejects.toThrow('outside the current branch');
  });

  it('does not allow generic payroll updates to bypass workflow status', async () => {
    const { service } = createService();

    await expect(
      service.update(branchContext, 'payrollRuns', uuidV7(), {
        status: 'APPROVED',
      }),
    ).rejects.toThrow('System-managed HR fields');
    await expect(
      service.update(branchContext, 'payrollRuns', uuidV7(), {
        prepared_by: uuidV7(),
      }),
    ).rejects.toThrow('System-managed HR fields');
  });

  it('requires controlled lifecycle operations for payslip mutations', async () => {
    const { service } = createService();
    const payslipId = uuidV7();

    await expect(
      service.create(branchContext, 'payslips', {
        payroll_run_id: uuidV7(),
        employee_id: uuidV7(),
        gross: 1000,
      }),
    ).rejects.toThrow('generated through payroll calculation');
    await expect(service.update(branchContext, 'payslips', payslipId, { status: 'RELEASED' })).rejects.toThrow(
      'controlled release or correction operation',
    );
    await expect(service.remove(branchContext, 'payslips', payslipId)).rejects.toThrow('explicit withdrawal operation');
  });

  it('does not allow generic leave-request creation to set an approval status', async () => {
    const { service } = createService();

    await expect(
      service.create(branchContext, 'leaveRequests', {
        employee_id: uuidV7(),
        leave_type_id: uuidV7(),
        status: 'APPROVED',
      }),
    ).rejects.toThrow('System-managed HR fields');
  });

  it('blocks direct creation or update of append-only accessHistory', async () => {
    const { service } = createService();

    await expect(
      service.create(branchContext, 'accessHistory', { employee_id: uuidV7(), action: 'GRANT' }),
    ).rejects.toThrow('append-only');
  });

  it('keeps legalEntities readable but blocks generic HR mutations', async () => {
    const { service } = createService();

    expect(HR_RESOURCE_REGISTRY.legalEntities.readOnlyGeneric).toBe(true);
    await expect(service.create(contextNoBranch, 'legalEntities', { code: 'LE-1', name: 'Entity' })).rejects.toThrow(
      'read-only',
    );
    await expect(service.update(contextNoBranch, 'legalEntities', uuidV7(), { name: 'Changed' })).rejects.toThrow(
      'read-only',
    );
    await expect(service.update(branchContext, 'accessHistory', uuidV7(), { reason: 'tamper' })).rejects.toThrow(
      'append-only',
    );
  });

  it('requires branch context before submitting an HR record to workflow', async () => {
    const workflow = {
      listInstances: vi.fn(async () => []),
      onDocumentSubmitted: vi.fn(async () => ({ status: 'RUNNING' })),
    };
    const service = new HrService(
      {} as Pool,
      'app.current_tenant_id',
      {
        hasPermission: vi.fn(async () => true),
        hasBranchAccess: vi.fn(async () => true),
      },
      { isModuleEnabled: vi.fn(async () => true) },
      { runInTransaction: async <T>(callback: () => Promise<T>) => callback() },
      { record: vi.fn(async () => undefined) },
      workflow,
    );

    await expect(service.submitForApproval(contextNoBranch, 'leaveRequests', uuidV7())).rejects.toThrow(
      'Branch context is required',
    );
    expect(workflow.listInstances).not.toHaveBeenCalled();
    expect(workflow.onDocumentSubmitted).not.toHaveBeenCalled();
  });

  it('registers every HR table in the scope registry including 0018/0019 tables', () => {
    for (const kind of [
      'legalEntities',
      'grades',
      'headcountPlans',
      'wfhRequests',
      'businessTravelRequests',
      'missingPunchCases',
      'attendanceImportBatches',
      'attendanceImportRows',
      'statutoryCalculations',
      'payrollReversals',
      'payrollValidationResults',
      'attendanceStateHistory',
      'leavePolicyRuns',
      'accessHistory',
    ]) {
      expect(HR_RESOURCE_REGISTRY[kind]).toBeDefined();
    }
    expect(requiresBranchContext(HR_RESOURCE_REGISTRY.employees.scope)).toBe(true);
    expect(requiresBranchContext(HR_RESOURCE_REGISTRY.payslips.scope)).toBe(true);
    expect(requiresBranchContext(HR_RESOURCE_REGISTRY.payrollRuns.scope)).toBe(false);
    expect(requiresBranchContext(HR_RESOURCE_REGISTRY.leaveTypes.scope)).toBe(false);
  });

  it('rejects ineligible employees before user registration and compensates if linking fails', async () => {
    const tenantId = uuidV7();
    const userId = uuidV7();
    const branchId = uuidV7();
    const employeeId = uuidV7();
    const createdUserId = uuidV7();

    async function buildRouteApp(opts: {
      assertErr?: Error;
      linkErr?: Error;
      deactivateResult?: boolean | Error;
      isTest?: boolean;
      omitTenantAdmin?: boolean;
    }) {
      const appConfig = {
        NODE_ENV: opts.isTest === false ? 'production' : 'test',
        isTest: opts.isTest ?? true,
      } as any;
      const app = Fastify({ logger: false });
      app.setErrorHandler(buildErrorHandler(appConfig));
      const logErrors: Array<{ payload: unknown; message: string }> = [];
      app.addHook('onRequest', async (request) => {
        const origError = request.log.error.bind(request.log);
        vi.spyOn(request.log, 'error').mockImplementation(((payload: unknown, message?: string) => {
          logErrors.push({ payload, message: String(message ?? '') });
          origError(payload as any, message as any);
        }) as any);
      });
      const registerUser = vi.fn(async () => ({
        id: createdUserId,
        tenantId,
        defaultBranchId: branchId,
        username: 'emp.user',
        email: 'emp.user@example.com',
        status: 'active',
      }));
      const deactivateUser = vi.fn(async () => {
        if (opts.deactivateResult instanceof Error) throw opts.deactivateResult;
        return opts.deactivateResult ?? true;
      });
      const assertCanGrantAccess = vi.fn(async () => {
        if (opts.assertErr) throw opts.assertErr;
        return { id: employeeId, employment_status: 'ACTIVE', user_id: null };
      });
      const linkUser = vi.fn(async () => {
        if (opts.linkErr) throw opts.linkErr;
        return { id: employeeId, user_id: createdUserId };
      });

      app.decorate('appConfig', appConfig);
      app.decorate('jwtTokenService', {
        verifyAccessToken: vi.fn(() => ({
          sub: userId,
          tenantId,
          sessionId: uuidV7(),
          tokenType: 'access',
        })),
      } as any);
      app.decorate('authService', {
        validateSession: vi.fn(async () => ({
          id: userId,
          tenantId,
          branchId,
          defaultBranchId: branchId,
          username: 'admin',
          email: 'admin@example.com',
          status: 'active',
        })),
      } as any);
      app.decorate('authorizationService', { hasPermission: vi.fn(async () => true) } as any);
      app.decorate('moduleAccessService', { isModuleEnabled: vi.fn(async () => true) } as any);
      app.decorate('registrationService', { registerUser } as any);
      if (!opts.omitTenantAdmin) {
        app.decorate('tenantAdministrationService', { deactivateUser } as any);
      }
      app.decorate('hrService', { assertCanGrantAccess, linkUser } as any);

      await app.register(hrRoutes, { prefix: '/api/v1' });
      await app.ready();
      return { app, registerUser, deactivateUser, linkUser, logErrors };
    }

    // 1. Pre-check rejects EXITED/TERMINATED/RESIGNED BEFORE registerUser runs
    const precheckHarness = await buildRouteApp({
      assertErr: new ValidationError('Only ACTIVE or PROBATION employees can receive ERP access.'),
    });
    const res1 = await precheckHarness.app.inject({
      method: 'POST',
      url: `/api/v1/hr/employees/${employeeId}/grant-access`,
      headers: { authorization: 'Bearer token', 'x-tenant-id': tenantId },
      payload: { username: 'exited', email: 'exited@example.com', password: 'Password123!' },
    });
    expect(res1.statusCode).toBe(400);
    expect(precheckHarness.registerUser).not.toHaveBeenCalled();
    expect(precheckHarness.deactivateUser).not.toHaveBeenCalled();
    await precheckHarness.app.close();

    // 2. If dbPool transaction is missing in non-test production mode, fail closed BEFORE registerUser
    const prodNoTxHarness = await buildRouteApp({ isTest: false });
    const resProd = await prodNoTxHarness.app.inject({
      method: 'POST',
      url: `/api/v1/hr/employees/${employeeId}/grant-access`,
      headers: { authorization: 'Bearer token', 'x-tenant-id': tenantId },
      payload: { username: 'notx', email: 'notx@example.com', password: 'Password123!' },
    });
    expect(resProd.statusCode).toBe(503);
    expect(resProd.json().error.code).toBe('TRANSACTION_INFRASTRUCTURE_UNAVAILABLE');
    expect(prodNoTxHarness.registerUser).not.toHaveBeenCalled();
    await prodNoTxHarness.app.close();

    // 3. If linkUser fails outside a DB transaction in test harness, deactivateUser compensates cleanly
    const compHarness = await buildRouteApp({
      linkErr: new Error('Link failure'),
    });
    const res2 = await compHarness.app.inject({
      method: 'POST',
      url: `/api/v1/hr/employees/${employeeId}/grant-access`,
      headers: { authorization: 'Bearer token', 'x-tenant-id': tenantId },
      payload: { username: 'linkedfail', email: 'linkedfail@example.com', password: 'Password123!' },
    });
    expect(res2.statusCode).toBe(500);
    expect(compHarness.registerUser).toHaveBeenCalledTimes(1);
    expect(compHarness.linkUser).toHaveBeenCalledTimes(1);
    expect(compHarness.deactivateUser).toHaveBeenCalledWith(tenantId, createdUserId);
    await compHarness.app.close();

    // 4. If BOTH linkUser AND deactivateUser fail, log structured error and surface operational error
    for (const deactivateResult of [new Error('Deactivate failed'), false] as const) {
      const dualFailHarness = await buildRouteApp({
        linkErr: new Error('Link failure'),
        deactivateResult,
      });
      const res3 = await dualFailHarness.app.inject({
        method: 'POST',
        url: `/api/v1/hr/employees/${employeeId}/grant-access`,
        headers: { authorization: 'Bearer token', 'x-tenant-id': tenantId },
        payload: { username: 'dualfail', email: 'dualfail@example.com', password: 'Password123!' },
      });
      expect(res3.statusCode).toBe(500);
      expect(res3.json().error.code).toBe('ORPHANED_USER_COMPENSATION_FAILED');
      expect(dualFailHarness.deactivateUser).toHaveBeenCalledWith(tenantId, createdUserId);
      expect(
        dualFailHarness.logErrors.some(
          (entry) =>
            entry.message.includes('manual investigation required') &&
            (entry.payload as Record<string, unknown>)?.orphanedUserId === createdUserId &&
            (entry.payload as Record<string, unknown>)?.employeeId === employeeId,
        ),
      ).toBe(true);
      await dualFailHarness.app.close();
    }
  });
});
