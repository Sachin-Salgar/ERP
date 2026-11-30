import type { Pool, PoolClient } from 'pg';
import { describe, expect, it, vi } from 'vitest';
import { v7 as uuidV7 } from 'uuid';

import { withTenantContext } from '../../src/infrastructure/database/tenant-context.js';

describe('tenant database settings', () => {
  it('binds tenant context values as SQL parameters', async () => {
    const maliciousUserId = "user'; SELECT pg_sleep(10); --";
    const calls: Array<[string, unknown[] | undefined]> = [];
    const client = {
      query: vi.fn(async (sql: string, params?: unknown[]) => {
        calls.push([sql, params]);
        return { rows: [], rowCount: 0 };
      }),
      release: vi.fn(),
    } as unknown as PoolClient;
    const pool = {
      connect: vi.fn(async () => client),
    } as unknown as Pool;

    const result = await withTenantContext(
      pool,
      'app.current_tenant_id',
      uuidV7(),
      async () => 'completed',
      { userId: maliciousUserId },
    );

    expect(result).toBe('completed');
    const settingCalls = calls.filter(([sql]) => sql.startsWith('SELECT set_config'));
    expect(settingCalls).toHaveLength(3);
    expect(settingCalls.every(([sql]) => sql === 'SELECT set_config($1, $2, true)')).toBe(true);
    expect(settingCalls.some(([, params]) => params?.[1] === maliciousUserId)).toBe(true);
    expect(calls.some(([sql]) => sql.includes(maliciousUserId))).toBe(false);
    expect(client.release).toHaveBeenCalledOnce();
  });
});
