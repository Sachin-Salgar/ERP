import { Client } from 'pg';

export type IntegrationMode = 'local' | 'ci';

export type IntegrationTarget = {
  mode: IntegrationMode;
  testUrl: URL;
  adminUrl: URL;
  migrationUrl: URL;
  platformUrl: URL;
  expectedHost: string;
  expectedPort: number;
  expectedDatabase: string;
  expectedSystemIdentifier: string;
};

export type IntegrationClusterInfo = {
  database: string;
  role: string;
  serverVersionNumber: number;
  serverAddress: string | null;
  serverPort: number | null;
  systemIdentifier: string;
};

export type IntegrationRoleInfo = {
  database: string;
  role: string;
  serverAddress: string | null;
  serverPort: number | null;
};

export type VerifiedIntegrationConnection = {
  client: Client;
  identity: IntegrationClusterInfo;
};

const localTarget = {
  host: '127.0.0.1',
  port: 5433,
  database: 'newerp_test',
} as const;

const genericPostgresEnvironment = [
  'PGHOST',
  'PGHOSTADDR',
  'PGPORT',
  'PGDATABASE',
  'PGUSER',
  'PGPASSWORD',
  'PGPASSFILE',
  'PGSERVICE',
  'PGSERVICEFILE',
  'PGOPTIONS',
  'PGSSLMODE',
  'PGSSLROOTCERT',
  'PGTARGETSESSIONATTRS',
] as const;

function required(name: string, env: NodeJS.ProcessEnv): string {
  const value = env[name]?.trim();
  if (!value) throw new Error(`${name} is required for PostgreSQL integration tests.`);
  return value;
}

function parseDatabaseUrl(value: string, name: string): URL {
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
      `${name} must be a PostgreSQL URL with an explicit TCP host, port, database, username, and password and no connection options.`,
    );
  }
}

function parsePort(value: string, name: string): number {
  const port = Number(value);
  if (!/^\d+$/.test(value) || !Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`${name} must be an explicit TCP port between 1 and 65535.`);
  }
  return port;
}

function configuredDatabaseUrls(env: NodeJS.ProcessEnv): Array<{ name: string; url: URL }> {
  return [
    'DATABASE_URL',
    'DB_PROVISIONING_DATABASE_URL',
    'DB_MIGRATION_DATABASE_URL',
    'PLATFORM_DATABASE_URL',
    'DATABASE_DOCKER_URL',
    'PLATFORM_DATABASE_DOCKER_URL',
  ].flatMap((name) => {
    const value = env[name]?.trim();
    return value ? [{ name, url: parseDatabaseUrl(value, name) }] : [];
  });
}

function assertNoGenericPostgresEnvironment(env: NodeJS.ProcessEnv): void {
  const present = genericPostgresEnvironment.find((name) => env[name]?.trim());
  if (present) {
    throw new Error(
      `${present} is not accepted for integration tests; configure the explicit integration URLs instead.`,
    );
  }
}

export function resolveIntegrationTarget(env: NodeJS.ProcessEnv = process.env): IntegrationTarget {
  const mode = required('INTEGRATION_MODE', env);
  if (mode !== 'local' && mode !== 'ci') {
    throw new Error('INTEGRATION_MODE must be explicitly set to local or ci.');
  }
  if (mode === 'local' && env.CI?.toLowerCase() === 'true') {
    throw new Error('INTEGRATION_MODE=local is not accepted in CI.');
  }
  if (mode === 'ci' && env.CI?.toLowerCase() !== 'true') {
    throw new Error('INTEGRATION_MODE=ci requires CI=true.');
  }
  assertNoGenericPostgresEnvironment(env);

  const expectedHost = required('INTEGRATION_EXPECTED_HOST', env);
  const expectedPort = parsePort(required('INTEGRATION_EXPECTED_PORT', env), 'INTEGRATION_EXPECTED_PORT');
  const expectedDatabase = required('INTEGRATION_EXPECTED_DATABASE', env);
  const expectedSystemIdentifier = required('INTEGRATION_EXPECTED_SYSTEM_IDENTIFIER', env);

  if (!/^\d+$/.test(expectedSystemIdentifier) || /^0+$/.test(expectedSystemIdentifier)) {
    throw new Error('INTEGRATION_EXPECTED_SYSTEM_IDENTIFIER must be the pinned numeric PostgreSQL system identifier.');
  }
  if (!/^[a-zA-Z0-9_]+$/.test(expectedDatabase)) {
    throw new Error('INTEGRATION_EXPECTED_DATABASE must be a simple database identifier.');
  }

  if (mode === 'local') {
    if (
      expectedHost !== localTarget.host ||
      expectedPort !== localTarget.port ||
      expectedDatabase !== localTarget.database
    ) {
      throw new Error(
        'Local integration tests require 127.0.0.1:5433/newerp_test, separate from development PostgreSQL.',
      );
    }
  } else {
    const serviceHost = required('INTEGRATION_SERVICE_HOST', env);
    const servicePort = parsePort(required('INTEGRATION_SERVICE_PORT', env), 'INTEGRATION_SERVICE_PORT');
    const serviceDatabase = required('INTEGRATION_SERVICE_DATABASE', env);
    if (expectedHost !== serviceHost || expectedPort !== servicePort || expectedDatabase !== serviceDatabase) {
      throw new Error(
        'Integration URLs must match the explicitly configured CI PostgreSQL service endpoint and database.',
      );
    }
  }

  const testUrl = parseDatabaseUrl(required('TEST_DATABASE_URL', env), 'TEST_DATABASE_URL');
  const adminUrl = parseDatabaseUrl(required('INTEGRATION_ADMIN_DATABASE_URL', env), 'INTEGRATION_ADMIN_DATABASE_URL');
  const migrationUrl = parseDatabaseUrl(
    required('INTEGRATION_MIGRATION_DATABASE_URL', env),
    'INTEGRATION_MIGRATION_DATABASE_URL',
  );
  const platformUrl = parseDatabaseUrl(
    required('INTEGRATION_PLATFORM_DATABASE_URL', env),
    'INTEGRATION_PLATFORM_DATABASE_URL',
  );
  const urls = [
    ['TEST_DATABASE_URL', testUrl, 'erp_app'],
    ['INTEGRATION_ADMIN_DATABASE_URL', adminUrl, undefined],
    ['INTEGRATION_MIGRATION_DATABASE_URL', migrationUrl, 'erp'],
    ['INTEGRATION_PLATFORM_DATABASE_URL', platformUrl, 'erp_platform_executor'],
  ] as const;

  for (const [name, url, expectedRole] of urls) {
    if (
      url.hostname !== expectedHost ||
      Number(url.port) !== expectedPort ||
      decodeURIComponent(url.pathname.slice(1)) !== expectedDatabase
    ) {
      throw new Error(`${name} must target the configured integration endpoint and database.`);
    }
    if (expectedRole && decodeURIComponent(url.username) !== expectedRole) {
      throw new Error(`${name} must use the dedicated ${expectedRole} role.`);
    }
  }
  if (decodeURIComponent(adminUrl.username) === 'erp_app') {
    throw new Error('INTEGRATION_ADMIN_DATABASE_URL must use a separate administrative role.');
  }
  const integrationPasswords = [testUrl, adminUrl, migrationUrl, platformUrl].map((url) =>
    decodeURIComponent(url.password),
  );
  if (new Set(integrationPasswords).size !== integrationPasswords.length) {
    throw new Error('Integration application, administrative, migration, and platform credentials must be separate.');
  }
  if (
    (env.INTEGRATION_POSTGRES_USER && env.INTEGRATION_POSTGRES_USER !== decodeURIComponent(adminUrl.username)) ||
    (env.INTEGRATION_POSTGRES_PASSWORD &&
      env.INTEGRATION_POSTGRES_PASSWORD !== decodeURIComponent(adminUrl.password)) ||
    (env.INTEGRATION_POSTGRES_DB && env.INTEGRATION_POSTGRES_DB !== expectedDatabase)
  ) {
    throw new Error('Integration URLs must match the dedicated PostgreSQL instance initialization settings.');
  }
  if (env.SECURITY_ROLE_PASSWORD && env.SECURITY_ROLE_PASSWORD !== decodeURIComponent(testUrl.password)) {
    throw new Error('SECURITY_ROLE_PASSWORD must match the configured TEST_DATABASE_URL password.');
  }

  const configuredUrls = configuredDatabaseUrls(env);
  const ciRoleUrls: Record<string, URL> = {
    DATABASE_URL: testUrl,
    DB_PROVISIONING_DATABASE_URL: adminUrl,
    DB_MIGRATION_DATABASE_URL: migrationUrl,
    PLATFORM_DATABASE_URL: platformUrl,
  };
  for (const { name, url } of configuredUrls) {
    const sameEndpoint =
      url.hostname === expectedHost &&
      Number(url.port) === expectedPort &&
      decodeURIComponent(url.pathname.slice(1)) === expectedDatabase;
    if (mode === 'ci' && !sameEndpoint) {
      throw new Error(`${name} must target the explicitly configured CI integration service.`);
    }
    if (mode === 'ci' && ciRoleUrls[name] && url.href !== ciRoleUrls[name].href) {
      throw new Error(`${name} must match its explicitly configured integration role URL.`);
    }
    if (mode === 'local' && url.hostname === expectedHost && Number(url.port) === expectedPort) {
      throw new Error(`${name} points to the local integration endpoint; use TEST_DATABASE_URL for integration tests.`);
    }
    if (
      mode === 'local' &&
      [testUrl, adminUrl, migrationUrl, platformUrl].some(
        (integrationUrl) => decodeURIComponent(url.password) === decodeURIComponent(integrationUrl.password),
      )
    ) {
      throw new Error('Integration credentials must not be shared with configured development database credentials.');
    }
  }
  if (
    mode === 'local' &&
    env.POSTGRES_PASSWORD &&
    [testUrl, adminUrl, migrationUrl, platformUrl].some(
      (integrationUrl) => env.POSTGRES_PASSWORD === decodeURIComponent(integrationUrl.password),
    )
  ) {
    throw new Error('Integration credentials must not be shared with the development PostgreSQL container credential.');
  }

  return {
    mode,
    testUrl,
    adminUrl,
    migrationUrl,
    platformUrl,
    expectedHost,
    expectedPort,
    expectedDatabase,
    expectedSystemIdentifier,
  };
}

export function assertIntegrationClusterInfo(target: IntegrationTarget, info: IntegrationClusterInfo): void {
  if (
    info.database !== target.expectedDatabase ||
    info.role !== decodeURIComponent(target.adminUrl.username) ||
    info.serverVersionNumber < 180000 ||
    info.serverVersionNumber >= 190000 ||
    info.systemIdentifier !== target.expectedSystemIdentifier ||
    !info.serverAddress ||
    !info.serverPort
  ) {
    throw new Error('Configured integration PostgreSQL identity does not match the pinned PostgreSQL 18 target.');
  }
}

export function assertIntegrationRoleInfo(
  target: IntegrationTarget,
  expectedRole: 'erp' | 'erp_app' | 'erp_platform_executor',
  cluster: Pick<IntegrationClusterInfo, 'serverAddress' | 'serverPort'>,
  info: IntegrationRoleInfo,
): void {
  if (
    info.database !== target.expectedDatabase ||
    info.role !== expectedRole ||
    info.serverAddress !== cluster.serverAddress ||
    info.serverPort !== cluster.serverPort
  ) {
    throw new Error(`${expectedRole} did not connect to the verified integration PostgreSQL cluster.`);
  }
}

export async function connectVerifiedIntegrationAdmin(
  target: IntegrationTarget = resolveIntegrationTarget(),
): Promise<VerifiedIntegrationConnection> {
  const client = new Client({
    connectionString: target.adminUrl.toString(),
    ssl: false,
    connectionTimeoutMillis: 5000,
  });
  try {
    await client.connect();
    const result = await client.query<{
      database: string;
      role: string;
      server_version_num: string;
      server_address: string | null;
      server_port: number | null;
      system_identifier: string;
    }>(
      `SELECT current_database() AS database,
              current_user AS role,
              current_setting('server_version_num') AS server_version_num,
              inet_server_addr()::text AS server_address,
              inet_server_port() AS server_port,
              (SELECT system_identifier::text FROM pg_control_system()) AS system_identifier`,
    );
    const row = result.rows[0];
    if (!row)
      throw new Error('Configured integration PostgreSQL identity does not match the pinned PostgreSQL 18 target.');
    const identity: IntegrationClusterInfo = {
      database: row.database,
      role: row.role,
      serverVersionNumber: Number(row.server_version_num),
      serverAddress: row.server_address,
      serverPort: row.server_port,
      systemIdentifier: row.system_identifier,
    };
    assertIntegrationClusterInfo(target, identity);
    return { client, identity };
  } catch (error) {
    await client.end().catch(() => undefined);
    if (error instanceof Error && error.message.startsWith('Configured integration PostgreSQL identity')) {
      throw error;
    }
    throw new Error(
      'Unable to verify the integration PostgreSQL system identifier. Use the configured service administrative connection with existing pg_control_system() access.',
    );
  }
}

export async function verifyIntegrationRoleConnection(
  target: IntegrationTarget,
  connectionUrl: URL,
  expectedRole: 'erp' | 'erp_app' | 'erp_platform_executor',
  cluster: Pick<IntegrationClusterInfo, 'serverAddress' | 'serverPort'>,
): Promise<void> {
  const expectedUrl =
    expectedRole === 'erp' ? target.migrationUrl : expectedRole === 'erp_app' ? target.testUrl : target.platformUrl;
  if (connectionUrl.href !== expectedUrl.href) {
    throw new Error(`${expectedRole} connection URL is not the explicitly configured integration URL.`);
  }
  const client = new Client({
    connectionString: connectionUrl.toString(),
    ssl: false,
    connectionTimeoutMillis: 5000,
  });
  try {
    await client.connect();
    const result = await client.query<IntegrationRoleInfo>(
      `SELECT current_database() AS database,
              current_user AS role,
              inet_server_addr()::text AS "serverAddress",
              inet_server_port() AS "serverPort"`,
    );
    const identity = result.rows[0];
    if (!identity) throw new Error(`${expectedRole} did not connect to the verified integration PostgreSQL cluster.`);
    assertIntegrationRoleInfo(target, expectedRole, cluster, identity);
  } catch (error) {
    if (error instanceof Error && error.message.startsWith(`${expectedRole} did not connect`)) {
      throw error;
    }
    throw new Error(`Unable to verify the ${expectedRole} connection to the integration PostgreSQL cluster.`);
  } finally {
    await client.end();
  }
}
