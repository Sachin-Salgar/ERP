import dotenv from 'dotenv';
import { randomBytes } from 'node:crypto';
import { beforeAll } from 'vitest';
import { Pool } from 'pg';

import { resolveDatabaseUrl } from '../../src/config/schema.js';
import { runMigrations } from '../../src/infrastructure/database/migrate.js';
import { resolveIntegrationAdminDatabaseUrl } from './database.js';
import { runPlatformSecurityBootstrap } from '../../src/infrastructure/database/platform-security.js';

dotenv.config({ path: '.env.local', override: true });

beforeAll(async () => {
  if (process.env.SKIP_INTEGRATION_MIGRATIONS === 'true') return;
  const applicationUrl = new URL(resolveDatabaseUrl(process.env, { forTest: true }));
  if (applicationUrl.username !== 'erp_app') {
    throw new Error('TEST_DATABASE_URL must use the restricted erp_app role for PostgreSQL integration tests.');
  }
  const targetAdminUrl = resolveIntegrationAdminDatabaseUrl();
  const password = process.env.SECURITY_ROLE_PASSWORD ?? randomBytes(24).toString('base64url');
  process.env.SECURITY_ROLE_PASSWORD = password;
  applicationUrl.password = password;

  await runMigrations(targetAdminUrl, 'disable');

  const pool = new Pool({ connectionString: targetAdminUrl, ssl: false });
  const client = await pool.connect();
  try {
    await client.query(`SELECT pg_advisory_lock(hashtext('new-erp-final:integration-role-setup'))`);
    await runPlatformSecurityBootstrap(client);

    for (const role of ['erp_app', 'erp_platform_executor']) {
      const passwordStatement = await client.query<{ statement: string }>(
        `SELECT format('ALTER ROLE %I LOGIN PASSWORD %L', $1::text, $2::text) AS statement`,
        [role, password],
      );
      await client.query(passwordStatement.rows[0].statement);
    }

    await client.query(`SELECT pg_advisory_unlock(hashtext('new-erp-final:integration-role-setup'))`);
  } finally {
    client.release();
    await pool.end();
  }

  const platformUrl = new URL(applicationUrl);
  platformUrl.username = 'erp_platform_executor';
  platformUrl.password = password;
  process.env.INTEGRATION_APPLICATION_DATABASE_URL = applicationUrl.toString();
  process.env.INTEGRATION_PLATFORM_DATABASE_URL = platformUrl.toString();
});
