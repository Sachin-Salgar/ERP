import { describe, expect, it } from 'vitest';

import { JwtTokenService } from '../../src/infrastructure/security/jwt-token-service.js';

describe('JwtTokenService', () => {
  it('issues distinct HS256 refresh tokens when called within the same second', () => {
    const service = new JwtTokenService({
      JWT_SECRET: 'test-jwt-secret-with-enough-entropy-123456789',
      JWT_ISSUER: 'erp-test',
      JWT_SIGNING_ALGORITHM: 'HS256',
    });

    const input = {
      userId: '11111111-1111-4111-8111-111111111111',
      tenantId: null,
      sessionId: '33333333-3333-4333-8333-333333333333',
      contextType: 'platform' as const,
      membershipId: '44444444-4444-4444-8444-444444444444',
      expiresInSeconds: 60 * 60 * 24 * 14,
    };

    const first = service.createRefreshToken(input);
    const second = service.createRefreshToken(input);

    expect(second).not.toBe(first);
    expect(service.verifyRefreshToken(second).sessionId).toBe(input.sessionId);
  });
});
