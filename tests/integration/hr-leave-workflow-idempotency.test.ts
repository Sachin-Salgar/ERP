import { afterAll, describe, expect, it, vi } from 'vitest';
import type { Pool } from 'pg';
import { v7 as uuidV7 } from 'uuid';

import { HrService } from '../../src/application/services/hr-service.js';
import { PlatformBootstrapService } from '../../src/application/services/platform-bootstrap-service.js';
import { TenantBootstrapService } from '../../src/application/services/tenant-bootstrap-service.js';
import { BcryptPasswordHasher } from '../../src/infrastructure/security/bcrypt-password-hasher.js';
import { PostgresPlatformRepository } from '../../src/infrastructure/database/repositories/postgres-platform-repository.js';
import { UnitOfWork } from '../../src/infrastructure/database/unit-of-work.js';
import { withTenantContext } from '../../src/infrastructure/database/tenant-context.js';
import { createIntegrationFixturePool } from './database.js';

const permissions = [
  'hr.employee.create',
  'hr.leave_type.create',
  'hr.leave_balance.create',
  'hr.leave_balance.update',
  'hr.leave_balance.delete',
  'hr.leave_transaction.create',
  'hr.leave_transaction.update',
  'hr.leave_transaction.delete',
  'hr.leave_request.create',
];

function tenantInput(suffix: string) {
  const slug = `hr-leave-${suffix}`.toLowerCase();
  return {
    tenant: {
      name: 'HR Leave Idempotency',
      displayName: 'HR Leave Idempotency',
      subdomain: slug,
      slug,
      timezone: 'UTC',
      currency: 'USD',
      locale: 'en_US',
    },
    Tenant: {
      code: `HL${suffix}`.slice(0, 18),
      name: 'HR Leave Idempotency',
      fiscalCalendar: 'standard',
    },
    branch: {
      code: `HLB${suffix}`.slice(0, 15),
      name: 'HR Leave Branch',
      city: 'Pune',
      country: 'IN',
    },
    administrator: {
      username: `hr-leave-${suffix}`.slice(0, 40),
      email: `hr-leave-${suffix}@example.com`,
      password: 'Password123!',
    },
    role: { code: `hr-leave-${suffix}`.slice(0, 20), name: 'HR Leave Admin' },
    permissions,
    subscriptionPlanName: 'Starter',
    initialFinancialYear: {
      name: `FY-HL-${suffix}`,
      startDate: '2026-04-01',
      endDate: '2027-03-31',
    },
  };
}

describe('HR leave workflow decision idempotency', () => {
  let pool: Pool | undefined;

  afterAll(async () => {
    await pool?.end();
  });

  it('consumes an approved leave request balance only once when its callback is replayed', async () => {
    pool = createIntegrationFixturePool();
    const repository = new PostgresPlatformRepository(pool);
    await new PlatformBootstrapService(repository).seedReferenceData();

    const suffix = Date.now().toString() + uuidV7().slice(0, 8);
    const tenant = await new TenantBootstrapService(repository, new BcryptPasswordHasher()).bootstrapTenant(
      tenantInput(suffix),
    );
    const context = {
      tenantId: tenant.tenantId,
      userId: uuidV7(),
      branchId: tenant.branchId,
    };
    const instances: Array<{ status: string }> = [];
    let failAfterWorkflowCreation = true;
    const workflow = {
      listInstances: vi.fn(async () => instances),
      onDocumentSubmitted: vi.fn(
        async (
          _context: unknown,
          _documentType: string,
          _documentId: string,
          _expectedVersion: number,
          _operationKey: string,
        ) => {
          instances.unshift({ status: 'RUNNING' });
          if (failAfterWorkflowCreation) {
            failAfterWorkflowCreation = false;
            throw new Error('Simulated lost workflow response after instance creation.');
          }
          return { status: 'RUNNING' };
        },
      ),
    };
    const transactionRunner = new UnitOfWork(pool);
    const service = new HrService(
      pool,
      'app.current_tenant_id',
      {
        hasPermission: vi.fn(async () => true),
        hasBranchAccess: vi.fn(async () => true),
      },
      { isModuleEnabled: vi.fn(async () => true) },
      transactionRunner,
      { record: vi.fn(async () => undefined) },
      workflow,
    );

    const employee = await service.create(context, 'employees', {
      employee_no: `LEAVE-${suffix}`,
      first_name: 'Leave',
      last_name: 'Test',
      joining_date: '2026-01-01',
      employment_status: 'ACTIVE',
      employment_type: 'PERMANENT',
      branch_id: tenant.branchId,
    });
    const leaveType = await service.create(context, 'leaveTypes', {
      code: `ANNUAL-${suffix}`,
      name: 'Annual Leave',
      accrual_method: 'ANNUAL',
      annual_entitlement: 10,
    });
    const initializedBalances = await service.initializeLeaveBalances(context, employee.id, 2026);
    const initializedBalance = initializedBalances[0];
    expect(initializedBalance).toBeDefined();
    await expect(
      service.create(context, 'leaveBalances', {
        employee_id: employee.id,
        leave_type_id: leaveType.id,
        year: 2026,
        opening: 100,
      }),
    ).rejects.toThrow('read-only');
    await expect(service.update(context, 'leaveBalances', initializedBalance.id, { adjusted: 100 })).rejects.toThrow(
      'read-only',
    );
    await expect(service.remove(context, 'leaveBalances', initializedBalance.id)).rejects.toThrow('cannot be deleted');
    await expect(
      service.create(context, 'leaveTransactions', {
        employee_id: employee.id,
        leave_type_id: leaveType.id,
        year: 2026,
        transaction_type: 'ADJUSTMENT',
        amount: 100,
      }),
    ).rejects.toThrow('append-only');
    const initializedTransaction = await withTenantContext(
      pool,
      'app.current_tenant_id',
      tenant.tenantId,
      async (client) =>
        client.query<{ id: string }>(
          'SELECT id FROM public.hr_leave_transactions WHERE tenant_id=$1 AND employee_id=$2 AND leave_type_id=$3 AND year=$4',
          [tenant.tenantId, employee.id, leaveType.id, 2026],
        ),
    );
    expect(initializedTransaction.rows[0]).toBeDefined();
    await expect(
      service.update(context, 'leaveTransactions', initializedTransaction.rows[0].id, { amount: 0 }),
    ).rejects.toThrow('append-only');
    await expect(service.remove(context, 'leaveTransactions', initializedTransaction.rows[0].id)).rejects.toThrow(
      'append-only',
    );
    const leaveRequest = await service.create(context, 'leaveRequests', {
      employee_id: employee.id,
      leave_type_id: leaveType.id,
      start_date: '2026-08-03',
      end_date: '2026-08-05',
      days: 3,
      reason: 'Annual leave',
    });

    await expect(service.submitForApproval(context, 'leaveRequests', leaveRequest.id)).rejects.toThrow(
      'Simulated lost workflow response',
    );
    await service.submitForApproval(context, 'leaveRequests', leaveRequest.id);
    await service.submitForApproval(context, 'leaveRequests', leaveRequest.id);
    expect(workflow.onDocumentSubmitted).toHaveBeenCalledTimes(1);
    await expect(service.get(context, 'leaveRequests', leaveRequest.id)).resolves.toMatchObject({
      status: 'SUBMITTED',
    });

    instances[0] = { status: 'CORRECTION_REQUESTED' };
    await service.applyWorkflowDecision(context, 'HR_LEAVE_REQUEST', leaveRequest.id, 'CORRECTION');
    await service.submitForApproval(context, 'leaveRequests', leaveRequest.id);
    expect(workflow.onDocumentSubmitted).toHaveBeenCalledTimes(2);
    expect(workflow.onDocumentSubmitted.mock.calls[0]?.[4]).not.toBe(workflow.onDocumentSubmitted.mock.calls[1]?.[4]);

    const firstDecision = await service.applyWorkflowDecision(context, 'HR_LEAVE_REQUEST', leaveRequest.id, 'APPROVED');
    const replayedDecision = await service.applyWorkflowDecision(
      context,
      'HR_LEAVE_REQUEST',
      leaveRequest.id,
      'APPROVED',
    );

    const result = await withTenantContext(pool, 'app.current_tenant_id', tenant.tenantId, async (client) => {
      const balance = await client.query<{ used: string }>(
        'SELECT used FROM public.hr_leave_balances WHERE tenant_id=$1 AND employee_id=$2 AND leave_type_id=$3 AND year=$4',
        [tenant.tenantId, employee.id, leaveType.id, 2026],
      );
      const transactions = await client.query<{ count: string }>(
        `SELECT count(*)::text AS count FROM public.hr_leave_transactions
           WHERE tenant_id=$1 AND reference_id=$2 AND transaction_type='USAGE'`,
        [tenant.tenantId, leaveRequest.id],
      );
      return { used: balance.rows[0]?.used, usageCount: transactions.rows[0]?.count };
    });

    expect(firstDecision.status).toBe('APPROVED');
    expect(replayedDecision.status).toBe('APPROVED');
    expect(Number(result.used)).toBe(3);
    expect(Number(result.usageCount)).toBe(1);

    const payrollPeriod = await service.create(context, 'payrollPeriods', {
      code: `PAY-${suffix}`,
      period_start: '2026-08-01',
      period_end: '2026-08-31',
    });
    const payrollRun = await service.create(context, 'payrollRuns', {
      payroll_period_id: payrollPeriod.id,
    });
    await expect(service.applyWorkflowDecision(context, 'HR_PAYROLL_RUN', payrollRun.id, 'APPROVED')).rejects.toThrow(
      'versioned attendance/proration policy',
    );
    await expect(service.applyWorkflowDecision(context, 'HR_PAYROLL_RUN', payrollRun.id, 'APPROVED')).rejects.toThrow(
      'versioned attendance/proration policy',
    );
  });
});
