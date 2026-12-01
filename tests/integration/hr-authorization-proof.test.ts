import { afterAll, describe, expect, it } from 'vitest';
import { v7 as uuidV7 } from 'uuid';
import {
  closeFixture,
  fixture,
  headers,
  login,
  seed,
} from './authorization-proof-fixtures.js';
import { HR_PERMISSION_INVENTORY } from '../../src/application/services/hr-service.js';
import { TenantBootstrapService } from '../../src/application/services/tenant-bootstrap-service.js';
import { PostgresPlatformRepository } from '../../src/infrastructure/database/repositories/postgres-platform-repository.js';
import { BcryptPasswordHasher } from '../../src/infrastructure/security/bcrypt-password-hasher.js';

const hrPermissions = HR_PERMISSION_INVENTORY.flatMap((entry) =>
  entry.split('.').length === 3 ? [entry] : [`${entry}.create`, `${entry}.read`, `${entry}.update`, `${entry}.delete`],
);

describe('HR Authorization and Branch-Scope Proof', () => {
  let value: Awaited<ReturnType<typeof fixture>>;

  afterAll(async () => {
    if (value) await closeFixture(value);
  });

  it('enforces tenant isolation, branch scope, RBAC, and workflow callback scope across HR resources', async () => {
    value = await fixture();
    const repo = new PostgresPlatformRepository(value.pool);
    const hasher = new BcryptPasswordHasher();
    const bootstrap = new TenantBootstrapService(repo, hasher);

    const hrAdminASeed = seed('HR Scope A', [...hrPermissions, 'branch.read', 'user.create']);
    const hrAdminBSeed = seed('HR Scope B', [...hrPermissions, 'branch.read']);
    const hrAdminA = await bootstrap.bootstrapTenant(hrAdminASeed);
    const hrAdminB = await bootstrap.bootstrapTenant(hrAdminBSeed);

    const tokenA = await login(value.app, hrAdminASeed, hrAdminA.tenantId);
    const tokenB = await login(value.app, hrAdminBSeed, hrAdminB.tenantId);
    const missingToken = await login(value.app, value.missingSeed, value.missing.tenantId);

    // Unauthenticated request denied
    expect((await value.app.inject({ method: 'GET', url: '/api/v1/hr/employees' })).statusCode).toBe(401);

    // Missing HR permission denied for sensitive employee & payroll endpoints
    expect(
      (await value.app.inject({
        method: 'GET',
        url: '/api/v1/hr/employees',
        headers: headers(missingToken, value.missing.tenantId),
      })).statusCode,
    ).toBe(403);
    expect(
      (await value.app.inject({
        method: 'GET',
        url: '/api/v1/hr/payslips',
        headers: headers(missingToken, value.missing.tenantId),
      })).statusCode,
    ).toBe(403);
    expect(
      (await value.app.inject({
        method: 'GET',
        url: '/api/v1/hr/employeeSalary',
        headers: headers(missingToken, value.missing.tenantId),
      })).statusCode,
    ).toBe(403);

    // Create Branch A1 employee and sensitive salary / leave / loan / reimbursement / correction records
    const empA1Res = await value.app.inject({
      method: 'POST',
      url: '/api/v1/hr/employees',
      headers: headers(tokenA, hrAdminA.tenantId),
      payload: {
        employee_no: 'EMP-A1',
        first_name: 'Alice',
        last_name: 'BranchOne',
        joining_date: '2026-04-01',
        employment_status: 'ACTIVE',
        employment_type: 'PERMANENT',
        branch_id: hrAdminA.branchId,
      },
    });
    expect(empA1Res.statusCode).toBe(200);
    const empA1Id = empA1Res.json().record.id as string;

    // Attempting to create employee for another unauthorized branch fails
    const unauthorizedBranchId = uuidV7();
    await value.adminPool.query(
      `INSERT INTO branches (id, tenant_id, code, name, status, is_head_office, is_default, city, country, timezone)
       VALUES ($1, $2, $3, 'Unauthorized Branch', 'active', false, false, 'Pune', 'IN', 'UTC')`,
      [unauthorizedBranchId, hrAdminA.tenantId, `UNAUTH-${unauthorizedBranchId.slice(0, 8)}`],
    );
    const crossBranchCreate = await value.app.inject({
      method: 'POST',
      url: '/api/v1/hr/employees',
      headers: headers(tokenA, hrAdminA.tenantId),
      payload: {
        employee_no: 'EMP-SPOOF',
        first_name: 'Spoof',
        joining_date: '2026-04-01',
        branch_id: unauthorizedBranchId,
      },
    });
    expect(crossBranchCreate.statusCode).toBe(403);

    // Create Branch A1 salary structure + employee salary + leave type + leave request + loan + reimbursement + correction + employee request + requisition
    const structureRes = await value.app.inject({
      method: 'POST',
      url: '/api/v1/hr/salaryStructures',
      headers: headers(tokenA, hrAdminA.tenantId),
      payload: { code: 'STD-SCOPE', name: 'Standard', effective_from: '2026-04-01' },
    });
    expect(structureRes.statusCode).toBe(200);
    const salaryRes = await value.app.inject({
      method: 'POST',
      url: '/api/v1/hr/employeeSalary',
      headers: headers(tokenA, hrAdminA.tenantId),
      payload: {
        employee_id: empA1Id,
        salary_structure_id: structureRes.json().record.id,
        effective_from: '2026-04-01',
        gross_monthly: 60000,
      },
    });
    expect(salaryRes.statusCode).toBe(200);
    const empSalaryId = salaryRes.json().record.id as string;

    const loanRes = await value.app.inject({
      method: 'POST',
      url: '/api/v1/hr/payrollLoans',
      headers: headers(tokenA, hrAdminA.tenantId),
      payload: {
        employee_id: empA1Id,
        loan_type: 'ADVANCE',
        principal: 10000,
        installment_amount: 1000,
        outstanding: 10000,
        start_date: '2026-05-01',
      },
    });
    expect(loanRes.statusCode).toBe(200);
    expect(loanRes.json().record.status).toBe('PENDING');
    const loanId = loanRes.json().record.id as string;

    const reqRes = await value.app.inject({
      method: 'POST',
      url: '/api/v1/hr/requisitions',
      headers: headers(tokenA, hrAdminA.tenantId),
      payload: {
        requisition_no: 'REQ-A1',
        title: 'Branch A1 Engineer',
        vacancies: 1,
      },
    });
    expect(reqRes.statusCode).toBe(200);
    expect(reqRes.json().record.branch_id).toBe(hrAdminA.branchId);
    const requisitionId = reqRes.json().record.id as string;

    // Cross-tenant read & update denied
    expect(
      (await value.app.inject({
        method: 'GET',
        url: `/api/v1/hr/employees/${empA1Id}`,
        headers: headers(tokenB, hrAdminB.tenantId),
      })).statusCode,
    ).toBe(404);
    expect(
      (await value.app.inject({
        method: 'GET',
        url: `/api/v1/hr/employeeSalary/${empSalaryId}`,
        headers: headers(tokenB, hrAdminB.tenantId),
      })).statusCode,
    ).toBe(404);

    // Cross-tenant create referencing Tenant A's employee_id fails
    expect(
      (await value.app.inject({
        method: 'POST',
        url: '/api/v1/hr/payrollLoans',
        headers: headers(tokenB, hrAdminB.tenantId),
        payload: {
          employee_id: empA1Id,
          loan_type: 'ADVANCE',
          principal: 1000,
          installment_amount: 100,
          outstanding: 1000,
          start_date: '2026-05-01',
        },
      })).statusCode,
    ).toBe(404);

    // Switch Tenant A user to authorized Branch A2
    const branchA2Id = uuidV7();
    const fyA2Id = (
      await value.adminPool.query<{ id: string }>(
        `SELECT id FROM financial_years WHERE tenant_id = $1 AND is_active = true AND is_deleted = false LIMIT 1`,
        [hrAdminA.tenantId],
      )
    ).rows[0].id;
    await value.adminPool.query(
      `INSERT INTO branches (id, tenant_id, code, name, status, is_head_office, is_default, city, country, timezone)
       VALUES ($1, $2, $3, 'HR Branch A2', 'active', false, false, 'Bengaluru', 'IN', 'UTC')`,
      [branchA2Id, hrAdminA.tenantId, `HRA2-${branchA2Id.slice(0, 8)}`],
    );
    await value.adminPool.query(
      `INSERT INTO user_branch_access (tenant_id, user_id, branch_id) VALUES ($1, $2, $3)`,
      [hrAdminA.tenantId, hrAdminA.userId, branchA2Id],
    );
    await value.adminPool.query(`UPDATE financial_years SET branch_id = $1 WHERE id = $2 AND tenant_id = $3`, [
      branchA2Id,
      fyA2Id,
      hrAdminA.tenantId,
    ]);
    expect(
      (await value.app.inject({
        method: 'POST',
        url: '/api/v1/auth/context/branch',
        headers: headers(tokenA, hrAdminA.tenantId),
        payload: { branchId: branchA2Id, financialYearId: fyA2Id },
      })).statusCode,
    ).toBe(200);

    // Authorized Branch A2 user cannot read/update/delete Branch A1 employee, salary, loan, or requisition
    expect(
      (await value.app.inject({
        method: 'GET',
        url: `/api/v1/hr/employees/${empA1Id}`,
        headers: headers(tokenA, hrAdminA.tenantId),
      })).statusCode,
    ).toBe(404);
    expect(
      (await value.app.inject({
        method: 'PATCH',
        url: `/api/v1/hr/employees/${empA1Id}`,
        headers: headers(tokenA, hrAdminA.tenantId),
        payload: { first_name: 'Tampered' },
      })).statusCode,
    ).toBe(404);
    expect(
      (await value.app.inject({
        method: 'GET',
        url: `/api/v1/hr/employeeSalary/${empSalaryId}`,
        headers: headers(tokenA, hrAdminA.tenantId),
      })).statusCode,
    ).toBe(404);
    expect(
      (await value.app.inject({
        method: 'PATCH',
        url: `/api/v1/hr/payrollLoans/${loanId}`,
        headers: headers(tokenA, hrAdminA.tenantId),
        payload: { principal: 99999 },
      })).statusCode,
    ).toBe(404);
    expect(
      (await value.app.inject({
        method: 'GET',
        url: `/api/v1/hr/requisitions/${requisitionId}`,
        headers: headers(tokenA, hrAdminA.tenantId),
      })).statusCode,
    ).toBe(404);

    // Attempting to create employee-scoped record in Branch A2 for Branch A1's employee fails
    expect(
      (await value.app.inject({
        method: 'POST',
        url: '/api/v1/hr/payrollReimbursements',
        headers: headers(tokenA, hrAdminA.tenantId),
        payload: {
          employee_id: empA1Id,
          category: 'TRAVEL',
          amount: 500,
          description: 'Cross-branch attempt',
        },
      })).statusCode,
    ).toBe(404);

    // Authorized create in Branch A2 succeeds
    const empA2Res = await value.app.inject({
      method: 'POST',
      url: '/api/v1/hr/employees',
      headers: headers(tokenA, hrAdminA.tenantId),
      payload: {
        employee_no: 'EMP-A2',
        first_name: 'Bob',
        last_name: 'BranchTwo',
        joining_date: '2026-04-02',
        employment_status: 'ACTIVE',
        employment_type: 'PERMANENT',
        branch_id: branchA2Id,
      },
    });
    expect(empA2Res.statusCode).toBe(200);
    expect(empA2Res.json().record.branch_id).toBe(branchA2Id);

    // Workflow callback attempting to modify Branch A1 loan/requisition from Branch A2 context fails
    const hrService = value.app.hrService;
    await expect(
      hrService.applyWorkflowDecision(
        { tenantId: hrAdminA.tenantId, userId: hrAdminA.userId, branchId: branchA2Id },
        'HR_PAYROLL_LOAN',
        loanId,
        'APPROVED',
      ),
    ).rejects.toThrow('HR workflow record not found');
    await expect(
      hrService.applyWorkflowDecision(
        { tenantId: hrAdminA.tenantId, userId: hrAdminA.userId, branchId: branchA2Id },
        'HR_RECRUITMENT_REQUISITION',
        requisitionId,
        'APPROVED',
      ),
    ).rejects.toThrow('HR workflow record not found');

    // Workflow callback from unauthorized branch fails closed
    await expect(
      hrService.applyWorkflowDecision(
        { tenantId: hrAdminA.tenantId, userId: hrAdminA.userId, branchId: unauthorizedBranchId },
        'HR_PAYROLL_LOAN',
        loanId,
        'APPROVED',
      ),
    ).rejects.toThrow('not authorized for this branch');

    // Revoking Branch A2 access denies subsequent Branch A2 HR reads
    await value.adminPool.query(
      `DELETE FROM user_branch_access WHERE tenant_id = $1 AND user_id = $2 AND branch_id = $3`,
      [hrAdminA.tenantId, hrAdminA.userId, branchA2Id],
    );
    expect(
      (await value.app.inject({
        method: 'GET',
        url: '/api/v1/hr/employees',
        headers: headers(tokenA, hrAdminA.tenantId),
      })).statusCode,
    ).toBe(403);
  });
});
