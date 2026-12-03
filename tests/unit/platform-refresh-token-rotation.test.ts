import { describe, expect, it, vi } from 'vitest';
import type { Pool } from 'pg';

import { PlatformRefreshTokenRotationService } from '../../src/application/services/platform-refresh-token-rotation-service.js';
import type { TokenService } from '../../src/application/contracts/security.js';

function createHarness(
  options: {
    session?: Partial<{
      id: string;
      identity_id: string;
      platform_membership_id: string;
      refresh_token_hash: string;
      is_active: boolean;
      expires_at: Date;
    }>;
    replay?: boolean;
    membershipActive?: boolean;
    identityActive?: boolean;
  } = {},
) {
  const session = {
    id: 'session-1',
    identity_id: 'identity-1',
    platform_membership_id: 'membership-1',
    refresh_token_hash: 'old-hash',
    is_active: true,
    expires_at: new Date(Date.now() + 60_000),
    ...options.session,
  };
  const statements: string[] = [];
  const query = vi.fn(async (sql: string) => {
    statements.push(sql);
    if (sql.includes('FROM user_sessions') && sql.includes('FOR UPDATE')) return { rows: [session], rowCount: 1 };
    if (sql.includes('FROM platform_refresh_token_history'))
      return { rows: options.replay ? [{ '?column?': 1 }] : [], rowCount: options.replay ? 1 : 0 };
    if (sql.includes('FROM platform_memberships')) {
      return options.membershipActive === false || options.identityActive === false
        ? { rows: [], rowCount: 0 }
        : {
            rows: [{ id: 'membership-1', identity_id: 'identity-1', status: 'active', identity_status: 'active' }],
            rowCount: 1,
          };
    }
    if (sql.includes('INSERT INTO platform_refresh_token_history')) return { rows: [], rowCount: 1 };
    if (sql.includes('UPDATE user_sessions')) return { rows: [], rowCount: 1 };
    if (sql.includes('FROM identities x'))
      return {
        rows: [{ id: 'identity-1', username: 'platform-admin', email: 'admin@example.com', status: 'active' }],
        rowCount: 1,
      };
    return { rows: [], rowCount: null };
  });
  const client = { query, release: vi.fn() };
  const pool = { connect: vi.fn().mockResolvedValue(client) } as unknown as Pool;
  const tokenService = {
    verifyRefreshToken: vi.fn().mockReturnValue({
      sub: 'identity-1',
      tenantId: null,
      sessionId: 'session-1',
      membershipId: 'membership-1',
      contextType: 'platform',
      tokenType: 'refresh',
      iss: 'erp',
      iat: 1,
      exp: Math.floor(Date.now() / 1000) + 60,
    }),
    hashTokenValue: vi.fn((value: string) => (value === 'old-refresh' ? 'old-hash' : 'new-hash')),
    createRefreshToken: vi.fn().mockReturnValue('new-refresh'),
    createAccessToken: vi.fn().mockReturnValue('new-access'),
  } as unknown as TokenService;

  return {
    service: new PlatformRefreshTokenRotationService(pool, tokenService),
    statements,
    query,
    client,
    tokenService,
  };
}

describe('PlatformRefreshTokenRotationService', () => {
  it('rotates the refresh token inside a platform-scoped transaction', async () => {
    const harness = createHarness();
    const result = await harness.service.rotate('old-refresh');

    expect(result.accessToken).toBe('new-access');
    expect(result.refreshToken).toBe('new-refresh');
    expect(result.user.id).toBe('identity-1');
    expect(harness.statements[0]).toBe('BEGIN');
    expect(harness.statements).toContain("SELECT set_config('app.platform_session_enabled', 'true', true)");
    expect(harness.statements.some((sql) => sql.includes('FOR UPDATE'))).toBe(true);
    expect(harness.statements.some((sql) => sql.includes('INSERT INTO platform_refresh_token_history'))).toBe(true);
    expect(harness.statements.at(-1)).toBe('COMMIT');
    expect(harness.client.release).toHaveBeenCalledOnce();
  });

  it('revokes the session when a previously consumed refresh token is replayed', async () => {
    const harness = createHarness({
      session: { refresh_token_hash: 'replacement-hash' },
      replay: true,
    });

    await expect(harness.service.rotate('old-refresh')).rejects.toThrow(/reuse detected/i);
    expect(harness.statements.some((sql) => sql.includes("termination_reason = 'refresh_token_reuse'"))).toBe(true);
    expect(harness.statements.at(-1)).toBe('COMMIT');
  });

  it('rejects and revokes sessions whose platform membership is no longer active', async () => {
    const harness = createHarness({ membershipActive: false });

    await expect(harness.service.rotate('old-refresh')).rejects.toThrow(/invalid, expired, or revoked/i);
    expect(harness.statements.some((sql) => sql.includes("termination_reason = 'platform_membership_inactive'"))).toBe(
      true,
    );
    expect(harness.statements.at(-1)).toBe('COMMIT');
  });

  it('rejects expired sessions without rotating them', async () => {
    const harness = createHarness({ session: { expires_at: new Date(Date.now() - 1_000) } });

    await expect(harness.service.rotate('old-refresh')).rejects.toThrow(/invalid, expired, or revoked/i);
    expect(harness.statements.some((sql) => sql.includes('INSERT INTO platform_refresh_token_history'))).toBe(false);
    expect(harness.statements.at(-1)).toBe('COMMIT');
  });
});
