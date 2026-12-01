import { describe, expect, it } from 'vitest';
import { v7 as uuidV7 } from 'uuid';
import {
  assertEligibleForErpAccess,
  validateHrCreatePayload,
  validateHrUpdatePayload,
} from '../../src/application/services/hr-validation.js';

describe('HR domain validation rules', () => {
  it('validates employee creation dates, status, and emails', () => {
    expect(() =>
      validateHrCreatePayload('employees', {
        employee_no: 'EMP-1',
        first_name: 'Alice',
        joining_date: '2026-05-01',
        date_of_birth: '2026-06-01',
      }),
    ).toThrow('Date of birth must be before joining date');

    expect(() =>
      validateHrCreatePayload('employees', {
        employee_no: 'EMP-1',
        first_name: 'Alice',
        joining_date: '2026-05-01',
        confirmation_date: '2026-04-01',
      }),
    ).toThrow('Confirmation date: start date cannot be after end date');

    expect(() =>
      validateHrCreatePayload('employees', {
        employee_no: 'EMP-1',
        first_name: 'Alice',
        joining_date: '2026-05-01',
        work_email: 'not-an-email',
      }),
    ).toThrow('Work email must be a valid email address');
  });

  it('enforces employee status transitions, self-reporting guard, and finalized attendance lock', () => {
    const empId = uuidV7();
    expect(() =>
      validateHrUpdatePayload(
        'employees',
        { employment_status: 'ACTIVE', joining_date: '2026-01-01' },
        { manager_employee_id: empId },
        empId,
      ),
    ).toThrow('cannot report to themselves');

    expect(() =>
      validateHrUpdatePayload(
        'employees',
        { employment_status: 'TERMINATED', joining_date: '2026-01-01' },
        { employment_status: 'ACTIVE' },
        empId,
      ),
    ).toThrow('Cannot transition employee status from TERMINATED to ACTIVE');

    expect(() =>
      validateHrUpdatePayload(
        'attendance',
        { finalized: true },
        { status: 'ABSENT' },
        uuidV7(),
      ),
    ).toThrow('Finalized attendance records cannot be modified');
  });

  it('validates recruitment, attendance correction, leave, and payroll payloads', () => {
    expect(() =>
      validateHrCreatePayload('requisitions', {
        requisition_no: 'REQ-1',
        title: 'Engineer',
        vacancies: 0,
      }),
    ).toThrow('positive integer');

    expect(() =>
      validateHrCreatePayload('attendanceCorrections', {
        employee_id: uuidV7(),
        attendance_date: '2026-05-01',
        requested_check_in: '2026-05-01T18:00:00Z',
        requested_check_out: '2026-05-01T09:00:00Z',
        reason: 'Correction',
      }),
    ).toThrow('check-out must be after check-in');

    expect(() =>
      validateHrCreatePayload('leaveRequests', {
        employee_id: uuidV7(),
        leave_type_id: uuidV7(),
        start_date: '2026-12-30',
        end_date: '2027-01-02',
        days: 4,
      }),
    ).toThrow('same calendar year');

    expect(() =>
      validateHrCreatePayload('payrollLoans', {
        employee_id: uuidV7(),
        loan_type: 'ADVANCE',
        principal: 5000,
        installment_amount: 6000,
        outstanding: 5000,
        start_date: '2026-05-01',
      }),
    ).toThrow('installment amount cannot exceed principal');

    expect(() =>
      validateHrCreatePayload('statutoryRules', {
        code: 'STAT-1',
        name: 'Tax Rule',
        rule_type: 'INCOME',
        effective_from: '2026-04-01',
        configuration: { employeeRate: 120 },
      }),
    ).toThrow('between 0 and 100');
  });

  it('prevents editing finalized workflow-managed HR records', () => {
    expect(() =>
      validateHrUpdatePayload(
        'leaveRequests',
        { status: 'APPROVED' },
        { reason: 'Edit after approval' },
        uuidV7(),
      ),
    ).toThrow('cannot be edited');
  });

  it('enforces eligible employment statuses for ERP access provisioning', () => {
    expect(assertEligibleForErpAccess('ACTIVE')).toBe('ACTIVE');
    expect(assertEligibleForErpAccess('PROBATION')).toBe('PROBATION');
    for (const status of ['EXITED', 'TERMINATED', 'RESIGNED', 'SUSPENDED', 'INACTIVE']) {
      expect(() => assertEligibleForErpAccess(status)).toThrow('ACTIVE or PROBATION');
    }
  });
});
