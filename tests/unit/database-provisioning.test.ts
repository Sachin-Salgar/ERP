import { fileURLToPath } from 'node:url';

import { describe, expect, it, vi } from 'vitest';

import {
  executeProvisioningFromEnvironment,
  executeProvisioningSequence,
  ensureProvisioningRoles,
  provisioningConfigFromEnv,
  type ProvisioningQueryable,
} from '../../src/infrastructure/database/provision.js';

const databaseUrlNames = [
  'DB_PROVISIONING_DATABASE_URL',
  'DB_MIGRATION_DATABASE_URL',
  'DATABASE_URL',
  'PLATFORM_DATABASE_URL',
] as const;

type DatabaseUrlName = (typeof databaseUrlNames)[number];

function validEnvironment(overrides: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
  return {
    DB_PROVISIONING_DATABASE_URL: 'postgresql://postgres:operator-secret@127.0.0.1:5432/newerp',
    DB_MIGRATION_DATABASE_URL: 'postgresql://erp:migration-secret@127.0.0.1:5432/newerp',
    DATABASE_URL: 'postgresql://erp_app:runtime-secret@127.0.0.1:5432/newerp',
    PLATFORM_DATABASE_URL: 'postgresql://erp_platform_executor:platform-secret@127.0.0.1:5432/newerp',
    DATABASE_SSL_MODE: 'disable',
    ...overrides,
  } as NodeJS.ProcessEnv;
}

function validCiE2eEnvironment(overrides: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
  return {
    CI: 'true',
    DB_PROVISIONING_PROFILE: 'ci-e2e',
    DB_PROVISIONING_DATABASE_URL: 'postgresql://postgres:operator-secret@127.0.0.1:5432/newerp_test',
    DB_MIGRATION_DATABASE_URL: 'postgresql://erp:migration-secret@127.0.0.1:5432/newerp_test',
    DATABASE_URL: 'postgresql://erp_app:runtime-secret@127.0.0.1:5432/newerp_test',
    PLATFORM_DATABASE_URL: 'postgresql://erp_platform_executor:platform-secret@127.0.0.1:5432/newerp_test',
    DATABASE_SSL_MODE: 'disable',
    ...overrides,
  } as NodeJS.ProcessEnv;
}

function changeUrl(env: NodeJS.ProcessEnv, name: DatabaseUrlName, update: (url: URL) => void): void {
  const value = env[name];
  if (!value) throw new Error(`${name} fixture is missing.`);
  const url = new URL(value);
  update(url);
  env[name] = url.toString();
}

const profileEnvironments = [
  { name: 'development', create: validEnvironment },
  { name: 'ci-e2e', create: validCiE2eEnvironment },
] as const;

describe('fresh database provisioning configuration', () => {
  it('preflights the operator endpoint before role changes, then verifies roles before migrations', async () => {
    const steps: string[] = [];
    const operations = {
      preflight: async () => void steps.push('preflight'),
      establishRoles: async () => void steps.push('establishRoles'),
      verifyRoleConnections: async () => void steps.push('verifyRoleConnections'),
      migrate: async () => void steps.push('migrate'),
      securityBootstrap: async () => void steps.push('securityBootstrap'),
      verifyRuntimeConnections: async () => void steps.push('verifyRuntimeConnections'),
      seedPlatformAdmin: async () => void steps.push('seedPlatformAdmin'),
      finalVerification: async () => void steps.push('finalVerification'),
    };

    await executeProvisioningSequence(operations);

    expect(steps).toEqual([
      'preflight',
      'establishRoles',
      'verifyRoleConnections',
      'migrate',
      'securityBootstrap',
      'verifyRuntimeConnections',
      'seedPlatformAdmin',
      'finalVerification',
    ]);
  });

  it('stops before migrations when fresh-install preflight fails', async () => {
    const steps: string[] = [];
    const operations = {
      preflight: async () => {
        steps.push('preflight');
        throw new Error('preflight failed');
      },
      establishRoles: async () => void steps.push('establishRoles'),
      verifyRoleConnections: async () => void steps.push('verifyRoleConnections'),
      migrate: async () => void steps.push('migrate'),
      securityBootstrap: async () => void steps.push('securityBootstrap'),
      verifyRuntimeConnections: async () => void steps.push('verifyRuntimeConnections'),
      seedPlatformAdmin: async () => void steps.push('seedPlatformAdmin'),
      finalVerification: async () => void steps.push('finalVerification'),
    };

    await expect(executeProvisioningSequence(operations)).rejects.toThrow('preflight failed');
    expect(steps).toEqual(['preflight']);
  });

  it('requires explicit provisioning, migration, runtime, and platform credentials', () => {
    const env = validEnvironment();
    delete env.PLATFORM_DATABASE_URL;

    expect(() => provisioningConfigFromEnv(env)).toThrow('PLATFORM_DATABASE_URL is required');
  });

  it('requires each URL to use its dedicated role and target the same explicit endpoint', () => {
    expect(() =>
      provisioningConfigFromEnv(
        validEnvironment({
          DATABASE_URL: 'postgresql://erp:runtime-secret@127.0.0.1:5432/newerp',
        }),
      ),
    ).toThrow('DATABASE_URL must use the dedicated erp_app role');

    expect(() =>
      provisioningConfigFromEnv(
        validEnvironment({
          PLATFORM_DATABASE_URL: 'postgresql://erp_platform_executor:platform-secret@127.0.0.1:5432/different_database',
        }),
      ),
    ).toThrow('PLATFORM_DATABASE_URL must target 127.0.0.1:5432/newerp');
  });

  it('rejects different hosts and unsupported connection options before provisioning starts', () => {
    expect(() =>
      provisioningConfigFromEnv(
        validEnvironment({
          DB_MIGRATION_DATABASE_URL: 'postgresql://erp:migration-secret@migration.db.example:5432/newerp',
        }),
      ),
    ).toThrow('DB_MIGRATION_DATABASE_URL must target 127.0.0.1:5432/newerp');

    let message = '';
    try {
      provisioningConfigFromEnv(
        validEnvironment({
          DB_PROVISIONING_DATABASE_URL:
            'postgresql://postgres:operator-secret@127.0.0.1:5432/newerp?host=attacker.example',
        }),
      );
    } catch (error) {
      message = error instanceof Error ? error.message : String(error);
    }
    expect(message).toContain('no connection options');
    expect(message).not.toContain('operator-secret');
    expect(message).not.toContain('postgresql://');
  });

  it('does not allow the application credential to reuse the provisioning password', () => {
    expect(() =>
      provisioningConfigFromEnv(
        validEnvironment({
          DATABASE_URL: 'postgresql://erp_app:operator-secret@127.0.0.1:5432/newerp',
        }),
      ),
    ).toThrow('credentials must be separate');
  });

  it('requires all four database role credentials to be distinct', () => {
    expect(() =>
      provisioningConfigFromEnv(
        validEnvironment({
          DB_MIGRATION_DATABASE_URL: 'postgresql://erp:runtime-secret@127.0.0.1:5432/newerp',
        }),
      ),
    ).toThrow('Provisioning, migration, runtime, and platform credentials must be separate');
  });

  it('accepts the local development profile by default', () => {
    const config = provisioningConfigFromEnv(validEnvironment());

    expect(new URL(config.provisioningUrl).host).toBe('127.0.0.1:5432');
    expect(new URL(config.provisioningUrl).pathname).toBe('/newerp');
  });

  it('accepts the CI Browser E2E profile only with CI and the explicit profile', () => {
    const config = provisioningConfigFromEnv(validCiE2eEnvironment());

    expect(new URL(config.provisioningUrl).host).toBe('127.0.0.1:5432');
    expect(new URL(config.provisioningUrl).pathname).toBe('/newerp_test');
  });

  it.each([
    ['CI without a profile', { CI: 'true' }],
    ['a profile without CI', { DB_PROVISIONING_PROFILE: 'ci-e2e' }],
    ['a false CI flag', { CI: 'false' }],
    ['a noncanonical CI flag', { CI: 'TRUE', DB_PROVISIONING_PROFILE: 'ci-e2e' }],
    ['an unsupported profile', { DB_PROVISIONING_PROFILE: 'development' }],
    ['CI=true with an unsupported profile', { CI: 'true', DB_PROVISIONING_PROFILE: 'development' }],
    ['CI=false with the E2E profile', { CI: 'false', DB_PROVISIONING_PROFILE: 'ci-e2e' }],
    ['CI unset with an unsupported profile', { DB_PROVISIONING_PROFILE: 'unsupported' }],
    ['an empty CI value with the E2E profile', { CI: '', DB_PROVISIONING_PROFILE: 'ci-e2e' }],
    ['an empty profile with CI unset', { DB_PROVISIONING_PROFILE: '' }],
    ['CI=true with an empty profile', { CI: 'true', DB_PROVISIONING_PROFILE: '' }],
  ])('rejects %s', (_description, overrides) => {
    expect(() => provisioningConfigFromEnv(validEnvironment(overrides))).toThrow(
      'Database provisioning requires an unset CI/profile for development',
    );
  });

  it('rejects URLs belonging to the other provisioning profile', () => {
    expect(() =>
      provisioningConfigFromEnv(validEnvironment({ CI: 'true', DB_PROVISIONING_PROFILE: 'ci-e2e' })),
    ).toThrow('must target 127.0.0.1:5432/newerp_test');
    expect(() =>
      provisioningConfigFromEnv(validCiE2eEnvironment({ CI: undefined, DB_PROVISIONING_PROFILE: undefined })),
    ).toThrow('must target 127.0.0.1:5432/newerp');
  });

  for (const { name: profile, create } of profileEnvironments) {
    const invalidTargets = [
      ['localhost hostname', (url: URL) => (url.hostname = 'localhost')],
      ['127.1 IPv4 shorthand', (url: URL) => (url.hostname = '127.1')],
      ['integer IPv4 hostname', (url: URL) => (url.hostname = '2130706433')],
      ['IPv6 loopback hostname', (url: URL) => (url.hostname = '[::1]')],
      ['wrong port', (url: URL) => (url.port = '5433')],
      [
        'wrong database',
        (url: URL) => {
          url.pathname = profile === 'development' ? '/newerp_test' : '/newerp';
        },
      ],
    ] as const;

    for (const urlName of databaseUrlNames) {
      for (const [description, update] of invalidTargets) {
        it(`rejects ${description} in ${urlName} for ${profile}`, () => {
          const env = create();
          changeUrl(env, urlName, update);
          expect(() => provisioningConfigFromEnv(env)).toThrow(`${urlName} must target`);
        });
      }

      it(`requires the expected username in ${urlName} for ${profile}`, () => {
        const env = create();
        changeUrl(env, urlName, (url) => {
          url.username = 'unexpected_role';
        });
        const expectedRole = {
          DB_PROVISIONING_DATABASE_URL: 'postgres',
          DB_MIGRATION_DATABASE_URL: 'erp',
          DATABASE_URL: 'erp_app',
          PLATFORM_DATABASE_URL: 'erp_platform_executor',
        }[urlName];
        expect(() => provisioningConfigFromEnv(env)).toThrow(`${urlName} must use the dedicated ${expectedRole} role`);
      });

      it(`requires ${urlName} and a nonempty password for ${profile}`, () => {
        const missing = create();
        delete missing[urlName];
        expect(() => provisioningConfigFromEnv(missing)).toThrow(`${urlName} is required`);

        const emptyPassword = create();
        changeUrl(emptyPassword, urlName, (url) => {
          url.password = '';
        });
        expect(() => provisioningConfigFromEnv(emptyPassword)).toThrow(`${urlName} must be a PostgreSQL URL`);
      });
    }

    const passwordPairs = [
      ['DB_PROVISIONING_DATABASE_URL', 'DB_MIGRATION_DATABASE_URL'],
      ['DB_PROVISIONING_DATABASE_URL', 'DATABASE_URL'],
      ['DB_PROVISIONING_DATABASE_URL', 'PLATFORM_DATABASE_URL'],
      ['DB_MIGRATION_DATABASE_URL', 'DATABASE_URL'],
      ['DB_MIGRATION_DATABASE_URL', 'PLATFORM_DATABASE_URL'],
      ['DATABASE_URL', 'PLATFORM_DATABASE_URL'],
    ] as const;

    for (const [firstName, secondName] of passwordPairs) {
      it(`rejects duplicate ${firstName}/${secondName} passwords for ${profile}`, () => {
        const env = create();
        const firstValue = env[firstName];
        if (!firstValue) throw new Error(`${firstName} fixture is missing.`);
        const firstPassword = new URL(firstValue).password;
        changeUrl(env, secondName, (url) => {
          url.password = firstPassword;
        });
        expect(() => provisioningConfigFromEnv(env)).toThrow('credentials must be separate');
      });
    }
  }

  it.each([
    ['username', 'postgres%ZZ:synthetic-user-password'],
    ['password', 'postgres:synthetic%ZZ-password'],
  ])('rejects malformed percent escapes in URL %s without disclosure', (_credential, credentials) => {
    const url = `postgresql://${credentials}@127.0.0.1:5432/newerp`;
    let message = '';
    try {
      provisioningConfigFromEnv(validEnvironment({ DB_PROVISIONING_DATABASE_URL: url }));
    } catch (error) {
      message = error instanceof Error ? error.message : String(error);
    }

    expect(message).toContain('must be a PostgreSQL URL');
    expect(message).not.toContain(credentials);
    expect(message).not.toContain('synthetic');
    expect(message).not.toContain('postgresql://');
  });

  it('rejects differently encoded passwords that decode to the same credential without disclosure', () => {
    const encodedPasswordUrl = 'postgresql://postgres:synthetic%2Dshared-password@127.0.0.1:5432/newerp';
    const plainPasswordUrl = 'postgresql://erp:synthetic-shared-password@127.0.0.1:5432/newerp';
    expect(new URL(encodedPasswordUrl).password).not.toBe(new URL(plainPasswordUrl).password);
    expect(decodeURIComponent(new URL(encodedPasswordUrl).password)).toBe(
      decodeURIComponent(new URL(plainPasswordUrl).password),
    );

    let message = '';
    try {
      provisioningConfigFromEnv(
        validEnvironment({
          DB_PROVISIONING_DATABASE_URL: encodedPasswordUrl,
          DB_MIGRATION_DATABASE_URL: plainPasswordUrl,
        }),
      );
    } catch (error) {
      message = error instanceof Error ? error.message : String(error);
    }

    expect(message).toContain('credentials must be separate');
    expect(message).not.toContain('synthetic-shared-password');
    expect(message).not.toContain('synthetic%2Dshared-password');
    expect(message).not.toContain('postgresql://');
  });

  it('rejects invalid targets and URL options without exposing credentials', () => {
    expect(() =>
      provisioningConfigFromEnv(
        validEnvironment({
          DB_PROVISIONING_DATABASE_URL: 'postgresql://postgres:operator-secret@127.0.0.1:5433/newerp_test',
        }),
      ),
    ).toThrow('DB_PROVISIONING_DATABASE_URL must target 127.0.0.1:5432/newerp');

    let message = '';
    try {
      provisioningConfigFromEnv(
        validEnvironment({
          DB_PROVISIONING_DATABASE_URL:
            'postgresql://postgres:operator-secret@127.0.0.1:5432/newerp?host=attacker.example',
        }),
      );
    } catch (error) {
      message = error instanceof Error ? error.message : String(error);
    }
    expect(message).toContain('no connection options');
    expect(message).not.toContain('operator-secret');
    expect(message).not.toContain('postgresql://');
  });

  it('does not construct or invoke database operations when target validation fails', async () => {
    const env = validEnvironment({
      DB_PROVISIONING_DATABASE_URL: 'postgresql://postgres:operator-secret@127.0.0.1:5433/newerp_test',
    });
    const createOperations = vi.fn(() => {
      throw new Error('Database operations must not be constructed.');
    });

    await expect(executeProvisioningFromEnvironment(env, createOperations)).rejects.toThrow(
      'DB_PROVISIONING_DATABASE_URL must target 127.0.0.1:5432/newerp',
    );
    expect(createOperations).not.toHaveBeenCalled();
  });

  it('redacts encoded credentials from runtime provisioning errors', async () => {
    const encodedPassword = 'synthetic%40runtime%2Bcredential';
    const decodedPassword = 'synthetic@runtime+credential';
    const provisioningUrl = `postgresql://postgres:${encodedPassword}@127.0.0.1:5432/newerp_test`;
    const connect = vi.fn(async () => {
      throw new Error(
        `Synthetic connection failure for ${provisioningUrl}; encoded=${encodedPassword}; password=${decodedPassword}`,
      );
    });
    class MockClient {
      connect(): Promise<void> {
        return connect();
      }

      end(): Promise<void> {
        return Promise.resolve();
      }
    }

    const previousArgv = process.argv[1];
    const previousExitCode = process.exitCode;
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    try {
      vi.resetModules();
      vi.doMock('pg', () => ({ Client: MockClient }));
      vi.doMock('../../src/config/environment.js', () => ({ loadLocalEnvironment: vi.fn() }));
      vi.stubEnv('CI', 'true');
      vi.stubEnv('DB_PROVISIONING_PROFILE', 'ci-e2e');
      vi.stubEnv('DB_PROVISIONING_DATABASE_URL', provisioningUrl);
      vi.stubEnv(
        'DB_MIGRATION_DATABASE_URL',
        'postgresql://erp:synthetic-migration-password@127.0.0.1:5432/newerp_test',
      );
      vi.stubEnv('DATABASE_URL', 'postgresql://erp_app:synthetic-runtime-password@127.0.0.1:5432/newerp_test');
      vi.stubEnv(
        'PLATFORM_DATABASE_URL',
        'postgresql://erp_platform_executor:synthetic-platform-password@127.0.0.1:5432/newerp_test',
      );
      vi.stubEnv('DATABASE_SSL_MODE', 'disable');
      process.argv[1] = fileURLToPath(new URL('../../src/infrastructure/database/provision.ts', import.meta.url));

      await import('../../src/infrastructure/database/provision.js');
      await new Promise<void>((resolve) => setImmediate(resolve));

      const loggedError = errorSpy.mock.calls.flat().join(' ');
      expect(connect).toHaveBeenCalledOnce();
      expect(loggedError).toContain('Database provisioning failed');
      expect(loggedError).not.toContain(encodedPassword);
      expect(loggedError).not.toContain(decodedPassword);
      expect(loggedError).not.toContain(provisioningUrl);
    } finally {
      if (previousArgv === undefined) delete process.argv[1];
      else process.argv[1] = previousArgv;
      process.exitCode = previousExitCode;
      errorSpy.mockRestore();
      logSpy.mockRestore();
      vi.unstubAllEnvs();
      vi.doUnmock('pg');
      vi.doUnmock('../../src/config/environment.js');
      vi.resetModules();
    }
  });

  it('creates or normalizes all roles before granting migration privileges', async () => {
    const calls: Array<{ sql: string; values?: unknown[] }> = [];
    const client = {
      query: async (sql: string, values?: unknown[]) => {
        calls.push({ sql, values });
        if (sql.startsWith('SELECT rolname')) return { rows: [] };
        if (sql.startsWith('SELECT quote_literal')) {
          const password = String(values?.[0] ?? '');
          return { rows: [{ value: `'${password.replaceAll("'", "''")}'` }] };
        }
        if (sql.includes('current_database()')) return { rows: [{ database: 'newerp' }] };
        return { rows: [] };
      },
    } as unknown as ProvisioningQueryable;

    await ensureProvisioningRoles(client, provisioningConfigFromEnv(validEnvironment()));

    const roleStatements = calls.map(({ sql }) => sql).filter((sql) => sql.startsWith('CREATE ROLE'));
    expect(roleStatements.map((sql) => sql.split(' ')[2])).toEqual(['erp', 'erp_app', 'erp_platform_executor']);

    const appRole = roleStatements.find((sql) => sql.startsWith('CREATE ROLE erp_app'));
    const executorRole = roleStatements.find((sql) => sql.startsWith('CREATE ROLE erp_platform_executor'));
    expect(appRole).toContain('LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS');
    expect(appRole).toContain("'runtime-secret'");
    expect(appRole).not.toMatch(/(?:^|\s)CREATEDB(?:\s|$)/);
    expect(appRole).not.toMatch(/(?:^|\s)CREATEROLE(?:\s|$)/);
    expect(executorRole).toContain("'platform-secret'");

    const databaseLookup = calls.findIndex(({ sql }) => sql.includes('current_database()'));
    const firstGrant = calls.findIndex(({ sql }) => sql.startsWith('GRANT'));
    expect(databaseLookup).toBeGreaterThan(-1);
    expect(firstGrant).toBeGreaterThan(databaseLookup);
  });

  it('updates existing role passwords without elevating the runtime or executor roles', async () => {
    const statements: string[] = [];
    const client = {
      query: async (sql: string, values?: unknown[]) => {
        statements.push(sql);
        if (sql.startsWith('SELECT rolname')) return { rows: [{ rolname: String(values?.[0]) }] };
        if (sql.startsWith('SELECT quote_literal')) {
          return { rows: [{ value: `'${String(values?.[0])}'` }] };
        }
        if (sql.includes('current_database()')) return { rows: [{ database: 'newerp' }] };
        return { rows: [] };
      },
    } as unknown as ProvisioningQueryable;

    await ensureProvisioningRoles(client, provisioningConfigFromEnv(validEnvironment()));

    expect(statements.filter((sql) => sql.startsWith('ALTER ROLE'))).toHaveLength(3);
    expect(statements.find((sql) => sql.startsWith('ALTER ROLE erp_app'))).toContain(
      'LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS',
    );
    expect(statements.find((sql) => sql.startsWith('ALTER ROLE erp_platform_executor'))).toContain(
      'LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS',
    );
  });

  it('rolls back role setup when a later grant fails', async () => {
    const statements: string[] = [];
    const client = {
      query: async (sql: string, values?: unknown[]) => {
        statements.push(sql);
        if (sql.startsWith('SELECT rolname')) return { rows: [] };
        if (sql.startsWith('SELECT quote_literal')) {
          return { rows: [{ value: `'${String(values?.[0] ?? '')}'` }] };
        }
        if (sql.includes('current_database()')) return { rows: [{ database: 'newerp' }] };
        if (sql.startsWith('GRANT CONNECT')) throw new Error('grant failed');
        return { rows: [] };
      },
    } as unknown as ProvisioningQueryable;

    await expect(ensureProvisioningRoles(client, provisioningConfigFromEnv(validEnvironment()))).rejects.toThrow(
      'grant failed',
    );
    expect(statements[0]).toBe('BEGIN');
    expect(statements).toContain('ROLLBACK');
    expect(statements).not.toContain('COMMIT');
  });
});
