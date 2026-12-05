import type { Pool, PoolClient } from 'pg';
import { describe, expect, it, vi } from 'vitest';
import { v7 as uuidV7 } from 'uuid';

import { withTenantContext } from '../../src/infrastructure/database/tenant-context.js';
import { runInTransactionContext } from '../../src/infrastructure/database/transaction-context.js';

describe('tenant database settings', () => {
  it('restores the outer tenant settings after a nested tenant operation', async () => {
    const settings = new Map<string, string>();
    const client = {
      query: vi.fn(async (sql: string, params?: unknown[]) => {
        if (sql.startsWith('SELECT setting_key AS')) {
          const keys = params?.[0] as string[];
          return {
            rows: keys.map((settingKey) => ({
              settingKey,
              settingValue: settings.get(settingKey) ?? null,
            })),
            rowCount: keys.length,
          };
        }
        if (sql === 'SELECT set_config($1, $2, true)') {
          settings.set(params?.[0] as string, params?.[1] as string);
        }
        if (sql === 'SELECT set_config($1, NULL, true)') {
          settings.delete(params?.[0] as string);
        }
        return { rows: [], rowCount: 0 };
      }),
      release: vi.fn(),
    } as unknown as PoolClient;
    const pool = {} as Pool;
    const tenantId = uuidV7();

    await runInTransactionContext(client, async () => {
      await withTenantContext(
        pool,
        'app.current_tenant_id',
        tenantId,
        async () => {
          expect(settings.get('app.current_tenant_id')).toBe(tenantId);
          await withTenantContext(
            pool,
            'app.current_tenant_id',
            tenantId,
            async () => {
              expect(settings.get('app.current_tenant_id_user_id')).toBe('nested-user');
            },
            { userId: 'nested-user' },
          );
          expect(settings.get('app.current_tenant_id')).toBe(tenantId);
          expect(settings.get('app.current_tenant_id_user_id')).toBe('outer-user');
        },
        { userId: 'outer-user' },
      );
      expect(settings.has('app.current_tenant_id')).toBe(false);
    });
  });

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

    const result = await withTenantContext(pool, 'app.current_tenant_id', uuidV7(), async () => 'completed', {
      userId: maliciousUserId,
    });

    expect(result).toBe('completed');
    const settingCalls = calls.filter(([sql]) => sql.startsWith('SELECT set_config'));
    expect(settingCalls).toHaveLength(3);
    expect(settingCalls.every(([sql]) => sql === 'SELECT set_config($1, $2, true)')).toBe(true);
    expect(settingCalls.some(([, params]) => params?.[1] === maliciousUserId)).toBe(true);
    expect(calls.some(([sql]) => sql.includes(maliciousUserId))).toBe(false);
    expect(client.release).toHaveBeenCalledOnce();
  });
});
