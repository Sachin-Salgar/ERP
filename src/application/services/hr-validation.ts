/** Domain validation rules and state-transition invariants for HR capabilities. */
import { ValidationError } from '../../domain/errors.js';
import { validate as isUuid } from 'uuid';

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

export function deriveLeaveEntitlement(input: {
  year: number;
  entitlementMethod: unknown;
  annualEntitlement: unknown;
  periodicAccrualDays: unknown;
  employeeOverride: unknown;
  joiningDate: unknown;
  leavingDate: unknown;
  leaveYearStartMonth: unknown;
  leaveYearStartDay: unknown;
  joiningProrataMethod: unknown;
  leavingProrataMethod: unknown;
  rounding: unknown;
}): number {
  const year = Number(input.year);
  if (!Number.isInteger(year) || year < 2000 || year > 2200) {
    throw new ValidationError('Leave entitlement year is invalid.');
  }
  const startMonth =
    input.leaveYearStartMonth === undefined || input.leaveYearStartMonth === null
      ? 1
      : Number(input.leaveYearStartMonth);
  const startDay =
    input.leaveYearStartDay === undefined || input.leaveYearStartDay === null
      ? 1
      : Number(input.leaveYearStartDay);
  const periodStart = new Date(Date.UTC(year, startMonth - 1, startDay));
  const periodEnd =
    startMonth === 1 && startDay === 1
      ? new Date(Date.UTC(year, 11, 31))
      : new Date(Date.UTC(year + 1, startMonth - 1, startDay - 1));
  if (Number.isNaN(periodStart.getTime()) || Number.isNaN(periodEnd.getTime())) {
    throw new ValidationError('Leave-year dates are invalid.');
  }

  const method = String(input.entitlementMethod ?? 'FIXED').toUpperCase();
  const base =
    input.employeeOverride !== undefined && input.employeeOverride !== null
      ? Number(input.employeeOverride)
      : method === 'PERIODIC'
        ? Number(input.periodicAccrualDays ?? 0) * 12
        : Number(input.annualEntitlement ?? 0);
  if (!Number.isFinite(base) || base < 0) {
    throw new ValidationError('Leave entitlement must be a non-negative finite number.');
  }

  const joining = typeof input.joiningDate === 'string' && input.joiningDate
    ? new Date(`${input.joiningDate.slice(0, 10)}T00:00:00Z`)
    : null;
  const leaving = typeof input.leavingDate === 'string' && input.leavingDate
    ? new Date(`${input.leavingDate.slice(0, 10)}T00:00:00Z`)
    : null;
  if (joining && joining > periodEnd) return 0;
  if (leaving && leaving < periodStart) return 0;

  const joiningMethod = String(input.joiningProrataMethod ?? 'NONE').toUpperCase();
  const leavingMethod = String(input.leavingProrataMethod ?? 'NONE').toUpperCase();
  let factor = 1;
  if (joining && joining > periodStart && joiningMethod !== 'NONE') {
    const eligibleStart = joining > periodStart ? joining : periodStart;
    const totalDays = Math.max(1, (periodEnd.getTime() - periodStart.getTime()) / 86400000 + 1);
    const eligibleDays = Math.max(0, (periodEnd.getTime() - eligibleStart.getTime()) / 86400000 + 1);
    factor = Math.min(factor, eligibleDays / totalDays);
  }
  if (leaving && leaving >= periodStart && leavingMethod !== 'NONE') {
    const totalDays = Math.max(1, (periodEnd.getTime() - periodStart.getTime()) / 86400000 + 1);
    const eligibleDays = Math.max(0, (leaving.getTime() - periodStart.getTime()) / 86400000 + 1);
    factor = Math.min(factor, eligibleDays / totalDays);
  }

  let result = base * factor;
  const rounding = String(input.rounding ?? 'NONE').toUpperCase();
  if (rounding === 'UP') result = Math.ceil(result);
  if (rounding === 'DOWN') result = Math.floor(result);
  if (rounding === 'NEAREST') result = Math.round(result);
  return Number(result.toFixed(2));
}

export function deriveWorkingLeaveDays(
  startDate: unknown,
  endDate: unknown,
  weeklyOffDays: unknown,
  holidayDates: unknown,
): number {
  const start = typeof startDate === 'string' ? assertIsoDate(startDate, 'Leave start date') : '';
  const end = typeof endDate === 'string' ? assertIsoDate(endDate, 'Leave end date') : '';
  if (start && end && start > end) throw new ValidationError('Leave start date cannot be after leave end date.');
  const weekly = Array.isArray(weeklyOffDays)
    ? weeklyOffDays
        .map((day) => Number(day))
        .filter((day) => Number.isInteger(day) && day >= 0 && day <= 6)
    : [0, 6];
  const holidays = new Set(
    Array.isArray(holidayDates)
      ? holidayDates
          .filter((date): date is string => typeof date === 'string')
          .map((date) => date.slice(0, 10))
      : [],
  );
  if (!start || !end) return 0;
  let working = 0;
  for (let cursor = new Date(`${start}T00:00:00Z`); cursor <= new Date(`${end}T00:00:00Z`); cursor.setUTCDate(cursor.getUTCDate() + 1)) {
    const date = cursor.toISOString().slice(0, 10);
    if (weekly.includes(cursor.getUTCDay())) continue;
    if (holidays.has(date)) continue;
    working += 1;
  }
  return working;
}

export function deriveCarryForward(
  available: unknown,
  mode: unknown,
  limit: unknown,
): { carryForward: number; expiry: number } {
  const availableDays = Number(available);
  const safeAvailable = Number.isFinite(availableDays) && availableDays > 0 ? availableDays : 0;
  const normalizedMode = String(mode ?? 'NONE').toUpperCase();
  if (normalizedMode === 'NONE') return { carryForward: 0, expiry: safeAvailable };
  if (normalizedMode === 'FULL') return { carryForward: safeAvailable, expiry: 0 };
  const numericLimit = Number(limit ?? 0);
  const safeLimit = Number.isFinite(numericLimit) && numericLimit >= 0 ? numericLimit : 0;
  if (normalizedMode === 'LIMITED' || normalizedMode === 'LIMITED_EXPIRY') {
    const carryForward = Math.min(safeAvailable, safeLimit);
    return { carryForward, expiry: safeAvailable - carryForward };
  }
  return { carryForward: 0, expiry: safeAvailable };
}

export function derivePositionVacancy(
  budgetedHeadcount: unknown,
  occupiedHeadcount: unknown,
  status: unknown,
): { occupiedHeadcount: number; availableHeadcount: number; vacancyState: 'VACANT' | 'OCCUPIED' | 'NOT_AVAILABLE' } {
  const budgeted = Number(budgetedHeadcount);
  const occupied = Number(occupiedHeadcount);
  const safeBudgeted = Number.isFinite(budgeted) && budgeted >= 0 ? budgeted : 0;
  const safeOccupied = Number.isSafeInteger(occupied) && occupied >= 0 ? occupied : 0;
  const closed = String(status).toUpperCase() === 'CLOSED';
  const available = closed ? 0 : Math.max(0, safeBudgeted - safeOccupied);
  const vacancyState =
    closed
      ? 'NOT_AVAILABLE'
      : available > 0
        ? 'VACANT'
        : 'OCCUPIED';
  return {
    occupiedHeadcount: safeOccupied,
    availableHeadcount: available,
    vacancyState,
  };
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

    case 'promotionRecords': {
      if (typeof input.employee_id !== 'string' || !isUuid(input.employee_id) ||
          typeof input.to_position_id !== 'string' || !isUuid(input.to_position_id)) {
        throw new ValidationError('Promotion employee and target position are required.');
      }
      assertIsoDate(input.effective_date, 'Promotion effective date');
      assertNonEmptyText(input.reason, 'Promotion reason');
      if (typeof input.from_position_id !== 'string' || !isUuid(input.from_position_id)) {
        throw new ValidationError('Source position is required.');
      }
      if (input.status !== undefined && input.status !== null && String(input.status).toUpperCase() !== 'DRAFT') {
        throw new ValidationError('Promotion records must be created as DRAFT.');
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

    case 'leaveCalendarDefinitions': {
      assertNonEmptyText(input.code, 'Leave calendar code');
      assertNonEmptyText(input.name, 'Leave calendar name');
      if (input.scope_type !== undefined &&
        !['COMPANY', 'BRANCH', 'DEPARTMENT', 'EMPLOYEE_GROUP'].includes(String(input.scope_type).toUpperCase())) {
        throw new ValidationError('Invalid leave calendar scope.');
      }
      if (input.weekly_off_days !== undefined) {
        if (!Array.isArray(input.weekly_off_days) ||
          input.weekly_off_days.some((day) => !Number.isInteger(Number(day)) || Number(day) < 0 || Number(day) > 6)) {
          throw new ValidationError('Weekly-off days must contain values from 0 through 6.');
        }
      }
      if (input.optional_holiday_policy !== undefined &&
        !['NOT_WORKING', 'EMPLOYEE_CHOICE', 'NONE'].includes(String(input.optional_holiday_policy).toUpperCase())) {
        throw new ValidationError('Invalid optional-holiday policy.');
      }
      return;
    }

    case 'leaveCalendarAssignments': {
      if (!isUuid(input.employee_id) || !isUuid(input.calendar_id)) {
        throw new ValidationError('Valid employee and leave calendar are required.');
      }
      const effectiveFrom = assertIsoDate(input.effective_from, 'Calendar effective from');
      const effectiveTo = input.effective_to ? assertIsoDate(input.effective_to, 'Calendar effective to') : null;
      assertDateOrder(effectiveFrom, effectiveTo, 'Leave calendar assignment');
      return;
    }

    case 'leaveCalendarHolidays': {
      if (!isUuid(input.calendar_id)) throw new ValidationError('Valid leave calendar is required.');
      assertIsoDate(input.holiday_date, 'Holiday date');
      assertNonEmptyText(input.name, 'Holiday name');
      if (input.holiday_type !== undefined &&
        !['PUBLIC', 'RESTRICTED', 'OPTIONAL'].includes(String(input.holiday_type).toUpperCase())) {
        throw new ValidationError('Invalid holiday type.');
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
      if (input.periodic_accrual_days !== undefined) {
        assertNonNegativeNumber(input.periodic_accrual_days, 'Periodic accrual days');
      }
      if (input.max_negative_balance !== undefined) {
        assertNonNegativeNumber(input.max_negative_balance, 'Maximum negative balance');
      }
      if (input.min_duration_days !== undefined && input.min_duration_days !== null) {
        assertNonNegativeNumber(input.min_duration_days, 'Minimum leave duration');
      }
      if (input.max_duration_days !== undefined && input.max_duration_days !== null) {
        assertNonNegativeNumber(input.max_duration_days, 'Maximum leave duration');
      }
      if (
        input.entitlement_method !== undefined &&
        !['FIXED', 'PERIODIC', 'EMPLOYEE_SPECIFIC'].includes(String(input.entitlement_method).toUpperCase())
      ) {
        throw new ValidationError('Entitlement method must be FIXED, PERIODIC, or EMPLOYEE_SPECIFIC.');
      }
      if (
        input.carry_forward_mode !== undefined &&
        !['NONE', 'FULL', 'LIMITED', 'LIMITED_EXPIRY'].includes(String(input.carry_forward_mode).toUpperCase())
      ) {
        throw new ValidationError('Invalid carry-forward mode.');
      }
      if (
        input.insufficient_balance_mode !== undefined &&
        !['REJECT', 'NEGATIVE', 'LWP'].includes(String(input.insufficient_balance_mode).toUpperCase())
      ) {
        throw new ValidationError('Insufficient balance mode must be REJECT, NEGATIVE, or LWP.');
      }
      if (
        input.insufficient_balance_mode === 'LWP' &&
        (input.lwp_leave_type_id === undefined || input.lwp_leave_type_id === null)
      ) {
        throw new ValidationError('LWP conversion requires an LWP leave type.');
      }
      if (
        input.allow_half_day !== undefined &&
        typeof input.allow_half_day !== 'boolean'
      ) {
        throw new ValidationError('Half-day leave policy must be boolean.');
      }
      if (
        input.allow_hourly !== undefined &&
        typeof input.allow_hourly !== 'boolean'
      ) {
        throw new ValidationError('Hourly leave policy must be boolean.');
      }
      if (
        input.leave_year_start_month !== undefined &&
        input.leave_year_start_month !== null &&
        (!Number.isInteger(Number(input.leave_year_start_month)) ||
          Number(input.leave_year_start_month) < 1 ||
          Number(input.leave_year_start_month) > 12)
      ) {
        throw new ValidationError('Leave year start month must be between 1 and 12.');
      }
      if (
        input.leave_year_start_day !== undefined &&
        input.leave_year_start_day !== null &&
        (!Number.isInteger(Number(input.leave_year_start_day)) ||
          Number(input.leave_year_start_day) < 1 ||
          Number(input.leave_year_start_day) > 31)
      ) {
        throw new ValidationError('Leave year start day must be between 1 and 31.');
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
      if (input.approval_required !== undefined && typeof input.approval_required !== 'boolean') {
        throw new ValidationError('Approval-required policy must be boolean.');
      }
      if (input.auto_approve !== undefined && typeof input.auto_approve !== 'boolean') {
        throw new ValidationError('Automatic-approval policy must be boolean.');
      }
      if (input.allow_cancellation_pending !== undefined && typeof input.allow_cancellation_pending !== 'boolean') {
        throw new ValidationError('Pending-cancellation policy must be boolean.');
      }
      if (input.allow_cancellation_approved !== undefined && typeof input.allow_cancellation_approved !== 'boolean') {
        throw new ValidationError('Approved-cancellation policy must be boolean.');
      }
      if (input.allow_modification !== undefined && typeof input.allow_modification !== 'boolean') {
        throw new ValidationError('Modification policy must be boolean.');
      }
      if (input.modification_approval_required !== undefined && typeof input.modification_approval_required !== 'boolean') {
        throw new ValidationError('Modification approval policy must be boolean.');
      }
      if (input.cancellation_deadline_days !== undefined) {
        assertNonNegativeNumber(input.cancellation_deadline_days, 'Cancellation deadline days');
      }
      if (
        input.leave_year_start_month !== undefined &&
        input.leave_year_start_month !== null &&
        (!Number.isInteger(Number(input.leave_year_start_month)) ||
          Number(input.leave_year_start_month) < 1 ||
          Number(input.leave_year_start_month) > 12)
      ) {
        throw new ValidationError('Leave policy year start month must be between 1 and 12.');
      }
      if (
        input.leave_year_start_day !== undefined &&
        input.leave_year_start_day !== null &&
        (!Number.isInteger(Number(input.leave_year_start_day)) ||
          Number(input.leave_year_start_day) < 1 ||
          Number(input.leave_year_start_day) > 31)
      ) {
        throw new ValidationError('Leave policy year start day must be between 1 and 31.');
      }
      return;
    }

    case 'leaveRequests': {
      const start = assertIsoDate(input.start_date, 'Leave start date');
      const end = assertIsoDate(input.end_date, 'Leave end date');
      assertDateOrder(start, end, 'Leave request dates');
      assertPositiveNumber(input.days, 'Leave days');
      const durationKind =
        input.duration_kind === undefined
          ? 'FULL_DAY'
          : String(input.duration_kind).toUpperCase();
      if (!['FULL_DAY', 'FIRST_HALF', 'SECOND_HALF', 'HOURLY', 'MIXED'].includes(durationKind)) {
        throw new ValidationError('Invalid leave duration kind.');
      }
      if (durationKind === 'FIRST_HALF' && input.first_half !== true) {
        throw new ValidationError('First-half leave must select the first half.');
      }
      if (durationKind === 'SECOND_HALF' && input.second_half !== true) {
        throw new ValidationError('Second-half leave must select the second half.');
      }
      if (
        (durationKind === 'FIRST_HALF' || durationKind === 'SECOND_HALF' || durationKind === 'HOURLY') &&
        start !== end
      ) {
        throw new ValidationError(`${durationKind === 'HOURLY' ? 'Hourly' : 'Half-day'} leave must use the same start and end date.`);
      }
      if (durationKind === 'HOURLY') {
        assertNonEmptyText(input.hourly_start_time, 'Hourly leave start time');
        assertNonEmptyText(input.hourly_end_time, 'Hourly leave end time');
        if (String(input.hourly_end_time) <= String(input.hourly_start_time)) {
          throw new ValidationError('Hourly leave end time must be after start time.');
        }
      }
      if (durationKind === 'MIXED') {
        if (!Array.isArray(input.mixed_leave_segments) || input.mixed_leave_segments.length === 0) {
          throw new ValidationError('Mixed leave requires explicit leave-type segments.');
        }
        let segmentTotal = 0;
        const sameDateKinds = new Map<string, Set<string>>();
        const hourlyRanges = new Map<string, Array<[number, number]>>();
        for (const rawSegment of input.mixed_leave_segments) {
          if (!rawSegment || typeof rawSegment !== 'object') {
            throw new ValidationError('Mixed leave segments must be complete objects.');
          }
          const segment = rawSegment as Record<string, unknown>;
          const leaveTypeId = String(segment.leave_type_id ?? segment.leaveTypeId ?? '');
          const segmentDate = assertIsoDate(segment.date ?? segment.segment_date, 'Mixed leave segment date');
          const segmentKind = String(segment.duration_kind ?? segment.durationKind ?? '').toUpperCase();
          if (!isUuid(leaveTypeId)) throw new ValidationError('Mixed leave segment has an invalid leave type.');
          if (!['FULL_DAY','FIRST_HALF','SECOND_HALF','HOURLY'].includes(segmentKind)) {
            throw new ValidationError('Mixed leave segment has an invalid duration kind.');
          }
          if (segmentDate < start || segmentDate > end) {
            throw new ValidationError('Mixed leave segment date is outside the leave request.');
          }
          const duration = Number(segment.duration_days ?? segment.durationDays);
          if (!Number.isFinite(duration) || duration <= 0) {
            throw new ValidationError('Mixed leave segment duration must be positive.');
          }
          if (segmentKind === 'FIRST_HALF' || segmentKind === 'SECOND_HALF') {
            if (duration !== 0.5) throw new ValidationError('Half-day leave segment duration must be 0.5.');
          }
          if (segmentKind === 'HOURLY') {
            const from = String(segment.hourly_start_time ?? segment.hourlyStartTime ?? '');
            const to = String(segment.hourly_end_time ?? segment.hourlyEndTime ?? '');
            assertNonEmptyText(from, 'Hourly leave segment start time');
            assertNonEmptyText(to, 'Hourly leave segment end time');
            if (to <= from) throw new ValidationError('Hourly leave segment end time must be after start time.');
            const fromMinutes = Number(from.slice(0,2))*60 + Number(from.slice(3,5));
            const toMinutes = Number(to.slice(0,2))*60 + Number(to.slice(3,5));
            if (!Number.isFinite(fromMinutes) || !Number.isFinite(toMinutes) || toMinutes <= fromMinutes) {
              throw new ValidationError('Invalid hourly leave segment time range.');
            }
            for (const [rangeStart, rangeEnd] of hourlyRanges.get(segmentDate) ?? []) {
              if (fromMinutes < rangeEnd && toMinutes > rangeStart) {
                throw new ValidationError('Overlapping hourly leave segments are not allowed.');
              }
            }
            const ranges = hourlyRanges.get(segmentDate) ?? [];
            ranges.push([fromMinutes,toMinutes]);
            hourlyRanges.set(segmentDate,ranges);
          }
          const dateKinds = sameDateKinds.get(segmentDate) ?? new Set<string>();
          if (dateKinds.has(segmentKind)) {
            throw new ValidationError('Duplicate overlapping mixed leave segment for the same date and duration.');
          }
          if (
            (segmentKind === 'FULL_DAY' && dateKinds.size > 0) ||
            (dateKinds.has('FULL_DAY') && segmentKind !== 'FULL_DAY') ||
            ((segmentKind === 'HOURLY' || dateKinds.has('HOURLY')) &&
              (segmentKind === 'FIRST_HALF' || segmentKind === 'SECOND_HALF' || dateKinds.has('FIRST_HALF') || dateKinds.has('SECOND_HALF')))
          ) {
            throw new ValidationError('Overlapping mixed leave segments are not allowed.');
          }
          dateKinds.add(segmentKind);
          sameDateKinds.set(segmentDate,dateKinds);
          segmentTotal += duration;
        }
        if (Number(segmentTotal.toFixed(2)) !== Number(Number(input.days).toFixed(2))) {
          throw new ValidationError('Mixed leave segment durations must reconcile with the requested absence duration.');
        }
      }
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
