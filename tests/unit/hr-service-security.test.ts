import type { Pool } from 'pg';
import { describe, expect, it, vi } from 'vitest';
import { v7 as uuidV7 } from 'uuid';

import { HrService } from '../../src/application/services/hr-service.js';

function createService() {
  const authorization = {
    hasPermission: vi.fn(async () => true),
    hasBranchAccess: vi.fn(async () => true),
  };
  const modules = { isModuleEnabled: vi.fn(async () => true) };
  const service = new HrService(
    {} as Pool,
    'app.current_tenant_id',
    authorization,
    modules,
  );
  return { service, authorization, modules };
}

describe('HR generic mutation safeguards', () => {
  const context = {
    tenantId: uuidV7(),
    userId: uuidV7(),
    branchId: null,
  };

  it('does not allow generic employee creation to assign a login identity', async () => {
    const { service } = createService();

    await expect(
      service.create(context, 'employees', {
        employee_no: 'EMP-001',
        user_id: uuidV7(),
      }),
    ).rejects.toThrow('System-managed HR fields');
  });

  it('revalidates the current branch access before HR reads', async () => {
    const authorization = {
      hasPermission: vi.fn(async () => true),
      hasBranchAccess: vi.fn(async () => false),
    };
    const service = new HrService(
      {} as Pool,
      'app.current_tenant_id',
      authorization,
      { isModuleEnabled: vi.fn(async () => true) },
    );

    await expect(
      service.list({ ...context, branchId: uuidV7() }, 'employees'),
    ).rejects.toThrow('not authorized for this branch');
  });

  it('does not allow generic HR updates to reassign branch ownership', async () => {
    const { service } = createService();

    await expect(
      service.update(context, 'employees', uuidV7(), {
        branch_id: uuidV7(),
      }),
    ).rejects.toThrow('System-managed HR fields');
  });

  it('does not allow generic payroll updates to bypass workflow status', async () => {
    const { service } = createService();

    await expect(
      service.update(context, 'payrollRuns', uuidV7(), {
        status: 'APPROVED',
      }),
    ).rejects.toThrow('System-managed HR fields');
  });

  it('does not allow generic leave-request creation to set an approval status', async () => {
    const { service } = createService();

    await expect(
      service.create(context, 'leaveRequests', {
        employee_id: uuidV7(),
        leave_type_id: uuidV7(),
        status: 'APPROVED',
      }),
    ).rejects.toThrow('System-managed HR fields');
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
      service.submitForApproval(context, 'leaveRequests', uuidV7()),
    ).rejects.toThrow('Branch context is required');
    expect(workflow.listInstances).not.toHaveBeenCalled();
    expect(workflow.onDocumentSubmitted).not.toHaveBeenCalled();
  });
});
