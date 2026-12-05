import { afterAll, describe, expect, it } from 'vitest';
import type { Pool } from 'pg';
import { v7 as uuidV7 } from 'uuid';
import { parseAppConfig, resolveDatabaseUrl } from '../../src/config/schema.js';
import { PlatformBootstrapService } from '../../src/application/services/platform-bootstrap-service.js';
import { TenantBootstrapService } from '../../src/application/services/tenant-bootstrap-service.js';
import { BcryptPasswordHasher } from '../../src/infrastructure/security/bcrypt-password-hasher.js';
import { PostgresPlatformRepository } from '../../src/infrastructure/database/repositories/postgres-platform-repository.js';
import { PostgresFinanceRepository } from '../../src/infrastructure/database/repositories/postgres-finance-repository.js';
import { createIntegrationAdminPool, createIntegrationFixturePool, createIntegrationApplication } from './database.js';
import { enableTenantModulesForFixture } from './authorization-proof-fixtures.js';

const databaseUrl = resolveDatabaseUrl(process.env, { forTest: true });
const permissions = [
  'tenant.update',
  'user.create',
  'customer.read',
  'sales.order.read',
  'purchase.supplier.read',
  'inventory.item.read',
  'manufacturing.machine.read',
  'hr.employee.read',
  'hr.employee.create',
  'hr.employee.update',
  'hr.employee.delete',
  'hr.attendance.read',
  'hr.attendance.create',
  'hr.attendance.update',
  'hr.leave_type.read',
  'hr.leave_request.read',
  'hr.leave_request.create',
  'hr.leave_request.update',
  'hr.leave_balance.read',
  'hr.salary_structure.read',
  'hr.salary_structure.create',
  'hr.employee_salary.read',
  'hr.employee_salary.create',
  'hr.payroll_period.read',
  'hr.payroll_period.create',
  'hr.payroll_run.read',
  'hr.payroll_run.create',
  'hr.payroll.calculate',
  'hr.payroll.approve',
  'hr.payroll.close',
  'hr.payslip.read',
  'hr.analytics.read',
  'hr.employee.grant_access',
  'branch.read',
];

function seed(name: string, suffix: string) {
  const slug = `${name}-${suffix}`
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, 55);
  return {
    tenant: { name, displayName: name, subdomain: slug, slug, timezone: 'UTC', currency: 'USD', locale: 'en_US' },
    Tenant: { code: `HR${suffix}`.slice(0, 18), name, fiscalCalendar: 'standard' },
    branch: { code: `HRB${suffix}`.slice(0, 15), name: 'HR Branch', city: 'Pune', country: 'IN' },
    administrator: {
      username: `hr-${suffix}`.slice(0, 40),
      email: `hr-${suffix}@example.com`,
      password: 'Password123!',
    },
    role: { code: `hr-${suffix}`.slice(0, 20), name: 'HR Admin' },
    permissions,
    subscriptionPlanName: 'Starter',
    initialFinancialYear: { name: `FY-${suffix}`, startDate: '2026-04-01', endDate: '2027-03-31' },
  };
}

async function login(app: any, value: ReturnType<typeof seed>, tenantId: string) {
  const response = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/login',
    headers: { host: value.tenant.subdomain, 'x-tenant-id': tenantId },
    payload: { identifier: value.administrator.username, password: value.administrator.password },
  });
  expect(response.statusCode).toBe(200);
  return response.json().accessToken as string;
}

function headers(token: string, tenantId: string) {
  return { authorization: `Bearer ${token}`, 'x-tenant-id': tenantId };
}

describe('HR module integration proof', () => {
  let pool: Pool | undefined;
  let adminPool: Pool | undefined;
  let app: any;

  afterAll(async () => {
    await app?.close();
    await pool?.end();
    await adminPool?.end();
  });

  it('keeps HR optional, preserves data on disable, and proves other entitled modules work', async () => {
    pool = createIntegrationFixturePool();
    adminPool = createIntegrationAdminPool();
    const repository = new PostgresPlatformRepository(pool);
    const platform = new PlatformBootstrapService(repository);
    const tenantBootstrap = new TenantBootstrapService(repository, new BcryptPasswordHasher());
    await platform.seedReferenceData();

    const suffix = `${Date.now()}${uuidV7().slice(0, 8)}`;
    const tenantASeed = seed('HR Tenant A', `${suffix}a`);
    const tenantBSeed = seed('HR Tenant B', `${suffix}b`);
    const tenantA = await tenantBootstrap.bootstrapTenant(tenantASeed);
    const tenantB = await tenantBootstrap.bootstrapTenant(tenantBSeed);
    await enableTenantModulesForFixture(pool, tenantA.tenantId, [
      'crm',
      'sales',
      'purchase',
      'inventory',
      'manufacturing',
    ]);

    const config = parseAppConfig({
      ...process.env,
      NODE_ENV: 'test',
      APP_NAME: 'new-erp-final',
      HOST: '127.0.0.1',
      PORT: '3001',
      API_PREFIX: '/api/v1',
      LOG_LEVEL: 'error',
      DATABASE_URL: databaseUrl!,
      DATABASE_POOL_MIN: '1',
      DATABASE_POOL_MAX: '10',
      JWT_SECRET: '12345678901234567890123456789012',
      JWT_ISSUER: 'new-erp-final',
      TENANT_HEADER: 'x-tenant-id',
      TENANT_CONTEXT_KEY: 'app.current_tenant_id',
    });
    app = await createIntegrationApplication(config);
    const tokenA = await login(app, tenantASeed, tenantA.tenantId);
    const tokenB = await login(app, tenantBSeed, tenantB.tenantId);
    const headersA = headers(tokenA, tenantA.tenantId);
    const headersB = headers(tokenB, tenantB.tenantId);

    expect(await app.moduleAccessService.isModuleEnabled(tenantA.tenantId, 'hr')).toBe(false);
    expect((await app.inject({ method: 'GET', url: '/api/v1/hr/employees', headers: headersA })).statusCode).toBe(403);
    const employeeRowsBeforeRegistration = await adminPool.query(
      'SELECT id FROM public.hr_employees WHERE tenant_id = $1',
      [tenantA.tenantId],
    );
    expect(employeeRowsBeforeRegistration.rowCount).toBe(0);

    const username = `erp-without-hr-${suffix}`.slice(0, 40);
    const password = 'Password123!';
    const registration = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      headers: headersA,
      payload: { username, email: `${username}@example.com`, password },
    });
    expect(registration.statusCode).toBe(201);
    const registeredLogin = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      headers: { host: tenantASeed.tenant.subdomain, 'x-tenant-id': tenantA.tenantId },
      payload: { identifier: username, password },
    });
    expect(registeredLogin.statusCode).toBe(200);
    const employeeRowsAfterRegistration = await adminPool.query(
      'SELECT id FROM public.hr_employees WHERE tenant_id = $1',
      [tenantA.tenantId],
    );
    expect(employeeRowsAfterRegistration.rowCount).toBe(0);

    for (const url of [
      '/api/v1/customers',
      '/api/v1/sales/orders',
      '/api/v1/purchase/suppliers',
      '/api/v1/inventory/items',
      '/api/v1/manufacturing/machines',
    ]) {
      expect((await app.inject({ method: 'GET', url, headers: headersA })).statusCode).toBe(200);
    }

    const finance = new PostgresFinanceRepository(pool);
    const invoiceId = uuidV7();
    const financialYearId = (
      await adminPool.query<{ id: string }>(
        `SELECT id FROM financial_years WHERE tenant_id = $1 AND is_active = true AND is_deleted = false LIMIT 1`,
        [tenantA.tenantId],
      )
    ).rows[0].id;
    const financeContext = {
      tenantId: tenantA.tenantId,
      branchId: tenantA.branchId,
      financialYearId,
      userId: tenantA.userId,
    };
    const financePosting = await finance.postSalesDocument(
      financeContext,
      'INVOICE',
      invoiceId,
      1250,
      `hr-disabled-invoice-${suffix}`,
    );
    expect(financePosting).toMatchObject({ status: 'POSTED', amount: 1250 });
    const financeReplay = await finance.postSalesDocument(
      financeContext,
      'INVOICE',
      invoiceId,
      1250,
      `hr-disabled-invoice-${suffix}`,
    );
    expect(financeReplay).toEqual(financePosting);
    const persistedPosting = await adminPool.query(
      'SELECT id FROM public.finance_postings WHERE tenant_id = $1 AND idempotency_key = $2',
      [tenantA.tenantId, `hr-disabled-invoice-${suffix}`],
    );
    expect(persistedPosting.rowCount).toBe(1);

    const enableA = await app.inject({ method: 'POST', url: '/api/v1/auth/modules/hr/enable', headers: headersA });
    const enableB = await app.inject({ method: 'POST', url: '/api/v1/auth/modules/hr/enable', headers: headersB });
    expect(enableA.statusCode).toBe(200);
    expect(enableB.statusCode).toBe(200);

    const employee = await app.inject({
      method: 'POST',
      url: '/api/v1/hr/employees',
      headers: headersA,
      payload: {
        employee_no: 'EMP-001',
        first_name: 'Test',
        last_name: 'Employee',
        joining_date: '2026-09-01',
        employment_status: 'ACTIVE',
        employment_type: 'PERMANENT',
        branch_id: tenantA.branchId,
      },
    });
    expect(employee.statusCode).toBe(200);
    const employeeId = employee.json().record.id as string;

    const foreign = await app.inject({
      method: 'GET',
      url: `/api/v1/hr/employees/${employeeId}`,
      headers: headersB,
    });
    expect(foreign.statusCode).toBe(404);

    const checkIn = await app.inject({
      method: 'POST',
      url: `/api/v1/hr/attendance/${employeeId}/check-in`,
      headers: headersA,
      payload: { at: '2026-09-15T09:00:00Z' },
    });
    expect(checkIn.statusCode).toBe(200);
    const checkOut = await app.inject({
      method: 'POST',
      url: `/api/v1/hr/attendance/${employeeId}/check-out`,
      headers: headersA,
      payload: { at: '2026-09-15T18:00:00Z' },
    });
    expect(checkOut.statusCode).toBe(200);

    const structure = await app.inject({
      method: 'POST',
      url: '/api/v1/hr/salaryStructures',
      headers: headersA,
      payload: { code: 'STD', name: 'Standard', effective_from: '2026-04-01' },
    });
    expect(structure.statusCode).toBe(200);
    const salary = await app.inject({
      method: 'POST',
      url: '/api/v1/hr/employeeSalary',
      headers: headersA,
      payload: {
        employee_id: employeeId,
        salary_structure_id: structure.json().record.id,
        effective_from: '2026-04-01',
        gross_monthly: 50000,
      },
    });
    expect(salary.statusCode).toBe(200);
    const period = await app.inject({
      method: 'POST',
      url: '/api/v1/hr/payrollPeriods',
      headers: headersA,
      payload: { code: '2026-09', period_start: '2026-09-01', period_end: '2026-09-30' },
    });
    expect(period.statusCode).toBe(200);
    const run = await app.inject({
      method: 'POST',
      url: '/api/v1/hr/payrollRuns',
      headers: headersA,
      payload: { payroll_period_id: period.json().record.id },
    });
    expect(run.statusCode).toBe(200);
    const calculation = await app.inject({
      method: 'POST',
      url: `/api/v1/hr/payroll-runs/${run.json().record.id}/calculate`,
      headers: headersA,
    });
    expect(calculation.statusCode).toBe(400);
    expect(calculation.json().error.message).toContain('versioned attendance/proration policy');
    const payslips = await app.inject({ method: 'GET', url: '/api/v1/hr/payslips', headers: headersA });
    expect(payslips.statusCode).toBe(200);
    expect(payslips.json().items).toHaveLength(0);

    const disableA = await app.inject({ method: 'POST', url: '/api/v1/auth/modules/hr/disable', headers: headersA });
    expect(disableA.statusCode).toBe(200);
    expect(
      (await app.inject({ method: 'GET', url: `/api/v1/hr/employees/${employeeId}`, headers: headersA })).statusCode,
    ).toBe(403);
    const retained = await adminPool.query('SELECT id FROM public.hr_employees WHERE tenant_id = $1 AND id = $2', [
      tenantA.tenantId,
      employeeId,
    ]);
    expect(retained.rowCount).toBe(1);

    const reenableA = await app.inject({ method: 'POST', url: '/api/v1/auth/modules/hr/enable', headers: headersA });
    expect(reenableA.statusCode).toBe(200);
    expect(
      (await app.inject({ method: 'GET', url: `/api/v1/hr/employees/${employeeId}`, headers: headersA })).statusCode,
    ).toBe(200);
  });
});
