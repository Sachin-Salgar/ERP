import type { Client } from 'pg';
import { describe, expect, it, vi } from 'vitest';

import {
  assertHrModuleCatalogReady,
  assertIntegrationSchemaReady,
  executeIntegrationSetupSequence,
} from '../helpers/integration-setup.js';

describe('integration setup migration skipping', () => {
  it('rejects a migrated database whose module catalog does not contain HR', async () => {
    const query = vi
      .fn()
      .mockResolvedValueOnce({ rows: [{ exists: true }] })
      .mockResolvedValueOnce({ rows: [] });
    const client = { query } as unknown as Pick<Client, 'query'>;

    await expect(assertHrModuleCatalogReady(client)).rejects.toThrow(
      'HR module catalog entry from migration 0015',
    );
    expect(query).toHaveBeenCalledTimes(2);
  });

  it('fails closed before schema queries when migration history is absent', async () => {
    const query = vi.fn().mockResolvedValue({ rows: [{ exists: false }] });
    const client = { query } as unknown as Pick<Client, 'query'>;

    await expect(assertIntegrationSchemaReady(client)).rejects.toThrow(
      'Database migration history is missing',
    );
    expect(query).toHaveBeenCalledTimes(1);
  });

  it('checks existing schema readiness before role changes when migrations are skipped', async () => {
    const calls: string[] = [];

    await executeIntegrationSetupSequence(true, {
      assertExistingSchemaReady: async () => void calls.push('assert-existing-schema-ready'),
      establishRoles: async () => void calls.push('establish-roles'),
      migrate: async () => void calls.push('migrate'),
      bootstrap: async () => void calls.push('bootstrap'),
      verifyRuntimeRoles: async () => void calls.push('verify-runtime-roles'),
    });

    expect(calls).toEqual([
      'assert-existing-schema-ready',
      'establish-roles',
      'bootstrap',
      'verify-runtime-roles',
    ]);
  });

  it('does not establish roles when the skipped schema is not ready', async () => {
    const calls: string[] = [];

    await expect(
      executeIntegrationSetupSequence(true, {
        assertExistingSchemaReady: async () => {
          calls.push('assert-existing-schema-ready');
          throw new Error('schema is not ready');
        },
        establishRoles: async () => void calls.push('establish-roles'),
        migrate: async () => void calls.push('migrate'),
        bootstrap: async () => void calls.push('bootstrap'),
        verifyRuntimeRoles: async () => void calls.push('verify-runtime-roles'),
      }),
    ).rejects.toThrow('schema is not ready');

    expect(calls).toEqual(['assert-existing-schema-ready']);
  });

  it('validates roles after migration and bootstrap when migrations are enabled', async () => {
    const calls: string[] = [];

    await executeIntegrationSetupSequence(false, {
      assertExistingSchemaReady: async () => void calls.push('assert-existing-schema-ready'),
      establishRoles: async () => void calls.push('establish-roles'),
      migrate: async () => void calls.push('migrate'),
      bootstrap: async () => void calls.push('bootstrap'),
      verifyRuntimeRoles: async () => void calls.push('verify-runtime-roles'),
    });

    expect(calls).toEqual([
      'establish-roles',
      'migrate',
      'bootstrap',
      'verify-runtime-roles',
    ]);
  });
});
