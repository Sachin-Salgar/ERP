import { readFile } from 'node:fs/promises';
import type { Client, Pool } from 'pg';

type Queryable = Pick<Client | Pool, 'query'>;

export async function runPlatformSecurityBootstrap(
  client: Client,
  options?: { requireErp?: boolean },
  verify: (database: Queryable, options?: { requireErp?: boolean }) => Promise<void> = verifyPlatformSecurity,
): Promise<void> {
  await client.query('BEGIN');
  try {
    const sql = await readFile(new URL('../../../scripts/platform-security.sql', import.meta.url), 'utf8');
    await client.query(sql);
    await verify(client, options);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  }
}

const lifecycleFunctions = [
  'public.platform_update_tenant_status(uuid,text)',
  'public.platform_delete_tenant(uuid)',
] as const;
const governedFunctions = lifecycleFunctions;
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
].sort(
  (left, right) =>
    left.table_name.localeCompare(right.table_name) || left.privilege_type.localeCompare(right.privilege_type),
);

type DedicatedRolePrivileges = {
  database_connect: boolean;
  app_database_connect: boolean;
  executor_database_connect: boolean;
  owner_database_connect: boolean;
  app_usage: boolean;
  executor_usage: boolean;
  owner_usage: boolean;
  app_create: boolean;
  executor_create: boolean;
  owner_create: boolean;
  owner_sequence_access: boolean;
  app_relation_ownership: boolean;
  app_function_ownership: boolean;
};

export function assertDedicatedRolePrivileges(privileges: DedicatedRolePrivileges): void {
  if (
    !privileges.database_connect ||
    !privileges.app_database_connect ||
    !privileges.executor_database_connect ||
    !privileges.owner_database_connect ||
    !privileges.app_usage ||
    !privileges.executor_usage ||
    !privileges.owner_usage ||
    privileges.app_create ||
    privileges.executor_create ||
    privileges.owner_create ||
    privileges.owner_sequence_access ||
    privileges.app_relation_ownership ||
    privileges.app_function_ownership
  ) {
    throw new Error('Platform database, schema, or dedicated-role privileges are too broad.');
  }
}

export function assertPlatformExecutorTablePrivileges(
  privileges: Array<{ table_name: string; privilege_type: string }>,
): void {
  const actual = [...privileges].sort(
    (left, right) =>
      left.table_name.localeCompare(right.table_name) || left.privilege_type.localeCompare(right.privilege_type),
  );
  if (JSON.stringify(actual) !== JSON.stringify(expectedExecutorTableGrants)) {
    throw new Error('erp_platform_executor table privileges do not match the platform administration allowlist.');
  }
}

export async function verifyPlatformSecurity(
  database: Queryable,
  options?: { requireErp?: boolean },
): Promise<void> {
  const requireErp = options?.requireErp ?? false;
  const expectedRoleCount = requireErp ? 4 : 3;
  const roles = await database.query<{
    rolname: string;
    rolcanlogin: boolean;
    rolsuper: boolean;
    rolcreatedb: boolean;
    rolcreaterole: boolean;
    rolreplication: boolean;
    rolbypassrls: boolean;
  }>(
    `SELECT rolname, rolcanlogin, rolsuper, rolcreatedb, rolcreaterole, rolreplication, rolbypassrls
     FROM pg_roles
     WHERE rolname = ANY($1::text[])`,
    [requireErp ? ['erp', 'erp_app', 'erp_procedure_owner', 'erp_platform_executor'] : ['erp_app', 'erp_procedure_owner', 'erp_platform_executor']],
  );
  const roleByName = new Map(roles.rows.map((role) => [role.rolname, role]));
  if (roles.rows.length !== expectedRoleCount) throw new Error('Platform security roles are incomplete.');

  const owner = roleByName.get('erp_procedure_owner');
  const executor = roleByName.get('erp_platform_executor');
  const erp = roleByName.get('erp');
  const erpApp = roleByName.get('erp_app');
  if (!owner || owner.rolcanlogin || owner.rolsuper || owner.rolcreatedb || owner.rolcreaterole || owner.rolreplication || owner.rolbypassrls) {
    throw new Error('erp_procedure_owner role attributes are not hardened.');
  }
  if (
    !executor ||
    !executor.rolcanlogin ||
    executor.rolsuper ||
    executor.rolcreatedb ||
    executor.rolcreaterole ||
    executor.rolreplication ||
    executor.rolbypassrls
  ) {
    throw new Error('erp_platform_executor role attributes are not hardened.');
  }
  if (
    requireErp &&
    (!erp ||
     !erp.rolcanlogin ||
     erp.rolsuper ||
     erp.rolcreatedb ||
     !erp.rolcreaterole ||
     erp.rolreplication ||
     erp.rolbypassrls)
  ) {
    throw new Error('erp migration role attributes are not compatible with the production contract.');
  }
  if (
    !erpApp ||
    !erpApp.rolcanlogin ||
    erpApp.rolsuper ||
    erpApp.rolcreatedb ||
    erpApp.rolcreaterole ||
    erpApp.rolreplication ||
    erpApp.rolbypassrls
  ) {
    throw new Error('erp_app role attributes are not hardened.');
  }

  const memberships = await database.query(
    `SELECT 1
     FROM pg_auth_members memberships
     JOIN pg_roles granted ON granted.oid = memberships.roleid
     JOIN pg_roles member ON member.oid = memberships.member
     WHERE member.oid <> (SELECT datdba FROM pg_database WHERE datname = current_database())
       AND (
         granted.rolname IN ('erp_procedure_owner', 'erp_platform_executor')
         OR member.rolname IN ('erp', 'erp_app', 'erp_procedure_owner', 'erp_platform_executor')
       )`,
  );
  if (memberships.rowCount !== 0) throw new Error('Platform roles retain unintended memberships.');

  const functionSecurity = await database.query<{
    owner: string;
    prosecdef: boolean;
    proconfig: string[] | null;
    erp_allowed: boolean;
    erp_app_allowed: boolean;
    executor_allowed: boolean;
    public_allowed: boolean;
  }>(
    `SELECT pg_get_userbyid(p.proowner) AS owner,
            p.prosecdef,
            p.proconfig,
            CASE WHEN EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'erp')
              THEN has_function_privilege('erp', p.oid, 'EXECUTE')
              ELSE false END AS erp_allowed,
            has_function_privilege('erp_app', p.oid, 'EXECUTE') AS erp_app_allowed,
            has_function_privilege('erp_platform_executor', p.oid, 'EXECUTE') AS executor_allowed,
            has_function_privilege('public', p.oid, 'EXECUTE') AS public_allowed
     FROM pg_proc p
     JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE p.oid = ANY($1::regprocedure[])
     ORDER BY p.oid`,
    [lifecycleFunctions],
  );
  if (functionSecurity.rows.length !== lifecycleFunctions.length) {
    throw new Error('Platform lifecycle functions are incomplete.');
  }
  for (const fn of functionSecurity.rows) {
    if (
      fn.owner !== 'erp_procedure_owner' ||
      !fn.prosecdef ||
      JSON.stringify(fn.proconfig) !== JSON.stringify(['search_path=pg_catalog, public']) ||
      fn.erp_allowed ||
      fn.erp_app_allowed ||
      !fn.executor_allowed ||
      fn.public_allowed
    ) {
      throw new Error(`Platform lifecycle function security invariants failed: ${JSON.stringify(functionSecurity.rows.map((fn) => ({ owner: fn.owner, securityDefiner: fn.prosecdef, config: fn.proconfig, erpAllowed: fn.erp_allowed, appAllowed: fn.erp_app_allowed, executorAllowed: fn.executor_allowed, publicAllowed: fn.public_allowed })))}`);
    }
  }
  const unintendedFunctionGrants = await database.query(
    `SELECT p.oid::regprocedure AS function_name, grantee.rolname AS grantee
     FROM pg_proc p
     JOIN pg_namespace n ON n.oid = p.pronamespace
     CROSS JOIN LATERAL aclexplode(COALESCE(p.proacl, acldefault('f', p.proowner))) privilege
     LEFT JOIN pg_roles grantee ON grantee.oid = privilege.grantee
     WHERE p.oid = ANY($1::regprocedure[])
       AND privilege.privilege_type = 'EXECUTE'
       AND privilege.grantee <> 0
       AND COALESCE(grantee.rolname, '') NOT IN ('erp_procedure_owner', 'erp_platform_executor')`,
    [governedFunctions],
  );
  if (unintendedFunctionGrants.rowCount !== 0) {
    throw new Error('Platform lifecycle functions retain unintended role EXECUTE grants.');
  }
  const defaultFunctionGrants = await database.query(
    `SELECT 1
     FROM pg_default_acl defaults
    JOIN pg_roles owner ON owner.oid = defaults.defaclrole
    CROSS JOIN LATERAL aclexplode(defaults.defaclacl) privilege
     WHERE defaults.defaclnamespace = 'public'::regnamespace
      AND owner.rolname = 'erp'
      AND defaults.defaclobjtype IN ('r', 'S', 'f')`,
  );
  if (defaultFunctionGrants.rowCount !== 0) {
   throw new Error('Default privileges for erp and erp_app are not hardened.');
  }

  const privileges = await database.query<DedicatedRolePrivileges>(
   `SELECT CASE WHEN EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'erp')
             THEN has_database_privilege('erp', current_database(), 'CONNECT')
             ELSE true END AS database_connect,
           has_database_privilege('erp_app', current_database(), 'CONNECT') AS app_database_connect,
           has_database_privilege('erp_platform_executor', current_database(), 'CONNECT') AS executor_database_connect,
           has_database_privilege('erp_procedure_owner', current_database(), 'CONNECT') AS owner_database_connect,
           has_schema_privilege('erp_app', 'public', 'USAGE') AS app_usage,
           has_schema_privilege('erp_platform_executor', 'public', 'USAGE') AS executor_usage,
           has_schema_privilege('erp_procedure_owner', 'public', 'USAGE') AS owner_usage,
           has_schema_privilege('erp_app', 'public', 'CREATE') AS app_create,
           has_schema_privilege('erp_platform_executor', 'public', 'CREATE') AS executor_create,
           has_schema_privilege('erp_procedure_owner', 'public', 'CREATE') AS owner_create,

            EXISTS (
            SELECT 1
            FROM pg_class seq
            CROSS JOIN LATERAL aclexplode(COALESCE(seq.relacl, acldefault('S', seq.relowner))) privilege
            WHERE seq.relkind = 'S'
              AND privilege.grantee = (SELECT oid FROM pg_roles WHERE rolname = 'erp_procedure_owner')
            ) AS owner_sequence_access,
            EXISTS (
             SELECT 1 FROM pg_class
             WHERE relnamespace = 'public'::regnamespace
               AND relowner = (SELECT oid FROM pg_roles WHERE rolname = 'erp_app')
            ) AS app_relation_ownership,
            EXISTS (
             SELECT 1 FROM pg_proc
             WHERE pronamespace = 'public'::regnamespace
               AND proowner = (SELECT oid FROM pg_roles WHERE rolname = 'erp_app')
            ) AS app_function_ownership`,
  );
  const privilegeRow = privileges.rows[0];
  assertDedicatedRolePrivileges(privilegeRow);
  const appTablePrivileges = await database.query(
    `SELECT privilege.privilege_type
     FROM pg_class rel
     CROSS JOIN LATERAL aclexplode(COALESCE(rel.relacl, acldefault('r', rel.relowner))) privilege
     WHERE rel.relkind IN ('r', 'p', 'v', 'm', 'f')
       AND privilege.grantee = (SELECT oid FROM pg_roles WHERE rolname = 'erp_app')
       AND privilege.privilege_type NOT IN ('SELECT', 'INSERT', 'UPDATE', 'DELETE')`,
  );
  if (appTablePrivileges.rowCount !== 0) {
    throw new Error('erp_app retains an unexpected table privilege.');
  }
  const appSequencePrivileges = await database.query(
    `SELECT privilege.privilege_type
     FROM pg_class seq
     CROSS JOIN LATERAL aclexplode(COALESCE(seq.relacl, acldefault('S', seq.relowner))) privilege
     WHERE seq.relkind = 'S'
       AND privilege.grantee = (SELECT oid FROM pg_roles WHERE rolname = 'erp_app')
       AND privilege.privilege_type NOT IN ('USAGE', 'SELECT', 'UPDATE')`,
  );
  if (appSequencePrivileges.rowCount !== 0) {
    throw new Error('erp_app retains an unexpected sequence privilege.');
  }

  const executorTablePrivileges = await database.query<{ table_name: string; privilege_type: string }>(
    `SELECT rel.relname AS table_name, privilege.privilege_type
     FROM pg_class rel
     CROSS JOIN LATERAL aclexplode(COALESCE(rel.relacl, acldefault('r', rel.relowner))) privilege
     WHERE rel.relkind IN ('r', 'p', 'v', 'm', 'f')
       AND privilege.grantee = (SELECT oid FROM pg_roles WHERE rolname = 'erp_platform_executor')
     ORDER BY rel.relname, privilege.privilege_type`,
  );
  assertPlatformExecutorTablePrivileges(executorTablePrivileges.rows);

  const executorSequencePrivileges = await database.query(
    `SELECT privilege.privilege_type
       FROM pg_class seq
       CROSS JOIN LATERAL aclexplode(COALESCE(seq.relacl, acldefault('S', seq.relowner))) privilege
      WHERE seq.relkind = 'S'
        AND privilege.grantee = (SELECT oid FROM pg_roles WHERE rolname = 'erp_platform_executor')`,
  );
  if (executorSequencePrivileges.rowCount !== 0) {
    throw new Error('erp_platform_executor retains an unexpected sequence privilege.');
  }

  const executorSessionColumnPrivileges = await database.query<{ column_name: string; privilege_type: string }>(
    `SELECT att.attname AS column_name, privilege.privilege_type
       FROM pg_attribute att
       JOIN pg_class rel ON rel.oid = att.attrelid
       JOIN pg_namespace ns ON ns.oid = rel.relnamespace
       CROSS JOIN LATERAL aclexplode(att.attacl) privilege
      WHERE ns.nspname = 'public'
        AND rel.relname = 'user_sessions'
        AND att.attnum > 0
        AND NOT att.attisdropped
        AND privilege.grantee = (SELECT oid FROM pg_roles WHERE rolname = 'erp_platform_executor')
        AND privilege.privilege_type = 'UPDATE'
      ORDER BY att.attname`,
  );
  const expectedExecutorSessionColumnPrivileges = [
    { column_name: 'is_active', privilege_type: 'UPDATE' },
    { column_name: 'last_activity_at', privilege_type: 'UPDATE' },
    { column_name: 'refresh_token_hash', privilege_type: 'UPDATE' },
    { column_name: 'revoked_at', privilege_type: 'UPDATE' },
    { column_name: 'termination_reason', privilege_type: 'UPDATE' },
    { column_name: 'updated_at', privilege_type: 'UPDATE' },
    { column_name: 'version', privilege_type: 'UPDATE' },
  ];
  if (
    JSON.stringify(executorSessionColumnPrivileges.rows) !==
    JSON.stringify(expectedExecutorSessionColumnPrivileges)
  ) {
    throw new Error('erp_platform_executor session update privileges do not match the refresh-token allowlist.');
  }
  const platformSessionPolicies = await database.query<{ policyname: string; cmd: string; roles: string }>(
    `SELECT policyname, cmd, array_to_string(ARRAY(SELECT unnest(roles) ORDER BY 1), ',') AS roles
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
  const expectedPlatformSessionPolicies = [
    { policyname: 'platform_session_context_policy', cmd: 'SELECT', roles: 'erp_platform_executor' },
    { policyname: 'platform_session_insert_policy', cmd: 'INSERT', roles: 'erp_platform_executor' },
    { policyname: 'platform_session_update_policy', cmd: 'UPDATE', roles: 'erp_platform_executor' },
  ];
  if (JSON.stringify(platformSessionPolicies.rows) !== JSON.stringify(expectedPlatformSessionPolicies)) {
    throw new Error('Platform session RLS policies must be restricted to erp_platform_executor.');
  }

  const executorSessionInsertColumns = await database.query<{ column_name: string; privilege_type: string }>(
    `SELECT att.attname AS column_name, privilege.privilege_type
       FROM pg_attribute att
       JOIN pg_class rel ON rel.oid = att.attrelid
       JOIN pg_namespace ns ON ns.oid = rel.relnamespace
       CROSS JOIN LATERAL aclexplode(att.attacl) privilege
      WHERE ns.nspname = 'public'
        AND rel.relname = 'user_sessions'
        AND att.attnum > 0
        AND NOT att.attisdropped
        AND privilege.grantee = (SELECT oid FROM pg_roles WHERE rolname = 'erp_platform_executor')
        AND privilege.privilege_type = 'INSERT'
      ORDER BY att.attname`,
  );
  const expectedExecutorSessionInsertColumns = [
    'context_type',
    'expires_at',
    'id',
    'identity_id',
    'is_active',
    'last_activity_at',
    'login_at',
    'platform_membership_id',
    'refresh_token_hash',
    'security_version',
    'updated_at',
    'version',
  ].map((column_name) => ({ column_name, privilege_type: 'INSERT' }));
  if (JSON.stringify(executorSessionInsertColumns.rows) !== JSON.stringify(expectedExecutorSessionInsertColumns)) {
    throw new Error('erp_platform_executor session insert privileges do not match the platform-session allowlist.');
  }

  const auditPolicyRoles = await database.query<{ policyname: string; cmd: string; roles: string }>(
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
  const expectedAuditPolicyRoles = [
    { policyname: 'audit_events_platform_context_policy', cmd: 'ALL', roles: 'erp_platform_executor,erp_procedure_owner' },
    { policyname: 'audit_events_tenant_context_policy', cmd: 'ALL', roles: 'erp_app,erp_platform_executor,erp_procedure_owner' },
  ];
  if (JSON.stringify(auditPolicyRoles.rows) !== JSON.stringify(expectedAuditPolicyRoles)) {
    throw new Error('Audit-event RLS policies must separate tenant and platform visibility by database role.');
  }
  const legacyAuditPolicy = await database.query(
    `SELECT 1 FROM pg_policies
      WHERE schemaname = 'public'
        AND tablename = 'audit_events'
        AND policyname = 'audit_events_context_visibility_policy'`,
  );
  if (legacyAuditPolicy.rowCount !== 0) throw new Error('Legacy unscoped audit-event policy remains installed.');

  const applicationGlobalTablePrivileges = await database.query<{ table_name: string; privilege_type: string }>(
    `SELECT rel.relname AS table_name, privilege.privilege_type
       FROM pg_class rel
       JOIN pg_namespace ns ON ns.oid = rel.relnamespace
       CROSS JOIN LATERAL aclexplode(COALESCE(rel.relacl, acldefault('r', rel.relowner))) privilege
      WHERE ns.nspname = 'public'
        AND rel.relkind IN ('r', 'p', 'v', 'm', 'f')
        AND rel.relname = ANY($1::text[])
        AND privilege.grantee = (SELECT oid FROM pg_roles WHERE rolname = 'erp_app')
      ORDER BY rel.relname, privilege.privilege_type`,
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
  const expectedApplicationGlobalTablePrivileges = [
    { table_name: 'modules', privilege_type: 'SELECT' },
    { table_name: 'tenant_modules', privilege_type: 'SELECT' },
    { table_name: 'tenants', privilege_type: 'SELECT' },
  ];
  if (
    JSON.stringify(applicationGlobalTablePrivileges.rows) !==
    JSON.stringify(expectedApplicationGlobalTablePrivileges)
  ) {
    throw new Error('erp_app global table privileges exceed the tenant runtime allowlist.');
  }

  const applicationTenantUpdateColumns = await database.query<{ column_name: string; privilege_type: string }>(
    `SELECT att.attname AS column_name, privilege.privilege_type
       FROM pg_attribute att
       JOIN pg_class rel ON rel.oid = att.attrelid
       JOIN pg_namespace ns ON ns.oid = rel.relnamespace
       CROSS JOIN LATERAL aclexplode(att.attacl) privilege
      WHERE ns.nspname = 'public'
        AND rel.relname = 'tenants'
        AND att.attnum > 0
        AND NOT att.attisdropped
        AND privilege.grantee = (SELECT oid FROM pg_roles WHERE rolname = 'erp_app')
        AND privilege.privilege_type = 'UPDATE'
      ORDER BY att.attname`,
  );
  const expectedApplicationTenantUpdateColumns = [
    'currency',
    'deleted_at',
    'display_name',
    'is_deleted',
    'locale',
    'name',
    'status',
    'timezone',
    'updated_at',
  ].map((column_name) => ({ column_name, privilege_type: 'UPDATE' }));
  if (JSON.stringify(applicationTenantUpdateColumns.rows) !== JSON.stringify(expectedApplicationTenantUpdateColumns)) {
    throw new Error('erp_app tenant update privileges do not match the tenant-administration allowlist.');
  }

  const ownerTables = await database.query<{ table_name: string; privilege_type: string }>(
    `SELECT table_name, privilege_type
     FROM (
       SELECT c.relname AS table_name, privilege.privilege_type
       FROM pg_class c
       JOIN pg_namespace n ON n.oid = c.relnamespace
       CROSS JOIN LATERAL aclexplode(COALESCE(c.relacl, acldefault('r', c.relowner))) privilege
       JOIN pg_roles grantee ON grantee.oid = privilege.grantee
       WHERE n.nspname = 'public'
         AND c.relkind IN ('r', 'p', 'v', 'm', 'f')
         AND grantee.rolname = 'erp_procedure_owner'
     ) grants
     ORDER BY table_name, privilege_type`,
  );
  const expectedOwnerTables = [
    'audit_events:SELECT',
    'branches:SELECT',
    'tenants:SELECT',
    'tenants:UPDATE',
    'users:SELECT',
  ];
  if (ownerTables.rows.map((row) => `${row.table_name}:${row.privilege_type}`).join('|') !== expectedOwnerTables.join('|')) {
    throw new Error('Procedure-owner table privileges are not minimal.');
  }
  const sequencePrivileges = await database.query(
    `SELECT 1
     FROM pg_class seq
     CROSS JOIN LATERAL aclexplode(COALESCE(seq.relacl, acldefault('S', seq.relowner))) privilege
     WHERE seq.relkind = 'S'
       AND privilege.grantee IN (
         SELECT oid FROM pg_roles WHERE rolname IN ('erp_platform_executor', 'erp_procedure_owner')
       )`,
  );
  if (sequencePrivileges.rowCount !== 0) throw new Error('Dedicated platform roles retain sequence privileges.');
  const ownership = await database.query(
    `SELECT 1
     FROM pg_database
     WHERE datdba IN (
       SELECT oid FROM pg_roles WHERE rolname IN ('erp_procedure_owner', 'erp_platform_executor')
     )
     UNION ALL
     SELECT 1
     FROM pg_namespace
     WHERE nspowner IN (
         SELECT oid FROM pg_roles WHERE rolname IN ('erp_procedure_owner', 'erp_platform_executor')
       )
     UNION ALL
     SELECT 1
     FROM pg_class
     WHERE relowner IN (
       SELECT oid FROM pg_roles WHERE rolname IN ('erp_procedure_owner', 'erp_platform_executor')
     )
     UNION ALL
     SELECT 1
     FROM pg_proc
     WHERE proowner = (SELECT oid FROM pg_roles WHERE rolname = 'erp_platform_executor')
        OR (
          proowner = (SELECT oid FROM pg_roles WHERE rolname = 'erp_procedure_owner')
          AND oid <> ALL($1::regprocedure[])
        )
     UNION ALL
     SELECT 1
     FROM pg_database
     WHERE datdba = (SELECT oid FROM pg_roles WHERE rolname = 'erp_app')
     UNION ALL
     SELECT 1
     FROM pg_namespace
     WHERE nspname = 'public'
       AND nspowner = (SELECT oid FROM pg_roles WHERE rolname = 'erp_app')`,
    [governedFunctions],
  );
  if (ownership.rowCount !== 0) throw new Error('Dedicated platform roles own database or schema objects.');

  const rls = await database.query<{ relname: string; relrowsecurity: boolean; relforcerowsecurity: boolean }>(
    `SELECT relname, relrowsecurity, relforcerowsecurity
     FROM pg_class
     WHERE relnamespace = 'public'::regnamespace
       AND relname = ANY($1::text[])`,
    [['users', 'branches', 'audit_events']],
  );
  if (
    rls.rows.length !== 3 ||
    rls.rows.some((table) => !table.relrowsecurity || !table.relforcerowsecurity)
  ) {
    throw new Error('Tenant FORCE RLS invariants failed.');
  }
}
