import { Client } from 'pg';

import { loadLocalEnvironment } from '../../src/config/environment.js';
import { resolveIntegrationTarget, type IntegrationTarget } from './integration-target.js';

export type IntegrationCleanupClient = Pick<Client, 'connect' | 'query' | 'end'>;

type IntegrationCleanupDependencies = {
  env?: NodeJS.ProcessEnv;
  createClient?: (connectionString: string) => IntegrationCleanupClient;
};

const systemIdentifierQuery = 'SELECT system_identifier FROM pg_control_system()';
const protectedDatabaseNames = new Set(['newerp', 'newerp_test']);
const protectedRoleNames = new Set(['postgres', 'erp', 'erp_app', 'erp_platform_executor', 'erp_procedure_owner']);

export function quotePostgresIdentifier(identifier: string): string {
  if (!identifier || identifier.includes('\0')) {
    throw new Error('PostgreSQL identifiers must be non-empty and cannot contain NUL.');
  }
  return `"${identifier.replaceAll('"', '""')}"`;
}

export function assertDisposableIntegrationDatabaseName(name: string, target: IntegrationTarget): void {
  if (protectedDatabaseNames.has(name) || name === target.expectedDatabase) {
    throw new Error('Refusing to clean up a protected integration or development database.');
  }
}

export function assertDisposableIntegrationRoleName(name: string, target: IntegrationTarget): void {
  if (protectedRoleNames.has(name) || name === decodeURIComponent(target.adminUrl.username)) {
    throw new Error('Refusing to clean up a shared integration role.');
  }
}

export async function withVerifiedIntegrationAdminCleanup<T>(
  cleanup: (client: IntegrationCleanupClient, target: IntegrationTarget) => Promise<T>,
  dependencies: IntegrationCleanupDependencies = {},
): Promise<T> {
  if (!dependencies.env) loadLocalEnvironment('integration');
  const target = resolveIntegrationTarget(dependencies.env ?? process.env);
  const createClient =
    dependencies.createClient ??
    ((connectionString: string) => new Client({ connectionString, ssl: false, connectionTimeoutMillis: 5000 }));
  const client = createClient(target.adminUrl.toString());
  let connected = false;

  try {
    try {
      await client.connect();
      connected = true;
    } catch {
      throw new Error(
        'Integration cleanup aborted because the validated administrative connection could not be established.',
      );
    }

    let systemIdentifier: unknown;
    try {
      const result = await client.query<{ system_identifier: string }>(systemIdentifierQuery);
      systemIdentifier = result.rows[0]?.system_identifier;
    } catch {
      throw new Error('Integration cleanup aborted because the PostgreSQL system identifier could not be verified.');
    }

    if (typeof systemIdentifier !== 'string' || !/^\d+$/.test(systemIdentifier)) {
      throw new Error('Integration cleanup aborted because the PostgreSQL system identifier is missing or invalid.');
    }
    if (systemIdentifier !== target.expectedSystemIdentifier) {
      throw new Error(
        'Integration cleanup aborted because the PostgreSQL system identifier does not match the configured target.',
      );
    }

    return await cleanup(client, target);
  } finally {
    if (connected) {
      await client.end();
    } else {
      await client.end().catch(() => undefined);
    }
  }
}
