import { Pool } from 'pg';
import type { FastifyInstance } from 'fastify';

import type { AppConfig } from '../../src/config/schema.js';
import { createApplication } from '../../src/presentation/http/app.js';
import {
  connectVerifiedIntegrationAdmin,
  resolveIntegrationTarget,
  verifyIntegrationRoleConnection as verifyTargetRoleConnection,
} from '../helpers/integration-target.js';

type ClusterIdentity = {
  serverAddress: string;
  serverPort: number;
};

export function resolveIntegrationAdminDatabaseUrl(): string {
  return resolveIntegrationTarget().adminUrl.toString();
}

export function resolveIntegrationApplicationDatabaseUrl(): string {
  const configured = process.env.INTEGRATION_APPLICATION_DATABASE_URL;
  if (!configured) {
    throw new Error('Integration application database URL was not initialized by tests/integration/setup.ts.');
  }
  return configured;
}

export async function verifyIntegrationClusterIdentity(): Promise<ClusterIdentity> {
  const target = resolveIntegrationTarget();
  const { client, identity } = await connectVerifiedIntegrationAdmin(target);
  try {
    if (!identity.serverAddress || !identity.serverPort) {
      throw new Error('Configured integration PostgreSQL identity does not match the pinned PostgreSQL 18 target.');
    }
    return { serverAddress: identity.serverAddress, serverPort: identity.serverPort };
  } finally {
    await client.end();
  }
}

export async function verifyIntegrationRoleConnection(
  connectionUrl: string,
  expectedRole: 'erp_app' | 'erp_platform_executor',
  clusterIdentity: ClusterIdentity,
): Promise<void> {
  const target = resolveIntegrationTarget();
  await verifyTargetRoleConnection(target, new URL(connectionUrl), expectedRole, clusterIdentity);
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
