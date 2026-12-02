import { describe, expect, it, vi } from 'vitest';

vi.mock('../../src/infrastructure/database/tenant-context.js', () => ({
  withTenantContext: async (
    _pool: unknown,
    _tenantContextKey: string,
    _tenantId: string,
    callback: (client: unknown) => Promise<unknown>,
  ) => callback((globalThis as { __moduleAccessClient?: unknown }).__moduleAccessClient),
}));

import { ModuleAccessService } from '../../src/application/services/module-access-service.js';

const moduleRow = {
  id: 'module-1',
  code: 'sales',
  name: 'Sales',
  moduleGroup: 'Sales',
  description: null,
  icon: null,
  route: '/sales',
  isCore: false,
  sortOrder: 30,
};

function createService(rows: Array<{ rows: unknown[] }>) {
  const query = vi.fn();
  for (const result of rows) query.mockResolvedValueOnce(result);
  (globalThis as { __moduleAccessClient?: unknown }).__moduleAccessClient = { query };
  return { service: new ModuleAccessService({} as never), query };
}

describe('ModuleAccessService', () => {
  it('returns enabled=true for every accessible module', async () => {
    const { service } = createService([{ rows: [moduleRow] }]);

    await expect(service.listAccessibleModules('tenant-1')).resolves.toEqual([
      { ...moduleRow, enabled: true },
    ]);
  });

  it('creates a missing entitlement row when enabling a tenant module', async () => {
    const { service, query } = createService([{ rows: [moduleRow] }, { rows: [{ enabled: true }] }]);

    await expect(service.setTenantModule('tenant-1', 'sales', true, 'user-1')).resolves.toEqual({
      ...moduleRow,
      enabled: true,
    });
    expect(query.mock.calls[0][1]).toEqual(['sales']);
    expect(query.mock.calls[1][0]).toContain('ON CONFLICT (tenant_id, module_id) DO UPDATE');
  });

  it('returns enabled=true when enabling a tenant module', async () => {
    const { service } = createService([{ rows: [moduleRow] }, { rows: [{ enabled: true }] }]);

    await expect(service.setTenantModule('tenant-1', 'sales', true, 'user-1')).resolves.toEqual(
      { ...moduleRow, enabled: true },
    );
  });

  it('returns null when disabling a tenant module', async () => {
    const { service, query } = createService([{ rows: [moduleRow] }, { rows: [{ enabled: false }] }]);

    await expect(
      service.setTenantModule('tenant-1', 'sales', false, 'user-1'),
    ).resolves.toBeNull();
    expect(query.mock.calls[1][0]).toContain('UPDATE tenant_modules');
  });

  it('rejects disabling a core module before writing an entitlement', async () => {
    const { service, query } = createService([
      { rows: [{ ...moduleRow, code: 'core', name: 'Core Platform', isCore: true }] },
    ]);

    await expect(
      service.setTenantModule('tenant-1', 'core', false, 'user-1'),
    ).rejects.toThrow('Core modules cannot be disabled.');
    expect(query).toHaveBeenCalledTimes(1);
  });
});

