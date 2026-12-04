import { describe, expect, it } from 'vitest';

import {
  assertIntegrationClusterInfo,
  assertIntegrationRoleInfo,
  resolveIntegrationTarget,
} from '../helpers/integration-target.js';

function localEnvironment(overrides: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
  return {
    INTEGRATION_MODE: 'local',
    INTEGRATION_EXPECTED_HOST: '127.0.0.1',
    INTEGRATION_EXPECTED_PORT: '5433',
    INTEGRATION_EXPECTED_DATABASE: 'newerp_test',
    INTEGRATION_EXPECTED_SYSTEM_IDENTIFIER: '7715015530864635947',
    INTEGRATION_POSTGRES_DB: 'newerp_test',
    INTEGRATION_POSTGRES_USER: 'postgres',
    INTEGRATION_POSTGRES_PASSWORD: 'integration-admin-secret',
    TEST_DATABASE_URL: 'postgresql://erp_app:integration-app-secret@127.0.0.1:5433/newerp_test',
    INTEGRATION_ADMIN_DATABASE_URL: 'postgresql://postgres:integration-admin-secret@127.0.0.1:5433/newerp_test',
    INTEGRATION_MIGRATION_DATABASE_URL: 'postgresql://erp:migration-secret@127.0.0.1:5433/newerp_test',
    INTEGRATION_PLATFORM_DATABASE_URL: 'postgresql://erp_platform_executor:platform-secret@127.0.0.1:5433/newerp_test',
    SECURITY_ROLE_PASSWORD: 'integration-app-secret',
    ...overrides,
  } as NodeJS.ProcessEnv;
}

function ciEnvironment(overrides: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
  return {
    ...localEnvironment(),
    CI: 'true',
    INTEGRATION_MODE: 'ci',
    INTEGRATION_EXPECTED_PORT: '5432',
    INTEGRATION_EXPECTED_DATABASE: 'newerp_ci_test',
    INTEGRATION_SERVICE_HOST: '127.0.0.1',
    INTEGRATION_SERVICE_PORT: '5432',
    INTEGRATION_SERVICE_DATABASE: 'newerp_ci_test',
    INTEGRATION_POSTGRES_DB: 'newerp_ci_test',
    TEST_DATABASE_URL: 'postgresql://erp_app:integration-app-secret@127.0.0.1:5432/newerp_ci_test',
    INTEGRATION_ADMIN_DATABASE_URL: 'postgresql://postgres:integration-admin-secret@127.0.0.1:5432/newerp_ci_test',
    INTEGRATION_MIGRATION_DATABASE_URL: 'postgresql://erp:migration-secret@127.0.0.1:5432/newerp_ci_test',
    INTEGRATION_PLATFORM_DATABASE_URL:
      'postgresql://erp_platform_executor:platform-secret@127.0.0.1:5432/newerp_ci_test',
    ...overrides,
  } as NodeJS.ProcessEnv;
}

describe('integration PostgreSQL target validation', () => {
  it('accepts explicit, separately credentialed local URLs for the fixed integration target', () => {
    const target = resolveIntegrationTarget(localEnvironment());

    expect(target.testUrl.username).toBe('erp_app');
    expect(target.adminUrl.username).toBe('postgres');
    expect(target.migrationUrl.username).toBe('erp');
    expect(target.platformUrl.username).toBe('erp_platform_executor');
    expect(target.expectedHost).toBe('127.0.0.1');
    expect(target.expectedPort).toBe(5433);
    expect(target.expectedDatabase).toBe('newerp_test');
    expect(target.expectedSystemIdentifier).toBe('7715015530864635947');
  });

  it('requires every integration URL and never falls back to the development URL', () => {
    const integrationUrlNames = [
      'TEST_DATABASE_URL',
      'INTEGRATION_ADMIN_DATABASE_URL',
      'INTEGRATION_MIGRATION_DATABASE_URL',
      'INTEGRATION_PLATFORM_DATABASE_URL',
    ] as const;
    const developmentUrl = 'postgresql://erp_app:development-app-secret@127.0.0.1:5432/newerp';

    for (const name of integrationUrlNames) {
      const env = localEnvironment({ DATABASE_URL: developmentUrl });
      delete env[name];

      expect(() => resolveIntegrationTarget(env)).toThrow(`${name} is required`);
    }

    const target = resolveIntegrationTarget(localEnvironment({ DATABASE_URL: developmentUrl }));
    expect(target.testUrl.port).toBe('5433');
    expect(target.testUrl.pathname).toBe('/newerp_test');
  });

  it('requires the complete pinned local integration identity', () => {
    const identityNames = [
      'INTEGRATION_EXPECTED_HOST',
      'INTEGRATION_EXPECTED_PORT',
      'INTEGRATION_EXPECTED_DATABASE',
      'INTEGRATION_EXPECTED_SYSTEM_IDENTIFIER',
    ] as const;

    for (const name of identityNames) {
      const env = localEnvironment();
      delete env[name];

      expect(() => resolveIntegrationTarget(env)).toThrow(`${name} is required`);
    }
  });

  it('rejects every integration URL when it targets the development database endpoint', () => {
    const integrationUrlNames = [
      'TEST_DATABASE_URL',
      'INTEGRATION_ADMIN_DATABASE_URL',
      'INTEGRATION_MIGRATION_DATABASE_URL',
      'INTEGRATION_PLATFORM_DATABASE_URL',
    ] as const;

    for (const name of integrationUrlNames) {
      const env = localEnvironment();
      const url = new URL(env[name]!);
      url.port = '5432';
      url.pathname = '/newerp';
      env[name] = url.toString();

      expect(() => resolveIntegrationTarget(env)).toThrow(`${name} must target the configured integration endpoint`);
    }
  });

  it('rejects local mode configured for development or nonstandard integration endpoints', () => {
    for (const overrides of [
      { INTEGRATION_EXPECTED_PORT: '5432' },
      { INTEGRATION_EXPECTED_DATABASE: 'newerp' },
      { INTEGRATION_EXPECTED_HOST: 'localhost' },
    ]) {
      expect(() => resolveIntegrationTarget(localEnvironment(overrides))).toThrow('Local integration tests require');
    }
    expect(() =>
      resolveIntegrationTarget(
        localEnvironment({
          TEST_DATABASE_URL: 'postgresql://erp_app:integration-app-secret@127.0.0.1:5432/newerp',
        }),
      ),
    ).toThrow('must target the configured integration endpoint');
  });

  it('supports a dedicated CI PostgreSQL service endpoint without local port assumptions', () => {
    const target = resolveIntegrationTarget(ciEnvironment());

    expect(target.mode).toBe('ci');
    expect(target.expectedPort).toBe(5432);
    expect(target.expectedDatabase).toBe('newerp_ci_test');
  });

  it('uses the explicitly configured CI service hostname and non-default port', () => {
    const host = 'postgres';
    const port = '55432';
    const database = 'newerp_ci_test';
    const target = resolveIntegrationTarget(
      ciEnvironment({
        INTEGRATION_EXPECTED_HOST: host,
        INTEGRATION_EXPECTED_PORT: port,
        INTEGRATION_SERVICE_HOST: host,
        INTEGRATION_SERVICE_PORT: port,
        TEST_DATABASE_URL: `postgresql://erp_app:integration-app-secret@${host}:${port}/${database}`,
        INTEGRATION_ADMIN_DATABASE_URL: `postgresql://postgres:integration-admin-secret@${host}:${port}/${database}`,
        INTEGRATION_MIGRATION_DATABASE_URL: `postgresql://erp:migration-secret@${host}:${port}/${database}`,
        INTEGRATION_PLATFORM_DATABASE_URL: `postgresql://erp_platform_executor:platform-secret@${host}:${port}/${database}`,
      }),
    );

    expect(target.expectedHost).toBe(host);
    expect(target.expectedPort).toBe(Number(port));
  });

  it('requires explicit CI mode and service endpoint configuration', () => {
    expect(() => resolveIntegrationTarget(localEnvironment({ CI: 'true' }))).toThrow('not accepted in CI');
    expect(() => resolveIntegrationTarget(localEnvironment({ INTEGRATION_MODE: undefined }))).toThrow(
      'INTEGRATION_MODE is required',
    );
    expect(() => resolveIntegrationTarget(ciEnvironment({ INTEGRATION_SERVICE_PORT: '5433' }))).toThrow(
      'explicitly configured CI PostgreSQL service',
    );
  });

  it('rejects CI database URLs that do not match the corresponding explicit integration-role URL', () => {
    expect(() =>
      resolveIntegrationTarget(
        ciEnvironment({
          DATABASE_URL: 'postgresql://erp_app:other-password@127.0.0.1:5432/newerp_ci_test',
        }),
      ),
    ).toThrow('DATABASE_URL must match its explicitly configured integration role URL');
  });

  it('rejects host, port, and database mismatches', () => {
    expect(() =>
      resolveIntegrationTarget(
        localEnvironment({
          TEST_DATABASE_URL: 'postgresql://erp_app:integration-app-secret@localhost:5433/newerp_test',
        }),
      ),
    ).toThrow('TEST_DATABASE_URL must target');

    expect(() =>
      resolveIntegrationTarget(
        localEnvironment({
          INTEGRATION_ADMIN_DATABASE_URL: 'postgresql://postgres:integration-admin-secret@127.0.0.1:5432/newerp_test',
        }),
      ),
    ).toThrow('INTEGRATION_ADMIN_DATABASE_URL must target');

    expect(() =>
      resolveIntegrationTarget(
        localEnvironment({
          TEST_DATABASE_URL: 'postgresql://erp_app:integration-app-secret@127.0.0.1:5433/other_test',
        }),
      ),
    ).toThrow('TEST_DATABASE_URL must target');
  });

  it('rejects connection options and does not expose credentials in errors', () => {
    let errorMessage = '';
    expect(() =>
      resolveIntegrationTarget(
        localEnvironment({
          TEST_DATABASE_URL: 'postgresql://erp_app:integration-app-secret@127.0.0.1:5433/newerp_test?host=127.0.0.1',
        }),
      ),
    ).toThrow('no connection options');
    try {
      resolveIntegrationTarget(
        localEnvironment({
          TEST_DATABASE_URL: 'postgresql://erp_app:integration-app-secret@127.0.0.1:5433/newerp_test?host=127.0.0.1',
        }),
      );
    } catch (error) {
      errorMessage = error instanceof Error ? error.message : String(error);
    }
    expect(errorMessage).not.toContain('integration-app-secret');
  });

  it('rejects generic PG variables, development endpoints, and shared credentials', () => {
    expect(() => resolveIntegrationTarget(localEnvironment({ PGHOST: '127.0.0.1' }))).toThrow('PGHOST is not accepted');
    expect(() =>
      resolveIntegrationTarget(
        localEnvironment({
          DATABASE_URL: 'postgresql://erp_app:development-secret@127.0.0.1:5433/newerp',
        }),
      ),
    ).toThrow('points to the local integration endpoint');
    expect(() =>
      resolveIntegrationTarget(
        localEnvironment({
          DATABASE_URL: 'postgresql://erp_app:integration-app-secret@127.0.0.1:5432/newerp',
        }),
      ),
    ).toThrow('must not be shared');
    expect(() =>
      resolveIntegrationTarget(
        localEnvironment({
          INTEGRATION_ADMIN_DATABASE_URL: 'postgresql://postgres:integration-app-secret@127.0.0.1:5433/newerp_test',
        }),
      ),
    ).toThrow('credentials must be separate');
  });

  it('rejects integration credentials reused as development container credentials', () => {
    expect(() => resolveIntegrationTarget(localEnvironment({ POSTGRES_PASSWORD: 'platform-secret' }))).toThrow(
      'must not be shared',
    );
  });

  it('rejects a mismatched pinned cluster identifier, PostgreSQL version, or database identity', () => {
    const target = resolveIntegrationTarget(localEnvironment());
    const expected = {
      database: 'newerp_test',
      role: 'postgres',
      serverVersionNumber: 180000,
      serverAddress: '172.20.0.2',
      serverPort: 5432,
      systemIdentifier: '7715015530864635947',
    };

    expect(() => assertIntegrationClusterInfo(target, expected)).not.toThrow();
    expect(() =>
      assertIntegrationClusterInfo(target, { ...expected, systemIdentifier: '7420012345678901235' }),
    ).toThrow('pinned PostgreSQL 18 target');
    expect(() => assertIntegrationClusterInfo(target, { ...expected, serverVersionNumber: 170000 })).toThrow(
      'pinned PostgreSQL 18 target',
    );
    expect(() => assertIntegrationClusterInfo(target, { ...expected, database: 'newerp' })).toThrow(
      'pinned PostgreSQL 18 target',
    );
  });

  it('requires runtime role connections to match the verified cluster identity', () => {
    const target = resolveIntegrationTarget(localEnvironment());
    const cluster = { serverAddress: '172.20.0.2', serverPort: 5432 };
    const appConnection = {
      database: 'newerp_test',
      role: 'erp_app',
      ...cluster,
    };
    const migrationConnection = {
      database: 'newerp_test',
      role: 'erp',
      ...cluster,
    };

    expect(() => assertIntegrationRoleInfo(target, 'erp_app', cluster, appConnection)).not.toThrow();
    expect(() => assertIntegrationRoleInfo(target, 'erp', cluster, migrationConnection)).not.toThrow();
    expect(() =>
      assertIntegrationRoleInfo(target, 'erp_app', cluster, { ...appConnection, serverAddress: '172.20.0.3' }),
    ).toThrow('verified integration PostgreSQL cluster');
  });
});
