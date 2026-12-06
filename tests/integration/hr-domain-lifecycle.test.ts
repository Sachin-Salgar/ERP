import { afterAll, describe, expect, it } from 'vitest';
import { v7 as uuidV7 } from 'uuid';
import {
  closeFixture,
  enableTenantModulesForFixture,
  fixture,
  headers,
  login,
  seed,
  suffix,
} from './authorization-proof-fixtures.js';
import { HR_PERMISSION_INVENTORY } from '../../src/application/services/hr-service.js';
import { TenantBootstrapService } from '../../src/application/services/tenant-bootstrap-service.js';
import { PostgresPlatformRepository } from '../../src/infrastructure/database/repositories/postgres-platform-repository.js';
import { withTenantContext } from '../../src/infrastructure/database/tenant-context.js';
import { BcryptPasswordHasher } from '../../src/infrastructure/security/bcrypt-password-hasher.js';

const hrPermissions = [
  ...HR_PERMISSION_INVENTORY.flatMap((entry) =>
    entry.split('.').length === 3
      ? [entry]
      : [`${entry}.create`, `${entry}.read`, `${entry}.update`, `${entry}.delete`],
  ),
  'branch.read',
];

describe('HR domain validation and lifecycle PostgreSQL suite', () => {
  let value: Awaited<ReturnType<typeof fixture>>;

  afterAll(async () => {
    if (value) await closeFixture(value);
  });

  it('enforces employee, recruitment, attendance, leave, and payroll business rules', async () => {
    value = await fixture();
    const repo = new PostgresPlatformRepository(value.pool);
    const bootstrap = new TenantBootstrapService(repo, new BcryptPasswordHasher());
    const tenantSeed = seed('HR Domain', hrPermissions);
    const tenant = await bootstrap.bootstrapTenant(tenantSeed);
    await enableTenantModulesForFixture(value.pool, tenant.tenantId, ['hr']);
    const token = await login(value.app, tenantSeed, tenant.tenantId);

    const hrService = value.app.hrService;
    const ctx = {
      tenantId: tenant.tenantId,
      branchId: tenant.branchId,
      userId: tenant.userId,
    };

    const dept = await hrService.create(ctx, 'departments', { code: 'ENG', name: 'Engineering' });
    const dept2 = await hrService.create(ctx, 'departments', { code: 'OPS', name: 'Operations' });
    const activeGrade = await hrService.create(ctx, 'grades', {
      code: `G-A-${suffix}`.slice(0, 50),
      name: 'Active Grade',
      min_salary: 1000,
      max_salary: 2000,
      status: 'ACTIVE',
    });
    const inactiveGrade = await hrService.create(ctx, 'grades', {
      code: `G-I-${suffix}`.slice(0, 50),
      name: 'Inactive Grade',
      status: 'INACTIVE',
    });
    await expect(
      hrService.create(ctx, 'employees', {
        first_name: 'Inactive',
        last_name: 'Grade',
        joining_date: '2026-05-01',
        grade: inactiveGrade.code,
      }),
    ).rejects.toThrow('Grade must reference an active HR grade');
    await expect(
      hrService.create(ctx, 'positions', {
        code: `POS-INACTIVE-GRADE-${suffix}`.slice(0, 50),
        title: 'Inactive Grade Position',
        department_id: dept.id,
        grade: inactiveGrade.code,
      }),
    ).rejects.toThrow('Grade must reference an active HR grade');
    await expect(
      hrService.create(ctx, 'positions', {
        code: `POS-ACTIVE-GRADE-${suffix}`.slice(0, 50),
        title: 'Active Grade Position',
        department_id: dept.id,
        grade: activeGrade.code,
      }),
    ).resolves.toBeDefined();
    const childDepartment = await hrService.create(ctx, 'departments', {
      code: `SUB-${suffix}`.slice(0, 50),
      name: 'Sub-department',
      parent_id: dept2.id,
      branch_id: tenant.branchId,
    });
    await expect(hrService.update(ctx, 'departments', dept2.id, { parent_id: childDepartment.id })).rejects.toThrow(
      'create a cycle',
    );
    const managerPosition = await hrService.create(ctx, 'positions', {
      code: `POS-MGR-${suffix}`.slice(0, 50),
      title: 'Manager',
      department_id: dept.id,
    });
    const reportPosition = await hrService.create(ctx, 'positions', {
      code: `POS-REP-${suffix}`.slice(0, 50),
      title: 'Reports to Manager',
      department_id: dept.id,
      reports_to_position_id: managerPosition.id,
    });
    await expect(
      hrService.update(ctx, 'positions', managerPosition.id, { reports_to_position_id: reportPosition.id }),
    ).rejects.toThrow('create a cycle');
    const positionVacancy = await hrService.get(ctx, 'positions', reportPosition.id);
    expect(positionVacancy.occupied_headcount).toBe(0);
    expect(positionVacancy.available_headcount).toBeGreaterThanOrEqual(0);
    expect(['VACANT', 'OCCUPIED', 'NOT_AVAILABLE']).toContain(positionVacancy.vacancy_state);

    const auditedDepartment = await hrService.create(ctx, 'departments', {
      code: `AUD-${suffix}`.slice(0, 50),
      name: 'Audited department',
    });
    await hrService.update(ctx, 'departments', auditedDepartment.id, {
      name: 'Updated audited department',
    });
    await hrService.remove(ctx, 'departments', auditedDepartment.id);
    const organizationAudit = await value.adminPool.query<{ action: string }>(
      `SELECT action FROM public.audit_events
        WHERE tenant_id=$1 AND resource_type='hr_department' AND resource_id=$2
        ORDER BY action`,
      [tenant.tenantId, auditedDepartment.id],
    );
    expect(organizationAudit.rows.map((row) => row.action)).toEqual([
      'hr.department.created',
      'hr.department.deactivated',
      'hr.department.updated',
    ]);
    const deactivatedDepartment = await value.adminPool.query<{
      status: string;
      is_deleted: boolean;
    }>('SELECT status,is_deleted FROM public.hr_departments WHERE tenant_id=$1 AND id=$2', [
      tenant.tenantId,
      auditedDepartment.id,
    ]);
    expect(deactivatedDepartment.rows[0]).toEqual({
      status: 'INACTIVE',
      is_deleted: false,
    });

    const orgDeactivationCases = [
      {
        kind: 'businessUnits',
        table: 'hr_business_units',
        code: `BU-${suffix}`,
      },
      { kind: 'divisions', table: 'hr_divisions', code: `DIV-${suffix}` },
      { kind: 'sections', table: 'hr_sections', code: `SEC-${suffix}` },
      { kind: 'teams', table: 'hr_teams', code: `TEAM-${suffix}` },
    ] as const;
    for (const entry of orgDeactivationCases) {
      const record = await hrService.create(ctx, entry.kind, {
        code: entry.code.slice(0, 50),
        name: `Deactivation ${entry.kind}`,
      });
      await hrService.remove(ctx, entry.kind, record.id);
      const persisted = await value.adminPool.query<{ status: string }>(
        `SELECT status FROM public.${entry.table} WHERE tenant_id=$1 AND id=$2`,
        [tenant.tenantId, record.id],
      );
      expect(persisted.rows[0]?.status).toBe('INACTIVE');
    }

    // Employee lifecycle: probation -> active -> transfer -> exit -> rejoin
    const emp = await hrService.create(ctx, 'employees', {
      first_name: 'Domain',
      last_name: 'User',
      joining_date: '2026-01-10',
      employment_status: 'PROBATION',
      employment_type: 'PERMANENT',
      department_id: dept.id,
      branch_id: tenant.branchId,
    });
    expect(emp.employee_no).toBe('EMP-000001');
    const initialEmploymentHistory = await value.adminPool.query<{
      action: string;
      effective_from: string;
      new_value: Record<string, unknown>;
    }>(
      `SELECT action,effective_from::text,new_value
         FROM public.hr_employment_history
        WHERE tenant_id=$1 AND employee_id=$2`,
      [tenant.tenantId, emp.id],
    );
    expect(initialEmploymentHistory.rows).toHaveLength(1);
    expect(initialEmploymentHistory.rows[0]).toMatchObject({
      action: 'JOIN',
      effective_from: '2026-01-10',
      new_value: {
        source: 'HR',
        branch_id: tenant.branchId,
        department_id: dept.id,
      },
    });

    const concurrentEmployees = await Promise.all([
      hrService.create(ctx, 'employees', {
        first_name: 'Concurrent',
        last_name: 'One',
        joining_date: '2026-01-10',
        employment_status: 'ACTIVE',
        employment_type: 'PERMANENT',
        department_id: dept.id,
        branch_id: tenant.branchId,
      }),
      hrService.create(ctx, 'employees', {
        first_name: 'Concurrent',
        last_name: 'Two',
        joining_date: '2026-01-10',
        employment_status: 'ACTIVE',
        employment_type: 'PERMANENT',
        department_id: dept.id,
        branch_id: tenant.branchId,
      }),
    ]);
    expect(concurrentEmployees.map((record) => record.employee_no).sort()).toEqual(['EMP-000002', 'EMP-000003']);
    await expect(
      hrService.create(ctx, 'employees', {
        employee_no: emp.employee_no,
        first_name: 'Duplicate',
        joining_date: '2026-01-10',
        employment_status: 'ACTIVE',
        employment_type: 'PERMANENT',
        branch_id: tenant.branchId,
      }),
    ).rejects.toThrow('Employee number already exists in this tenant.');
    const duplicateEmployeeResponse = await value.app.inject({
      method: 'POST',
      url: '/api/v1/hr/employees',
      headers: headers(token, tenant.tenantId),
      payload: {
        employee_no: emp.employee_no,
        first_name: 'Duplicate',
        joining_date: '2026-01-10',
        employment_status: 'ACTIVE',
        employment_type: 'PERMANENT',
        branch_id: tenant.branchId,
      },
    });
    expect(duplicateEmployeeResponse.statusCode).toBe(409);
    expect(duplicateEmployeeResponse.json().error.message).toBe('Employee number already exists in this tenant.');

    const dayShift = await hrService.create(ctx, 'shifts', {
      code: `DAY-${suffix}`.slice(0, 50),
      name: 'Day shift',
      start_time: '09:00:00',
      end_time: '17:00:00',
    });
    const eveningShift = await hrService.create(ctx, 'shifts', {
      code: `EVE-${suffix}`.slice(0, 50),
      name: 'Evening shift',
      start_time: '17:00:00',
      end_time: '01:00:00',
      cross_midnight: true,
      overtime_after_minutes: 480,
    });
    await hrService.create(ctx, 'employeeShifts', {
      employee_id: emp.id,
      shift_id: dayShift.id,
      effective_from: '2026-01-01',
      effective_to: '2026-01-31',
    });
    await expect(
      hrService.create(ctx, 'employeeShifts', {
        employee_id: emp.id,
        shift_id: eveningShift.id,
        effective_from: '2026-01-31',
      }),
    ).rejects.toThrow('overlapping shift assignment');
    const nextShiftAssignment = await hrService.create(ctx, 'employeeShifts', {
      employee_id: emp.id,
      shift_id: eveningShift.id,
      effective_from: '2026-02-01',
    });
    await expect(
      hrService.update(ctx, 'employeeShifts', nextShiftAssignment.id, {
        effective_from: '2026-01-31',
      }),
    ).rejects.toThrow('overlapping shift assignment');

    const caseOfficerEmployee = await hrService.create(ctx, 'employees', {
      employee_no: `EMP-CASE-${suffix}`.slice(0, 50),
      first_name: 'Case',
      last_name: 'Officer',
      joining_date: '2026-01-10',
      employment_status: 'ACTIVE',
      employment_type: 'PERMANENT',
      department_id: dept.id,
      branch_id: tenant.branchId,
    });
    const simultaneousShiftAssignments = await Promise.allSettled([
      hrService.create(ctx, 'employeeShifts', {
        employee_id: caseOfficerEmployee.id,
        shift_id: dayShift.id,
        effective_from: '2026-03-01',
      }),
      hrService.create(ctx, 'employeeShifts', {
        employee_id: caseOfficerEmployee.id,
        shift_id: eveningShift.id,
        effective_from: '2026-03-01',
      }),
    ]);
    expect(simultaneousShiftAssignments.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(simultaneousShiftAssignments.filter((result) => result.status === 'rejected')).toHaveLength(1);

    await expect(
      hrService.update(ctx, 'employees', emp.id, { manager_employee_id: caseOfficerEmployee.id }),
    ).rejects.toThrow('controlled employee transfer operation');

    const effectiveDate = new Date().toISOString().slice(0, 10);
    await hrService.transferEmployee(ctx, emp.id, {
      managerEmployeeId: caseOfficerEmployee.id,
      effectiveDate,
      reason: 'Assign reporting manager',
    });
    await expect(
      hrService.transferEmployee(ctx, caseOfficerEmployee.id, {
        managerEmployeeId: emp.id,
        effectiveDate,
      }),
    ).rejects.toThrow('create a cycle');
    await hrService.transferEmployee(ctx, emp.id, {
      managerEmployeeId: null,
      effectiveDate,
      reason: 'Clear reporting manager',
    });

    const otherBranch = await repo.createBranch(tenant.tenantId, {
      code: `OTHER-${suffix}`.slice(0, 50),
      name: `Other branch ${suffix}`,
      city: 'Bengaluru',
      country: 'IN',
      timezone: 'UTC',
    });
    const otherBranchDepartment = await hrService.create(ctx, 'departments', {
      code: `OTHER-DEPT-${suffix}`.slice(0, 50),
      name: 'Other branch department',
      branch_id: tenant.branchId,
    });
    await value.adminPool.query('UPDATE public.hr_departments SET branch_id=$1 WHERE tenant_id=$2 AND id=$3', [
      otherBranch.id,
      tenant.tenantId,
      otherBranchDepartment.id,
    ]);
    await expect(
      hrService.create(ctx, 'departments', {
        code: `INVALID-CHILD-${suffix}`.slice(0, 50),
        name: 'Invalid cross-branch child',
        parent_id: otherBranchDepartment.id,
        branch_id: tenant.branchId,
      }),
    ).rejects.toThrow('current branch');

    const otherBranchManager = await hrService.create(ctx, 'employees', {
      employee_no: `EMP-OTHER-${suffix}`.slice(0, 50),
      first_name: 'Other',
      last_name: 'Branch Manager',
      joining_date: '2026-01-10',
      employment_status: 'ACTIVE',
      employment_type: 'PERMANENT',
      department_id: dept.id,
      branch_id: tenant.branchId,
    });
    await value.adminPool.query('UPDATE public.hr_employees SET branch_id=$1 WHERE tenant_id=$2 AND id=$3', [
      otherBranch.id,
      tenant.tenantId,
      otherBranchManager.id,
    ]);
    await expect(
      hrService.transferEmployee(ctx, emp.id, {
        managerEmployeeId: otherBranchManager.id,
        effectiveDate,
      }),
    ).rejects.toThrow('current branch');

    const caseOfficer = await value.app.identityProvisioningService.provisionEmployeeAccess(
      tenant.tenantId,
      caseOfficerEmployee.id,
      tenant.userId,
      {
        username: `case-officer-${suffix}`.slice(0, 50),
        email: `case-officer-${suffix}@example.com`,
        defaultBranchId: tenant.branchId,
      },
    );
    await value.adminPool.query(
      `INSERT INTO public.user_permissions (tenant_id,user_id,permission_id)
       SELECT $1,$2,id FROM public.permissions WHERE permission_key='hr.case.officer'
       ON CONFLICT DO NOTHING`,
      [tenant.tenantId, caseOfficer.userId],
    );

    const grievance = await hrService.create(ctx, 'grievances', {
      employee_id: emp.id,
      grievance_no: `GRV-${suffix}`,
      subject: 'Confidential case access audit',
    });
    await expect(hrService.get(ctx, 'grievances', grievance.id)).rejects.toThrow('HR case not found');
    const caseSummary = await hrService.list(ctx, 'grievances');
    expect(caseSummary.items).toContainEqual(expect.objectContaining({ id: grievance.id, status: 'OPEN' }));
    expect(caseSummary.items[0]).not.toHaveProperty('subject');
    await expect(hrService.remove(ctx, 'grievances', grievance.id)).rejects.toThrow('HR cases cannot be deleted');
    const caseAssignment = await hrService.assignHrCaseParticipant(ctx, 'grievances', grievance.id, {
      userId: caseOfficer.userId,
      participantRole: 'CASE_OFFICER',
      reason: 'Assigned case officer',
    });
    expect(caseAssignment.participant_role).toBe('CASE_OFFICER');
    const caseOfficerContext = { ...ctx, userId: caseOfficer.userId };
    await expect(hrService.get(caseOfficerContext, 'grievances', grievance.id)).resolves.toMatchObject({
      id: grievance.id,
      subject: 'Confidential case access audit',
    });
    const conflictAssignment = await hrService.assignHrCaseParticipant(ctx, 'grievances', grievance.id, {
      userId: caseOfficer.userId,
      participantRole: 'CONFLICTED',
      reason: 'Conflict-of-interest review',
    });
    await expect(hrService.get(caseOfficerContext, 'grievances', grievance.id)).rejects.toThrow('HR case not found');
    await hrService.revokeHrCaseParticipant(
      ctx,
      'grievances',
      grievance.id,
      conflictAssignment.id,
      'Conflict cleared by HR Case Manager',
    );
    await expect(hrService.get(caseOfficerContext, 'grievances', grievance.id)).resolves.toMatchObject({
      id: grievance.id,
    });
    await expect(
      hrService.assignHrCaseParticipant(ctx, 'grievances', grievance.id, {
        userId: tenant.userId,
        participantRole: 'CASE_MANAGER',
        reason: 'Forbidden self-assignment',
      }),
    ).rejects.toThrow('cannot assign a case role to themselves');
    const grievanceAudit = await value.adminPool.query<{ action: string }>(
      `SELECT action FROM public.audit_events
        WHERE tenant_id=$1 AND resource_type='hr_grievance' AND resource_id=$2
        ORDER BY action`,
      [tenant.tenantId, grievance.id],
    );
    expect(grievanceAudit.rows.map((row) => row.action)).toEqual(
      expect.arrayContaining([
        'hr.grievance.created',
        'hr.grievance.detail.read',
        'hr.case.assignment.created',
        'hr.case.assignment.revoked',
      ]),
    );

    const employeeAccess = await value.app.identityProvisioningService.provisionEmployeeAccess(
      tenant.tenantId,
      emp.id,
      tenant.userId,
      {
        username: `employee-${suffix}`.slice(0, 50),
        email: `employee-${suffix}@example.com`,
        defaultBranchId: tenant.branchId,
      },
    );
    await expect(hrService.get({ ...ctx, userId: employeeAccess.userId }, 'grievances', grievance.id)).rejects.toThrow(
      'HR case not found',
    );
    const siblingUserIdentity = (
      await value.adminPool.query<{ identity_id: string }>(
        'SELECT identity_id FROM public.users WHERE tenant_id=$1 AND id=$2',
        [value.tenantA.tenantId, value.tenantA.userId],
      )
    ).rows[0].identity_id;
    await value.adminPool.query('UPDATE public.users SET identity_id=$1 WHERE tenant_id=$2 AND id=$3', [
      employeeAccess.identityId,
      value.tenantA.tenantId,
      value.tenantA.userId,
    ]);
    await value.adminPool.query(
      'UPDATE public.auth_login_identifiers SET identity_id=$1 WHERE tenant_id=$2 AND user_id=$3',
      [employeeAccess.identityId, value.tenantA.tenantId, value.tenantA.userId],
    );
    await value.adminPool.query(
      `UPDATE public.tenant_memberships
          SET identity_id=$1,security_version=security_version+1,updated_at=NOW()
        WHERE tenant_id=$2 AND identity_id=$3`,
      [employeeAccess.identityId, value.tenantA.tenantId, siblingUserIdentity],
    );
    const identityRepository = new PostgresPlatformRepository(value.pool);
    const resolvedTenantIds = async () =>
      (await identityRepository.resolveUsableLoginContexts(employeeAccess.identityId)).contexts
        .filter((context) => context.contextType === 'tenant')
        .map((context) => context.tenantId)
        .sort();
    expect(await resolvedTenantIds()).toEqual([tenant.tenantId, value.tenantA.tenantId].sort());

    await value.app.identityProvisioningService.changeEmployeeAccess(
      tenant.tenantId,
      emp.id,
      tenant.userId,
      'REVOKE',
      'Context-specific access regression',
    );
    expect(await resolvedTenantIds()).toEqual([value.tenantA.tenantId]);
    await value.app.identityProvisioningService.changeEmployeeAccess(
      tenant.tenantId,
      emp.id,
      tenant.userId,
      'RESTORE',
      'Context-specific access regression',
    );
    expect(await resolvedTenantIds()).toEqual([tenant.tenantId, value.tenantA.tenantId].sort());

    await value.app.identityProvisioningService.changeEmployeeAccess(
      tenant.tenantId,
      emp.id,
      tenant.userId,
      'SUSPEND',
      'Context-specific access regression',
    );
    expect(await resolvedTenantIds()).toEqual([value.tenantA.tenantId]);
    await value.app.identityProvisioningService.changeEmployeeAccess(
      tenant.tenantId,
      emp.id,
      tenant.userId,
      'RESTORE',
      'Context-specific access regression',
    );
    expect(await resolvedTenantIds()).toEqual([tenant.tenantId, value.tenantA.tenantId].sort());

    await hrService.updateAccess(ctx, emp.id, 'SUSPEND', 'Context-specific access regression');
    expect(await resolvedTenantIds()).toEqual([value.tenantA.tenantId]);
    await hrService.updateAccess(ctx, emp.id, 'RESTORE', 'Context-specific access regression');
    expect(await resolvedTenantIds()).toEqual([tenant.tenantId, value.tenantA.tenantId].sort());

    const confirmed = await hrService.transitionEmployeeStatus(
      ctx,
      emp.id,
      'ACTIVE',
      '2026-04-10',
      'Probation complete',
    );
    expect(confirmed.employment_status).toBe('ACTIVE');
    expect(confirmed.confirmation_date).toBe('2026-04-10');

    await expect(
      hrService.transitionEmployeeStatus(
        ctx,
        emp.id,
        'SUSPENDED',
        '2025-12-31',
        'Before joining date',
      ),
    ).rejects.toThrow('before the employee joining date');
    await expect(
      hrService.transitionEmployeeStatus(
        ctx,
        emp.id,
        'SUSPENDED',
        '2099-01-01',
        'Future status change',
      ),
    ).rejects.toThrow('Future-effective employee status changes');

    await expect(
      hrService.transferEmployee(ctx, emp.id, {
        departmentId: dept2.id,
        effectiveDate: '2099-01-01',
        reason: 'Future transfer must not apply early',
      }),
    ).rejects.toThrow('before their effective date');
    expect((await hrService.get(ctx, 'employees', emp.id)).department_id).toBe(dept.id);

    const transferred = await hrService.transferEmployee(ctx, emp.id, {
      departmentId: dept2.id,
      effectiveDate: '2026-05-01',
      reason: 'Reorg',
    });
    expect(transferred.department_id).toBe(dept2.id);

    const exited = await hrService.employeeExit(ctx, emp.id, '2026-06-01', 'Resigned', 'RESIGNATION');
    expect(exited.employment_status).toBe('RESIGNED');
    expect(await resolvedTenantIds()).toEqual([value.tenantA.tenantId]);
    await expect(hrService.punch(ctx, emp.id, 'IN', '2026-06-02T09:00:00Z')).rejects.toThrow('active or probation');

    await expect(hrService.rejoinEmployee(ctx, emp.id, '2099-01-01', 'Future rehire')).rejects.toThrow(
      'Future-effective rejoining',
    );
    await expect(hrService.rejoinEmployee(ctx, emp.id, '2026-06-01', 'Invalid rehire date')).rejects.toThrow(
      'after the previous exit date',
    );
    const rejoined = await hrService.rejoinEmployee(ctx, emp.id, '2026-07-01', 'Rehired');
    expect(rejoined.employment_status).toBe('ACTIVE');
    expect(rejoined.exit_date).toBeNull();

    // Attendance rules: duplicate punch, out < in, finalized lock, missing punch guard
    const attIn = await hrService.punch(ctx, emp.id, 'IN', '2026-07-02T09:00:00Z');
    await expect(hrService.punch(ctx, emp.id, 'IN', '2026-07-02T09:00:00Z')).rejects.toThrow(
      'Duplicate attendance punch',
    );
    await expect(hrService.punch(ctx, emp.id, 'OUT', '2026-07-02T08:00:00Z')).rejects.toThrow(
      'cannot precede check-in',
    );
    await hrService.punch(ctx, emp.id, 'OUT', '2026-07-02T18:00:00Z');
    const replayRows = [
      {
        employeeId: emp.id,
        punchAt: '2026-07-03T09:00:00Z',
        direction: 'IN' as const,
        externalReference: `ATT-${suffix}`,
      },
    ];
    await hrService.importAttendance(ctx, 'REPLAY-PROOF', replayRows);
    await hrService.importAttendance(ctx, 'REPLAY-PROOF', replayRows);
    const replayProof = await value.adminPool.query<{ punch_count: number; duplicate_count: number }>(
      `SELECT
         (SELECT count(*)::int
            FROM public.hr_attendance_punches
           WHERE tenant_id=$1 AND employee_id=$2
             AND punched_at=$3 AND direction='IN') AS punch_count,
         (SELECT count(*)::int
            FROM public.hr_attendance_import_rows
           WHERE tenant_id=$1 AND employee_id=$2
             AND punch_at=$3 AND status='DUPLICATE') AS duplicate_count`,
      [tenant.tenantId, emp.id, new Date('2026-07-03T09:00:00Z')],
    );
    expect(replayProof.rows[0]).toMatchObject({ punch_count: 1, duplicate_count: 1 });
    const previewBatch = await hrService.previewAttendanceImport(ctx, 'PREVIEW-PROOF', [
      {
        employeeId: emp.id,
        punchAt: '2026-07-04T09:00:00Z',
        direction: 'IN',
        externalReference: `PREVIEW-${suffix}`,
      },
    ]);
    expect(previewBatch.status).toBe('PREVIEW');
    const previewPunchCount = await value.adminPool.query<{ count: number }>(
      `SELECT count(*)::int AS count
         FROM public.hr_attendance_punches
        WHERE tenant_id=$1 AND employee_id=$2
          AND punched_at=$3`,
      [tenant.tenantId, emp.id, new Date('2026-07-04T09:00:00Z')],
    );
    expect(previewPunchCount.rows[0].count).toBe(0);
    const invalidRowBatch = await hrService.previewAttendanceImport(ctx, 'INVALID-ROW-PROOF', [
      {
        employeeId: '',
        punchAt: 'not-a-timestamp',
        direction: 'IN',
      },
    ]);
    const invalidRows = await hrService.list(ctx, 'attendanceImportRows', 1, 100, undefined, {
      batchId: String(invalidRowBatch.id),
    });
    expect(invalidRows.items).toHaveLength(1);
    expect(invalidRows.items[0]).toMatchObject({
      employee_id: null,
      status: 'INVALID',
    });
    const invalidRowId = String(invalidRows.items[0].id);
    const invalidRowListResponse = await value.app.inject({
      method: 'GET',
      url: `/api/v1/hr/attendanceImportRows?batchId=${invalidRowBatch.id}`,
      headers: headers(token, tenant.tenantId),
    });
    expect(invalidRowListResponse.statusCode).toBe(200);
    expect(invalidRowListResponse.json().items).toHaveLength(1);
    expect(await hrService.get(ctx, 'attendanceImportRows', invalidRowId)).toMatchObject({
      status: 'INVALID',
    });
    await expect(hrService.list(ctx, 'attendanceImportRows')).rejects.toThrow('filtered by batchId');

    const otherBranchId = uuidV7();
    await value.adminPool.query(
      `INSERT INTO branches (id, tenant_id, code, name, status, is_head_office, is_default, city, country, timezone)
       VALUES ($1, $2, $3, 'Attendance Import Branch 2', 'active', false, false, 'Pune', 'IN', 'Asia/Kolkata')`,
      [otherBranchId, tenant.tenantId, `ATT2-${otherBranchId.slice(0, 8)}`],
    );
    await value.adminPool.query('INSERT INTO user_branch_access (tenant_id, user_id, branch_id) VALUES ($1, $2, $3)', [
      tenant.tenantId,
      tenant.userId,
      otherBranchId,
    ]);
    const otherBranchContext = { ...ctx, branchId: otherBranchId };
    expect(
      (
        await hrService.list(otherBranchContext, 'attendanceImportRows', 1, 100, undefined, {
          batchId: String(invalidRowBatch.id),
        })
      ).items,
    ).toHaveLength(0);
    await expect(hrService.get(otherBranchContext, 'attendanceImportRows', invalidRowId)).rejects.toThrow('not found');
    const importReadAudit = await value.adminPool.query<{ action: string; resource_type: string }>(
      `SELECT action, resource_type FROM public.audit_events
        WHERE tenant_id=$1 AND actor_user_id=$2
          AND resource_type='hr_attendance_import_row'
          AND action IN ('hr.attendance_import_row.list.read','hr.attendance_import_row.detail.read')`,
      [tenant.tenantId, tenant.userId],
    );
    expect(importReadAudit.rows.map((row) => row.action)).toContain('hr.attendance_import_row.list.read');
    expect(importReadAudit.rows.map((row) => row.action)).toContain('hr.attendance_import_row.detail.read');

    await expect(
      hrService.commitAttendanceImport({ ...ctx, branchId: uuidV7() }, String(previewBatch.id)),
    ).rejects.toThrow();
    const concurrentCommits = await Promise.allSettled([
      hrService.commitAttendanceImport(ctx, String(previewBatch.id)),
      hrService.commitAttendanceImport(ctx, String(previewBatch.id)),
    ]);
    expect(concurrentCommits.every((result) => result.status === 'fulfilled')).toBe(true);
    const committedBatch = concurrentCommits.find((result) => result.status === 'fulfilled');
    expect(committedBatch?.status).toBe('fulfilled');
    if (committedBatch?.status === 'fulfilled') {
      expect(committedBatch.value.status).toBe('COMMITTED');
    }
    const concurrentPunchCount = await value.adminPool.query<{ count: number }>(
      `SELECT count(*)::int AS count
         FROM public.hr_attendance_punches
        WHERE tenant_id=$1 AND employee_id=$2
          AND punched_at=$3`,
      [tenant.tenantId, emp.id, new Date('2026-07-04T09:00:00Z')],
    );
    expect(concurrentPunchCount.rows[0].count).toBe(1);
    const providerExternalRef = `PROVIDER-${suffix}`;
    const providerBatchA = await hrService.previewAttendanceImport(ctx, 'DEVICE-A', [
      {
        employeeId: emp.id,
        punchAt: '2026-07-05T09:00:00Z',
        direction: 'IN',
        externalReference: providerExternalRef,
      },
    ]);
    await hrService.commitAttendanceImport(ctx, String(providerBatchA.id));
    const providerBatchB = await hrService.previewAttendanceImport(ctx, 'DEVICE-A', [
      {
        employeeId: emp.id,
        punchAt: '2026-07-05T09:00:01Z',
        direction: 'IN',
        externalReference: providerExternalRef,
      },
    ]);
    await hrService.commitAttendanceImport(ctx, String(providerBatchB.id));
    const providerRows = await value.adminPool.query<{ status: string }>(
      `SELECT status
         FROM public.hr_attendance_import_rows
        WHERE tenant_id=$1 AND batch_id=$2`,
      [tenant.tenantId, providerBatchB.id],
    );
    expect(providerRows.rows.every((row) => row.status === 'DUPLICATE')).toBe(true);
    await hrService.evaluateAttendance(ctx, attIn.id);
    const overtime = await hrService.calculateOvertime(ctx, emp.id, attIn.id);
    expect(overtime).toMatchObject({
      minutes: 60,
      rate: '0.0000',
      amount: '0.00',
      status: 'PENDING',
    });
    await expect(hrService.calculateOvertime(ctx, emp.id, attIn.id)).rejects.toThrow('already recorded');
    await hrService.finalizeAttendance(ctx, attIn.id);
    await expect(hrService.punch(ctx, emp.id, 'OUT', '2026-07-02T19:00:00Z')).rejects.toThrow('Finalized attendance');

    // Leave rules: overlap, non-encashable check, policy max days
    const nonEncashableType = await hrService.create(ctx, 'leaveTypes', {
      code: 'SL-DOM',
      name: 'Sick Leave',
      accrual_method: 'ANNUAL',
      annual_entitlement: 5,
      encashable: false,
    });
    await hrService.create(ctx, 'leavePolicies', {
      leave_type_id: nonEncashableType.id,
      name: 'Sick Policy',
      max_consecutive_days: 3,
      allow_half_day: false,
    });
    const encashableType = await hrService.create(ctx, 'leaveTypes', {
      code: 'ENC-DOM',
      name: 'Encashable Annual Leave',
      accrual_method: 'ANNUAL',
      annual_entitlement: 10,
      encashable: true,
    });
    await hrService.initializeLeaveBalances(ctx, emp.id, 2026);

    await expect(
      hrService.create(ctx, 'leaveRequests', {
        employee_id: emp.id,
        leave_type_id: nonEncashableType.id,
        start_date: '2026-08-01',
        end_date: '2026-08-04',
        days: 4,
      }),
    ).rejects.toThrow('maximum consecutive days');

    await hrService.create(ctx, 'leaveRequests', {
      employee_id: emp.id,
      leave_type_id: nonEncashableType.id,
      start_date: '2026-08-10',
      end_date: '2026-08-11',
      days: 2,
    });
    await expect(
      hrService.create(ctx, 'leaveRequests', {
        employee_id: emp.id,
        leave_type_id: nonEncashableType.id,
        start_date: '2026-08-11',
        end_date: '2026-08-12',
        days: 2,
      }),
    ).rejects.toThrow('Overlapping leave request');
    await expect(hrService.encashLeave(ctx, emp.id, nonEncashableType.id, 2026, 1, 500)).rejects.toThrow(
      'not encashable',
    );
    const pendingEncashment = await hrService.encashLeave(ctx, emp.id, encashableType.id, 2026, 2, 2000);
    expect(pendingEncashment.status).toBe('PENDING');
    await expect(hrService.encashLeave(ctx, emp.id, encashableType.id, 2026, 1, 1000)).rejects.toThrow(
      'pending leave encashment',
    );
    const pendingBalance = await value.adminPool.query<{ encashed: string }>(
      'SELECT encashed::text FROM public.hr_leave_balances WHERE tenant_id=$1 AND employee_id=$2 AND leave_type_id=$3 AND year=$4',
      [tenant.tenantId, emp.id, encashableType.id, 2026],
    );
    expect(Number(pendingBalance.rows[0].encashed)).toBe(0);
    await hrService.approveLeaveEncashment(ctx, pendingEncashment.id);
    const approvedBalance = await value.adminPool.query<{ encashed: string }>(
      'SELECT encashed::text FROM public.hr_leave_balances WHERE tenant_id=$1 AND employee_id=$2 AND leave_type_id=$3 AND year=$4',
      [tenant.tenantId, emp.id, encashableType.id, 2026],
    );
    expect(Number(approvedBalance.rows[0].encashed)).toBe(2);
    await expect(hrService.approveLeaveEncashment(ctx, pendingEncashment.id)).rejects.toThrow('pending');
    const rejectedEncashment = await hrService.encashLeave(ctx, emp.id, encashableType.id, 2026, 1, 1000);
    await hrService.rejectLeaveEncashment(ctx, rejectedEncashment.id, 'Not eligible');
    const rejectedState = await value.adminPool.query<{ status: string; encashed: string }>(
      `SELECT e.status,b.encashed::text
         FROM public.hr_leave_encashments e
         JOIN public.hr_leave_balances b
           ON b.tenant_id=e.tenant_id
          AND b.employee_id=e.employee_id
          AND b.leave_type_id=e.leave_type_id
          AND b.year=e.year
        WHERE e.tenant_id=$1 AND e.id=$2`,
      [tenant.tenantId, rejectedEncashment.id],
    );
    expect(rejectedState.rows[0]).toMatchObject({ status: 'REJECTED', encashed: '2.00' });

    // Applications must reference an eligible, workflow-approved job opening.
    const draftReq = await hrService.create(ctx, 'requisitions', {
      requisition_no: 'REQ-DOM-1',
      title: 'QA Engineer',
      vacancies: 1,
    });
    await expect(
      hrService.create(ctx, 'jobOpenings', {
        opening_code: 'OPEN-DOM-1',
        title: 'QA Engineer',
        requisition_id: draftReq.id,
        vacancies: 1,
      }),
    ).rejects.toThrow('must be approved before creating a job opening');
    const cand = await hrService.create(ctx, 'candidates', {
      candidate_no: 'CAND-1',
      name: 'Jane Candidate',
      email: 'jane@example.com',
    });
    await expect(
      hrService.create(ctx, 'candidates', {
        candidate_no: 'CAND-RESUME-1',
        name: 'Unsupported Resume Reference',
        resume_document_id: uuidV7(),
      }),
    ).rejects.toThrow('shared document-storage workflow');
    await expect(
      hrService.update(ctx, 'candidates', cand.id, {
        resume_document_id: uuidV7(),
      }),
    ).rejects.toThrow('shared document-storage workflow');
    await hrService.list(ctx, 'candidates', 1, 20, 'Jane');
    await hrService.get(ctx, 'candidates', cand.id);
    await hrService.update(ctx, 'candidates', cand.id, { phone: '+1-555-0100' });
    const candidateAudit = await value.adminPool.query<{
      action: string;
      resource_id: string | null;
    }>(
      `SELECT action,resource_id FROM public.audit_events
        WHERE tenant_id=$1 AND resource_type='hr_candidate'
          AND (resource_id=$2 OR resource_id IS NULL)
        ORDER BY action`,
      [tenant.tenantId, cand.id],
    );
    expect(candidateAudit.rows).toEqual([
      { action: 'hr.candidate.created', resource_id: cand.id },
      { action: 'hr.candidate.detail.read', resource_id: cand.id },
      { action: 'hr.candidate.list.read', resource_id: null },
      { action: 'hr.candidate.updated', resource_id: cand.id },
    ]);

    const recruitmentWorkflow = value.app.workflowService;
    const financialYearId = (
      await value.adminPool.query<{ id: string }>(
        `SELECT id FROM financial_years WHERE tenant_id=$1 AND is_active=true AND is_deleted=false LIMIT 1`,
        [tenant.tenantId],
      )
    ).rows[0].id;
    const workflowContext = { ...ctx, financialYearId };
    const unconfiguredSubmission = await value.app.inject({
      method: 'POST',
      url: `/api/v1/hr/requisitions/${draftReq.id}/submit`,
      headers: headers(token, tenant.tenantId),
      payload: { expectedVersion: 1 },
    });
    expect(unconfiguredSubmission.statusCode).toBe(400);
    expect(unconfiguredSubmission.json().error.message).toContain(
      'active branch-specific Workflow configuration is required',
    );
    expect((await hrService.get(ctx, 'requisitions', draftReq.id)).status).toBe('DRAFT');

    const recruitmentDefinition = await recruitmentWorkflow.createDefinition(workflowContext, {
      documentType: 'HR_RECRUITMENT_REQUISITION',
      name: 'Explicit no-approval recruitment policy',
      approvalRequired: false,
      allowCorrection: false,
      allowDelegation: false,
      levels: [],
    });
    await recruitmentWorkflow.validateDefinition(workflowContext, recruitmentDefinition.versionId);
    await recruitmentWorkflow.activateDefinition(workflowContext, recruitmentDefinition.versionId);
    const requisitionSubmission = await value.app.inject({
      method: 'POST',
      url: `/api/v1/hr/requisitions/${draftReq.id}/submit`,
      headers: headers(token, tenant.tenantId),
      payload: { expectedVersion: 1 },
    });
    expect(requisitionSubmission.statusCode).toBe(200);
    expect(requisitionSubmission.json().workflow.result.status).toBe('APPROVED');
    expect((await hrService.get(ctx, 'requisitions', draftReq.id)).status).toBe('APPROVED');

    const opening = await hrService.create(ctx, 'jobOpenings', {
      opening_code: 'OPEN-DOM-1',
      title: 'QA Engineer',
      requisition_id: draftReq.id,
      vacancies: 1,
    });
    await expect(
      hrService.create(ctx, 'applications', {
        candidate_id: cand.id,
        job_opening_id: opening.id,
      }),
    ).rejects.toThrow('approved job opening');
    const openingDefinition = await recruitmentWorkflow.createDefinition(workflowContext, {
      documentType: 'HR_JOB_OPENING',
      name: 'Explicit no-approval job opening policy',
      approvalRequired: false,
      allowCorrection: false,
      allowDelegation: false,
      levels: [],
    });
    await recruitmentWorkflow.validateDefinition(workflowContext, openingDefinition.versionId);
    await recruitmentWorkflow.activateDefinition(workflowContext, openingDefinition.versionId);
    await hrService.submitForApproval(ctx, 'jobOpenings', opening.id, 1);
    await expect(
      hrService.create(ctx, 'applications', {
        candidate_id: cand.id,
        job_opening_id: opening.id,
      }),
    ).rejects.toThrow('published, active, and accepting applications');
    await hrService.update(ctx, 'jobOpenings', opening.id, {
      is_published: true,
      is_active: true,
      accepting_applications: true,
      application_starts_at: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
      application_closes_at: new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString(),
    });
    await expect(
      hrService.create(ctx, 'applications', {
        candidate_id: cand.id,
        job_opening_id: opening.id,
      }),
    ).rejects.toThrow('outside its application window');
    await hrService.update(ctx, 'jobOpenings', opening.id, {
      application_starts_at: new Date(Date.now() - 60 * 60 * 1000).toISOString(),
      application_closes_at: new Date(Date.now() - 1000).toISOString(),
    });
    await expect(
      hrService.create(ctx, 'applications', {
        candidate_id: cand.id,
        job_opening_id: opening.id,
      }),
    ).rejects.toThrow('outside its application window');
    await hrService.update(ctx, 'jobOpenings', opening.id, {
      application_closes_at: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
    });
    const openingList = await hrService.list(ctx, 'jobOpenings');
    const displayOpening = openingList.items.find((row) => row.id === opening.id);
    expect(displayOpening?.organization_timezone).toBeTruthy();
    expect(displayOpening?.application_starts_at_local).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
    expect(displayOpening?.application_closes_at_local).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
    await expect(hrService.update(ctx, 'jobOpenings', opening.id, { status: 'APPROVED' })).rejects.toThrow(
      'System-managed HR fields',
    );

    const app = await hrService.create(ctx, 'applications', {
      candidate_id: cand.id,
      job_opening_id: opening.id,
    });
    expect(app).toMatchObject({
      job_opening_id: opening.id,
      requisition_id: draftReq.id,
      status: 'APPLIED',
    });
    await expect(
      hrService.create(ctx, 'applications', {
        candidate_id: cand.id,
        job_opening_id: opening.id,
        status: 'HIRED',
      }),
    ).rejects.toThrow('System-managed HR fields');
    await expect(
      hrService.create(ctx, 'candidateScreenings', {
        candidate_id: cand.id,
        application_id: app.id,
        screening_date: '2026-07-01',
        screened_by: uuidV7(),
      }),
    ).rejects.toThrow('System-managed HR fields');
    await expect(
      hrService.create(ctx, 'candidateScreenings', {
        candidate_id: cand.id,
        application_id: app.id,
        screening_date: '2026-07-01',
        score: 95,
      }),
    ).rejects.toThrow('require an approved screening policy');
    const screening = await hrService.create(ctx, 'candidateScreenings', {
      candidate_id: cand.id,
      application_id: app.id,
      screening_date: '2026-07-01',
      notes: 'Initial qualification review',
    });
    expect(screening).toMatchObject({
      status: 'PENDING',
      screened_by: ctx.userId,
    });
    await expect(hrService.update(ctx, 'candidateScreenings', screening.id, { status: 'PASSED' })).rejects.toThrow(
      'require an approved screening policy',
    );
    await expect(hrService.update(ctx, 'candidateScreenings', screening.id, { screened_by: uuidV7() })).rejects.toThrow(
      'System-managed HR fields',
    );
    await expect(hrService.update(ctx, 'candidateScreenings', screening.id, { score: 95 })).rejects.toThrow(
      'require an approved screening policy',
    );
    await hrService.update(ctx, 'candidateScreenings', screening.id, { notes: 'Reviewed qualification evidence' });
    await hrService.list(ctx, 'candidateScreenings');
    await hrService.get(ctx, 'candidateScreenings', screening.id);
    const screeningAudit = await value.adminPool.query<{
      action: string;
      actorUserId: string;
      resourceId: string | null;
      metadata: Record<string, unknown>;
    }>(
      `SELECT action,actor_user_id AS "actorUserId",resource_id AS "resourceId",metadata
         FROM public.audit_events
        WHERE tenant_id=$1 AND resource_type='hr_candidate_screening'
        ORDER BY created_at,id`,
      [tenant.tenantId],
    );
    expect(screeningAudit.rows).toEqual([
      {
        action: 'hr.candidate_screening.created',
        actorUserId: ctx.userId,
        resourceId: screening.id,
        metadata: { changedFields: 'candidate_id,application_id,screening_date,notes' },
      },
      {
        action: 'hr.candidate_screening.updated',
        actorUserId: ctx.userId,
        resourceId: screening.id,
        metadata: { changedFields: 'notes' },
      },
      {
        action: 'hr.candidate_screening.list.read',
        actorUserId: ctx.userId,
        resourceId: null,
        metadata: { fieldCategories: 'screening_notes' },
      },
      {
        action: 'hr.candidate_screening.detail.read',
        actorUserId: ctx.userId,
        resourceId: screening.id,
        metadata: { fieldCategories: 'screening_notes' },
      },
    ]);
    await expect(hrService.update(ctx, 'applications', app.id, { job_opening_id: uuidV7() })).rejects.toThrow(
      'System-managed HR fields',
    );
    expect((await hrService.update(ctx, 'applications', app.id, { status: 'SCREENING' })).status).toBe('SCREENING');
    expect((await hrService.update(ctx, 'applications', app.id, { status: 'OFFERED' })).status).toBe('OFFERED');
    await expect(hrService.update(ctx, 'applications', app.id, { status: 'SCREENING' })).rejects.toThrow(
      'Invalid application status transition',
    );
    await expect(hrService.update(ctx, 'applications', app.id, { status: 'HIRED' })).rejects.toThrow(
      'System-managed HR fields',
    );
    const offer = await hrService.create(ctx, 'jobOffers', {
      application_id: app.id,
      offer_no: 'OFF-1',
      offered_on: '2026-08-01',
      joining_date: '2026-09-01',
      salary: 70000,
    });
    await hrService.update(ctx, 'jobOpenings', opening.id, {
      status: 'CLOSED',
      accepting_applications: false,
    });
    expect((await hrService.get(ctx, 'applications', app.id)).status).toBe('OFFERED');
    await expect(
      hrService.create(ctx, 'applications', {
        candidate_id: cand.id,
        job_opening_id: opening.id,
      }),
    ).rejects.toThrow('approved job opening and requisition');
    const employeeSequenceBeforeConversion = Number(
      (
        await value.adminPool.query<{ last_number: string }>(
          'SELECT last_number::text FROM public.hr_employee_sequences WHERE tenant_id=$1',
          [tenant.tenantId],
        )
      ).rows[0].last_number,
    );
    await hrService.acceptOffer(ctx, offer.id);
    const onboarded = await hrService.onboardingFromOffer(ctx, offer.id);
    expect(onboarded.employee.branch_id).toBe(tenant.branchId);
    expect(onboarded.employee.employee_no).toBe(`EMP-${String(employeeSequenceBeforeConversion + 1).padStart(6, '0')}`);
    expect((await hrService.get(ctx, 'applications', app.id)).status).toBe('HIRED');
    const applicationAudit = await value.adminPool.query<{
      action: string;
      metadata: Record<string, unknown>;
    }>(
      `SELECT action,metadata FROM public.audit_events
        WHERE tenant_id=$1 AND resource_type='hr_application' AND resource_id=$2
          AND action IN ('hr.application.created','hr.application.status_changed')
        ORDER BY created_at,id`,
      [tenant.tenantId, app.id],
    );
    expect(applicationAudit.rows).toEqual([
      { action: 'hr.application.created', metadata: { toStatus: 'APPLIED' } },
      {
        action: 'hr.application.status_changed',
        metadata: { fromStatus: 'APPLIED', toStatus: 'SCREENING' },
      },
      {
        action: 'hr.application.status_changed',
        metadata: { fromStatus: 'SCREENING', toStatus: 'OFFERED' },
      },
      {
        action: 'hr.application.status_changed',
        metadata: { fromStatus: 'OFFERED', toStatus: 'HIRED' },
      },
    ]);
    await expect(hrService.onboardingFromOffer(ctx, offer.id)).rejects.toThrow(
      'Candidate is already converted to an employee.',
    );
    const employeeSequenceAfterRetry = await value.adminPool.query<{ last_number: string }>(
      'SELECT last_number::text FROM public.hr_employee_sequences WHERE tenant_id=$1',
      [tenant.tenantId],
    );
    expect(Number(employeeSequenceAfterRetry.rows[0].last_number)).toBe(employeeSequenceBeforeConversion + 1);

    // Payroll rules: loan reduction on close, period close blocks recalculation
    const structure = await hrService.create(ctx, 'salaryStructures', {
      code: 'STR-DOM',
      name: 'Domain Structure',
      effective_from: '2026-01-01',
    });
    await hrService.create(ctx, 'employeeSalary', {
      employee_id: emp.id,
      salary_structure_id: structure.id,
      effective_from: '2026-01-01',
      gross_monthly: 50000,
    });
    await hrService.create(ctx, 'employeeSalary', {
      employee_id: onboarded.employee.id,
      salary_structure_id: structure.id,
      effective_from: '2026-01-01',
      gross_monthly: 50000,
    });
    await hrService.create(ctx, 'employeeSalary', {
      employee_id: caseOfficerEmployee.id,
      salary_structure_id: structure.id,
      effective_from: '2026-01-01',
      gross_monthly: 50000,
    });
    const loan = await hrService.create(ctx, 'payrollLoans', {
      employee_id: emp.id,
      loan_type: 'ADVANCE',
      principal: 3000,
      installment_amount: 1000,
      outstanding: 3000,
      start_date: '2026-09-01',
    });
    await hrService.applyWorkflowDecision(ctx, 'HR_PAYROLL_LOAN', loan.id, 'APPROVED');

    const period = await hrService.create(ctx, 'payrollPeriods', {
      code: '2026-09-DOM',
      period_start: '2026-09-01',
      period_end: '2026-09-30',
    });
    const run = await hrService.create(ctx, 'payrollRuns', { payroll_period_id: period.id });
    await expect(hrService.update(ctx, 'payrollRuns', run.id, { validation_status: 'PASSED' })).rejects.toThrow(
      'System-managed HR fields cannot be changed through generic update',
    );
    await expect(hrService.calculatePayroll(ctx, run.id)).rejects.toThrow('versioned attendance/proration policy');
    await expect(hrService.submitForApproval(ctx, 'payrollRuns', run.id)).rejects.toThrow(
      'versioned attendance/proration policy',
    );
    await expect(hrService.applyWorkflowDecision(ctx, 'HR_PAYROLL_RUN', run.id, 'APPROVED')).rejects.toThrow(
      'versioned attendance/proration policy',
    );
    const payrollValidation = await hrService.validatePayroll(ctx, run.id);
    expect(payrollValidation.status).toBe('FAILED');
    expect(payrollValidation.issues).toContainEqual(
      expect.arrayContaining(['ERROR', 'ATTENDANCE_POLICY_NOT_CONFIGURED', expect.any(String)]),
    );
    await value.adminPool.query("UPDATE public.hr_payroll_runs SET status='CALCULATED' WHERE tenant_id=$1 AND id=$2", [
      tenant.tenantId,
      run.id,
    ]);
    await expect(hrService.calculateStatutory(ctx, run.id)).rejects.toThrow('versioned attendance/proration policy');
    const policyIssueCount = await value.adminPool.query<{ count: number }>(
      `SELECT count(*)::int AS count
         FROM public.hr_payroll_validation_results
        WHERE tenant_id=$1 AND payroll_run_id=$2 AND code='ATTENDANCE_POLICY_NOT_CONFIGURED' AND resolved=false`,
      [tenant.tenantId, run.id],
    );
    expect(policyIssueCount.rows[0].count).toBe(1);
    const policyAuditCount = await value.adminPool.query<{ count: number }>(
      `SELECT count(*)::int AS count
         FROM public.audit_events
        WHERE tenant_id=$1 AND resource_type='hr_payroll_run' AND resource_id=$2
          AND action='hr.payroll.attendance_policy_missing' AND outcome='failure'`,
      [tenant.tenantId, run.id],
    );
    expect(policyAuditCount.rows[0].count).toBeGreaterThanOrEqual(2);
    await expect(hrService.postPayrollToFinance(ctx, run.id)).rejects.toThrow('CLOSED');
    await expect(hrService.applyWorkflowDecision(ctx, 'HR_PAYROLL_RUN', run.id, 'APPROVED')).rejects.toThrow(
      'versioned attendance/proration policy',
    );
    await value.adminPool.query("UPDATE public.hr_payroll_runs SET status='APPROVED' WHERE tenant_id=$1 AND id=$2", [
      tenant.tenantId,
      run.id,
    ]);
    await expect(hrService.closePayroll(ctx, run.id)).rejects.toThrow('versioned attendance/proration policy');
    await value.adminPool.query("UPDATE public.hr_payroll_runs SET status='DRAFT' WHERE tenant_id=$1 AND id=$2", [
      tenant.tenantId,
      run.id,
    ]);

    const updatedLoan = await hrService.get(ctx, 'payrollLoans', loan.id);
    expect(Number(updatedLoan.outstanding)).toBe(3000);

    // HTTP route check for employee status endpoint
    const statusRes = await value.app.inject({
      method: 'POST',
      url: `/api/v1/hr/employees/${emp.id}/status`,
      headers: headers(token, tenant.tenantId),
      payload: { status: 'SUSPENDED', effectiveDate: '2026-10-01', reason: 'Audit check' },
    });
    expect(statusRes.statusCode).toBe(200);
    expect(statusRes.json().employee.employment_status).toBe('SUSPENDED');

    const employeeWithoutSalary = await hrService.create(ctx, 'employees', {
      employee_no: 'EMP-DOM-NOSAL',
      first_name: 'Missing',
      last_name: 'Salary',
      joining_date: '2026-01-10',
      employment_status: 'ACTIVE',
      employment_type: 'PERMANENT',
      branch_id: tenant.branchId,
    });
    const validationPeriod = await hrService.create(ctx, 'payrollPeriods', {
      code: '2026-10-DOM',
      period_start: '2026-10-01',
      period_end: '2026-10-31',
    });
    const validationRun = await hrService.create(ctx, 'payrollRuns', {
      payroll_period_id: validationPeriod.id,
    });
    const blockedCalculation = await value.app.inject({
      method: 'POST',
      url: `/api/v1/hr/payroll-runs/${validationRun.id}/calculate`,
      headers: headers(token, tenant.tenantId),
    });
    expect(blockedCalculation.statusCode).toBe(400);
    expect(blockedCalculation.json().error.message).toContain('versioned attendance/proration policy');

    const salaryValidation = await hrService.validatePayroll(ctx, validationRun.id);
    expect(salaryValidation.status).toBe('FAILED');
    expect(salaryValidation.issues).toContainEqual(
      expect.arrayContaining(['ERROR', 'SALARY_ASSIGNMENT_INVALID', expect.stringContaining('EMP-DOM-NOSAL')]),
    );
    expect(salaryValidation.issues).toContainEqual(
      expect.arrayContaining(['ERROR', 'ATTENDANCE_POLICY_NOT_CONFIGURED', expect.any(String)]),
    );

    await hrService.create(ctx, 'employeeSalary', {
      employee_id: employeeWithoutSalary.id,
      salary_structure_id: structure.id,
      effective_from: '2026-10-15',
      gross_monthly: 25000,
    });
    await expect(hrService.calculatePayroll(ctx, validationRun.id)).rejects.toThrow(
      'versioned attendance/proration policy',
    );

    await hrService.create(ctx, 'employeeSalary', {
      employee_id: employeeWithoutSalary.id,
      salary_structure_id: structure.id,
      effective_from: '2026-10-01',
      effective_to: '2026-10-20',
      gross_monthly: 24000,
    });
    await expect(hrService.calculatePayroll(ctx, validationRun.id)).rejects.toThrow(
      'versioned attendance/proration policy',
    );

    const payrollState = await value.adminPool.query<{ status: string; payslips: number }>(
      `SELECT r.status,
              (SELECT count(*)::int
                 FROM public.hr_payslips p
                WHERE p.payroll_run_id=r.id AND p.tenant_id=r.tenant_id) AS payslips
         FROM public.hr_payroll_runs r
        WHERE r.id=$1 AND r.tenant_id=$2`,
      [validationRun.id, tenant.tenantId],
    );
    expect(payrollState.rows[0]).toEqual({ status: 'DRAFT', payslips: 0 });

    await value.adminPool.query('DELETE FROM public.hr_employee_salary WHERE tenant_id=$1 AND employee_id=$2', [
      tenant.tenantId,
      employeeWithoutSalary.id,
    ]);
    await hrService.create(ctx, 'employeeSalary', {
      employee_id: employeeWithoutSalary.id,
      salary_structure_id: structure.id,
      effective_from: '2026-10-01',
      gross_monthly: 25000,
    });
    await expect(hrService.calculatePayroll(ctx, validationRun.id)).rejects.toThrow(
      'versioned attendance/proration policy',
    );
    await value.adminPool.query(
      `UPDATE public.hr_employee_salary
          SET effective_to='2026-10-15'
        WHERE tenant_id=$1 AND employee_id=$2`,
      [tenant.tenantId, employeeWithoutSalary.id],
    );
    const staleSalaryValidation = await hrService.validatePayroll(ctx, validationRun.id);
    expect(staleSalaryValidation.status).toBe('FAILED');
    expect(staleSalaryValidation.issues).toContainEqual(
      expect.arrayContaining(['ERROR', 'SALARY_ASSIGNMENT_INVALID', expect.stringContaining('EMP-DOM-NOSAL')]),
    );
    const recalculationState = await value.adminPool.query<{
      status: string;
      payslips: number;
    }>(
      `SELECT r.status,
              (SELECT count(*)::int
                 FROM public.hr_payslips p
                WHERE p.payroll_run_id=r.id AND p.tenant_id=r.tenant_id) AS payslips
         FROM public.hr_payroll_runs r
        WHERE r.id=$1 AND r.tenant_id=$2`,
      [validationRun.id, tenant.tenantId],
    );
    expect(recalculationState.rows[0]).toEqual({ status: 'DRAFT', payslips: 0 });
    await value.adminPool.query(
      `UPDATE public.hr_employee_salary
          SET effective_to=NULL
        WHERE tenant_id=$1 AND employee_id=$2`,
      [tenant.tenantId, employeeWithoutSalary.id],
    );
    await expect(hrService.calculatePayroll(ctx, validationRun.id)).rejects.toThrow(
      'versioned attendance/proration policy',
    );
    const missingPolicyValidation = await hrService.validatePayroll(ctx, validationRun.id);
    expect(missingPolicyValidation.status).toBe('FAILED');
    expect(missingPolicyValidation.issues).toContainEqual(
      expect.arrayContaining(['ERROR', 'ATTENDANCE_POLICY_NOT_CONFIGURED', expect.any(String)]),
    );
    await value.adminPool.query(
      `UPDATE public.hr_employee_salary
          SET effective_to='2026-10-15'
        WHERE tenant_id=$1 AND employee_id=$2`,
      [tenant.tenantId, employeeWithoutSalary.id],
    );
    await expect(hrService.submitForApproval(ctx, 'payrollRuns', validationRun.id)).rejects.toThrow(
      'versioned attendance/proration policy',
    );
    await expect(hrService.applyWorkflowDecision(ctx, 'HR_PAYROLL_RUN', validationRun.id, 'APPROVED')).rejects.toThrow(
      'versioned attendance/proration policy',
    );
    await value.adminPool.query("UPDATE public.hr_payroll_runs SET status='APPROVED' WHERE tenant_id=$1 AND id=$2", [
      tenant.tenantId,
      validationRun.id,
    ]);
    await expect(hrService.closePayroll(ctx, validationRun.id)).rejects.toThrow(
      'versioned attendance/proration policy',
    );
    await value.adminPool.query("UPDATE public.hr_payroll_runs SET status='DRAFT' WHERE tenant_id=$1 AND id=$2", [
      tenant.tenantId,
      validationRun.id,
    ]);

    const unclosedRun = await value.adminPool.query<{ status: string }>(
      'SELECT status FROM public.hr_payroll_runs WHERE id=$1 AND tenant_id=$2',
      [validationRun.id, tenant.tenantId],
    );
    expect(unclosedRun.rows[0].status).toBe('DRAFT');

    const expiryDates = (
      await value.adminPool.query<{ first: string; changed: string }>(
        `SELECT (CURRENT_DATE + 7)::text AS first, (CURRENT_DATE + 14)::text AS changed`,
      )
    ).rows[0];
    const document = await hrService.create(ctx, 'employeeDocuments', {
      employee_id: emp.id,
      document_type: 'IDENTITY',
      document_reference: `HR-DOM-${suffix}`,
      expiry_date: expiryDates.first,
    });
    const trainingProgram = await hrService.create(ctx, 'trainingPrograms', {
      code: `TRN-${suffix}`.slice(0, 50),
      name: 'Compliance expiry regression',
    });
    const trainingBatch = await hrService.create(ctx, 'trainingBatches', {
      program_id: trainingProgram.id,
      batch_code: `BATCH-${suffix}`.slice(0, 50),
    });
    const enrollment = await hrService.create(ctx, 'trainingEnrollments', {
      batch_id: trainingBatch.id,
      employee_id: emp.id,
    });
    await expect(hrService.completeTraining(ctx, enrollment.id, 92)).rejects.toThrow(
      'Training completion is blocked until an approved program-specific assessment policy is configured.',
    );
    const trainingCompletionState = await value.adminPool.query<{
      status: string;
      attendance_percent: string;
      assessment_count: number;
    }>(
      `SELECT en.status,en.attendance_percent::text,
              (SELECT count(*)::int
                 FROM public.hr_training_assessments a
                WHERE a.tenant_id=en.tenant_id AND a.enrollment_id=en.id) AS assessment_count
         FROM public.hr_training_enrollments en
        WHERE en.id=$1 AND en.tenant_id=$2`,
      [enrollment.id, tenant.tenantId],
    );
    expect(trainingCompletionState.rows[0]).toMatchObject({
      status: 'ENROLLED',
      assessment_count: 0,
    });
    expect(Number(trainingCompletionState.rows[0].attendance_percent)).toBe(0);
    const certificate = await hrService.create(ctx, 'trainingCertificates', {
      enrollment_id: enrollment.id,
      certificate_no: `CERT-${suffix}`.slice(0, 80),
      expires_on: expiryDates.first,
    });
    await Promise.all([hrService.complianceSweep(ctx, 30), hrService.complianceSweep(ctx, 30)]);

    const firstOccurrence = await value.adminPool.query<{
      id: string;
      expiry_date: string;
      status: string;
    }>(
      `SELECT id,expiry_date::text,status
         FROM public.hr_compliance_tasks
        WHERE tenant_id=$1 AND task_type='DOCUMENT_EXPIRY'
          AND source_type='EMPLOYEE_DOCUMENT' AND source_id=$2`,
      [tenant.tenantId, document.id],
    );
    expect(firstOccurrence.rows).toHaveLength(1);
    const firstCertificateOccurrence = await value.adminPool.query<{ id: string }>(
      `SELECT id
         FROM public.hr_compliance_tasks
        WHERE tenant_id=$1 AND task_type='TRAINING_EXPIRY'
          AND source_type='TRAINING_CERTIFICATE' AND source_id=$2`,
      [tenant.tenantId, certificate.id],
    );
    expect(firstCertificateOccurrence.rows).toHaveLength(1);
    await value.adminPool.query(
      `UPDATE public.hr_compliance_tasks
          SET status='COMPLETED',completed_at=NOW()
        WHERE id=$1 AND tenant_id=$2`,
      [firstOccurrence.rows[0].id, tenant.tenantId],
    );
    await value.adminPool.query(
      `UPDATE public.hr_compliance_tasks
          SET status='COMPLETED',completed_at=NOW()
        WHERE id=$1 AND tenant_id=$2`,
      [firstCertificateOccurrence.rows[0].id, tenant.tenantId],
    );
    await hrService.complianceSweep(ctx, 30);
    const completedOccurrences = await value.adminPool.query<{ status: string }>(
      `SELECT status FROM public.hr_compliance_tasks
        WHERE tenant_id=$1 AND id=ANY($2::uuid[])`,
      [tenant.tenantId, [firstOccurrence.rows[0].id, firstCertificateOccurrence.rows[0].id]],
    );
    expect(completedOccurrences.rows).toEqual([{ status: 'COMPLETED' }, { status: 'COMPLETED' }]);

    await hrService.update(ctx, 'employeeDocuments', document.id, {
      expiry_date: expiryDates.changed,
    });
    await hrService.update(ctx, 'trainingCertificates', certificate.id, {
      expires_on: expiryDates.changed,
    });
    await hrService.complianceSweep(ctx, 30);
    const occurrences = await value.adminPool.query<{
      expiry_date: string;
      status: string;
    }>(
      `SELECT expiry_date::text,status
         FROM public.hr_compliance_tasks
        WHERE tenant_id=$1 AND task_type='DOCUMENT_EXPIRY'
          AND source_type='EMPLOYEE_DOCUMENT' AND source_id=$2
        ORDER BY expiry_date`,
      [tenant.tenantId, document.id],
    );
    expect(occurrences.rows).toEqual([
      { expiry_date: expiryDates.first, status: 'COMPLETED' },
      { expiry_date: expiryDates.changed, status: 'OPEN' },
    ]);
    const certificateOccurrences = await value.adminPool.query<{
      expiry_date: string;
      status: string;
    }>(
      `SELECT expiry_date::text,status
         FROM public.hr_compliance_tasks
        WHERE tenant_id=$1 AND task_type='TRAINING_EXPIRY'
          AND source_type='TRAINING_CERTIFICATE' AND source_id=$2
        ORDER BY expiry_date`,
      [tenant.tenantId, certificate.id],
    );
    expect(certificateOccurrences.rows).toEqual([
      { expiry_date: expiryDates.first, status: 'COMPLETED' },
      { expiry_date: expiryDates.changed, status: 'OPEN' },
    ]);

    await value.adminPool.query('UPDATE public.hr_employee_sequences SET last_number=$2::numeric WHERE tenant_id=$1', [
      tenant.tenantId,
      '9007199254740991',
    ]);
    const employeeAfterSafeIntegerLimit = await hrService.create(ctx, 'employees', {
      first_name: 'Sequence',
      last_name: 'Safe integer boundary',
      joining_date: '2026-01-10',
      employment_status: 'ACTIVE',
      employment_type: 'PERMANENT',
      branch_id: tenant.branchId,
    });
    expect(employeeAfterSafeIntegerLimit.employee_no).toBe('EMP-9007199254740992');

    const suppliedLargeEmployeeNumber = await hrService.create(ctx, 'employees', {
      employee_no: 'EMP-9007199254740993',
      first_name: 'Sequence',
      last_name: 'Supplied large number',
      joining_date: '2026-01-10',
      employment_status: 'ACTIVE',
      employment_type: 'PERMANENT',
      branch_id: tenant.branchId,
    });
    expect(suppliedLargeEmployeeNumber.employee_no).toBe('EMP-9007199254740993');
    const employeeAfterSuppliedLargeNumber = await hrService.create(ctx, 'employees', {
      first_name: 'Sequence',
      last_name: 'After supplied number',
      joining_date: '2026-01-10',
      employment_status: 'ACTIVE',
      employment_type: 'PERMANENT',
      branch_id: tenant.branchId,
    });
    expect(employeeAfterSuppliedLargeNumber.employee_no).toBe('EMP-9007199254740994');

    await value.adminPool.query('UPDATE public.hr_employee_sequences SET last_number=$2::numeric WHERE tenant_id=$1', [
      tenant.tenantId,
      '9223372036854775807',
    ]);
    const employeeAfterPostgresBigintLimit = await hrService.create(ctx, 'employees', {
      first_name: 'Sequence',
      last_name: 'PostgreSQL bigint boundary',
      joining_date: '2026-01-10',
      employment_status: 'ACTIVE',
      employment_type: 'PERMANENT',
      branch_id: tenant.branchId,
    });
    expect(employeeAfterPostgresBigintLimit.employee_no).toBe('EMP-9223372036854775808');
    const sequenceAfterBigintBoundary = await value.adminPool.query<{ last_number: string }>(
      'SELECT last_number::text FROM public.hr_employee_sequences WHERE tenant_id=$1',
      [tenant.tenantId],
    );
    expect(sequenceAfterBigintBoundary.rows[0].last_number).toBe('9223372036854775808');

    const largestEmployeeNumberSuffix = '9'.repeat(46);
    await value.adminPool.query('UPDATE public.hr_employee_sequences SET last_number=$2::numeric WHERE tenant_id=$1', [
      tenant.tenantId,
      (BigInt(largestEmployeeNumberSuffix) - 1n).toString(),
    ]);
    const largestEmployeeNumber = await hrService.create(ctx, 'employees', {
      first_name: 'Sequence',
      last_name: 'Largest supported number',
      joining_date: '2026-01-10',
      employment_status: 'ACTIVE',
      employment_type: 'PERMANENT',
      branch_id: tenant.branchId,
    });
    expect(largestEmployeeNumber.employee_no).toBe(`EMP-${largestEmployeeNumberSuffix}`);

    await expect(
      hrService.create(ctx, 'employees', {
        first_name: 'Sequence',
        last_name: 'Column boundary',
        joining_date: '2026-01-10',
        employment_status: 'ACTIVE',
        employment_type: 'PERMANENT',
        branch_id: tenant.branchId,
      }),
    ).rejects.toThrow('Employee number sequence exceeded the supported range.');
    await expect(
      hrService.create(ctx, 'employees', {
        employee_no: `EMP-${'9'.repeat(47)}`,
        first_name: 'Sequence',
        last_name: 'Invalid supplied length',
        joining_date: '2026-01-10',
        employment_status: 'ACTIVE',
        employment_type: 'PERMANENT',
        branch_id: tenant.branchId,
      }),
    ).rejects.toThrow('Employee number cannot exceed 50 characters.');
    const sequenceAtEmployeeNumberLimit = await value.adminPool.query<{ last_number: string }>(
      'SELECT last_number::text FROM public.hr_employee_sequences WHERE tenant_id=$1',
      [tenant.tenantId],
    );
    expect(sequenceAtEmployeeNumberLimit.rows[0].last_number).toBe(largestEmployeeNumberSuffix);

    await expect(
      value.adminPool.query("UPDATE public.hr_employee_sequences SET last_number='1.5'::numeric WHERE tenant_id=$1", [
        tenant.tenantId,
      ]),
    ).rejects.toMatchObject({ code: '23514' });
    await expect(
      value.adminPool.query("UPDATE public.hr_employee_sequences SET last_number='NaN'::numeric WHERE tenant_id=$1", [
        tenant.tenantId,
      ]),
    ).rejects.toMatchObject({ code: '23514' });

    const otherTenantSeed = seed('HR Sequence Isolation', hrPermissions);
    const otherTenant = await bootstrap.bootstrapTenant(otherTenantSeed);
    await enableTenantModulesForFixture(value.pool, otherTenant.tenantId, ['hr']);
    const otherTenantContext = {
      tenantId: otherTenant.tenantId,
      branchId: otherTenant.branchId,
      userId: otherTenant.userId,
    };
    const otherTenantEmployee = await hrService.create(otherTenantContext, 'employees', {
      first_name: 'Tenant',
      last_name: 'Sequence isolation',
      joining_date: '2026-01-10',
      employment_status: 'ACTIVE',
      employment_type: 'PERMANENT',
      branch_id: otherTenant.branchId,
    });
    expect(otherTenantEmployee.employee_no).toBe('EMP-000001');
    const visibleSequences = await withTenantContext(
      value.applicationPool,
      'app.current_tenant_id',
      tenant.tenantId,
      async (client) =>
        (
          await client.query<{ tenant_id: string; last_number: string }>(
            'SELECT tenant_id,last_number::text FROM public.hr_employee_sequences ORDER BY tenant_id',
          )
        ).rows,
    );
    expect(visibleSequences).toEqual([{ tenant_id: tenant.tenantId, last_number: largestEmployeeNumberSuffix }]);
  }, 60000);
});
