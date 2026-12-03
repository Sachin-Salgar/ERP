import { describe, expect, it, vi } from 'vitest';
import { ManufacturingExecutionService } from '../../src/application/services/manufacturing-execution-service.js';

const ctx = {
  tenantId: '11111111-1111-4111-8111-111111111111',
  branchId: '22222222-2222-4222-8222-222222222222',
  financialYearId: '33333333-3333-4333-8333-333333333333',
  userId: '44444444-4444-4444-8444-444444444444',
};
const repo = () => ({
  createCapability: vi.fn().mockResolvedValue({ id: '55555555-5555-4555-8555-555555555555' }),
  createProcess: vi.fn().mockResolvedValue({ id: '66666666-6666-4666-8666-666666666666' }),
  createWorkOrder: vi.fn().mockResolvedValue({ id: '77777777-7777-4777-8777-777777777777' }),
  scheduleWorkOrder: vi.fn().mockResolvedValue({ id: '77777777-7777-4777-8777-777777777777', status: 'SCHEDULED' }),
  getWorkOrder: vi.fn().mockResolvedValue({ id: '77777777-7777-4777-8777-777777777777', version: 1 }),
  punchQuality: vi.fn().mockResolvedValue({ id: '88888888-8888-4888-8888-888888888888' }),
  createTool: vi.fn(),
  createFixture: vi.fn(),
  createCalibration: vi.fn(),
});
const make = (r: any, enabled = true, branchAllowed = true, financialYearAllowed = true) =>
  new ManufacturingExecutionService(
    r as never,
    {
      hasPermission: vi.fn().mockResolvedValue(true),
      hasBranchAccess: vi.fn().mockResolvedValue(branchAllowed),
      hasFinancialYearAccess: vi.fn().mockResolvedValue(financialYearAllowed),
    },
    { isModuleEnabled: vi.fn().mockResolvedValue(enabled) },
    { record: vi.fn().mockResolvedValue(undefined) } as never,
    { runInTransaction: async <T>(cb: () => Promise<T>) => cb() },
  );
describe('ManufacturingExecutionService', () => {
  it('creates a capability after manufacturing authorization', async () => {
    const r = repo();
    const s = make(r);
    await expect(
      s.createCapability(ctx, { machineId: ctx.branchId, operationCode: 'laser', capabilityName: 'Laser' }),
    ).resolves.toHaveProperty('id');
    expect(r.createCapability).toHaveBeenCalledWith(expect.objectContaining({ operationCode: 'LASER' }));
  });
  it('rejects a revoked branch before accessing manufacturing records', async () => {
    const r = repo();
    await expect(
      make(r, true, false).createCapability(ctx, {
        machineId: ctx.branchId,
        operationCode: 'laser',
        capabilityName: 'Laser',
      }),
    ).rejects.toThrow('not authorized for this manufacturing branch');
    expect(r.createCapability).not.toHaveBeenCalled();
  });
  it('rejects a financial year that is not assigned to the current branch', async () => {
    const r = repo();
    await expect(
      make(r, true, true, false).createCapability(ctx, {
        machineId: ctx.branchId,
        operationCode: 'laser',
        capabilityName: 'Laser',
      }),
    ).rejects.toThrow('not valid for this manufacturing branch');
    expect(r.createCapability).not.toHaveBeenCalled();
  });
  it('rejects missing manufacturing module', async () => {
    const r = repo();
    await expect(make(r, false).createProcess(ctx, { itemId: ctx.branchId, revision: 'R1' })).rejects.toThrow(
      'Manufacturing module is not enabled',
    );
  });
  it('validates work order quantity', async () => {
    const r = repo();
    await expect(
      make(r).createWorkOrder(ctx, {
        workOrderNumber: 'WO-1',
        itemId: ctx.branchId,
        processDetailId: ctx.branchId,
        plannedQuantity: 0,
      }),
    ).rejects.toThrow('Planned quantity must be greater than zero.');
  });
  it('schedules a work order through the domain service without an unapproved workflow gate', async () => {
    const r = repo();
    await expect(make(r).scheduleWorkOrder(ctx, '77777777-7777-4777-8777-777777777777')).resolves.toMatchObject({
      status: 'SCHEDULED',
    });
    expect(r.scheduleWorkOrder).toHaveBeenCalledWith(
      expect.objectContaining({ workOrderId: '77777777-7777-4777-8777-777777777777' }),
    );
    expect(r.getWorkOrder).not.toHaveBeenCalled();
  });
  it('requires exact quality reconciliation', async () => {
    const r = repo();
    const s = make(r);
    await expect(
      s.punchQuality(ctx, {
        taskSheetId: ctx.branchId,
        inspectedQuantity: 10,
        acceptedQuantity: 8,
        rejectedQuantity: 1,
        reworkQuantity: 1,
        returnedQuantity: 0,
      }),
    ).resolves.toHaveProperty('id');
    await expect(
      s.punchQuality(ctx, {
        taskSheetId: ctx.branchId,
        inspectedQuantity: 10,
        acceptedQuantity: 8,
        rejectedQuantity: 1,
        reworkQuantity: 0,
        returnedQuantity: 0,
      }),
    ).rejects.toThrow('Inspected Qty must equal Accepted + Rejected + Rework + Return.');
  });
});
