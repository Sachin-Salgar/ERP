import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

import {
  assertSeedExecutionEnvironment,
  canCompletePlatformBootstrapBranchAddress,
  isMagodTenantPermission,
  isPlatformBootstrapBranch,
  planInitialPassword,
} from '../../scripts/seed-custom-tenant.js';
import { DEFAULT_PASSWORD_POLICY } from '../../src/infrastructure/security/password-policy.js';

describe('Magod initial password planning', () => {
  it('preserves existing credentials even when an initial password is configured', () => {
    expect(planInitialPassword(true, 'New-Password-123!', DEFAULT_PASSWORD_POLICY)).toEqual({
      action: 'preserve',
      issues: [],
    });
  });

  it('requires a policy-compliant password only for an account being created', () => {
    expect(planInitialPassword(false, undefined, DEFAULT_PASSWORD_POLICY).action).toBe('missing');
    expect(planInitialPassword(false, 'Weak', DEFAULT_PASSWORD_POLICY).action).toBe('invalid');
    expect(planInitialPassword(false, 'Strong-Password-123!', DEFAULT_PASSWORD_POLICY)).toEqual({
      action: 'set',
      issues: [],
    });
  });
});

describe('Magod seed environment guard', () => {
  it('requires the single root .env.local and never falls back to another environment file', () => {
    const missingEnvironmentDirectory = path.join(tmpdir(), `magod-seed-missing-${process.pid}`);
    expect(() => assertSeedExecutionEnvironment({}, missingEnvironmentDirectory)).toThrow(
      'The root .env.local is required',
    );
  });
});

describe('platform tenant bootstrap branch recognition', () => {
  const defaultPuneBranch = {
    id: '00000000-0000-7000-8000-000000000001',
    code: 'BR-0123abcd',
    name: 'Pune',
    status: 'active',
    isDeleted: false,
    isDefault: true,
    isHeadOffice: true,
    addressLine1: null,
    addressLine2: null,
    city: null,
    district: null,
    state: null,
    country: null,
    postalCode: null,
  };

  it('recognizes the generated default head-office branch from platform provisioning', () => {
    expect(isPlatformBootstrapBranch(defaultPuneBranch, 'Pune')).toBe(true);
    expect(canCompletePlatformBootstrapBranchAddress(defaultPuneBranch, 'Pune')).toBe(true);
  });

  it('rejects branches that do not match the platform bootstrap identity', () => {
    expect(isPlatformBootstrapBranch({ ...defaultPuneBranch, isDefault: false }, 'Pune')).toBe(false);
    expect(isPlatformBootstrapBranch({ ...defaultPuneBranch, isHeadOffice: false }, 'Pune')).toBe(false);
    expect(isPlatformBootstrapBranch({ ...defaultPuneBranch, code: 'CSN' }, 'Pune')).toBe(false);
    expect(isPlatformBootstrapBranch({ ...defaultPuneBranch, name: 'Other' }, 'Pune')).toBe(false);
    expect(
      canCompletePlatformBootstrapBranchAddress(
        { ...defaultPuneBranch, addressLine1: 'Manually entered address' },
        'Pune',
      ),
    ).toBe(false);
  });
});

describe('Magod tenant administrator permissions', () => {
  it('keeps tenant permissions while excluding global and platform tenant lifecycle permissions', () => {
    expect(isMagodTenantPermission('user.create', 'tenant')).toBe(true);
    expect(isMagodTenantPermission('role_permission.grant', 'tenant')).toBe(true);
    expect(isMagodTenantPermission('tenant.create', 'tenant')).toBe(false);
    expect(isMagodTenantPermission('tenant.delete', 'tenant')).toBe(false);
    expect(isMagodTenantPermission('platform.tenant.create', 'global')).toBe(false);
  });
});
