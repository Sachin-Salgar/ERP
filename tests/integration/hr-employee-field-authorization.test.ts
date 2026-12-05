import { afterAll, describe, expect, it } from 'vitest';
import {
  closeFixture,
  enableTenantModulesForFixture,
  fixture,
  headers,
  login,
  seed,
} from './authorization-proof-fixtures.js';
import { TenantBootstrapService } from '../../src/application/services/tenant-bootstrap-service.js';
import { PostgresPlatformRepository } from '../../src/infrastructure/database/repositories/postgres-platform-repository.js';
import { BcryptPasswordHasher } from '../../src/infrastructure/security/bcrypt-password-hasher.js';

describe('HR employee field authorization proof', () => {
  let value: Awaited<ReturnType<typeof fixture>>;

  afterAll(async () => {
    if (value) await closeFixture(value);
  });

  it('denies unauthorized personal-field writes and audits authorized edits and reads', async () => {
    value = await fixture();
    const bootstrap = new TenantBootstrapService(
      new PostgresPlatformRepository(value.pool),
      new BcryptPasswordHasher(),
    );
    const basePermissions = ['branch.read', 'hr.employee.create', 'hr.employee.read', 'hr.employee.update'];
    const restrictedSeed = seed('HR Personal Restricted', basePermissions);
    const authorizedSeed = seed('HR Personal Authorized', [
      ...basePermissions,
      'hr.employee.personal.read',
      'hr.employee.personal.update',
    ]);
    const restricted = await bootstrap.bootstrapTenant(restrictedSeed);
    const authorized = await bootstrap.bootstrapTenant(authorizedSeed);
    await enableTenantModulesForFixture(value.pool, restricted.tenantId, ['hr']);
    await enableTenantModulesForFixture(value.pool, authorized.tenantId, ['hr']);
    const restrictedToken = await login(value.app, restrictedSeed, restricted.tenantId);
    const authorizedToken = await login(value.app, authorizedSeed, authorized.tenantId);

    const createEmployee = async (
      tenantId: string,
      branchId: string,
      token: string,
      employeeNo: string,
    ): Promise<string> => {
      const response = await value.app.inject({
        method: 'POST',
        url: '/api/v1/hr/employees',
        headers: headers(token, tenantId),
        payload: {
          employee_no: employeeNo,
          first_name: 'Field',
          last_name: 'Authorization',
          joining_date: '2026-04-01',
          employment_status: 'ACTIVE',
          employment_type: 'PERMANENT',
          branch_id: branchId,
        },
      });
      expect(response.statusCode).toBe(200);
      return response.json().record.id as string;
    };

    const restrictedEmployeeId = await createEmployee(
      restricted.tenantId,
      restricted.branchId,
      restrictedToken,
      'EMP-RESTRICTED',
    );
    const deniedUpdate = await value.app.inject({
      method: 'PATCH',
      url: `/api/v1/hr/employees/${restrictedEmployeeId}`,
      headers: headers(restrictedToken, restricted.tenantId),
      payload: { personal_email: 'restricted@example.com' },
    });
    expect(deniedUpdate.statusCode).toBe(403);
    const restrictedRead = await value.app.inject({
      method: 'GET',
      url: `/api/v1/hr/employees/${restrictedEmployeeId}`,
      headers: headers(restrictedToken, restricted.tenantId),
    });
    expect(restrictedRead.statusCode).toBe(200);
    expect(restrictedRead.json().record).not.toHaveProperty('personal_email');
    const restrictedStoredValue = await value.adminPool.query<{ personal_email: string | null }>(
      'SELECT personal_email FROM public.hr_employees WHERE tenant_id=$1 AND id=$2',
      [restricted.tenantId, restrictedEmployeeId],
    );
    expect(restrictedStoredValue.rows[0].personal_email).toBeNull();

    const authorizedEmployeeId = await createEmployee(
      authorized.tenantId,
      authorized.branchId,
      authorizedToken,
      'EMP-AUTHORIZED',
    );
    const allowedUpdate = await value.app.inject({
      method: 'PATCH',
      url: `/api/v1/hr/employees/${authorizedEmployeeId}`,
      headers: headers(authorizedToken, authorized.tenantId),
      payload: { personal_email: 'authorized@example.com' },
    });
    expect(allowedUpdate.statusCode).toBe(200);
    const authorizedRead = await value.app.inject({
      method: 'GET',
      url: `/api/v1/hr/employees/${authorizedEmployeeId}`,
      headers: headers(authorizedToken, authorized.tenantId),
    });
    expect(authorizedRead.statusCode).toBe(200);
    expect(authorizedRead.json().record.personal_email).toBe('authorized@example.com');

    const auditRows = await value.adminPool.query<{
      action: string;
      metadata: Record<string, unknown>;
    }>(
      `SELECT action,metadata FROM public.audit_events
        WHERE tenant_id=$1 AND resource_type='hr_employee' AND resource_id=$2
          AND action IN ('hr.employee.updated','hr.employee.detail.read')
        ORDER BY created_at,id`,
      [authorized.tenantId, authorizedEmployeeId],
    );
    expect(auditRows.rows).toEqual([
      { action: 'hr.employee.updated', metadata: { fieldCategories: 'personal' } },
      {
        action: 'hr.employee.detail.read',
        metadata: { fieldCategories: 'profile,personal' },
      },
    ]);
  });
});
