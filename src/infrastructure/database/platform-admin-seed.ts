import { Pool } from 'pg';
import bcrypt from 'bcryptjs';
import { loadLocalEnvironment } from '../../config/environment.js';
import { resolveDatabaseSslMode } from '../../config/schema.js';
import { createDatabaseClientOptions } from './connection.js';

export function resolvePlatformAdminSeedDatabaseUrl(
  env: NodeJS.ProcessEnv = process.env,
  loadEnvironment: () => void = () => loadLocalEnvironment('development'),
): string {
  if (env === process.env) loadEnvironment();
  const value = env.DB_PROVISIONING_DATABASE_URL?.trim();
  if (!value) {
    throw new Error('DB_PROVISIONING_DATABASE_URL is required for platform administrator seeding.');
  }
  return value;
}

export function assertPlatformAdminSeedTarget(input: {
  isNewIdentity: boolean;
  identityAlreadyHasActivePlatformMembership: boolean;
  anotherActivePlatformAdminExists: boolean;
  allowExistingIdentityPromotion: boolean;
  resetPassword: boolean;
}): void {
  if (input.anotherActivePlatformAdminExists && !input.identityAlreadyHasActivePlatformMembership) {
    throw new Error('A different active platform administrator already exists.');
  }
  if (
    !input.isNewIdentity &&
    !input.identityAlreadyHasActivePlatformMembership &&
    (!input.allowExistingIdentityPromotion || !input.resetPassword)
  ) {
    throw new Error(
      'Refusing to promote an existing identity. Set PLATFORM_ADMIN_PROMOTE_EXISTING_IDENTITY=true and PLATFORM_ADMIN_RESET_PASSWORD=true to explicitly approve this operation.',
    );
  }
}

export async function seedPlatformAdmin(
  databaseUrl?: string,
  sslMode?: 'disable' | 'require',
  sslCa?: string,
): Promise<void> {
  loadLocalEnvironment('development');
  const resolvedDatabaseUrl = databaseUrl ?? resolvePlatformAdminSeedDatabaseUrl();
  const username = process.env.PLATFORM_ADMIN_USERNAME?.trim();
  const password = process.env.PLATFORM_ADMIN_PASSWORD;
  const email = process.env.PLATFORM_ADMIN_EMAIL?.trim();
  const resetPassword = process.env.PLATFORM_ADMIN_RESET_PASSWORD === 'true';
  const promoteExistingIdentity = process.env.PLATFORM_ADMIN_PROMOTE_EXISTING_IDENTITY === 'true';

  if (!username) throw new Error('PLATFORM_ADMIN_USERNAME is required.');
  if (!password) throw new Error('PLATFORM_ADMIN_PASSWORD is required.');
  if (!email || !email.includes('@')) throw new Error('PLATFORM_ADMIN_EMAIL must be a valid email address.');

  const pool = new Pool(
    createDatabaseClientOptions(
      resolvedDatabaseUrl,
      sslMode ?? resolveDatabaseSslMode(process.env),
      sslCa ?? process.env.DATABASE_SSL_CA,
    ),
  );
  const client = await pool.connect();

  try {
    await client.query('BEGIN');
    await client.query("SELECT set_config('app.platform_audit_enabled', 'true', true)");
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['platform-admin-seed-v1']);

    await client.query(
      `INSERT INTO platform_roles (code, name, description, is_system, is_deleted)
       VALUES ('platform_owner', 'Platform Owner', 'Protected platform administrator role', true, false)
       ON CONFLICT (code) DO NOTHING`,
    );

    let identityId: string;
    let created = false;

    const usernameIdentifier = await client.query<{ identity_id: string }>(
      `SELECT identity_id
         FROM auth_login_identifiers
        WHERE identifier_type = 'username'
          AND identifier = $1::citext
          AND is_active = true
        LIMIT 1
        FOR UPDATE`,
      [username],
    );

    if (usernameIdentifier.rowCount === 1) {
      identityId = usernameIdentifier.rows[0].identity_id;
    } else {
      const existingPlatform = await client.query<{ identity_id: string }>(
        `SELECT identity_id
           FROM platform_memberships
          WHERE status = 'active'
          LIMIT 1
          FOR UPDATE`,
      );
      if (existingPlatform.rowCount === 1) {
        throw new Error(
          'A different active platform administrator already exists. Refusing to create a second default platform administrator automatically.',
        );
      }

      const identity = await client.query<{ id: string }>(
        `INSERT INTO identities (status) VALUES ('active') RETURNING id`,
      );
      identityId = identity.rows[0].id;
      created = true;

      await client.query(
        `INSERT INTO auth_login_identifiers
          (identifier_type, identifier, tenant_id, user_id, identity_id, is_active)
         VALUES ('username', $1::citext, NULL, NULL, $2, true)`,
        [username, identityId],
      );
    }

    const activeMembershipForIdentity = await client.query<{ identity_id: string }>(
      `SELECT identity_id
         FROM platform_memberships
        WHERE identity_id = $1 AND status = 'active'
        LIMIT 1
        FOR UPDATE`,
      [identityId],
    );
    const anotherActivePlatformAdmin =
      activeMembershipForIdentity.rowCount === 1
        ? { rowCount: 0 }
        : await client.query<{ identity_id: string }>(
            `SELECT identity_id
             FROM platform_memberships
            WHERE status = 'active' AND identity_id <> $1
            LIMIT 1
            FOR UPDATE`,
            [identityId],
          );
    assertPlatformAdminSeedTarget({
      isNewIdentity: created,
      identityAlreadyHasActivePlatformMembership: activeMembershipForIdentity.rowCount === 1,
      anotherActivePlatformAdminExists: anotherActivePlatformAdmin.rowCount === 1,
      allowExistingIdentityPromotion: promoteExistingIdentity,
      resetPassword,
    });

    const conflictingEmail = await client.query<{ identity_id: string }>(
      `SELECT identity_id
         FROM auth_login_identifiers
        WHERE identifier_type = 'email'
          AND identifier = $1::citext
          AND is_active = true
          AND identity_id <> $2
        LIMIT 1`,
      [email, identityId],
    );
    if (conflictingEmail.rowCount === 1) {
      throw new Error('PLATFORM_ADMIN_EMAIL is already assigned to a different active identity.');
    }

    await client.query(
      `INSERT INTO auth_login_identifiers
        (identifier_type, identifier, tenant_id, user_id, identity_id, is_active)
       VALUES ('email', $1::citext, NULL, NULL, $2, true)
       ON CONFLICT (identifier_type, identifier) DO UPDATE
         SET identity_id = EXCLUDED.identity_id, tenant_id = NULL, user_id = NULL, is_active = true`,
      [email, identityId],
    );

    await client.query(
      `UPDATE identities
          SET status = 'active',
              security_version = security_version + 1,
              updated_at = now()
        WHERE id = $1`,
      [identityId],
    );

    const membership = await client.query<{ id: string }>(
      `INSERT INTO platform_memberships (identity_id, status, activated_at)
       VALUES ($1, 'active', now())
       ON CONFLICT DO NOTHING
       RETURNING id`,
      [identityId],
    );

    const membershipId =
      membership.rows[0]?.id ??
      (
        await client.query<{ id: string }>(
          `SELECT id
             FROM platform_memberships
            WHERE identity_id = $1
            ORDER BY CASE WHEN status = 'active' THEN 0 ELSE 1 END, created_at DESC
            LIMIT 1`,
          [identityId],
        )
      ).rows[0]?.id ??
      '';

    if (!membershipId) throw new Error('Unable to establish platform membership.');

    await client.query(
      `UPDATE platform_memberships
          SET status = 'active',
              activated_at = COALESCE(activated_at, now())
        WHERE id = $1`,
      [membershipId],
    );

    const role = await client.query<{ id: string; is_system: boolean; is_deleted: boolean }>(
      `SELECT id, is_system, is_deleted
         FROM platform_roles
        WHERE code = 'platform_owner'
        LIMIT 1`,
    );
    if (role.rowCount !== 1 || !role.rows[0].is_system || role.rows[0].is_deleted) {
      throw new Error('Protected platform_owner role is missing or not marked as an active system role.');
    }

    await client.query(
      `INSERT INTO platform_membership_roles (platform_membership_id, platform_role_id)
       VALUES ($1, $2)
       ON CONFLICT DO NOTHING`,
      [membershipId, role.rows[0].id],
    );

    if (created || resetPassword) {
      await client.query(
        `UPDATE identity_credentials
            SET secret_hash = $2,
                status = 'active',
                password_changed_at = now(),
                updated_at = now()
          WHERE identity_id = $1
            AND provider = 'local'
            AND credential_type = 'password'`,
        [identityId, await bcrypt.hash(password, 12)],
      );

      const credential = await client.query<{ identity_id: string }>(
        `SELECT identity_id
           FROM identity_credentials
          WHERE identity_id = $1
            AND provider = 'local'
            AND credential_type = 'password'`,
        [identityId],
      );

      if (credential.rowCount === 0) {
        await client.query(
          `INSERT INTO identity_credentials
            (identity_id, provider, credential_type, secret_hash, password_changed_at)
           VALUES ($1, 'local', 'password', $2, now())`,
          [identityId, await bcrypt.hash(password, 12)],
        );
      }
    }

    await client.query(
      `INSERT INTO audit_events
        (tenant_id, actor_identity_id, actor_platform_membership_id, context_type, action,
         resource_type, resource_id, outcome, metadata)
       VALUES (NULL, $1, $2, 'platform', 'platform.seed', 'platform_membership',
               $2::uuid::text, 'success',
               jsonb_build_object('username', $3::text, 'email', $4::text, 'created', $5::boolean,
                                  'password_reset', $6::boolean))`,
      [identityId, membershipId, username, email, created, resetPassword],
    );

    await client.query('COMMIT');
    process.stdout.write(
      created
        ? 'Platform administrator seeded successfully.\n'
        : resetPassword
          ? 'Platform administrator already exists; password was explicitly reset from PLATFORM_ADMIN_PASSWORD.\n'
          : 'Platform administrator already exists; access configuration verified without changing the password.\n',
    );
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    client.release();
    await pool.end();
  }
}

if (process.argv[1] && new URL(import.meta.url).pathname === process.argv[1].replaceAll('\\\\', '/')) {
  seedPlatformAdmin().catch((error: unknown) => {
    console.error('Platform administrator seed failed', error);
    process.exitCode = 1;
  });
}
