import { afterAll, describe, expect, it, vi } from 'vitest';
import { v7 as uuidV7 } from 'uuid';
import {
  closeFixture,
  enableTenantModulesForFixture,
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
    const hrAdminBSeed = seed('HR Scope B', [...hrPermissions, 'branch.read', 'user.create']);
    const hrAdminA = await bootstrap.bootstrapTenant(hrAdminASeed);
    const hrAdminB = await bootstrap.bootstrapTenant(hrAdminBSeed);
    await enableTenantModulesForFixture(value.pool, hrAdminA.tenantId, ['hr']);
    await enableTenantModulesForFixture(value.pool, hrAdminB.tenantId, ['hr']);
    await enableTenantModulesForFixture(value.pool, value.missing.tenantId, ['hr']);

    const tokenA = await login(value.app, hrAdminASeed, hrAdminA.tenantId);
    const tokenB = await login(value.app, hrAdminBSeed, hrAdminB.tenantId);
    const missingToken = await login(value.app, value.missingSeed, value.missing.tenantId);

    // Unauthenticated request denied
    expect((await value.app.inject({ method: 'GET', url: '/api/v1/hr/employees' })).statusCode).toBe(401);

    // Missing HR permission denied for sensitive employee & payroll endpoints
    expect(
      (
        await value.app.inject({
          method: 'GET',
          url: '/api/v1/hr/employees',
          headers: headers(missingToken, value.missing.tenantId),
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (
        await value.app.inject({
          method: 'GET',
          url: '/api/v1/hr/payslips',
          headers: headers(missingToken, value.missing.tenantId),
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (
        await value.app.inject({
          method: 'GET',
          url: '/api/v1/hr/employeeSalary',
          headers: headers(missingToken, value.missing.tenantId),
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (
        await value.app.inject({
          method: 'GET',
          url: '/api/v1/hr/candidates',
          headers: headers(missingToken, value.missing.tenantId),
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (
        await value.app.inject({
          method: 'GET',
          url: `/api/v1/hr/candidates/${uuidV7()}`,
          headers: headers(missingToken, value.missing.tenantId),
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (
        await value.app.inject({
          method: 'POST',
          url: '/api/v1/hr/candidates',
          headers: headers(missingToken, value.missing.tenantId),
          payload: { candidate_no: 'NO-ACCESS', name: 'No Access Candidate' },
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (
        await value.app.inject({
          method: 'GET',
          url: '/api/v1/hr/candidateScreenings',
          headers: headers(missingToken, value.missing.tenantId),
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (
        await value.app.inject({
          method: 'POST',
          url: '/api/v1/hr/candidateScreenings',
          headers: headers(missingToken, value.missing.tenantId),
          payload: {
            candidate_id: uuidV7(),
            application_id: uuidV7(),
            screening_date: '2026-01-01',
            notes: 'Unauthorized screening',
          },
        })
      ).statusCode,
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
      (
        await value.app.inject({
          method: 'GET',
          url: `/api/v1/hr/employees/${empA1Id}`,
          headers: headers(tokenB, hrAdminB.tenantId),
        })
      ).statusCode,
    ).toBe(404);
    expect(
      (
        await value.app.inject({
          method: 'GET',
          url: `/api/v1/hr/employeeSalary/${empSalaryId}`,
          headers: headers(tokenB, hrAdminB.tenantId),
        })
      ).statusCode,
    ).toBe(404);

    // Cross-tenant create referencing Tenant A's employee_id fails
    expect(
      (
        await value.app.inject({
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
        })
      ).statusCode,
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
    await value.adminPool.query(`INSERT INTO user_branch_access (tenant_id, user_id, branch_id) VALUES ($1, $2, $3)`, [
      hrAdminA.tenantId,
      hrAdminA.userId,
      branchA2Id,
    ]);
    await value.adminPool.query(`UPDATE financial_years SET branch_id = $1 WHERE id = $2 AND tenant_id = $3`, [
      branchA2Id,
      fyA2Id,
      hrAdminA.tenantId,
    ]);
    expect(
      (
        await value.app.inject({
          method: 'POST',
          url: '/api/v1/auth/context/branch',
          headers: headers(tokenA, hrAdminA.tenantId),
          payload: { branchId: branchA2Id, financialYearId: fyA2Id },
        })
      ).statusCode,
    ).toBe(200);

    // Authorized Branch A2 user cannot read/update/delete Branch A1 employee, salary, loan, or requisition
    expect(
      (
        await value.app.inject({
          method: 'GET',
          url: `/api/v1/hr/employees/${empA1Id}`,
          headers: headers(tokenA, hrAdminA.tenantId),
        })
      ).statusCode,
    ).toBe(404);
    expect(
      (
        await value.app.inject({
          method: 'PATCH',
          url: `/api/v1/hr/employees/${empA1Id}`,
          headers: headers(tokenA, hrAdminA.tenantId),
          payload: { first_name: 'Tampered' },
        })
      ).statusCode,
    ).toBe(404);
    expect(
      (
        await value.app.inject({
          method: 'GET',
          url: `/api/v1/hr/employeeSalary/${empSalaryId}`,
          headers: headers(tokenA, hrAdminA.tenantId),
        })
      ).statusCode,
    ).toBe(404);
    expect(
      (
        await value.app.inject({
          method: 'PATCH',
          url: `/api/v1/hr/payrollLoans/${loanId}`,
          headers: headers(tokenA, hrAdminA.tenantId),
          payload: { principal: 99999 },
        })
      ).statusCode,
    ).toBe(404);
    expect(
      (
        await value.app.inject({
          method: 'GET',
          url: `/api/v1/hr/requisitions/${requisitionId}`,
          headers: headers(tokenA, hrAdminA.tenantId),
        })
      ).statusCode,
    ).toBe(404);

    // Attempting to create employee-scoped record in Branch A2 for Branch A1's employee fails
    expect(
      (
        await value.app.inject({
          method: 'POST',
          url: '/api/v1/hr/payrollReimbursements',
          headers: headers(tokenA, hrAdminA.tenantId),
          payload: {
            employee_id: empA1Id,
            category: 'TRAVEL',
            amount: 500,
            description: 'Cross-branch attempt',
          },
        })
      ).statusCode,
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
    const empA2Id = empA2Res.json().record.id;
    expect(empA2Res.json().record.branch_id).toBe(branchA2Id);

    // P2 Finding 1 proofs: grant-access eligibility, tenant/branch scope, and atomic rollback on failure
    const grantPassword = 'GrantUser123!';
    const createEmpWithStatus = async (no: string, status: string) => {
      const r = await value.app.inject({
        method: 'POST',
        url: '/api/v1/hr/employees',
        headers: headers(tokenA, hrAdminA.tenantId),
        payload: {
          employee_no: no,
          first_name: status,
          last_name: 'Emp',
          joining_date: '2026-04-02',
          employment_status: status,
          employment_type: 'PERMANENT',
          branch_id: branchA2Id,
        },
      });
      expect(r.statusCode).toBe(200);
      return r.json().record.id as string;
    };

    const probEmpId = await createEmpWithStatus('EMP-PROB', 'PROBATION');
    const exitedEmpId = await createEmpWithStatus('EMP-EXIT', 'EXITED');
    const terminatedEmpId = await createEmpWithStatus('EMP-TERM', 'TERMINATED');
    const resignedEmpId = await createEmpWithStatus('EMP-RESG', 'RESIGNED');
    const rollbackEmpId = await createEmpWithStatus('EMP-ROLL', 'ACTIVE');

    // ACTIVE & PROBATION succeed
    const activeSuffix = uuidV7().slice(0, 8);
    const grantActiveRes = await value.app.inject({
      method: 'POST',
      url: `/api/v1/hr/employees/${empA2Id}/grant-access`,
      headers: headers(tokenA, hrAdminA.tenantId),
      payload: {
        username: `emp.active.${activeSuffix}`,
        email: `active.${activeSuffix}@example.com`,
        password: grantPassword,
      },
    });
    expect(grantActiveRes.statusCode).toBe(200);
    expect(grantActiveRes.json().employee.user_id).toBe(grantActiveRes.json().user.id);

    const probSuffix = uuidV7().slice(0, 8);
    const grantProbRes = await value.app.inject({
      method: 'POST',
      url: `/api/v1/hr/employees/${probEmpId}/grant-access`,
      headers: headers(tokenA, hrAdminA.tenantId),
      payload: {
        username: `emp.prob.${probSuffix}`,
        email: `prob.${probSuffix}@example.com`,
        password: grantPassword,
      },
    });
    expect(grantProbRes.statusCode).toBe(200);
    expect(grantProbRes.json().employee.user_id).toBe(grantProbRes.json().user.id);

    // EXITED, TERMINATED, RESIGNED are rejected BEFORE user creation
    for (const [id, tag] of [
      [exitedEmpId, 'exited'],
      [terminatedEmpId, 'terminated'],
      [resignedEmpId, 'resigned'],
    ] as const) {
      const suffix = uuidV7().slice(0, 8);
      const badEmail = `${tag}.${suffix}@example.com`;
      const badRes = await value.app.inject({
        method: 'POST',
        url: `/api/v1/hr/employees/${id}/grant-access`,
        headers: headers(tokenA, hrAdminA.tenantId),
        payload: {
          username: `${tag}.${suffix}`,
          email: badEmail,
          password: grantPassword,
        },
      });
      expect(badRes.statusCode).toBe(400);
      const countRow = await value.adminPool.query<{ cnt: number }>(
        'SELECT count(*)::int AS cnt FROM public.users WHERE tenant_id = $1 AND lower(email) = lower($2)',
        [hrAdminA.tenantId, badEmail],
      );
      expect(countRow.rows[0].cnt).toBe(0);
    }

    // Cross-branch & cross-tenant grant-access rejected without creating users
    const xbSuffix = uuidV7().slice(0, 8);
    const crossBranchEmail = `xbranch.${xbSuffix}@example.com`;
    expect(
      (
        await value.app.inject({
          method: 'POST',
          url: `/api/v1/hr/employees/${empA1Id}/grant-access`,
          headers: headers(tokenA, hrAdminA.tenantId),
          payload: { username: `xb.${xbSuffix}`, email: crossBranchEmail, password: grantPassword },
        })
      ).statusCode,
    ).toBe(404);
    expect(
      (
        await value.app.inject({
          method: 'POST',
          url: `/api/v1/hr/employees/${rollbackEmpId}/grant-access`,
          headers: headers(tokenA, hrAdminA.tenantId),
          payload: {
            username: `xb2.${xbSuffix}`,
            email: crossBranchEmail,
            password: grantPassword,
            defaultBranchId: hrAdminA.branchId,
          },
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (
        await value.app.inject({
          method: 'POST',
          url: `/api/v1/hr/employees/${rollbackEmpId}/grant-access`,
          headers: headers(tokenB, hrAdminB.tenantId),
          payload: { username: `xt.${xbSuffix}`, email: crossBranchEmail, password: grantPassword },
        })
      ).statusCode,
    ).toBe(404);
    expect(
      (
        await value.adminPool.query<{ cnt: number }>(
          'SELECT count(*)::int AS cnt FROM public.users WHERE lower(email) = lower($1)',
          [crossBranchEmail],
        )
      ).rows[0].cnt,
    ).toBe(0);

    // Atomic rollback if linking fails after registration inside the shared UnitOfWork transaction
    const rollSuffix = uuidV7().slice(0, 8);
    const rollbackEmail = `rollback.${rollSuffix}@example.com`;
    vi.spyOn(value.app.hrService, 'linkUser').mockRejectedValueOnce(new Error('Simulated link failure'));
    const failLinkRes = await value.app.inject({
      method: 'POST',
      url: `/api/v1/hr/employees/${rollbackEmpId}/grant-access`,
      headers: headers(tokenA, hrAdminA.tenantId),
      payload: {
        username: `roll.${rollSuffix}`,
        email: rollbackEmail,
        password: grantPassword,
      },
    });
    expect(failLinkRes.statusCode).toBe(500);
    expect(
      (
        await value.adminPool.query<{ cnt: number }>(
          'SELECT count(*)::int AS cnt FROM public.users WHERE tenant_id = $1 AND lower(email) = lower($2)',
          [hrAdminA.tenantId, rollbackEmail],
        )
      ).rows[0].cnt,
    ).toBe(0);
    expect(
      (
        await value.adminPool.query<{ user_id: string | null }>(
          'SELECT user_id FROM public.hr_employees WHERE tenant_id = $1 AND id = $2',
          [hrAdminA.tenantId, rollbackEmpId],
        )
      ).rows[0].user_id,
    ).toBeNull();

    // P2 Finding 2 proofs: cross-tenant candidate / requisition rejection and composite tenant FKs
    const candARes = await value.app.inject({
      method: 'POST',
      url: '/api/v1/hr/candidates',
      headers: headers(tokenA, hrAdminA.tenantId),
      payload: { candidate_no: 'CAND-A1', name: 'Tenant A Candidate', email: 'canda@example.com' },
    });
    expect(candARes.statusCode).toBe(200);
    const candAId = candARes.json().record.id as string;

    const candBRes = await value.app.inject({
      method: 'POST',
      url: '/api/v1/hr/candidates',
      headers: headers(tokenB, hrAdminB.tenantId),
      payload: { candidate_no: 'CAND-B1', name: 'Tenant B Candidate', email: 'candb@example.com' },
    });
    expect(candBRes.statusCode).toBe(200);
    const candBId = candBRes.json().record.id as string;

    const reqA2Res = await value.app.inject({
      method: 'POST',
      url: '/api/v1/hr/requisitions',
      headers: headers(tokenA, hrAdminA.tenantId),
      payload: { requisition_no: 'REQ-A2', title: 'Branch A2 Engineer', vacancies: 2 },
    });
    expect(reqA2Res.statusCode).toBe(200);
    const reqA2Id = reqA2Res.json().record.id as string;
    await value.app.hrService.applyWorkflowDecision(
      { tenantId: hrAdminA.tenantId, userId: hrAdminA.userId, branchId: branchA2Id },
      'HR_RECRUITMENT_REQUISITION',
      reqA2Id,
      'APPROVED',
    );

    const reqBRes = await value.app.inject({
      method: 'POST',
      url: '/api/v1/hr/requisitions',
      headers: headers(tokenB, hrAdminB.tenantId),
      payload: { requisition_no: 'REQ-B1', title: 'Tenant B Engineer', vacancies: 2 },
    });
    expect(reqBRes.statusCode).toBe(200);
    const reqBId = reqBRes.json().record.id as string;
    await value.app.hrService.applyWorkflowDecision(
      { tenantId: hrAdminB.tenantId, userId: hrAdminB.userId, branchId: hrAdminB.branchId },
      'HR_RECRUITMENT_REQUISITION',
      reqBId,
      'APPROVED',
    );

    const openingARes = await value.app.inject({
      method: 'POST',
      url: '/api/v1/hr/jobOpenings',
      headers: headers(tokenA, hrAdminA.tenantId),
      payload: {
        opening_code: 'OPEN-A2',
        title: 'Tenant A Engineer',
        requisition_id: reqA2Id,
        vacancies: 1,
      },
    });
    expect(openingARes.statusCode).toBe(200);
    const openingAId = openingARes.json().record.id as string;
    await value.app.hrService.applyWorkflowDecision(
      { tenantId: hrAdminA.tenantId, userId: hrAdminA.userId, branchId: branchA2Id },
      'HR_JOB_OPENING',
      openingAId,
      'APPROVED',
    );
    const openingAAvailability = await value.app.inject({
      method: 'PATCH',
      url: `/api/v1/hr/jobOpenings/${openingAId}`,
      headers: headers(tokenA, hrAdminA.tenantId),
      payload: {
        is_published: true,
        is_active: true,
        accepting_applications: true,
      },
    });
    expect(openingAAvailability.statusCode).toBe(200);

    const openingBRes = await value.app.inject({
      method: 'POST',
      url: '/api/v1/hr/jobOpenings',
      headers: headers(tokenB, hrAdminB.tenantId),
      payload: {
        opening_code: 'OPEN-B1',
        title: 'Tenant B Engineer',
        requisition_id: reqBId,
        vacancies: 1,
      },
    });
    expect(openingBRes.statusCode).toBe(200);
    const openingBId = openingBRes.json().record.id as string;
    await value.app.hrService.applyWorkflowDecision(
      { tenantId: hrAdminB.tenantId, userId: hrAdminB.userId, branchId: hrAdminB.branchId },
      'HR_JOB_OPENING',
      openingBId,
      'APPROVED',
    );

    // Same-tenant candidate + approved, available opening succeeds.
    expect(
      (
        await value.app.inject({
          method: 'POST',
          url: '/api/v1/hr/applications',
          headers: headers(tokenA, hrAdminA.tenantId),
          payload: { candidate_id: candAId, job_opening_id: openingAId },
        })
      ).statusCode,
    ).toBe(200);

    // Cross-tenant candidate/opening and nonexistent candidate all fail & persist 0 rows.
    for (const payload of [
      { candidate_id: candBId, job_opening_id: openingAId },
      { candidate_id: candAId, job_opening_id: openingBId },
      { candidate_id: uuidV7(), job_opening_id: openingAId },
    ]) {
      expect(
        (
          await value.app.inject({
            method: 'POST',
            url: '/api/v1/hr/applications',
            headers: headers(tokenA, hrAdminA.tenantId),
            payload,
          })
        ).statusCode,
      ).toBe(404);
    }
    expect(
      (
        await value.adminPool.query<{ cnt: number }>(
          'SELECT count(*)::int AS cnt FROM public.hr_applications WHERE tenant_id = $1 AND candidate_id = $2',
          [hrAdminA.tenantId, candBId],
        )
      ).rows[0].cnt,
    ).toBe(0);

    // The database trigger requires an opening owned by the application tenant.
    await expect(
      value.adminPool.query(
        `INSERT INTO public.hr_applications (id, tenant_id, candidate_id, requisition_id, job_opening_id, status)
         VALUES ($1, $2, $3, $4, $5, 'APPLIED')`,
        [uuidV7(), hrAdminA.tenantId, candBId, reqA2Id, reqA2Id],
      ),
    ).rejects.toMatchObject({ code: '23503' });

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

    const expiryDate = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const branchDocument = await value.app.inject({
      method: 'POST',
      url: '/api/v1/hr/employeeDocuments',
      headers: headers(tokenA, hrAdminA.tenantId),
      payload: {
        employee_id: empA2Id,
        document_type: 'PASSPORT',
        document_reference: 'DOC-BRANCH-A2-EXPIRY',
        expiry_date: expiryDate,
      },
    });
    expect(branchDocument.statusCode).toBe(200);
    const employeeB = await value.app.inject({
      method: 'POST',
      url: '/api/v1/hr/employees',
      headers: headers(tokenB, hrAdminB.tenantId),
      payload: {
        employee_no: 'EMP-B-COMPLIANCE',
        first_name: 'TenantB',
        last_name: 'Compliance',
        joining_date: '2020-01-01',
      },
    });
    expect(employeeB.statusCode).toBe(200);
    const tenantDocument = await value.app.inject({
      method: 'POST',
      url: '/api/v1/hr/employeeDocuments',
      headers: headers(tokenB, hrAdminB.tenantId),
      payload: {
        employee_id: employeeB.json().record.id,
        document_type: 'PASSPORT',
        document_reference: 'DOC-TENANT-B-EXPIRY',
        expiry_date: expiryDate,
      },
    });
    expect(tenantDocument.statusCode).toBe(200);

    const contextA1 = {
      tenantId: hrAdminA.tenantId,
      userId: hrAdminA.userId,
      branchId: hrAdminA.branchId,
    };
    const contextA2 = { ...contextA1, branchId: branchA2Id };
    const contextB = {
      tenantId: hrAdminB.tenantId,
      userId: hrAdminB.userId,
      branchId: hrAdminB.branchId,
    };
    expect((await hrService.complianceSweep(contextA1, 30)).documents).toBe(0);
    expect((await hrService.complianceSweep(contextA2, 30)).documents).toBe(1);
    expect((await hrService.complianceSweep(contextB, 30)).documents).toBe(1);
    expect((await hrService.list(contextA1, 'complianceTasks', 1, 100)).items).toHaveLength(0);
    expect((await hrService.list(contextA2, 'complianceTasks', 1, 100)).items.map((task) => task.employee_id)).toEqual([
      empA2Id,
    ]);
    expect((await hrService.list(contextB, 'complianceTasks', 1, 100)).items.map((task) => task.employee_id)).toEqual([
      employeeB.json().record.id,
    ]);
    await expect(hrService.complianceSweep({ ...contextA1, branchId: unauthorizedBranchId }, 30)).rejects.toThrow(
      'not authorized for this branch',
    );

    // Revoking Branch A2 access denies subsequent Branch A2 HR reads
    await value.adminPool.query(
      `DELETE FROM user_branch_access WHERE tenant_id = $1 AND user_id = $2 AND branch_id = $3`,
      [hrAdminA.tenantId, hrAdminA.userId, branchA2Id],
    );
    expect(
      (
        await value.app.inject({
          method: 'GET',
          url: '/api/v1/hr/employees',
          headers: headers(tokenA, hrAdminA.tenantId),
        })
      ).statusCode,
    ).toBe(403);
  });
});
