import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Pool } from 'pg';
import { v7 as uuidV7 } from 'uuid';

import { resolveDatabaseUrl } from '../../src/config/schema.js';
import { PostgresPlatformRepository } from '../../src/infrastructure/database/repositories/postgres-platform-repository.js';
import { PlatformBootstrapService } from '../../src/application/services/platform-bootstrap-service.js';
import { TenantBootstrapService } from '../../src/application/services/tenant-bootstrap-service.js';
import { BcryptPasswordHasher } from '../../src/infrastructure/security/bcrypt-password-hasher.js';
import { createIntegrationFixturePool } from './database.js';

async function sourceText(directory: string): Promise<string> {
  const files = await readdir(directory, { withFileTypes: true });
  let result = '';
  for (const file of files) {
    const path = join(directory, file.name);
    if (file.isDirectory()) result += await sourceText(path);
    else if (file.name.endsWith('.ts') || file.name.endsWith('.dart')) result += await readFile(path, 'utf8');
  }
  return result;
}

describe('machine-derived permission inventory', () => {
  let pool: Pool;
  let source = '';

  beforeAll(async () => {
    pool = createIntegrationFixturePool();
    await new PlatformBootstrapService(new PostgresPlatformRepository(pool)).seedReferenceData();
    source = await sourceText(join(process.cwd(), 'src'));
  });

  afterAll(async () => pool.end());

  it('has an enforcement reference for every active catalog permission', async () => {
    const result = await pool.query<{
      permissionKey: string;
      moduleCode: string;
      resource: string;
      action: string;
      scope: string;
    }>(
      `SELECT permission_key AS "permissionKey", module_code AS "moduleCode", resource, action, scope FROM permissions
       UNION ALL
       SELECT permission_key AS "permissionKey", module_code AS "moduleCode", resource, action, scope FROM platform_permissions WHERE is_system = true`,
    );
    const missing = result.rows.filter((permission) => {
      if (source.includes(`'${permission.permissionKey}'`) || source.includes(`"${permission.permissionKey}"`))
        return false;
      const prefix = `${permission.moduleCode}.${permission.resource}`;
      return !source.includes(prefix) && !source.includes(`resource: '${permission.resource}'`);
    });
    expect({ total: result.rowCount, missing: missing.map((permission) => permission.permissionKey) }).toEqual({
      total: result.rowCount,
      missing: [],
    });
  });

  it('groups tenant Workflow permissions under the separately catalogued Workflow module', async () => {
    const result = await pool.query<{ permissionKey: string; moduleCode: string }>(
      `SELECT permission_key AS "permissionKey", module_code AS "moduleCode"
         FROM permissions
        WHERE permission_key LIKE 'workflow.%'
        ORDER BY permission_key`,
    );
    expect(result.rows).toEqual([
      { permissionKey: 'workflow.configuration.manage', moduleCode: 'workflow' },
      { permissionKey: 'workflow.definition.create', moduleCode: 'workflow' },
      { permissionKey: 'workflow.definition.publish', moduleCode: 'workflow' },
      { permissionKey: 'workflow.definition.read', moduleCode: 'workflow' },
      { permissionKey: 'workflow.task.decide', moduleCode: 'workflow' },
      { permissionKey: 'workflow.task.read', moduleCode: 'workflow' },
    ]);

    const module = await pool.query<{ isCore: boolean }>(
      `SELECT is_core AS "isCore" FROM modules WHERE code = 'workflow'`,
    );
    expect(module.rows).toEqual([{ isCore: false }]);
  });

  it('enables only core catalog modules for a newly bootstrapped tenant', async () => {
    const suffix = uuidV7().replaceAll('-', '');
    const slug = `module-default-${suffix}`;
    const tenant = await new TenantBootstrapService(
      new PostgresPlatformRepository(pool),
      new BcryptPasswordHasher(),
    ).bootstrapTenant({
      tenant: { name: `Module Default ${suffix}`, subdomain: slug, slug },
      branch: { code: 'HQ', name: 'Headquarters' },
      administrator: {
        username: `module-admin-${suffix}`,
        email: `module-admin-${suffix}@example.com`,
        password: 'ModuleDefaultsPassword123!',
      },
      role: { code: `module-admin-${suffix}`, name: 'Tenant Administrator' },
      permissions: ['branch.read'],
      subscriptionPlanName: 'Starter',
    });

    const result = await pool.query<{ code: string; isCore: boolean; enabled: boolean }>(
      `SELECT m.code, m.is_core AS "isCore", COALESCE(tm.enabled, false) AS enabled
         FROM modules m
         LEFT JOIN tenant_modules tm ON tm.module_id = m.id AND tm.tenant_id = $1
        ORDER BY m.code`,
      [tenant.tenantId],
    );
    const coreCodes = result.rows.filter((module) => module.isCore).map((module) => module.code);
    const optionalCodes = result.rows.filter((module) => !module.isCore).map((module) => module.code);
    const enabledCodes = result.rows.filter((module) => module.enabled).map((module) => module.code);

    expect(coreCodes.length).toBeGreaterThan(0);
    expect(optionalCodes.length).toBeGreaterThan(0);
    expect(enabledCodes).toEqual(coreCodes);
    expect(result.rows.find((module) => module.code === 'workflow')).toMatchObject({ isCore: false, enabled: false });
    expect(result.rows.find((module) => module.code === 'hr')).toMatchObject({ isCore: false, enabled: false });
  });
});

