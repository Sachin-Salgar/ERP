import { describe, expect, it } from 'vitest';

import {
  assertPlatformAdminSeedTarget,
  resolvePlatformAdminSeedDatabaseUrl,
} from '../../src/infrastructure/database/platform-admin-seed.js';

describe('platform administrator bootstrap target safeguards', () => {
  it('requires the privileged provisioning URL and never falls back to the runtime URL', () => {
    expect(() =>
      resolvePlatformAdminSeedDatabaseUrl({
        DATABASE_URL: 'postgresql://erp_app:runtime-secret@127.0.0.1:5432/newerp',
      }),
    ).toThrow('DB_PROVISIONING_DATABASE_URL is required');

    expect(
      resolvePlatformAdminSeedDatabaseUrl({
        DATABASE_URL: 'postgresql://erp_app:runtime-secret@127.0.0.1:5432/newerp',
        DB_PROVISIONING_DATABASE_URL: 'postgresql://postgres:operator-secret@127.0.0.1:5432/newerp',
      }),
    ).toBe('postgresql://postgres:operator-secret@127.0.0.1:5432/newerp');
  });

  it('loads the development environment even when the provisioning URL is inherited', () => {
    const previousUrl = process.env.DB_PROVISIONING_DATABASE_URL;
    const previousUsername = process.env.PLATFORM_ADMIN_USERNAME;
    process.env.DB_PROVISIONING_DATABASE_URL = 'postgresql://postgres:inherited@127.0.0.1:5432/newerp';
    let loadCount = 0;
    try {
      expect(
        resolvePlatformAdminSeedDatabaseUrl(process.env, () => {
          loadCount += 1;
          process.env.PLATFORM_ADMIN_USERNAME = 'loaded-from-local-file';
        }),
      ).toBe('postgresql://postgres:inherited@127.0.0.1:5432/newerp');
      expect(loadCount).toBe(1);
      expect(process.env.PLATFORM_ADMIN_USERNAME).toBe('loaded-from-local-file');
    } finally {
      if (previousUrl === undefined) delete process.env.DB_PROVISIONING_DATABASE_URL;
      else process.env.DB_PROVISIONING_DATABASE_URL = previousUrl;
      if (previousUsername === undefined) delete process.env.PLATFORM_ADMIN_USERNAME;
      else process.env.PLATFORM_ADMIN_USERNAME = previousUsername;
    }
  });

  it('allows creation of a new platform identity when no other active admin exists', () => {
    expect(() =>
      assertPlatformAdminSeedTarget({
        isNewIdentity: true,
        identityAlreadyHasActivePlatformMembership: false,
        anotherActivePlatformAdminExists: false,
        allowExistingIdentityPromotion: false,
        resetPassword: false,
      }),
    ).not.toThrow();
  });

  it('does not silently promote an existing tenant identity', () => {
    expect(() =>
      assertPlatformAdminSeedTarget({
        isNewIdentity: false,
        identityAlreadyHasActivePlatformMembership: false,
        anotherActivePlatformAdminExists: false,
        allowExistingIdentityPromotion: false,
        resetPassword: false,
      }),
    ).toThrow('PLATFORM_ADMIN_PROMOTE_EXISTING_IDENTITY=true');
  });

  it('requires an explicit password reset when promoting an existing identity', () => {
    expect(() =>
      assertPlatformAdminSeedTarget({
        isNewIdentity: false,
        identityAlreadyHasActivePlatformMembership: false,
        anotherActivePlatformAdminExists: false,
        allowExistingIdentityPromotion: true,
        resetPassword: false,
      }),
    ).toThrow('PLATFORM_ADMIN_RESET_PASSWORD=true');
  });

  it('allows explicit promotion only with a password reset', () => {
    expect(() =>
      assertPlatformAdminSeedTarget({
        isNewIdentity: false,
        identityAlreadyHasActivePlatformMembership: false,
        anotherActivePlatformAdminExists: false,
        allowExistingIdentityPromotion: true,
        resetPassword: true,
      }),
    ).not.toThrow();
  });

  it('does not create a second default platform administrator', () => {
    expect(() =>
      assertPlatformAdminSeedTarget({
        isNewIdentity: false,
        identityAlreadyHasActivePlatformMembership: false,
        anotherActivePlatformAdminExists: true,
        allowExistingIdentityPromotion: true,
        resetPassword: true,
      }),
    ).toThrow('A different active platform administrator already exists');
  });

  it('allows the already active platform identity to be verified without resetting its password', () => {
    expect(() =>
      assertPlatformAdminSeedTarget({
        isNewIdentity: false,
        identityAlreadyHasActivePlatformMembership: true,
        anotherActivePlatformAdminExists: false,
        allowExistingIdentityPromotion: false,
        resetPassword: false,
      }),
    ).not.toThrow();
  });
});
