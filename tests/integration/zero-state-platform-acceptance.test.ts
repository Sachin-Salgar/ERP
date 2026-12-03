// @ts-nocheck
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { afterAll, describe, expect, it } from 'vitest';
import { Pool } from 'pg';

import { parseAppConfig } from '../../src/config/schema.js';
import { createApplication } from '../../src/presentation/http/app.js';
import { runMigrations } from '../../src/infrastructure/database/migrate.js';
import { PostgresPlatformRepository } from '../../src/infrastructure/database/repositories/postgres-platform-repository.js';
import { PlatformBootstrapService } from '../../src/application/services/platform-bootstrap-service.js';
import { UnitOfWork } from '../../src/infrastructure/database/unit-of-work.js';
import { runPlatformSecurityBootstrap } from '../../src/infrastructure/database/platform-security.js';
import { PostgresAuditLogger } from '../../src/infrastructure/audit/postgres-audit-logger.js';
import { v7 as uuidV7 } from 'uuid';
import { enableTenantModulesForFixture } from './authorization-proof-fixtures.js';
import { loadLocalEnvironment } from '../../src/config/environment.js';
import { connectVerifiedIntegrationAdmin, resolveIntegrationTarget } from '../helpers/integration-target.js';
import {
  createIntegrationSecurityFixture,
  integrationRoleUrl,
  removeCanonicalLifecycleFunctionGrantsFromDisposableDatabase,
  setIntegrationTestRolePassword,
} from '../helpers/integration-security-fixture.js';
import {
  assertDisposableIntegrationDatabaseName,
  assertDisposableIntegrationRoleName,
  quotePostgresIdentifier,
  withVerifiedIntegrationAdminCleanup,
} from '../helpers/integration-cleanup.js';

const execFileAsync = promisify(execFile);
loadLocalEnvironment('integration');

const target = resolveIntegrationTarget();
const fixture = createIntegrationSecurityFixture('erp_acceptance');
const canonicalRoleNames = ['erp', 'erp_app', 'erp_platform_executor', 'erp_procedure_owner'];

describe('fresh zero-state platform acceptance', () => {
  const databaseName = fixture.databaseName;
  let setupPool: Pool | undefined;
  let appPool: Pool | undefined;
  let platformPool: Pool | undefined;
  let app: Awaited<ReturnType<typeof createApplication>> | undefined;
  let databaseCleanupStarted = false;
  let databaseCreated = false;
  const createdRoles = new Set<string>();

  const handleExpectedDatabaseShutdown = (pool: Pool) => {
    pool.on('error', (error: Error & { code?: string }) => {
      // The fixture intentionally terminates remaining sessions before DROP DATABASE.
      // node-postgres reports that expected PostgreSQL 57P01 on idle clients.
      if (databaseCleanupStarted && error.code === '57P01') return;
      throw error;
    });
  };

  afterAll(async () => {
    databaseCleanupStarted = true;
    await app?.close().catch(() => undefined);
    await appPool?.end();
    await platformPool?.end();
    await setupPool?.end();
    if (databaseCreated || createdRoles.size > 0) {
      await withVerifiedIntegrationAdminCleanup(async (admin, target) => {
        if (databaseCreated) {
          assertDisposableIntegrationDatabaseName(databaseName, target);
          await admin.query(
            'SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()',
            [databaseName],
          );
          await admin.query(`DROP DATABASE ${quotePostgresIdentifier(databaseName)}`);
          databaseCreated = false;
        }
        if (createdRoles.size > 0) {
          const names = [...createdRoles];
          const memberships = await admin.query<{ granted_role: string; member_role: string }>(
            `SELECT granted.rolname AS granted_role, member.rolname AS member_role
               FROM pg_auth_members membership
               JOIN pg_roles granted ON granted.oid = membership.roleid
               JOIN pg_roles member ON member.oid = membership.member
              WHERE granted.rolname = ANY($1::text[])
                AND member.rolname = ANY($1::text[])`,
            [names],
          );
          for (const membership of memberships.rows) {
            await admin.query(
              `REVOKE ${quotePostgresIdentifier(membership.granted_role)} FROM ${quotePostgresIdentifier(membership.member_role)}`,
            );
          }
          for (const roleName of names) {
            assertDisposableIntegrationRoleName(roleName, target);
            await admin.query(`DROP ROLE ${quotePostgresIdentifier(roleName)}`);
            createdRoles.delete(roleName);
          }
        }
      });
    }
  });

  it('bootstraps, isolates, revokes, audits, and rolls back on a clean database', async () => {
    const verified = await connectVerifiedIntegrationAdmin(target);
    try {
      const existingCanonicalRoles = await verified.client.query<{ rolname: string }>(
        'SELECT rolname FROM pg_roles WHERE rolname = ANY($1::text[])',
        [canonicalRoleNames],
      );
      if (existingCanonicalRoles.rowCount !== canonicalRoleNames.length) {
        throw new Error('Canonical platform roles must exist before isolated zero-state acceptance.');
      }

      const roleDefinitions = [
        [fixture.roleNames.migration, 'NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS'],
        [fixture.roleNames.application, 'NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS'],
        [fixture.roleNames.platformExecutor, 'NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS'],
        [fixture.roleNames.procedureOwner, 'NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS'],
      ] as const;
      for (const [roleName, attributes] of roleDefinitions) {
        assertDisposableIntegrationRoleName(roleName, target);
        await verified.client.query(`CREATE ROLE ${quotePostgresIdentifier(roleName)} ${attributes}`);
        createdRoles.add(roleName);
      }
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
        `CREATE DATABASE ${quotePostgresIdentifier(databaseName)} OWNER ${quotePostgresIdentifier(decodeURIComponent(target.adminUrl.username))}`,
      );
      databaseCreated = true;
    } finally {
      await verified.client.end();
    }

    const databaseUrl = integrationRoleUrl(
      target.adminUrl,
      databaseName,
      decodeURIComponent(target.adminUrl.username),
      decodeURIComponent(target.adminUrl.password),
    );

    await runMigrations(databaseUrl, 'disable');
    setupPool = new Pool({ connectionString: databaseUrl });
    handleExpectedDatabaseShutdown(setupPool);
    const setupClient = await setupPool.connect();
    try {
      await removeCanonicalLifecycleFunctionGrantsFromDisposableDatabase(setupClient);
      await runPlatformSecurityBootstrap(setupClient, { testRoleNames: fixture.roleNames });
    } finally {
      setupClient.release();
    }
    await new PlatformBootstrapService(new PostgresPlatformRepository(setupPool)).seedReferenceData();
    const retiredPermissions = await setupPool.query(
      `SELECT permission_key
       FROM permissions
       WHERE permission_key = ANY($1::text[])`,
      [
        [
          'tenant.manage',
          'branch.manage',
          'user.manage',
          'role.manage',
          'permission.manage',
          'session.manage',
        ],
      ],
    );
    expect(retiredPermissions.rows).toEqual([]);
    const sessionColumn = await setupPool.query(
      `SELECT is_nullable FROM information_schema.columns WHERE table_name = 'user_sessions' AND column_name = 'tenant_id'`,
    );
    expect(sessionColumn.rows[0]?.is_nullable).toBe('YES');

    const secret = `acceptance-secret-${uuidV7()}-long`;
    const password = 'AcceptancePassword123!';
    const email = `platform-${Date.now()}@example.com`;
    const failedEmail = `platform-failed-${Date.now()}@example.com`;
    const cliEnv = {
      ...process.env,
      DB_PROVISIONING_DATABASE_URL: databaseUrl,
      DATABASE_URL: integrationRoleUrl(
        target.testUrl,
        databaseName,
        fixture.roleNames.application,
        fixture.passwords.application,
      ),
      PLATFORM_DATABASE_URL: integrationRoleUrl(
        target.platformUrl,
        databaseName,
        fixture.roleNames.platformExecutor,
        fixture.passwords.platformExecutor,
      ),
      SECURITY_ROLE_PASSWORD: fixture.passwords.application,
      PLATFORM_ADMIN_BOOTSTRAP_SECRET: secret,
      PLATFORM_ADMIN_BOOTSTRAP_PASSWORD: password,
    };
    const tsx = fileURLToPath(new URL('../../node_modules/tsx/dist/cli.mjs', import.meta.url));
    const runBootstrap = (environment: NodeJS.ProcessEnv) =>
      execFileAsync(process.execPath, [tsx, 'scripts/platform-admin.ts', 'bootstrap', email], {
        env: environment,
        cwd: process.cwd(),
      });
    await setupPool.query(`UPDATE platform_roles SET code = $1 WHERE code = 'platform_owner'`, [
      `platform_owner_missing_${Date.now()}`,
    ]);
    try {
      await expect(
        execFileAsync(process.execPath, [tsx, 'scripts/platform-admin.ts', 'bootstrap', failedEmail], {
          env: cliEnv,
          cwd: process.cwd(),
        }),
      ).rejects.toThrow();
    } finally {
      await setupPool.query(`UPDATE platform_roles SET code = 'platform_owner' WHERE code LIKE 'platform_owner_missing_%'`);
    }
    const failedIdentity = await setupPool.query(
      `SELECT 1 FROM auth_login_identifiers WHERE identifier = $1::citext`,
      [failedEmail],
    );
    expect(failedIdentity.rowCount).toBe(0);
    const failedMembership = await setupPool.query(
      `SELECT 1 FROM platform_memberships m JOIN identities i ON i.id = m.identity_id
       JOIN auth_login_identifiers l ON l.identity_id = i.id WHERE l.identifier = $1::citext`,
      [failedEmail],
    );
    expect(failedMembership.rowCount).toBe(0);
    const cli = await runBootstrap(cliEnv);
    expect(cli.stdout).toContain('bootstrap completed');
    const membershipCount = await setupPool.query<{ count: number }>(
      `SELECT COUNT(*)::int AS count FROM platform_memberships WHERE status = 'active'`,
    );
    expect(membershipCount.rows[0].count).toBe(1);
    await expect(runBootstrap(cliEnv)).rejects.toThrow();
    await expect(runBootstrap({ ...cliEnv, PLATFORM_ADMIN_BOOTSTRAP_SECRET: 'invalid-secret' })).rejects.toThrow();
    const membershipAfterFailure = await setupPool.query<{ count: number }>(
      `SELECT COUNT(*)::int AS count FROM platform_memberships WHERE status = 'active'`,
    );
    expect(membershipAfterFailure.rows[0].count).toBe(1);
    const plaintext = await setupPool.query(
      `SELECT count(*)::int AS count FROM pg_catalog.pg_tables WHERE schemaname = 'public'`,
    );
    expect(plaintext.rows[0].count).toBeGreaterThan(0);

    const applicationUrl = integrationRoleUrl(
      target.testUrl,
      databaseName,
      fixture.roleNames.application,
      fixture.passwords.application,
    );
    appPool = new Pool({ connectionString: applicationUrl, ssl: false });
    handleExpectedDatabaseShutdown(appPool);
    const platformUrl = integrationRoleUrl(
      target.platformUrl,
      databaseName,
      fixture.roleNames.platformExecutor,
      fixture.passwords.platformExecutor,
    );
    platformPool = new Pool({ connectionString: platformUrl, ssl: false });
    handleExpectedDatabaseShutdown(platformPool);
    const platformConfig = parseAppConfig({
      ...process.env,
      DATABASE_URL: applicationUrl,
      PLATFORM_DATABASE_URL: platformUrl,
      SECURITY_ROLE_PASSWORD: fixture.passwords.application,
      NODE_ENV: 'test',
    });
    app = await createApplication(platformConfig, appPool, platformPool);
    await app.ready();
    const request = async (
      method: 'GET' | 'POST' | 'PATCH',
      url: string,
      token?: string,
      payload?: object,
    ): Promise<any> =>
      app!.inject({ method, url, headers: token ? { authorization: `Bearer ${token}` } : undefined, payload });

    const platformLogin = await request('POST', '/api/v1/auth/platform-login', undefined, {
      identifier: email,
      password,
    });
    expect(platformLogin.statusCode, platformLogin.body).toBe(200);
    const platformToken = platformLogin.json().accessToken as string;
    const platformSessionId = app!.jwtTokenService.verifyAccessToken(platformToken).sessionId;
    const tenantRolePlatformSessionRead = await appPool!.query(
      'SELECT id FROM user_sessions WHERE id = $1',
      [platformSessionId],
    );
    expect(tenantRolePlatformSessionRead.rows).toEqual([]);
    const tenantRolePlatformSessionUpdate = await appPool!.query(
      'UPDATE user_sessions SET last_activity_at = NOW() WHERE id = $1 RETURNING id',
      [platformSessionId],
    );
    expect(tenantRolePlatformSessionUpdate.rowCount).toBe(0);
    const tenantRoleClient = await appPool!.connect();
    try {
      await tenantRoleClient.query("SELECT set_config('app.platform_audit_enabled', 'true', false)");
      const tenantRolePlatformAuditRead = await tenantRoleClient.query(
        "SELECT id FROM audit_events WHERE context_type = 'platform' LIMIT 1",
      );
      expect(tenantRolePlatformAuditRead.rows).toEqual([]);
    } finally {
      tenantRoleClient.release();
    }

    const platformRefresh = await request('POST', '/api/v1/auth/refresh', undefined, {
      refreshToken: platformLogin.json().refreshToken,
    });
    expect(platformRefresh.statusCode, platformRefresh.body).toBe(200);
    expect(platformRefresh.json()).toMatchObject({
      success: true,
      contextType: 'platform',
      tokenType: 'bearer',
    });
    expect(platformRefresh.json().accessToken).toBeTruthy();
    expect(platformRefresh.json().refreshToken).toBeTruthy();
    expect(platformRefresh.json().refreshToken).not.toBe(platformLogin.json().refreshToken);

    const replayedRefresh = await request('POST', '/api/v1/auth/refresh', undefined, {
      refreshToken: platformLogin.json().refreshToken,
    });
    expect(replayedRefresh.statusCode, replayedRefresh.body).toBe(401);

    // Replaying the consumed refresh token revokes the entire platform session,
    // including access tokens issued by the winning rotation.
    const platformMe = await request('GET', '/api/v1/auth/me', platformRefresh.json().accessToken);
    expect(platformMe.statusCode, platformMe.body).toBe(401);
    const revokedPlatformSession = await setupPool.query<{
      is_active: boolean;
      termination_reason: string | null;
    }>(
      'SELECT is_active, termination_reason FROM user_sessions WHERE id = $1',
      [platformSessionId],
    );
    expect(revokedPlatformSession.rows[0]).toMatchObject({
      is_active: false,
      termination_reason: 'refresh_token_reuse',
    });

    const normalLoginWithPlatformCredentials = await request('POST', '/api/v1/auth/login', undefined, {
      identifier: email,
      password,
    });
    expect(normalLoginWithPlatformCredentials.statusCode, normalLoginWithPlatformCredentials.body).toBe(200);
    expect(normalLoginWithPlatformCredentials.json()).toMatchObject({
      success: true,
      resolution: 'DIRECT',
      contextType: 'platform',
      destination: '/platform',
      tenantId: null,
      tokenType: 'bearer',
    });
    const reauthenticatedPlatformToken = normalLoginWithPlatformCredentials.json().accessToken as string;
    const identity = await setupPool.query<{ id: string }>(
      `SELECT i.id
         FROM identities i
         JOIN auth_login_identifiers l ON l.identity_id = i.id
        WHERE l.identifier = $1::citext`,
      [email],
    );
    const tenantSessions = await setupPool.query(
      `SELECT 1
         FROM user_sessions
        WHERE identity_id = $1
          AND context_type = 'tenant'`,
      [identity.rows[0].id],
    );
    expect(tenantSessions.rowCount).toBe(0);
    const platformSession = await setupPool.query(
      `SELECT 1
         FROM user_sessions
        WHERE identity_id = $1
          AND context_type = 'platform'
          AND tenant_id IS NULL`,
      [identity.rows[0].id],
    );
    expect(platformSession.rowCount).toBeGreaterThan(0);

    const suffix = Date.now();
    const createTenant = (name: string, user: string) =>
      request('POST', '/api/v1/platform/tenants', reauthenticatedPlatformToken, {
        name,
        displayName: name,
        subdomain: `sub-${user}`,
        slug: `slug-${user}`,
        administrator: { username: user, email: `${user}@example.com`, password },
        branch: { name: `${name} Branch` },
      });
    const tenantAResponse = await createTenant(`Tenant A ${suffix}`, `tenant-a-${suffix}`);
    const tenantBResponse = await createTenant(`Tenant B ${suffix}`, `tenant-b-${suffix}`);
    expect(tenantAResponse.statusCode).toBe(201);
    expect(tenantBResponse.statusCode).toBe(201);
    const tenantA = tenantAResponse.json().tenantId as string;
    const tenantB = tenantBResponse.json().tenantId as string;
    await enableTenantModulesForFixture(setupPool!, tenantA, ['crm']);
    await enableTenantModulesForFixture(setupPool!, tenantB, ['crm']);

    await app.close();
    app = await createApplication(
      parseAppConfig({
        ...process.env,
        DATABASE_URL: applicationUrl,
        PLATFORM_DATABASE_URL: platformUrl,
        SECURITY_ROLE_PASSWORD: fixture.passwords.application,
        NODE_ENV: 'test',
      }),
      appPool,
      platformPool,
    );

    const tenantLogin = await request('POST', '/api/v1/auth/login', undefined, {
      identifier: `tenant-a-${suffix}`,
      password,
    });
    expect(tenantLogin.statusCode).toBe(200);
    const tenantToken = tenantLogin.json().accessToken as string;
    // Tenant-scoped identities must not be able to call platform tenant provisioning.
    expect(
      (await request('POST', '/api/v1/tenants', tenantToken, {
        name: `Unauthorized tenant ${suffix}`,
        subdomain: `unauthorized-${suffix}`,
        slug: `unauthorized-${suffix}`,
        administrator: { username: `unauthorized-${suffix}`, email: `unauthorized-${suffix}@example.com`, password },
        branch: { name: 'Unauthorized branch' },
      })).statusCode,
    ).toBe(404);
    const tenantAdminRole = await setupPool!.query<{ id: string }>(
      `SELECT id FROM roles WHERE tenant_id = $1 AND code = 'tenant_admin' AND is_deleted = false LIMIT 1`,
      [tenantA],
    );
    expect(tenantAdminRole.rowCount).toBe(1);
    const globalPermissionGrant = await request(
      'POST',
      `/api/v1/rbac/roles/${tenantAdminRole.rows[0].id}/permissions`,
      tenantToken,
      { permissionKeys: ['tenant.create'] },
    );
    expect(globalPermissionGrant.statusCode, globalPermissionGrant.body).toBe(403);
    expect(
      (await request('POST', '/api/v1/auth/context', tenantToken, { contextType: 'tenant', tenantId: tenantB }))
        .statusCode,
    ).toBe(404);
    expect((await request('GET', '/api/v1/platform/tenants', tenantToken)).statusCode).toBe(403);
    for (const path of [
      '/api/v1/platform/members',
      '/api/v1/platform/roles',
      '/api/v1/platform/security-policy',
      '/api/v1/platform/audit',
    ]) {
      expect((await request('GET', path, tenantToken)).statusCode).toBe(403);
    }
    expect((await request('GET', `/api/v1/customers/${tenantB}`, tenantToken)).statusCode).not.toBe(200);

    const platformCustomers = await request('GET', '/api/v1/customers', reauthenticatedPlatformToken);
    expect(platformCustomers.statusCode).not.toBe(200);
    expect((await request('GET', '/api/v1/inventory/items', reauthenticatedPlatformToken)).statusCode).not.toBe(200);
    expect((await request('GET', '/api/v1/sales/reports/document-summary', reauthenticatedPlatformToken)).statusCode).not.toBe(200);
    expect((await request('GET', '/api/v1/purchases', reauthenticatedPlatformToken)).statusCode).not.toBe(200);
    const tenantAToken = tenantToken;
    const tenantId = tenantLogin.json().user.tenantId as string;
    const customer = await request('POST', '/api/v1/customers', tenantAToken, {
      name: `Customer ${suffix}`,
    });
    expect(customer.statusCode).toBe(201);
    const headerSpoof = await app.inject({
      method: 'GET',
      url: '/api/v1/customers',
      headers: { authorization: `Bearer ${tenantAToken}`, 'x-tenant-id': tenantB },
    });
    expect(headerSpoof.statusCode).toBe(200);
    expect(
      headerSpoof
        .json()
        .customers.every((entry: { tenantId: string }) => entry.tenantId === tenantId),
    ).toBe(true);
    const alteredJwt = `${tenantAToken.slice(0, -1)}${tenantAToken.endsWith('a') ? 'b' : 'a'}`;
    expect((await request('GET', '/api/v1/customers', alteredJwt)).statusCode).toBe(401);

    const events = await setupPool.query(
      `SELECT actor_identity_id, actor_platform_membership_id, context_type, tenant_id, target_tenant_id FROM audit_events WHERE context_type = 'platform'`,
    );
    expect(events.rowCount).toBeGreaterThan(0);
    expect(
      events.rows.some(
        (row) => row.actor_identity_id && row.actor_platform_membership_id && row.context_type === 'platform',
      ),
    ).toBe(true);
    const platformMembership = await setupPool.query<{ id: string }>(
      'SELECT id FROM platform_memberships WHERE status = $1 LIMIT 1',
      ['active'],
    );
    await setupPool.query('UPDATE platform_memberships SET status = $2, revoked_at = now() WHERE id = $1', [
      platformMembership.rows[0].id,
      'revoked',
    ]);
    expect((await request('GET', '/api/v1/platform/tenants', reauthenticatedPlatformToken)).statusCode).not.toBe(200);
    expect((await request('GET', '/api/v1/customers', tenantAToken)).statusCode).toBe(200);

    const rollbackTenant = await setupPool.query<{ name: string }>(
      'SELECT name FROM tenants WHERE id = $1',
      [tenantId],
    );
    const originalTenantName = rollbackTenant.rows[0]?.name;
    if (!originalTenantName) throw new Error('Zero-state rollback fixture tenant is missing.');

    const uow = new UnitOfWork(appPool!);
    const audit = new PostgresAuditLogger(appPool!, { tenantContextKey: 'app.current_tenant_id' });
    const marker = uuidV7();
    await expect(
      uow.runInTransaction(async () => {
        await uow
          .getClient()
          .query('UPDATE tenants SET name = $1 WHERE id = $2', [`${originalTenantName}-rollback-${marker}`, tenantId]);
        await audit.record(
          {
            tenantId: '00000000-0000-0000-0000-000000000000',
            action: 'acceptance.rollback',
            resourceType: 'test',
            resourceId: marker,
            outcome: 'success',
          },
          { requireTransaction: true },
        );
      }),
    ).rejects.toThrow();
    const rolledBackTenant = await setupPool.query<{ name: string }>(
      'SELECT name FROM tenants WHERE id = $1',
      [tenantId],
    );
    expect(rolledBackTenant.rows[0]?.name).toBe(originalTenantName);
  });
});
