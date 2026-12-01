import type { Pool } from 'pg';
import { describe, expect, it, vi } from 'vitest';
import { v7 as uuidV7 } from 'uuid';

import { HrService } from '../../src/application/services/hr-service.js';
import { HR_RESOURCE_REGISTRY, requiresBranchContext } from '../../src/application/services/hr-scope.js';

function createService(overrides?: {
  hasPermission?: (tenantId: string, userId: string, key: string) => Promise<boolean>;
  hasBranchAccess?: (tenantId: string, userId: string, branchId: string) => Promise<boolean>;
  isModuleEnabled?: (tenantId: string, moduleCode: string) => Promise<boolean>;
}) {
  const authorization = {
    hasPermission: vi.fn(overrides?.hasPermission ?? (async () => true)),
    hasBranchAccess: vi.fn(overrides?.hasBranchAccess ?? (async () => true)),
  };
  const modules = {
    isModuleEnabled: vi.fn(overrides?.isModuleEnabled ?? (async () => true)),
  };
  const service = new HrService(
    {} as Pool,
    'app.current_tenant_id',
    authorization,
    modules,
  );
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

    await expect(
      service.list({ ...contextNoBranch, branchId: uuidV7() }, 'employees'),
    ).rejects.toThrow('not authorized for this branch');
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
    await expect(
      service.update(branchContext, 'accessHistory', uuidV7(), { reason: 'tamper' }),
    ).rejects.toThrow('append-only');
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
      workflow,
    );

    await expect(
      service.submitForApproval(contextNoBranch, 'leaveRequests', uuidV7()),
    ).rejects.toThrow('Branch context is required');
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
});
