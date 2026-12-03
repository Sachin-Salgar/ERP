import { randomBytes } from 'node:crypto';
import type { Client } from 'pg';
import { v7 as uuidV7 } from 'uuid';

import {
  renderPlatformSecuritySqlForRoles,
  type PlatformSecurityTestRoleNames,
} from '../../src/infrastructure/database/platform-security.js';

export type IntegrationSecurityFixture = {
  suffix: string;
  databaseName: string;
  roleNames: PlatformSecurityTestRoleNames;
  reverseMembershipRole: string;
  bootstrapMembershipRole: string;
  passwords: {
    migration: string;
    application: string;
    platformExecutor: string;
  };
};

export function createIntegrationSecurityFixture(databasePrefix: string): IntegrationSecurityFixture {
  const suffix = uuidV7().replaceAll('-', '');
  return {
    suffix,
    databaseName: `${databasePrefix}_${suffix}`,
    roleNames: {
      migration: `erp_test_migration_${suffix}`,
      application: `erp_test_app_${suffix}`,
      platformExecutor: `erp_test_executor_${suffix}`,
      procedureOwner: `erp_test_owner_${suffix}`,
    },
    reverseMembershipRole: `erp_test_reverse_${suffix}`,
    bootstrapMembershipRole: `erp_test_member_${suffix}`,
    passwords: {
      migration: randomBytes(24).toString('base64url'),
      application: randomBytes(24).toString('base64url'),
      platformExecutor: randomBytes(24).toString('base64url'),
    },
  };
}

export function mapIntegrationSecuritySql(
  sql: string,
  roleNames: PlatformSecurityTestRoleNames,
): string {
  return renderPlatformSecuritySqlForRoles(sql, roleNames);
}

export function integrationRoleUrl(
  baseUrl: URL,
  databaseName: string,
  roleName: string,
  password: string,
): string {
  const url = new URL(baseUrl);
  url.pathname = `/${databaseName}`;
  url.username = roleName;
  url.password = password;
  return url.toString();
}

export async function setIntegrationTestRolePassword(
  client: Pick<Client, 'query'>,
  roleName: string,
  password: string,
): Promise<void> {
  if (!/^erp_test_[a-z0-9_]{1,53}$/.test(roleName)) {
    throw new Error('Temporary integration role names must use the erp_test_* prefix.');
  }
  const result = await client.query<{ statement: string }>(
    `SELECT format('ALTER ROLE %I PASSWORD %L', $1::text, $2::text) AS statement`,
    [roleName, password],
  );
  const statement = result.rows[0]?.statement;
  if (!statement) throw new Error('Unable to prepare a temporary integration role credential.');
  await client.query(statement);
}

export async function removeCanonicalLifecycleFunctionGrantsFromDisposableDatabase(
  client: Pick<Client, 'query'>,
): Promise<void> {
  await client.query(`
    REVOKE ALL PRIVILEGES ON FUNCTION public.platform_update_tenant_status(uuid, text)
      FROM erp, erp_app, erp_platform_executor, erp_procedure_owner;
    REVOKE ALL PRIVILEGES ON FUNCTION public.platform_delete_tenant(uuid)
      FROM erp, erp_app, erp_platform_executor, erp_procedure_owner;
  `);
}
