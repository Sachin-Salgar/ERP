import { beforeAll } from 'vitest';

import { loadLocalEnvironment } from '../../src/config/environment.js';
import { runMigrations } from '../../src/infrastructure/database/migrate.js';
import { ensureProvisioningRoles } from '../../src/infrastructure/database/provision.js';
import { runPlatformSecurityBootstrap } from '../../src/infrastructure/database/platform-security.js';
import { assertIntegrationSchemaReady, executeIntegrationSetupSequence } from '../helpers/integration-setup.js';
import {
  connectVerifiedIntegrationAdmin,
  resolveIntegrationTarget,
  verifyIntegrationRoleConnection,
} from '../helpers/integration-target.js';

loadLocalEnvironment('integration');

beforeAll(async () => {
  const target = resolveIntegrationTarget();
  const { client, identity } = await connectVerifiedIntegrationAdmin(target);
  let adminConnectionClosed = false;

  try {
    const applicationPassword = decodeURIComponent(target.testUrl.password);
    const platformPassword = decodeURIComponent(target.platformUrl.password);
    const configuredRolePassword = process.env.SECURITY_ROLE_PASSWORD?.trim();
    if (configuredRolePassword && configuredRolePassword !== applicationPassword) {
      throw new Error('SECURITY_ROLE_PASSWORD must match the password configured in TEST_DATABASE_URL.');
    }

    process.env.INTEGRATION_APPLICATION_DATABASE_URL = target.testUrl.toString();
    process.env.INTEGRATION_PLATFORM_DATABASE_URL = target.platformUrl.toString();

    await executeIntegrationSetupSequence(process.env.SKIP_INTEGRATION_MIGRATIONS === 'true', {
      assertExistingSchemaReady: () => assertIntegrationSchemaReady(client),
      establishRoles: async () => {
        if (target.mode === 'local') {
          await verifyIntegrationRoleConnection(target, target.migrationUrl, 'erp', identity);
          await verifyIntegrationRoleConnection(target, target.testUrl, 'erp_app', identity);
          await verifyIntegrationRoleConnection(target, target.platformUrl, 'erp_platform_executor', identity);
          return;
        }

        await ensureProvisioningRoles(client, {
          provisioningUrl: target.adminUrl.toString(),
          migrationUrl: target.migrationUrl.toString(),
          runtimeUrl: target.testUrl.toString(),
          platformUrl: target.platformUrl.toString(),
          sslMode: 'disable',
        });
      },
      migrate: () => runMigrations(target.migrationUrl.toString(), 'disable'),
      bootstrap: async () => {
        await client.query(`SELECT pg_advisory_lock(hashtext('new-erp-final:integration-role-setup'))`);
        try {
          await runPlatformSecurityBootstrap(client, { requireErp: true });

          if (target.mode === 'ci') {
            for (const [role, password] of [
              ['erp_app', applicationPassword],
              ['erp_platform_executor', platformPassword],
            ]) {
              const passwordStatement = await client.query<{ statement: string }>(
                `SELECT format('ALTER ROLE %I LOGIN PASSWORD %L', $1::text, $2::text) AS statement`,
                [role, password],
              );
              const statement = passwordStatement.rows[0]?.statement;
              if (!statement) throw new Error(`Unable to prepare credentials for the ${role} integration role.`);
              await client.query(statement);
            }
          }
        } finally {
          await client.query(`SELECT pg_advisory_unlock(hashtext('new-erp-final:integration-role-setup'))`);
        }
      },
      verifyRuntimeRoles: async () => {
        await client.end();
        adminConnectionClosed = true;
        await verifyIntegrationRoleConnection(target, target.testUrl, 'erp_app', identity);
        await verifyIntegrationRoleConnection(target, target.platformUrl, 'erp_platform_executor', identity);
      },
    });
  } finally {
    if (!adminConnectionClosed) await client.end();
  }
});
