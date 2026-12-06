import { describe, expect, it } from 'vitest';

import { assertSeedExecutionEnvironment, resolveSeedMode } from '../../scripts/seed-custom-tenant.js';

describe('custom tenant seed target safety', () => {
  it('defaults to read-only preview and requires an explicit apply flag', () => {
    expect(resolveSeedMode([])).toBe('dry-run');
    expect(resolveSeedMode(['--dry-run'])).toBe('dry-run');
    expect(resolveSeedMode(['--apply'])).toBe('apply');
    expect(() => resolveSeedMode(['--force'])).toThrow('Use `--dry-run` or `--apply`');
  });

  it('rejects CI and non-development profiles before opening database connections', () => {
    expect(() => assertSeedExecutionEnvironment({ CI: 'true', DB_PROVISIONING_PROFILE: 'ci-e2e' })).toThrow(
      'local development database profile',
    );
    expect(() => assertSeedExecutionEnvironment({ DB_PROVISIONING_PROFILE: 'ci-e2e' })).toThrow(
      'local development database profile',
    );
    expect(() => assertSeedExecutionEnvironment({ NODE_ENV: 'production' })).toThrow('NODE_ENV=development');
  });
});
