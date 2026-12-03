import { describe, expect, it } from 'vitest';
import type { Client } from 'pg';

import {
  assertPlatformExecutorTablePrivileges,
  runPlatformSecurityBootstrap,
  verifyPlatformSecurity,
} from '../../src/infrastructure/database/platform-security.js';

describe('platform security bootstrap transaction', () => {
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
