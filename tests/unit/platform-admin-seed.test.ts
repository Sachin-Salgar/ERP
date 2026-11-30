import { describe, expect, it } from 'vitest';

import { assertPlatformAdminSeedTarget } from '../../src/infrastructure/database/platform-admin-seed.js';

describe('platform administrator bootstrap target safeguards', () => {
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
