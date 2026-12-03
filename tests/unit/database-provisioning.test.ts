import { describe, expect, it } from 'vitest';

import {
  executeProvisioningSequence,
  ensureProvisioningRoles,
  provisioningConfigFromEnv,
  type ProvisioningQueryable,
} from '../../src/infrastructure/database/provision.js';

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
    ).toThrow('same explicit PostgreSQL host');
  });

  it('rejects different hosts and unsupported connection options before provisioning starts', () => {
    expect(() =>
      provisioningConfigFromEnv(
        validEnvironment({
          DB_MIGRATION_DATABASE_URL: 'postgresql://erp:migration-secret@migration.db.example:5432/newerp',
        }),
      ),
    ).toThrow('same explicit PostgreSQL host');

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
