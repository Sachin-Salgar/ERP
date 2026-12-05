import { describe, expect, it, vi } from 'vitest';

import {
  assertDisposableIntegrationDatabaseName,
  assertDisposableIntegrationRoleName,
  quotePostgresIdentifier,
  withVerifiedIntegrationAdminCleanup,
  type IntegrationCleanupClient,
} from '../helpers/integration-cleanup.js';
import type { IntegrationTarget } from '../helpers/integration-target.js';

const expectedSystemIdentifier = '7715015530864635947';
const systemIdentifierQuery = 'SELECT system_identifier FROM pg_control_system()';

function localEnvironment(overrides: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
  return {
    INTEGRATION_MODE: 'local',
    INTEGRATION_EXPECTED_HOST: '127.0.0.1',
    INTEGRATION_EXPECTED_PORT: '5433',
    INTEGRATION_EXPECTED_DATABASE: 'newerp_test',
    INTEGRATION_EXPECTED_SYSTEM_IDENTIFIER: expectedSystemIdentifier,
    INTEGRATION_POSTGRES_DB: 'newerp_test',
    INTEGRATION_POSTGRES_USER: 'postgres',
    INTEGRATION_POSTGRES_PASSWORD: 'admin-password',
    TEST_DATABASE_URL: 'postgresql://erp_app:app-password@127.0.0.1:5433/newerp_test',
    INTEGRATION_ADMIN_DATABASE_URL: 'postgresql://postgres:admin-password@127.0.0.1:5433/newerp_test',
    INTEGRATION_MIGRATION_DATABASE_URL: 'postgresql://erp:migration-password@127.0.0.1:5433/newerp_test',
    INTEGRATION_PLATFORM_DATABASE_URL:
      'postgresql://erp_platform_executor:platform-password@127.0.0.1:5433/newerp_test',
    SECURITY_ROLE_PASSWORD: 'app-password',
    ...overrides,
  } as NodeJS.ProcessEnv;
}

function fakeClient(
  options: {
    connectError?: Error;
    queryError?: Error;
    identityRows?: Array<{ system_identifier?: string | null }>;
  } = {},
): {
  client: IntegrationCleanupClient;
  statements: string[];
  connect: ReturnType<typeof vi.fn>;
  end: ReturnType<typeof vi.fn>;
} {
  const statements: string[] = [];
  const connect = vi.fn(async () => {
    if (options.connectError) throw options.connectError;
  });
  const end = vi.fn(async () => undefined);
  const query = vi.fn(async (statement: string) => {
    statements.push(statement);
    if (statement === systemIdentifierQuery) {
      if (options.queryError) throw options.queryError;
      return { rows: options.identityRows ?? [{ system_identifier: expectedSystemIdentifier }] };
    }
    return { rows: [] };
  });

  return {
    client: { connect, query, end } as unknown as IntegrationCleanupClient,
    statements,
    connect,
    end,
  };
}

describe('verified integration cleanup', () => {
  it('verifies the system identifier on the cleanup connection before running cleanup', async () => {
    const fake = fakeClient();
    const createClient = vi.fn(() => fake.client);

    await withVerifiedIntegrationAdminCleanup(
      async (client) => {
        expect(client).toBe(fake.client);
        await client.query('DROP DATABASE "test_owned_fixture"');
      },
      { env: localEnvironment(), createClient },
    );

    expect(createClient).toHaveBeenCalledOnce();
    expect(fake.statements).toEqual([systemIdentifierQuery, 'DROP DATABASE "test_owned_fixture"']);
    expect(fake.end).toHaveBeenCalledOnce();
  });

  it('aborts cleanup when the identity query returns no identifier', async () => {
    const fake = fakeClient({ identityRows: [{}] });
    const cleanup = vi.fn(async () => undefined);

    await expect(
      withVerifiedIntegrationAdminCleanup(cleanup, {
        env: localEnvironment(),
        createClient: () => fake.client,
      }),
    ).rejects.toThrow('system identifier is missing or invalid');

    expect(cleanup).not.toHaveBeenCalled();
    expect(fake.statements).toEqual([systemIdentifierQuery]);
  });

  it('aborts cleanup when the identity does not match the configured cluster', async () => {
    const fake = fakeClient({ identityRows: [{ system_identifier: '123456789' }] });
    const cleanup = vi.fn(async () => undefined);

    await expect(
      withVerifiedIntegrationAdminCleanup(cleanup, {
        env: localEnvironment(),
        createClient: () => fake.client,
      }),
    ).rejects.toThrow('does not match the configured target');

    expect(cleanup).not.toHaveBeenCalled();
    expect(fake.statements).toEqual([systemIdentifierQuery]);
  });

  it('aborts cleanup when the system identifier cannot be queried', async () => {
    const fake = fakeClient({ queryError: new Error('private connection detail') });
    const cleanup = vi.fn(async () => undefined);

    await expect(
      withVerifiedIntegrationAdminCleanup(cleanup, {
        env: localEnvironment(),
        createClient: () => fake.client,
      }),
    ).rejects.toThrow('system identifier could not be verified');

    expect(cleanup).not.toHaveBeenCalled();
    expect(fake.statements).toEqual([systemIdentifierQuery]);
  });

  it('rejects an invalid integration target before creating a cleanup connection', async () => {
    const fake = fakeClient();
    const createClient = vi.fn(() => fake.client);

    await expect(
      withVerifiedIntegrationAdminCleanup(async () => undefined, {
        env: localEnvironment({ INTEGRATION_EXPECTED_DATABASE: 'newerp' }),
        createClient,
      }),
    ).rejects.toThrow('Local integration tests require');

    expect(createClient).not.toHaveBeenCalled();
    expect(fake.connect).not.toHaveBeenCalled();
  });

  it('aborts cleanup when the administrative connection cannot be established', async () => {
    const fake = fakeClient({ connectError: new Error('private connection detail') });
    const cleanup = vi.fn(async () => undefined);

    await expect(
      withVerifiedIntegrationAdminCleanup(cleanup, {
        env: localEnvironment(),
        createClient: () => fake.client,
      }),
    ).rejects.toThrow('administrative connection could not be established');

    expect(cleanup).not.toHaveBeenCalled();
    expect(fake.statements).toEqual([]);
    expect(fake.end).toHaveBeenCalledOnce();
  });

  it('quotes identifiers and refuses protected databases and shared roles', () => {
    const target = {
      expectedDatabase: 'newerp_test',
      adminUrl: new URL('postgresql://postgres:admin-password@127.0.0.1:5433/newerp_test'),
    } as IntegrationTarget;

    expect(quotePostgresIdentifier('temporary"db')).toBe('"temporary""db"');
    expect(() => assertDisposableIntegrationDatabaseName('newerp', target)).toThrow('protected');
    expect(() => assertDisposableIntegrationDatabaseName('newerp_test', target)).toThrow('protected');
    expect(() => assertDisposableIntegrationRoleName('erp_app', target)).toThrow('shared');
    expect(() => assertDisposableIntegrationRoleName('postgres', target)).toThrow('shared');
  });
});
