import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Pool, type Client, type QueryResult, type QueryResultRow } from 'pg';
import { v7 as uuidV7 } from 'uuid';

import { loadLocalEnvironment } from '../../src/config/environment.js';
import { runMigrations } from '../../src/infrastructure/database/migrate.js';
import { runPlatformSecurityBootstrap } from '../../src/infrastructure/database/platform-security.js';
import { connectVerifiedIntegrationAdmin, resolveIntegrationTarget } from '../helpers/integration-target.js';
import {
  createIntegrationSecurityFixture,
  integrationRoleUrl,
  mapIntegrationSecuritySql,
  removeCanonicalLifecycleFunctionGrantsFromDisposableDatabase,
  setIntegrationTestRolePassword,
} from '../helpers/integration-security-fixture.js';
import {
  assertDisposableIntegrationDatabaseName,
  assertDisposableIntegrationRoleName,
  quotePostgresIdentifier,
  withVerifiedIntegrationAdminCleanup,
} from '../helpers/integration-cleanup.js';

loadLocalEnvironment('integration');

const target = resolveIntegrationTarget();
const fixture = createIntegrationSecurityFixture('erp_role_security');
const roleNames = Object.values(fixture.roleNames);
const erpDefaultTable = `security_default_erp_${fixture.suffix}`;
const securitySequence = `security_default_sequence_${fixture.suffix}`;
const unrelatedFunction = `security_unrelated_postgres_${fixture.suffix}`;
const canonicalRoleNames = ['erp', 'erp_app', 'erp_platform_executor', 'erp_procedure_owner'];

function mapQuery<T extends QueryResultRow = QueryResultRow>(
  queryable: Pick<Client, 'query'>,
  sql: string,
  values?: unknown[],
): Promise<QueryResult<T>> {
  return queryable.query<T>(mapIntegrationSecuritySql(sql, fixture.roleNames), values);
}

function roleUrl(canonicalRole: string): string {
  const mappedRoles: Record<string, { name: string; password: string }> = {
    erp: { name: fixture.roleNames.migration, password: fixture.passwords.migration },
    erp_app: { name: fixture.roleNames.application, password: fixture.passwords.application },
    erp_platform_executor: {
      name: fixture.roleNames.platformExecutor,
      password: fixture.passwords.platformExecutor,
    },
    erp_procedure_owner: { name: fixture.roleNames.procedureOwner, password: '' },
  };
  const role = mappedRoles[canonicalRole];
  if (!role) throw new Error('Unsupported platform security test role.');
  return integrationRoleUrl(target.testUrl, fixture.databaseName, role.name, role.password);
}

describe('PostgreSQL platform security boundary', () => {
  let admin: Pool | undefined;
  let tenantA: string;
  let tenantB: string;
  const createdRoles = new Set<string>();
  let databaseCreated = false;

  function queryAdmin<T extends QueryResultRow = QueryResultRow>(sql: string, values?: unknown[]) {
    if (!admin) throw new Error('Temporary integration database connection is not initialized.');
    return mapQuery<T>(admin, sql, values);
  }

  beforeAll(async () => {
    const verified = await connectVerifiedIntegrationAdmin(target);
    try {
      const existingCanonicalRoles = await verified.client.query<{ rolname: string }>(
        'SELECT rolname FROM pg_roles WHERE rolname = ANY($1::text[])',
        [canonicalRoleNames],
      );
      if (existingCanonicalRoles.rowCount !== canonicalRoleNames.length) {
        throw new Error('Canonical platform roles must exist before isolated role-security migrations.');
      }

      const roleDefinitions = [
        [fixture.roleNames.migration, 'LOGIN NOSUPERUSER CREATEDB CREATEROLE NOREPLICATION NOBYPASSRLS'],
        [fixture.roleNames.application, 'LOGIN NOSUPERUSER NOCREATEDB CREATEROLE NOREPLICATION NOBYPASSRLS'],
        [fixture.roleNames.platformExecutor, 'NOLOGIN NOSUPERUSER CREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS'],
        [fixture.roleNames.procedureOwner, 'LOGIN NOSUPERUSER CREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS'],
        [fixture.reverseMembershipRole, 'NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS'],
        [fixture.bootstrapMembershipRole, 'NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS'],
      ] as const;
      for (const [roleName, attributes] of roleDefinitions) {
        assertDisposableIntegrationRoleName(roleName, target);
        await verified.client.query(`CREATE ROLE ${quotePostgresIdentifier(roleName)} ${attributes}`);
        createdRoles.add(roleName);
      }
      await setIntegrationTestRolePassword(
        verified.client,
        fixture.roleNames.migration,
        fixture.passwords.migration,
      );
      await setIntegrationTestRolePassword(
        verified.client,
        fixture.roleNames.application,
        fixture.passwords.application,
      );
      await setIntegrationTestRolePassword(
        verified.client,
        fixture.roleNames.platformExecutor,
        fixture.passwords.platformExecutor,
      );
      await verified.client.query(
        `CREATE DATABASE ${quotePostgresIdentifier(fixture.databaseName)} OWNER ${quotePostgresIdentifier(fixture.roleNames.migration)}`,
      );
      databaseCreated = true;
    } finally {
      await verified.client.end();
    }

    await runMigrations(
      integrationRoleUrl(
        target.migrationUrl,
        fixture.databaseName,
        fixture.roleNames.migration,
        fixture.passwords.migration,
      ),
      'disable',
    );
    const adminUrl = integrationRoleUrl(
      target.adminUrl,
      fixture.databaseName,
      decodeURIComponent(target.adminUrl.username),
      decodeURIComponent(target.adminUrl.password),
    );
    admin = new Pool({ connectionString: adminUrl, ssl: false });
    const client = await admin.connect();
    try {
      await mapQuery(
        client,
        'GRANT erp_procedure_owner, erp_platform_executor TO erp_app WITH ADMIN OPTION',
      );
      await client.query(
        `GRANT ${quotePostgresIdentifier(fixture.reverseMembershipRole)}
         TO ${quotePostgresIdentifier(fixture.roleNames.procedureOwner)}`,
      );
      await client.query(
        `GRANT ${quotePostgresIdentifier(fixture.roleNames.migration)},
                ${quotePostgresIdentifier(fixture.roleNames.application)},
                ${quotePostgresIdentifier(fixture.roleNames.platformExecutor)},
                ${quotePostgresIdentifier(fixture.roleNames.procedureOwner)}
         TO ${quotePostgresIdentifier(fixture.bootstrapMembershipRole)}`,
      );
      await removeCanonicalLifecycleFunctionGrantsFromDisposableDatabase(client);
      await runPlatformSecurityBootstrap(client, {
        requireErp: true,
        testRoleNames: fixture.roleNames,
      });

      const fixtureTenantIds = [uuidV7(), uuidV7()];
      await client.query(
        `INSERT INTO tenants (id, name, subdomain, slug, status)
         VALUES ($1, $2, $3, $4, 'active'), ($5, $6, $7, $8, 'active')`,
        [
          fixtureTenantIds[0],
          `Postgres Security Tenant A ${fixtureTenantIds[0]}`,
          `pg-sec-a-${fixtureTenantIds[0]}`,
          `pg-sec-a-${fixtureTenantIds[0]}`,
          fixtureTenantIds[1],
          `Postgres Security Tenant B ${fixtureTenantIds[1]}`,
          `pg-sec-b-${fixtureTenantIds[1]}`,
          `pg-sec-b-${fixtureTenantIds[1]}`,
        ],
      );
      const tenants = await client.query<{ id: string }>(
        'SELECT id FROM tenants WHERE id = ANY($1::uuid[]) ORDER BY created_at',
        [fixtureTenantIds],
      );
      if (tenants.rowCount !== 2) {
        throw new Error('PostgreSQL security verification requires two existing tenants');
      }
      [tenantA, tenantB] = tenants.rows.map((row) => row.id);

      await mapQuery(client, 'GRANT SELECT, INSERT, UPDATE, DELETE ON customers TO erp_app');
      await mapQuery(client, 'ALTER FUNCTION public.platform_update_tenant_status(uuid, text) OWNER TO erp');
      await mapQuery(client, `
        CREATE OR REPLACE FUNCTION public.platform_update_tenant_status(target_tenant uuid, requested_status text)
        RETURNS void
        LANGUAGE plpgsql
        SECURITY INVOKER
        SET search_path = public
        AS $$
        BEGIN
          RAISE EXCEPTION 'intentional test drift';
        END;
        $$;
      `);
      await mapQuery(client, 'GRANT EXECUTE ON FUNCTION public.platform_update_tenant_status(uuid, text) TO erp, erp_app');
      await mapQuery(client,
        'REVOKE EXECUTE ON FUNCTION public.platform_update_tenant_status(uuid, text) FROM erp_platform_executor',
      );
      await mapQuery(client, 'GRANT erp_procedure_owner, erp_platform_executor TO erp_app WITH ADMIN OPTION');
      await client.query(
        `GRANT ${quotePostgresIdentifier(fixture.reverseMembershipRole)}
         TO ${quotePostgresIdentifier(fixture.roleNames.procedureOwner)}`,
      );
      await client.query(
        `GRANT ${quotePostgresIdentifier(fixture.roleNames.migration)},
                ${quotePostgresIdentifier(fixture.roleNames.application)},
                ${quotePostgresIdentifier(fixture.roleNames.platformExecutor)},
                ${quotePostgresIdentifier(fixture.roleNames.procedureOwner)}
         TO ${quotePostgresIdentifier(fixture.bootstrapMembershipRole)}`,
      );
      await mapQuery(client, 'ALTER DEFAULT PRIVILEGES FOR ROLE erp GRANT EXECUTE ON FUNCTIONS TO PUBLIC');
      await mapQuery(client, 'ALTER DEFAULT PRIVILEGES FOR ROLE erp GRANT SELECT ON TABLES TO erp_app');
      await mapQuery(client, 'GRANT CREATE ON SCHEMA public TO erp');
      await mapQuery(client, 'SET ROLE erp');
      try {
        await client.query(`CREATE TABLE public.${quotePostgresIdentifier(erpDefaultTable)} (id integer)`);
      } finally {
        await mapQuery(client, 'RESET ROLE');
      }
      await mapQuery(client, 'SET ROLE erp');
      try {
        await client.query(`CREATE SEQUENCE public.${quotePostgresIdentifier(securitySequence)}`);
      } finally {
        await mapQuery(client, 'RESET ROLE');
      }
      await mapQuery(client, 'REVOKE CREATE ON SCHEMA public FROM erp, erp_app');
      await client.query(
        `CREATE FUNCTION public.${quotePostgresIdentifier(unrelatedFunction)}() RETURNS integer
         LANGUAGE sql AS $$ SELECT 1 $$`,
      );
      const unrelatedBefore = await client.query<{ owner: string; acl: string[] | null }>(
        `SELECT pg_get_userbyid(p.proowner) AS owner, p.proacl AS acl
         FROM pg_proc p
         WHERE p.oid = 'public.${unrelatedFunction}()'::regprocedure`,
      );
      expect(unrelatedBefore.rows[0]?.owner).toBe('postgres');
      await mapQuery(client, 'REVOKE SELECT ON customers FROM erp_app');
      await mapQuery(client, `REVOKE SELECT ON SEQUENCE public.${securitySequence} FROM erp_app`);
      await runPlatformSecurityBootstrap(client, {
        requireErp: true,
        testRoleNames: fixture.roleNames,
      });
    } finally {
      client.release();
    }
  });

  afterAll(async () => {
    const activeAdmin = admin;
    admin = undefined;
    await activeAdmin?.end();
    if (databaseCreated || createdRoles.size > 0) {
      await withVerifiedIntegrationAdminCleanup(async (cleanup, cleanupTarget) => {
        if (databaseCreated) {
          assertDisposableIntegrationDatabaseName(fixture.databaseName, cleanupTarget);
          await cleanup.query(
            'SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()',
            [fixture.databaseName],
          );
          await cleanup.query(`DROP DATABASE ${quotePostgresIdentifier(fixture.databaseName)}`);
          databaseCreated = false;
        }
        if (createdRoles.size > 0) {
          const names = [...createdRoles];
          const memberships = await cleanup.query<{ granted_role: string; member_role: string }>(
            `SELECT granted.rolname AS granted_role, member.rolname AS member_role
               FROM pg_auth_members membership
               JOIN pg_roles granted ON granted.oid = membership.roleid
               JOIN pg_roles member ON member.oid = membership.member
              WHERE granted.rolname = ANY($1::text[])
                AND member.rolname = ANY($1::text[])`,
            [names],
          );
          for (const membership of memberships.rows) {
            await cleanup.query(
              `REVOKE ${quotePostgresIdentifier(membership.granted_role)} FROM ${quotePostgresIdentifier(membership.member_role)}`,
            );
          }
          for (const roleName of names) {
            assertDisposableIntegrationRoleName(roleName, cleanupTarget);
            await cleanup.query(`DROP ROLE ${quotePostgresIdentifier(roleName)}`);
            createdRoles.delete(roleName);
          }
        }
      });
    }
  });

  it('keeps security roles hardened and limits executor access to platform administration tables', async () => {
    const flags = await queryAdmin<{
      rolname: string;
      rolsuper: boolean;
      rolbypassrls: boolean;
      rolcreatedb: boolean;
      rolcreaterole: boolean;
      rolreplication: boolean;
    }>(
      `      SELECT rolname, rolcanlogin, rolsuper, rolbypassrls, rolcreatedb, rolcreaterole, rolreplication
       FROM pg_roles WHERE rolname = ANY($1::text[])`,
      [roleNames],
    );

    expect(flags.rows).toHaveLength(roleNames.length);
    for (const role of flags.rows.filter(
      ({ rolname }) => ![fixture.roleNames.migration, fixture.roleNames.procedureOwner].includes(rolname),
    )) {
      expect(role).toMatchObject({
        rolcanlogin: true,
        rolsuper: false,
        rolbypassrls: false,
        rolcreatedb: false,
        rolcreaterole: false,
        rolreplication: false,
      });
    }
    expect(flags.rows.find(({ rolname }) => rolname === fixture.roleNames.procedureOwner)).toMatchObject({
      rolcanlogin: false,
      rolsuper: false,
      rolbypassrls: false,
      rolcreatedb: false,
      rolcreaterole: false,
      rolreplication: false,
    });
    expect(flags.rows.find(({ rolname }) => rolname === fixture.roleNames.migration)).toMatchObject({
      rolcanlogin: true,
      rolsuper: false,
      rolcreatedb: false,
      rolcreaterole: true,
      rolbypassrls: false,
    });

    const memberships = await queryAdmin(
      `SELECT member.rolname AS member, parent.rolname AS granted_role
       FROM pg_auth_members
       JOIN pg_roles member ON member.oid = pg_auth_members.member
       JOIN pg_roles parent ON parent.oid = pg_auth_members.roleid
       WHERE member.rolname = ANY($1::text[])
         AND parent.rolname IN ('erp_platform_executor', 'erp_procedure_owner')`,
      [roleNames],
    );
    expect(memberships.rows).toEqual([]);

    const executorSchema = await queryAdmin<{ usage: boolean; create: boolean }>(
      `SELECT has_schema_privilege('erp_platform_executor', 'public', 'USAGE') AS usage,
              has_schema_privilege('erp_platform_executor', 'public', 'CREATE') AS create`,
    );
    expect(executorSchema.rows[0]).toEqual({ usage: true, create: false });

    const executorTables = await queryAdmin<{ table_name: string; privilege_type: string }>(
      `SELECT table_name, privilege_type
       FROM information_schema.role_table_grants
       WHERE grantee = 'erp_platform_executor'
       ORDER BY table_name, privilege_type`,
    );
    const executorCrudTables = [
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
    const expectedExecutorTableGrants = [
      ...executorCrudTables.flatMap((table_name) =>
        ['DELETE', 'INSERT', 'SELECT', 'UPDATE'].map((privilege_type) => ({ table_name, privilege_type })),
      ),
      { table_name: 'auth_login_identifiers', privilege_type: 'SELECT' },
      { table_name: 'platform_refresh_token_history', privilege_type: 'INSERT' },
      { table_name: 'platform_refresh_token_history', privilege_type: 'SELECT' },
      { table_name: 'user_sessions', privilege_type: 'SELECT' },
    ].sort((left, right) =>
      left.table_name.localeCompare(right.table_name) || left.privilege_type.localeCompare(right.privilege_type),
    );
    expect(executorTables.rows).toEqual(expectedExecutorTableGrants);

    const executorSequences = await queryAdmin(
      `SELECT object_name, privilege_type
       FROM information_schema.role_usage_grants
       WHERE grantee = 'erp_platform_executor'`,
    );
    expect(executorSequences.rows).toEqual([]);

    const executorSessionColumns = await queryAdmin<{
      can_update_is_active: boolean;
      can_update_refresh_hash: boolean;
      can_update_last_activity: boolean;
      can_update_revoked_at: boolean;
      can_update_termination_reason: boolean;
      can_update_updated_at: boolean;
      can_update_version: boolean;
      can_update_membership: boolean;
    }>(
      `SELECT
         has_column_privilege('erp_platform_executor', 'public.user_sessions', 'is_active', 'UPDATE') AS can_update_is_active,
         has_column_privilege('erp_platform_executor', 'public.user_sessions', 'refresh_token_hash', 'UPDATE') AS can_update_refresh_hash,
         has_column_privilege('erp_platform_executor', 'public.user_sessions', 'last_activity_at', 'UPDATE') AS can_update_last_activity,
         has_column_privilege('erp_platform_executor', 'public.user_sessions', 'revoked_at', 'UPDATE') AS can_update_revoked_at,
         has_column_privilege('erp_platform_executor', 'public.user_sessions', 'termination_reason', 'UPDATE') AS can_update_termination_reason,
         has_column_privilege('erp_platform_executor', 'public.user_sessions', 'updated_at', 'UPDATE') AS can_update_updated_at,
         has_column_privilege('erp_platform_executor', 'public.user_sessions', 'version', 'UPDATE') AS can_update_version,
         has_column_privilege('erp_platform_executor', 'public.user_sessions', 'platform_membership_id', 'UPDATE') AS can_update_membership`,
    );
    expect(executorSessionColumns.rows[0]).toEqual({
      can_update_is_active: true,
      can_update_refresh_hash: true,
      can_update_last_activity: true,
      can_update_revoked_at: true,
      can_update_termination_reason: true,
      can_update_updated_at: true,
      can_update_version: true,
      can_update_membership: false,
    });
    const executorSessionInsertColumns = await queryAdmin<{
      can_insert_session_id: boolean;
      can_insert_context_type: boolean;
      can_insert_identity_id: boolean;
      can_insert_membership_id: boolean;
      can_insert_tenant_id: boolean;
    }>(
      `SELECT
         has_column_privilege('erp_platform_executor', 'public.user_sessions', 'id', 'INSERT') AS can_insert_session_id,
         has_column_privilege('erp_platform_executor', 'public.user_sessions', 'context_type', 'INSERT') AS can_insert_context_type,
         has_column_privilege('erp_platform_executor', 'public.user_sessions', 'identity_id', 'INSERT') AS can_insert_identity_id,
         has_column_privilege('erp_platform_executor', 'public.user_sessions', 'platform_membership_id', 'INSERT') AS can_insert_membership_id,
         has_column_privilege('erp_platform_executor', 'public.user_sessions', 'tenant_id', 'INSERT') AS can_insert_tenant_id`,
    );
    expect(executorSessionInsertColumns.rows[0]).toEqual({
      can_insert_session_id: true,
      can_insert_context_type: true,
      can_insert_identity_id: true,
      can_insert_membership_id: true,
      can_insert_tenant_id: false,
    });

    const platformSessionPolicies = await queryAdmin<{ policyname: string; cmd: string; roles: string }>(
      `SELECT policyname, cmd, array_to_string(roles, ',') AS roles
       FROM pg_policies
       WHERE schemaname = 'public'
         AND tablename = 'user_sessions'
         AND policyname IN (
           'platform_session_context_policy',
           'platform_session_update_policy',
           'platform_session_insert_policy'
         )
       ORDER BY policyname`,
    );
    expect(platformSessionPolicies.rows).toEqual([
      { policyname: 'platform_session_context_policy', cmd: 'SELECT', roles: fixture.roleNames.platformExecutor },
      { policyname: 'platform_session_insert_policy', cmd: 'INSERT', roles: fixture.roleNames.platformExecutor },
      { policyname: 'platform_session_update_policy', cmd: 'UPDATE', roles: fixture.roleNames.platformExecutor },
    ]);

    const auditPolicyRoles = await queryAdmin<{ policyname: string; cmd: string; roles: string }>(
      `SELECT policyname, cmd,
              array_to_string(ARRAY(SELECT unnest(roles) ORDER BY 1), ',') AS roles
       FROM pg_policies
       WHERE schemaname = 'public'
         AND tablename = 'audit_events'
         AND policyname IN (
           'audit_events_tenant_context_policy',
           'audit_events_platform_context_policy'
         )
       ORDER BY policyname`,
    );
    expect(auditPolicyRoles.rows).toEqual([
      {
        policyname: 'audit_events_platform_context_policy',
        cmd: 'ALL',
        roles: [
          fixture.roleNames.platformExecutor,
          fixture.roleNames.procedureOwner,
        ]
          .sort()
          .join(','),
      },
      {
        policyname: 'audit_events_tenant_context_policy',
        cmd: 'ALL',
        roles: [
          fixture.roleNames.application,
          fixture.roleNames.platformExecutor,
          fixture.roleNames.procedureOwner,
        ]
          .sort()
          .join(','),
      },
    ]);

    const appGlobalPrivileges = await queryAdmin<{ table_name: string; privilege_type: string }>(
      `SELECT table_name, privilege_type
       FROM information_schema.table_privileges
       WHERE grantee = 'erp_app'
         AND table_name = ANY($1::text[])
       ORDER BY table_name, privilege_type`,
      [[
        'modules',
        'platform_membership_roles',
        'platform_memberships',
        'platform_permissions',
        'platform_role_permissions',
        'platform_roles',
        'platform_security_policy',
        'tenant_modules',
        'tenants',
      ]],
    );
    expect(appGlobalPrivileges.rows).toEqual([
      { table_name: 'modules', privilege_type: 'SELECT' },
      { table_name: 'tenant_modules', privilege_type: 'SELECT' },
      { table_name: 'tenants', privilege_type: 'SELECT' },
    ]);

    const appTenantUpdateColumns = await queryAdmin<{ column_name: string; privilege_type: string }>(
      `SELECT column_name, privilege_type
       FROM information_schema.column_privileges
       WHERE grantee = 'erp_app'
         AND table_name = 'tenants'
         AND privilege_type = 'UPDATE'
       ORDER BY column_name`,
    );
    expect(appTenantUpdateColumns.rows).toEqual([
      'currency',
      'deleted_at',
      'display_name',
      'is_deleted',
      'locale',
      'name',
      'status',
      'timezone',
      'updated_at',
    ].map((column_name) => ({ column_name, privilege_type: 'UPDATE' })));

    const executor = new Pool({ connectionString: roleUrl('erp_platform_executor'), ssl: false });
    try {
      await expect(executor.query('SELECT permission_key FROM platform_permissions LIMIT 1')).resolves.toMatchObject({
        command: 'SELECT',
      });
      await expect(executor.query('SELECT id FROM customers LIMIT 1')).rejects.toMatchObject({
        code: '42501',
      });
      await expect(executor.query('INSERT INTO customers (id) VALUES (gen_random_uuid())')).rejects.toMatchObject({
        code: '42501',
      });
    } finally {
      await executor.end();
    }
  });

  it('converges default privileges, application grants, and reverse memberships', async () => {
    const defaults = await queryAdmin(
      `SELECT defaults.defaclobjtype, owner.rolname AS owner, privilege.privilege_type
       FROM pg_default_acl defaults
       JOIN pg_roles owner ON owner.oid = defaults.defaclrole
       CROSS JOIN LATERAL aclexplode(defaults.defaclacl) privilege
       WHERE defaults.defaclnamespace = 'public'::regnamespace
         AND owner.rolname IN ('erp', 'erp_app')`,
    );
    expect(defaults.rows).toEqual([]);

    const unrelatedAfter = await queryAdmin<{ owner: string; acl: string[] | null }>(
      `SELECT pg_get_userbyid(p.proowner) AS owner, p.proacl AS acl
       FROM pg_proc p
       WHERE p.oid = 'public.${unrelatedFunction}()'::regprocedure`,
    );
    expect(unrelatedAfter.rows[0]?.owner).toBe('postgres');

    const appTable = await queryAdmin<{ allowed: boolean }>(
      `SELECT has_table_privilege('erp_app', 'public.customers', 'SELECT') AS allowed`,
    );
    expect(appTable.rows[0]?.allowed).toBe(true);

    const appSequence = await queryAdmin<{ allowed: boolean }>(
      `SELECT has_sequence_privilege('erp_app', $1, 'SELECT') AS allowed`,
      [`public.${securitySequence}`],
    );
    expect(appSequence.rows[0]?.allowed).toBe(true);

    const reverseMembership = await queryAdmin(
      `SELECT 1
       FROM pg_auth_members memberships
       JOIN pg_roles member ON member.oid = memberships.member
       WHERE member.rolname IN ('erp_procedure_owner', 'erp_platform_executor')`,
    );
    expect(reverseMembership.rows).toEqual([]);

    const platformMemberships = await queryAdmin(
      `SELECT member.rolname AS member, granted.rolname AS granted_role
       FROM pg_auth_members memberships
       JOIN pg_roles member ON member.oid = memberships.member
       JOIN pg_roles granted ON granted.oid = memberships.roleid
       WHERE member.rolname IN ('erp', 'erp_app', 'erp_platform_executor', 'erp_procedure_owner')
          OR granted.rolname IN ('erp', 'erp_app', 'erp_platform_executor', 'erp_procedure_owner')`,
    );
    expect(platformMemberships.rows).toEqual([]);
  });

  it('enforces tenant RLS for the application role and restricts procedures', async () => {
    const app = new Pool({ connectionString: roleUrl('erp_app'), ssl: false });
    const executor = new Pool({ connectionString: roleUrl('erp_platform_executor'), ssl: false });
    try {
      const client = await app.connect();
      try {
        await client.query('SELECT set_config($1, $2, false)', ['app.current_tenant_id', tenantA]);
        const crossTenantRead = await client.query('SELECT id FROM customers WHERE tenant_id = $1', [tenantB]);
        expect(crossTenantRead.rows).toHaveLength(0);
        const crossTenantMutation = await client.query(
          'UPDATE customers SET updated_at = updated_at WHERE tenant_id = $1 RETURNING id',
          [tenantB],
        );
        expect(crossTenantMutation.rows).toHaveLength(0);
      } finally {
        client.release();
      }

      const publicExecute = await queryAdmin<{ allowed: boolean }>(
        `SELECT has_function_privilege('public', 'platform_update_tenant_status(uuid,text)', 'EXECUTE') AS allowed`,
      );
      expect(publicExecute.rows[0].allowed).toBe(false);

      const executorPermission = await queryAdmin<{ allowed: boolean }>(
        `SELECT has_function_privilege('erp_platform_executor', 'platform_update_tenant_status(uuid,text)', 'EXECUTE') AS allowed`,
      );
      expect(executorPermission.rows[0].allowed).toBe(true);

      const procedureOwner = await queryAdmin<{
        proname: string;
        owner: string;
        prosecdef: boolean;
        proconfig: string[] | null;
        erpAllowed: boolean;
        appAllowed: boolean;
        executorAllowed: boolean;
        publicAllowed: boolean;
      }>(
        `SELECT p.proname,
                pg_get_userbyid(p.proowner) AS owner,
                p.prosecdef,
                p.proconfig,
                has_function_privilege('erp', p.oid, 'EXECUTE') AS "erpAllowed",
                has_function_privilege('erp_app', p.oid, 'EXECUTE') AS "appAllowed",
                has_function_privilege('erp_platform_executor', p.oid, 'EXECUTE') AS "executorAllowed",
                has_function_privilege('public', p.oid, 'EXECUTE') AS "publicAllowed"
         FROM pg_proc p
         JOIN pg_namespace n ON n.oid = p.pronamespace
         WHERE n.nspname = 'public'
           AND p.proname IN ('platform_update_tenant_status', 'platform_delete_tenant')
         ORDER BY p.proname`,
      );
      expect(procedureOwner.rows).toHaveLength(2);
      for (const functionRow of procedureOwner.rows) {
        expect(functionRow.owner).toBe(fixture.roleNames.procedureOwner);
        expect(functionRow.prosecdef).toBe(true);
        expect(functionRow.proconfig).toEqual(['search_path=pg_catalog, public']);
        expect(functionRow.erpAllowed).toBe(false);
        expect(functionRow.appAllowed).toBe(false);
        expect(functionRow.executorAllowed).toBe(true);
        expect(functionRow.publicAllowed).toBe(false);
      }

      const ownerTables = await queryAdmin(
        `SELECT table_name, privilege_type
         FROM information_schema.role_table_grants
         WHERE grantee = 'erp_procedure_owner'
         ORDER BY table_name, privilege_type`,
      );
      expect(ownerTables.rows).toEqual([
        { table_name: 'audit_events', privilege_type: 'SELECT' },
        { table_name: 'branches', privilege_type: 'SELECT' },
        { table_name: 'tenants', privilege_type: 'SELECT' },
        { table_name: 'tenants', privilege_type: 'UPDATE' },
        { table_name: 'users', privilege_type: 'SELECT' },
      ]);

      await expect(
        executor.query('SELECT platform_update_tenant_status($1::uuid, $2::text)', [
          '00000000-0000-0000-0000-000000000000',
          'active',
        ]),
      ).rejects.toThrow();
    } finally {
      await app.end();
      await executor.end();
    }
  });
});
