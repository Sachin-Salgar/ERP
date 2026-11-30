import Fastify from 'fastify';
import type { Pool } from 'pg';
import { afterEach, describe, expect, it, vi } from 'vitest';

import healthRoutes from '../../src/presentation/http/routes/health.js';

const apps: ReturnType<typeof Fastify>[] = [];

function createPool(query: ReturnType<typeof vi.fn>) {
  return {
    query,
    totalCount: 1,
    idleCount: 1,
    waitingCount: 0,
  } as unknown as Pool;
}

afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.close()));
});

describe('health readiness', () => {
  it('returns not-ready when the platform database is unavailable', async () => {
    const tenantPool = createPool(vi.fn().mockResolvedValue({ rows: [{ ok: 1 }] }));
    const platformPool = createPool(vi.fn().mockRejectedValue(new Error('platform database unavailable')));
    const app = Fastify();
    apps.push(app);

    app.decorate('dbPool', tenantPool);
    app.decorate('platformDbPool', platformPool);
    await app.register(healthRoutes);

    const response = await app.inject('/health/ready');
    const body = response.json();

    expect(response.statusCode).toBe(503);
    expect(body.status).toBe('not-ready');
    expect(body.database.connected).toBe(true);
    expect(body.platformDatabase.connected).toBe(false);
  });

  it('uses the tenant database pool when no separate platform pool is configured', async () => {
    const pool = createPool(vi.fn().mockResolvedValue({ rows: [{ ok: 1 }] }));
    const app = Fastify();
    apps.push(app);

    app.decorate('dbPool', pool);
    await app.register(healthRoutes);

    const response = await app.inject('/health/ready');
    const body = response.json();

    expect(response.statusCode).toBe(200);
    expect(body.status).toBe('ready');
    expect(body.platformDatabase.shared).toBe(true);
    expect(pool.query).toHaveBeenCalledTimes(1);
  });
});
