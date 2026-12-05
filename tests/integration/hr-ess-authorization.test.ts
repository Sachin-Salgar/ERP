import { afterAll, describe, expect, it } from 'vitest';
import { v7 as uuidV7 } from 'uuid';
import { HR_PERMISSION_INVENTORY } from '../../src/application/services/hr-service.js';
import { TenantBootstrapService } from '../../src/application/services/tenant-bootstrap-service.js';
import { PostgresPlatformRepository } from '../../src/infrastructure/database/repositories/postgres-platform-repository.js';
import { BcryptPasswordHasher } from '../../src/infrastructure/security/bcrypt-password-hasher.js';
import { withTenantContext } from '../../src/infrastructure/database/tenant-context.js';
import {
  closeFixture,
  enableTenantModulesForFixture,
  fixture,
  headers,
  login,
  seed,
} from './authorization-proof-fixtures.js';
import { quotePostgresIdentifier, withVerifiedIntegrationAdminCleanup } from '../helpers/integration-cleanup.js';

const hrPermissions = HR_PERMISSION_INVENTORY.flatMap((entry) =>
  entry.split('.').length === 3 ? [entry] : [`${entry}.create`, `${entry}.read`, `${entry}.update`, `${entry}.delete`],
);
const payslipReleasePermissions = [
  'hr.payroll.payslip.release',
  'hr.payroll.payslip.withdraw',
  'hr.payroll.payslip.release_policy.read',
  'hr.payroll.payslip.release_policy.update',
];

describe('HR ESS authorization proof', () => {
  let value: Awaited<ReturnType<typeof fixture>>;
  const batchReleaseErrors: Array<{ requestId: string; error: unknown }> = [];

  afterAll(async () => {
    if (value) await closeFixture(value);
  });

  it('limits ESS to the linked employee and enforces manager and entitlement scope', async () => {
    value = await fixture();
    value.app.addHook('onError', async (request, _reply, error) => {
      if (/^\/api\/v1\/hr\/payroll-runs\/[^/]+\/payslips\/release$/.test(request.url)) {
        batchReleaseErrors.push({ requestId: request.id, error });
      }
    });
    const bootstrap = new TenantBootstrapService(
      new PostgresPlatformRepository(value.pool),
      new BcryptPasswordHasher(),
    );
    const tenantSeed = seed('HR ESS Authorization', [
      ...hrPermissions,
      ...payslipReleasePermissions,
      'hr.employee.grant_access',
      'branch.read',
      'user.create',
      'workflow.configuration.manage',
      'tenant.member.update',
      'role_permission.grant',
      'role_permission.revoke',
    ]);
    const tenant = await bootstrap.bootstrapTenant(tenantSeed);
    await enableTenantModulesForFixture(value.pool, tenant.tenantId, ['hr', 'workflow']);
    const adminToken = await login(value.app, tenantSeed, tenant.tenantId);
    const tenantHeaders = headers(adminToken, tenant.tenantId);
    expect(
      (
        await value.app.inject({
          method: 'GET',
          url: '/api/v1/ess/me',
          headers: tenantHeaders,
        })
      ).statusCode,
    ).toBe(403);
    const permissionScopes = await value.adminPool.query<{ permission_key: string; scope: string }>(
      `SELECT permission_key,scope FROM permissions
        WHERE permission_key IN ('ess.profile.read','ess.employee_request.create','hr.manager_employee.read')
        ORDER BY permission_key`,
    );
    expect(permissionScopes.rows).toEqual([
      { permission_key: 'ess.employee_request.create', scope: 'own' },
      { permission_key: 'ess.profile.read', scope: 'own' },
      { permission_key: 'hr.manager_employee.read', scope: 'branch' },
    ]);

    const createEmployee = async (employeeNo: string, firstName: string) => {
      const response = await value.app.inject({
        method: 'POST',
        url: '/api/v1/hr/employees',
        headers: tenantHeaders,
        payload: {
          employee_no: employeeNo,
          first_name: firstName,
          last_name: 'ESS',
          joining_date: '2026-04-01',
          employment_status: 'ACTIVE',
          employment_type: 'PERMANENT',
          branch_id: tenant.branchId,
        },
      });
      expect(response.statusCode).toBe(200);
      return response.json().record.id as string;
    };

    const employeeAId = await createEmployee('ESS-A', 'EmployeeA');
    const employeeBId = await createEmployee('ESS-B', 'EmployeeB');
    const managerEmployeeId = await createEmployee('ESS-M', 'Manager');

    const grantAccess = async (employeeId: string, username: string) => {
      const response = await value.app.inject({
        method: 'POST',
        url: `/api/v1/hr/employees/${employeeId}/grant-access`,
        headers: tenantHeaders,
        payload: {
          username,
          email: `${username}@example.com`,
          password: 'EmployeePassword123!',
        },
      });
      expect(response.statusCode).toBe(200);
      return response.json().user.id as string;
    };

    const userAId = await grantAccess(employeeAId, `ess-a-${uuidV7().slice(0, 8)}`);
    const userBId = await grantAccess(employeeBId, `ess-b-${uuidV7().slice(0, 8)}`);
    const managerUserId = await grantAccess(managerEmployeeId, `ess-m-${uuidV7().slice(0, 8)}`);
    const unlinkedUsername = `ess-unlinked-${uuidV7().slice(0, 8)}`;
    const unlinkedPassword = 'UnlinkedPassword123!';
    const unlinkedRegistration = await value.app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      headers: tenantHeaders,
      payload: {
        username: unlinkedUsername,
        email: `${unlinkedUsername}@example.com`,
        password: unlinkedPassword,
      },
    });
    expect(unlinkedRegistration.statusCode).toBe(201);
    const unlinkedUserId = unlinkedRegistration.json().user.id as string;

    const essPermissionKeys = [
      'ess.profile.read',
      'ess.payslip.read',
      'ess.employee_request.read',
      'ess.employee_request.create',
      'ess.employee_request.submit',
    ];
    for (const userId of [userAId, userBId, managerUserId, unlinkedUserId]) {
      await value.adminPool.query(
        `INSERT INTO user_permissions (tenant_id,user_id,permission_id)
         SELECT $1,$2,id FROM permissions WHERE permission_key = ANY($3::text[])`,
        [tenant.tenantId, userId, essPermissionKeys],
      );
    }
    await value.adminPool.query(
      `INSERT INTO user_permissions (tenant_id,user_id,permission_id)
       SELECT $1,$2,id FROM permissions
        WHERE permission_key = ANY($3::text[])`,
      [tenant.tenantId, userAId, ['ess.attendance.read', 'ess.leave.read']],
    );
    await value.adminPool.query(
      `INSERT INTO user_permissions (tenant_id,user_id,permission_id)
       SELECT $1,$2,id FROM permissions
        WHERE permission_key = ANY($3::text[])`,
      [tenant.tenantId, userAId, ['ess.profile.bank.read', 'ess.profile.government_id.read']],
    );
    await value.adminPool.query(
      `INSERT INTO user_permissions (tenant_id,user_id,permission_id)
       SELECT $1,$2,id FROM permissions WHERE permission_key='ess.profile.personal.read'`,
      [tenant.tenantId, userBId],
    );
    await value.adminPool.query(
      `INSERT INTO user_permissions (tenant_id,user_id,permission_id)
       SELECT $1,$2,id FROM permissions WHERE permission_key='hr.manager_employee.read'`,
      [tenant.tenantId, managerUserId],
    );
    await value.adminPool.query(
      `UPDATE hr_employees
          SET manager_employee_id=$1,
              bank_details=$2::jsonb,
              statutory_details=$3::jsonb
        WHERE tenant_id=$4 AND id=$5`,
      [
        managerEmployeeId,
        JSON.stringify({ account_number: '123456789012' }),
        JSON.stringify({ pan: 'ABCDE1234F' }),
        tenant.tenantId,
        employeeAId,
      ],
    );
    await value.adminPool.query(
      `UPDATE hr_employees SET date_of_birth='1990-02-03'
        WHERE tenant_id=$1 AND id=$2`,
      [tenant.tenantId, employeeBId],
    );
    await value.adminPool.query(
      `UPDATE hr_employees
          SET manager_employee_id=$1
        WHERE tenant_id=$2 AND id=$3`,
      [employeeAId, tenant.tenantId, employeeBId],
    );
    await value.adminPool.query(
      `UPDATE hr_employees SET bank_details=$1::jsonb,statutory_details=$2::jsonb
        WHERE tenant_id=$3 AND id=$4`,
      [
        JSON.stringify({ account_number: '999988887777' }),
        JSON.stringify({ aadhaar: '123456789012' }),
        tenant.tenantId,
        employeeBId,
      ],
    );
    const assignedShiftId = uuidV7();
    await value.adminPool.query(
      `INSERT INTO hr_shifts (
         id,tenant_id,code,name,start_time,end_time,cross_midnight
       ) VALUES ($1,$2,$3,'ESS Night Shift','22:00','06:00',true)`,
      [assignedShiftId, tenant.tenantId, `ESS-NIGHT-${uuidV7().slice(0, 8)}`],
    );
    await value.adminPool.query(
      `INSERT INTO hr_employee_shifts (
         id,tenant_id,employee_id,shift_id,effective_from,effective_to
       ) VALUES ($1,$2,$3,$4,'2026-01-01',NULL)`,
      [uuidV7(), tenant.tenantId, employeeAId, assignedShiftId],
    );
    const leaveTypeId = uuidV7();
    await value.adminPool.query(
      `INSERT INTO hr_leave_types (id,tenant_id,code,name)
       VALUES ($1,$2,$3,'ESS Leave')`,
      [leaveTypeId, tenant.tenantId, `ESS-LEAVE-${uuidV7().slice(0, 8)}`],
    );
    await value.adminPool.query(
      `INSERT INTO hr_leave_requests (
         id,tenant_id,employee_id,leave_type_id,start_date,end_date,days,status
       ) VALUES ($1,$2,$3,$4,'2026-03-16','2026-03-17',2,'APPROVED')`,
      [uuidV7(), tenant.tenantId, employeeAId, leaveTypeId],
    );
    await value.adminPool.query(
      `INSERT INTO hr_attendance (id,tenant_id,employee_id,attendance_date,status)
       VALUES ($1,$2,$3,'2026-03-16','PRESENT')`,
      [uuidV7(), tenant.tenantId, employeeAId],
    );
    const tokenForUser = async (username: string, password: string) =>
      login(
        value.app,
        {
          ...tenantSeed,
          administrator: { ...tenantSeed.administrator, username, password },
        },
        tenant.tenantId,
      );
    const tokenA = await tokenForUser(
      (await value.adminPool.query<{ username: string }>('SELECT username FROM users WHERE id=$1', [userAId])).rows[0]
        .username,
      'EmployeePassword123!',
    );
    const tokenB = await tokenForUser(
      (await value.adminPool.query<{ username: string }>('SELECT username FROM users WHERE id=$1', [userBId])).rows[0]
        .username,
      'EmployeePassword123!',
    );
    const managerToken = await tokenForUser(
      (await value.adminPool.query<{ username: string }>('SELECT username FROM users WHERE id=$1', [managerUserId]))
        .rows[0].username,
      'EmployeePassword123!',
    );
    const unlinkedToken = await tokenForUser(unlinkedUsername, unlinkedPassword);
    const adminUserId = (
      await value.adminPool.query<{ id: string }>('SELECT id FROM users WHERE username=$1', [
        tenantSeed.administrator.username,
      ])
    ).rows[0].id;
    await value.adminPool.query(
      `INSERT INTO hr_employee_documents
         (id,tenant_id,employee_id,document_type,document_reference,status)
       VALUES ($1,$2,$3,'BANK_IDENTITY_VERIFICATION','PRIVATE-ESS-REFERENCE','ACTIVE')`,
      [uuidV7(), tenant.tenantId, employeeAId],
    );

    const createClosedRunWithPayslip = async (
      employeeId: string,
      code: string,
      preparedBy: string,
      finalizedBy: string,
    ) => {
      const periodId = uuidV7();
      const runId = uuidV7();
      const payslipId = uuidV7();
      await value.adminPool.query(
        `INSERT INTO hr_payroll_periods(id,tenant_id,code,period_start,period_end,status,currency)
         VALUES($1,$2,$3,'2026-10-01','2026-10-31','CLOSED','INR')`,
        [periodId, tenant.tenantId, code],
      );
      await value.adminPool.query(
        `INSERT INTO hr_payroll_runs
           (id,tenant_id,payroll_period_id,status,approved_at,closed_at,prepared_by,finalized_by)
         VALUES($1,$2,$3,'CLOSED',NOW(),NOW(),$4,$5)`,
        [runId, tenant.tenantId, periodId, preparedBy, finalizedBy],
      );
      await value.adminPool.query(
        `INSERT INTO hr_payslips
           (id,tenant_id,payroll_run_id,employee_id,gross,deductions,net,status)
         VALUES($1,$2,$3,$4,5000,500,4500,'FINALIZED')`,
        [payslipId, tenant.tenantId, runId, employeeId],
      );
      return { periodId, runId, payslipId };
    };
    const initialPayslipA = await createClosedRunWithPayslip(
      employeeAId,
      `ESS-RELEASE-A-${uuidV7().slice(0, 8)}`,
      userBId,
      userBId,
    );
    const initialPayslipB = await createClosedRunWithPayslip(
      employeeBId,
      `ESS-RELEASE-B-${uuidV7().slice(0, 8)}`,
      userAId,
      userAId,
    );
    await value.adminPool.query('UPDATE hr_payslips SET payroll_run_id=$1 WHERE tenant_id=$2 AND id=$3', [
      initialPayslipA.runId,
      tenant.tenantId,
      initialPayslipB.payslipId,
    ]);
    expect(
      (
        await value.app.inject({
          method: 'POST',
          url: `/api/v1/hr/payslips/${initialPayslipA.payslipId}/release`,
          headers: tenantHeaders,
        })
      ).statusCode,
    ).toBe(400);
    const configuredPolicy = await value.app.inject({
      method: 'PUT',
      url: '/api/v1/hr/payroll/payslip-release-policy',
      headers: tenantHeaders,
      payload: { separationOfDutiesEnabled: false },
    });
    expect(configuredPolicy.statusCode).toBe(200);
    expect(
      (
        await value.app.inject({
          method: 'POST',
          url: `/api/v1/hr/payslips/${initialPayslipA.payslipId}/release`,
          headers: headers(tokenA, tenant.tenantId),
        })
      ).statusCode,
    ).toBe(403);
    const crossTenantRelease = await value.app.inject({
      method: 'POST',
      url: `/api/v1/hr/payslips/${initialPayslipA.payslipId}/release`,
      headers: headers(tokenA, value.tenantB.tenantId),
    });
    expect([401, 403]).toContain(crossTenantRelease.statusCode);
    const unapprovedPayslip = await createClosedRunWithPayslip(
      employeeAId,
      `ESS-RELEASE-UNAPPROVED-${uuidV7().slice(0, 8)}`,
      userBId,
      userBId,
    );
    await value.adminPool.query(
      `UPDATE hr_payroll_runs SET status='SUBMITTED',approved_at=NULL,closed_at=NULL
        WHERE tenant_id=$1 AND id=$2`,
      [tenant.tenantId, unapprovedPayslip.runId],
    );
    expect(
      (
        await value.app.inject({
          method: 'POST',
          url: `/api/v1/hr/payslips/${unapprovedPayslip.payslipId}/release`,
          headers: tenantHeaders,
        })
      ).statusCode,
    ).toBe(400);
    const unclosedPayslip = await createClosedRunWithPayslip(
      employeeAId,
      `ESS-RELEASE-UNCLOSED-${uuidV7().slice(0, 8)}`,
      userBId,
      userBId,
    );
    await value.adminPool.query(
      `UPDATE hr_payroll_runs SET status='APPROVED',closed_at=NULL
        WHERE tenant_id=$1 AND id=$2`,
      [tenant.tenantId, unclosedPayslip.runId],
    );
    expect(
      (
        await value.app.inject({
          method: 'POST',
          url: `/api/v1/hr/payslips/${unclosedPayslip.payslipId}/release`,
          headers: tenantHeaders,
        })
      ).statusCode,
    ).toBe(400);

    const batchPayslipIds = [initialPayslipA.payslipId, initialPayslipB.payslipId].sort();
    const triggerSuffix = uuidV7().replace(/-/g, '');
    const triggerFunction = `test_fail_hr_payslip_release_${triggerSuffix}`;
    const triggerName = `test_fail_hr_payslip_release_${triggerSuffix}`;
    const failedPayslipId = batchPayslipIds[1];
    let failedBatchRelease: Awaited<ReturnType<typeof value.app.inject>> | undefined;
    let triggerFunctionCreated = false;
    let triggerCreated = false;
    try {
      await value.adminPool.query(`
          CREATE FUNCTION public.${quotePostgresIdentifier(triggerFunction)}() RETURNS trigger
          LANGUAGE plpgsql AS $$
          BEGIN
            IF NEW.payslip_id = '${failedPayslipId}'::uuid THEN
              RAISE EXCEPTION 'Injected payslip release history failure.'
                USING ERRCODE = 'P0001';
            END IF;
            RETURN NEW;
          END;
          $$`);
      triggerFunctionCreated = true;
      await value.adminPool.query(`
          CREATE TRIGGER ${quotePostgresIdentifier(triggerName)}
          BEFORE INSERT ON public.hr_payslip_release_history
          FOR EACH ROW EXECUTE FUNCTION public.${quotePostgresIdentifier(triggerFunction)}()`);
      triggerCreated = true;
      failedBatchRelease = await value.app.inject({
        method: 'POST',
        url: `/api/v1/hr/payroll-runs/${initialPayslipA.runId}/payslips/release`,
        headers: tenantHeaders,
        payload: { payslipIds: [initialPayslipA.payslipId, initialPayslipB.payslipId] },
      });
      expect(failedBatchRelease.statusCode).toBe(500);
      const errorResponse = failedBatchRelease.json();
      expect(errorResponse.error).toMatchObject({
        code: 'INTERNAL_SERVER_ERROR',
        message: 'Internal Server Error',
      });
      expect(JSON.stringify(errorResponse)).not.toContain('Injected payslip release history failure.');
      expect(JSON.stringify(errorResponse)).not.toContain('P0001');
      expect(JSON.stringify(errorResponse)).not.toContain(initialPayslipA.payslipId);
      expect(JSON.stringify(errorResponse)).not.toContain(initialPayslipB.payslipId);
      const observedFailure = batchReleaseErrors[batchReleaseErrors.length - 1];
      expect(observedFailure?.requestId).toBe(errorResponse.error.requestId);
      expect(observedFailure?.error).toBeInstanceOf(AggregateError);
      if (!(observedFailure?.error instanceof AggregateError)) {
        throw new Error('Expected the batch release failure to retain its callback and cleanup errors.');
      }
      expect(observedFailure.error.errors[0]).toMatchObject({
        message: 'Injected payslip release history failure.',
        code: 'P0001',
      });
      expect(observedFailure.error.errors[1]).toMatchObject({
        message: expect.stringContaining('current transaction is aborted'),
      });
      const failedReleaseState = await value.adminPool.query<{
        id: string;
        status: string;
        releaseVersion: number;
      }>(
        `SELECT id,status,release_version AS "releaseVersion"
             FROM hr_payslips WHERE tenant_id=$1 AND id=ANY($2::uuid[]) ORDER BY id`,
        [tenant.tenantId, batchPayslipIds],
      );
      expect(failedReleaseState.rows).toEqual(
        batchPayslipIds.map((id) => ({ id, status: 'FINALIZED', releaseVersion: 0 })),
      );
      const failedHistory = await value.adminPool.query<{ count: number }>(
        `SELECT count(*)::int AS count FROM hr_payslip_release_history
            WHERE tenant_id=$1 AND payslip_id=ANY($2::uuid[])`,
        [tenant.tenantId, batchPayslipIds],
      );
      expect(failedHistory.rows[0]?.count).toBe(0);
      const failedAudit = await value.adminPool.query<{ count: number }>(
        `SELECT count(*)::int AS count FROM audit_events
            WHERE tenant_id=$1 AND action='hr.payslip.released' AND resource_id=ANY($2::varchar[])`,
        [tenant.tenantId, batchPayslipIds],
      );
      expect(failedAudit.rows[0]?.count).toBe(0);
    } finally {
      if (triggerFunctionCreated || triggerCreated) {
        await withVerifiedIntegrationAdminCleanup(async (admin) => {
          if (triggerCreated) {
            await admin.query(
              `DROP TRIGGER ${quotePostgresIdentifier(triggerName)} ON public.${quotePostgresIdentifier('hr_payslip_release_history')}`,
            );
            triggerCreated = false;
          }
          if (triggerFunctionCreated) {
            await admin.query(`DROP FUNCTION public.${quotePostgresIdentifier(triggerFunction)}()`);
            triggerFunctionCreated = false;
          }
        });
      }
    }

    const batchRelease = await value.app.inject({
      method: 'POST',
      url: `/api/v1/hr/payroll-runs/${initialPayslipA.runId}/payslips/release`,
      headers: tenantHeaders,
      payload: { payslipIds: [initialPayslipA.payslipId, initialPayslipB.payslipId] },
    });
    expect(batchRelease.statusCode).toBe(200);
    expect(batchRelease.json().payslips).toHaveLength(2);
    expect(batchRelease.json().payslips[0].status).toBe('RELEASED');
    expect(batchRelease.json().payslips[0].releaseVersion).toBe(1);
    const duplicateRelease = await value.app.inject({
      method: 'POST',
      url: `/api/v1/hr/payslips/${initialPayslipA.payslipId}/release`,
      headers: tenantHeaders,
    });
    expect(duplicateRelease.statusCode).toBe(200);
    expect(duplicateRelease.json().payslip.idempotent).toBe(true);
    await value.adminPool.query(
      `UPDATE hr_payroll_runs SET status='APPROVED',closed_at=NULL
        WHERE tenant_id=$1 AND id=$2`,
      [tenant.tenantId, initialPayslipA.runId],
    );
    const correctionForOpenRun = await value.app.inject({
      method: 'POST',
      url: `/api/v1/hr/payslips/${initialPayslipA.payslipId}/corrections`,
      headers: tenantHeaders,
      payload: {
        expectedDocumentVersion: 1,
        idempotencyKey: `payslip-open-run-correction-${uuidV7()}`,
        reason: 'Must not change an unclosed payroll run.',
        changes: { remarks: 'Not applied.' },
      },
    });
    expect(correctionForOpenRun.statusCode).toBe(400);
    await value.adminPool.query(
      `UPDATE hr_payroll_runs SET status='CLOSED',closed_at=NOW()
        WHERE tenant_id=$1 AND id=$2`,
      [tenant.tenantId, initialPayslipA.runId],
    );
    const correctionPayload = {
      expectedDocumentVersion: 1,
      idempotencyKey: `payslip-correction-${uuidV7()}`,
      reason: 'Correct the employee display name and remarks.',
      changes: {
        employeeDisplayName: 'Corrected Employee A',
        employeeCode: 'ESS-A-CORRECTED',
        employeeIdentificationReference: 'ID-REF-2026',
        remarks: 'Corrected non-financial display details.',
        presentationFormat: 'ACCESSIBLE',
      },
    };
    const unauthorizedCorrection = await value.app.inject({
      method: 'POST',
      url: `/api/v1/hr/payslips/${initialPayslipA.payslipId}/corrections`,
      headers: headers(tokenA, tenant.tenantId),
      payload: correctionPayload,
    });
    expect(unauthorizedCorrection.statusCode).toBe(403);
    const [correctionCreated, correctionReplay] = await Promise.all([
      value.app.inject({
        method: 'POST',
        url: `/api/v1/hr/payslips/${initialPayslipA.payslipId}/corrections`,
        headers: tenantHeaders,
        payload: correctionPayload,
      }),
      value.app.inject({
        method: 'POST',
        url: `/api/v1/hr/payslips/${initialPayslipA.payslipId}/corrections`,
        headers: tenantHeaders,
        payload: correctionPayload,
      }),
    ]);
    expect(correctionCreated.statusCode).toBe(200);
    expect(correctionReplay.statusCode).toBe(200);
    expect(correctionCreated.json().correction.id).toBe(correctionReplay.json().correction.id);
    expect(
      [correctionCreated.json().correction.idempotent, correctionReplay.json().correction.idempotent].sort(),
    ).toEqual([false, true]);
    expect(correctionCreated.json().correction).toMatchObject({
      documentVersion: 2,
      previousDocumentVersion: 1,
      status: 'PENDING_RELEASE',
    });
    const financialCorrection = await value.app.inject({
      method: 'POST',
      url: `/api/v1/hr/payslips/${initialPayslipA.payslipId}/corrections`,
      headers: tenantHeaders,
      payload: {
        expectedDocumentVersion: 1,
        idempotencyKey: `payslip-financial-correction-${uuidV7()}`,
        reason: 'Attempt to alter the net amount.',
        changes: { net: '1.00' },
      },
    });
    expect(financialCorrection.statusCode).toBe(400);
    expect(financialCorrection.json().error.message).toContain('Financial corrections are not supported');
    const correctionBeforeRelease = await value.app.inject({
      method: 'GET',
      url: '/api/v1/ess/me',
      headers: headers(tokenA, tenant.tenantId),
    });
    expect(correctionBeforeRelease.statusCode, JSON.stringify(correctionBeforeRelease.json())).toBe(200);
    const oldEssPayslip = correctionBeforeRelease
      .json()
      .payslips.find((slip: { id: string }) => slip.id === initialPayslipA.payslipId);
    expect(oldEssPayslip.document_version).toBe(1);
    expect(oldEssPayslip.display_metadata).toEqual({});
    const correctedRelease = await value.app.inject({
      method: 'POST',
      url: `/api/v1/hr/payslips/${initialPayslipA.payslipId}/versions/2/release`,
      headers: tenantHeaders,
    });
    expect(
      correctedRelease.statusCode,
      JSON.stringify({
        code: correctedRelease.json().error?.code,
        message: correctedRelease.json().error?.message,
        requestId: correctedRelease.json().error?.requestId,
      }),
    ).toBe(200);
    expect(correctedRelease.json().payslip).toMatchObject({
      status: 'RELEASED',
      documentVersion: 2,
      releaseVersion: 2,
    });
    const correctedProfile = await value.app.inject({
      method: 'GET',
      url: '/api/v1/ess/me',
      headers: headers(tokenA, tenant.tenantId),
    });
    const currentEssPayslip = correctedProfile
      .json()
      .payslips.find((slip: { id: string }) => slip.id === initialPayslipA.payslipId);
    expect(currentEssPayslip).toMatchObject({
      document_version: 2,
      display_metadata: correctionPayload.changes,
      gross: '5000.00',
      deductions: '500.00',
      net: '4500.00',
    });
    const versions = await value.app.inject({
      method: 'GET',
      url: `/api/v1/hr/payslips/${initialPayslipA.payslipId}/versions`,
      headers: tenantHeaders,
    });
    expect(versions.statusCode).toBe(200);
    expect(versions.json().activeDocumentVersion).toBe(2);
    expect(versions.json().versions.map((version: { documentVersion: number }) => version.documentVersion)).toEqual([
      1, 2,
    ]);
    await expect(
      value.adminPool.query(
        `UPDATE hr_payslip_correction_versions SET reason='mutated'
          WHERE tenant_id=$1 AND payslip_id=$2 AND document_version=2`,
        [tenant.tenantId, initialPayslipA.payslipId],
      ),
    ).rejects.toThrow('immutable');
    expect(
      (
        await value.adminPool.query<{
          gross: string;
          deductions: string;
          net: string;
          active_document_version: number;
        }>(
          `SELECT gross,deductions,net,active_document_version FROM hr_payslips
            WHERE tenant_id=$1 AND id=$2`,
          [tenant.tenantId, initialPayslipA.payslipId],
        )
      ).rows[0],
    ).toEqual({
      gross: '5000.00',
      deductions: '500.00',
      net: '4500.00',
      active_document_version: 2,
    });
    const releasedProfile = await value.app.inject({
      method: 'GET',
      url: '/api/v1/ess/me',
      headers: headers(tokenA, tenant.tenantId),
    });
    expect(releasedProfile.json().payslips.map((slip: { id: string }) => slip.id)).toContain(initialPayslipA.payslipId);
    expect(releasedProfile.json().payslips.map((slip: { id: string }) => slip.id)).not.toContain(
      initialPayslipB.payslipId,
    );
    const releasedProfileB = await value.app.inject({
      method: 'GET',
      url: '/api/v1/ess/me',
      headers: headers(tokenB, tenant.tenantId),
    });
    expect(releasedProfileB.json().payslips.map((slip: { id: string }) => slip.id)).toContain(
      initialPayslipB.payslipId,
    );
    expect(releasedProfileB.json().payslips.map((slip: { id: string }) => slip.id)).not.toContain(
      initialPayslipA.payslipId,
    );
    expect(
      (
        await value.adminPool.query(
          `SELECT 1 FROM audit_events WHERE tenant_id=$1 AND actor_user_id=$2
            AND resource_id=$3 AND action='ess.payslip.list.read'`,
          [tenant.tenantId, userAId, employeeAId],
        )
      ).rowCount,
    ).toBeGreaterThan(0);
    const withdrawResponse = await value.app.inject({
      method: 'POST',
      url: `/api/v1/hr/payslips/${initialPayslipA.payslipId}/withdraw`,
      headers: tenantHeaders,
    });
    expect(withdrawResponse.statusCode).toBe(200);
    const withdrawnProfile = await value.app.inject({
      method: 'GET',
      url: '/api/v1/ess/me',
      headers: headers(tokenA, tenant.tenantId),
    });
    expect(withdrawnProfile.json().payslips.map((slip: { id: string }) => slip.id)).not.toContain(
      initialPayslipA.payslipId,
    );
    expect(
      (
        await value.adminPool.query<{
          event_type: string;
          release_version: number;
          document_version: number;
          net: string;
        }>(
          `SELECT event_type,release_version,document_version,snapshot->>'net' AS net FROM hr_payslip_release_history
            WHERE tenant_id=$1 AND payslip_id=$2 ORDER BY release_version,event_type`,
          [tenant.tenantId, initialPayslipA.payslipId],
        )
      ).rows,
    ).toEqual([
      { event_type: 'RELEASED', release_version: 1, document_version: 1, net: '4500.00' },
      { event_type: 'RELEASED', release_version: 2, document_version: 2, net: '4500.00' },
      { event_type: 'WITHDRAWN', release_version: 2, document_version: 2, net: '4500.00' },
    ]);
    await expect(
      value.adminPool.query(
        'UPDATE hr_payslip_release_history SET event_type=$1 WHERE tenant_id=$2 AND payslip_id=$3',
        ['RELEASED', tenant.tenantId, initialPayslipA.payslipId],
      ),
    ).rejects.toThrow('append-only');

    const separationPayslip = await createClosedRunWithPayslip(
      employeeAId,
      `ESS-RELEASE-SOD-${uuidV7().slice(0, 8)}`,
      adminUserId,
      adminUserId,
    );
    const enabledSod = await value.app.inject({
      method: 'PUT',
      url: '/api/v1/hr/payroll/payslip-release-policy',
      headers: tenantHeaders,
      payload: { separationOfDutiesEnabled: true },
    });
    expect(enabledSod.statusCode).toBe(200);
    expect(
      (
        await value.app.inject({
          method: 'POST',
          url: `/api/v1/hr/payslips/${separationPayslip.payslipId}/release`,
          headers: tenantHeaders,
        })
      ).statusCode,
    ).toBe(403);
    await value.adminPool.query(
      'UPDATE hr_payroll_runs SET prepared_by=$1,finalized_by=$1 WHERE tenant_id=$2 AND id=$3',
      [userBId, tenant.tenantId, separationPayslip.runId],
    );
    const separatedRelease = await value.app.inject({
      method: 'POST',
      url: `/api/v1/hr/payslips/${separationPayslip.payslipId}/release`,
      headers: tenantHeaders,
    });
    expect(separatedRelease.statusCode).toBe(200);
    expect(
      (
        await value.adminPool.query(
          `SELECT 1 FROM audit_events WHERE tenant_id=$1 AND actor_user_id=$2
            AND resource_id=$3 AND action='hr.payslip.released'`,
          [tenant.tenantId, adminUserId, separationPayslip.payslipId],
        )
      ).rowCount,
    ).toBeGreaterThan(0);

    await value.adminPool.query(
      `INSERT INTO user_permissions (tenant_id,user_id,permission_id)
       SELECT $1,$2,id FROM permissions
        WHERE permission_key = ANY($3::text[])
       ON CONFLICT DO NOTHING`,
      [tenant.tenantId, userBId, ['workflow.task.read', 'workflow.task.decide']],
    );
    const workflowDefinition = await value.app.inject({
      method: 'POST',
      url: '/api/v1/workflow/definitions',
      headers: tenantHeaders,
      payload: {
        documentType: 'HR_PAYSLIP_RELEASE',
        name: `Payslip release approval ${uuidV7()}`,
        approvalRequired: true,
        allowCorrection: false,
        allowDelegation: false,
        levels: [
          {
            levelNumber: 1,
            completionPolicy: 'ANY',
            approverUserIds: [userBId],
          },
        ],
      },
    });
    expect(workflowDefinition.statusCode).toBe(201);
    const workflowVersionId = workflowDefinition.json().workflow.versionId as string;
    expect(
      (
        await value.app.inject({
          method: 'POST',
          url: `/api/v1/workflow/definitions/${workflowVersionId}/validate`,
          headers: tenantHeaders,
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (
        await value.app.inject({
          method: 'POST',
          url: `/api/v1/workflow/definitions/${workflowVersionId}/activate`,
          headers: tenantHeaders,
        })
      ).statusCode,
    ).toBe(200);

    const approvalCorrectionPayload = {
      expectedDocumentVersion: 1,
      idempotencyKey: `payslip-correction-approval-${uuidV7()}`,
      reason: 'Correct the non-financial employee display description.',
      changes: { description: 'Updated display description.' },
    };
    const approvalCorrection = await value.app.inject({
      method: 'POST',
      url: `/api/v1/hr/payslips/${separationPayslip.payslipId}/corrections`,
      headers: tenantHeaders,
      payload: approvalCorrectionPayload,
    });
    expect(approvalCorrection.statusCode).toBe(200);
    const correctionAwaitingApproval = await value.app.inject({
      method: 'POST',
      url: `/api/v1/hr/payslips/${separationPayslip.payslipId}/versions/2/release`,
      headers: tenantHeaders,
    });
    expect(correctionAwaitingApproval.statusCode).toBe(200);
    expect(correctionAwaitingApproval.json().payslip).toMatchObject({
      documentVersion: 2,
      status: 'PENDING_RELEASE',
      releaseStatus: 'PENDING_APPROVAL',
    });
    const correctionWorkflow = (
      await value.adminPool.query<{
        id: string;
        task_id: string;
        document_version: number;
        definition_version_id: string;
      }>(
        `SELECT i.id,t.id AS task_id,i.document_version,i.definition_version_id
           FROM workflow_instances i
           JOIN workflow_tasks t ON t.tenant_id=i.tenant_id AND t.workflow_instance_id=i.id
          WHERE i.tenant_id=$1 AND i.document_type='HR_PAYSLIP_RELEASE'
            AND i.document_id=$2 AND i.document_version=2 AND t.assigned_user_id=$3`,
        [tenant.tenantId, separationPayslip.payslipId, userBId],
      )
    ).rows[0];
    expect(correctionWorkflow).toMatchObject({
      document_version: 2,
      definition_version_id: workflowVersionId,
    });
    const correctionApproval = await value.app.inject({
      method: 'POST',
      url: `/api/v1/workflow/instances/${correctionWorkflow.id}/tasks/${correctionWorkflow.task_id}/decision`,
      headers: headers(tokenB, tenant.tenantId),
      payload: {
        decision: 'APPROVE',
        expectedVersion: 1,
        operationKey: `payslip-correction-approval-decision-${uuidV7()}`,
      },
    });
    expect(correctionApproval.statusCode).toBe(200);
    expect(
      (
        await value.adminPool.query<{ active_document_version: number }>(
          'SELECT active_document_version FROM hr_payslips WHERE tenant_id=$1 AND id=$2',
          [tenant.tenantId, separationPayslip.payslipId],
        )
      ).rows[0].active_document_version,
    ).toBe(1);
    const correctionEssBeforeRelease = await value.app.inject({
      method: 'GET',
      url: '/api/v1/ess/me',
      headers: headers(tokenA, tenant.tenantId),
    });
    expect(
      correctionEssBeforeRelease.json().payslips.find((slip: { id: string }) => slip.id === separationPayslip.payslipId)
        .document_version,
    ).toBe(1);
    const grantCorrectionRelease = await value.app.inject({
      method: 'POST',
      url: `/api/v1/rbac/users/${userAId}/permissions`,
      headers: tenantHeaders,
      payload: { permissionKeys: ['hr.payroll.payslip.release'] },
    });
    expect(grantCorrectionRelease.statusCode).toBe(200);
    const revokeCorrectionRelease = await value.app.inject({
      method: 'DELETE',
      url: `/api/v1/rbac/users/${userAId}/permissions`,
      headers: tenantHeaders,
      payload: { permissionKeys: ['hr.payroll.payslip.release'] },
    });
    expect(revokeCorrectionRelease.statusCode).toBe(200);
    expect(
      (
        await value.app.inject({
          method: 'POST',
          url: `/api/v1/hr/payslips/${separationPayslip.payslipId}/versions/2/release`,
          headers: headers(tokenA, tenant.tenantId),
        })
      ).statusCode,
    ).toBe(403);
    const regrantCorrectionRelease = await value.app.inject({
      method: 'POST',
      url: `/api/v1/rbac/users/${userAId}/permissions`,
      headers: tenantHeaders,
      payload: { permissionKeys: ['hr.payroll.payslip.release'] },
    });
    expect(regrantCorrectionRelease.statusCode).toBe(200);
    const explicitlyReleasedCorrection = await value.app.inject({
      method: 'POST',
      url: `/api/v1/hr/payslips/${separationPayslip.payslipId}/versions/2/release`,
      headers: headers(tokenA, tenant.tenantId),
    });
    expect(explicitlyReleasedCorrection.statusCode).toBe(200);
    expect(explicitlyReleasedCorrection.json().payslip).toMatchObject({
      status: 'RELEASED',
      documentVersion: 2,
      releaseVersion: 2,
    });
    const correctionEssAfterRelease = await value.app.inject({
      method: 'GET',
      url: '/api/v1/ess/me',
      headers: headers(tokenA, tenant.tenantId),
    });
    expect(
      correctionEssAfterRelease.json().payslips.find((slip: { id: string }) => slip.id === separationPayslip.payslipId),
    ).toMatchObject({
      document_version: 2,
      display_metadata: approvalCorrectionPayload.changes,
    });
    const conflictingCorrectionPayload = (idempotencyKey: string, remarks: string) => ({
      expectedDocumentVersion: 2,
      idempotencyKey,
      reason: 'Correct the non-financial remarks.',
      changes: { remarks },
    });
    const concurrentCorrections = await Promise.all([
      value.app.inject({
        method: 'POST',
        url: `/api/v1/hr/payslips/${separationPayslip.payslipId}/corrections`,
        headers: tenantHeaders,
        payload: conflictingCorrectionPayload(`payslip-correction-race-a-${uuidV7()}`, 'Concurrent correction A'),
      }),
      value.app.inject({
        method: 'POST',
        url: `/api/v1/hr/payslips/${separationPayslip.payslipId}/corrections`,
        headers: tenantHeaders,
        payload: conflictingCorrectionPayload(`payslip-correction-race-b-${uuidV7()}`, 'Concurrent correction B'),
      }),
    ]);
    expect(concurrentCorrections.map((response) => response.statusCode).sort()).toEqual([200, 409]);
    expect(
      (
        await value.adminPool.query<{ count: string }>(
          `SELECT count(*)::text AS count FROM hr_payslip_correction_versions
            WHERE tenant_id=$1 AND payslip_id=$2 AND status='PENDING_RELEASE'`,
          [tenant.tenantId, separationPayslip.payslipId],
        )
      ).rows[0].count,
    ).toBe('1');
    const correctionTenantRls = await withTenantContext(
      value.applicationPool,
      'app.current_tenant_id',
      value.tenantB.tenantId,
      (client) =>
        client.query(
          `SELECT id FROM public.hr_payslip_correction_versions
            WHERE tenant_id=$1 AND payslip_id=$2`,
          [tenant.tenantId, separationPayslip.payslipId],
        ),
    );
    expect(correctionTenantRls.rowCount).toBe(0);

    const approvalPayslip = await createClosedRunWithPayslip(
      employeeAId,
      `ESS-RELEASE-WF-${uuidV7().slice(0, 8)}`,
      userBId,
      userBId,
    );
    const pendingRelease = await value.app.inject({
      method: 'POST',
      url: `/api/v1/hr/payslips/${approvalPayslip.payslipId}/release`,
      headers: tenantHeaders,
    });
    expect(pendingRelease.statusCode).toBe(200);
    expect(pendingRelease.json().payslip).toMatchObject({
      status: 'FINALIZED',
      releaseStatus: 'PENDING_APPROVAL',
    });
    const pendingReleaseReplay = await value.app.inject({
      method: 'POST',
      url: `/api/v1/hr/payslips/${approvalPayslip.payslipId}/release`,
      headers: tenantHeaders,
    });
    expect(pendingReleaseReplay.statusCode).toBe(200);
    expect(pendingReleaseReplay.json().payslip.releaseStatus).toBe('PENDING_APPROVAL');
    const changedWorkflow = await value.app.inject({
      method: 'POST',
      url: '/api/v1/workflow/definitions',
      headers: tenantHeaders,
      payload: {
        documentType: 'HR_PAYSLIP_RELEASE',
        name: `No-approval replacement policy ${uuidV7()}`,
        approvalRequired: false,
        allowCorrection: false,
        allowDelegation: false,
        levels: [],
      },
    });
    expect(changedWorkflow.statusCode).toBe(201);
    const changedWorkflowVersionId = changedWorkflow.json().workflow.versionId as string;
    expect(
      (
        await value.app.inject({
          method: 'POST',
          url: `/api/v1/workflow/definitions/${changedWorkflowVersionId}/validate`,
          headers: tenantHeaders,
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (
        await value.app.inject({
          method: 'POST',
          url: `/api/v1/workflow/definitions/${changedWorkflowVersionId}/activate`,
          headers: tenantHeaders,
        })
      ).statusCode,
    ).toBe(200);
    const remainsPending = await value.app.inject({
      method: 'POST',
      url: `/api/v1/hr/payslips/${approvalPayslip.payslipId}/release`,
      headers: tenantHeaders,
    });
    expect(remainsPending.json().payslip.releaseStatus).toBe('PENDING_APPROVAL');
    const beforeApprovalProfile = await value.app.inject({
      method: 'GET',
      url: '/api/v1/ess/me',
      headers: headers(tokenA, tenant.tenantId),
    });
    expect(beforeApprovalProfile.json().payslips.map((slip: { id: string }) => slip.id)).not.toContain(
      approvalPayslip.payslipId,
    );
    const workflowInstance = (
      await value.adminPool.query<{
        id: string;
        task_id: string;
        definition_version_id: string;
      }>(
        `SELECT i.id,t.id AS task_id,i.definition_version_id
           FROM workflow_instances i
           JOIN workflow_tasks t ON t.tenant_id=i.tenant_id AND t.workflow_instance_id=i.id
          WHERE i.tenant_id=$1 AND i.document_type='HR_PAYSLIP_RELEASE'
            AND i.document_id=$2 AND t.assigned_user_id=$3`,
        [tenant.tenantId, approvalPayslip.payslipId, userBId],
      )
    ).rows[0];
    expect(workflowInstance).toBeDefined();
    expect(workflowInstance.definition_version_id).toBe(workflowVersionId);
    const approvalOperationKey = `payslip-release-approval-${uuidV7()}`;
    const reviewerApproval = await value.app.inject({
      method: 'POST',
      url: `/api/v1/workflow/instances/${workflowInstance.id}/tasks/${workflowInstance.task_id}/decision`,
      headers: headers(tokenB, tenant.tenantId),
      payload: {
        decision: 'APPROVE',
        expectedVersion: 1,
        operationKey: approvalOperationKey,
      },
    });
    expect(reviewerApproval.statusCode).toBe(200);
    const approvalReplay = await value.app.inject({
      method: 'POST',
      url: `/api/v1/workflow/instances/${workflowInstance.id}/tasks/${workflowInstance.task_id}/decision`,
      headers: headers(tokenB, tenant.tenantId),
      payload: {
        decision: 'APPROVE',
        expectedVersion: 1,
        operationKey: approvalOperationKey,
      },
    });
    expect(approvalReplay.statusCode).toBe(200);
    expect(approvalReplay.json().result.alreadyApplied).toBe(true);
    expect(
      (
        await value.adminPool.query<{ status: string }>('SELECT status FROM hr_payslips WHERE tenant_id=$1 AND id=$2', [
          tenant.tenantId,
          approvalPayslip.payslipId,
        ])
      ).rows[0].status,
    ).toBe('FINALIZED');
    const grantReleaseToEmployee = await value.app.inject({
      method: 'POST',
      url: `/api/v1/rbac/users/${userAId}/permissions`,
      headers: tenantHeaders,
      payload: { permissionKeys: ['hr.payroll.payslip.release'] },
    });
    expect(grantReleaseToEmployee.statusCode).toBe(200);
    const userAUsername = (
      await value.adminPool.query<{ username: string }>('SELECT username FROM users WHERE id=$1', [userAId])
    ).rows[0].username;
    const tokenGrantedRelease = await tokenForUser(userAUsername, 'EmployeePassword123!');
    const revokeReleaseFromEmployee = await value.app.inject({
      method: 'DELETE',
      url: `/api/v1/rbac/users/${userAId}/permissions`,
      headers: tenantHeaders,
      payload: { permissionKeys: ['hr.payroll.payslip.release'] },
    });
    expect(revokeReleaseFromEmployee.statusCode).toBe(200);
    const revokedReleaserCannotPublish = await value.app.inject({
      method: 'POST',
      url: `/api/v1/hr/payslips/${approvalPayslip.payslipId}/release`,
      headers: headers(tokenGrantedRelease, tenant.tenantId),
    });
    expect(revokedReleaserCannotPublish.statusCode).toBe(403);
    const approverCannotRelease = await value.app.inject({
      method: 'POST',
      url: `/api/v1/hr/payslips/${approvalPayslip.payslipId}/release`,
      headers: headers(tokenB, tenant.tenantId),
    });
    expect(approverCannotRelease.statusCode).toBe(403);
    const explicitReleases = await Promise.all([
      value.app.inject({
        method: 'POST',
        url: `/api/v1/hr/payslips/${approvalPayslip.payslipId}/release`,
        headers: tenantHeaders,
      }),
      value.app.inject({
        method: 'POST',
        url: `/api/v1/hr/payslips/${approvalPayslip.payslipId}/release`,
        headers: tenantHeaders,
      }),
    ]);
    expect(explicitReleases.every((response) => response.statusCode === 200)).toBe(true);
    expect(explicitReleases.every((response) => response.json().payslip.status === 'RELEASED')).toBe(true);
    expect(
      (
        await value.adminPool.query(
          `SELECT 1 FROM hr_payslip_release_history
            WHERE tenant_id=$1 AND payslip_id=$2 AND event_type='RELEASED'`,
          [tenant.tenantId, approvalPayslip.payslipId],
        )
      ).rowCount,
    ).toBe(1);
    const afterApprovalProfile = await value.app.inject({
      method: 'GET',
      url: '/api/v1/ess/me',
      headers: headers(tokenA, tenant.tenantId),
    });
    expect(afterApprovalProfile.json().payslips.map((slip: { id: string }) => slip.id)).toContain(
      approvalPayslip.payslipId,
    );

    expect(
      (
        await value.app.inject({
          method: 'GET',
          url: '/api/v1/ess/me',
          headers: headers(tokenA, tenant.tenantId),
        })
      ).statusCode,
    ).toBe(200);
    const ownProfile = await value.app.inject({
      method: 'GET',
      url: `/api/v1/ess/me?employeeId=${employeeBId}`,
      headers: headers(tokenA, tenant.tenantId),
    });
    expect(ownProfile.statusCode).toBe(200);
    expect(ownProfile.json().employee.employee_no).toBe('ESS-A');
    expect(ownProfile.json().employee.joining_date).toBe('2026-04-01');
    expect(ownProfile.json().employee.bank_details.account_number).toBe('********9012');
    expect(ownProfile.json().employee).not.toHaveProperty('statutory_details');
    expect(ownProfile.json().employee.government_identifiers.pan).toBe('******234F');
    expect(ownProfile.json().employee).not.toHaveProperty('user_id');
    expect(ownProfile.json().employee).not.toHaveProperty('identity_id');
    expect(ownProfile.json().employee).not.toHaveProperty('address');
    expect(ownProfile.json()).not.toHaveProperty('documents');
    expect(ownProfile.json().shifts).toEqual([
      expect.objectContaining({
        name: 'ESS Night Shift',
        start_time: '22:00:00',
        end_time: '06:00:00',
        cross_midnight: true,
        effective_from: '2026-01-01',
        effective_to: null,
      }),
    ]);
    expect(ownProfile.json().leaveHistory).toEqual([
      expect.objectContaining({
        start_date: '2026-03-16',
        end_date: '2026-03-17',
        status: 'APPROVED',
      }),
    ]);
    expect(ownProfile.json().attendance).toEqual([
      expect.objectContaining({
        attendance_date: '2026-03-16',
        status: 'PRESENT',
      }),
    ]);
    const profileWithoutAttendancePermission = await value.app.inject({
      method: 'GET',
      url: '/api/v1/ess/me',
      headers: headers(tokenB, tenant.tenantId),
    });
    expect(profileWithoutAttendancePermission.statusCode).toBe(200);
    expect(profileWithoutAttendancePermission.json().employee.date_of_birth).toBe('1990-02-03');
    expect(profileWithoutAttendancePermission.json()).not.toHaveProperty('shifts');
    expect(profileWithoutAttendancePermission.json()).not.toHaveProperty('leaveHistory');
    expect(profileWithoutAttendancePermission.json()).not.toHaveProperty('attendance');
    expect(
      (
        await value.adminPool.query<{ action: string }>(
          `SELECT action FROM audit_events WHERE tenant_id=$1 AND actor_user_id=$2
            AND resource_id=$3 AND action='ess.profile.read'`,
          [tenant.tenantId, userAId, employeeAId],
        )
      ).rowCount,
    ).toBeGreaterThan(0);
    const hrEmployeeRead = await value.app.inject({
      method: 'GET',
      url: `/api/v1/hr/employees/${employeeAId}`,
      headers: tenantHeaders,
    });
    expect(hrEmployeeRead.statusCode).toBe(200);
    expect(hrEmployeeRead.json().record).not.toHaveProperty('bank_details');
    expect(hrEmployeeRead.json().record).not.toHaveProperty('statutory_details');

    const submittedRequest = await value.app.inject({
      method: 'POST',
      url: '/api/v1/ess/me/requests',
      headers: headers(tokenA, tenant.tenantId),
      payload: {
        requestType: 'PROFILE_UPDATE',
        payload: { notes: 'Update contact details', employee_id: employeeBId },
      },
    });
    expect(submittedRequest.statusCode).toBe(200);
    const createdRequestId = submittedRequest.json().request.id as string;
    const requestOwner = await value.adminPool.query<{ employee_id: string }>(
      'SELECT employee_id FROM hr_employee_requests WHERE id=$1 AND tenant_id=$2',
      [createdRequestId, tenant.tenantId],
    );
    expect(requestOwner.rows[0].employee_id).toBe(employeeAId);
    expect(
      (
        await value.adminPool.query(
          `SELECT 1 FROM audit_events WHERE tenant_id=$1 AND actor_user_id=$2
            AND resource_id=$3 AND action='ess.employee_request.created'`,
          [tenant.tenantId, userAId, createdRequestId],
        )
      ).rowCount,
    ).toBeGreaterThan(0);

    const ownRequests = await value.app.inject({
      method: 'GET',
      url: `/api/v1/ess/me/requests?employeeId=${employeeBId}`,
      headers: headers(tokenA, tenant.tenantId),
    });
    expect(ownRequests.statusCode).toBe(200);
    expect(ownRequests.json().items.map((item: { id: string }) => item.id)).toContain(createdRequestId);
    expect(
      (
        await value.app.inject({
          method: 'GET',
          url: '/api/v1/hr/employees',
          headers: headers(tokenA, tenant.tenantId),
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (
        await value.app.inject({
          method: 'PATCH',
          url: `/api/v1/hr/employees/${employeeBId}`,
          headers: headers(tokenA, tenant.tenantId),
          payload: { first_name: 'Substituted' },
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (
        await value.app.inject({
          method: 'GET',
          url: '/api/v1/hr/employeeDocuments',
          headers: headers(tokenA, tenant.tenantId),
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (
        await value.app.inject({
          method: 'GET',
          url: '/api/v1/ess/me/documents',
          headers: headers(tokenA, tenant.tenantId),
        })
      ).statusCode,
    ).toBe(404);

    const managerList = await value.app.inject({
      method: 'GET',
      url: '/api/v1/hr/manager/employees',
      headers: headers(managerToken, tenant.tenantId),
    });
    expect(managerList.statusCode).toBe(200);
    expect(managerList.json().items.map((item: { id: string }) => item.id)).toEqual([employeeAId]);
    expect(managerList.json().items[0]).not.toHaveProperty('bank_details');
    expect(managerList.json().items[0]).not.toHaveProperty('statutory_details');
    expect(
      (
        await value.app.inject({
          method: 'GET',
          url: `/api/v1/hr/manager/employees/${employeeBId}`,
          headers: headers(managerToken, tenant.tenantId),
        })
      ).statusCode,
    ).toBe(404);
    expect(
      (
        await value.app.inject({
          method: 'GET',
          url: '/api/v1/ess/me',
          headers: headers(unlinkedToken, tenant.tenantId),
        })
      ).statusCode,
    ).toBe(404);
    expect((await value.app.inject({ method: 'GET', url: '/api/v1/ess/me' })).statusCode).toBe(401);

    await value.adminPool.query(
      `UPDATE tenant_modules tm SET enabled=false,disabled_at=NOW()
         FROM modules m WHERE tm.module_id=m.id AND tm.tenant_id=$1 AND m.code='hr'`,
      [tenant.tenantId],
    );
    expect(
      (
        await value.app.inject({
          method: 'POST',
          url: `/api/v1/hr/payslips/${initialPayslipB.payslipId}/withdraw`,
          headers: tenantHeaders,
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (
        await value.app.inject({
          method: 'GET',
          url: '/api/v1/ess/me',
          headers: headers(tokenA, tenant.tenantId),
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (
        await value.adminPool.query<{ count: string }>(
          `SELECT count(*)::text AS count FROM workflow_instances
            WHERE tenant_id=$1 AND id=$2`,
          [tenant.tenantId, workflowInstance.id],
        )
      ).rows[0].count,
    ).toBe('1');
    expect(
      (
        await value.adminPool.query<{ count: string }>(
          `SELECT count(*)::text AS count FROM hr_payslip_release_history
            WHERE tenant_id=$1 AND payslip_id=$2`,
          [tenant.tenantId, approvalPayslip.payslipId],
        )
      ).rows[0].count,
    ).toBe('1');
    await value.adminPool.query(
      `UPDATE tenant_modules tm SET enabled=true,disabled_at=NULL
         FROM modules m WHERE tm.module_id=m.id AND tm.tenant_id=$1 AND m.code='hr'`,
      [tenant.tenantId],
    );
    expect(
      (
        await value.app.inject({
          method: 'GET',
          url: '/api/v1/ess/me',
          headers: headers(tokenA, tenant.tenantId),
        })
      ).statusCode,
    ).toBe(200);

    await value.adminPool.query(
      `DELETE FROM user_permissions up USING permissions p
        WHERE up.permission_id=p.id AND up.tenant_id=$1 AND up.user_id=$2
          AND p.permission_key='ess.profile.read'`,
      [tenant.tenantId, userAId],
    );
    expect(
      (
        await value.app.inject({
          method: 'GET',
          url: '/api/v1/ess/me',
          headers: headers(tokenA, tenant.tenantId),
        })
      ).statusCode,
    ).toBe(403);

    expect(
      (
        await value.app.inject({
          method: 'GET',
          url: '/api/v1/ess/me',
          headers: headers(tokenB, tenant.tenantId),
        })
      ).json().employee.employee_no,
    ).toBe('ESS-B');

    const additionalBranchId = uuidV7();
    await value.adminPool.query(
      `INSERT INTO branches (id,tenant_id,code,name,status,is_head_office,is_default,city,country,timezone)
       VALUES ($1,$2,$3,'HR Release Branch 2','active',false,false,'Mumbai','IN','Asia/Kolkata')`,
      [additionalBranchId, tenant.tenantId, `HRB2-${additionalBranchId.slice(0, 8)}`],
    );
    const ungrantedBranchId = uuidV7();
    await value.adminPool.query(
      `INSERT INTO branches (id,tenant_id,code,name,status,is_head_office,is_default,city,country,timezone)
       VALUES ($1,$2,$3,'HR Release Branch 3','active',false,false,'Nashik','IN','Asia/Kolkata')`,
      [ungrantedBranchId, tenant.tenantId, `HRB3-${ungrantedBranchId.slice(0, 8)}`],
    );
    const branchFinancialYearId = (
      await value.adminPool.query<{ id: string }>(
        `SELECT id FROM financial_years
          WHERE tenant_id=$1 AND is_active=true AND is_deleted=false LIMIT 1`,
        [tenant.tenantId],
      )
    ).rows[0].id;
    await value.adminPool.query('UPDATE financial_years SET branch_id=$1 WHERE tenant_id=$2 AND id=$3', [
      additionalBranchId,
      tenant.tenantId,
      branchFinancialYearId,
    ]);
    await value.adminPool.query('UPDATE hr_employees SET branch_id=$1 WHERE tenant_id=$2 AND id=$3', [
      additionalBranchId,
      tenant.tenantId,
      employeeAId,
    ]);
    const ungrantedBranchSwitch = await value.app.inject({
      method: 'POST',
      url: '/api/v1/auth/context/branch',
      headers: headers(tokenA, tenant.tenantId),
      payload: { branchId: ungrantedBranchId, financialYearId: branchFinancialYearId },
    });
    expect(ungrantedBranchSwitch.statusCode).toBe(401);
    const userReleasePermission = await value.app.inject({
      method: 'POST',
      url: `/api/v1/rbac/users/${userAId}/permissions`,
      headers: tenantHeaders,
      payload: { permissionKeys: ['hr.payroll.payslip.release'] },
    });
    expect(userReleasePermission.statusCode).toBe(200);
    const crossBranchPayslip = await createClosedRunWithPayslip(
      employeeAId,
      `ESS-XBR-${uuidV7().slice(0, 8)}`,
      userBId,
      userBId,
    );
    expect(
      (
        await value.app.inject({
          method: 'POST',
          url: `/api/v1/hr/payslips/${crossBranchPayslip.payslipId}/release`,
          headers: headers(tokenA, tenant.tenantId),
        })
      ).statusCode,
    ).toBe(404);
    const branchGrant = await value.app.inject({
      method: 'POST',
      url: `/api/v1/tenants/current/members/${userAId}/branches/${additionalBranchId}/access`,
      headers: tenantHeaders,
    });
    expect(branchGrant.statusCode).toBe(200);
    const branchSwitch = await value.app.inject({
      method: 'POST',
      url: '/api/v1/auth/context/branch',
      headers: headers(tokenA, tenant.tenantId),
      payload: { branchId: additionalBranchId, financialYearId: branchFinancialYearId },
    });
    expect(branchSwitch.statusCode).toBe(200);
    const crossBranchRelease = await value.app.inject({
      method: 'POST',
      url: `/api/v1/hr/payslips/${crossBranchPayslip.payslipId}/release`,
      headers: headers(tokenA, tenant.tenantId),
    });
    expect(crossBranchRelease.statusCode).toBe(200);
    expect(crossBranchRelease.json().payslip.status).toBe('RELEASED');
    const revokedBranchPayslip = await createClosedRunWithPayslip(
      employeeAId,
      `ESS-XBR-R-${uuidV7().slice(0, 8)}`,
      userBId,
      userBId,
    );
    const branchRevoke = await value.app.inject({
      method: 'DELETE',
      url: `/api/v1/tenants/current/members/${userAId}/branches/${additionalBranchId}/access`,
      headers: tenantHeaders,
    });
    expect(branchRevoke.statusCode).toBe(200);
    const releaseAfterBranchRevocation = await value.app.inject({
      method: 'POST',
      url: `/api/v1/hr/payslips/${revokedBranchPayslip.payslipId}/release`,
      headers: headers(tokenA, tenant.tenantId),
    });
    expect(releaseAfterBranchRevocation.statusCode).toBe(403);
    const branchAudit = await value.adminPool.query<{ action: string; userId: string }>(
      `SELECT action,metadata->>'userId' AS "userId" FROM audit_events
        WHERE tenant_id=$1 AND actor_user_id=$2 AND resource_type='user_branch_access'
          AND resource_id=$3
        ORDER BY action`,
      [tenant.tenantId, adminUserId, additionalBranchId],
    );
    expect(branchAudit.rows).toEqual([
      { action: 'tenant.member.branch_access.assigned', userId: userAId },
      { action: 'tenant.member.branch_access.revoked', userId: userAId },
    ]);
    const crossTenantRls = await withTenantContext(
      value.applicationPool,
      'app.current_tenant_id',
      value.tenantB.tenantId,
      (client) =>
        client.query('SELECT id FROM public.hr_payslips WHERE tenant_id=$1 AND id=$2', [
          tenant.tenantId,
          crossBranchPayslip.payslipId,
        ]),
    );
    expect(crossTenantRls.rowCount).toBe(0);
  });
});
