import { describe, expect, it } from 'vitest';
import type { Client } from 'pg';

import {
  assertDedicatedRolePrivileges,
  assertPlatformExecutorTablePrivileges,
  runPlatformSecurityBootstrap,
  verifyPlatformSecurity,
  type PlatformSecurityTestRoleNames,
} from '../../src/infrastructure/database/platform-security.js';

describe('platform security bootstrap transaction', () => {
  const testRoleNames: PlatformSecurityTestRoleNames = {
    migration: 'erp_test_migration_0123456789abcdef',
    application: 'erp_test_app_0123456789abcdef',
    platformExecutor: 'erp_test_executor_0123456789abcdef',
    procedureOwner: 'erp_test_owner_0123456789abcdef',
  };

  function createClient(statements: string[]) {
    return {
      query: async (sql: string) => {
        statements.push(sql);
        return { rows: [], rowCount: 0 };
      },
    };
  }

  it('commits after SQL and verification succeed', async () => {
    const statements: string[] = [];
    const client = createClient(statements);

    await runPlatformSecurityBootstrap(client as unknown as Client, undefined, async () => undefined);

    expect(statements).toEqual(['BEGIN', expect.stringContaining('CREATE OR REPLACE FUNCTION'), 'COMMIT']);
  });

  it('rolls back when verification fails', async () => {
    const statements: string[] = [];
    const client = createClient(statements);

    await expect(
      runPlatformSecurityBootstrap(
        client as unknown as Client,
        undefined,
        async () => {
          throw new Error('intentional verification failure');
        },
      ),
    ).rejects.toThrow('intentional verification failure');
    expect(statements).toEqual(['BEGIN', expect.stringContaining('CREATE OR REPLACE FUNCTION'), 'ROLLBACK']);
  });

  it('rolls back when bootstrap SQL fails', async () => {
    const statements: string[] = [];
    const client = {
      query: async (sql: string) => {
        statements.push(sql);
        if (sql !== 'BEGIN' && sql !== 'ROLLBACK') {
          throw new Error('intentional bootstrap failure');
        }
        return { rows: [], rowCount: 0 };
      },
    };

    await expect(runPlatformSecurityBootstrap(client as unknown as Client)).rejects.toThrow('intentional bootstrap failure');
    expect(statements).toEqual(['BEGIN', expect.stringContaining('CREATE OR REPLACE FUNCTION'), 'ROLLBACK']);
  });

  it('maps the bootstrap SQL to unique test roles without changing its production defaults', async () => {
    const statements: string[] = [];
    const client = createClient(statements);
    let verificationOptions: { requireErp?: boolean; testRoleNames?: PlatformSecurityTestRoleNames } | undefined;

    await runPlatformSecurityBootstrap(
      client as unknown as Client,
      { requireErp: true, testRoleNames },
      async (_database, options) => {
        verificationOptions = options;
      },
    );

    const sql = statements[1];
    expect(sql).toContain(`ALTER ROLE ${testRoleNames.application}`);
    expect(sql).toContain(`TO ${testRoleNames.platformExecutor}`);
    expect(sql).toContain(`TO ${testRoleNames.procedureOwner}`);
    expect(sql).not.toContain('ALTER ROLE erp_app');
    expect(sql).not.toContain('TO erp_platform_executor');
    expect(sql).not.toContain('TO erp_procedure_owner');
    expect(verificationOptions).toMatchObject({ requireErp: true, testRoleNames });
  });

  it('rejects unsafe or duplicate test role names before starting a transaction', async () => {
    const statements: string[] = [];
    const client = createClient(statements);

    await expect(
      runPlatformSecurityBootstrap(client as unknown as Client, {
        testRoleNames: { ...testRoleNames, application: 'erp_test_app"; DROP ROLE postgres; --' },
      }),
    ).rejects.toThrow('unique erp_test_* PostgreSQL identifiers');
    await expect(
      runPlatformSecurityBootstrap(client as unknown as Client, {
        testRoleNames: { ...testRoleNames, application: testRoleNames.migration },
      }),
    ).rejects.toThrow('unique erp_test_* PostgreSQL identifiers');

    expect(statements).toEqual([]);
  });

  it('grants procedure-owner schema CREATE only during lifecycle procedure installation', async () => {
    const steps: string[] = [];
    let bootstrapSql = '';
    const client = {
      query: async (sql: string) => {
        if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') {
          steps.push(sql);
        } else {
          bootstrapSql = sql;
          steps.push('BOOTSTRAP_SQL');
        }
        return { rows: [], rowCount: 0 };
      },
    };

    await runPlatformSecurityBootstrap(client as unknown as Client, undefined, async () => {
      steps.push('VERIFY');
    });

    const grantCreate = bootstrapSql.indexOf('GRANT CREATE ON SCHEMA public TO erp_procedure_owner;');
    const setOwnerRole = bootstrapSql.indexOf('SET LOCAL ROLE erp_procedure_owner;');
    const updateFunction = bootstrapSql.indexOf('CREATE OR REPLACE FUNCTION public.platform_update_tenant_status');
    const deleteFunction = bootstrapSql.indexOf('CREATE OR REPLACE FUNCTION public.platform_delete_tenant');
    const resetRole = bootstrapSql.indexOf('RESET ROLE;');
    const revokeCreate = bootstrapSql.indexOf('REVOKE CREATE ON SCHEMA public FROM erp_procedure_owner;');

    expect(grantCreate).toBeGreaterThanOrEqual(0);
    expect(grantCreate).toBeLessThan(setOwnerRole);
    expect(setOwnerRole).toBeLessThan(updateFunction);
    expect(setOwnerRole).toBeLessThan(deleteFunction);
    expect(updateFunction).toBeLessThan(resetRole);
    expect(deleteFunction).toBeLessThan(resetRole);
    expect(resetRole).toBeLessThan(revokeCreate);
    expect(steps).toEqual(['BEGIN', 'BOOTSTRAP_SQL', 'VERIFY', 'COMMIT']);
  });

  it('accepts no retained schema CREATE privilege for any dedicated role', () => {
    const privileges = {
      database_connect: true,
      app_database_connect: true,
      executor_database_connect: true,
      owner_database_connect: true,
      app_usage: true,
      executor_usage: true,
      owner_usage: true,
      app_create: false,
      executor_create: false,
      owner_create: false,
      owner_sequence_access: false,
      app_relation_ownership: false,
      app_function_ownership: false,
    };

    expect(() => assertDedicatedRolePrivileges(privileges)).not.toThrow();
    expect(() => assertDedicatedRolePrivileges({ ...privileges, owner_create: true })).toThrow(
      'privileges are too broad',
    );
  });

  it('rejects an application role with elevated PostgreSQL privileges', async () => {
    const roles = [
      {
        rolname: 'erp',
        rolcanlogin: true,
        rolsuper: false,
        rolcreatedb: false,
        rolcreaterole: true,
        rolreplication: false,
        rolbypassrls: false,
      },
      {
        rolname: 'erp_app',
        rolcanlogin: true,
        rolsuper: true,
        rolcreatedb: false,
        rolcreaterole: false,
        rolreplication: false,
        rolbypassrls: false,
      },
      {
        rolname: 'erp_platform_executor',
        rolcanlogin: true,
        rolsuper: false,
        rolcreatedb: false,
        rolcreaterole: false,
        rolreplication: false,
        rolbypassrls: false,
      },
      {
        rolname: 'erp_procedure_owner',
        rolcanlogin: false,
        rolsuper: false,
        rolcreatedb: false,
        rolcreaterole: false,
        rolreplication: false,
        rolbypassrls: false,
      },
    ];
    const database = {
      query: async () => ({ rows: roles }),
    };

    await expect(verifyPlatformSecurity(database as unknown as Client, { requireErp: true })).rejects.toThrow(
      'erp_app role attributes are not hardened.',
    );
  });

  it('rejects a platform executor with superuser or BYPASSRLS attributes', async () => {
    const executorRole = {
      rolname: 'erp_platform_executor',
      rolcanlogin: true,
      rolsuper: true,
      rolcreatedb: false,
      rolcreaterole: false,
      rolreplication: false,
      rolbypassrls: false,
    };
    const roles = [
      {
        rolname: 'erp',
        rolcanlogin: true,
        rolsuper: false,
        rolcreatedb: false,
        rolcreaterole: true,
        rolreplication: false,
        rolbypassrls: false,
      },
      {
        rolname: 'erp_app',
        rolcanlogin: true,
        rolsuper: false,
        rolcreatedb: false,
        rolcreaterole: false,
        rolreplication: false,
        rolbypassrls: false,
      },
      executorRole,
      {
        rolname: 'erp_procedure_owner',
        rolcanlogin: false,
        rolsuper: false,
        rolcreatedb: false,
        rolcreaterole: false,
        rolreplication: false,
        rolbypassrls: false,
      },
    ];
    const database = {
      query: async () => ({ rows: roles }),
    };

    await expect(verifyPlatformSecurity(database as unknown as Client, { requireErp: true })).rejects.toThrow(
      'erp_platform_executor role attributes are not hardened.',
    );

    executorRole.rolsuper = false;
    executorRole.rolbypassrls = true;
    await expect(verifyPlatformSecurity(database as unknown as Client, { requireErp: true })).rejects.toThrow(
      'erp_platform_executor role attributes are not hardened.',
    );
  });

  it('accepts only the exact platform executor table privilege allowlist', () => {
    const crudTables = [
      'audit_events',
      'identities',
      'modules',
      'platform_membership_roles',
      'platform_memberships',
      'platform_permissions',
      'platform_role_permissions',
      'platform_roles',
      'platform_security_policy',
      'tenant_modules',
      'tenants',
    ];
    const allowed = [
      ...crudTables.flatMap((table_name) =>
        ['DELETE', 'INSERT', 'SELECT', 'UPDATE'].map((privilege_type) => ({ table_name, privilege_type })),
      ),
      { table_name: 'auth_login_identifiers', privilege_type: 'SELECT' },
      { table_name: 'platform_refresh_token_history', privilege_type: 'INSERT' },
      { table_name: 'platform_refresh_token_history', privilege_type: 'SELECT' },
      { table_name: 'user_sessions', privilege_type: 'SELECT' },
    ];

    expect(() => assertPlatformExecutorTablePrivileges(allowed)).not.toThrow();
    expect(() =>
      assertPlatformExecutorTablePrivileges([
        ...allowed,
        { table_name: 'tenant_users', privilege_type: 'DELETE' },
      ]),
    ).toThrow('table privileges do not match');
  });
});
