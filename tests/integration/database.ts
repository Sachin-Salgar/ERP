import { Pool } from 'pg';
import type { FastifyInstance } from 'fastify';

import type { AppConfig } from '../../src/config/schema.js';
import { resolveDatabaseUrl } from '../../src/config/schema.js';
import { createApplication } from '../../src/presentation/http/app.js';

export function resolveIntegrationAdminDatabaseUrl(): string {
  const testUrl = new URL(resolveDatabaseUrl(process.env, { forTest: true }));
  const configuredAdminUrl = process.env.INTEGRATION_ADMIN_DATABASE_URL?.trim();
  const adminUrl = configuredAdminUrl
    ? new URL(configuredAdminUrl)
    : process.env.PGUSER && process.env.PGPASSWORD
      ? new URL(
          `postgresql://${encodeURIComponent(process.env.PGUSER)}:${encodeURIComponent(process.env.PGPASSWORD)}@${process.env.PGHOST ?? 'localhost'}:${process.env.PGPORT ?? '5432'}/postgres`,
        )
      : new URL(resolveDatabaseUrl(process.env));
  adminUrl.pathname = testUrl.pathname;
  return adminUrl.toString();
}

export function resolveIntegrationApplicationDatabaseUrl(): string {
  const configured = process.env.INTEGRATION_APPLICATION_DATABASE_URL;
  if (!configured) {
    throw new Error('Integration application database URL was not initialized by tests/integration/setup.ts.');
  }
  return configured;
}

export function resolveIntegrationPlatformDatabaseUrl(): string {
  const configured = process.env.INTEGRATION_PLATFORM_DATABASE_URL;
  if (!configured) {
    throw new Error('Integration platform database URL was not initialized by tests/integration/setup.ts.');
  }
  return configured;
}

/** Privileged connection for test fixture setup and inspection only; never pass to createApplication. */
export function createIntegrationFixturePool(): Pool {
  return new Pool({ connectionString: resolveIntegrationAdminDatabaseUrl(), ssl: false });
}

/** Non-privileged tenant runtime connection. RLS tests and the API runtime must use this role. */
export function createIntegrationApplicationPool(): Pool {
  return new Pool({ connectionString: resolveIntegrationApplicationDatabaseUrl(), ssl: false });
}

/** Dedicated platform executor connection; never substitute the tenant application role. */
export function createIntegrationPlatformPool(): Pool {
  return new Pool({ connectionString: resolveIntegrationPlatformDatabaseUrl(), ssl: false });
}

/** Construct the API with the same distinct database trust boundaries used by production. */
export async function createIntegrationApplication(config: AppConfig): Promise<FastifyInstance> {
  const applicationPool = createIntegrationApplicationPool();
  const platformPool = createIntegrationPlatformPool();
  try {
    const app = await createApplication(config, applicationPool, platformPool);
    app.addHook('onClose', async () => {
      await Promise.all([applicationPool.end(), platformPool.end()]);
    });
    return app;
  } catch (error) {
    await Promise.all([applicationPool.end(), platformPool.end()]);
    throw error;
  }
}

/** Backwards-compatible name for privileged fixture access. */
export function createIntegrationAdminPool(): Pool {
  return createIntegrationFixturePool();
}
