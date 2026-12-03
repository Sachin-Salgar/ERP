import { fileURLToPath } from 'node:url';

import { Client } from 'pg';

import { createDatabaseClientOptions } from './connection.js';
import { runMigrations } from './migrate.js';
import { runPlatformSecurityBootstrapFromUrl } from './platform-security-bootstrap.js';
import { seedPlatformAdmin } from './platform-admin-seed.js';
import { loadLocalEnvironment } from '../../config/environment.js';

export type ProvisioningConfig = {
  provisioningUrl: string;
  migrationUrl: string;
  runtimeUrl: string;
  platformUrl: string;
  sslMode: 'disable' | 'require';
  sslCa?: string;
};

type ProvisioningProfile = 'development' | 'ci-e2e';

type ProvisioningTarget = {
  host: string;
  port: number;
  database: string;
};

const provisioningTargets: Record<ProvisioningProfile, ProvisioningTarget> = {
  development: { host: '127.0.0.1', port: 5432, database: 'newerp' },
  'ci-e2e': { host: '127.0.0.1', port: 5432, database: 'newerp_test' },
};

type ProvisioningRole = 'erp' | 'erp_app' | 'erp_platform_executor';
export type ProvisioningQueryable = Pick<Client, 'query'>;

export type ProvisioningSequenceOperations = {
  preflight: () => Promise<void>;
  establishRoles: () => Promise<void>;
  verifyRoleConnections: () => Promise<void>;
  migrate: () => Promise<void>;
  securityBootstrap: () => Promise<void>;
  verifyRuntimeConnections: () => Promise<void>;
  seedPlatformAdmin: () => Promise<void>;
  finalVerification: () => Promise<void>;
};

export async function executeProvisioningSequence(operations: ProvisioningSequenceOperations): Promise<void> {
  await operations.preflight();
  await operations.establishRoles();
  await operations.verifyRoleConnections();
  await operations.migrate();
  await operations.securityBootstrap();
  await operations.verifyRuntimeConnections();
  await operations.seedPlatformAdmin();
  await operations.finalVerification();
}

export async function executeProvisioningFromEnvironment(
  env: NodeJS.ProcessEnv,
  createOperations: (config: ProvisioningConfig) => ProvisioningSequenceOperations,
): Promise<void> {
  const config = provisioningConfigFromEnv(env);
  await executeProvisioningSequence(createOperations(config));
}

function required(name: string, env: NodeJS.ProcessEnv): string {
  const value = env[name]?.trim();
  if (!value) throw new Error(`${name} is required for database provisioning.`);
  return value;
}

function resolveProvisioningProfile(env: NodeJS.ProcessEnv): ProvisioningProfile {
  if (env.CI === undefined && env.DB_PROVISIONING_PROFILE === undefined) {
    return 'development';
  }
  if (env.CI === 'true' && env.DB_PROVISIONING_PROFILE === 'ci-e2e') {
    return 'ci-e2e';
  }
  throw new Error(
    'Database provisioning requires an unset CI/profile for development or CI=true with DB_PROVISIONING_PROFILE=ci-e2e for Browser E2E.',
  );
}

function parseDatabaseUrl(value: string, label: string): URL {
  try {
    const url = new URL(value);
    const database = decodeURIComponent(url.pathname.slice(1));
    const username = decodeURIComponent(url.username);
    const password = decodeURIComponent(url.password);
    const port = Number(url.port);
    if (
      !['postgres:', 'postgresql:'].includes(url.protocol) ||
      !url.hostname ||
      !/^\d+$/.test(url.port) ||
      !Number.isInteger(port) ||
      port < 1 ||
      port > 65535 ||
      !database ||
      database.includes('/') ||
      !username ||
      !password ||
      value.includes('?') ||
      value.includes('#') ||
      url.search ||
      url.hash
    ) {
      throw new Error('invalid');
    }
    return url;
  } catch {
    throw new Error(
      `${label} must be a PostgreSQL URL with an explicit TCP host, port, database, username, and password and no connection options.`,
    );
  }
}

export function provisioningConfigFromEnv(env: NodeJS.ProcessEnv = process.env): ProvisioningConfig {
  const profile = resolveProvisioningProfile(env);
  const target = provisioningTargets[profile];
  const config: ProvisioningConfig = {
    provisioningUrl: required('DB_PROVISIONING_DATABASE_URL', env),
    migrationUrl: required('DB_MIGRATION_DATABASE_URL', env),
    runtimeUrl: required('DATABASE_URL', env),
    platformUrl: required('PLATFORM_DATABASE_URL', env),
    sslMode: env.DATABASE_SSL_MODE === 'disable' ? 'disable' : 'require',
    sslCa: env.DATABASE_SSL_CA,
  };
  const urls = [
    ['DB_PROVISIONING_DATABASE_URL', config.provisioningUrl, 'postgres'],
    ['DB_MIGRATION_DATABASE_URL', config.migrationUrl, 'erp'],
    ['DATABASE_URL', config.runtimeUrl, 'erp_app'],
    ['PLATFORM_DATABASE_URL', config.platformUrl, 'erp_platform_executor'],
  ] as const;
  const parsed = urls.map(([label, value, expectedRole]) => {
    const url = parseDatabaseUrl(value, label);
    const role = decodeURIComponent(url.username);
    if (expectedRole && role !== expectedRole) {
      throw new Error(`${label} must use the dedicated ${expectedRole} role.`);
    }
    return { label, url, role, password: decodeURIComponent(url.password) };
  });
  const provisioningRole = parsed[0].role;
  if (['erp', 'erp_app', 'erp_platform_executor'].includes(provisioningRole)) {
    throw new Error(
      'DB_PROVISIONING_DATABASE_URL must use a privileged operator role, not an application or migration role.',
    );
  }
  if (new Set(parsed.map(({ password }) => password)).size !== parsed.length) {
    throw new Error('Provisioning, migration, runtime, and platform credentials must be separate.');
  }
  for (const { label, url } of parsed) {
    const database = decodeURIComponent(url.pathname.slice(1));
    if (url.hostname !== target.host || Number(url.port) !== target.port || database !== target.database) {
      throw new Error(
        `${label} must target ${target.host}:${target.port}/${target.database} for the ${profile} provisioning profile.`,
      );
    }
  }
  const firstUrl = parsed[0].url;
  const firstDatabase = decodeURIComponent(firstUrl.pathname.slice(1));
  const sameEndpoint = parsed.every(({ url }) => {
    const database = decodeURIComponent(url.pathname.slice(1));
    const host = url.hostname.toLowerCase().replace(/\.$/, '');
    const firstHost = firstUrl.hostname.toLowerCase().replace(/\.$/, '');
    return host === firstHost && Number(url.port) === Number(firstUrl.port) && database === firstDatabase;
  });
  if (!sameEndpoint) {
    throw new Error('All provisioning URLs must target the same explicit PostgreSQL host, port, and database.');
  }
  return config;
}

async function ensureProvisioningRole(
  client: ProvisioningQueryable,
  role: ProvisioningRole,
  password: string,
): Promise<void> {
  const attributes =
    role === 'erp'
      ? 'LOGIN NOSUPERUSER NOCREATEDB CREATEROLE NOREPLICATION NOBYPASSRLS'
      : 'LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS';
  const existing = await client.query<{ rolname: string }>('SELECT rolname FROM pg_roles WHERE rolname = $1', [role]);
  const passwordLiteral = await client.query<{ value: string }>('SELECT quote_literal($1) AS value', [password]);
  const literal = passwordLiteral.rows[0]?.value;
  if (!literal) throw new Error(`Unable to prepare credentials for the ${role} role.`);
  const operation = existing.rows.length === 0 ? 'CREATE ROLE' : 'ALTER ROLE';
  await client.query(`${operation} ${role} ${attributes} PASSWORD ${literal}`);
}

export async function ensureProvisioningRoles(
  client: ProvisioningQueryable,
  config: ProvisioningConfig,
): Promise<void> {
  const migrationPassword = decodeURIComponent(new URL(config.migrationUrl).password);
  const runtimePassword = decodeURIComponent(new URL(config.runtimeUrl).password);
  const platformPassword = decodeURIComponent(new URL(config.platformUrl).password);

  await client.query('BEGIN');
  try {
    await ensureProvisioningRole(client, 'erp', migrationPassword);
    await ensureProvisioningRole(client, 'erp_app', runtimePassword);
    await ensureProvisioningRole(client, 'erp_platform_executor', platformPassword);

    const databaseName = (await client.query<{ database: string }>('SELECT current_database() AS database')).rows[0]
      ?.database;
    if (!databaseName) throw new Error('Unable to determine the provisioning database name.');
    const quotedDatabaseName = `"${databaseName.replaceAll('"', '""')}"`;
    await client.query(`GRANT CONNECT, CREATE ON DATABASE ${quotedDatabaseName} TO erp`);
    await client.query(`GRANT CONNECT ON DATABASE ${quotedDatabaseName} TO erp_app, erp_platform_executor`);
    await client.query('GRANT USAGE, CREATE ON SCHEMA public TO erp');
    await client.query('COMMIT');
  } catch (error) {
    try {
      await client.query('ROLLBACK');
    } catch (rollbackError) {
      throw new AggregateError(
        [error, rollbackError],
        'Provisioning role setup failed and transaction rollback could not be confirmed.',
      );
    }
    throw error;
  }
}

async function bootstrapProvisioningRoles(config: ProvisioningConfig): Promise<void> {
  const client = new Client(createDatabaseClientOptions(config.provisioningUrl, config.sslMode, config.sslCa));
  try {
    await client.connect();
    await ensureProvisioningRoles(client, config);
  } finally {
    await client.end();
  }
}

async function inspectEndpoint(url: string, label: string, config: ProvisioningConfig) {
  const client = new Client(createDatabaseClientOptions(url, config.sslMode, config.sslCa));
  try {
    await client.connect();
    const result = await client.query<{
      database: string;
      role: string;
      server_version: string;
      server_version_num: string;
      server_address: string | null;
      server_port: number | null;
    }>(
      `SELECT current_database() AS database,
              current_user AS role,
              current_setting('server_version') AS server_version,
              current_setting('server_version_num') AS server_version_num,
              inet_server_addr()::text AS server_address,
              inet_server_port() AS server_port`,
    );
    const row = result.rows[0];
    if (!row) throw new Error(`Unable to inspect ${label} database endpoint.`);
    return row;
  } finally {
    await client.end();
  }
}

function assertEndpoint(
  endpoint: Awaited<ReturnType<typeof inspectEndpoint>>,
  label: string,
  expectedRole: string,
): void {
  if (endpoint.role !== expectedRole) {
    throw new Error(`${label} endpoint did not authenticate with its configured dedicated role.`);
  }
  const version = Number(endpoint.server_version_num);
  if (version < 180000 || version >= 190000) {
    throw new Error(`${label} endpoint is not running the PostgreSQL 18 project baseline.`);
  }
  if (!endpoint.server_address || !endpoint.server_port) {
    throw new Error(`${label} endpoint did not use an identifiable TCP connection.`);
  }
}

function assertSameServer(endpoints: Array<Awaited<ReturnType<typeof inspectEndpoint>>>): void {
  const first = endpoints[0];
  if (
    !first ||
    endpoints.some(
      (endpoint) =>
        endpoint.database !== first.database ||
        endpoint.server_address !== first.server_address ||
        endpoint.server_port !== first.server_port,
    )
  ) {
    throw new Error(
      'Provisioning, migration, runtime, and platform connections did not reach the same PostgreSQL endpoint.',
    );
  }
}

async function verifyRuntimeConnections(config: ProvisioningConfig): Promise<void> {
  const [runtime, platform] = await Promise.all([
    inspectEndpoint(config.runtimeUrl, 'runtime', config),
    inspectEndpoint(config.platformUrl, 'platform executor', config),
  ]);
  assertEndpoint(runtime, 'Runtime', 'erp_app');
  assertEndpoint(platform, 'Platform executor', 'erp_platform_executor');
  assertSameServer([runtime, platform]);
}

async function verifyProvisionedDatabase(config: ProvisioningConfig): Promise<void> {
  const client = new Client(createDatabaseClientOptions(config.provisioningUrl, config.sslMode, config.sslCa));
  try {
    await client.connect();

    const migration = await client.query<{ count: string }>(
      'SELECT count(*)::text AS count FROM public."__drizzle_migrations"',
    );
    if (Number(migration.rows[0]?.count ?? 0) < 1) {
      throw new Error('Database provisioning completed without recorded migrations.');
    }
    const roles = await client.query<{ rolname: string }>(
      `SELECT rolname
         FROM pg_roles
        WHERE rolname = ANY($1::text[])
        ORDER BY rolname`,
      [['erp_app', 'erp_platform_executor', 'erp_procedure_owner']],
    );
    if (roles.rows.length !== 3) {
      throw new Error('Database provisioning completed without all required dedicated roles.');
    }

    const platformAdmin = await client.query<{ count: string }>(
      `SELECT count(*)::text AS count
         FROM platform_memberships
        WHERE status = 'active'`,
    );
    if (Number(platformAdmin.rows[0]?.count ?? 0) < 1) {
      throw new Error('Database provisioning completed without an active platform administrator.');
    }

    const sessionRls = await client.query<{ relrowsecurity: boolean; relforcerowsecurity: boolean }>(
      `SELECT relrowsecurity, relforcerowsecurity
         FROM pg_class
         JOIN pg_namespace ON pg_namespace.oid = pg_class.relnamespace
        WHERE pg_namespace.nspname = 'public'
          AND pg_class.relname = 'user_sessions'`,
    );
    if (sessionRls.rows.length !== 1 || !sessionRls.rows[0].relrowsecurity || !sessionRls.rows[0].relforcerowsecurity) {
      throw new Error('user_sessions RLS/FORCE RLS is not enabled after provisioning.');
    }
  } finally {
    await client.end();
  }
}

function createProvisioningOperations(config: ProvisioningConfig): ProvisioningSequenceOperations {
  return {
    preflight: async () => {
      console.log('==> Database provisioning: read-only provisioning endpoint preflight');
      const provisioning = await inspectEndpoint(config.provisioningUrl, 'provisioning', config);
      assertEndpoint(provisioning, 'Provisioning', decodeURIComponent(new URL(config.provisioningUrl).username));
      const configuredDatabase = decodeURIComponent(new URL(config.provisioningUrl).pathname.slice(1));
      if (provisioning.database !== configuredDatabase) {
        throw new Error('Provisioning endpoint did not connect to its configured database.');
      }

      console.log(
        `Database ${provisioning.database} / PostgreSQL ${provisioning.server_version} read-only preflight passed.`,
      );
    },
    establishRoles: async () => {
      console.log('==> Database provisioning: establish restricted roles and credentials');
      await bootstrapProvisioningRoles(config);
    },
    verifyRoleConnections: async () => {
      console.log('==> Database provisioning: verify all configured role connections');
      const [provisioning, migration, runtime, platform] = await Promise.all([
        inspectEndpoint(config.provisioningUrl, 'provisioning', config),
        inspectEndpoint(config.migrationUrl, 'migration', config),
        inspectEndpoint(config.runtimeUrl, 'runtime', config),
        inspectEndpoint(config.platformUrl, 'platform executor', config),
      ]);

      assertEndpoint(provisioning, 'Provisioning', decodeURIComponent(new URL(config.provisioningUrl).username));
      assertEndpoint(migration, 'Migration', 'erp');
      assertEndpoint(runtime, 'Runtime', 'erp_app');
      assertEndpoint(platform, 'Platform executor', 'erp_platform_executor');
      assertSameServer([provisioning, migration, runtime, platform]);

      console.log(
        `Provisioning role: ${provisioning.role}; migration role: ${migration.role}; runtime role: ${runtime.role}`,
      );
    },
    migrate: async () => {
      console.log('==> Database provisioning: migrations');
      await runMigrations(config.migrationUrl, config.sslMode, config.sslCa);
    },
    securityBootstrap: async () => {
      console.log('==> Database provisioning: security/RLS bootstrap');
      await runPlatformSecurityBootstrapFromUrl(config.provisioningUrl, config.sslMode, config.sslCa);
    },
    verifyRuntimeConnections: async () => {
      console.log('==> Database provisioning: verify runtime and platform executor connections');
      await verifyRuntimeConnections(config);
    },
    seedPlatformAdmin: async () => {
      console.log('==> Database provisioning: platform administrator bootstrap');
      await seedPlatformAdmin(config.provisioningUrl, config.sslMode, config.sslCa);
    },
    finalVerification: async () => {
      console.log('==> Database provisioning: final verification');
      await verifyRuntimeConnections(config);
      await verifyProvisionedDatabase(config);
    },
  };
}

export async function provisionDatabase(): Promise<void> {
  loadLocalEnvironment('development');
  await executeProvisioningFromEnvironment(process.env, createProvisioningOperations);
  console.log('==> Database provisioning completed successfully.');
}

function safeProvisioningError(error: unknown): string {
  let message = error instanceof Error ? error.message : 'Unexpected provisioning failure.';
  message = message.replace(/postgres(?:ql)?:\/\/[^\s'")]+/gi, '[redacted PostgreSQL URL]');
  for (const [name, value] of Object.entries(process.env)) {
    if (!value || (!name.includes('PASSWORD') && !name.includes('SECRET') && !name.endsWith('_URL'))) continue;
    message = message.replaceAll(value, '[redacted]');
    if (name.endsWith('_URL')) {
      try {
        const url = new URL(value);
        if (url.password) {
          message = message.replaceAll(url.password, '[redacted]');
          const password = decodeURIComponent(url.password);
          if (password) message = message.replaceAll(password, '[redacted]');
        }
      } catch {
        message = message.replaceAll(value, '[redacted]');
      }
    }
  }
  return message.replace(/postgres(?:ql)?:\/\/[^\s'")]+/gi, '[redacted PostgreSQL URL]');
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  provisionDatabase().catch((error: unknown) => {
    console.error('Database provisioning failed:', safeProvisioningError(error));
    process.exitCode = 1;
  });
}
