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
      const balance = await client.query<{
        used: string;
        paid_used: string;
        unpaid_used: string;
        negative_balance: string;
      }>(
        'SELECT used::text,paid_used::text,unpaid_used::text,negative_balance::text FROM public.hr_leave_balances WHERE tenant_id=$1 AND employee_id=$2 AND leave_type_id=$3 AND year=$4',
        [tenant.tenantId, employee.id, leaveType.id, 2026],
      );
      const transactions = await client.query<{ balance_category: string; amount: string; count: string }>(
        `SELECT balance_category,SUM(amount)::text AS amount,count(*)::text AS count
           FROM public.hr_leave_transactions
          WHERE tenant_id=$1 AND reference_id=$2 AND transaction_type='USAGE'
          GROUP BY balance_category`,
        [tenant.tenantId, leaveRequest.id],
      );
      return { balance: balance.rows[0], transactions: transactions.rows };
    });

    expect(firstDecision.status).toBe('APPROVED');
    expect(replayedDecision.status).toBe('APPROVED');
    expect(Number(result.balance?.used)).toBe(3);
    expect(Number(result.balance?.paid_used)).toBe(3);
    expect(Number(result.balance?.unpaid_used)).toBe(0);
    expect(Number(result.balance?.negative_balance)).toBe(0);
    expect(result.transactions).toEqual([{ balance_category: 'PAID', amount: '3.00', count: '1' }]);

    const directLeaveType = await service.create(context, 'leaveTypes', {
      code: `DIRECT-${suffix}`,
      name: 'Direct Leave',
      accrual_method: 'ANNUAL',
      annual_entitlement: 10,
    });
    await service.create(context, 'leavePolicies', {
      leave_type_id: directLeaveType.id,
      name: 'Direct Leave Policy',
      status: 'ACTIVE',
      approval_required: false,
      auto_approve: false,
    });
    await service.initializeLeaveBalances(context, employee.id, 2026);
    const directRequest = await service.create(context, 'leaveRequests', {
      employee_id: employee.id,
      leave_type_id: directLeaveType.id,
      start_date: '2026-09-07',
      end_date: '2026-09-08',
      days: 2,
      reason: 'Policy-direct leave',
    });
    const workflowCallsBeforeDirectApproval = workflow.onDocumentSubmitted.mock.calls.length;
    const directDecision = await service.submitForApproval(context, 'leaveRequests', directRequest.id);
    expect(directDecision).toMatchObject({ record: { status: 'APPROVED' }, result: { status: 'APPROVED' } });
    expect(workflow.onDocumentSubmitted).toHaveBeenCalledTimes(workflowCallsBeforeDirectApproval);

    const mixedTypeA = await service.create(context, 'leaveTypes', {
      code: `MIXA-${suffix}`,
      name: 'Mixed Leave A',
      accrual_method: 'ANNUAL',
      annual_entitlement: 10,
      allow_half_day: true,
    });
    const mixedTypeB = await service.create(context, 'leaveTypes', {
      code: `MIXB-${suffix}`,
      name: 'Mixed Leave B',
      accrual_method: 'ANNUAL',
      annual_entitlement: 10,
      allow_half_day: true,
    });
    const mixedTypeC = await service.create(context, 'leaveTypes', {
      code: `MIXC-${suffix}`,
      name: 'Mixed Leave C',
      accrual_method: 'ANNUAL',
      annual_entitlement: 10,
      allow_half_day: true,
    });
    await service.create(context, 'leavePolicies', {
      leave_type_id: mixedTypeA.id,
      name: 'Mixed Leave A Policy',
      status: 'ACTIVE',
      approval_required: false,
      allow_half_day: true,
    });
    await service.create(context, 'leavePolicies', {
      leave_type_id: mixedTypeB.id,
      name: 'Mixed Leave B Policy',
      status: 'ACTIVE',
      approval_required: false,
      allow_half_day: true,
    });
    await service.create(context, 'leavePolicies', {
      leave_type_id: mixedTypeC.id,
      name: 'Mixed Leave C Policy',
      status: 'ACTIVE',
      approval_required: false,
      allow_half_day: true,
    });
    await service.initializeLeaveBalances(context, employee.id, 2026);
    await expect(
      service.create(context, 'leaveRequests', {
        employee_id: employee.id,
        leave_type_id: mixedTypeA.id,
        start_date: '2026-10-13',
        end_date: '2026-10-13',
        days: 1,
        duration_kind: 'MIXED',
        mixed_leave_segments: [
          {
            date: '2026-10-13',
            leave_type_id: uuidV7(),
            duration_kind: 'FIRST_HALF',
            duration_days: 0.5,
          },
          {
            date: '2026-10-13',
            leave_type_id: mixedTypeB.id,
            duration_kind: 'SECOND_HALF',
            duration_days: 0.5,
          },
        ],
      }),
    ).rejects.toThrow('tenant');
    await expect(
      service.create(context, 'leaveRequests', {
        employee_id: employee.id,
        leave_type_id: mixedTypeA.id,
        start_date: '2026-10-13',
        end_date: '2026-10-13',
        days: 1,
        duration_kind: 'MIXED',
        mixed_leave_segments: [
          {
            date: '2026-10-13',
            leave_type_id: mixedTypeA.id,
            duration_kind: 'FIRST_HALF',
            duration_days: 0.25,
          },
        ],
      }),
    ).rejects.toThrow('0.5');
    const mixedRequest = await service.create(context, 'leaveRequests', {
      employee_id: employee.id,
      leave_type_id: mixedTypeA.id,
      start_date: '2026-10-12',
      end_date: '2026-10-12',
      days: 1,
      duration_kind: 'MIXED',
      reason: 'Mixed same-date leave',
      mixed_leave_segments: [
        {
          date: '2026-10-12',
          leave_type_id: mixedTypeA.id,
          duration_kind: 'FIRST_HALF',
          duration_days: 0.5,
        },
        {
          date: '2026-10-12',
          leave_type_id: mixedTypeB.id,
          duration_kind: 'SECOND_HALF',
          duration_days: 0.5,
        },
      ],
    });
    const mixedDecision = await service.submitForApproval(context, 'leaveRequests', mixedRequest.id);
    expect(mixedDecision).toMatchObject({ record: { status: 'APPROVED' }, result: { status: 'APPROVED' } });
    const replayedMixedDecision = await service.submitForApproval(context, 'leaveRequests', mixedRequest.id);
    expect(replayedMixedDecision.record.status).toBe('APPROVED');
    const mixedResult = await withTenantContext(pool, 'app.current_tenant_id', tenant.tenantId, async (client) => {
      const segments = await client.query<{ status: string }>(
        'SELECT status FROM public.hr_leave_request_segments WHERE tenant_id=$1 AND leave_request_id=$2 ORDER BY ordinal',
        [tenant.tenantId, mixedRequest.id],
      );
      const transactions = await client.query<{ count: string }>(
        `SELECT count(*)::text AS count FROM public.hr_leave_transactions
           WHERE tenant_id=$1 AND reference_id IN (
             SELECT id FROM public.hr_leave_request_segments WHERE tenant_id=$1 AND leave_request_id=$2
           ) AND transaction_type='USAGE'`,
        [tenant.tenantId, mixedRequest.id],
      );
      return { statuses: segments.rows.map((row) => row.status), usageCount: transactions.rows[0]?.count };
    });
    expect(mixedResult.statuses).toEqual(['CONSUMED', 'CONSUMED']);
    expect(mixedResult.usageCount).toBe('2');

    const mixedModification = await service.createLeaveModification(
      context,
      mixedRequest.id,
      mixedTypeA.id,
      '2026-10-12',
      '2026-10-12',
      'Modify mixed allocation',
      [
        {
          date: '2026-10-12',
          leave_type_id: mixedTypeA.id,
          duration_kind: 'FIRST_HALF',
          duration_days: 0.5,
        },
        {
          date: '2026-10-12',
          leave_type_id: mixedTypeC.id,
          duration_kind: 'SECOND_HALF',
          duration_days: 0.5,
        },
      ],
    );
    await service.approveLeaveModification(context, mixedModification.id);
    await expect(service.approveLeaveModification(context, mixedModification.id)).rejects.toThrow(
      'Pending leave modification not found.',
    );
    const modifiedState = await withTenantContext(pool, 'app.current_tenant_id', tenant.tenantId, async (client) => {
      const segments = await client.query<{ status: string; leave_type_id: string }>(
        'SELECT status,leave_type_id::text FROM public.hr_leave_request_segments WHERE tenant_id=$1 AND leave_request_id=$2 ORDER BY ordinal',
        [tenant.tenantId, mixedRequest.id],
      );
      const balances = await client.query<{ leave_type_id: string; used: string; paid_used: string }>(
        `SELECT leave_type_id::text,used::text,paid_used::text
             FROM public.hr_leave_balances
            WHERE tenant_id=$1 AND employee_id=$2 AND leave_type_id=ANY($3::uuid[]) AND year=2026`,
        [tenant.tenantId, employee.id, [mixedTypeA.id, mixedTypeB.id, mixedTypeC.id]],
      );
      const ledger = await client.query<{
        transaction_type: string;
        leave_type_id: string;
        balance_category: string;
        amount: string;
      }>(
        `SELECT transaction_type,leave_type_id::text,balance_category,SUM(amount)::text AS amount
             FROM public.hr_leave_transactions
            WHERE tenant_id=$1 AND reference_id IN (
              SELECT id FROM public.hr_leave_request_segments WHERE tenant_id=$1 AND leave_request_id=$2
            )
            GROUP BY transaction_type,leave_type_id,balance_category
            ORDER BY transaction_type,leave_type_id`,
        [tenant.tenantId, mixedRequest.id],
      );
      return { segments: segments.rows, balances: balances.rows, ledger: ledger.rows };
    });
    expect(modifiedState.segments.map((row) => row.status)).toEqual(['RESTORED', 'RESTORED', 'CONSUMED', 'CONSUMED']);
    expect(
      modifiedState.balances.map((row) => [row.leave_type_id, Number(row.used), Number(row.paid_used)]).sort(),
    ).toEqual(
      [
        [mixedTypeA.id, 0.5, 0.5],
        [mixedTypeB.id, 0, 0],
        [mixedTypeC.id, 0.5, 0.5],
      ].sort(),
    );
    expect(
      modifiedState.ledger.map((row) => [
        row.transaction_type,
        row.leave_type_id,
        row.balance_category,
        Number(row.amount),
      ]),
    ).toEqual([
      ['MODIFICATION', mixedTypeA.id, 'PAID', 0.5],
      ['MODIFICATION', mixedTypeB.id, 'PAID', 0.5],
      ['USAGE', mixedTypeA.id, 'PAID', 1],
      ['USAGE', mixedTypeB.id, 'PAID', 0.5],
      ['USAGE', mixedTypeC.id, 'PAID', 0.5],
    ]);

    const mixedCancellation = await service.cancelLeave(context, mixedRequest.id, 'Mixed leave cancellation test');
    expect(mixedCancellation.status).toBe('APPROVED');
    await expect(service.cancelLeave(context, mixedRequest.id, 'Repeated cancellation')).rejects.toThrow(
      'not cancellable',
    );
    const cancellationState = await withTenantContext(
      pool,
      'app.current_tenant_id',
      tenant.tenantId,
      async (client) => {
        const segments = await client.query<{ status: string }>(
          'SELECT status FROM public.hr_leave_request_segments WHERE tenant_id=$1 AND leave_request_id=$2 ORDER BY ordinal',
          [tenant.tenantId, mixedRequest.id],
        );
        const balances = await client.query<{ leave_type_id: string; used: string; paid_used: string }>(
          `SELECT leave_type_id::text,used::text,paid_used::text
             FROM public.hr_leave_balances
            WHERE tenant_id=$1 AND employee_id=$2 AND leave_type_id=ANY($3::uuid[]) AND year=2026`,
          [tenant.tenantId, employee.id, [mixedTypeA.id, mixedTypeB.id, mixedTypeC.id]],
        );
        const ledger = await client.query<{
          leave_type_id: string;
          balance_category: string;
          amount: string;
        }>(
          `SELECT leave_type_id::text,balance_category,SUM(amount)::text AS amount
             FROM public.hr_leave_transactions
            WHERE tenant_id=$1 AND reference_id IN (
              SELECT id FROM public.hr_leave_request_segments WHERE tenant_id=$1 AND leave_request_id=$2
            ) AND transaction_type='CANCELLATION'
            GROUP BY leave_type_id,balance_category
            ORDER BY leave_type_id`,
          [tenant.tenantId, mixedRequest.id],
        );
        return { segments: segments.rows, balances: balances.rows, ledger: ledger.rows };
      },
    );
    expect(cancellationState.segments.map((row) => row.status)).toEqual([
      'RESTORED',
      'RESTORED',
      'RESTORED',
      'RESTORED',
    ]);
    expect(
      cancellationState.balances.map((row) => [row.leave_type_id, Number(row.used), Number(row.paid_used)]).sort(),
    ).toEqual(
      [
        [mixedTypeA.id, 0, 0],
        [mixedTypeB.id, 0, 0],
        [mixedTypeC.id, 0, 0],
      ].sort(),
    );
    expect(
      cancellationState.ledger.map((row) => [row.leave_type_id, row.balance_category, Number(row.amount)]),
    ).toEqual([
      [mixedTypeA.id, 'PAID', 0.5],
      [mixedTypeC.id, 'PAID', 0.5],
    ]);

    const negativeType = await service.create(context, 'leaveTypes', {
      code: `NEG-${suffix}`,
      name: 'Negative Mixed Leave',
      accrual_method: 'ANNUAL',
      annual_entitlement: 0,
      insufficient_balance_mode: 'NEGATIVE',
      max_negative_balance: 1,
      allow_half_day: true,
    });
    await service.create(context, 'leavePolicies', {
      leave_type_id: negativeType.id,
      name: 'Negative Mixed Policy',
      status: 'ACTIVE',
      approval_required: false,
      allow_half_day: true,
    });

    const lwpTargetType = await service.create(context, 'leaveTypes', {
      code: `LWPT-${suffix}`,
      name: 'LWP Target Type',
      accrual_method: 'ANNUAL',
      annual_entitlement: 0,
      allow_half_day: true,
    });
    const lwpType = await service.create(context, 'leaveTypes', {
      code: `LWP-${suffix}`,
      name: 'LWP Conversion Type',
      accrual_method: 'ANNUAL',
      annual_entitlement: 0,
      insufficient_balance_mode: 'LWP',
      lwp_leave_type_id: lwpTargetType.id,
      allow_half_day: true,
    });
    await service.initializeLeaveBalances(context, employee.id, 2026);
    await service.update(context, 'leaveTypes', lwpType.id, {
      lwp_leave_type_id: lwpTargetType.id,
    });
    await service.create(context, 'leavePolicies', {
      leave_type_id: lwpType.id,
      name: 'LWP Mixed Policy',
      status: 'ACTIVE',
      approval_required: false,
      allow_half_day: true,
    });

    const negativeRequest = await service.create(context, 'leaveRequests', {
      employee_id: employee.id,
      leave_type_id: negativeType.id,
      start_date: '2026-11-16',
      end_date: '2026-11-16',
      days: 0.5,
      duration_kind: 'MIXED',
      mixed_leave_segments: [
        {
          date: '2026-11-16',
          leave_type_id: negativeType.id,
          duration_kind: 'FIRST_HALF',
          duration_days: 0.5,
        },
      ],
    });
    await service.submitForApproval(context, 'leaveRequests', negativeRequest.id);

    const lwpRequest = await service.create(context, 'leaveRequests', {
      employee_id: employee.id,
      leave_type_id: lwpType.id,
      start_date: '2026-11-17',
      end_date: '2026-11-17',
      days: 0.5,
      duration_kind: 'MIXED',
      mixed_leave_segments: [
        {
          date: '2026-11-17',
          leave_type_id: lwpType.id,
          duration_kind: 'FIRST_HALF',
          duration_days: 0.5,
        },
      ],
    });
    await service.submitForApproval(context, 'leaveRequests', lwpRequest.id);

    const ledgerCategories = await withTenantContext(pool, 'app.current_tenant_id', tenant.tenantId, async (client) => {
      const negative = await client.query<{ negative_balance: string; paid_used: string; used: string }>(
        'SELECT negative_balance::text,paid_used::text,used::text FROM public.hr_leave_balances WHERE tenant_id=$1 AND employee_id=$2 AND leave_type_id=$3',
        [tenant.tenantId, employee.id, negativeType.id],
      );
      const lwp = await client.query<{ unpaid_used: string; paid_used: string; used: string }>(
        'SELECT unpaid_used::text,paid_used::text,used::text FROM public.hr_leave_balances WHERE tenant_id=$1 AND employee_id=$2 AND leave_type_id=$3',
        [tenant.tenantId, employee.id, lwpType.id],
      );
      const transactions = await client.query<{
        transaction_type: string;
        leave_type_id: string;
        balance_category: string;
        amount: string;
      }>(
        `SELECT transaction_type,leave_type_id::text,balance_category,SUM(amount)::text AS amount
             FROM public.hr_leave_transactions
            WHERE tenant_id=$1 AND reference_id IN (
              SELECT id FROM public.hr_leave_request_segments
               WHERE tenant_id=$1 AND leave_request_id=ANY($2::uuid[])
            )
            GROUP BY transaction_type,leave_type_id,balance_category`,
        [tenant.tenantId, [negativeRequest.id, lwpRequest.id]],
      );
      return {
        negativeBalance: negative.rows[0]?.negative_balance,
        negativePaidUsed: negative.rows[0]?.paid_used,
        negativeUsed: negative.rows[0]?.used,
        lwpUnpaidUsed: lwp.rows[0]?.unpaid_used,
        lwpPaidUsed: lwp.rows[0]?.paid_used,
        lwpUsed: lwp.rows[0]?.used,
        transactions: transactions.rows,
      };
    });
    expect(Number(ledgerCategories.negativeBalance)).toBe(0.5);
    expect(Number(ledgerCategories.lwpUnpaidUsed)).toBe(0.5);
    expect(Number(ledgerCategories.negativePaidUsed)).toBe(0);
    expect(Number(ledgerCategories.negativeUsed)).toBe(0.5);
    expect(Number(ledgerCategories.lwpPaidUsed)).toBe(0);
    expect(Number(ledgerCategories.lwpUsed)).toBe(0.5);
    expect(
      ledgerCategories.transactions
        .map((row) => [row.transaction_type, row.leave_type_id, row.balance_category, Number(row.amount)])
        .sort(),
    ).toEqual(
      [
        ['USAGE', negativeType.id, 'NEGATIVE', 0.5],
        ['USAGE', lwpTargetType.id, 'UNPAID', 0.5],
      ].sort(),
    );

    const allCategoryRequest = await service.create(context, 'leaveRequests', {
      employee_id: employee.id,
      leave_type_id: mixedTypeA.id,
      start_date: '2026-12-14',
      end_date: '2026-12-16',
      days: 1.5,
      duration_kind: 'MIXED',
      mixed_leave_segments: [
        { date: '2026-12-14', leave_type_id: mixedTypeA.id, duration_kind: 'FIRST_HALF', duration_days: 0.5 },
        { date: '2026-12-15', leave_type_id: negativeType.id, duration_kind: 'FIRST_HALF', duration_days: 0.5 },
        { date: '2026-12-16', leave_type_id: lwpType.id, duration_kind: 'FIRST_HALF', duration_days: 0.5 },
      ],
    });
    const balanceIds = [mixedTypeA.id, negativeType.id, lwpType.id];
    const balancesBeforeAllCategory = await withTenantContext(
      pool,
      'app.current_tenant_id',
      tenant.tenantId,
      async (client) => {
        const result = await client.query<{
          leave_type_id: string;
          paid_used: string;
          unpaid_used: string;
          negative_balance: string;
          used: string;
        }>(
          `SELECT leave_type_id::text,paid_used::text,unpaid_used::text,negative_balance::text,used::text
             FROM public.hr_leave_balances
            WHERE tenant_id=$1 AND employee_id=$2
              AND leave_type_id=ANY($3::uuid[]) AND year=2026
            ORDER BY leave_type_id`,
          [tenant.tenantId, employee.id, balanceIds],
        );
        return result.rows;
      },
    );
    await service.submitForApproval(context, 'leaveRequests', allCategoryRequest.id);
    const allCategoryState = await withTenantContext(pool, 'app.current_tenant_id', tenant.tenantId, async (client) => {
      const balances = await client.query<{
        leave_type_id: string;
        paid_used: string;
        unpaid_used: string;
        negative_balance: string;
        used: string;
      }>(
        `SELECT leave_type_id::text,paid_used::text,unpaid_used::text,negative_balance::text,used::text
             FROM public.hr_leave_balances
            WHERE tenant_id=$1 AND employee_id=$2
              AND leave_type_id=ANY($3::uuid[]) AND year=2026
            ORDER BY leave_type_id`,
        [tenant.tenantId, employee.id, balanceIds],
      );
      const ledger = await client.query<{
        ordinal: number;
        segment_leave_type_id: string;
        leave_type_id: string;
        balance_category: string;
        amount: string;
      }>(
        `SELECT s.ordinal,s.leave_type_id::text AS segment_leave_type_id,t.leave_type_id::text,
                  t.balance_category,SUM(t.amount)::text AS amount
             FROM public.hr_leave_request_segments s
             JOIN public.hr_leave_transactions t
               ON t.tenant_id=s.tenant_id AND t.reference_id=s.id AND t.transaction_type='USAGE'
            WHERE s.tenant_id=$1 AND s.leave_request_id=$2
            GROUP BY s.ordinal,s.leave_type_id,t.leave_type_id,t.balance_category
            ORDER BY s.ordinal`,
        [tenant.tenantId, allCategoryRequest.id],
      );
      return { balances: balances.rows, ledger: ledger.rows };
    });
    const allCategoryBalances = allCategoryState.balances;
    expect(
      allCategoryBalances
        .map((row) => [
          row.leave_type_id,
          Number(row.used),
          Number(row.paid_used),
          Number(row.unpaid_used),
          Number(row.negative_balance),
        ])
        .sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
    ).toEqual(
      [
        [mixedTypeA.id, 0.5, 0.5, 0, 0],
        [negativeType.id, 1, 0, 0, 1],
        [lwpType.id, 1, 0, 1, 0],
      ].sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
    );
    expect(
      allCategoryState.ledger.map((row) => [
        row.ordinal,
        row.segment_leave_type_id,
        row.leave_type_id,
        row.balance_category,
        Number(row.amount),
      ]),
    ).toEqual([
      [1, mixedTypeA.id, mixedTypeA.id, 'PAID', 0.5],
      [2, negativeType.id, negativeType.id, 'NEGATIVE', 0.5],
      [3, lwpType.id, lwpTargetType.id, 'UNPAID', 0.5],
    ]);

    await service.cancelLeave(context, allCategoryRequest.id, 'Restore paid, negative and LWP segments');
    await expect(
      service.cancelLeave(context, allCategoryRequest.id, 'Repeat all-category cancellation'),
    ).rejects.toThrow('not cancellable');
    const allCategoryRestoration = await withTenantContext(
      pool,
      'app.current_tenant_id',
      tenant.tenantId,
      async (client) => {
        const balances = await client.query<{
          leave_type_id: string;
          paid_used: string;
          unpaid_used: string;
          negative_balance: string;
          used: string;
        }>(
          `SELECT leave_type_id::text,paid_used::text,unpaid_used::text,negative_balance::text,used::text
             FROM public.hr_leave_balances
            WHERE tenant_id=$1 AND employee_id=$2
              AND leave_type_id=ANY($3::uuid[]) AND year=2026
            ORDER BY leave_type_id`,
          [tenant.tenantId, employee.id, balanceIds],
        );
        const ledger = await client.query<{
          ordinal: number;
          leave_type_id: string;
          balance_category: string;
          amount: string;
        }>(
          `SELECT s.ordinal,t.leave_type_id::text,t.balance_category,SUM(t.amount)::text AS amount
             FROM public.hr_leave_request_segments s
             JOIN public.hr_leave_transactions t
               ON t.tenant_id=s.tenant_id AND t.reference_id=s.id AND t.transaction_type='CANCELLATION'
            WHERE s.tenant_id=$1 AND s.leave_request_id=$2
            GROUP BY s.ordinal,t.leave_type_id,t.balance_category
            ORDER BY s.ordinal`,
          [tenant.tenantId, allCategoryRequest.id],
        );
        const segments = await client.query<{ status: string }>(
          'SELECT status FROM public.hr_leave_request_segments WHERE tenant_id=$1 AND leave_request_id=$2 ORDER BY ordinal',
          [tenant.tenantId, allCategoryRequest.id],
        );
        return { balances: balances.rows, ledger: ledger.rows, statuses: segments.rows.map((row) => row.status) };
      },
    );
    expect(
      allCategoryRestoration.balances.map((row) => [
        row.leave_type_id,
        Number(row.used),
        Number(row.paid_used),
        Number(row.unpaid_used),
        Number(row.negative_balance),
      ]),
    ).toEqual(
      balancesBeforeAllCategory.map((row) => [
        row.leave_type_id,
        Number(row.used),
        Number(row.paid_used),
        Number(row.unpaid_used),
        Number(row.negative_balance),
      ]),
    );
    expect(
      allCategoryRestoration.ledger.map((row) => [
        row.ordinal,
        row.leave_type_id,
        row.balance_category,
        Number(row.amount),
      ]),
    ).toEqual([
      [1, mixedTypeA.id, 'PAID', 0.5],
      [2, negativeType.id, 'NEGATIVE', 0.5],
      [3, lwpType.id, 'UNPAID', 0.5],
    ]);
    expect(allCategoryRestoration.statuses).toEqual(['RESTORED', 'RESTORED', 'RESTORED']);

    const rejectType = await service.create(context, 'leaveTypes', {
      code: `ROLLBACK-${suffix}`,
      name: 'Rollback Reject Leave',
      accrual_method: 'ANNUAL',
      annual_entitlement: 1,
      insufficient_balance_mode: 'REJECT',
      allow_half_day: true,
    });
    await service.create(context, 'leavePolicies', {
      leave_type_id: rejectType.id,
      name: 'Rollback Reject Policy',
      status: 'ACTIVE',
      approval_required: false,
      allow_half_day: true,
    });
    await service.initializeLeaveBalances(context, employee.id, 2026);
    const rollbackRequest = await service.create(context, 'leaveRequests', {
      employee_id: employee.id,
      leave_type_id: mixedTypeA.id,
      start_date: '2026-12-17',
      end_date: '2026-12-18',
      days: 2,
      duration_kind: 'MIXED',
      mixed_leave_segments: [
        { date: '2026-12-17', leave_type_id: mixedTypeA.id, duration_kind: 'FULL_DAY', duration_days: 1 },
        { date: '2026-12-18', leave_type_id: rejectType.id, duration_kind: 'FULL_DAY', duration_days: 1 },
      ],
    });
    await withTenantContext(pool, 'app.current_tenant_id', tenant.tenantId, async (client) =>
      client.query(
        'UPDATE public.hr_leave_balances SET used=1 WHERE tenant_id=$1 AND employee_id=$2 AND leave_type_id=$3',
        [tenant.tenantId, employee.id, rejectType.id],
      ),
    );
    const rollbackBalancesBefore = await withTenantContext(
      pool,
      'app.current_tenant_id',
      tenant.tenantId,
      async (client) =>
        client.query<{
          leave_type_id: string;
          used: string;
          paid_used: string;
          unpaid_used: string;
          negative_balance: string;
        }>(
          `SELECT leave_type_id::text,used::text,paid_used::text,unpaid_used::text,negative_balance::text
             FROM public.hr_leave_balances
            WHERE tenant_id=$1 AND employee_id=$2 AND leave_type_id=ANY($3::uuid[]) AND year=2026
            ORDER BY leave_type_id`,
          [tenant.tenantId, employee.id, [mixedTypeA.id, rejectType.id]],
        ),
    );
    await expect(service.submitForApproval(context, 'leaveRequests', rollbackRequest.id)).rejects.toThrow(
      'Insufficient leave balance',
    );
    const rollbackState = await withTenantContext(pool, 'app.current_tenant_id', tenant.tenantId, async (client) => {
      const paid = await client.query<{
        leave_type_id: string;
        used: string;
        paid_used: string;
        unpaid_used: string;
        negative_balance: string;
      }>(
        `SELECT leave_type_id::text,used::text,paid_used::text,unpaid_used::text,negative_balance::text
             FROM public.hr_leave_balances
            WHERE tenant_id=$1 AND employee_id=$2 AND leave_type_id=ANY($3::uuid[]) AND year=2026
            ORDER BY leave_type_id`,
        [tenant.tenantId, employee.id, [mixedTypeA.id, rejectType.id]],
      );
      const segments = await client.query<{ status: string }>(
        'SELECT status FROM public.hr_leave_request_segments WHERE tenant_id=$1 AND leave_request_id=$2 ORDER BY ordinal',
        [tenant.tenantId, rollbackRequest.id],
      );
      const request = await client.query<{ status: string }>(
        'SELECT status FROM public.hr_leave_requests WHERE tenant_id=$1 AND id=$2',
        [tenant.tenantId, rollbackRequest.id],
      );
      const usage = await client.query<{ count: string }>(
        `SELECT count(*)::text AS count FROM public.hr_leave_transactions
            WHERE tenant_id=$1 AND transaction_type='USAGE' AND reference_id IN (
              SELECT id FROM public.hr_leave_request_segments WHERE tenant_id=$1 AND leave_request_id=$2
            )`,
        [tenant.tenantId, rollbackRequest.id],
      );
      return {
        balances: paid.rows,
        statuses: segments.rows.map((row) => row.status),
        requestStatus: request.rows[0]?.status,
        usageCount: usage.rows[0]?.count,
      };
    });
    expect(
      rollbackState.balances.map((row) => [
        row.leave_type_id,
        Number(row.used),
        Number(row.paid_used),
        Number(row.unpaid_used),
        Number(row.negative_balance),
      ]),
    ).toEqual(
      rollbackBalancesBefore.rows.map((row) => [
        row.leave_type_id,
        Number(row.used),
        Number(row.paid_used),
        Number(row.unpaid_used),
        Number(row.negative_balance),
      ]),
    );
    expect(rollbackState.statuses).toEqual(['PENDING', 'PENDING']);
    expect(rollbackState.requestStatus).toBe('PENDING');
    expect(rollbackState.usageCount).toBe('0');

    const concurrentType = await service.create(context, 'leaveTypes', {
      code: `CONCURRENT-${suffix}`,
      name: 'Concurrent Approval Leave',
      accrual_method: 'ANNUAL',
      annual_entitlement: 2,
    });
    await service.create(context, 'leavePolicies', {
      leave_type_id: concurrentType.id,
      name: 'Concurrent Approval Policy',
      status: 'ACTIVE',
      approval_required: true,
    });
    await service.initializeLeaveBalances(context, employee.id, 2026);
    const concurrentRequest = await service.create(context, 'leaveRequests', {
      employee_id: employee.id,
      leave_type_id: concurrentType.id,
      start_date: '2026-12-21',
      end_date: '2026-12-21',
      days: 1,
      reason: 'Concurrent approval acceptance',
    });
    const concurrentDecisions = await Promise.all([
      service.applyWorkflowDecision(context, 'HR_LEAVE_REQUEST', concurrentRequest.id, 'APPROVED'),
      service.applyWorkflowDecision(context, 'HR_LEAVE_REQUEST', concurrentRequest.id, 'APPROVED'),
    ]);
    const concurrentState = await withTenantContext(pool, 'app.current_tenant_id', tenant.tenantId, async (client) => {
      const balance = await client.query<{
        used: string;
        paid_used: string;
        unpaid_used: string;
        negative_balance: string;
      }>(
        `SELECT used::text,paid_used::text,unpaid_used::text,negative_balance::text
             FROM public.hr_leave_balances
            WHERE tenant_id=$1 AND employee_id=$2 AND leave_type_id=$3 AND year=2026`,
        [tenant.tenantId, employee.id, concurrentType.id],
      );
      const usage = await client.query<{ count: string; amount: string; category: string }>(
        `SELECT count(*)::text AS count,SUM(amount)::text AS amount,min(balance_category) AS category
             FROM public.hr_leave_transactions
            WHERE tenant_id=$1 AND reference_id=$2 AND transaction_type='USAGE'`,
        [tenant.tenantId, concurrentRequest.id],
      );
      return { balance: balance.rows[0], usage: usage.rows[0] };
    });
    expect(concurrentDecisions.map((decision) => decision.status)).toEqual(['APPROVED', 'APPROVED']);
    expect(Number(concurrentState.balance?.used)).toBe(1);
    expect(Number(concurrentState.balance?.paid_used)).toBe(1);
    expect(Number(concurrentState.balance?.unpaid_used)).toBe(0);
    expect(Number(concurrentState.balance?.negative_balance)).toBe(0);
    expect(concurrentState.usage).toEqual({ count: '1', amount: '1.00', category: 'PAID' });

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
