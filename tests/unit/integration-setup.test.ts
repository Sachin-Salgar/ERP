import { describe, expect, it } from 'vitest';

import { executeIntegrationSetupSequence } from '../helpers/integration-setup.js';

describe('integration setup migration skipping', () => {
  it('skips only migrations and still bootstraps and verifies runtime roles', async () => {
    const calls: string[] = [];

    await executeIntegrationSetupSequence(true, {
      establishRoles: async () => void calls.push('establish-roles'),
      migrate: async () => void calls.push('migrate'),
      bootstrap: async () => void calls.push('bootstrap'),
      verifyRuntimeRoles: async () => void calls.push('verify-runtime-roles'),
    });

    expect(calls).toEqual(['establish-roles', 'bootstrap', 'verify-runtime-roles']);
  });

  it('validates roles after migration and bootstrap when migrations are enabled', async () => {
    const calls: string[] = [];

    await executeIntegrationSetupSequence(false, {
      establishRoles: async () => void calls.push('establish-roles'),
      migrate: async () => void calls.push('migrate'),
      bootstrap: async () => void calls.push('bootstrap'),
      verifyRuntimeRoles: async () => void calls.push('verify-runtime-roles'),
    });

    expect(calls).toEqual(['establish-roles', 'migrate', 'bootstrap', 'verify-runtime-roles']);
  });
});
