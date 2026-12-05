/** Domain validation rules and state-transition invariants for HR capabilities. */
import { ValidationError } from '../../domain/errors.js';

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const ISO_TIMESTAMP_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,6})?)?(?:Z|[+-]\d{2}:\d{2})$/i;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const EMPLOYMENT_STATUSES = [
  'ACTIVE',
  'PROBATION',
  'SUSPENDED',
  'RESIGNED',
  'TERMINATED',
  'EXITED',
  'INACTIVE',
] as const;

export type EmploymentStatus = (typeof EMPLOYMENT_STATUSES)[number];

export const ELIGIBLE_ERP_ACCESS_STATUSES = new Set<EmploymentStatus>(['ACTIVE', 'PROBATION']);

export function assertEligibleForErpAccess(status: unknown): EmploymentStatus {
  const normalized = typeof status === 'string' ? status.trim().toUpperCase() : '';
  if (!ELIGIBLE_ERP_ACCESS_STATUSES.has(normalized as EmploymentStatus)) {
    throw new ValidationError('Only ACTIVE or PROBATION employees can receive ERP access.');
  }
  return normalized as EmploymentStatus;
}

export const EMPLOYEE_STATUS_TRANSITIONS: Record<EmploymentStatus, readonly EmploymentStatus[]> = {
  PROBATION: ['ACTIVE', 'SUSPENDED', 'RESIGNED', 'TERMINATED', 'EXITED'],
  ACTIVE: ['PROBATION', 'SUSPENDED', 'RESIGNED', 'TERMINATED', 'EXITED'],
  SUSPENDED: ['ACTIVE', 'RESIGNED', 'TERMINATED', 'EXITED'],
  RESIGNED: ['EXITED'],
  TERMINATED: [],
  EXITED: [],
  INACTIVE: ['ACTIVE'],
};

export const APPLICATION_STATUS_TRANSITIONS: Record<string, readonly string[]> = {
  APPLIED: ['SCREENING', 'INTERVIEW', 'OFFERED', 'REJECTED', 'WITHDRAWN'],
  SCREENING: ['INTERVIEW', 'OFFERED', 'REJECTED', 'WITHDRAWN'],
  INTERVIEW: ['OFFERED', 'REJECTED', 'WITHDRAWN'],
  OFFERED: ['HIRED', 'REJECTED', 'WITHDRAWN'],
  HIRED: [],
  REJECTED: [],
  WITHDRAWN: [],
};

export function assertIsoDate(value: unknown, label: string): string {
  if (typeof value !== 'string' || !ISO_DATE_RE.test(value.trim())) {
    throw new ValidationError(`${label} must be a valid YYYY-MM-DD date.`);
  }
  const normalized = value.trim();
  const parsed = new Date(`${normalized}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== normalized) {
    throw new ValidationError(`${label} is not a valid calendar date.`);
  }
  return normalized;
}

function assertOptionalIsoTimestamp(value: unknown, label: string): number | null {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string' || !ISO_TIMESTAMP_RE.test(value)) {
    throw new ValidationError(`${label} must be an ISO timestamp with an explicit UTC offset.`);
  }
  const timestamp = Date.parse(value);
  if (!Number.isFinite(timestamp)) throw new ValidationError(`${label} is invalid.`);
  return timestamp;
}

export function assertDateOrder(start: string | null | undefined, end: string | null | undefined, label: string): void {
  if (!start || !end) return;
  if (start > end) {
    throw new ValidationError(`${label}: start date cannot be after end date.`);
  }
}

export function assertPositiveNumber(value: unknown, label: string): number {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) {
    throw new ValidationError(`${label} must be greater than zero.`);
  }
  return n;
}

export function deriveShiftOvertimeMinutes(workedMinutes: number, overtimeAfterMinutes: number): number {
  if (!Number.isSafeInteger(workedMinutes) || workedMinutes < 0) {
    throw new ValidationError('Worked minutes must be a non-negative whole number.');
  }
  if (!Number.isSafeInteger(overtimeAfterMinutes) || overtimeAfterMinutes <= 0) {
    throw new ValidationError('A positive shift overtime threshold is required.');
  }
  return Math.max(0, workedMinutes - overtimeAfterMinutes);
}

export function assertNonNegativeNumber(value: unknown, label: string): number {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) {
    throw new ValidationError(`${label} cannot be negative.`);
  }
  return n;
}

function assertFiniteNumber(value: unknown, label: string): number {
  const isEmptyString = typeof value === 'string' && !value.trim();
  const number = Number(value);
  if ((typeof value !== 'number' && typeof value !== 'string') || isEmptyString || !Number.isFinite(number)) {
    throw new ValidationError(`${label} must be a finite number.`);
  }
  return number;
}

export function assertNonEmptyText(value: unknown, label: string): string {
  if (typeof value !== 'string' || !value.trim()) {
    throw new ValidationError(`${label} is required.`);
  }
  return value.trim();
}

export function assertOptionalEmail(value: unknown, label: string): void {
  if (value === undefined || value === null || value === '') return;
  if (typeof value !== 'string' || !EMAIL_RE.test(value.trim())) {
    throw new ValidationError(`${label} must be a valid email address.`);
  }
}

export function validateHrCreatePayload(kind: string, input: Record<string, unknown>): void {
  switch (kind) {
    case 'employees': {
      if (input.employee_no !== undefined && input.employee_no !== null && input.employee_no !== '') {
        assertNonEmptyText(input.employee_no, 'Employee number');
      }
      assertNonEmptyText(input.first_name, 'First name');
      const joiningDate = assertIsoDate(input.joining_date, 'Joining date');
      if (input.date_of_birth !== undefined && input.date_of_birth !== null) {
        const dob = assertIsoDate(input.date_of_birth, 'Date of birth');
        if (dob >= joiningDate) {
          throw new ValidationError('Date of birth must be before joining date.');
        }
      }
      if (input.confirmation_date !== undefined && input.confirmation_date !== null) {
        const conf = assertIsoDate(input.confirmation_date, 'Confirmation date');
        assertDateOrder(joiningDate, conf, 'Confirmation date');
      }
      if (input.exit_date !== undefined && input.exit_date !== null) {
        const exitDate = assertIsoDate(input.exit_date, 'Exit date');
        assertDateOrder(joiningDate, exitDate, 'Exit date');
      }
      if (
        input.employment_status !== undefined &&
        !EMPLOYMENT_STATUSES.includes(String(input.employment_status) as EmploymentStatus)
      ) {
        throw new ValidationError('Invalid employment status.');
      }
      assertOptionalEmail(input.personal_email, 'Personal email');
      assertOptionalEmail(input.work_email, 'Work email');
      return;
    }

    case 'departments':
    case 'divisions':
    case 'sections':
    case 'teams':
    case 'businessUnits':
    case 'legalEntities':
    case 'competencies':
    case 'trainingPrograms':
    case 'trainingCatalog':
    case 'attendanceRules': {
      assertNonEmptyText(input.code, 'Code');
      assertNonEmptyText(input.name, 'Name');
      return;
    }

    case 'positions': {
      assertNonEmptyText(input.code, 'Position code');
      assertNonEmptyText(input.title, 'Position title');
      if (input.budgeted_headcount !== undefined) {
        assertNonNegativeNumber(input.budgeted_headcount, 'Budgeted headcount');
      }
      return;
    }

    case 'grades': {
      assertNonEmptyText(input.code, 'Grade code');
      assertNonEmptyText(input.name, 'Grade name');
      if (input.min_salary !== undefined && input.min_salary !== null) {
        assertNonNegativeNumber(input.min_salary, 'Minimum salary');
      }
      if (input.max_salary !== undefined && input.max_salary !== null) {
        assertNonNegativeNumber(input.max_salary, 'Maximum salary');
      }
      if (
        input.min_salary !== undefined &&
        input.min_salary !== null &&
        input.max_salary !== undefined &&
        input.max_salary !== null &&
        Number(input.min_salary) > Number(input.max_salary)
      ) {
        throw new ValidationError('Minimum salary cannot exceed maximum salary.');
      }
      return;
    }

    case 'requisitions': {
      assertNonEmptyText(input.requisition_no, 'Requisition number');
      assertNonEmptyText(input.title, 'Requisition title');
      if (input.vacancies !== undefined) {
        const vacancies = Number(input.vacancies);
        if (!Number.isInteger(vacancies) || vacancies < 1) {
          throw new ValidationError('Requisition vacancies must be a positive integer.');
        }
      }
      return;
    }

    case 'jobOpenings': {
      assertNonEmptyText(input.opening_code, 'Opening code');
      assertNonEmptyText(input.title, 'Opening title');
      if (input.vacancies !== undefined) {
        const vacancies = Number(input.vacancies);
        if (!Number.isInteger(vacancies) || vacancies < 1) {
          throw new ValidationError('Job opening vacancies must be a positive integer.');
        }
      }
      const openDate = input.open_date ? assertIsoDate(input.open_date, 'Open date') : null;
      const closeDate = input.close_date ? assertIsoDate(input.close_date, 'Close date') : null;
      assertDateOrder(openDate, closeDate, 'Job opening dates');
      const start = assertOptionalIsoTimestamp(input.application_starts_at, 'Application start');
      const close = assertOptionalIsoTimestamp(input.application_closes_at, 'Application close');
      if (start !== null && close !== null && start >= close) {
        throw new ValidationError('Application start must be before application close.');
      }
      for (const field of ['is_published', 'is_active', 'accepting_applications']) {
        if (input[field] !== undefined && typeof input[field] !== 'boolean') {
          throw new ValidationError(`${field} must be a boolean.`);
        }
      }
      return;
    }

    case 'candidates': {
      assertNonEmptyText(input.candidate_no, 'Candidate number');
      assertNonEmptyText(input.name, 'Candidate name');
      assertOptionalEmail(input.email, 'Candidate email');
      return;
    }

    case 'interviewEvaluations': {
      if (input.score !== undefined && input.score !== null) {
        assertFiniteNumber(input.score, 'Score');
      }
      return;
    }

    case 'jobOffers': {
      assertNonEmptyText(input.offer_no, 'Offer number');
      const offeredOn = assertIsoDate(input.offered_on, 'Offered date');
      if (input.joining_date !== undefined && input.joining_date !== null) {
        const joiningDate = assertIsoDate(input.joining_date, 'Offer joining date');
        assertDateOrder(offeredOn, joiningDate, 'Job offer dates');
      }
      if (input.salary !== undefined && input.salary !== null) {
        assertNonNegativeNumber(input.salary, 'Offer salary');
      }
      return;
    }

    case 'shifts': {
      assertNonEmptyText(input.code, 'Shift code');
      assertNonEmptyText(input.name, 'Shift name');
      assertNonEmptyText(input.start_time, 'Start time');
      assertNonEmptyText(input.end_time, 'End time');
      if (input.break_minutes !== undefined) assertNonNegativeNumber(input.break_minutes, 'Break minutes');
      if (input.grace_minutes !== undefined) assertNonNegativeNumber(input.grace_minutes, 'Grace minutes');
      if (input.overtime_after_minutes !== undefined) {
        assertNonNegativeNumber(input.overtime_after_minutes, 'Overtime threshold');
      }
      return;
    }

    case 'employeeShifts': {
      const from = assertIsoDate(input.effective_from, 'Effective from');
      const to = input.effective_to ? assertIsoDate(input.effective_to, 'Effective to') : null;
      assertDateOrder(from, to, 'Employee shift assignment dates');
      return;
    }

    case 'attendanceCorrections':
    case 'attendanceRegularizations': {
      assertNonEmptyText(input.reason, 'Correction reason');
      if (kind === 'attendanceCorrections') {
        assertIsoDate(input.attendance_date, 'Attendance date');
      } else {
        assertIsoDate(input.requested_date, 'Requested date');
      }
      if (input.requested_check_in && input.requested_check_out) {
        const inAt = new Date(String(input.requested_check_in));
        const outAt = new Date(String(input.requested_check_out));
        if (Number.isNaN(inAt.getTime()) || Number.isNaN(outAt.getTime())) {
          throw new ValidationError('Requested check-in and check-out must be valid timestamps.');
        }
        if (outAt.getTime() <= inAt.getTime()) {
          throw new ValidationError('Requested check-out must be after check-in.');
        }
      }
      return;
    }

    case 'wfhRequests':
    case 'businessTravelRequests': {
      const start = assertIsoDate(input.start_date, 'Start date');
      const end = assertIsoDate(input.end_date, 'End date');
      assertDateOrder(start, end, 'Request dates');
      if (kind === 'wfhRequests') {
        assertPositiveNumber(input.days, 'WFH days');
      } else {
        assertNonEmptyText(input.destination, 'Destination');
        if (input.estimated_cost !== undefined) assertNonNegativeNumber(input.estimated_cost, 'Estimated cost');
      }
      return;
    }

    case 'leaveTypes': {
      assertNonEmptyText(input.code, 'Leave type code');
      assertNonEmptyText(input.name, 'Leave type name');
      if (input.annual_entitlement !== undefined) {
        assertNonNegativeNumber(input.annual_entitlement, 'Annual entitlement');
      }
      if (input.carry_forward_limit !== undefined) {
        assertNonNegativeNumber(input.carry_forward_limit, 'Carry-forward limit');
      }
      if (
        input.accrual_method !== undefined &&
        !['NONE', 'ANNUAL', 'MONTHLY'].includes(String(input.accrual_method).toUpperCase())
      ) {
        throw new ValidationError('Leave accrual method must be NONE, ANNUAL, or MONTHLY.');
      }
      return;
    }

    case 'leavePolicies': {
      assertNonEmptyText(input.name, 'Leave policy name');
      if (input.min_service_days !== undefined) assertNonNegativeNumber(input.min_service_days, 'Minimum service days');
      if (input.max_consecutive_days !== undefined && input.max_consecutive_days !== null) {
        assertPositiveNumber(input.max_consecutive_days, 'Max consecutive days');
      }
      return;
    }

    case 'leaveRequests': {
      const start = assertIsoDate(input.start_date, 'Leave start date');
      const end = assertIsoDate(input.end_date, 'Leave end date');
      assertDateOrder(start, end, 'Leave request dates');
      if (start.slice(0, 4) !== end.slice(0, 4)) {
        throw new ValidationError('Leave request start and end dates must fall within the same calendar year.');
      }
      assertPositiveNumber(input.days, 'Leave days');
      return;
    }

    case 'salaryStructures': {
      assertNonEmptyText(input.code, 'Salary structure code');
      assertNonEmptyText(input.name, 'Salary structure name');
      const from = assertIsoDate(input.effective_from, 'Effective from');
      const to = input.effective_to ? assertIsoDate(input.effective_to, 'Effective to') : null;
      assertDateOrder(from, to, 'Salary structure dates');
      return;
    }

    case 'employeeSalary': {
      assertNonNegativeNumber(input.gross_monthly, 'Gross monthly salary');
      const from = assertIsoDate(input.effective_from, 'Effective from');
      const to = input.effective_to ? assertIsoDate(input.effective_to, 'Effective to') : null;
      assertDateOrder(from, to, 'Employee salary dates');
      return;
    }

    case 'payrollPeriods': {
      assertNonEmptyText(input.code, 'Payroll period code');
      const start = assertIsoDate(input.period_start, 'Period start');
      const end = assertIsoDate(input.period_end, 'Period end');
      assertDateOrder(start, end, 'Payroll period dates');
      if (input.pay_date !== undefined && input.pay_date !== null) {
        const payDate = assertIsoDate(input.pay_date, 'Pay date');
        assertDateOrder(end, payDate, 'Pay date');
      }
      return;
    }

    case 'payrollAdjustments': {
      assertPositiveNumber(input.amount, 'Adjustment amount');
      const adjType = String(input.adjustment_type ?? '').toUpperCase();
      if (!['EARNING', 'BONUS', 'INCENTIVE', 'DEDUCTION', 'RECOVERY', 'PENALTY'].includes(adjType)) {
        throw new ValidationError('Invalid payroll adjustment type.');
      }
      return;
    }

    case 'payrollLoans': {
      const principal = assertPositiveNumber(input.principal, 'Loan principal');
      const installment = assertPositiveNumber(input.installment_amount, 'Installment amount');
      const outstanding = assertNonNegativeNumber(input.outstanding, 'Outstanding balance');
      if (installment > principal) {
        throw new ValidationError('Loan installment amount cannot exceed principal.');
      }
      if (outstanding > principal) {
        throw new ValidationError('Loan outstanding balance cannot exceed principal.');
      }
      const start = assertIsoDate(input.start_date, 'Loan start date');
      const end = input.end_date ? assertIsoDate(input.end_date, 'Loan end date') : null;
      assertDateOrder(start, end, 'Loan dates');
      return;
    }

    case 'payrollReimbursements': {
      assertNonEmptyText(input.category, 'Reimbursement category');
      assertPositiveNumber(input.amount, 'Reimbursement amount');
      return;
    }

    case 'statutoryRules': {
      assertNonEmptyText(input.code, 'Statutory rule code');
      assertNonEmptyText(input.name, 'Statutory rule name');
      assertNonEmptyText(input.rule_type, 'Statutory rule type');
      const from = assertIsoDate(input.effective_from, 'Effective from');
      const to = input.effective_to ? assertIsoDate(input.effective_to, 'Effective to') : null;
      assertDateOrder(from, to, 'Statutory rule dates');
      if (input.configuration && typeof input.configuration === 'object') {
        const cfg = input.configuration as Record<string, unknown>;
        for (const rateKey of ['employeeRate', 'employerRate']) {
          if (cfg[rateKey] !== undefined && cfg[rateKey] !== null) {
            const rate = Number(cfg[rateKey]);
            if (!Number.isFinite(rate) || rate < 0 || rate > 100) {
              throw new ValidationError(`${rateKey} must be between 0 and 100.`);
            }
          }
        }
      }
      return;
    }

    case 'performanceCycles': {
      assertNonEmptyText(input.code, 'Performance cycle code');
      assertNonEmptyText(input.name, 'Performance cycle name');
      const start = assertIsoDate(input.start_date, 'Cycle start date');
      const end = assertIsoDate(input.end_date, 'Cycle end date');
      assertDateOrder(start, end, 'Performance cycle dates');
      return;
    }

    default:
      return;
  }
}

export function validateHrUpdatePayload(
  kind: string,
  current: Record<string, unknown>,
  input: Record<string, unknown>,
  id: string,
): void {
  if (kind === 'employees') {
    if (input.manager_employee_id !== undefined && input.manager_employee_id === id) {
      throw new ValidationError('An employee cannot report to themselves.');
    }
    if (input.employment_status !== undefined) {
      const fromStatus = String(current.employment_status ?? 'ACTIVE') as EmploymentStatus;
      const toStatus = String(input.employment_status) as EmploymentStatus;
      if (!EMPLOYMENT_STATUSES.includes(toStatus)) {
        throw new ValidationError('Invalid employment status.');
      }
      if (fromStatus !== toStatus && !EMPLOYEE_STATUS_TRANSITIONS[fromStatus]?.includes(toStatus)) {
        throw new ValidationError(`Cannot transition employee status from ${fromStatus} to ${toStatus}.`);
      }
    }
    const joiningDate = String(
      input.joining_date ??
        (current.joining_date instanceof Date
          ? current.joining_date.toISOString().slice(0, 10)
          : String(current.joining_date ?? '')),
    ).slice(0, 10);
    const dateOfBirth =
      input.date_of_birth === undefined
        ? current.date_of_birth instanceof Date
          ? current.date_of_birth.toISOString().slice(0, 10)
          : current.date_of_birth
        : input.date_of_birth;
    if (dateOfBirth !== undefined && dateOfBirth !== null) {
      const dob = assertIsoDate(dateOfBirth, 'Date of birth');
      const joining = assertIsoDate(joiningDate, 'Joining date');
      if (dob >= joining) {
        throw new ValidationError('Date of birth must be before joining date.');
      }
    }
    if (input.confirmation_date !== undefined && input.confirmation_date !== null) {
      const conf = assertIsoDate(input.confirmation_date, 'Confirmation date');
      assertDateOrder(joiningDate, conf, 'Confirmation date');
    }
    if (input.exit_date !== undefined && input.exit_date !== null) {
      const exitDate = assertIsoDate(input.exit_date, 'Exit date');
      assertDateOrder(joiningDate, exitDate, 'Exit date');
    }
    assertOptionalEmail(input.personal_email, 'Personal email');
    assertOptionalEmail(input.work_email, 'Work email');
  }

  if (kind === 'attendance' && current.finalized === true) {
    throw new ValidationError('Finalized attendance records cannot be modified.');
  }

  if (kind === 'interviewEvaluations' && input.score !== undefined && input.score !== null) {
    assertFiniteNumber(input.score, 'Score');
  }

  if (kind === 'applications' && input.status !== undefined) {
    const fromStatus = String(current.status ?? 'APPLIED');
    const toStatus = String(input.status);
    if (fromStatus !== toStatus && !APPLICATION_STATUS_TRANSITIONS[fromStatus]?.includes(toStatus)) {
      throw new ValidationError(`Invalid application status transition from ${fromStatus} to ${toStatus}.`);
    }
  }

  if (kind === 'jobOpenings') {
    if (
      input.requisition_id !== undefined &&
      String(input.requisition_id) !== String(current.requisition_id) &&
      current.status !== 'DRAFT'
    ) {
      throw new ValidationError('Only a draft job opening can change its requisition.');
    }
    if (input.open_date !== undefined || input.close_date !== undefined) {
      const openDate =
        input.open_date === undefined
          ? current.open_date instanceof Date
            ? current.open_date.toISOString().slice(0, 10)
            : String(current.open_date ?? '')
          : input.open_date
            ? assertIsoDate(input.open_date, 'Open date')
            : null;
      const closeDate =
        input.close_date === undefined
          ? current.close_date instanceof Date
            ? current.close_date.toISOString().slice(0, 10)
            : String(current.close_date ?? '')
          : input.close_date
            ? assertIsoDate(input.close_date, 'Close date')
            : null;
      assertDateOrder(openDate || null, closeDate || null, 'Job opening dates');
    }
    if (input.application_starts_at !== undefined || input.application_closes_at !== undefined) {
      const startValue =
        input.application_starts_at !== undefined ? input.application_starts_at : current.application_starts_at;
      const closeValue =
        input.application_closes_at !== undefined ? input.application_closes_at : current.application_closes_at;
      const start =
        startValue instanceof Date ? startValue.getTime() : assertOptionalIsoTimestamp(startValue, 'Application start');
      const close =
        closeValue instanceof Date ? closeValue.getTime() : assertOptionalIsoTimestamp(closeValue, 'Application close');
      if (start !== null && close !== null && start >= close) {
        throw new ValidationError('Application start must be before application close.');
      }
    }
    for (const field of ['is_published', 'is_active', 'accepting_applications']) {
      if (input[field] !== undefined && typeof input[field] !== 'boolean') {
        throw new ValidationError(`${field} must be a boolean.`);
      }
    }
    if (input.status !== undefined) {
      const status = String(input.status);
      const reopening = status === 'DRAFT' && ['CLOSED', 'SUSPENDED'].includes(String(current.status));
      if (!reopening && !['CLOSED', 'SUSPENDED', 'FILLED', 'CANCELLED'].includes(status)) {
        throw new ValidationError('Job opening status can only be closed, suspended, filled, or cancelled directly.');
      }
    }
  }

  if (
    [
      'leaveRequests',
      'attendanceCorrections',
      'attendanceRegularizations',
      'employeeRequests',
      'payrollReimbursements',
      'payrollLoans',
      'requisitions',
      'payrollRuns',
    ].includes(kind) &&
    ['APPROVED', 'REJECTED', 'CLOSED', 'REVERSED'].includes(String(current.status ?? ''))
  ) {
    throw new ValidationError(`Finalized ${kind} record (${String(current.status)}) cannot be edited.`);
  }
}
