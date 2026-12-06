import { describe, expect, it } from 'vitest';
import { v7 as uuidV7 } from 'uuid';
import {
  assertEligibleForErpAccess,
  assertNonEmptyText,
  derivePositionVacancy,
  deriveLeaveEntitlement,
  deriveCarryForward,
  deriveWorkingLeaveDays,
  deriveShiftOvertimeMinutes,
  validateHrCreatePayload,
  validateHrUpdatePayload,
} from '../../src/application/services/hr-validation.js';

describe('HR domain validation rules', () => {
  it('derives leave working days excluding weekly offs and holidays', () => {
    expect(
      deriveWorkingLeaveDays(
        '2026-12-07',
        '2026-12-13',
        [0, 6],
        ['2026-12-08', '2026-12-12'],
      ),
    ).toBe(4);
  });

  it('derives carry-forward and expiry modes without deleting historical balances', () => {
    expect(deriveCarryForward(20, 'NONE', 5)).toEqual({ carryForward: 0, expiry: 20 });
    expect(deriveCarryForward(20, 'FULL', 5)).toEqual({ carryForward: 20, expiry: 0 });
    expect(deriveCarryForward(20, 'LIMITED', 5)).toEqual({ carryForward: 5, expiry: 15 });
    expect(deriveCarryForward(20, 'LIMITED_EXPIRY', 5)).toEqual({ carryForward: 5, expiry: 15 });
  });

  it('calculates fixed, periodic and employee-specific leave entitlement safely', () => {
    expect(
      deriveLeaveEntitlement({
        year: 2026,
        entitlementMethod: 'FIXED',
        annualEntitlement: 12,
        periodicAccrualDays: 0,
        employeeOverride: null,
        joiningDate: '2026-01-01',
        leavingDate: null,
        leaveYearStartMonth: 1,
        leaveYearStartDay: 1,
        joiningProrataMethod: 'NONE',
        leavingProrataMethod: 'NONE',
        rounding: 'NONE',
      }),
    ).toBe(12);
    expect(
      deriveLeaveEntitlement({
        year: 2026,
        entitlementMethod: 'PERIODIC',
        annualEntitlement: 12,
        periodicAccrualDays: 1,
        employeeOverride: null,
        joiningDate: '2026-01-01',
        leavingDate: null,
        leaveYearStartMonth: 1,
        leaveYearStartDay: 1,
        joiningProrataMethod: 'NONE',
        leavingProrataMethod: 'NONE',
        rounding: 'NONE',
      }),
    ).toBe(12);
    expect(
      deriveLeaveEntitlement({
        year: 2026,
        entitlementMethod: 'EMPLOYEE_SPECIFIC',
        annualEntitlement: 12,
        periodicAccrualDays: 0,
        employeeOverride: 18,
        joiningDate: '2026-01-01',
        leavingDate: null,
        leaveYearStartMonth: 1,
        leaveYearStartDay: 1,
        joiningProrataMethod: 'NONE',
        leavingProrataMethod: 'NONE',
        rounding: 'NONE',
      }),
    ).toBe(18);
  });

  it('validates configurable leave type policies and leave-year boundaries', () => {
    expect(() =>
      validateHrCreatePayload('leaveTypes', {
        code: 'ANNUAL',
        name: 'Annual Leave',
        entitlement_method: 'PERIODIC',
        periodic_accrual_days: 1,
        carry_forward_mode: 'LIMITED_EXPIRY',
        insufficient_balance_mode: 'NEGATIVE',
        max_negative_balance: 5,
        allow_half_day: true,
        allow_hourly: false,
        leave_year_start_month: 4,
        leave_year_start_day: 1,
      }),
    ).not.toThrow();
    expect(() =>
      validateHrCreatePayload('leaveTypes', {
        code: 'CUSTOM',
        name: 'Custom Leave',
        insufficient_balance_mode: 'LWP',
      }),
    ).toThrow('LWP conversion requires');
    expect(() =>
      validateHrCreatePayload('leavePolicies', {
        name: 'No-Modification Policy',
        leave_type_id: uuidV7(),
        allow_modification: false,
        modification_approval_required: true,
        allow_cancellation_pending: true,
        allow_cancellation_approved: false,
        cancellation_deadline_days: 3,
      }),
    ).not.toThrow();
    expect(() =>
      validateHrCreatePayload('leaveTypes', {
        code: 'CUSTOM',
        name: 'Custom Leave',
        leave_year_start_month: 13,
      }),
    ).toThrow('month must be between');
  });

  it('validates configurable leave policy effective-year boundaries', () => {
    expect(() =>
      validateHrCreatePayload('leavePolicies', {
        name: 'April-March Policy',
        leave_year_start_month: 4,
        leave_year_start_day: 1,
        max_consecutive_days: 10,
      }),
    ).not.toThrow();
    expect(() =>
      validateHrCreatePayload('leavePolicies', {
        name: 'Invalid Policy',
        leave_year_start_day: 32,
      }),
    ).toThrow('year start day');
  });

  it('creates promotion proposals only as tenant-valid DRAFT records', () => {
    const employeeId = uuidV7();
    const positionId = uuidV7();
    expect(() =>
      validateHrCreatePayload('promotionRecords', {
        employee_id: employeeId,
        from_position_id: uuidV7(),
        to_position_id: positionId,
        effective_date: '2026-12-31',
        reason: 'Approved role expansion',
        status: 'DRAFT',
      }),
    ).not.toThrow();
    expect(() =>
      validateHrCreatePayload('promotionRecords', {
        employee_id: employeeId,
        from_position_id: uuidV7(),
        to_position_id: positionId,
        effective_date: '2026-12-31',
        reason: 'Approved role expansion',
        status: 'APPROVED',
      }),
    ).toThrow('created as DRAFT');
  });

  it('derives occupied, available and vacancy state without treating status as vacancy', () => {
    expect(derivePositionVacancy(3, 1, 'OPEN')).toEqual({
      occupiedHeadcount: 1,
      availableHeadcount: 2,
      vacancyState: 'VACANT',
    });
    expect(derivePositionVacancy(2, 2, 'OPEN')).toMatchObject({
      occupiedHeadcount: 2,
      availableHeadcount: 0,
      vacancyState: 'OCCUPIED',
    });
    expect(derivePositionVacancy(2, 1, 'CLOSED')).toMatchObject({
      occupiedHeadcount: 1,
      availableHeadcount: 0,
      vacancyState: 'NOT_AVAILABLE',
    });
  });

  it('requires an explicit ERP access change reason', () => {
    expect(() => assertNonEmptyText(undefined, 'ERP access change reason')).toThrow(
      'ERP access change reason is required',
    );
    expect(() => assertNonEmptyText('  ', 'ERP access change reason')).toThrow(
      'ERP access change reason is required',
    );
  });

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

  it('validates HR grade catalog salary bounds', () => {
    expect(() =>
      validateHrCreatePayload('grades', {
        code: 'G1',
        name: 'Grade 1',
        min_salary: 1000,
        max_salary: 2000,
      }),
    ).not.toThrow();
    expect(() =>
      validateHrCreatePayload('grades', {
        code: 'G1',
        name: 'Grade 1',
        min_salary: 2500,
        max_salary: 2000,
      }),
    ).toThrow('Minimum salary cannot exceed maximum salary');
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
        duration_kind: 'FULL_DAY',
      }),
    ).not.toThrow();

    expect(() =>
      validateHrCreatePayload('leaveRequests', {
        employee_id: uuidV7(),
        leave_type_id: uuidV7(),
        start_date: '2026-12-30',
        end_date: '2026-12-31',
        days: 0.5,
        duration_kind: 'FIRST_HALF',
        first_half: true,
      }),
    ).toThrow('same start and end date');

    expect(() =>
      validateHrCreatePayload('leaveRequests', {
        employee_id: uuidV7(),
        leave_type_id: uuidV7(),
        start_date: '2026-12-30',
        end_date: '2026-12-30',
        days: 0.5,
        duration_kind: 'HOURLY',
        hourly_start_time: '09:00',
        hourly_end_time: '13:00',
      }),
    ).not.toThrow();

    expect(() =>
      validateHrCreatePayload('leaveRequests', {
        employee_id: uuidV7(),
        leave_type_id: uuidV7(),
        start_date: '2026-12-30',
        end_date: '2026-12-30',
        days: 1,
        duration_kind: 'MIXED',
        mixed_leave_segments: [
          { date: '2026-12-30', leave_type_id: uuidV7(), duration_kind: 'FIRST_HALF', duration_days: 0.5 },
          { date: '2026-12-30', leave_type_id: uuidV7(), duration_kind: 'SECOND_HALF', duration_days: 0.5 },
        ],
      }),
    ).not.toThrow();

    expect(() =>
      validateHrCreatePayload('leaveRequests', {
        employee_id: uuidV7(),
        leave_type_id: uuidV7(),
        start_date: '2026-12-30',
        end_date: '2026-12-31',
        days: 2,
        duration_kind: 'MIXED',
        mixed_leave_segments: [
          { date: '2026-12-30', leave_type_id: uuidV7(), duration_kind: 'FULL_DAY', duration_days: 1 },
          { date: '2026-12-31', leave_type_id: uuidV7(), duration_kind: 'FULL_DAY', duration_days: 1 },
        ],
      }),
    ).not.toThrow();

    expect(() =>
      validateHrCreatePayload('leaveRequests', {
        employee_id: uuidV7(),
        leave_type_id: uuidV7(),
        start_date: '2026-12-30',
        end_date: '2026-12-31',
        days: 0.5,
        duration_kind: 'MIXED',
        mixed_leave_segments: [
          {
            date: '2026-12-30',
            leave_type_id: uuidV7(),
            duration_kind: 'HOURLY',
            duration_days: 0.25,
            hourly_start_time: '09:00',
            hourly_end_time: '11:00',
          },
          {
            date: '2026-12-31',
            leave_type_id: uuidV7(),
            duration_kind: 'HOURLY',
            duration_days: 0.25,
            hourly_start_time: '14:00',
            hourly_end_time: '16:00',
          },
        ],
      }),
    ).not.toThrow();

    expect(() =>
      validateHrCreatePayload('leaveRequests', {
        employee_id: uuidV7(),
        leave_type_id: uuidV7(),
        start_date: '2026-12-30',
        end_date: '2026-12-30',
        days: 1,
        duration_kind: 'MIXED',
        mixed_leave_segments: [
          { date: '2026-12-30', leave_type_id: uuidV7(), duration_kind: 'FIRST_HALF', duration_days: 0.5 },
          { date: '2026-12-30', leave_type_id: uuidV7(), duration_kind: 'FIRST_HALF', duration_days: 0.5 },
        ],
      }),
    ).toThrow('overlapping');

    expect(() =>
      validateHrCreatePayload('leaveRequests', {
        employee_id: uuidV7(),
        leave_type_id: uuidV7(),
        start_date: '2026-12-30',
        end_date: '2026-12-31',
        days: 2,
        duration_kind: 'MIXED',
        mixed_leave_segments: [
          { date: '2026-12-30', leave_type_id: uuidV7(), duration_kind: 'FULL_DAY', duration_days: 1 },
          { date: '2026-12-31', leave_type_id: uuidV7(), duration_kind: 'FULL_DAY', duration_days: 0.5 },
        ],
      }),
    ).toThrow('reconcile');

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
