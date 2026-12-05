import { describe, expect, it } from 'vitest';
import { v7 as uuidV7 } from 'uuid';
import {
  assertEligibleForErpAccess,
  deriveShiftOvertimeMinutes,
  validateHrCreatePayload,
  validateHrUpdatePayload,
} from '../../src/application/services/hr-validation.js';

describe('HR domain validation rules', () => {
  it('derives overtime from worked time and a positive shift threshold', () => {
    expect(deriveShiftOvertimeMinutes(540, 480)).toBe(60);
    expect(deriveShiftOvertimeMinutes(470, 480)).toBe(0);
    expect(() => deriveShiftOvertimeMinutes(480, 0)).toThrow('A positive shift overtime threshold is required.');
  });

  it('allows employee numbers to be allocated by the tenant sequence', () => {
    expect(() =>
      validateHrCreatePayload('employees', {
        first_name: 'Alice',
        joining_date: '2026-05-01',
      }),
    ).not.toThrow();
  });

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

  it('keeps employee date of birth before joining date on updates', () => {
    const employeeId = uuidV7();
    const current = {
      joining_date: '2026-05-01',
      date_of_birth: '1980-01-01',
    };

    expect(() =>
      validateHrUpdatePayload(
        'employees',
        current,
        { date_of_birth: '2026-05-01' },
        employeeId,
      ),
    ).toThrow('Date of birth must be before joining date');

    expect(() =>
      validateHrUpdatePayload(
        'employees',
        current,
        { date_of_birth: '1980-01-01' },
        employeeId,
      ),
    ).not.toThrow();

    expect(() =>
      validateHrUpdatePayload(
        'employees',
        current,
        { joining_date: '1979-01-01' },
        employeeId,
      ),
    ).toThrow('Date of birth must be before joining date');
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

    expect(() => validateHrUpdatePayload('attendance', { finalized: true }, { status: 'ABSENT' }, uuidV7())).toThrow(
      'Finalized attendance records cannot be modified',
    );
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

  it('validates job-opening windows and only permits controlled reopening', () => {
    const opening = {
      opening_code: 'OPEN-1',
      title: 'Engineer',
      open_date: '2026-05-01',
      close_date: '2026-06-01',
      application_starts_at: '2026-05-01T09:00:00+05:30',
      application_closes_at: '2026-06-01T17:00:00+05:30',
      is_published: true,
      is_active: true,
      accepting_applications: true,
    };
    expect(() => validateHrCreatePayload('jobOpenings', opening)).not.toThrow();
    expect(() =>
      validateHrCreatePayload('jobOpenings', {
        ...opening,
        application_closes_at: '2026-05-01T09:00:00+05:30',
      }),
    ).toThrow('must be before');
    expect(() =>
      validateHrCreatePayload('jobOpenings', {
        ...opening,
        application_starts_at: '2026-05-01T09:00:00',
      }),
    ).toThrow('explicit UTC offset');

    expect(() =>
      validateHrUpdatePayload('jobOpenings', { status: 'CLOSED' }, { status: 'DRAFT' }, uuidV7()),
    ).not.toThrow();
    expect(() =>
      validateHrUpdatePayload('jobOpenings', { status: 'CLOSED' }, { status: 'APPROVED' }, uuidV7()),
    ).toThrow('only be closed');
    expect(() =>
      validateHrUpdatePayload(
        'jobOpenings',
        { status: 'APPROVED', requisition_id: uuidV7() },
        { requisition_id: uuidV7() },
        uuidV7(),
      ),
    ).toThrow('Only a draft job opening');
  });

  it('rejects non-finite interview evaluation scores on create and update', () => {
    for (const score of [Number.NaN, Number.POSITIVE_INFINITY, 'NaN', '', true]) {
      expect(() => validateHrCreatePayload('interviewEvaluations', { score })).toThrow('Score must be a finite number');
      expect(() => validateHrUpdatePayload('interviewEvaluations', { score: 7.5 }, { score }, uuidV7())).toThrow(
        'Score must be a finite number',
      );
    }

    expect(() => validateHrCreatePayload('interviewEvaluations', { score: 7.5 })).not.toThrow();
    expect(() =>
      validateHrUpdatePayload('interviewEvaluations', { score: 7.5 }, { score: '8.25' }, uuidV7()),
    ).not.toThrow();
  });

  it('prevents editing finalized workflow-managed HR records', () => {
    expect(() =>
      validateHrUpdatePayload('leaveRequests', { status: 'APPROVED' }, { reason: 'Edit after approval' }, uuidV7()),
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
