import type { Client } from 'pg';
import { assertMigrationsApplied } from '../../src/infrastructure/database/migrate.js';

type IntegrationSetupQueryable = Pick<Client, 'query'>;

export type IntegrationSetupOperations = {
  assertExistingSchemaReady: () => Promise<void>;
  establishRoles: () => Promise<void>;
  migrate: () => Promise<void>;
  bootstrap: () => Promise<void>;
  verifyRuntimeRoles: () => Promise<void>;
};

export async function assertHrModuleCatalogReady(client: IntegrationSetupQueryable): Promise<void> {
  const moduleTable = await client.query<{ exists: boolean }>(
    `SELECT to_regclass('public.modules') IS NOT NULL AS exists`,
  );
  if (!moduleTable.rows[0]?.exists) {
    throw new Error('Integration database module catalog is missing; migration 0015 has not been applied.');
  }

  const moduleCatalog = await client.query<{ code: string }>(
    'SELECT code FROM public.modules WHERE code = $1',
    ['hr'],
  );
  if (moduleCatalog.rows.length !== 1) {
    throw new Error(
      'SKIP_INTEGRATION_MIGRATIONS=true requires the HR module catalog entry from migration 0015; rerun with migrations enabled against the dedicated integration database.',
    );
  }
}

export async function assertIntegrationSchemaReady(client: IntegrationSetupQueryable): Promise<void> {
  await assertMigrationsApplied(client);
  await assertHrModuleCatalogReady(client);
}

export async function executeIntegrationSetupSequence(
  skipMigrations: boolean,
  operations: IntegrationSetupOperations,
): Promise<void> {
  if (skipMigrations) await operations.assertExistingSchemaReady();
  await operations.establishRoles();
  if (!skipMigrations) await operations.migrate();
  await operations.bootstrap();
  await operations.verifyRuntimeRoles();
}
