/** Canonical tenant-scoped HR service: employee, time, leave, payroll, talent and compliance operations. */
import { createHash } from 'node:crypto';
import { validate as isUuid, v7 as uuidV7 } from 'uuid';
import type { Pool, PoolClient } from 'pg';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../../domain/errors.js';
import type { AuditLogger } from '../contracts/audit.js';
import type { AuthorizationService } from './authorization-service.js';
import type { ModuleAccessService } from './module-access-service.js';
import type { WorkflowService } from './workflow-service.js';
import { withTenantContext } from '../../infrastructure/database/tenant-context.js';
import {
  buildHrScopePredicate,
  HR_RESOURCE_REGISTRY,
  requiresBranchContext,
  validateHrParentReferences,
  type HrResourceScope,
} from './hr-scope.js';
import {
  assertEligibleForErpAccess,
  assertDateOrder,
  assertIsoDate,
  assertNonEmptyText,
  EMPLOYEE_STATUS_TRANSITIONS,
  deriveCarryForward,
  deriveLeaveEntitlement,
  deriveWorkingLeaveDays,
  deriveShiftOvertimeMinutes,
  derivePositionVacancy,
  validateHrCreatePayload,
  validateHrUpdatePayload,
  type EmploymentStatus,
} from './hr-validation.js';
import {
  hrCaseAssignmentRoles,
  hrCaseEditableFields,
  hrCaseListProjection,
  hrCaseReadProjection,
  HR_CASE_PERMISSION_KEYS,
  HR_CASE_ROLES,
  HR_CASE_TYPE_CODES,
  hrCaseRoleAllowedForKind,
  hrCaseRolePermissionKey,
  isHrCaseKind,
  type HrCaseKind,
  type HrCaseParticipantRole,
  type HrCasePermissionSet,
} from './hr-case-access.js';

export interface HrContext {
  tenantId: string;
  branchId?: string | null;
  userId: string;
}
type HrRecord = Record<string, unknown> & { id: string };
type HrEmployeeFieldAccess = { personal: boolean; bank: boolean; government: boolean };
const EMPLOYEE_NUMBER_MAX_LENGTH = 50;
type PayrollEmployeeSalary = {
  id: string;
  employee_no: string;
  assignment_count: number | string;
  covering_assignment_count: number | string;
  gross: number | string | null;
  component_values: Record<string, unknown>;
};

function isEmployeeNumberUniqueViolation(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === '23505' &&
    'constraint' in error &&
    error.constraint === 'uq_hr_employee_no'
  );
}

export const HR_PERMISSION_INVENTORY = [
  'hr.employee',
  'hr.department',
  'hr.position',
  'hr.business_unit',
  'hr.division',
  'hr.section',
  'hr.team',
  'hr.shift',
  'hr.employee_shift',
  'hr.holiday',
  'hr.attendance',
  'hr.punch',
  'hr.attendance_correction',
  'hr.leave_type',
  'hr.leave_policy',
  'hr.leave_balance',
  'hr.leave_transaction',
  'hr.leave_request',
  'hr.leave_request_modification',
  'hr.leave_calendar',
  'hr.leave_calendar_assignment',
  'hr.leave_calendar_holiday',
  'hr.salary_component',
  'hr.salary_structure',
  'hr.employee_salary',
  'hr.payroll_period',
  'hr.payroll_run',
  'hr.payslip',
  'hr.payroll_adjustment',
  'hr.payroll_loan',
  'hr.payroll_reimbursement',
  'hr.statutory_rule',
  'hr.recruitment_requisition',
  'hr.candidate',
  'hr.application',
  'hr.interview',
  'hr.performance_cycle',
  'hr.performance_review',
  'hr.training_program',
  'hr.training_record',
  'hr.compliance',
  'hr.employee_request',
  'hr.employee_skill',
  'hr.employee_document',
  'hr.employee_relation',
  'hr.exit_record',
  'hr.onboarding',
  'hr.analytics',
  'hr.employment_history',
  'hr.shift_calendar',
  'hr.attendance_rule',
  'hr.attendance_regularization',
  'hr.overtime_record',
  'hr.leave_accrual_run',
  'hr.leave_encashment',
  'hr.leave_cancellation',
  'hr.job_opening',
  'hr.candidate_screening',
  'hr.interview_evaluation',
  'hr.job_offer',
  'hr.performance_goal',
  'hr.performance_feedback',
  'hr.competency',
  'hr.rating_scale',
  'hr.development_plan',
  'hr.promotion_record',
  'hr.training_catalog',
  'hr.training_batch',
  'hr.training_enrollment',
  'hr.training_assessment',
  'hr.training_certificate',
  'hr.policy_acknowledgement',
  'hr.grievance',
  'hr.warning',
  'hr.disciplinary_action',
  'hr.investigation',
  'hr.employee_agreement',
  'hr.compliance_task',
  'hr.exit_interview',
  'hr.payroll_statutory_declaration',
  'hr.payroll_settlement',
  'hr.finance_posting',
  'hr.case.manage',
  'hr.case.officer',
  'hr.case.investigator',
  'hr.case.approver',
  'hr.case.legal_reviewer',
  'hr.payroll.calculate',
  'hr.payroll.approve',
  'hr.payroll.close',
  'hr.payroll.payslip.release',
  'hr.payroll.payslip.withdraw',
  'hr.payroll.payslip.release_policy.read',
  'hr.payroll.payslip.release_policy.update',
  'hr.employee.grant_access',
  'hr.legal_entity',
  'hr.grade',
  'hr.headcount_plan',
  'hr.wfh_request',
  'hr.business_travel_request',
  'hr.missing_punch_case',
  'hr.attendance_import_batch',
  'hr.attendance_import_row',
  'hr.statutory_calculation',
  'hr.payroll_reversal',
  'hr.payroll_validation_result',
  'hr.attendance_state_history',
  'hr.leave_policy_run',
  'hr.access_history',
] as const;

const DIRECT_BRANCH_SCOPES = new Set<HrResourceScope>(['branch_strict', 'branch_nullable', 'requisition_branch']);
const INITIAL_PAYSLIP_DOCUMENT_VERSION = 1;
const HR_PAYSLIP_RELEASE_WORKFLOW = 'HR_PAYSLIP_RELEASE';
const PAYROLL_ATTENDANCE_POLICY_REQUIRED =
  'Payroll calculation blocked: an approved, tenant-scoped, versioned attendance/proration policy is not available as explicit payroll input.';
const HR_CASE_RESOURCE_KINDS = new Set(['grievances', 'investigations', 'warnings', 'disciplinaryActions']);
const HR_CONFIDENTIAL_LEGACY_RESOURCE_KINDS = new Set(['employeeRelations']);
const HR_ORGANIZATION_RESOURCE_KINDS = new Set([
  'departments',
  'divisions',
  'positions',
  'sections',
  'teams',
  'businessUnits',
  'grades',
  'headcountPlans',
]);
const HR_CASE_CONTROLLED_FIELDS = new Set([
  'employee_id',
  'investigator_id',
  'status',
  'resolved_at',
  'closed_on',
  'resolution',
  'outcome',
]);
const PAYSLIP_CORRECTION_FIELDS = new Set([
  'employeeDisplayName',
  'employeeCode',
  'employeeIdentificationReference',
  'description',
  'remarks',
  'presentationFormat',
]);
const PAYSLIP_FINANCIAL_FIELDS = new Set([
  'basicSalary',
  'allowances',
  'earnings',
  'deductions',
  'tax',
  'statutoryContributions',
  'gross',
  'net',
  'employerContributions',
  'payrollInputs',
  'calculatedValues',
  'payrollTotals',
]);
const WORKFLOW_TYPE: Record<string, string> = {
  leaveRequests: 'HR_LEAVE_REQUEST',
  requisitions: 'HR_RECRUITMENT_REQUISITION',
  jobOpenings: 'HR_JOB_OPENING',
  payrollRuns: 'HR_PAYROLL_RUN',
  attendanceCorrections: 'HR_ATTENDANCE_CORRECTION',
  attendanceRegularizations: 'HR_ATTENDANCE_CORRECTION',
  employeeRequests: 'HR_EMPLOYEE_REQUEST',
  payrollReimbursements: 'HR_PAYROLL_REIMBURSEMENT',
  payrollLoans: 'HR_PAYROLL_LOAN',
};

function normalizePayslipCorrectionChanges(value: unknown): Record<string, string> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new ValidationError('Payslip correction changes must be an object.');
  }
  const changes = value as Record<string, unknown>;
  const keys = Object.keys(changes);
  if (!keys.length) throw new ValidationError('At least one allowlisted non-financial field must be corrected.');
  if (keys.some((key) => PAYSLIP_FINANCIAL_FIELDS.has(key))) {
    throw new ValidationError('Financial corrections are not supported; use an authorized payroll-adjustment process.');
  }
  const unknown = keys.filter((key) => !PAYSLIP_CORRECTION_FIELDS.has(key));
  if (unknown.length) {
    throw new ValidationError(`Payslip correction fields are not allowlisted: ${unknown.join(', ')}.`);
  }

  const normalized: Record<string, string> = {};
  for (const [key, raw] of Object.entries(changes)) {
    if (typeof raw !== 'string') throw new ValidationError(`${key} must be a string.`);
    const text = raw.trim();
    const maxLength =
      key === 'employeeDisplayName'
        ? 200
        : key === 'employeeCode'
          ? 50
          : key === 'employeeIdentificationReference'
            ? 100
            : key === 'presentationFormat'
              ? 20
              : 1000;
    if (text.length > maxLength) throw new ValidationError(`${key} exceeds its maximum length.`);
    if (['employeeDisplayName', 'employeeCode', 'employeeIdentificationReference'].includes(key) && !text) {
      throw new ValidationError(`${key} cannot be empty.`);
    }
    if (key === 'presentationFormat' && !['STANDARD', 'COMPACT', 'ACCESSIBLE'].includes(text.toUpperCase())) {
      throw new ValidationError('presentationFormat must be STANDARD, COMPACT, or ACCESSIBLE.');
    }
    normalized[key] = key === 'presentationFormat' ? text.toUpperCase() : text;
  }
  return normalized;
}

const SYSTEM_MANAGED_HR_FIELDS = new Set([
  'id',
  'tenant_id',
  'branch_id',
  'user_id',
  'created_at',
  'created_by',
  'updated_at',
  'updated_by',
  'deleted_at',
  'deleted_by',
  'is_deleted',
  'version',
  'version_number',
  'approved_by',
  'approved_at',
  'rejected_by',
  'rejected_at',
  'cancelled_by',
  'cancelled_at',
  'submitted_by',
  'submitted_at',
  'reviewed_by',
  'reviewed_at',
  'posted_by',
  'posted_at',
  'closed_by',
  'closed_at',
  'processed_by',
  'processed_at',
  'settled_by',
  'settled_at',
  'voided_by',
  'voided_at',
  'prepared_by',
  'finalized_by',
  'reversed_by',
  'reversed_at',
  'employee_count',
  'gross_total',
  'deduction_total',
  'net_total',
  'calculated_at',
  'validation_status',
]);

const EMPLOYEE_PERSONAL_FIELDS = [
  'middle_name',
  'preferred_name',
  'gender',
  'date_of_birth',
  'personal_email',
  'phone',
  'address',
  'emergency_contacts',
] as const;

function maskedProtectedValues(value: unknown, keyPattern: RegExp): Record<string, unknown> {
  const maskScalar = (nested: string | number): string => {
    const raw = String(nested).replace(/\s/g, '');
    return raw.length > 4 ? `${'*'.repeat(Math.min(raw.length - 4, 8))}${raw.slice(-4)}` : '****';
  };
  const mask = (nested: unknown, protectedValue = false): unknown => {
    if (Array.isArray(nested)) return nested.map((item) => mask(item, protectedValue));
    if (!nested || typeof nested !== 'object') {
      return protectedValue && (typeof nested === 'string' || typeof nested === 'number') ? maskScalar(nested) : nested;
    }
    const masked: Record<string, unknown> = {};
    for (const [key, child] of Object.entries(nested as Record<string, unknown>)) {
      masked[key] = mask(child, protectedValue || keyPattern.test(key));
    }
    return masked;
  };
  const result = mask(value);
  return isRecord(result) ? result : {};
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function genericHrFields(
  kind: string,
  input: Record<string, unknown>,
  operation: 'create' | 'update',
  scope: HrResourceScope,
): string[] {
  const keys = Object.keys(input);
  const invalidNames = keys.filter((k) => !/^[a-z_][a-z0-9_]*$/.test(k));
  if (invalidNames.length) throw new ValidationError('Invalid HR field name.');
  if (kind === 'candidates' && keys.includes('resume_document_id')) {
    throw new ValidationError('Candidate resume references require the shared document-storage workflow.');
  }
  if (kind === 'candidateScreenings' && keys.some((key) => key === 'score' || key === 'status')) {
    throw new ValidationError('Candidate screening score and status require an approved screening policy.');
  }
  const protectedFields = keys.filter((k) => {
    const systemManaged =
      SYSTEM_MANAGED_HR_FIELDS.has(k) &&
      !(operation === 'create' && k === 'branch_id' && DIRECT_BRANCH_SCOPES.has(scope));
    const workflowManaged =
      Boolean(WORKFLOW_TYPE[kind]) &&
      k === 'status' &&
      !(
        kind === 'jobOpenings' &&
        operation === 'update' &&
        ['CLOSED', 'SUSPENDED', 'FILLED', 'CANCELLED', 'DRAFT'].includes(String(input.status))
      );
    const applicationManaged =
      kind === 'applications' &&
      ((operation === 'create' && ['requisition_id', 'status'].includes(k)) ||
        (operation === 'update' && (k === 'job_opening_id' || (k === 'status' && input.status === 'HIRED'))));
    const screeningActorManaged = kind === 'candidateScreenings' && k === 'screened_by';
    const promotionManaged =
      kind === 'promotionRecords' &&
      ((operation === 'create' && k === 'status') ||
        (operation === 'update' && k !== 'reason'));
    const importBatchManaged =
      kind === 'attendanceImportBatches' &&
      ['status', 'success_count', 'error_count', 'row_count', 'imported_at', 'branch_id'].includes(k);
    return systemManaged || workflowManaged || applicationManaged || screeningActorManaged || promotionManaged || importBatchManaged;
  });
  if (protectedFields.length) {
    throw new ValidationError(
      `System-managed HR fields cannot be changed through generic ${operation}: ${protectedFields.join(', ')}`,
    );
  }
  return keys;
}

export class HrService {
  constructor(
    private pool: Pool,
    private tenantKey: string,
    private authorization: Pick<AuthorizationService, 'hasPermission' | 'hasBranchAccess'>,
    private modules: Pick<ModuleAccessService, 'isModuleEnabled'>,
    private tx: { runInTransaction<T>(callback: () => Promise<T>): Promise<T> },
    private audit: AuditLogger,
    private workflow?: Pick<WorkflowService, 'onDocumentSubmitted' | 'listInstances'>,
  ) {}

  private async payrollEmployeeSalaryAssignments(
    client: PoolClient,
    tenantId: string,
    periodStart: string | Date,
    periodEnd: string | Date,
  ): Promise<PayrollEmployeeSalary[]> {
    const result = await client.query<PayrollEmployeeSalary>(
      `SELECT e.id,e.employee_no,
              COALESCE(es.assignment_count,0)::int AS assignment_count,
              COALESCE(es.covering_assignment_count,0)::int AS covering_assignment_count,
              es.gross_monthly AS gross,
              COALESCE(es.component_values,'{}'::jsonb) AS component_values
         FROM public.hr_employees e
         LEFT JOIN LATERAL(
           SELECT COUNT(*) AS assignment_count,
                  COUNT(*) FILTER (
                    WHERE x.effective_from <= $1
                      AND (x.effective_to IS NULL OR x.effective_to >= $2)
                  ) AS covering_assignment_count,
                  MAX(x.gross_monthly) FILTER (
                    WHERE x.effective_from <= $1
                      AND (x.effective_to IS NULL OR x.effective_to >= $2)
                  ) AS gross_monthly,
                  (ARRAY_AGG(x.component_values ORDER BY x.effective_from DESC) FILTER (
                    WHERE x.effective_from <= $1
                      AND (x.effective_to IS NULL OR x.effective_to >= $2)
                  ))[1] AS component_values
             FROM public.hr_employee_salary x
            WHERE x.employee_id=e.id AND x.tenant_id=e.tenant_id
              AND x.effective_from <= $2 AND (x.effective_to IS NULL OR x.effective_to >= $1)
         ) es ON true
        WHERE e.tenant_id=$3 AND e.is_deleted=false AND e.employment_status='ACTIVE'`,
      [periodStart, periodEnd, tenantId],
    );
    return result.rows;
  }

  private invalidPayrollSalaryAssignments(employees: PayrollEmployeeSalary[]) {
    return employees.filter(
      (employee) => Number(employee.assignment_count) !== 1 || Number(employee.covering_assignment_count) !== 1,
    );
  }

  private payrollSalaryAssignmentError(employees: PayrollEmployeeSalary[], operation = 'calculation') {
    const employeeNumbers = employees.slice(0, 10).map((employee) => employee.employee_no);
    const remaining = employees.length > employeeNumbers.length ? ', and others' : '';
    return new ValidationError(
      `Payroll ${operation} blocked: each active employee must have exactly one salary assignment covering the entire payroll period. Review salary assignments for: ` +
        employeeNumbers.join(', ') +
        remaining +
        '.',
    );
  }

  private async authPermission(c: HrContext, permissionKey: string, requireBranch = false) {
    if (!isUuid(c.tenantId) || !isUuid(c.userId)) {
      throw new ValidationError('Valid tenant and user context is required.');
    }
    if (requireBranch) {
      if (!c.branchId || !isUuid(c.branchId)) {
        throw new ForbiddenError('Branch context is required for this HR operation.');
      }
    } else if (c.branchId !== undefined && c.branchId !== null && !isUuid(c.branchId)) {
      throw new ValidationError('Invalid branch context.');
    }
    if (c.branchId && !(await this.authorization.hasBranchAccess(c.tenantId, c.userId, c.branchId))) {
      throw new ForbiddenError('User is not authorized for this branch.');
    }
    if (!(await this.modules.isModuleEnabled(c.tenantId, 'hr'))) {
      throw new ForbiddenError('HR module is not enabled.');
    }
    if (!(await this.authorization.hasPermission(c.tenantId, c.userId, permissionKey))) {
      throw new ForbiddenError('HR permission denied.');
    }
  }

  private async auth(c: HrContext, r: string, a: string, requireBranch = false) {
    return this.authPermission(c, `hr.${r}.${a}`, requireBranch);
  }

  private async hrCasePermissions(c: HrContext, requireBranch = true): Promise<HrCasePermissionSet> {
    if (!isUuid(c.tenantId) || !isUuid(c.userId)) {
      throw new ValidationError('Valid tenant and user context is required.');
    }
    if (requireBranch && (!c.branchId || !isUuid(c.branchId))) {
      throw new ForbiddenError('Branch context is required for this HR case operation.');
    }
    if (c.branchId && !(await this.authorization.hasBranchAccess(c.tenantId, c.userId, c.branchId))) {
      throw new ForbiddenError('User is not authorized for this branch.');
    }
    if (!(await this.modules.isModuleEnabled(c.tenantId, 'hr'))) {
      throw new ForbiddenError('HR module is not enabled.');
    }
    const [manager, officer, investigator, approver, legalReviewer] = await Promise.all([
      this.authorization.hasPermission(c.tenantId, c.userId, HR_CASE_PERMISSION_KEYS.manager),
      this.authorization.hasPermission(c.tenantId, c.userId, HR_CASE_PERMISSION_KEYS.officer),
      this.authorization.hasPermission(c.tenantId, c.userId, HR_CASE_PERMISSION_KEYS.investigator),
      this.authorization.hasPermission(c.tenantId, c.userId, HR_CASE_PERMISSION_KEYS.approver),
      this.authorization.hasPermission(c.tenantId, c.userId, HR_CASE_PERMISSION_KEYS.legalReviewer),
    ]);
    return { manager, officer, investigator, approver, legalReviewer };
  }

  private async hrCaseAssignmentRole(
    c: HrContext,
    kind: HrCaseKind,
    id: string,
    employeeId: unknown,
    operation: 'read' | 'update',
  ): Promise<HrCaseParticipantRole | null> {
    const permissions = await this.hrCasePermissions(c);
    return withTenantContext(this.pool, this.tenantKey, c.tenantId, async (client) => {
      return this.hrCaseAssignmentRoleWithClient(client, c, kind, id, employeeId, operation, permissions);
    });
  }

  private async hrCaseAssignmentRoleWithClient(
    client: PoolClient,
    c: HrContext,
    kind: HrCaseKind,
    id: string,
    employeeId: unknown,
    operation: 'read' | 'update',
    permissions: HrCasePermissionSet,
  ): Promise<HrCaseParticipantRole | null> {
    const roles = hrCaseAssignmentRoles(kind, permissions, operation);
    if (!roles.length || typeof employeeId !== 'string') return null;
    const result = await client.query<{ participant_role: HrCaseParticipantRole }>(
      `SELECT a.participant_role
         FROM public.hr_case_assignments a
        WHERE a.tenant_id=$1
          AND a.case_type=$2
          AND a.case_id=$3
          AND a.user_id=$4
          AND a.participant_role=ANY($5::text[])
          AND a.revoked_at IS NULL
          AND (a.expires_at IS NULL OR a.expires_at>NOW())
          AND NOT EXISTS (
            SELECT 1 FROM public.hr_case_assignments conflict
             WHERE conflict.tenant_id=a.tenant_id
               AND conflict.case_type=a.case_type
               AND conflict.case_id=a.case_id
               AND conflict.user_id=a.user_id
               AND conflict.participant_role='CONFLICTED'
               AND conflict.revoked_at IS NULL
               AND (conflict.expires_at IS NULL OR conflict.expires_at>NOW())
          )
          AND NOT EXISTS (
            SELECT 1 FROM public.hr_employees subject
             WHERE subject.tenant_id=a.tenant_id
               AND subject.id=$6
               AND subject.user_id=a.user_id
          )
        ORDER BY CASE a.participant_role
                   WHEN 'CASE_MANAGER' THEN 1
                   WHEN 'CASE_OFFICER' THEN 2
                   WHEN 'INVESTIGATOR' THEN 3
                   WHEN 'APPROVER' THEN 4
                   WHEN 'LEGAL_REVIEWER' THEN 5
                   ELSE 6
                 END
        LIMIT 1`,
      [c.tenantId, HR_CASE_TYPE_CODES[kind], id, c.userId, roles, employeeId],
    );
    return result.rows[0]?.participant_role ?? null;
  }
  private caseRowProjection(row: Record<string, unknown>, columns: readonly string[]): Record<string, unknown> {
    if (columns.includes('*')) return row;
    return Object.fromEntries(columns.filter((column) => column in row).map((column) => [column, row[column]]));
  }

  private async employeeFieldAccess(c: HrContext, prefix = 'hr.employee') {
    const [personal, bank, government] = await Promise.all([
      this.authorization.hasPermission(c.tenantId, c.userId, `${prefix}.personal.read`),
      this.authorization.hasPermission(c.tenantId, c.userId, `${prefix}.bank.read`),
      this.authorization.hasPermission(c.tenantId, c.userId, `${prefix}.government_id.read`),
    ]);
    return { personal, bank, government };
  }

  private async filterEmployeeRecord(row: Record<string, unknown>, access: HrEmployeeFieldAccess): Promise<HrRecord> {
    const result = { ...row };
    if (typeof result.id !== 'string') {
      throw new ValidationError('HR employee record is missing its identifier.');
    }
    if (!access.personal) {
      for (const field of EMPLOYEE_PERSONAL_FIELDS) delete result[field];
    }
    delete result.identity_id;
    delete result.user_id;
    delete result.metadata;
    if (access.bank) {
      result.bank_details = maskedProtectedValues(row.bank_details, /.+/);
    } else {
      delete result.bank_details;
    }
    if (access.government) {
      result.statutory_details = maskedProtectedValues(row.statutory_details, /.+/);
    } else {
      delete result.statutory_details;
    }
    return { ...result, id: result.id };
  }

  private async authorizeEmployeeFieldWrite(c: HrContext, kind: string, fields: readonly string[]): Promise<void> {
    if (kind !== 'employees') return;
    const requirements: Array<[string, string]> = [
      [EMPLOYEE_PERSONAL_FIELDS.find((field) => fields.includes(field)) ?? '', 'hr.employee.personal.update'],
      [fields.includes('bank_details') ? 'bank_details' : '', 'hr.employee.bank.update'],
      [fields.includes('statutory_details') ? 'statutory_details' : '', 'hr.employee.government_id.update'],
    ];
    for (const [field, permission] of requirements) {
      if (field && !(await this.authorization.hasPermission(c.tenantId, c.userId, permission))) {
        throw new ForbiddenError(`Permission denied for employee field category: ${field}.`);
      }
    }
  }

  private async auditSensitiveRead(
    c: HrContext,
    action: string,
    resourceId: string | null,
    fieldCategories: string,
    resourceType = 'hr_employee',
  ): Promise<void> {
    await this.audit.record({
      tenantId: c.tenantId,
      actorUserId: c.userId,
      action,
      resourceType,
      resourceId,
      outcome: 'success',
      metadata: { fieldCategories },
    });
  }

  private employeeFieldCategories(fields: readonly string[]): string {
    const categories = [
      EMPLOYEE_PERSONAL_FIELDS.some((field) => fields.includes(field)) && 'personal',
      fields.includes('bank_details') && 'bank',
      fields.includes('statutory_details') && 'government',
    ]
      .filter(Boolean)
      .join(',');
    return categories || 'profile';
  }

  private async allocateOrAdvanceEmployeeNumber(
    client: PoolClient,
    tenantId: string,
    supplied: unknown,
  ): Promise<string> {
    const normalizedSupplied = typeof supplied === 'string' && supplied.trim() ? supplied.trim() : null;
    if (normalizedSupplied && normalizedSupplied.length > EMPLOYEE_NUMBER_MAX_LENGTH) {
      throw new ValidationError(`Employee number cannot exceed ${EMPLOYEE_NUMBER_MAX_LENGTH} characters.`);
    }

    await client.query(
      `INSERT INTO public.hr_employee_sequences (tenant_id, last_number)
       VALUES ($1, COALESCE((
         SELECT MAX(
           CASE
             WHEN employee_no ~ '^EMP-[0-9]{6,}$'
             THEN substring(employee_no FROM '^EMP-(.*)$')::numeric
             ELSE NULL
           END
         )
         FROM public.hr_employees
         WHERE tenant_id=$1 AND is_deleted=false
       ), 0))
       ON CONFLICT (tenant_id) DO NOTHING`,
      [tenantId],
    );

    const sequence = (
      await client.query<{ last_number: string }>(
        `SELECT last_number FROM public.hr_employee_sequences
          WHERE tenant_id=$1 FOR UPDATE`,
        [tenantId],
      )
    ).rows[0];
    if (!sequence) throw new Error('Unable to initialize employee number sequence.');

    if (!/^(0|[1-9]\d*)$/.test(sequence.last_number)) {
      throw new Error('Employee number sequence is invalid.');
    }
    let lastNumber = BigInt(sequence.last_number);

    if (normalizedSupplied) {
      const match = /^EMP-(\d{6,})$/.exec(normalizedSupplied);
      if (match) {
        const suppliedNumber = BigInt(match[1]);
        if (suppliedNumber > lastNumber) {
          lastNumber = suppliedNumber;
          await client.query(
            `UPDATE public.hr_employee_sequences
                SET last_number=$2, updated_at=NOW()
              WHERE tenant_id=$1`,
            [tenantId, lastNumber.toString()],
          );
        }
      }
      return normalizedSupplied;
    }

    const nextNumber = lastNumber + 1n;
    const employeeNumber = `EMP-${nextNumber.toString().padStart(6, '0')}`;
    if (employeeNumber.length > EMPLOYEE_NUMBER_MAX_LENGTH) {
      throw new ConflictError('Employee number sequence exceeded the supported range.');
    }
    await client.query(
      `UPDATE public.hr_employee_sequences
          SET last_number=$2, updated_at=NOW()
        WHERE tenant_id=$1`,
      [tenantId, nextNumber.toString()],
    );
    return employeeNumber;
  }

  private async ownEmployeeId(c: HrContext, client: PoolClient): Promise<string> {
    const employee = (
      await client.query(
        `SELECT id FROM public.hr_employees
          WHERE user_id=$1 AND tenant_id=$2 AND branch_id=$3 AND is_deleted=false`,
        [c.userId, c.tenantId, c.branchId],
      )
    ).rows[0];
    if (!employee) throw new NotFoundError('No employee profile is linked to this ERP user in the current branch.');
    return String(employee.id);
  }
  private async authWorkflowCallback(c: HrContext) {
    if (!isUuid(c.tenantId) || !isUuid(c.userId)) {
      throw new ValidationError('Valid tenant and user context is required.');
    }
    if (!c.branchId || !isUuid(c.branchId)) {
      throw new ForbiddenError('Branch context is required for HR workflow decision.');
    }
    if (!(await this.authorization.hasBranchAccess(c.tenantId, c.userId, c.branchId))) {
      throw new ForbiddenError('User is not authorized for this branch.');
    }
    if (!(await this.modules.isModuleEnabled(c.tenantId, 'hr'))) {
      throw new ForbiddenError('HR module is not enabled.');
    }
  }

  private meta(kind: string) {
    const entry = HR_RESOURCE_REGISTRY[kind];
    if (!entry) throw new ValidationError('Unknown HR resource.');
    return entry;
  }

  async list(
    c: HrContext,
    kind: string,
    page = 1,
    pageSize = 20,
    search?: string,
    filters?: { employeeId?: string; payrollRunId?: string; batchId?: string },
  ) {
    const meta = this.meta(kind);
    const caseKind = isHrCaseKind(kind) ? kind : null;
    if (HR_CONFIDENTIAL_LEGACY_RESOURCE_KINDS.has(kind)) {
      await this.authPermission(c, HR_CASE_PERMISSION_KEYS.manager, true);
    }
    const casePermissions = caseKind ? await this.hrCasePermissions(c, true) : undefined;
    if (caseKind) {
      if (!casePermissions) throw new ForbiddenError('HR case permission denied.');
      const assignmentRoles = hrCaseAssignmentRoles(caseKind, casePermissions, 'list');
      if (!casePermissions.manager && !assignmentRoles.length) {
        throw new ForbiddenError('HR case permission denied.');
      }
    } else {
      await this.auth(c, meta.resource, 'read', requiresBranchContext(meta.scope));
    }
    if (page < 1 || pageSize < 1 || pageSize > 100) throw new ValidationError('Invalid pagination.');
    if (filters?.employeeId && !isUuid(filters.employeeId)) {
      throw new ValidationError('Invalid employeeId filter.');
    }
    if (filters?.payrollRunId && !isUuid(filters.payrollRunId)) {
      throw new ValidationError('Invalid payrollRunId filter.');
    }
    if (kind === 'attendanceImportRows' && !filters?.batchId) {
      throw new ValidationError('Attendance import rows must be filtered by batchId.');
    }
    if (filters?.batchId && kind !== 'attendanceImportRows') {
      throw new ValidationError('batchId filter is only supported for attendance import rows.');
    }
    if (filters?.batchId && !isUuid(filters.batchId)) {
      throw new ValidationError('Invalid batchId filter.');
    }
    const employeeAccess = kind === 'employees' ? await this.employeeFieldAccess(c) : undefined;
    const result = await withTenantContext(this.pool, this.tenantKey, c.tenantId, async (client) => {
      const params: unknown[] = [c.tenantId];
      let where = 't.tenant_id = $1';
      if (requiresBranchContext(meta.scope)) {
        params.push(c.branchId);
        const predicate = buildHrScopePredicate(meta.scope, `$${params.length}`);
        if (predicate) where += ` AND ${predicate}`;
      }
      if (caseKind && casePermissions) {
        const managerIndex = params.length + 1;
        const typeIndex = params.length + 2;
        const userIndex = params.length + 3;
        const rolesIndex = params.length + 4;
        params.push(
          casePermissions.manager,
          HR_CASE_TYPE_CODES[caseKind],
          c.userId,
          hrCaseAssignmentRoles(caseKind, casePermissions, 'list'),
        );
        where += ` AND t.employee_id IS NOT NULL
                   AND ($${managerIndex}::boolean OR EXISTS (
                     SELECT 1 FROM public.hr_case_assignments a
                      WHERE a.tenant_id=t.tenant_id
                        AND a.case_type=$${typeIndex}
                        AND a.case_id=t.id
                        AND a.user_id=$${userIndex}
                        AND a.participant_role=ANY($${rolesIndex}::text[])
                        AND a.revoked_at IS NULL
                        AND (a.expires_at IS NULL OR a.expires_at>NOW())
                   ))
                   AND NOT EXISTS (
                     SELECT 1 FROM public.hr_case_assignments conflict
                      WHERE conflict.tenant_id=t.tenant_id
                        AND conflict.case_type=$${typeIndex}
                        AND conflict.case_id=t.id
                        AND conflict.user_id=$${userIndex}
                        AND conflict.participant_role='CONFLICTED'
                        AND conflict.revoked_at IS NULL
                        AND (conflict.expires_at IS NULL OR conflict.expires_at>NOW())
                   )
                   AND NOT EXISTS (
                     SELECT 1 FROM public.hr_employees subject
                      WHERE subject.tenant_id=t.tenant_id
                        AND subject.id=t.employee_id
                        AND subject.user_id=$${userIndex}
                   )`;
      }
      if (filters?.employeeId) {
        if (kind === 'employees') {
          params.push(filters.employeeId);
          where += ` AND t.id = $${params.length}`;
        } else if (meta.scope === 'employee' || meta.scope === 'employee_nullable') {
          params.push(filters.employeeId);
          where += ` AND t.employee_id = $${params.length}`;
        }
      }
      if (
        filters?.payrollRunId &&
        [
          'payslips',
          'statutoryCalculations',
          'payrollValidationResults',
          'payrollReversals',
          'financePostings',
        ].includes(kind)
      ) {
        params.push(filters.payrollRunId);
        where += ` AND t.payroll_run_id = $${params.length}`;
      }
      if (filters?.batchId) {
        params.push(filters.batchId);
        where += ` AND t.batch_id = $${params.length}`;
      }
      const searchColumns = caseKind
        ? caseKind === 'grievances'
          ? ['t.grievance_no', 't.status']
          : caseKind === 'investigations'
            ? ['t.case_no', 't.status']
            : ['t.status']
        : meta.searchColumns;
      if (search && searchColumns.length > 0) {
        params.push(`%${search.trim()}%`);
        const searchIndex = params.length;
        const expr =
          searchColumns.length === 1
            ? `COALESCE(${searchColumns[0]}::text, '')`
            : `COALESCE(${searchColumns.join(', ')}, '')`;
        where += ` AND ${expr} ILIKE $${searchIndex}`;
      }
      if (meta.softDelete) where += ' AND COALESCE(t.is_deleted, false) = false';
      const count = (
        await client.query(`SELECT count(*)::int AS total FROM public.${meta.table} t WHERE ${where}`, params)
      ).rows[0].total;
      const limitIndex = params.length + 1;
      const offsetIndex = params.length + 2;
      params.push(pageSize, (page - 1) * pageSize);
      const openingDisplay =
        kind === 'jobOpenings'
          ? `,tenant.timezone AS organization_timezone,
             to_char(
               COALESCE(t.application_starts_at, CASE WHEN t.open_date IS NOT NULL
                 THEN t.open_date::timestamp AT TIME ZONE tenant.timezone END)
                 AT TIME ZONE tenant.timezone,
               'YYYY-MM-DD HH24:MI:SS'
             ) AS application_starts_at_local,
             to_char(
               COALESCE(t.application_closes_at, CASE WHEN t.close_date IS NOT NULL
                 THEN (t.close_date + 1)::timestamp AT TIME ZONE tenant.timezone END)
                 AT TIME ZONE tenant.timezone,
               'YYYY-MM-DD HH24:MI:SS'
             ) AS application_closes_at_local`
          : '';
      const openingJoin = kind === 'jobOpenings' ? ' JOIN public.tenants tenant ON tenant.id=t.tenant_id' : '';
      const sql = `SELECT t.*${openingDisplay} FROM public.${meta.table} t${openingJoin} WHERE ${where} ORDER BY t.id DESC LIMIT $${limitIndex}::int OFFSET $${offsetIndex}::int`;
      const rows = (await client.query(sql, params)).rows as Record<string, unknown>[];
      if (kind === 'positions') {
        for (const row of rows) {
          const positionId = String(row.id);
          const occupancy = (
            await client.query(
              `SELECT count(*)::int AS occupied
                 FROM public.hr_employees e
                WHERE e.tenant_id=$1 AND e.position_id=$2
                  AND e.is_deleted=false
                  AND e.employment_status IN ('ACTIVE','PROBATION')`,
              [c.tenantId, positionId],
            )
          ).rows[0];
          const vacancy = derivePositionVacancy(
            row.budgeted_headcount,
            occupancy?.occupied ?? 0,
            row.status,
          );
          Object.assign(row, vacancy, {
            occupied_headcount: vacancy.occupiedHeadcount,
            available_headcount: vacancy.availableHeadcount,
            vacancy_state: vacancy.vacancyState,
          });
        }
      }
      if (kind === 'positions') {
        for (const row of rows) {
          const positionId = String(row.id);
          const occupancy = (
            await client.query(
              `SELECT count(*)::int AS occupied
                 FROM public.hr_employees e
                WHERE e.tenant_id=$1
                  AND e.position_id=$2
                  AND e.is_deleted=false
                  AND e.employment_status IN ('ACTIVE','PROBATION')`,
              [c.tenantId, positionId],
            )
          ).rows[0];
          const occupied = Number(occupancy?.occupied ?? 0);
          const vacancy = derivePositionVacancy(row.budgeted_headcount, occupied, row.status);
          Object.assign(row, vacancy, {
            occupied_headcount: vacancy.occupiedHeadcount,
            available_headcount: vacancy.availableHeadcount,
            vacancy_state: vacancy.vacancyState,
          });
        }
      }
      return { items: rows, total: Number(count) };
    });
    if (kind === 'payslips') {
      await this.auditSensitiveRead(c, 'hr.payslip.list.read', null, 'payslip');
    }
    if (kind === 'candidates') {
      await this.auditSensitiveRead(c, 'hr.candidate.list.read', null, 'candidate_profile', 'hr_candidate');
    }
    if (kind === 'applications') {
      await this.auditSensitiveRead(c, 'hr.application.list.read', null, 'application_pipeline', 'hr_application');
    }
    if (kind === 'candidateScreenings') {
      await this.auditSensitiveRead(
        c,
        'hr.candidate_screening.list.read',
        null,
        'screening_notes',
        'hr_candidate_screening',
      );
    }
    if (kind === 'attendanceImportRows') {
      await this.auditSensitiveRead(
        c,
        'hr.attendance_import_row.list.read',
        null,
        'attendance_import',
        'hr_attendance_import_row',
      );
    }
    if (HR_CASE_RESOURCE_KINDS.has(kind)) {
      await this.auditSensitiveRead(c, `hr.${meta.resource}.list.read`, null, 'case', `hr_${meta.resource}`);
    }
    if (HR_CONFIDENTIAL_LEGACY_RESOURCE_KINDS.has(kind)) {
      await this.auditSensitiveRead(c, `hr.${meta.resource}.list.read`, null, 'case', `hr_${meta.resource}`);
    }
    if (caseKind) {
      return {
        ...result,
        items: result.items.map((row) => this.caseRowProjection(row, hrCaseListProjection(caseKind))),
      };
    }
    if (kind !== 'employees' || !employeeAccess) return result;
    await this.auditSensitiveRead(
      c,
      'hr.employee.list.read',
      null,
      [
        'profile',
        employeeAccess.personal && 'personal',
        employeeAccess.bank && 'bank',
        employeeAccess.government && 'government',
      ]
        .filter(Boolean)
        .join(','),
    );
    return {
      ...result,
      items: await Promise.all(result.items.map((row) => this.filterEmployeeRecord(row, employeeAccess))),
    };
  }

  private async loadRecord(c: HrContext, kind: string, id: string) {
    const meta = this.meta(kind);
    if (!isUuid(id)) throw new ValidationError('Invalid HR id.');
    const row = await withTenantContext(this.pool, this.tenantKey, c.tenantId, async (client) => {
      const params: unknown[] = [id, c.tenantId];
      let where = 't.id = $1 AND t.tenant_id = $2';
      if (requiresBranchContext(meta.scope)) {
        params.push(c.branchId);
        const predicate = buildHrScopePredicate(meta.scope, `$${params.length}`);
        if (predicate) where += ` AND ${predicate}`;
      }
      if (meta.softDelete) where += ' AND COALESCE(t.is_deleted, false) = false';
      const q = await client.query(`SELECT t.* FROM public.${meta.table} t WHERE ${where}`, params);
      if (!q.rowCount) throw new NotFoundError('HR record not found.');
      const row = q.rows[0] as Record<string, unknown>;
      if (kind === 'positions') {
        const occupancy = (
          await client.query(
            `SELECT count(*)::int AS occupied
               FROM public.hr_employees e
              WHERE e.tenant_id=$1
                AND e.position_id=$2
                AND e.is_deleted=false
                AND e.employment_status IN ('ACTIVE','PROBATION')`,
            [c.tenantId, row.id],
          )
        ).rows[0];
        const vacancy = derivePositionVacancy(
          row.budgeted_headcount,
          occupancy?.occupied ?? 0,
          row.status,
        );
        Object.assign(row, vacancy, {
          occupied_headcount: vacancy.occupiedHeadcount,
          available_headcount: vacancy.availableHeadcount,
          vacancy_state: vacancy.vacancyState,
        });
      }
      return row;
    });
    return row;
  }

  async get(c: HrContext, kind: string, id: string) {
    const meta = this.meta(kind);
    if (!isUuid(id)) throw new ValidationError('Invalid HR id.');
    const caseKind = isHrCaseKind(kind) ? kind : null;
    if (HR_CONFIDENTIAL_LEGACY_RESOURCE_KINDS.has(kind)) {
      await this.authPermission(c, HR_CASE_PERMISSION_KEYS.manager, true);
    }
    if (caseKind) {
      await this.hrCasePermissions(c, true);
    } else {
      await this.auth(c, meta.resource, 'read', requiresBranchContext(meta.scope));
    }
    const row = await this.loadRecord(c, kind, id);
    if (caseKind) {
      const role = await this.hrCaseAssignmentRole(c, caseKind, id, row.employee_id, 'read');
      if (!role || typeof row.employee_id !== 'string') throw new NotFoundError('HR case not found.');
      await this.auditSensitiveRead(c, `hr.${meta.resource}.detail.read`, id, 'case', `hr_${meta.resource}`);
      return this.caseRowProjection(row, hrCaseReadProjection(caseKind, role));
    }
    if (kind === 'payslips') {
      await this.auditSensitiveRead(c, 'hr.payslip.detail.read', id, 'payslip');
    }
    if (HR_CASE_RESOURCE_KINDS.has(kind)) {
      await this.auditSensitiveRead(c, `hr.${meta.resource}.detail.read`, id, 'case', `hr_${meta.resource}`);
    }
    if (HR_CONFIDENTIAL_LEGACY_RESOURCE_KINDS.has(kind)) {
      await this.auditSensitiveRead(c, `hr.${meta.resource}.detail.read`, id, 'case', `hr_${meta.resource}`);
    }
    if (kind === 'candidates') {
      await this.auditSensitiveRead(c, 'hr.candidate.detail.read', id, 'candidate_profile', 'hr_candidate');
    }
    if (kind === 'applications') {
      await this.auditSensitiveRead(c, 'hr.application.detail.read', id, 'application_pipeline', 'hr_application');
    }
    if (kind === 'candidateScreenings') {
      await this.auditSensitiveRead(
        c,
        'hr.candidate_screening.detail.read',
        id,
        'screening_notes',
        'hr_candidate_screening',
      );
    }
    if (kind === 'attendanceImportRows') {
      await this.auditSensitiveRead(
        c,
        'hr.attendance_import_row.detail.read',
        id,
        'attendance_import',
        'hr_attendance_import_row',
      );
    }
    if (kind !== 'employees') return row;
    const access = await this.employeeFieldAccess(c);
    await this.auditSensitiveRead(
      c,
      'hr.employee.detail.read',
      id,
      ['profile', access.personal && 'personal', access.bank && 'bank', access.government && 'government']
        .filter(Boolean)
        .join(','),
    );
    return this.filterEmployeeRecord(row, access);
  }

  async create(c: HrContext, kind: string, input: Record<string, unknown>): Promise<HrRecord> {
    const meta = this.meta(kind);
    const caseKind = isHrCaseKind(kind) ? kind : null;
    if (caseKind) {
      const permissions = await this.hrCasePermissions(c, true);
      if (!permissions.manager) throw new ForbiddenError('HR Case Manager permission is required.');
      if (typeof input.employee_id !== 'string' || !isUuid(input.employee_id)) {
        throw new ValidationError('A branch-scoped employee relationship is required for HR cases.');
      }
      if (Object.keys(input).some((field) => field !== 'employee_id' && HR_CASE_CONTROLLED_FIELDS.has(field))) {
        throw new ValidationError('Case lifecycle and assignment fields require controlled case operations.');
      }
    } else {
      await this.auth(c, meta.resource, 'create', requiresBranchContext(meta.scope));
    }
    if (kind === 'payslips') {
      throw new ValidationError('Payslips must be generated through payroll calculation.');
    }
    if (meta.readOnlyGeneric) {
      const description = kind === 'accessHistory' || kind === 'leaveTransactions' ? 'append-only' : 'read-only';
      throw new ValidationError(`This HR resource is ${description} and cannot be created directly.`);
    }
    const createInput: Record<string, unknown> = { ...input };
    const employeeNumberSupplied =
      kind === 'employees' && typeof createInput.employee_no === 'string' && createInput.employee_no.trim().length > 0;
    if (DIRECT_BRANCH_SCOPES.has(meta.scope)) {
      if (createInput.branch_id !== undefined && createInput.branch_id !== c.branchId) {
        throw new ForbiddenError('Cannot create an HR record outside the current branch.');
      }
      createInput.branch_id = c.branchId;
    } else if (createInput.branch_id !== undefined) {
      throw new ForbiddenError('User is not authorized for this HR branch.');
    }

    let fields = genericHrFields(kind, createInput, 'create', meta.scope);
    if (!fields.length) throw new ValidationError('No fields supplied.');
    await this.authorizeEmployeeFieldWrite(c, kind, fields);
    validateHrCreatePayload(kind, createInput);
    if (kind === 'promotionRecords') {
      createInput.status = 'DRAFT';
      if (!fields.includes('status')) fields.push('status');
    }
    if (kind === 'candidateScreenings') {
      createInput.screened_by = c.userId;
      fields.push('screened_by');
    }
    if (kind === 'payrollLoans' && !fields.includes('status')) {
      createInput.status = 'PENDING';
      fields.push('status');
    }
    const createRecord = async () =>
      withTenantContext(this.pool, this.tenantKey, c.tenantId, async (client) => {
        await validateHrParentReferences(client, c.tenantId, c.branchId, meta, createInput);
        await this.validateActiveGradeAssignment(client, c.tenantId, kind, createInput.grade);
        await this.validateDomainCreateWithClient(client, c, kind, createInput);
        if (kind === 'leaveRequests' && createInput.days !== undefined && !fields.includes('days')) {
          fields.push('days');
        }
        if (kind === 'leaveRequests') {
          const durationKind = String(createInput.duration_kind ?? 'FULL_DAY').toUpperCase();
          createInput.is_mixed = durationKind === 'MIXED';
          if (durationKind !== 'MIXED') {
            createInput.mixed_leave_types = '[]';
            createInput.mixed_leave_segments = '[]';
          } else if (Array.isArray(createInput.mixed_leave_types)) {
            createInput.mixed_leave_types = JSON.stringify(createInput.mixed_leave_types);
          }
          if (durationKind === 'MIXED' && Array.isArray(createInput.mixed_leave_segments)) {
            createInput.mixed_leave_segments = JSON.stringify(createInput.mixed_leave_segments);
          }
          for (const key of [
            'duration_kind',
            'first_half',
            'second_half',
            'hourly_start_time',
            'hourly_end_time',
            'is_mixed',
            'mixed_leave_types',
            'mixed_leave_segments',
          ]) {
            if (createInput[key] !== undefined && !fields.includes(key)) fields.push(key);
          }
        }
        if (kind === 'leaveTypes') {
          for (const key of [
            'is_standard',
            'standard_code',
            'entitlement_method',
            'periodic_accrual_days',
            'employee_specific_entitlement',
            'leave_year_code',
            'leave_year_start_month',
            'leave_year_start_day',
            'pro_rata_joining_method',
            'pro_rata_leaving_method',
            'pro_rata_rounding',
            'carry_forward_mode',
            'carry_forward_expiry_months',
            'encashment_mode',
            'insufficient_balance_mode',
            'max_negative_balance',
            'allow_half_day',
            'allow_hourly',
            'min_duration_days',
            'max_duration_days',
            'advance_notice_days',
            'effective_from',
            'effective_to',
            'policy_config',
          ]) {
            if (createInput[key] !== undefined && !fields.includes(key)) fields.push(key);
          }
        }
        if (kind === 'employees') {
          const allocatedEmployeeNumber = await this.allocateOrAdvanceEmployeeNumber(
            client,
            c.tenantId,
            createInput.employee_no,
          );
          if (!allocatedEmployeeNumber) throw new Error('Employee number allocation failed.');
          createInput.employee_no = allocatedEmployeeNumber;
          if (!fields.includes('employee_no')) fields = ['employee_no', ...fields];
          await client.query('SAVEPOINT hr_employee_number_insert');
        }
        const vals = [uuidV7(), c.tenantId, ...fields.map((k) => createInput[k])];
        let record: HrRecord | undefined;
        try {
          record = (
            await client.query<HrRecord>(
              `INSERT INTO public.${meta.table} (id,tenant_id,${fields.join(',')}) VALUES (${vals.map((_, i) => `$${i + 1}`).join(',')}) RETURNING *`,
              vals,
            )
          ).rows[0];
        } catch (error) {
          if (kind === 'employees') {
            await client.query('ROLLBACK TO SAVEPOINT hr_employee_number_insert');
            await client.query('RELEASE SAVEPOINT hr_employee_number_insert');
          }
          if (kind === 'employees' && isEmployeeNumberUniqueViolation(error)) {
            throw new ConflictError('Employee number already exists in this tenant.');
          }
          throw error;
        }
        if (kind === 'employees') {
          await client.query('RELEASE SAVEPOINT hr_employee_number_insert');
        }
        if (!record) throw new Error('HR insert did not return a record.');
        if (kind === 'leaveRequests' && String(createInput.duration_kind ?? 'FULL_DAY').toUpperCase() === 'MIXED') {
          let segments: unknown[] = [];
          if (Array.isArray(createInput.mixed_leave_segments)) {
            segments = createInput.mixed_leave_segments;
          } else if (typeof createInput.mixed_leave_segments === 'string') {
            try {
              const parsed = JSON.parse(createInput.mixed_leave_segments);
              if (Array.isArray(parsed)) segments = parsed;
            } catch {
              throw new ValidationError('Mixed leave segments are invalid.');
            }
          }
          for (let index = 0; index < segments.length; index += 1) {
            const segment = segments[index] as Record<string, unknown>;
            await client.query(
              `INSERT INTO public.hr_leave_request_segments
                (id,tenant_id,leave_request_id,employee_id,leave_type_id,segment_date,duration_kind,duration_days,hourly_start_time,hourly_end_time,ordinal,status)
               VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'PENDING')`,
              [
                uuidV7(),
                c.tenantId,
                record.id,
                createInput.employee_id,
                String(segment.leave_type_id ?? segment.leaveTypeId),
                String(segment.date ?? segment.segment_date),
                String(segment.duration_kind ?? segment.durationKind).toUpperCase(),
                Number(segment.duration_days ?? segment.durationDays),
                segment.hourly_start_time ?? segment.hourlyStartTime ?? null,
                segment.hourly_end_time ?? segment.hourlyEndTime ?? null,
                index + 1,
              ],
            );
          }
        }
        if (kind === 'employees') {
          await client.query(
            `INSERT INTO public.hr_employment_history(
               id,tenant_id,employee_id,effective_from,action,department_id,position_id,
               manager_employee_id,grade,new_value,created_by
             ) VALUES($1,$2,$3,$4,'JOIN',$5,$6,$7,$8,$9,$10)`,
            [
              uuidV7(),
              c.tenantId,
              record.id,
              record.joining_date,
              record.department_id ?? null,
              record.position_id ?? null,
              record.manager_employee_id ?? null,
              record.grade ?? null,
              JSON.stringify({
                source: 'HR',
                branch_id: record.branch_id,
                department_id: record.department_id,
                position_id: record.position_id,
                manager_employee_id: record.manager_employee_id,
                grade: record.grade,
              }),
              c.userId,
            ],
          );
          await this.audit.record(
            {
              tenantId: c.tenantId,
              actorUserId: c.userId,
              action: 'hr.employee.created',
              resourceType: 'hr_employee',
              resourceId: record.id,
              outcome: 'success',
              metadata: {
                fieldCategories: this.employeeFieldCategories(fields),
                employeeNumberSource: employeeNumberSupplied ? 'supplied' : 'tenant-sequence',
              },
            },
            { requireTransaction: true },
          );
        }
        if (kind === 'jobOpenings') {
          await this.audit.record(
            {
              tenantId: c.tenantId,
              actorUserId: c.userId,
              action: 'hr.job_opening.created',
              resourceType: 'hr_job_opening',
              resourceId: record.id,
              outcome: 'success',
              metadata: { fields: fields.join(',') },
            },
            { requireTransaction: true },
          );
        }
        if (kind === 'candidates') {
          await this.audit.record(
            {
              tenantId: c.tenantId,
              actorUserId: c.userId,
              action: 'hr.candidate.created',
              resourceType: 'hr_candidate',
              resourceId: record.id,
              outcome: 'success',
              metadata: { fields: fields.join(',') },
            },
            { requireTransaction: true },
          );
        }
        if (kind === 'applications') {
          await this.audit.record(
            {
              tenantId: c.tenantId,
              actorUserId: c.userId,
              action: 'hr.application.created',
              resourceType: 'hr_application',
              resourceId: record.id,
              outcome: 'success',
              metadata: { toStatus: String(record.status) },
            },
            { requireTransaction: true },
          );
        }
        if (kind === 'candidateScreenings') {
          await this.audit.record(
            {
              tenantId: c.tenantId,
              actorUserId: c.userId,
              action: 'hr.candidate_screening.created',
              resourceType: 'hr_candidate_screening',
              resourceId: record.id,
              outcome: 'success',
              metadata: { changedFields: fields.filter((field) => field !== 'screened_by').join(',') },
            },
            { requireTransaction: true },
          );
        }
        if (kind === 'promotionRecords') {
          await this.audit.record(
            {
              tenantId: c.tenantId,
              actorUserId: c.userId,
              action: 'hr.promotion_record.created',
              resourceType: 'hr_promotion_record',
              resourceId: record.id,
              outcome: 'success',
              metadata: { status: 'DRAFT', effectiveDate: String(record.effective_date) },
            },
            { requireTransaction: true },
          );
        }
        if (kind === 'leaveTypes' || kind === 'leavePolicies') {
          await this.audit.record(
            {
              tenantId: c.tenantId,
              actorUserId: c.userId,
              action: `hr.${meta.resource}.created`,
              resourceType: `hr_${meta.resource}`,
              resourceId: record.id,
              outcome: 'success',
              metadata: {
                fields: fields.join(','),
                isStandard: kind === 'leaveTypes' ? Boolean(record.is_standard) : false,
              },
            },
            { requireTransaction: true },
          );
        }
        if (HR_ORGANIZATION_RESOURCE_KINDS.has(kind)) {
          await this.audit.record(
            {
              tenantId: c.tenantId,
              actorUserId: c.userId,
              action: `hr.${meta.resource}.created`,
              resourceType: `hr_${meta.resource}`,
              resourceId: record.id,
              outcome: 'success',
              metadata: { fields: fields.join(',') },
            },
            { requireTransaction: true },
          );
        }
        if (HR_CASE_RESOURCE_KINDS.has(kind)) {
          await this.audit.record(
            {
              tenantId: c.tenantId,
              actorUserId: c.userId,
              action: `hr.${meta.resource}.created`,
              resourceType: `hr_${meta.resource}`,
              resourceId: record.id,
              outcome: 'success',
              metadata: { fields: fields.join(',') },
            },
            { requireTransaction: true },
          );
        }
        return record;
      });
    const record =
      kind === 'employees' ||
      kind === 'jobOpenings' ||
      kind === 'candidates' ||
      kind === 'applications' ||
      kind === 'candidateScreenings' ||
      kind === 'leaveRequests' ||
      kind === 'leaveTypes' ||
      kind === 'leavePolicies' ||
      kind === 'promotionRecords' ||
      HR_ORGANIZATION_RESOURCE_KINDS.has(kind) ||
      HR_CASE_RESOURCE_KINDS.has(kind)
        ? await this.tx.runInTransaction(createRecord)
        : await createRecord();
    if (caseKind) {
      return this.toHrRecord(this.caseRowProjection(record, hrCaseListProjection(caseKind)));
    }
    return kind === 'employees'
      ? this.filterEmployeeRecord(record, await this.employeeFieldAccess(c))
      : this.toHrRecord(record);
  }

  private parseTimeMinutes(value: string): number {
    const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value.trim());
    if (!match) throw new ValidationError('Hourly leave time must use HH:mm format.');
    return Number(match[1]) * 60 + Number(match[2]);
  }

  private toHrRecord(row: Record<string, unknown>): HrRecord {
    if (typeof row.id !== 'string') throw new ValidationError('HR record is missing its identifier.');
    return { ...row, id: row.id };
  }

  private async validateActiveGradeAssignment(
    client: PoolClient,
    tenantId: string,
    kind: string,
    grade: unknown,
  ): Promise<void> {
    if (kind !== 'employees' && kind !== 'positions') return;
    if (grade === undefined || grade === null || (typeof grade === 'string' && grade.trim() === '')) return;
    if (typeof grade !== 'string') throw new ValidationError('Grade must reference an active HR grade.');
    const normalized = grade.trim();
    const result = await client.query(
      `SELECT id
         FROM public.hr_grades
        WHERE tenant_id=$1
          AND UPPER(code)=UPPER($2)
          AND status='ACTIVE'
        UNION
       SELECT id
         FROM public.hr_grades
        WHERE tenant_id=$1
          AND UPPER(name)=UPPER($2)
          AND status='ACTIVE'
        LIMIT 1`,
      [tenantId, normalized],
    );
    if (!result.rows.length) {
      throw new ValidationError('Grade must reference an active HR grade.');
    }
  }

  private async validateDomainCreateWithClient(
    client: PoolClient,
    c: HrContext,
    kind: string,
    input: Record<string, unknown>,
  ): Promise<void> {
    if (kind === 'leaveCalendarAssignments') {
      const employee = await client.query(
        'SELECT id,department_id,branch_id FROM public.hr_employees WHERE id=$1 AND tenant_id=$2 AND branch_id=$3 AND is_deleted=false',
        [input.employee_id, c.tenantId, c.branchId],
      );
      if (!employee.rowCount) throw new ValidationError('Calendar employee must belong to the current tenant and branch.');
      const calendar = await client.query(
        "SELECT id FROM public.hr_leave_calendar_definitions WHERE id=$1 AND tenant_id=$2 AND status='ACTIVE'",
        [input.calendar_id, c.tenantId],
      );
      if (!calendar.rowCount) throw new ValidationError('Leave calendar must belong to the active tenant.');
      const effectiveFrom = assertIsoDate(input.effective_from, 'Calendar effective from');
      const effectiveTo = input.effective_to ? assertIsoDate(input.effective_to, 'Calendar effective to') : null;
      assertDateOrder(effectiveFrom, effectiveTo, 'Leave calendar assignment');
      const overlap = await client.query(
        `SELECT id FROM public.hr_leave_calendar_assignments
          WHERE tenant_id=$1 AND employee_id=$2 AND status='ACTIVE'
            AND effective_from<=COALESCE($4::date,'infinity'::date)
            AND COALESCE(effective_to,'infinity'::date)>=$3::date
          LIMIT 1`,
        [c.tenantId, input.employee_id, effectiveFrom, effectiveTo],
      );
      if (overlap.rowCount) throw new ValidationError('Employee already has an overlapping leave calendar assignment.');
      return;
    }

    if (kind === 'promotionRecords') {
      const employee = (
        await client.query(
          'SELECT id,position_id,joining_date FROM public.hr_employees WHERE id=$1 AND tenant_id=$2 AND branch_id=$3 AND is_deleted=false',
          [input.employee_id, c.tenantId, c.branchId],
        )
      ).rows[0];
      if (!employee) throw new ValidationError('Promotion employee must belong to the current tenant and branch.');
      const position = (
        await client.query(
          `SELECT id,status FROM public.hr_positions
            WHERE id=$1 AND tenant_id=$2 AND COALESCE(is_deleted,false)=false`,
          [input.to_position_id, c.tenantId],
        )
      ).rows[0];
      if (!position) throw new ValidationError('Target position must belong to the active tenant.');
      if (String(position.status).toUpperCase() === 'CLOSED') {
        throw new ValidationError('Closed positions cannot receive promotion proposals.');
      }
      if (String(input.effective_date) < String(employee.joining_date)) {
        throw new ValidationError('Promotion effective date cannot be before the employee joining date.');
      }
      if (String(input.from_position_id) !== String(employee.position_id ?? '')) {
        throw new ValidationError('Source position must match the employee current position.');
      }
      return;
    }

    if (kind === 'employeeShifts') {
      await this.assertNoOverlappingShiftAssignment(
        client,
        c.tenantId,
        c.branchId,
        String(input.employee_id),
        String(input.effective_from),
        input.effective_to == null ? null : String(input.effective_to),
      );
      return;
    }

    if (kind === 'leaveTypes') {
      const standardCode =
        typeof input.standard_code === 'string' && input.standard_code.trim()
          ? input.standard_code.trim().toUpperCase()
          : null;
      if (standardCode) {
        const standard = (
          await client.query(
            `SELECT code,name,paid,default_entitlement,default_accrual_method
               FROM public.hr_leave_standard_catalog
              WHERE code=$1 AND status='ACTIVE'`,
            [standardCode],
          )
        ).rows[0];
        if (!standard) throw new ValidationError('Unknown standard leave type.');
        input.is_standard = true;
        input.standard_code = standard.code;
        input.code = input.code && String(input.code).trim() ? String(input.code).trim() : standard.code;
        input.name = input.name && String(input.name).trim() ? String(input.name).trim() : standard.name;
        input.paid = input.paid === undefined ? standard.paid : input.paid;
        input.annual_entitlement =
          input.annual_entitlement === undefined ? standard.default_entitlement : input.annual_entitlement;
        input.accrual_method =
          input.accrual_method === undefined ? standard.default_accrual_method : input.accrual_method;
      } else {
        input.is_standard = false;
        input.standard_code = null;
      }
      input.entitlement_method =
        input.entitlement_method === undefined
          ? String(input.accrual_method).toUpperCase() === 'MONTHLY'
            ? 'PERIODIC'
            : 'FIXED'
          : String(input.entitlement_method).toUpperCase();
      input.status = input.status === undefined ? 'ACTIVE' : input.status;
      input.allow_half_day = input.allow_half_day === undefined ? false : input.allow_half_day;
      input.allow_hourly = input.allow_hourly === undefined ? false : input.allow_hourly;
      input.insufficient_balance_mode =
        input.insufficient_balance_mode === undefined ? 'REJECT' : String(input.insufficient_balance_mode).toUpperCase();
      input.max_negative_balance =
        input.max_negative_balance === undefined ? 0 : input.max_negative_balance;
      input.carry_forward_mode =
        input.carry_forward_mode === undefined ? 'NONE' : String(input.carry_forward_mode).toUpperCase();
      input.encashment_mode =
        input.encashment_mode === undefined ? 'NONE' : String(input.encashment_mode).toUpperCase();
      return;
    }

    if (kind === 'leaveRequests') {
      const emp = (
        await client.query(
          'SELECT employment_status, joining_date, department_id, branch_id FROM public.hr_employees WHERE id=$1 AND tenant_id=$2 AND is_deleted=false',
          [input.employee_id, c.tenantId],
        )
      ).rows[0];
      if (!emp || !['ACTIVE', 'PROBATION'].includes(String(emp.employment_status))) {
        throw new ValidationError('Only active or probation employees can request leave.');
      }
      if (input.emergency_exception === true) {
        if (!await this.authorization.hasPermission(c.tenantId, c.userId, 'hr.leave_emergency_exception.create')) {
          throw new ForbiddenError('Permission denied for leave emergency exception.');
        }
        if (typeof input.emergency_exception_reason !== 'string' || !input.emergency_exception_reason.trim()) {
          throw new ValidationError('Emergency leave exception reason is required.');
        }
        await this.audit.record(
          {
            tenantId: c.tenantId,
            actorUserId: c.userId,
            action: 'hr.leave.emergency_exception.requested',
            resourceType: 'hr_leave_request',
            resourceId: null,
            outcome: 'success',
            metadata: { employeeId: String(input.employee_id) },
          },
          { requireTransaction: true },
        );
      }
      const assignment = (
        await client.query(
          `SELECT c.weekly_off_days,c.optional_holiday_policy
             FROM public.hr_leave_calendar_assignments a
             JOIN public.hr_leave_calendar_definitions c ON c.id=a.calendar_id AND c.tenant_id=a.tenant_id
            WHERE a.tenant_id=$1 AND a.employee_id=$2 AND a.status='ACTIVE'
              AND a.effective_from<=COALESCE($3::date,$3::date)
              AND (a.effective_to IS NULL OR a.effective_to>=COALESCE($3::date,$3::date))
            ORDER BY a.effective_from DESC LIMIT 1`,
          [c.tenantId, input.employee_id, input.start_date],
        )
      ).rows[0];
      let weeklyOffDays = assignment?.weekly_off_days;
      if (!weeklyOffDays) {
        const scopedCalendar = (
          await client.query(
            `SELECT c.weekly_off_days,c.scope_type
               FROM public.hr_leave_calendar_definitions c
              WHERE c.tenant_id=$1
                AND c.status='ACTIVE'
                AND (c.effective_from IS NULL OR c.effective_from<=COALESCE($2::date,$2::date))
                AND (c.effective_to IS NULL OR c.effective_to>=COALESCE($2::date,$2::date))
                AND (
                  (c.scope_type='DEPARTMENT' AND c.scope_id=$3)
                  OR (c.scope_type='BRANCH' AND c.scope_id=$4)
                  OR (c.scope_type='COMPANY' AND c.scope_id IS NULL)
                )
              ORDER BY CASE c.scope_type
                         WHEN 'DEPARTMENT' THEN 1
                         WHEN 'BRANCH' THEN 2
                         WHEN 'COMPANY' THEN 3
                       END,c.created_at DESC
              LIMIT 1`,
            [c.tenantId, input.start_date, emp.department_id, emp.branch_id],
          )
        ).rows[0];
        weeklyOffDays = scopedCalendar?.weekly_off_days;
      }
      if (!weeklyOffDays) {
        const shift = (
          await client.query(
            `SELECT s.weekly_off_days
               FROM public.hr_employee_shifts es
               JOIN public.hr_shifts s ON s.id=es.shift_id AND s.tenant_id=es.tenant_id
              WHERE es.tenant_id=$1 AND es.employee_id=$2
                AND es.effective_from<=COALESCE($3::date,$3::date)
                AND (es.effective_to IS NULL OR es.effective_to>=COALESCE($3::date,$3::date))
              ORDER BY es.effective_from DESC LIMIT 1`,
            [c.tenantId, input.employee_id, input.start_date],
          )
        ).rows[0];
        weeklyOffDays = shift?.weekly_off_days;
      }
      const holidays = (
        await client.query(
          `SELECT h.holiday_date::text AS holiday_date
             FROM public.hr_holidays h
            WHERE h.tenant_id=$1
              AND h.holiday_date BETWEEN $2::date AND $3::date
              AND (h.branch_id IS NULL OR h.branch_id=$4)
              AND COALESCE(h.optional_holiday,false)=false
           UNION
           SELECT ch.holiday_date::text AS holiday_date
             FROM public.hr_leave_calendar_holidays ch
             JOIN public.hr_leave_calendar_assignments ca
               ON ca.calendar_id=ch.calendar_id AND ca.tenant_id=ch.tenant_id
            WHERE ch.tenant_id=$1
              AND ca.employee_id=$5
              AND ch.holiday_date BETWEEN $2::date AND $3::date
              AND ch.holiday_type IN ('PUBLIC','RESTRICTED')`,
          [c.tenantId, input.start_date, input.end_date, c.branchId, input.employee_id],
        )
      ).rows;
      input.days = deriveWorkingLeaveDays(
        input.start_date,
        input.end_date,
        weeklyOffDays,
        holidays.map((row) => row.holiday_date),
      );
      const durationKind = String(input.duration_kind ?? 'FULL_DAY').toUpperCase();
      if (durationKind === 'FIRST_HALF' || durationKind === 'SECOND_HALF') {
        if (input.start_date !== input.end_date) {
          throw new ValidationError('Half-day leave must use the same start and end date.');
        }
        const leaveType = (
          await client.query(
            'SELECT allow_half_day FROM public.hr_leave_types WHERE id=$1 AND tenant_id=$2',
            [input.leave_type_id, c.tenantId],
          )
        ).rows[0];
        if (leaveType?.allow_half_day !== true) {
          throw new ValidationError('Half-day leave is not enabled for this leave type.');
        }
        input.days = 0.5;
      } else if (durationKind === 'HOURLY') {
        if (!input.hourly_start_time || !input.hourly_end_time) {
          throw new ValidationError('Hourly leave requires start and end times.');
        }
        if (input.start_date !== input.end_date) {
          throw new ValidationError('Hourly leave must use the same start and end date.');
        }
        const startMinutes = this.parseTimeMinutes(String(input.hourly_start_time));
        const endMinutes = this.parseTimeMinutes(String(input.hourly_end_time));
        if (endMinutes <= startMinutes) {
          throw new ValidationError('Hourly leave end time must be after start time.');
        }
        const leaveType = (
          await client.query(
            'SELECT allow_hourly FROM public.hr_leave_types WHERE id=$1 AND tenant_id=$2',
            [input.leave_type_id, c.tenantId],
          )
        ).rows[0];
        if (leaveType?.allow_hourly !== true) {
          throw new ValidationError('Hourly leave is not enabled for this leave type.');
        }
        input.days = Number(((endMinutes - startMinutes) / 60 / 8).toFixed(2));
      } else if (durationKind === 'MIXED') {
        if (!Array.isArray(input.mixed_leave_segments) || input.mixed_leave_segments.length === 0) {
          throw new ValidationError('Mixed leave requires explicit leave-type segments.');
        }
        let segmentTotal = 0;
        const segmentTypeIds: string[] = [];
        for (const rawSegment of input.mixed_leave_segments) {
          if (!rawSegment || typeof rawSegment !== 'object') {
            throw new ValidationError('Mixed leave segments must be complete objects.');
          }
          const segment = rawSegment as Record<string, unknown>;
          const leaveTypeId = String(segment.leave_type_id ?? segment.leaveTypeId ?? '');
          const segmentDate = assertIsoDate(
            segment.date ?? segment.segment_date,
            'Mixed leave segment date',
          );
          const segmentKind = String(segment.duration_kind ?? segment.durationKind ?? '').toUpperCase();
          if (!isUuid(leaveTypeId)) throw new ValidationError('Mixed leave segment has an invalid leave type.');
          if (segmentDate < String(input.start_date) || segmentDate > String(input.end_date)) {
            throw new ValidationError('Mixed leave segment date is outside the leave request.');
          }
          if (!['FULL_DAY','FIRST_HALF','SECOND_HALF','HOURLY'].includes(segmentKind)) {
            throw new ValidationError('Mixed leave segment has an invalid duration kind.');
          }
          const duration = Number(segment.duration_days ?? segment.durationDays);
          if (!Number.isFinite(duration) || duration <= 0) {
            throw new ValidationError('Mixed leave segment duration must be positive.');
          }
          if (segmentKind === 'FULL_DAY' && duration !== 1) {
            throw new ValidationError('Full-day mixed leave segment duration must be 1.');
          }
          if ((segmentKind === 'FIRST_HALF' || segmentKind === 'SECOND_HALF') && duration !== 0.5) {
            throw new ValidationError('Half-day mixed leave segment duration must be 0.5.');
          }
          if (segmentKind === 'HOURLY') {
            const from = String(segment.hourly_start_time ?? segment.hourlyStartTime ?? '');
            const to = String(segment.hourly_end_time ?? segment.hourlyEndTime ?? '');
            if (!from || !to || to <= from) {
              throw new ValidationError('Hourly mixed leave segment requires a valid time range.');
            }
            const fromMinutes = this.parseTimeMinutes(from);
            const toMinutes = this.parseTimeMinutes(to);
            if (toMinutes <= fromMinutes) {
              throw new ValidationError('Hourly mixed leave segment end time must be after start time.');
            }
          }
          const leaveType = (
            await client.query(
              'SELECT id,status,allow_half_day,allow_hourly FROM public.hr_leave_types WHERE tenant_id=$1 AND id=$2',
              [c.tenantId, leaveTypeId],
            )
          ).rows[0];
          if (!leaveType || leaveType.status !== 'ACTIVE') {
            throw new ValidationError('Mixed leave segment type must belong to the tenant and be active.');
          }
          if (segmentKind === 'FIRST_HALF' || segmentKind === 'SECOND_HALF') {
            if (leaveType.allow_half_day !== true) {
              throw new ValidationError('Half-day leave is not enabled for one mixed leave segment.');
            }
          }
          if (segmentKind === 'HOURLY' && leaveType.allow_hourly !== true) {
            throw new ValidationError('Hourly leave is not enabled for one mixed leave segment.');
          }
          await this.validateLeaveSegmentCalendarWithClient(client, c, String(input.employee_id), segmentDate);
          await this.validateLeaveEligibilityWithClient(
            client,
            c.tenantId,
            {
              employee_id: input.employee_id,
              leave_type_id: leaveTypeId,
              start_date: segmentDate,
              end_date: segmentDate,
              days: duration,
            },
            emp.joining_date,
          );
          segmentTotal += duration;
          segmentTypeIds.push(leaveTypeId);
        }
        input.days = segmentTotal;
        if (Number(segmentTotal.toFixed(2)) !== Number(Number(input.days).toFixed(2))) {
          throw new ValidationError('Mixed leave segment durations must reconcile with the requested absence duration.');
        }
        input.mixed_leave_types = JSON.stringify([...new Set(segmentTypeIds)]);
      }
      const overlap = await client.query(
        `SELECT id FROM public.hr_leave_requests
          WHERE tenant_id=$1 AND employee_id=$2
            AND status IN ('PENDING','SUBMITTED','APPROVED')
            AND start_date <= $4 AND end_date >= $3
          LIMIT 1`,
        [c.tenantId, input.employee_id, input.start_date, input.end_date],
      );
      if (overlap.rowCount) {
        throw new ValidationError('Overlapping leave request already exists for these dates.');
      }
      await this.validateLeaveEligibilityWithClient(client, c.tenantId, input, emp.joining_date);
      return;
    }

    if (kind === 'applications') {
      if (!isUuid(input.job_opening_id)) {
        throw new ValidationError('A specific job opening is required for an application.');
      }
      const candidateRow = (
        await client.query('SELECT id FROM public.hr_candidates WHERE id=$1 AND tenant_id=$2', [
          input.candidate_id,
          c.tenantId,
        ])
      ).rows[0];
      if (!candidateRow) {
        throw new ValidationError('Candidate does not exist in the current tenant.');
      }
      const opening = (
        await client.query<{
          status: string;
          is_published: boolean;
          is_active: boolean;
          accepting_applications: boolean;
          requisition_status: string;
          start_eligible: boolean;
          close_eligible: boolean;
          requisition_id: string;
        }>(
          `SELECT jo.status,jo.is_published,jo.is_active,jo.accepting_applications,
                  requisition.status AS requisition_status,jo.requisition_id,
                  (bounds.start_at IS NULL OR bounds.start_at <= bounds.checked_at) AS start_eligible,
                  (bounds.close_at IS NULL OR bounds.close_at > bounds.checked_at) AS close_eligible
             FROM public.hr_job_openings jo
             JOIN public.hr_recruitment_requisitions requisition
               ON requisition.id=jo.requisition_id AND requisition.tenant_id=jo.tenant_id
             JOIN public.tenants tenant ON tenant.id=jo.tenant_id
             CROSS JOIN LATERAL (
               SELECT clock_timestamp() AS checked_at,
                      COALESCE(
                        jo.application_starts_at,
                        CASE WHEN jo.open_date IS NOT NULL
                          THEN jo.open_date::timestamp AT TIME ZONE tenant.timezone
                        END
                      ) AS start_at,
                      COALESCE(
                        jo.application_closes_at,
                        CASE WHEN jo.close_date IS NOT NULL
                          THEN (jo.close_date + 1)::timestamp AT TIME ZONE tenant.timezone
                        END
                      ) AS close_at
             ) bounds
            WHERE jo.id=$1 AND jo.tenant_id=$2
            FOR UPDATE OF jo,requisition`,
          [input.job_opening_id, c.tenantId],
        )
      ).rows[0];
      if (!opening) {
        throw new ValidationError('The job opening does not exist in the current tenant.');
      }
      if (opening.status !== 'APPROVED' || opening.requisition_status !== 'APPROVED') {
        throw new ValidationError('Applications require an approved job opening and requisition.');
      }
      if (!opening.is_published || !opening.is_active || !opening.accepting_applications) {
        throw new ValidationError('The job opening must be published, active, and accepting applications.');
      }
      if (!opening.start_eligible || !opening.close_eligible) {
        throw new ValidationError('The job opening is outside its application window.');
      }
      const dup = await client.query(
        `SELECT id FROM public.hr_applications
          WHERE tenant_id=$1 AND candidate_id=$2 AND requisition_id=$3
            AND status NOT IN ('REJECTED','WITHDRAWN')
          LIMIT 1`,
        [c.tenantId, input.candidate_id, opening.requisition_id],
      );
      if (dup.rowCount) {
        throw new ValidationError('Candidate already has an active application for this requisition.');
      }
      return;
    }

    if (kind === 'jobOpenings') {
      if (!isUuid(input.requisition_id)) {
        throw new ValidationError('A job opening requires a recruitment requisition.');
      }
      const reqRow = (
        await client.query<{ id: string; status: string }>(
          `SELECT id,status FROM public.hr_recruitment_requisitions
            WHERE id=$1 AND tenant_id=$2
            FOR SHARE`,
          [input.requisition_id, c.tenantId],
        )
      ).rows[0];
      if (!reqRow) {
        throw new ValidationError('The job opening requisition does not exist in the current tenant.');
      }
      if (reqRow.status !== 'APPROVED') {
        throw new ValidationError('The recruitment requisition must be approved before creating a job opening.');
      }
      return;
    }

    if (kind === 'attendanceCorrections' || kind === 'attendanceRegularizations') {
      const targetDate = kind === 'attendanceCorrections' ? input.attendance_date : input.requested_date;
      const finalized = await client.query(
        `SELECT id FROM public.hr_attendance
          WHERE tenant_id=$1 AND employee_id=$2 AND attendance_date=$3 AND finalized=true
          LIMIT 1`,
        [c.tenantId, input.employee_id, targetDate],
      );
      if (finalized.rowCount) {
        throw new ValidationError('Cannot request correction for finalized attendance.');
      }
    }
  }

  private async assertNoOverlappingShiftAssignment(
    client: PoolClient,
    tenantId: string,
    branchId: string | null | undefined,
    employeeId: string,
    effectiveFrom: string,
    effectiveTo: string | null,
    excludeId?: string,
  ): Promise<void> {
    const employee = (
      await client.query(
        `SELECT id
           FROM public.hr_employees
          WHERE id=$1 AND tenant_id=$2 AND branch_id=$3 AND is_deleted=false
          FOR UPDATE`,
        [employeeId, tenantId, branchId],
      )
    ).rows[0];
    if (!employee) throw new NotFoundError('Employee not found in current branch.');

    const overlap = await client.query(
      `SELECT id
         FROM public.hr_employee_shifts
        WHERE tenant_id=$1
          AND employee_id=$2
          AND effective_from <= COALESCE($4::date, 'infinity'::date)
          AND COALESCE(effective_to, 'infinity'::date) >= $3::date
          AND ($5::uuid IS NULL OR id <> $5::uuid)
        LIMIT 1`,
      [tenantId, employeeId, effectiveFrom, effectiveTo, excludeId ?? null],
    );
    if (overlap.rowCount) {
      throw new ValidationError('Employee already has an overlapping shift assignment.');
    }
  }

  private async validateLeaveSegmentCalendarWithClient(
    client: PoolClient,
    c: HrContext,
    employeeId: string,
    segmentDate: string,
  ): Promise<void> {
    const employee = (
      await client.query(
        'SELECT department_id,branch_id FROM public.hr_employees WHERE id=$1 AND tenant_id=$2',
        [employeeId, c.tenantId],
      )
    ).rows[0];
    if (!employee) throw new ValidationError('Mixed leave segment employee was not found.');

    const assignment = (
      await client.query(
        `SELECT c.weekly_off_days
           FROM public.hr_leave_calendar_assignments a
           JOIN public.hr_leave_calendar_definitions c ON c.id=a.calendar_id AND c.tenant_id=a.tenant_id
          WHERE a.tenant_id=$1 AND a.employee_id=$2 AND a.status='ACTIVE'
            AND a.effective_from<=COALESCE($3::date,$3::date)
            AND (a.effective_to IS NULL OR a.effective_to>=COALESCE($3::date,$3::date))
          ORDER BY a.effective_from DESC LIMIT 1`,
        [c.tenantId, employeeId, segmentDate],
      )
    ).rows[0];
    let weeklyOffDays = assignment?.weekly_off_days;
    if (!weeklyOffDays) {
      const scoped = (
        await client.query(
          `SELECT c.weekly_off_days
             FROM public.hr_leave_calendar_definitions c
            WHERE c.tenant_id=$1 AND c.status='ACTIVE'
              AND (c.effective_from IS NULL OR c.effective_from<=COALESCE($2::date,$2::date))
              AND (c.effective_to IS NULL OR c.effective_to>=COALESCE($2::date,$2::date))
              AND (
                (c.scope_type='DEPARTMENT' AND c.scope_id=$3)
                OR (c.scope_type='BRANCH' AND c.scope_id=$4)
                OR (c.scope_type='COMPANY' AND c.scope_id IS NULL)
              )
            ORDER BY CASE c.scope_type WHEN 'DEPARTMENT' THEN 1 WHEN 'BRANCH' THEN 2 WHEN 'COMPANY' THEN 3 END
            LIMIT 1`,
          [c.tenantId, segmentDate, employee.department_id, employee.branch_id ?? c.branchId],
        )
      ).rows[0];
      weeklyOffDays = scoped?.weekly_off_days;
    }
    if (!weeklyOffDays) {
      const shift = (
        await client.query(
          `SELECT s.weekly_off_days
             FROM public.hr_employee_shifts es
             JOIN public.hr_shifts s ON s.id=es.shift_id AND s.tenant_id=es.tenant_id
            WHERE es.tenant_id=$1 AND es.employee_id=$2
              AND es.effective_from<=COALESCE($3::date,$3::date)
              AND (es.effective_to IS NULL OR es.effective_to>=COALESCE($3::date,$3::date))
            ORDER BY es.effective_from DESC LIMIT 1`,
          [c.tenantId, employeeId, segmentDate],
        )
      ).rows[0];
      weeklyOffDays = shift?.weekly_off_days;
    }
    const weekday = new Date(`${segmentDate}T00:00:00Z`).getUTCDay();
    if (Array.isArray(weeklyOffDays) && weeklyOffDays.includes(weekday)) {
      throw new ValidationError('Mixed leave segment falls on a configured weekly off.');
    }
    const holiday = (
      await client.query(
        `SELECT 1
           FROM public.hr_holidays h
          WHERE h.tenant_id=$1 AND h.holiday_date=$2::date
            AND COALESCE(h.optional_holiday,false)=false
            AND (h.branch_id IS NULL OR h.branch_id=$3)
         UNION ALL
         SELECT 1
           FROM public.hr_leave_calendar_holidays ch
           JOIN public.hr_leave_calendar_assignments ca
             ON ca.calendar_id=ch.calendar_id AND ca.tenant_id=ch.tenant_id
          WHERE ch.tenant_id=$1 AND ca.employee_id=$4
            AND ch.holiday_date=$2::date
            AND ch.holiday_type IN ('PUBLIC','RESTRICTED')
         LIMIT 1`,
        [c.tenantId, segmentDate, c.branchId, employeeId],
      )
    ).rows[0];
    if (holiday) throw new ValidationError('Mixed leave segment falls on a configured holiday.');
  }

  private async validateLeaveEligibilityWithClient(
    client: PoolClient,
    tenantId: string,
    input: Record<string, unknown>,
    joiningDateRaw: unknown,
  ): Promise<void> {
    const startDate = String(input.start_date).slice(0, 10);
    const days = Number(input.days);
    const policy = (
      await client.query(
        `SELECT * FROM public.hr_leave_policies
          WHERE tenant_id=$1 AND leave_type_id=$2 AND status='ACTIVE'
          ORDER BY created_at DESC LIMIT 1`,
        [tenantId, input.leave_type_id],
      )
    ).rows[0];
    const leaveType = (
      await client.query(
        `SELECT advance_notice_days,min_duration_days,max_duration_days,
                insufficient_balance_mode,max_negative_balance,lwp_leave_type_id
           FROM public.hr_leave_types
          WHERE tenant_id=$1 AND id=$2`,
        [tenantId, input.leave_type_id],
      )
    ).rows[0];
    if (leaveType) {
      const advanceNotice = Number(leaveType.advance_notice_days ?? 0);
      if (advanceNotice > 0) {
        const todayIso = new Date().toISOString().slice(0, 10);
        const noticeDays =
          (new Date(`${startDate}T00:00:00Z`).getTime() -
            new Date(`${todayIso}T00:00:00Z`).getTime()) /
          86400000;
        if (noticeDays < advanceNotice) {
          throw new ValidationError(`Leave application requires at least ${advanceNotice} days advance notice.`);
        }
      }
      if (leaveType.min_duration_days !== null && days < Number(leaveType.min_duration_days)) {
        throw new ValidationError('Leave request is shorter than the policy minimum duration.');
      }
      if (leaveType.max_duration_days !== null && days > Number(leaveType.max_duration_days)) {
        throw new ValidationError('Leave request exceeds the policy maximum duration.');
      }
    }
    if (policy) {
      if (policy.allow_half_day === false && days % 1 !== 0) {
        throw new ValidationError('Half-day leave is not allowed by the configured leave policy.');
      }
      if (policy.max_consecutive_days !== null && days > Number(policy.max_consecutive_days)) {
        throw new ValidationError('Leave request exceeds policy maximum consecutive days.');
      }
      if (Number(policy.min_service_days ?? 0) > 0 && joiningDateRaw) {
        const joinMs = new Date(
          joiningDateRaw instanceof Date
            ? joiningDateRaw.toISOString().slice(0, 10)
            : String(joiningDateRaw).slice(0, 10),
        ).getTime();
        const startMs = new Date(`${startDate}T00:00:00Z`).getTime();
        const serviceDays = Math.floor((startMs - joinMs) / 86400000);
        if (serviceDays < Number(policy.min_service_days)) {
          throw new ValidationError('Employee does not meet minimum service days for this leave policy.');
        }
      }
      let restrictions: Record<string, unknown> = {};
      if (policy.restriction_config && typeof policy.restriction_config === 'object') {
        restrictions = policy.restriction_config as Record<string, unknown>;
      }
      if (
        policy.minimum_staffing_config &&
        typeof policy.minimum_staffing_config === 'object' &&
        Object.keys(policy.minimum_staffing_config as Record<string, unknown>).length > 0
      ) {
        throw new ValidationError(
          'Minimum-staffing leave enforcement is not configured by an approved staffing policy.',
        );
      }
      const blackoutPeriods = Array.isArray(restrictions.blackoutPeriods)
        ? (restrictions.blackoutPeriods as unknown[])
        : [];
      for (const period of blackoutPeriods) {
        if (!period || typeof period !== 'object') continue;
        const range = period as Record<string, unknown>;
        const from = typeof range.start === 'string' ? range.start : null;
        const to = typeof range.end === 'string' ? range.end : null;
        if (from && to && String(input.start_date) <= to && String(input.end_date) >= from) {
          throw new ValidationError('Leave request overlaps a configured blackout period.');
        }
      }
      const maxOnLeave = Number(restrictions.maxEmployeesOnLeave ?? 0);
      if (Number.isInteger(maxOnLeave) && maxOnLeave > 0) {
        const employee = (
          await client.query(
            'SELECT department_id FROM public.hr_employees WHERE id=$1 AND tenant_id=$2',
            [input.employee_id, tenantId],
          )
        ).rows[0];
        if (employee?.department_id) {
          const concurrent = (
            await client.query(
              `SELECT COUNT(DISTINCT r.employee_id)::int AS employee_count
                 FROM public.hr_leave_requests r
                 JOIN public.hr_employees e ON e.id=r.employee_id AND e.tenant_id=r.tenant_id
                WHERE r.tenant_id=$1 AND e.department_id=$2
                  AND r.status IN ('PENDING','SUBMITTED','APPROVED')
                  AND r.start_date <= $4 AND r.end_date >= $3`,
              [tenantId, employee.department_id, input.start_date, input.end_date],
            )
          ).rows[0];
          if (Number(concurrent?.employee_count ?? 0) >= maxOnLeave) {
            throw new ValidationError('Leave request exceeds the configured concurrent employee limit.');
          }
        }
      }
    }
    const year = Number(startDate.slice(0, 4));
    const bal = (
      await client.query(
        'SELECT opening,accrued,adjusted,used,encashed FROM public.hr_leave_balances WHERE tenant_id=$1 AND employee_id=$2 AND leave_type_id=$3 AND year=$4',
        [tenantId, input.employee_id, input.leave_type_id, year],
      )
    ).rows[0];
    if (bal) {
      const available =
        Number(bal.opening) + Number(bal.accrued) + Number(bal.adjusted) - Number(bal.used) - Number(bal.encashed);
      const insuffMode = String(leaveType?.insufficient_balance_mode ?? 'REJECT').toUpperCase();
      if (insuffMode === 'REJECT' && available < days) {
        throw new ValidationError('Insufficient leave balance.');
      }
      if (insuffMode === 'NEGATIVE') {
        const maxNegative = Number(leaveType?.max_negative_balance ?? 0);
        if (available - days < -maxNegative) {
          throw new ValidationError('Leave request exceeds the configured negative balance limit.');
        }
      }
      if (insuffMode === 'LWP' && available < days && !leaveType?.lwp_leave_type_id) {
        throw new ValidationError('LWP conversion is configured but no LWP leave type is available.');
      }
    }
  }

  async update(c: HrContext, kind: string, id: string, input: Record<string, unknown>): Promise<HrRecord> {
    const meta = this.meta(kind);
    const caseKind = isHrCaseKind(kind) ? kind : null;
    const casePermissions = caseKind ? await this.hrCasePermissions(c, true) : undefined;
    if (caseKind) {
      if (!casePermissions) throw new ForbiddenError('HR case permission denied.');
      if (!hrCaseAssignmentRoles(caseKind, casePermissions, 'update').length) {
        throw new ForbiddenError('An assigned HR case role is required to update this case.');
      }
      if (Object.keys(input).some((field) => HR_CASE_CONTROLLED_FIELDS.has(field))) {
        throw new ValidationError('Case lifecycle and assignment fields require controlled case operations.');
      }
    } else {
      await this.auth(c, meta.resource, 'update', requiresBranchContext(meta.scope));
      if (kind === 'employees' && Object.prototype.hasOwnProperty.call(input, 'manager_employee_id')) {
        throw new ValidationError('Reporting manager changes require the controlled employee transfer operation.');
      }
    }
    if (kind === 'payslips') {
      throw new ValidationError('Payslips require a controlled release or correction operation.');
    }
    if (meta.readOnlyGeneric) {
      const description = kind === 'accessHistory' || kind === 'leaveTransactions' ? 'append-only' : 'read-only';
      throw new ValidationError(`This HR resource is ${description} and cannot be updated.`);
    }
    if (!isUuid(id)) throw new ValidationError('Invalid HR id.');
    const fields = genericHrFields(kind, input, 'update', meta.scope);
    if (!fields.length) throw new ValidationError('No fields supplied.');
    await this.authorizeEmployeeFieldWrite(c, kind, fields);
    const vals: unknown[] = [...fields.map((k) => input[k]), id, c.tenantId];
    const sets = fields.map((k, i) => `${k}=$${i + 1}`).join(',');
    let where = `t.id = $${fields.length + 1} AND t.tenant_id = $${fields.length + 2}`;
    if (requiresBranchContext(meta.scope)) {
      vals.push(c.branchId);
      const predicate = buildHrScopePredicate(meta.scope, `$${vals.length}`);
      if (predicate) where += ` AND ${predicate}`;
    }
    if (meta.softDelete) where += ' AND COALESCE(t.is_deleted, false) = false';
    const updateRecord = async () =>
      withTenantContext(this.pool, this.tenantKey, c.tenantId, async (client) => {
        await validateHrParentReferences(client, c.tenantId, c.branchId, meta, input, id);
        await this.validateActiveGradeAssignment(client, c.tenantId, kind, input.grade);
        const selectParams: unknown[] = [id, c.tenantId];
        let selectWhere = 't.id = $1 AND t.tenant_id = $2';
        if (requiresBranchContext(meta.scope)) {
          selectParams.push(c.branchId);
          const predicate = buildHrScopePredicate(meta.scope, `$${selectParams.length}`);
          if (predicate) selectWhere += ` AND ${predicate}`;
        }
        if (meta.softDelete) selectWhere += ' AND COALESCE(t.is_deleted, false) = false';
        const existing = (
          await client.query(`SELECT t.* FROM public.${meta.table} t WHERE ${selectWhere} FOR UPDATE`, selectParams)
        ).rows[0];
        if (!existing) throw new NotFoundError('HR record not found.');
        if (caseKind && casePermissions) {
          const role = await this.hrCaseAssignmentRoleWithClient(
            client,
            c,
            caseKind,
            id,
            existing.employee_id,
            'update',
            casePermissions,
          );
          if (!role) throw new NotFoundError('HR case not found.');
          const allowedFields = new Set(hrCaseEditableFields(caseKind, role));
          if (fields.some((field) => !allowedFields.has(field))) {
            throw new ForbiddenError('The assigned HR case role cannot update one or more requested fields.');
          }
        }
        if (
          kind === 'jobOpenings' &&
          input.requisition_id !== undefined &&
          String(input.requisition_id) !== String(existing.requisition_id)
        ) {
          if (existing.status !== 'DRAFT') {
            throw new ValidationError('Only a draft job opening can change its requisition.');
          }
          const applications = await client.query(
            'SELECT 1 FROM public.hr_applications WHERE tenant_id=$1 AND job_opening_id=$2 LIMIT 1',
            [c.tenantId, id],
          );
          if (applications.rowCount) {
            throw new ValidationError('A job opening with applications cannot change its requisition.');
          }
        }
        validateHrUpdatePayload(kind, existing, input, id);
        if (kind === 'employeeShifts') {
          const employeeId = String(input.employee_id ?? existing.employee_id);
          const effectiveFrom = String(input.effective_from ?? existing.effective_from);
          const effectiveTo =
            input.effective_to === undefined
              ? existing.effective_to == null
                ? null
                : String(existing.effective_to)
              : input.effective_to == null
                ? null
                : String(input.effective_to);
          await this.assertNoOverlappingShiftAssignment(
            client,
            c.tenantId,
            c.branchId,
            employeeId,
            effectiveFrom,
            effectiveTo,
            id,
          );
        }
        const q = await client.query(
          `UPDATE public.${meta.table} t SET ${sets}${meta.updatedAt ? ',updated_at=NOW()' : ''} WHERE ${where} RETURNING t.*`,
          vals,
        );
        if (!q.rowCount) throw new NotFoundError('HR record not found.');
        if (kind === 'employees') {
          await this.audit.record(
            {
              tenantId: c.tenantId,
              actorUserId: c.userId,
              action: 'hr.employee.updated',
              resourceType: 'hr_employee',
              resourceId: id,
              outcome: 'success',
              metadata: { fieldCategories: this.employeeFieldCategories(fields) },
            },
            { requireTransaction: true },
          );
        }
        if (kind === 'jobOpenings') {
          await this.audit.record(
            {
              tenantId: c.tenantId,
              actorUserId: c.userId,
              action: 'hr.job_opening.updated',
              resourceType: 'hr_job_opening',
              resourceId: id,
              outcome: 'success',
              metadata: { fields: fields.join(',') },
            },
            { requireTransaction: true },
          );
        }
        if (kind === 'candidates') {
          await this.audit.record(
            {
              tenantId: c.tenantId,
              actorUserId: c.userId,
              action: 'hr.candidate.updated',
              resourceType: 'hr_candidate',
              resourceId: id,
              outcome: 'success',
              metadata: { fields: fields.join(',') },
            },
            { requireTransaction: true },
          );
        }
        if (kind === 'applications' && String(existing.status) !== String(q.rows[0].status)) {
          await this.audit.record(
            {
              tenantId: c.tenantId,
              actorUserId: c.userId,
              action: 'hr.application.status_changed',
              resourceType: 'hr_application',
              resourceId: id,
              outcome: 'success',
              metadata: {
                fromStatus: String(existing.status),
                toStatus: String(q.rows[0].status),
              },
            },
            { requireTransaction: true },
          );
        }
        if (kind === 'candidateScreenings') {
          await this.audit.record(
            {
              tenantId: c.tenantId,
              actorUserId: c.userId,
              action: 'hr.candidate_screening.updated',
              resourceType: 'hr_candidate_screening',
              resourceId: id,
              outcome: 'success',
              metadata: { changedFields: fields.join(',') },
            },
            { requireTransaction: true },
          );
        }
        if (HR_ORGANIZATION_RESOURCE_KINDS.has(kind)) {
          await this.audit.record(
            {
              tenantId: c.tenantId,
              actorUserId: c.userId,
              action: `hr.${meta.resource}.updated`,
              resourceType: `hr_${meta.resource}`,
              resourceId: id,
              outcome: 'success',
              metadata: { fields: fields.join(',') },
            },
            { requireTransaction: true },
          );
        }
        if (HR_CASE_RESOURCE_KINDS.has(kind)) {
          await this.audit.record(
            {
              tenantId: c.tenantId,
              actorUserId: c.userId,
              action: `hr.${meta.resource}.updated`,
              resourceType: `hr_${meta.resource}`,
              resourceId: id,
              outcome: 'success',
              metadata: { fields: fields.join(',') },
            },
            { requireTransaction: true },
          );
        }
        return q.rows[0];
      });
    const record =
      kind === 'employees' ||
      kind === 'jobOpenings' ||
      kind === 'candidates' ||
      kind === 'applications' ||
      kind === 'candidateScreenings' ||
      HR_ORGANIZATION_RESOURCE_KINDS.has(kind) ||
      HR_CASE_RESOURCE_KINDS.has(kind)
        ? await this.tx.runInTransaction(updateRecord)
        : await updateRecord();
    return kind === 'employees'
      ? this.filterEmployeeRecord(record, await this.employeeFieldAccess(c))
      : this.toHrRecord(record);
  }

  private async lockedCase(
    client: PoolClient,
    c: HrContext,
    kind: HrCaseKind,
    id: string,
  ): Promise<{ id: string; employee_id: string | null }> {
    const meta = this.meta(kind);
    const params: unknown[] = [id, c.tenantId, c.branchId];
    let where = 't.id=$1 AND t.tenant_id=$2';
    const scope = buildHrScopePredicate(meta.scope, '$3');
    if (scope) where += ` AND ${scope}`;
    if (kind === 'investigations') where += ' AND t.employee_id IS NOT NULL';
    const row = (
      await client.query<{ id: string; employee_id: string | null }>(
        `SELECT t.id,t.employee_id FROM public.${meta.table} t WHERE ${where} FOR UPDATE`,
        params,
      )
    ).rows[0];
    if (!row) throw new NotFoundError('HR case not found.');
    return row;
  }

  private async assertHrCaseManagerNotConflicted(
    client: PoolClient,
    c: HrContext,
    kind: HrCaseKind,
    caseId: string,
    employeeId: string | null,
  ): Promise<void> {
    const result = await client.query<{ denied: boolean }>(
      `SELECT
         EXISTS (
           SELECT 1 FROM public.hr_case_assignments
            WHERE tenant_id=$1 AND case_type=$2 AND case_id=$3 AND user_id=$4
              AND participant_role='CONFLICTED' AND revoked_at IS NULL
              AND (expires_at IS NULL OR expires_at>NOW())
         )
         OR EXISTS (
           SELECT 1 FROM public.hr_employees
            WHERE tenant_id=$1 AND id=$5 AND user_id=$4
         ) AS denied`,
      [c.tenantId, HR_CASE_TYPE_CODES[kind], caseId, c.userId, employeeId],
    );
    if (result.rows[0]?.denied) {
      throw new ForbiddenError('Conflicted or subject users cannot manage this HR case.');
    }
  }

  private async validateHrCaseAssignmentTarget(
    client: PoolClient,
    c: HrContext,
    kind: HrCaseKind,
    caseId: string,
    caseEmployeeId: string | null,
    userId: string,
    role: HrCaseParticipantRole,
  ): Promise<string | null> {
    if (userId === c.userId) throw new ForbiddenError('Users cannot assign a case role to themselves.');
    if (!hrCaseRoleAllowedForKind(kind, role)) {
      throw new ValidationError('The selected case role is not valid for this case type.');
    }
    const rolePermission = hrCaseRolePermissionKey(role);
    if (rolePermission && !(await this.authorization.hasPermission(c.tenantId, userId, rolePermission))) {
      throw new ValidationError('The assigned user does not have the required HR case role permission.');
    }
    const target = (
      await client.query<{
        user_status: string;
        membership_status: string;
        employee_id: string | null;
        employee_status: string | null;
      }>(
        `SELECT u.status AS user_status,tm.status AS membership_status,
                e.id AS employee_id,e.employment_status AS employee_status
           FROM public.users u
           JOIN public.tenant_memberships tm ON tm.tenant_id=u.tenant_id AND tm.identity_id=u.identity_id
           LEFT JOIN public.hr_employees e ON e.tenant_id=u.tenant_id AND e.user_id=u.id AND e.is_deleted=false
          WHERE u.tenant_id=$1 AND u.id=$2 AND u.is_deleted=false
          ORDER BY e.id
          LIMIT 1`,
        [c.tenantId, userId],
      )
    ).rows[0];
    if (!target || target.user_status !== 'active' || target.membership_status !== 'active') {
      throw new ValidationError('Case participants must have active tenant ERP access.');
    }
    const staffRole = ['CASE_MANAGER', 'CASE_OFFICER', 'INVESTIGATOR', 'APPROVER'].includes(role);
    if (staffRole && !target.employee_id) {
      throw new ValidationError('This case role requires an active HR employee profile.');
    }
    if (staffRole && !['ACTIVE', 'PROBATION'].includes(String(target.employee_status))) {
      throw new ValidationError('Exited or inactive employees cannot be assigned to an HR case.');
    }
    if (c.branchId) {
      const branchAccess = await this.authorization.hasBranchAccess(c.tenantId, userId, c.branchId);
      if (!branchAccess) throw new ValidationError('The assigned user is not authorized for this case branch.');
    }
    if (rolePermission && target.employee_id === caseEmployeeId) {
      throw new ValidationError('A case subject cannot be assigned an authorized case role.');
    }
    if (role !== 'CONFLICTED') {
      const conflict = await client.query(
        `SELECT id FROM public.hr_case_assignments
          WHERE tenant_id=$1 AND case_type=$2 AND case_id=$3 AND user_id=$4
            AND participant_role='CONFLICTED' AND revoked_at IS NULL
            AND (expires_at IS NULL OR expires_at>NOW())
          LIMIT 1`,
        [c.tenantId, HR_CASE_TYPE_CODES[kind], caseId, userId],
      );
      if (conflict.rowCount) throw new ValidationError('A conflicted person cannot receive case access.');
    }
    return target.employee_id;
  }

  async listHrCaseAssignments(c: HrContext, kind: string, caseId: string) {
    if (!isHrCaseKind(kind)) throw new ValidationError('Invalid HR case type.');
    if (!isUuid(caseId)) throw new ValidationError('Invalid HR case id.');
    const permissions = await this.hrCasePermissions(c, true);
    if (!permissions.manager) throw new ForbiddenError('HR Case Manager permission is required.');
    return withTenantContext(this.pool, this.tenantKey, c.tenantId, async (client) => {
      const caseRecord = await this.lockedCase(client, c, kind, caseId);
      await this.assertHrCaseManagerNotConflicted(client, c, kind, caseId, caseRecord.employee_id);
      const result = await client.query(
        `SELECT id,user_id,employee_id,participant_role,reason,assigned_by,assigned_at,expires_at,revoked_by,revoked_at
           FROM public.hr_case_assignments
          WHERE tenant_id=$1 AND case_type=$2 AND case_id=$3
          ORDER BY assigned_at,id`,
        [c.tenantId, HR_CASE_TYPE_CODES[kind], caseId],
      );
      await this.audit.record({
        tenantId: c.tenantId,
        actorUserId: c.userId,
        action: 'hr.case.assignment.list.read',
        resourceType: `hr_${HR_CASE_TYPE_CODES[kind].toLowerCase()}`,
        resourceId: caseId,
        outcome: 'success',
        metadata: { assignmentCount: result.rowCount },
      });
      return result.rows;
    });
  }

  async assignHrCaseParticipant(
    c: HrContext,
    kind: string,
    caseId: string,
    input: {
      userId: string;
      participantRole: string;
      reason: string;
      expiresAt?: string | null;
      replaceAssignmentId?: string;
    },
  ) {
    if (!isHrCaseKind(kind)) throw new ValidationError('Invalid HR case type.');
    if (!isUuid(caseId) || !isUuid(input.userId)) throw new ValidationError('Invalid HR case or participant id.');
    if (!(HR_CASE_ROLES as readonly string[]).includes(input.participantRole)) {
      throw new ValidationError('Invalid HR case participant role.');
    }
    const participantRole = input.participantRole as HrCaseParticipantRole;
    const reason = assertNonEmptyText(input.reason, 'Assignment reason');
    if (reason.length > 500) throw new ValidationError('Assignment reason must not exceed 500 characters.');
    if (input.replaceAssignmentId !== undefined && !isUuid(input.replaceAssignmentId)) {
      throw new ValidationError('Invalid assignment id.');
    }
    const expiresAt = input.expiresAt ? new Date(input.expiresAt) : null;
    if (input.expiresAt && (!expiresAt || Number.isNaN(expiresAt.getTime()) || expiresAt <= new Date())) {
      throw new ValidationError('Assignment expiry must be a future timestamp.');
    }
    const permissions = await this.hrCasePermissions(c, true);
    if (!permissions.manager) throw new ForbiddenError('HR Case Manager permission is required.');
    return this.tx.runInTransaction(() =>
      withTenantContext(this.pool, this.tenantKey, c.tenantId, async (client) => {
        const caseRecord = await this.lockedCase(client, c, kind, caseId);
        await this.assertHrCaseManagerNotConflicted(client, c, kind, caseId, caseRecord.employee_id);
        const employeeId = await this.validateHrCaseAssignmentTarget(
          client,
          c,
          kind,
          caseId,
          caseRecord.employee_id,
          input.userId,
          participantRole,
        );
        let replaced: { id: string; user_id: string; participant_role: HrCaseParticipantRole } | undefined;
        if (input.replaceAssignmentId) {
          replaced = (
            await client.query(
              `SELECT id,user_id,participant_role
                 FROM public.hr_case_assignments
                WHERE id=$1 AND tenant_id=$2 AND case_type=$3 AND case_id=$4 AND revoked_at IS NULL
                FOR UPDATE`,
              [input.replaceAssignmentId, c.tenantId, HR_CASE_TYPE_CODES[kind], caseId],
            )
          ).rows[0];
          if (!replaced) throw new NotFoundError('Active HR case assignment not found.');
          if (replaced.participant_role !== participantRole) {
            throw new ValidationError('A reassignment must preserve the participant role.');
          }
          if (replaced.user_id === input.userId) {
            throw new ValidationError('Reassignment must select a different participant.');
          }
          await client.query(
            `UPDATE public.hr_case_assignments
                SET revoked_by=$1,revoked_at=NOW()
              WHERE id=$2 AND tenant_id=$3 AND revoked_at IS NULL`,
            [c.userId, replaced.id, c.tenantId],
          );
        }
        const expiredAssignments = await client.query<{ id: string; user_id: string }>(
          `UPDATE public.hr_case_assignments
              SET revoked_by=$1,revoked_at=NOW()
            WHERE tenant_id=$2 AND case_type=$3 AND case_id=$4 AND user_id=$5
              AND participant_role=$6 AND revoked_at IS NULL AND expires_at<=NOW()
          RETURNING id,user_id`,
          [c.userId, c.tenantId, HR_CASE_TYPE_CODES[kind], caseId, input.userId, participantRole],
        );
        for (const expired of expiredAssignments.rows) {
          await this.audit.record(
            {
              tenantId: c.tenantId,
              actorUserId: c.userId,
              action: 'hr.case.assignment.expired',
              resourceType: `hr_${HR_CASE_TYPE_CODES[kind].toLowerCase()}`,
              resourceId: caseId,
              outcome: 'success',
              metadata: { assignmentId: expired.id, userId: expired.user_id, participantRole },
            },
            { requireTransaction: true },
          );
        }
        const assignment = (
          await client.query(
            `INSERT INTO public.hr_case_assignments
               (id,tenant_id,case_type,case_id,user_id,employee_id,participant_role,reason,assigned_by,expires_at)
             VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
             RETURNING id,user_id,employee_id,participant_role,assigned_at,expires_at`,
            [
              uuidV7(),
              c.tenantId,
              HR_CASE_TYPE_CODES[kind],
              caseId,
              input.userId,
              employeeId,
              participantRole,
              reason,
              c.userId,
              expiresAt,
            ],
          )
        ).rows[0];
        await this.audit.record(
          {
            tenantId: c.tenantId,
            actorUserId: c.userId,
            action: replaced ? 'hr.case.assignment.reassigned' : 'hr.case.assignment.created',
            resourceType: `hr_${HR_CASE_TYPE_CODES[kind].toLowerCase()}`,
            resourceId: caseId,
            outcome: 'success',
            metadata: {
              assignmentId: assignment.id,
              participantRole,
              previousUserId: replaced?.user_id ?? null,
              userId: input.userId,
              reason,
            },
          },
          { requireTransaction: true },
        );
        return assignment;
      }),
    );
  }

  async revokeHrCaseParticipant(c: HrContext, kind: string, caseId: string, assignmentId: string, reason: string) {
    if (!isHrCaseKind(kind)) throw new ValidationError('Invalid HR case type.');
    if (!isUuid(caseId) || !isUuid(assignmentId)) throw new ValidationError('Invalid HR case or assignment id.');
    const normalizedReason = assertNonEmptyText(reason, 'Revocation reason');
    if (normalizedReason.length > 500) throw new ValidationError('Revocation reason must not exceed 500 characters.');
    const permissions = await this.hrCasePermissions(c, true);
    if (!permissions.manager) throw new ForbiddenError('HR Case Manager permission is required.');
    return this.tx.runInTransaction(() =>
      withTenantContext(this.pool, this.tenantKey, c.tenantId, async (client) => {
        const caseRecord = await this.lockedCase(client, c, kind, caseId);
        await this.assertHrCaseManagerNotConflicted(client, c, kind, caseId, caseRecord.employee_id);
        const assignment = (
          await client.query(
            `SELECT id,user_id,participant_role
               FROM public.hr_case_assignments
              WHERE id=$1 AND tenant_id=$2 AND case_type=$3 AND case_id=$4 AND revoked_at IS NULL
              FOR UPDATE`,
            [assignmentId, c.tenantId, HR_CASE_TYPE_CODES[kind], caseId],
          )
        ).rows[0];
        if (!assignment) throw new NotFoundError('Active HR case assignment not found.');
        await client.query(
          `UPDATE public.hr_case_assignments
              SET revoked_by=$1,revoked_at=NOW()
            WHERE id=$2 AND tenant_id=$3 AND revoked_at IS NULL`,
          [c.userId, assignmentId, c.tenantId],
        );
        await this.audit.record(
          {
            tenantId: c.tenantId,
            actorUserId: c.userId,
            action: 'hr.case.assignment.revoked',
            resourceType: `hr_${HR_CASE_TYPE_CODES[kind].toLowerCase()}`,
            resourceId: caseId,
            outcome: 'success',
            metadata: {
              assignmentId,
              userId: assignment.user_id,
              participantRole: assignment.participant_role,
              reason: normalizedReason,
            },
          },
          { requireTransaction: true },
        );
        return { assignmentId, revoked: true };
      }),
    );
  }

  async remove(c: HrContext, kind: string, id: string) {
    const meta = this.meta(kind);
    if (isHrCaseKind(kind)) {
      throw new ValidationError('HR cases cannot be deleted; use the approved case lifecycle.');
    }
    await this.auth(c, meta.resource, 'delete', requiresBranchContext(meta.scope));
    if (kind === 'payslips') {
      throw new ValidationError('Payslips cannot be deleted; use the explicit withdrawal operation.');
    }
    if (meta.readOnlyGeneric) {
      const description = kind === 'accessHistory' || kind === 'leaveTransactions' ? 'append-only' : 'read-only';
      throw new ValidationError(`This HR resource is ${description} and cannot be deleted.`);
    }
    if (!isUuid(id)) throw new ValidationError('Invalid HR id.');
    if (!meta.supportsDelete) {
      throw new ValidationError('This HR resource does not support deletion; use lifecycle/status fields.');
    }
    const removeRecord = () =>
      withTenantContext(this.pool, this.tenantKey, c.tenantId, async (client) => {
        const params: unknown[] = [id, c.tenantId];
        let where = 't.id = $1 AND t.tenant_id = $2';
        if (requiresBranchContext(meta.scope)) {
          params.push(c.branchId);
          const predicate = buildHrScopePredicate(meta.scope, `$${params.length}`);
          if (predicate) where += ` AND ${predicate}`;
        }
        if (meta.softDelete) where += ' AND COALESCE(t.is_deleted, false) = false';
        const sql =
          kind === 'employees'
            ? `UPDATE public.${meta.table} t SET is_deleted=true,deleted_at=NOW(),updated_at=NOW() WHERE ${where} RETURNING t.id`
            : `UPDATE public.${meta.table} t SET status='INACTIVE',updated_at=NOW() WHERE ${where} RETURNING t.id`;
        const q = await client.query(sql, params);
        if (!q.rowCount) throw new NotFoundError('HR record not found.');
        if (kind === 'employees') {
          await this.audit.record(
            {
              tenantId: c.tenantId,
              actorUserId: c.userId,
              action: 'hr.employee.deleted',
              resourceType: 'hr_employee',
              resourceId: id,
              outcome: 'success',
              metadata: { fieldCategories: 'profile' },
            },
            { requireTransaction: true },
          );
        }
        if (HR_ORGANIZATION_RESOURCE_KINDS.has(kind)) {
          await this.audit.record(
            {
              tenantId: c.tenantId,
              actorUserId: c.userId,
              action: `hr.${meta.resource}.deactivated`,
              resourceType: `hr_${meta.resource}`,
              resourceId: id,
              outcome: 'success',
              metadata: { deactivation: 'status=INACTIVE' },
            },
            { requireTransaction: true },
          );
        }
        return q.rows[0];
      });
    return kind === 'employees' || HR_ORGANIZATION_RESOURCE_KINDS.has(kind)
      ? this.tx.runInTransaction(removeRecord)
      : removeRecord();
  }

  async punch(c: HrContext, employeeId: string, direction: 'IN' | 'OUT', punchedAt?: string) {
    await this.auth(c, 'attendance', direction === 'IN' ? 'create' : 'update', true);
    if (!isUuid(employeeId)) throw new ValidationError('Invalid employee id.');
    return withTenantContext(this.pool, this.tenantKey, c.tenantId, async (client) => {
      const employee = await client.query(
        'SELECT id,employment_status FROM public.hr_employees WHERE id=$1 AND tenant_id=$2 AND branch_id=$3 AND is_deleted=false',
        [employeeId, c.tenantId, c.branchId],
      );
      if (!employee.rowCount) throw new NotFoundError('Employee not found in current branch.');
      if (!['ACTIVE', 'PROBATION'].includes(String(employee.rows[0].employment_status))) {
        throw new ValidationError('Attendance punches are only permitted for active or probation employees.');
      }
      const at = punchedAt ? new Date(punchedAt) : new Date();
      if (Number.isNaN(at.getTime())) throw new ValidationError('Invalid timestamp.');
      const duplicate = await client.query(
        'SELECT id FROM public.hr_attendance_punches WHERE tenant_id=$1 AND employee_id=$2 AND direction=$3 AND punched_at=$4 LIMIT 1',
        [c.tenantId, employeeId, direction, at],
      );
      if (duplicate.rowCount) {
        throw new ValidationError('Duplicate attendance punch timestamp.');
      }
      const date = at.toISOString().slice(0, 10);
      const existingAttendance = (
        await client.query(
          'SELECT id,check_in,finalized FROM public.hr_attendance WHERE tenant_id=$1 AND employee_id=$2 AND attendance_date=$3 FOR UPDATE',
          [c.tenantId, employeeId, date],
        )
      ).rows[0];
      if (existingAttendance?.finalized) {
        throw new ValidationError('Finalized attendance records cannot be modified.');
      }
      if (
        direction === 'OUT' &&
        existingAttendance?.check_in &&
        at.getTime() < new Date(existingAttendance.check_in).getTime()
      ) {
        throw new ValidationError('Check-out timestamp cannot precede check-in.');
      }
      await client.query(
        "INSERT INTO public.hr_attendance_punches(id,tenant_id,employee_id,punched_at,direction,source) VALUES($1,$2,$3,$4,$5,'MANUAL')",
        [uuidV7(), c.tenantId, employeeId, at, direction],
      );
      const field = direction === 'IN' ? 'check_in' : 'check_out';
      return (
        await client.query(
          `INSERT INTO public.hr_attendance(id,tenant_id,employee_id,attendance_date,${field},status,source) VALUES($1,$2,$3,$4,$5,'PRESENT','MANUAL') ON CONFLICT(tenant_id,employee_id,attendance_date) DO UPDATE SET ${field}=EXCLUDED.${field},updated_at=NOW() RETURNING *`,
          [uuidV7(), c.tenantId, employeeId, date, at],
        )
      ).rows[0];
    });
  }

  async submitForApproval(c: HrContext, kind: string, id: string, expectedVersion = 1) {
    const meta = this.meta(kind);
    await this.auth(c, meta.resource, 'update', true);
    return this.submitForApprovalAuthorized(c, kind, id, expectedVersion);
  }

  async submitOwnEmployeeRequest(c: HrContext, id: string) {
    await this.authPermission(c, 'ess.employee_request.submit', true);
    if (!isUuid(id)) throw new ValidationError('Invalid employee request id.');
    return this.submitForApprovalAuthorized(c, 'employeeRequests', id, 1, true);
  }

  private async submitForApprovalAuthorized(
    c: HrContext,
    kind: string,
    id: string,
    expectedVersion: number,
    ownEmployeeOnly = false,
  ) {
    const meta = this.meta(kind);
    const workflowType = WORKFLOW_TYPE[kind];
    if (!workflowType) throw new ValidationError('This HR resource has no workflow configured.');
    const workflow = this.workflow;
    if (!workflow) throw new ValidationError('Workflow service is not configured.');
    if (!c.branchId) throw new ValidationError('Branch context is required for HR workflow submission.');
    if (!isUuid(id)) throw new ValidationError('Invalid HR id.');
    if (kind === 'payrollRuns') {
      await this.tx.runInTransaction(async () =>
        withTenantContext(this.pool, this.tenantKey, c.tenantId, async (client) => {
          const run = (
            await client.query('SELECT id FROM public.hr_payroll_runs WHERE id=$1 AND tenant_id=$2 FOR UPDATE', [
              id,
              c.tenantId,
            ])
          ).rows[0];
          if (!run) throw new NotFoundError('Payroll run not found.');
          await this.recordMissingPayrollAttendancePolicy(client, c, id);
        }),
      );
      throw new ValidationError(PAYROLL_ATTENDANCE_POLICY_REQUIRED);
    }
    return this.tx.runInTransaction(async () => {
      const record = await this.loadRecord(c, kind, id);
      let leaveApprovalRequired = false;
      if (ownEmployeeOnly) {
        const linkedEmployeeId = await withTenantContext(this.pool, this.tenantKey, c.tenantId, (client) =>
          this.ownEmployeeId(c, client),
        );
        if (record.employee_id !== linkedEmployeeId) {
          throw new NotFoundError('Employee request not found.');
        }
      }
      if (
        kind === 'payrollRuns' &&
        !['CALCULATED', 'CORRECTION', 'SUBMITTED', 'APPROVED', 'REJECTED'].includes(String(record.status))
      ) {
        throw new ValidationError('Payroll run must be calculated before submitting for approval.');
      }
      if (kind === 'payrollRuns' && record.validation_status !== 'PASSED') {
        throw new ValidationError('Payroll run must pass validation before submitting for approval.');
      }
      if (kind === 'jobOpenings') {
        if (['CLOSED', 'SUSPENDED', 'FILLED', 'CANCELLED'].includes(String(record.status))) {
          throw new ValidationError('Closed, suspended, filled, or cancelled job openings cannot be submitted.');
        }
        const opening = await withTenantContext(this.pool, this.tenantKey, c.tenantId, async (client) => {
          const result = await client.query(
            `SELECT rq.status AS requisition_status
               FROM public.hr_job_openings jo
               JOIN public.hr_recruitment_requisitions rq
                 ON rq.id=jo.requisition_id AND rq.tenant_id=jo.tenant_id
              WHERE jo.id=$1 AND jo.tenant_id=$2
                AND (rq.branch_id=$3 OR (rq.branch_id IS NULL AND (rq.department_id IS NULL OR EXISTS (
                  SELECT 1 FROM public.hr_departments d
                   WHERE d.id=rq.department_id AND d.tenant_id=rq.tenant_id
                     AND (d.branch_id IS NULL OR d.branch_id=$3)
                ))))
              FOR UPDATE OF jo,rq`,
            [id, c.tenantId, c.branchId],
          );
          return result.rows[0];
        });
        if (!opening) throw new NotFoundError('Job opening not found in current branch.');
        if (opening.requisition_status !== 'APPROVED') {
          throw new ValidationError('The recruitment requisition must be approved before opening approval.');
        }
      }
      if (kind === 'leaveRequests') {
        const policy = await withTenantContext(this.pool, this.tenantKey, c.tenantId, async (client) => {
          const row = (
            await client.query(
              `SELECT approval_required,auto_approve
                 FROM public.hr_leave_policies
                WHERE tenant_id=$1 AND leave_type_id=$2 AND status='ACTIVE'
                ORDER BY effective_from DESC NULLS LAST, created_at DESC LIMIT 1`,
              [c.tenantId, record.leave_type_id],
            )
          ).rows[0];
          return row as { approval_required: boolean; auto_approve: boolean } | undefined;
        });
        leaveApprovalRequired = policy?.approval_required === true;
        if (policy?.auto_approve || policy?.approval_required === false) {
          await this.applyWorkflowDecision(c, 'HR_LEAVE_REQUEST', id, 'APPROVED', expectedVersion);
          return {
            record: await this.loadRecord(c, kind, id),
            result: { status: 'APPROVED' },
          };
        }
      }
      const instances = await workflow.listInstances(c as any, workflowType, id);
      const activeInstance = instances.find(
        (instance): instance is { status: 'RUNNING' } =>
          typeof instance === 'object' && instance !== null && 'status' in instance && instance.status === 'RUNNING',
      );
      if (record.status === 'APPROVED' || record.status === 'REJECTED') {
        return { record, result: { status: record.status } };
      }
      if (activeInstance) {
        const updated = await withTenantContext(this.pool, this.tenantKey, c.tenantId, (client) =>
          client.query(
            `UPDATE public.${meta.table} SET status='SUBMITTED' WHERE id=$1 AND tenant_id=$2 AND status NOT IN ('APPROVED','REJECTED') RETURNING *`,
            [id, c.tenantId],
          ),
        );
        const current = updated.rows[0] ?? (await this.loadRecord(c, kind, id));
        if (current.status === 'APPROVED' || current.status === 'REJECTED') {
          return { record: current, result: { status: current.status } };
        }
        if (current.status !== 'SUBMITTED') {
          throw new ValidationError('HR record could not be reconciled with its active workflow instance.');
        }
        return { record: current, result: { status: activeInstance.status } };
      }
      if (record.status === 'SUBMITTED') {
        throw new ValidationError('Submitted HR record has no active workflow instance.');
      }
      const operationKey = `hr:${workflowType}:${id}:submission:${instances.length + 1}`;
      const result = await workflow.onDocumentSubmitted(
        c as any,
        workflowType,
        id,
        expectedVersion,
        operationKey,
        kind === 'requisitions' || kind === 'jobOpenings' || (kind === 'leaveRequests' && leaveApprovalRequired)
          ? { requireActiveDefinition: true }
          : undefined,
      );
      if (result.status !== 'APPROVED') {
        await withTenantContext(this.pool, this.tenantKey, c.tenantId, (client) =>
          client.query(`UPDATE public.${meta.table} SET status=$1 WHERE id=$2 AND tenant_id=$3`, [
            'SUBMITTED',
            id,
            c.tenantId,
          ]),
        );
      }
      return { record, result };
    });
  }

  async applyWorkflowDecision(
    c: HrContext,
    documentType: string,
    documentId: string,
    status: 'APPROVED' | 'REJECTED' | 'CORRECTION',
    expectedVersion = INITIAL_PAYSLIP_DOCUMENT_VERSION,
  ) {
    if (!isUuid(documentId)) throw new ValidationError('Invalid HR document id.');
    await this.authWorkflowCallback(c);
    const finalStatus = status === 'APPROVED' ? 'APPROVED' : status === 'REJECTED' ? 'REJECTED' : 'CORRECTION';

    if (documentType === HR_PAYSLIP_RELEASE_WORKFLOW) {
      return this.validatePayslipReleaseWorkflowDecision(c, documentId, expectedVersion);
    }

    if (documentType === 'HR_ATTENDANCE_CORRECTION') {
      const regularization = await withTenantContext(this.pool, this.tenantKey, c.tenantId, async (client) => {
        const current = (
          await client.query(
            `SELECT r.* FROM public.hr_attendance_regularizations r
               JOIN public.hr_employees e ON e.id = r.employee_id AND e.tenant_id = r.tenant_id
              WHERE r.id = $1 AND r.tenant_id = $2 AND e.branch_id = $3
              FOR UPDATE OF r, e`,
            [documentId, c.tenantId, c.branchId],
          )
        ).rows[0];
        if (!current) return null;
        if (current.status === finalStatus) return current;
        if (['APPROVED', 'REJECTED'].includes(current.status)) {
          throw new ValidationError('Attendance regularization already has a different final workflow decision.');
        }
        const r = (
          await client.query(
            'UPDATE public.hr_attendance_regularizations SET status=$1,approved_by=$2,approved_at=NOW() WHERE id=$3 AND tenant_id=$4 AND status=$5 RETURNING *',
            [finalStatus, c.userId, documentId, c.tenantId, current.status],
          )
        ).rows[0];
        if (!r) throw new ValidationError('Attendance regularization changed while applying its workflow decision.');
        if (finalStatus === 'APPROVED') {
          if (r.attendance_id) {
            await client.query(
              `UPDATE public.hr_attendance
                  SET check_in = COALESCE($1, check_in),
                      check_out = COALESCE($2, check_out),
                      status = CASE WHEN COALESCE($1, check_in) IS NULL THEN status ELSE 'PRESENT' END,
                      updated_at = NOW()
                WHERE id = $3 AND tenant_id = $4`,
              [r.requested_check_in, r.requested_check_out, r.attendance_id, c.tenantId],
            );
          } else if (r.requested_date) {
            await client.query(
              `INSERT INTO public.hr_attendance(id,tenant_id,employee_id,attendance_date,check_in,check_out,status,source)
               VALUES($1,$2,$3,$4,$5,$6,'PRESENT','REGULARIZATION')
               ON CONFLICT(tenant_id,employee_id,attendance_date)
               DO UPDATE SET check_in = COALESCE(EXCLUDED.check_in, public.hr_attendance.check_in),
                             check_out = COALESCE(EXCLUDED.check_out, public.hr_attendance.check_out),
                             status = 'PRESENT',
                             source = 'REGULARIZATION',
                             updated_at = NOW()`,
              [uuidV7(), c.tenantId, r.employee_id, r.requested_date, r.requested_check_in, r.requested_check_out],
            );
          }
        }
        return r;
      });
      if (regularization) return regularization;
    }

    const mapping: Record<string, string> = {
      HR_LEAVE_REQUEST: 'leaveRequests',
      HR_RECRUITMENT_REQUISITION: 'requisitions',
      HR_JOB_OPENING: 'jobOpenings',
      HR_PAYROLL_RUN: 'payrollRuns',
      HR_ATTENDANCE_CORRECTION: 'attendanceCorrections',
      HR_EMPLOYEE_REQUEST: 'employeeRequests',
      HR_PAYROLL_REIMBURSEMENT: 'payrollReimbursements',
      HR_PAYROLL_LOAN: 'payrollLoans',
    };
    const kind = mapping[documentType];
    if (!kind) throw new ValidationError('Unsupported HR workflow document.');
    const table = HR_RESOURCE_REGISTRY[kind].table;
    if (documentType === 'HR_PAYROLL_RUN' && finalStatus === 'APPROVED') {
      const current = await this.tx.runInTransaction(async () =>
        withTenantContext(this.pool, this.tenantKey, c.tenantId, async (client) => {
          const run = (
            await client.query('SELECT * FROM public.hr_payroll_runs WHERE id=$1 AND tenant_id=$2 FOR UPDATE', [
              documentId,
              c.tenantId,
            ])
          ).rows[0];
          if (!run) throw new NotFoundError('HR workflow record not found.');
          if (run.status === 'APPROVED') return run;
          if (['APPROVED', 'REJECTED'].includes(run.status)) {
            throw new ValidationError('HR record already has a different final workflow decision.');
          }
          await this.recordMissingPayrollAttendancePolicy(client, c, documentId);
          return null;
        }),
      );
      if (current) return current;
      throw new ValidationError(PAYROLL_ATTENDANCE_POLICY_REQUIRED);
    }

    return withTenantContext(this.pool, this.tenantKey, c.tenantId, async (client) => {
      const locked =
        documentType === 'HR_PAYROLL_RUN'
          ? await client.query(`SELECT * FROM public.${table} WHERE id = $1 AND tenant_id = $2 FOR UPDATE`, [
              documentId,
              c.tenantId,
            ])
          : documentType === 'HR_RECRUITMENT_REQUISITION'
            ? await client.query(
                `SELECT rq.* FROM public.hr_recruitment_requisitions rq
                   LEFT JOIN public.hr_departments d ON d.id = rq.department_id AND d.tenant_id = rq.tenant_id
                  WHERE rq.id = $1 AND rq.tenant_id = $2
                    AND (rq.branch_id = $3 OR (rq.branch_id IS NULL AND (d.id IS NULL OR d.branch_id IS NULL OR d.branch_id = $3)))
                  FOR UPDATE OF rq`,
                [documentId, c.tenantId, c.branchId],
              )
            : documentType === 'HR_JOB_OPENING'
              ? await client.query(
                  `SELECT jo.*,rq.status AS requisition_status
                     FROM public.hr_job_openings jo
                     JOIN public.hr_recruitment_requisitions rq
                       ON rq.id=jo.requisition_id AND rq.tenant_id=jo.tenant_id
                     LEFT JOIN public.hr_departments d ON d.id=rq.department_id AND d.tenant_id=rq.tenant_id
                    WHERE jo.id=$1 AND jo.tenant_id=$2
                      AND (rq.branch_id=$3 OR (rq.branch_id IS NULL AND (d.id IS NULL OR d.branch_id IS NULL OR d.branch_id=$3)))
                    FOR UPDATE OF jo,rq`,
                  [documentId, c.tenantId, c.branchId],
                )
              : await client.query(
                  `SELECT t.* FROM public.${table} t
                   JOIN public.hr_employees e ON e.id = t.employee_id AND e.tenant_id = t.tenant_id
                  WHERE t.id = $1 AND t.tenant_id = $2 AND e.branch_id = $3
                  FOR UPDATE OF t, e`,
                  [documentId, c.tenantId, c.branchId],
                );

      const current = locked.rows[0];
      if (!current) throw new NotFoundError('HR workflow record not found.');
      if (documentType === 'HR_PAYROLL_RUN' && finalStatus === 'APPROVED' && current.validation_status !== 'PASSED') {
        throw new ValidationError('Payroll run must pass validation before approval.');
      }
      if (
        documentType === 'HR_JOB_OPENING' &&
        finalStatus === 'APPROVED' &&
        current.requisition_status !== 'APPROVED'
      ) {
        throw new ValidationError('The recruitment requisition must be approved before opening approval.');
      }
      if (current.status === finalStatus) return current;
      if (['APPROVED', 'REJECTED'].includes(current.status)) {
        throw new ValidationError('HR record already has a different final workflow decision.');
      }

      let sql = `UPDATE public.${table} SET status=$1 WHERE id=$2 AND tenant_id=$3 AND status=$4 RETURNING *`;
      let params: unknown[] = [finalStatus, documentId, c.tenantId, current.status];
      if (
        documentType === 'HR_LEAVE_REQUEST' ||
        documentType === 'HR_ATTENDANCE_CORRECTION' ||
        documentType === 'HR_RECRUITMENT_REQUISITION' ||
        documentType === 'HR_PAYROLL_LOAN' ||
        documentType === 'HR_PAYROLL_RUN'
      ) {
        if (finalStatus === 'APPROVED') {
          sql = `UPDATE public.${table} SET status=$1,approved_by=$2,approved_at=NOW() WHERE id=$3 AND tenant_id=$4 AND status=$5 RETURNING *`;
          params = [finalStatus, c.userId, documentId, c.tenantId, current.status];
        }
      } else if (documentType === 'HR_EMPLOYEE_REQUEST' && (finalStatus === 'APPROVED' || finalStatus === 'REJECTED')) {
        sql = `UPDATE public.${table} SET status=$1,resolved_at=NOW() WHERE id=$2 AND tenant_id=$3 AND status=$4 RETURNING *`;
        params = [finalStatus, documentId, c.tenantId, current.status];
      }

      const q = await client.query(sql, params);
      if (!q.rowCount) throw new ValidationError('HR record changed while applying its workflow decision.');

      if (documentType === 'HR_LEAVE_REQUEST' && finalStatus === 'APPROVED') {
        await this.consumeLeaveWithClient(client, c, documentId);
      } else if (documentType === 'HR_ATTENDANCE_CORRECTION' && finalStatus === 'APPROVED') {
        const updatedCorrection = q.rows[0];
        await client.query(
          `INSERT INTO public.hr_attendance(id,tenant_id,employee_id,attendance_date,check_in,check_out,status,source)
           VALUES($1,$2,$3,$4,$5,$6,'PRESENT','CORRECTION')
           ON CONFLICT(tenant_id,employee_id,attendance_date)
           DO UPDATE SET check_in = COALESCE(EXCLUDED.check_in, public.hr_attendance.check_in),
                         check_out = COALESCE(EXCLUDED.check_out, public.hr_attendance.check_out),
                         status = 'PRESENT',
                         source = 'CORRECTION',
                         updated_at = NOW()`,
          [
            uuidV7(),
            c.tenantId,
            updatedCorrection.employee_id,
            updatedCorrection.attendance_date,
            updatedCorrection.requested_check_in,
            updatedCorrection.requested_check_out,
          ],
        );
      }
      return q.rows[0];
    });
  }

  private async consumeMixedLeaveSegmentsWithClient(
    client: PoolClient,
    c: HrContext,
    req: Record<string, unknown>,
  ): Promise<void> {
    const segments = (
      await client.query(
        `SELECT * FROM public.hr_leave_request_segments
          WHERE tenant_id=$1 AND leave_request_id=$2
          ORDER BY ordinal FOR UPDATE`,
        [c.tenantId, String(req.id ?? '')],
      )
    ).rows;
    if (segments.length === 0) throw new ValidationError('Mixed leave request has no segment allocations.');

    for (const segment of segments) {
      if (String(segment.status) === 'CONSUMED') continue;
      if (String(segment.status) === 'RESTORED') continue;
      if (String(segment.status) !== 'PENDING') {
        throw new ValidationError('Mixed leave segment has an invalid consumption state.');
      }
      const segmentDate =
        segment.segment_date instanceof Date
          ? segment.segment_date.toISOString().slice(0, 10)
          : String(segment.segment_date).slice(0, 10);
      const year = new Date(`${segmentDate}T00:00:00Z`).getUTCFullYear();
      const balance = (
        await client.query(
          'SELECT * FROM public.hr_leave_balances WHERE tenant_id=$1 AND employee_id=$2 AND leave_type_id=$3 AND year=$4 FOR UPDATE',
          [c.tenantId, segment.employee_id, segment.leave_type_id, year],
        )
      ).rows[0];
      if (!balance) throw new ValidationError('Leave balance is not initialized for a mixed segment.');
      const leaveType = (
        await client.query(
          'SELECT insufficient_balance_mode,max_negative_balance,lwp_leave_type_id FROM public.hr_leave_types WHERE tenant_id=$1 AND id=$2',
          [c.tenantId, segment.leave_type_id],
        )
      ).rows[0];
      const requestedDays = Number(segment.duration_days);
      const available =
        Number(balance.opening) + Number(balance.accrued) + Number(balance.adjusted) -
        Number(balance.used) - Number(balance.encashed);
      const insufficientMode = String(leaveType?.insufficient_balance_mode ?? 'REJECT').toUpperCase();

      if (available >= requestedDays) {
        await client.query(
          'UPDATE public.hr_leave_balances SET used=used+$1,paid_used=paid_used+$1 WHERE id=$2',
          [requestedDays, balance.id],
        );
        await client.query(
          `INSERT INTO public.hr_leave_transactions
            (id,tenant_id,employee_id,leave_type_id,year,transaction_type,amount,reference_id,balance_category,created_by)
           VALUES($1,$2,$3,$4,$5,'USAGE',$6,$7,'PAID',$8)`,
          [uuidV7(),c.tenantId,segment.employee_id,segment.leave_type_id,year,requestedDays,segment.id,c.userId],
        );
      } else if (insufficientMode === 'NEGATIVE') {
        const paidDays = Math.max(0, available);
        const negativeDays = requestedDays - paidDays;
        const existingNegative = Number(balance.negative_balance ?? 0);
        const maxNegative = Number(leaveType?.max_negative_balance ?? 0);
        if (existingNegative + negativeDays > maxNegative) {
          throw new ValidationError('Negative leave balance exceeds the configured limit for a mixed segment.');
        }
        await client.query(
          `UPDATE public.hr_leave_balances
              SET used=used+$1,paid_used=paid_used+$2,negative_balance=negative_balance+$3
            WHERE id=$4`,
          [requestedDays, paidDays, negativeDays, balance.id],
        );
        if (paidDays > 0) {
          await client.query(
            `INSERT INTO public.hr_leave_transactions
              (id,tenant_id,employee_id,leave_type_id,year,transaction_type,amount,reference_id,balance_category,created_by)
             VALUES($1,$2,$3,$4,$5,'USAGE',$6,$7,'PAID',$8)`,
            [uuidV7(),c.tenantId,segment.employee_id,segment.leave_type_id,year,paidDays,segment.id,c.userId],
          );
        }
        await client.query(
          `INSERT INTO public.hr_leave_transactions
            (id,tenant_id,employee_id,leave_type_id,year,transaction_type,amount,reference_id,balance_category,created_by)
           VALUES($1,$2,$3,$4,$5,'USAGE',$6,$7,'NEGATIVE',$8)`,
          [uuidV7(),c.tenantId,segment.employee_id,segment.leave_type_id,year,negativeDays,segment.id,c.userId],
        );
      } else if (insufficientMode === 'LWP' && leaveType?.lwp_leave_type_id) {
        const paidDays = Math.max(0, available);
        const unpaidDays = requestedDays - paidDays;
        await client.query(
          `UPDATE public.hr_leave_balances
              SET used=used+$1,paid_used=paid_used+$2,unpaid_used=unpaid_used+$3
            WHERE id=$4`,
          [requestedDays, paidDays, unpaidDays, balance.id],
        );
        if (paidDays > 0) {
          await client.query(
            `INSERT INTO public.hr_leave_transactions
              (id,tenant_id,employee_id,leave_type_id,year,transaction_type,amount,reference_id,balance_category,created_by)
             VALUES($1,$2,$3,$4,$5,'USAGE',$6,$7,'PAID',$8)`,
            [uuidV7(),c.tenantId,segment.employee_id,segment.leave_type_id,year,paidDays,segment.id,c.userId],
          );
        }
        await client.query(
          `INSERT INTO public.hr_leave_transactions
            (id,tenant_id,employee_id,leave_type_id,year,transaction_type,amount,reference_id,balance_category,created_by)
           VALUES($1,$2,$3,$4,$5,'USAGE',$6,$7,'UNPAID',$8)`,
          [uuidV7(),c.tenantId,segment.employee_id,leaveType.lwp_leave_type_id,year,unpaidDays,segment.id,c.userId],
        );
      } else {
        throw new ValidationError('Insufficient leave balance for a mixed leave segment.');
      }
      await client.query(
        `UPDATE public.hr_leave_request_segments
           SET status='CONSUMED',updated_at=NOW()
         WHERE id=$1 AND tenant_id=$2 AND status='PENDING'`,
        [segment.id, c.tenantId],
      );
    }
  }

  private async consumeLeaveWithClient(client: PoolClient, c: HrContext, id: string) {
    const req = (
      await client.query(
        'SELECT id,employee_id,leave_type_id,days,is_mixed,EXTRACT(YEAR FROM start_date)::int AS leave_year FROM public.hr_leave_requests WHERE id=$1 AND tenant_id=$2 FOR UPDATE',
        [id, c.tenantId],
      )
    ).rows[0];
    if (!req) throw new NotFoundError('Leave request not found.');
    if (req.is_mixed) {
      await this.consumeMixedLeaveSegmentsWithClient(client, c, req);
      return;
    }
    const policy = (
      await client.query(
        `SELECT allow_cancellation_pending,allow_cancellation_approved,cancellation_deadline_days
           FROM public.hr_leave_policies
          WHERE tenant_id=$1 AND leave_type_id=$2 AND status='ACTIVE'
          ORDER BY effective_from DESC NULLS LAST,created_at DESC LIMIT 1`,
        [c.tenantId, req.leave_type_id],
      )
    ).rows[0];
    if (
      ['PENDING', 'SUBMITTED'].includes(String(req.status)) &&
      policy?.allow_cancellation_pending === false
    ) {
      throw new ValidationError('Pending leave cancellation is disabled by policy.');
    }
    if (String(req.status) === 'APPROVED') {
      if (policy?.allow_cancellation_approved !== true) {
        throw new ValidationError('Approved leave cancellation is disabled by policy.');
      }
      const deadlineDays = Number(policy.cancellation_deadline_days ?? 0);
      if (deadlineDays > 0) {
        const start = new Date(`${String(req.start_date).slice(0, 10)}T00:00:00Z`);
        const deadline = start.getTime() - deadlineDays * 86400000;
        if (Date.now() > deadline) {
          throw new ValidationError('Leave cancellation deadline has passed.');
        }
      }
    }
    const balance = (
      await client.query(
        'SELECT * FROM public.hr_leave_balances WHERE tenant_id=$1 AND employee_id=$2 AND leave_type_id=$3 AND year=$4 FOR UPDATE',
        [c.tenantId, req.employee_id, req.leave_type_id, req.leave_year],
      )
    ).rows[0];
    if (!balance) throw new ValidationError('Leave balance is not initialized.');
    const leaveType = (
      await client.query(
        `SELECT insufficient_balance_mode,max_negative_balance,lwp_leave_type_id
           FROM public.hr_leave_types
          WHERE tenant_id=$1 AND id=$2`,
        [c.tenantId, req.leave_type_id],
      )
    ).rows[0];
    const insufficientMode =
      String(leaveType?.insufficient_balance_mode ?? 'REJECT').toUpperCase();
    const available =
      Number(balance.opening) +
      Number(balance.accrued) +
      Number(balance.adjusted) -
      Number(balance.used) -
      Number(balance.encashed);
    const requestedDays = Number(req.days);
    if (available >= requestedDays) {
      await client.query(
        'UPDATE public.hr_leave_balances SET used=used+$1,paid_used=paid_used+$1 WHERE id=$2',
        [requestedDays, balance.id],
      );
      await client.query(
        `INSERT INTO public.hr_leave_transactions
          (id,tenant_id,employee_id,leave_type_id,year,transaction_type,amount,reference_id,balance_category,created_by)
         VALUES($1,$2,$3,$4,$5,'USAGE',$6,$7,'PAID',$8)`,
        [uuidV7(), c.tenantId, req.employee_id, req.leave_type_id, req.leave_year, requestedDays, id, c.userId],
      );
      return;
    }
    if (insufficientMode === 'NEGATIVE') {
      const paidDays = Math.max(0, available);
      const negativeDays = requestedDays - paidDays;
      const maxNegative = Number(leaveType?.max_negative_balance ?? 0);
      const existingNegative = Number(balance.negative_balance ?? 0);
      if (negativeDays <= 0 || existingNegative + negativeDays > maxNegative) {
        throw new ValidationError('Negative leave balance exceeds the configured limit.');
      }
      await client.query(
        `UPDATE public.hr_leave_balances
            SET used=used+$1,
                paid_used=paid_used+$2,
                negative_balance=negative_balance+$3
          WHERE id=$4`,
        [requestedDays, paidDays, negativeDays, balance.id],
      );
      if (paidDays > 0) {
        await client.query(
          `INSERT INTO public.hr_leave_transactions
            (id,tenant_id,employee_id,leave_type_id,year,transaction_type,amount,reference_id,balance_category,created_by)
           VALUES($1,$2,$3,$4,$5,'USAGE',$6,$7,'PAID',$8)`,
          [uuidV7(), c.tenantId, req.employee_id, req.leave_type_id, req.leave_year, paidDays, id, c.userId],
        );
      }
      await client.query(
        `INSERT INTO public.hr_leave_transactions
          (id,tenant_id,employee_id,leave_type_id,year,transaction_type,amount,reference_id,balance_category,created_by)
         VALUES($1,$2,$3,$4,$5,'USAGE',$6,$7,'NEGATIVE',$8)`,
        [uuidV7(), c.tenantId, req.employee_id, req.leave_type_id, req.leave_year, negativeDays, id, c.userId],
      );
      return;
    }
    if (insufficientMode === 'LWP' && leaveType?.lwp_leave_type_id) {
      const paidDays = Math.max(0, available);
      const unpaidDays = requestedDays - paidDays;
      await client.query(
        `UPDATE public.hr_leave_balances
            SET used=used+$1,
                paid_used=paid_used+$2,
                unpaid_used=unpaid_used+$3
          WHERE id=$4`,
        [requestedDays, paidDays, unpaidDays, balance.id],
      );
      if (paidDays > 0) {
        await client.query(
          `INSERT INTO public.hr_leave_transactions
            (id,tenant_id,employee_id,leave_type_id,year,transaction_type,amount,reference_id,balance_category,created_by)
           VALUES($1,$2,$3,$4,$5,'USAGE',$6,$7,'PAID',$8)`,
          [uuidV7(), c.tenantId, req.employee_id, req.leave_type_id, req.leave_year, paidDays, id, c.userId],
        );
      }
      await client.query(
        `INSERT INTO public.hr_leave_transactions
          (id,tenant_id,employee_id,leave_type_id,year,transaction_type,amount,reference_id,balance_category,created_by)
         VALUES($1,$2,$3,$4,$5,'USAGE',$6,$7,'UNPAID',$8)`,
        [uuidV7(), c.tenantId, req.employee_id, leaveType.lwp_leave_type_id, req.leave_year, unpaidDays, id, c.userId],
      );
      return;
    }
    throw new ValidationError('Insufficient leave balance.');
  }

  async listLeaveStandardCatalog(c: HrContext) {
    await this.auth(c, 'leave_type', 'read', false);
    return withTenantContext(this.pool, this.tenantKey, c.tenantId, async (client) => {
      const result = await client.query(
        `SELECT code,name,category,paid,default_entitlement,default_accrual_method,status
           FROM public.hr_leave_standard_catalog
          WHERE status='ACTIVE'
          ORDER BY name`,
      );
      return result.rows;
    });
  }

  async setLeaveEntitlementOverride(
    c: HrContext,
    employeeId: string,
    leaveTypeId: string,
    entitlementDays: number,
    effectiveFrom: string,
    effectiveTo: string | undefined,
    reason: string,
  ) {
    await this.auth(c, 'leave_balance', 'create', true);
    if (!isUuid(employeeId) || !isUuid(leaveTypeId)) {
      throw new ValidationError('Valid employee and leave type are required.');
    }
    if (!Number.isFinite(entitlementDays) || entitlementDays < 0) {
      throw new ValidationError('Entitlement days must be a non-negative finite number.');
    }
    const from = assertIsoDate(effectiveFrom, 'Entitlement effective from');
    const to = effectiveTo ? assertIsoDate(effectiveTo, 'Entitlement effective to') : null;
    assertDateOrder(from, to, 'Leave entitlement effective dates');
    const normalizedReason = assertNonEmptyText(reason, 'Entitlement reason');
    return this.tx.runInTransaction(() =>
      withTenantContext(this.pool, this.tenantKey, c.tenantId, async (client) => {
        const employee = await client.query(
          'SELECT id FROM public.hr_employees WHERE id=$1 AND tenant_id=$2 AND branch_id=$3 AND is_deleted=false',
          [employeeId, c.tenantId, c.branchId],
        );
        if (!employee.rowCount) throw new NotFoundError('Employee not found in current branch.');
        const leaveType = await client.query(
          "SELECT id FROM public.hr_leave_types WHERE id=$1 AND tenant_id=$2 AND status='ACTIVE'",
          [leaveTypeId, c.tenantId],
        );
        if (!leaveType.rowCount) throw new NotFoundError('Leave type not found.');
        const row = (
          await client.query(
            `INSERT INTO public.hr_leave_entitlement_overrides
              (id,tenant_id,employee_id,leave_type_id,entitlement_days,effective_from,effective_to,reason,status,created_by)
             VALUES($1,$2,$3,$4,$5,$6,$7,$8,'ACTIVE',$9)
             ON CONFLICT (tenant_id,employee_id,leave_type_id,effective_from)
             WHERE status='ACTIVE'
             DO UPDATE SET entitlement_days=EXCLUDED.entitlement_days,
                           effective_to=EXCLUDED.effective_to,
                           reason=EXCLUDED.reason,
                           updated_at=NOW()
             RETURNING *`,
            [uuidV7(), c.tenantId, employeeId, leaveTypeId, entitlementDays, from, to, normalizedReason, c.userId],
          )
        ).rows[0];
        await this.audit.record(
          {
            tenantId: c.tenantId,
            actorUserId: c.userId,
            action: 'hr.leave_entitlement.override_set',
            resourceType: 'hr_leave_entitlement_override',
            resourceId: row.id,
            outcome: 'success',
            metadata: { employeeId, leaveTypeId, effectiveFrom: from },
          },
          { requireTransaction: true },
        );
        return row;
      }),
    );
  }

  async initializeLeaveBalances(c: HrContext, employeeId: string, year: number) {
    await this.auth(c, 'leave_balance', 'create', true);
    if (!isUuid(employeeId) || !Number.isInteger(year) || year < 2000 || year > 2200) {
      throw new ValidationError('Valid employee and year are required.');
    }
    return withTenantContext(this.pool, this.tenantKey, c.tenantId, async (client) => {
      const employee = await client.query(
        'SELECT id,joining_date,exit_date FROM public.hr_employees WHERE id=$1 AND tenant_id=$2 AND branch_id=$3 AND is_deleted=false',
        [employeeId, c.tenantId, c.branchId],
      );
      if (!employee.rowCount) throw new NotFoundError('Employee not found in current branch.');
      const employeeRow = employee.rows[0] as { id: string; joining_date: unknown; exit_date: unknown };
      const types = (
        await client.query(
          `SELECT id,annual_entitlement,accrual_method,entitlement_method,
                  periodic_accrual_days,leave_year_start_month,leave_year_start_day,
                  pro_rata_joining_method,pro_rata_leaving_method,pro_rata_rounding
             FROM public.hr_leave_types
            WHERE tenant_id=$1 AND status='ACTIVE'`,
          [c.tenantId],
        )
      ).rows;
      const result = [];
      for (const type of types) {
        const existing = (
          await client.query(
            'SELECT id FROM public.hr_leave_balances WHERE tenant_id=$1 AND employee_id=$2 AND leave_type_id=$3 AND year=$4',
            [c.tenantId, employeeId, type.id, year],
          )
        ).rows[0];
        if (existing) {
          result.push(existing);
          continue;
        }
        const override = (
          await client.query(
            `SELECT entitlement_days
               FROM public.hr_leave_entitlement_overrides
              WHERE tenant_id=$1 AND employee_id=$2 AND leave_type_id=$3
                AND status='ACTIVE'
                AND effective_from <= $4
                AND (effective_to IS NULL OR effective_to >= $5)
              ORDER BY effective_from DESC LIMIT 1`,
            [
              c.tenantId,
              employeeId,
              type.id,
              `${year}-${String(type.leave_year_start_month ?? 1).padStart(2, '0')}-${String(type.leave_year_start_day ?? 1).padStart(2, '0')}`,
              `${year}-12-31`,
            ],
          )
        ).rows[0];
        const accrued = deriveLeaveEntitlement({
          year,
          entitlementMethod: type.entitlement_method,
          annualEntitlement: type.annual_entitlement,
          periodicAccrualDays: type.periodic_accrual_days,
          employeeOverride: override?.entitlement_days,
          joiningDate: employeeRow.joining_date,
          leavingDate: employeeRow.exit_date,
          leaveYearStartMonth: type.leave_year_start_month,
          leaveYearStartDay: type.leave_year_start_day,
          joiningProrataMethod: type.pro_rata_joining_method,
          leavingProrataMethod: type.pro_rata_leaving_method,
          rounding: type.pro_rata_rounding,
        });
        const row = (
          await client.query(
            'INSERT INTO public.hr_leave_balances(id,tenant_id,employee_id,leave_type_id,year,opening,accrued,used,encashed,adjusted) VALUES($1,$2,$3,$4,$5,0,$6,0,0,0) RETURNING *',
            [uuidV7(), c.tenantId, employeeId, type.id, year, accrued],
          )
        ).rows[0];
        if (accrued > 0) {
          await client.query(
            "INSERT INTO public.hr_leave_transactions(id,tenant_id,employee_id,leave_type_id,year,transaction_type,amount,created_by) VALUES($1,$2,$3,$4,$5,'ACCRUAL',$6,$7)",
            [uuidV7(), c.tenantId, employeeId, type.id, year, accrued, c.userId],
          );
        }
        result.push(row);
      }
      return result;
    });
  }

  private async recordMissingPayrollAttendancePolicy(client: PoolClient, c: HrContext, runId: string) {
    await client.query(
      `INSERT INTO public.hr_payroll_validation_results(id,tenant_id,payroll_run_id,severity,code,message)
       SELECT $1,$2,$3,'ERROR','ATTENDANCE_POLICY_NOT_CONFIGURED',$4
        WHERE NOT EXISTS (
          SELECT 1 FROM public.hr_payroll_validation_results
           WHERE tenant_id=$2 AND payroll_run_id=$3
             AND code='ATTENDANCE_POLICY_NOT_CONFIGURED' AND resolved=false
        )`,
      [uuidV7(), c.tenantId, runId, PAYROLL_ATTENDANCE_POLICY_REQUIRED],
    );
    await client.query('UPDATE public.hr_payroll_runs SET validation_status=$1 WHERE id=$2 AND tenant_id=$3', [
      'FAILED',
      runId,
      c.tenantId,
    ]);
    await this.audit.record(
      {
        tenantId: c.tenantId,
        actorUserId: c.userId,
        action: 'hr.payroll.attendance_policy_missing',
        resourceType: 'hr_payroll_run',
        resourceId: runId,
        outcome: 'failure',
        metadata: { reasonCode: 'ATTENDANCE_POLICY_NOT_CONFIGURED' },
      },
      { requireTransaction: true },
    );
  }

  async calculatePayroll(c: HrContext, runId: string) {
    await this.auth(c, 'payroll', 'calculate');
    if (!isUuid(runId)) throw new ValidationError('Invalid payroll run id.');
    await this.tx.runInTransaction(async () =>
      withTenantContext(this.pool, this.tenantKey, c.tenantId, async (client) => {
        const run = (
          await client.query(
            'SELECT r.*,p.period_start,p.period_end,p.status AS period_status FROM public.hr_payroll_runs r JOIN public.hr_payroll_periods p ON p.id=r.payroll_period_id WHERE r.id=$1 AND r.tenant_id=$2 FOR UPDATE',
            [runId, c.tenantId],
          )
        ).rows[0];
        if (!run) throw new NotFoundError('Payroll run not found.');
        if (run.period_status === 'CLOSED') {
          throw new ValidationError('Closed payroll period cannot be recalculated.');
        }
        if (['SUBMITTED', 'APPROVED', 'CLOSED', 'REVERSED'].includes(run.status)) {
          throw new ValidationError('Submitted, approved, closed, or reversed payroll cannot be recalculated.');
        }
        await this.recordMissingPayrollAttendancePolicy(client, c, runId);
      }),
    );
    throw new ValidationError(PAYROLL_ATTENDANCE_POLICY_REQUIRED);
  }

  async getPayslipReleasePolicy(c: HrContext) {
    await this.authPermission(c, 'hr.payroll.payslip.release_policy.read');
    return withTenantContext(this.pool, this.tenantKey, c.tenantId, async (client) => {
      const policy = (
        await client.query(
          `SELECT separation_of_duties_enabled,version,updated_by,updated_at
             FROM public.hr_payslip_release_policies WHERE tenant_id=$1`,
          [c.tenantId],
        )
      ).rows[0];
      return policy ?? null;
    });
  }

  async updatePayslipReleasePolicy(c: HrContext, separationOfDutiesEnabled: boolean) {
    await this.authPermission(c, 'hr.payroll.payslip.release_policy.update');
    if (typeof separationOfDutiesEnabled !== 'boolean') {
      throw new ValidationError('A boolean separation-of-duties setting is required.');
    }
    return this.tx.runInTransaction(async () =>
      withTenantContext(this.pool, this.tenantKey, c.tenantId, async (client) => {
        const existing = (
          await client.query('SELECT version FROM public.hr_payslip_release_policies WHERE tenant_id=$1 FOR UPDATE', [
            c.tenantId,
          ])
        ).rows[0];
        const version = Number(existing?.version ?? 0) + 1;
        const policy = (
          await client.query(
            `INSERT INTO public.hr_payslip_release_policies
               (tenant_id,separation_of_duties_enabled,version,updated_by,updated_at)
             VALUES($1,$2,$3,$4,NOW())
             ON CONFLICT (tenant_id) DO UPDATE
               SET separation_of_duties_enabled=EXCLUDED.separation_of_duties_enabled,
                   version=EXCLUDED.version,updated_by=EXCLUDED.updated_by,updated_at=NOW()
             RETURNING separation_of_duties_enabled,version,updated_by,updated_at`,
            [c.tenantId, separationOfDutiesEnabled, version, c.userId],
          )
        ).rows[0];
        await this.audit.record(
          {
            tenantId: c.tenantId,
            actorUserId: c.userId,
            action: 'hr.payslip.release_policy.updated',
            resourceType: 'hr_payslip_release_policy',
            resourceId: c.tenantId,
            outcome: 'success',
            metadata: {
              operation: 'release_policy_update',
              policyVersion: version,
              separationOfDutiesEnabled,
            },
          },
          { requireTransaction: true },
        );
        return policy;
      }),
    );
  }

  async releasePayslip(c: HrContext, payslipId: string) {
    return this.transitionPayslips(c, null, [payslipId], 'RELEASED');
  }

  async createPayslipCorrection(
    c: HrContext,
    payslipId: string,
    input: {
      expectedDocumentVersion: number;
      idempotencyKey: string;
      reason: string;
      changes: unknown;
    },
  ) {
    if (!isUuid(payslipId)) throw new ValidationError('Invalid payslip id.');
    await this.authPermission(c, 'hr.payslip.update', true);
    if (!Number.isInteger(input.expectedDocumentVersion) || input.expectedDocumentVersion < 1) {
      throw new ValidationError('expectedDocumentVersion must be a positive integer.');
    }
    const operationKey = input.idempotencyKey?.trim();
    if (!operationKey || operationKey.length > 128) {
      throw new ValidationError('A correction idempotency key is required and must be at most 128 characters.');
    }
    const reason = input.reason?.trim();
    if (!reason || reason.length > 1000)
      throw new ValidationError('A correction reason is required and must be at most 1000 characters.');
    const changes = normalizePayslipCorrectionChanges(input.changes);
    const sortedChanges = Object.fromEntries(
      Object.entries(changes).sort(([left], [right]) => left.localeCompare(right)),
    );
    const requestHash = createHash('sha256')
      .update(
        JSON.stringify({
          payslipId,
          expectedDocumentVersion: input.expectedDocumentVersion,
          reason,
          changes: sortedChanges,
        }),
      )
      .digest('hex');

    return this.tx.runInTransaction(async () =>
      withTenantContext(this.pool, this.tenantKey, c.tenantId, async (client) => {
        await this.authPermission(c, 'hr.payslip.update', true);
        const slip = (
          await client.query(
            `SELECT s.id,s.status,s.active_document_version,e.branch_id,
                    r.status AS payroll_run_status,r.approved_at,r.closed_at
               FROM public.hr_payslips s
               JOIN public.hr_employees e ON e.id=s.employee_id AND e.tenant_id=s.tenant_id
               JOIN public.hr_payroll_runs r ON r.id=s.payroll_run_id AND r.tenant_id=s.tenant_id
              WHERE s.id=$1 AND s.tenant_id=$2 AND e.branch_id=$3
              FOR UPDATE OF s,r`,
            [payslipId, c.tenantId, c.branchId],
          )
        ).rows[0];
        if (!slip) throw new NotFoundError('Payslip not found in the current tenant or branch.');

        const existing = (
          await client.query(
            `SELECT id,payslip_id,document_version,previous_document_version,request_hash,status
               FROM public.hr_payslip_correction_versions
              WHERE tenant_id=$1 AND operation_key=$2`,
            [c.tenantId, operationKey],
          )
        ).rows[0];
        if (existing) {
          if (existing.payslip_id !== payslipId || existing.request_hash !== requestHash) {
            throw new ConflictError('Correction idempotency key is already associated with a different request.');
          }
          return {
            id: existing.id,
            payslipId,
            documentVersion: Number(existing.document_version),
            previousDocumentVersion: Number(existing.previous_document_version),
            status: existing.status,
            idempotent: true,
          };
        }

        if (
          slip.status !== 'RELEASED' ||
          slip.payroll_run_status !== 'CLOSED' ||
          !slip.approved_at ||
          !slip.closed_at
        ) {
          throw new ValidationError('Only a released payslip from approved and closed payroll can be corrected.');
        }
        const activeDocumentVersion = Number(slip.active_document_version);
        if (activeDocumentVersion !== input.expectedDocumentVersion) {
          throw new ConflictError('Payslip document version changed; refresh before submitting the correction.');
        }

        let previousMetadata: Record<string, string> = {};
        if (activeDocumentVersion > INITIAL_PAYSLIP_DOCUMENT_VERSION) {
          const previous = (
            await client.query(
              `SELECT status,display_metadata
                 FROM public.hr_payslip_correction_versions
                WHERE tenant_id=$1 AND payslip_id=$2 AND document_version=$3`,
              [c.tenantId, payslipId, activeDocumentVersion],
            )
          ).rows[0];
          if (!previous || previous.status !== 'RELEASED') {
            throw new ValidationError('The active payslip correction version is unavailable.');
          }
          previousMetadata = previous.display_metadata as Record<string, string>;
        }
        const displayMetadata = { ...previousMetadata, ...changes };
        const pending = (
          await client.query(
            `SELECT id FROM public.hr_payslip_correction_versions
              WHERE tenant_id=$1 AND payslip_id=$2 AND status='PENDING_RELEASE'`,
            [c.tenantId, payslipId],
          )
        ).rows[0];
        if (pending) throw new ConflictError('A payslip correction is already awaiting release.');

        const replacementVersion = activeDocumentVersion + 1;
        const correction = (
          await client.query(
            `INSERT INTO public.hr_payslip_correction_versions
               (id,tenant_id,payslip_id,document_version,previous_document_version,reason,
                display_metadata,operation_key,request_hash,created_by)
             VALUES($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$9,$10)
             RETURNING id,document_version,previous_document_version,status`,
            [
              uuidV7(),
              c.tenantId,
              payslipId,
              replacementVersion,
              activeDocumentVersion,
              reason,
              JSON.stringify(displayMetadata),
              operationKey,
              requestHash,
              c.userId,
            ],
          )
        ).rows[0];
        await this.audit.record(
          {
            tenantId: c.tenantId,
            actorUserId: c.userId,
            action: 'hr.payslip.correction.created',
            resourceType: 'hr_payslip',
            resourceId: payslipId,
            outcome: 'success',
            metadata: {
              reason,
              originalDocumentVersion: activeDocumentVersion,
              replacementDocumentVersion: replacementVersion,
              changedFields: Object.keys(changes).sort().join(','),
            },
          },
          { requireTransaction: true },
        );
        return {
          id: correction.id,
          payslipId,
          documentVersion: Number(correction.document_version),
          previousDocumentVersion: Number(correction.previous_document_version),
          status: correction.status,
          idempotent: false,
        };
      }),
    );
  }

  async releasePayslipCorrection(c: HrContext, payslipId: string, documentVersion: number) {
    if (!isUuid(payslipId)) throw new ValidationError('Invalid payslip id.');
    if (!Number.isInteger(documentVersion) || documentVersion <= INITIAL_PAYSLIP_DOCUMENT_VERSION) {
      throw new ValidationError('A corrected payslip document version greater than 1 is required.');
    }
    await this.authPermission(c, 'hr.payroll.payslip.release', true);

    return this.tx.runInTransaction(async () =>
      withTenantContext(this.pool, this.tenantKey, c.tenantId, async (client) => {
        await this.authPermission(c, 'hr.payroll.payslip.release', true);
        const policy = (
          await client.query(
            `SELECT separation_of_duties_enabled,version
               FROM public.hr_payslip_release_policies WHERE tenant_id=$1 FOR SHARE`,
            [c.tenantId],
          )
        ).rows[0];
        if (!policy) {
          throw new ValidationError('Payslip release policy must be explicitly configured before release operations.');
        }

        const row = (
          await client.query(
            `SELECT s.*,e.branch_id,r.status AS payroll_run_status,r.approved_at AS run_approved_at,
                    r.closed_at AS run_closed_at,r.prepared_by,r.finalized_by,r.payroll_period_id,
                    v.previous_document_version,v.display_metadata,v.status AS correction_status
               FROM public.hr_payslips s
               JOIN public.hr_employees e ON e.id=s.employee_id AND e.tenant_id=s.tenant_id
               JOIN public.hr_payroll_runs r ON r.id=s.payroll_run_id AND r.tenant_id=s.tenant_id
               JOIN public.hr_payslip_correction_versions v
                 ON v.tenant_id=s.tenant_id AND v.payslip_id=s.id AND v.document_version=$4
              WHERE s.id=$1 AND s.tenant_id=$2 AND e.branch_id=$3
              FOR UPDATE OF s,r,v`,
            [payslipId, c.tenantId, c.branchId, documentVersion],
          )
        ).rows[0];
        if (!row) throw new NotFoundError('Payslip correction version not found in the current tenant or branch.');
        if (row.correction_status === 'RELEASED') {
          return {
            id: payslipId,
            status: 'RELEASED',
            documentVersion,
            releaseVersion: Number(row.release_version),
            idempotent: true,
          };
        }
        if (
          row.correction_status !== 'PENDING_RELEASE' ||
          row.status !== 'RELEASED' ||
          Number(row.previous_document_version) !== Number(row.active_document_version) ||
          row.payroll_run_status !== 'CLOSED' ||
          !row.run_approved_at ||
          !row.run_closed_at
        ) {
          throw new ValidationError('Payslip correction is no longer eligible for release.');
        }
        if (policy.separation_of_duties_enabled) {
          if (!row.prepared_by || !row.finalized_by) {
            throw new ValidationError(
              'Payroll preparation and finalization actors are required by the configured separation-of-duties policy.',
            );
          }
          if (row.prepared_by === c.userId || row.finalized_by === c.userId) {
            throw new ForbiddenError('The payslip releaser cannot be the payroll preparer or finalizer.');
          }
        }

        const workflow = await this.payslipReleaseWorkflowStatus(c, payslipId, documentVersion);
        if (workflow.status !== 'APPROVED' && workflow.status !== 'COMPLETED') {
          return {
            id: payslipId,
            status: 'PENDING_RELEASE',
            documentVersion,
            releaseStatus: workflow.status === 'RUNNING' ? 'PENDING_APPROVAL' : 'APPROVAL_BLOCKED',
            workflowStatus: workflow.status,
            ...(workflow.instanceId ? { workflowInstanceId: workflow.instanceId } : {}),
          };
        }

        const releaseVersion = Number(row.release_version) + 1;
        const released = await client.query(
          `UPDATE public.hr_payslip_correction_versions
              SET status='RELEASED',released_by=$4,released_at=now()
            WHERE tenant_id=$1 AND payslip_id=$2 AND document_version=$3 AND status='PENDING_RELEASE'
            RETURNING id`,
          [c.tenantId, payslipId, documentVersion, c.userId],
        );
        if (!released.rowCount) throw new ConflictError('Payslip correction changed during release.');
        const updatedPayslip = await client.query(
          `UPDATE public.hr_payslips
              SET active_document_version=$4,release_version=$5
            WHERE id=$1 AND tenant_id=$2 AND status='RELEASED' AND active_document_version=$3
            RETURNING id`,
          [payslipId, c.tenantId, row.active_document_version, documentVersion, releaseVersion],
        );
        if (!updatedPayslip.rowCount) throw new ConflictError('Active payslip version changed during release.');

        const snapshot = {
          id: row.id,
          payrollRunId: row.payroll_run_id,
          payrollPeriodId: row.payroll_period_id,
          employeeId: row.employee_id,
          gross: row.gross,
          deductions: row.deductions,
          net: row.net,
          earnings: row.earnings,
          deductionDetails: row.deduction_details,
          attendanceSnapshot: row.attendance_snapshot,
          documentVersion,
          displayMetadata: row.display_metadata,
          releaseVersion,
        };
        await client.query(
          `INSERT INTO public.hr_payslip_release_history
             (id,tenant_id,payslip_id,payroll_run_id,payroll_period_id,employee_id,event_type,
              release_version,document_version,actor_user_id,policy_version,authorization_context,snapshot)
           VALUES($1,$2,$3,$4,$5,$6,'RELEASED',$7,$8,$9,$10,$11::jsonb,$12::jsonb)`,
          [
            uuidV7(),
            c.tenantId,
            payslipId,
            row.payroll_run_id,
            row.payroll_period_id,
            row.employee_id,
            releaseVersion,
            documentVersion,
            c.userId,
            Number(policy.version),
            JSON.stringify({
              permission: 'hr.payroll.payslip.release',
              branchId: c.branchId,
              policyVersion: Number(policy.version),
              separationOfDutiesEnabled: Boolean(policy.separation_of_duties_enabled),
            }),
            JSON.stringify(snapshot),
          ],
        );
        await this.audit.record(
          {
            tenantId: c.tenantId,
            actorUserId: c.userId,
            action: 'hr.payslip.released',
            resourceType: 'hr_payslip',
            resourceId: payslipId,
            outcome: 'success',
            metadata: { documentVersion, releaseVersion },
          },
          { requireTransaction: true },
        );
        return { id: payslipId, status: 'RELEASED', documentVersion, releaseVersion, idempotent: false };
      }),
    );
  }

  async listPayslipVersions(c: HrContext, payslipId: string) {
    if (!isUuid(payslipId)) throw new ValidationError('Invalid payslip id.');
    await this.authPermission(c, 'hr.payslip.read', true);
    const result = await withTenantContext(this.pool, this.tenantKey, c.tenantId, async (client) => {
      const slip = (
        await client.query(
          `SELECT s.id,s.status,s.active_document_version,e.branch_id
             FROM public.hr_payslips s
             JOIN public.hr_employees e ON e.id=s.employee_id AND e.tenant_id=s.tenant_id
            WHERE s.id=$1 AND s.tenant_id=$2 AND e.branch_id=$3`,
          [payslipId, c.tenantId, c.branchId],
        )
      ).rows[0];
      if (!slip) throw new NotFoundError('Payslip not found in the current tenant or branch.');
      const [corrections, history] = await Promise.all([
        client.query(
          `SELECT document_version,previous_document_version,reason,display_metadata,status,
                  created_by,created_at,released_by,released_at
             FROM public.hr_payslip_correction_versions
            WHERE tenant_id=$1 AND payslip_id=$2 ORDER BY document_version`,
          [c.tenantId, payslipId],
        ),
        client.query(
          `SELECT release_version,document_version,event_type,actor_user_id,policy_version,
                  authorization_context,snapshot,created_at
             FROM public.hr_payslip_release_history
            WHERE tenant_id=$1 AND payslip_id=$2 ORDER BY release_version,event_type`,
          [c.tenantId, payslipId],
        ),
      ]);
      const lastEventByVersion = new Map<number, string>();
      for (const event of history.rows) {
        lastEventByVersion.set(Number(event.document_version), event.event_type);
      }
      const versions = [
        {
          documentVersion: INITIAL_PAYSLIP_DOCUMENT_VERSION,
          status: lastEventByVersion.get(INITIAL_PAYSLIP_DOCUMENT_VERSION) ?? slip.status,
        },
        ...corrections.rows.map((version) => ({
          documentVersion: Number(version.document_version),
          previousDocumentVersion: Number(version.previous_document_version),
          reason: version.reason,
          displayMetadata: version.display_metadata,
          status: lastEventByVersion.get(Number(version.document_version)) ?? version.status,
          createdBy: version.created_by,
          createdAt: version.created_at,
          releasedBy: version.released_by,
          releasedAt: version.released_at,
        })),
      ];
      return {
        payslipId,
        activeDocumentVersion: Number(slip.active_document_version),
        versions,
        releaseHistory: history.rows,
      };
    });
    await this.auditSensitiveRead(c, 'hr.payslip.version_history.read', payslipId, 'payslip');
    return result;
  }

  async releasePayrollRunPayslips(c: HrContext, runId: string, payslipIds?: string[]) {
    return this.transitionPayslips(c, runId, payslipIds, 'RELEASED');
  }

  async withdrawPayslip(c: HrContext, payslipId: string) {
    return this.transitionPayslips(c, null, [payslipId], 'WITHDRAWN');
  }

  async withdrawPayrollRunPayslips(c: HrContext, runId: string, payslipIds?: string[]) {
    return this.transitionPayslips(c, runId, payslipIds, 'WITHDRAWN');
  }

  private async payslipReleaseWorkflowStatus(
    c: HrContext,
    payslipId: string,
    documentVersion = INITIAL_PAYSLIP_DOCUMENT_VERSION,
  ) {
    if (!this.workflow) throw new ValidationError('Workflow service is not configured.');
    const instances = await this.workflow.listInstances(c as any, HR_PAYSLIP_RELEASE_WORKFLOW, payslipId);
    const matching = instances.find(
      (
        instance,
      ): instance is {
        id: string;
        documentType: string;
        documentId: string;
        documentVersion: number;
        status: string;
      } =>
        typeof instance === 'object' &&
        instance !== null &&
        'id' in instance &&
        'documentType' in instance &&
        'documentId' in instance &&
        'documentVersion' in instance &&
        'status' in instance &&
        instance.documentType === HR_PAYSLIP_RELEASE_WORKFLOW &&
        instance.documentId === payslipId &&
        Number(instance.documentVersion) === documentVersion &&
        typeof instance.id === 'string' &&
        typeof instance.status === 'string',
    );
    if (matching) return { status: matching.status, instanceId: matching.id };

    const result = await this.workflow.onDocumentSubmitted(
      c as any,
      HR_PAYSLIP_RELEASE_WORKFLOW,
      payslipId,
      documentVersion,
      `hr:${HR_PAYSLIP_RELEASE_WORKFLOW}:${payslipId}:v${documentVersion}`,
    );
    const createdInstances = await this.workflow.listInstances(c as any, HR_PAYSLIP_RELEASE_WORKFLOW, payslipId);
    const created = createdInstances.find(
      (instance): instance is { id: string; documentVersion: number; status: string } =>
        typeof instance === 'object' &&
        instance !== null &&
        'id' in instance &&
        'documentVersion' in instance &&
        'status' in instance &&
        Number(instance.documentVersion) === documentVersion &&
        typeof instance.id === 'string' &&
        typeof instance.status === 'string',
    );
    return {
      status: created?.status ?? result.status,
      ...(created ? { instanceId: created.id } : {}),
    };
  }

  private async validatePayslipReleaseWorkflowDecision(c: HrContext, payslipId: string, documentVersion: number) {
    if (!Number.isInteger(documentVersion) || documentVersion < INITIAL_PAYSLIP_DOCUMENT_VERSION) {
      throw new ValidationError('Workflow decision contains an invalid payslip document version.');
    }
    return withTenantContext(this.pool, this.tenantKey, c.tenantId, async (client) => {
      const slip =
        documentVersion === INITIAL_PAYSLIP_DOCUMENT_VERSION
          ? (
              await client.query(
                `SELECT s.id,s.status,r.status AS payroll_run_status,r.approved_at,r.closed_at,e.branch_id
                 FROM public.hr_payslips s
                 JOIN public.hr_employees e ON e.id=s.employee_id AND e.tenant_id=s.tenant_id
                 JOIN public.hr_payroll_runs r ON r.id=s.payroll_run_id AND r.tenant_id=s.tenant_id
                WHERE s.id=$1 AND s.tenant_id=$2 AND e.branch_id=$3
                FOR UPDATE OF s,r`,
                [payslipId, c.tenantId, c.branchId],
              )
            ).rows[0]
          : (
              await client.query(
                `SELECT s.id,s.status,r.status AS payroll_run_status,r.approved_at,r.closed_at,e.branch_id,
                      v.status AS correction_status,v.previous_document_version,s.active_document_version
                 FROM public.hr_payslips s
                 JOIN public.hr_employees e ON e.id=s.employee_id AND e.tenant_id=s.tenant_id
                 JOIN public.hr_payroll_runs r ON r.id=s.payroll_run_id AND r.tenant_id=s.tenant_id
                 JOIN public.hr_payslip_correction_versions v
                   ON v.payslip_id=s.id AND v.tenant_id=s.tenant_id AND v.document_version=$4
                WHERE s.id=$1 AND s.tenant_id=$2 AND e.branch_id=$3
                FOR UPDATE OF s,r,v`,
                [payslipId, c.tenantId, c.branchId, documentVersion],
              )
            ).rows[0];
      if (!slip) throw new NotFoundError('Payslip not found in the current tenant or branch.');
      if (
        documentVersion > INITIAL_PAYSLIP_DOCUMENT_VERSION &&
        (slip.status !== 'RELEASED' ||
          slip.correction_status !== 'PENDING_RELEASE' ||
          Number(slip.previous_document_version) !== Number(slip.active_document_version))
      ) {
        throw new ValidationError('Payslip correction version is no longer eligible for Workflow approval.');
      }
      if (
        (documentVersion === INITIAL_PAYSLIP_DOCUMENT_VERSION && slip.status !== 'FINALIZED') ||
        slip.payroll_run_status !== 'CLOSED' ||
        !slip.approved_at ||
        !slip.closed_at
      ) {
        throw new ValidationError(
          'Payslip Workflow approval requires a finalized payslip from approved and closed payroll.',
        );
      }
      return { id: slip.id, status: slip.status, documentVersion };
    });
  }

  private async transitionPayslips(
    c: HrContext,
    payrollRunId: string | null,
    requestedPayslipIds: string[] | undefined,
    operation: 'RELEASED' | 'WITHDRAWN',
  ) {
    const permission = operation === 'RELEASED' ? 'hr.payroll.payslip.release' : 'hr.payroll.payslip.withdraw';
    await this.authPermission(c, permission, true);
    if (payrollRunId !== null && !isUuid(payrollRunId)) {
      throw new ValidationError('Invalid payroll run id.');
    }
    if (requestedPayslipIds !== undefined) {
      if (
        requestedPayslipIds.length < 1 ||
        requestedPayslipIds.length > 100 ||
        requestedPayslipIds.some((id) => !isUuid(id)) ||
        new Set(requestedPayslipIds).size !== requestedPayslipIds.length
      ) {
        throw new ValidationError('Payslip ids must be unique valid identifiers, with at most 100 per operation.');
      }
    }
    if (payrollRunId === null && requestedPayslipIds?.length !== 1) {
      throw new ValidationError('An individual payslip operation requires exactly one payslip id.');
    }

    return this.tx.runInTransaction(async () =>
      withTenantContext(this.pool, this.tenantKey, c.tenantId, async (client) => {
        await this.authPermission(c, permission, true);
        const policy = (
          await client.query(
            `SELECT separation_of_duties_enabled,version
               FROM public.hr_payslip_release_policies WHERE tenant_id=$1 FOR SHARE`,
            [c.tenantId],
          )
        ).rows[0];
        if (!policy) {
          throw new ValidationError('Payslip release policy must be explicitly configured before release operations.');
        }

        const params: unknown[] = [c.tenantId, c.branchId];
        let where = 's.tenant_id=$1 AND e.branch_id=$2';
        if (payrollRunId !== null) {
          params.push(payrollRunId);
          where += ` AND s.payroll_run_id=$${params.length}`;
        }
        if (requestedPayslipIds !== undefined) {
          params.push(requestedPayslipIds);
          where += ` AND s.id=ANY($${params.length}::uuid[])`;
        }
        const slips = (
          await client.query(
            `SELECT s.*,e.branch_id,r.status AS payroll_run_status,r.approved_at AS run_approved_at,
                    r.closed_at AS run_closed_at,r.prepared_by,r.finalized_by,r.payroll_period_id,
                    cv.display_metadata
               FROM public.hr_payslips s
               JOIN public.hr_employees e ON e.id=s.employee_id AND e.tenant_id=s.tenant_id
               JOIN public.hr_payroll_runs r ON r.id=s.payroll_run_id AND r.tenant_id=s.tenant_id
               LEFT JOIN public.hr_payslip_correction_versions cv
                 ON cv.tenant_id=s.tenant_id AND cv.payslip_id=s.id
                AND cv.document_version=s.active_document_version AND cv.status='RELEASED'
              WHERE ${where}
              ORDER BY s.id
              FOR UPDATE OF s,r`,
            params,
          )
        ).rows as Array<Record<string, unknown>>;
        if (!slips.length || (requestedPayslipIds && slips.length !== requestedPayslipIds.length)) {
          throw new NotFoundError('Payslip not found in the current tenant, branch, or payroll run.');
        }

        const workflowStatuses = new Map<string, { status: string; instanceId?: string }>();
        if (operation === 'RELEASED') {
          for (const slip of slips) {
            if (slip.status === 'RELEASED') continue;
            if (
              slip.status !== 'FINALIZED' ||
              slip.payroll_run_status !== 'CLOSED' ||
              !slip.run_approved_at ||
              !slip.run_closed_at
            ) {
              throw new ValidationError('Only finalized payslips from approved and closed payroll can be released.');
            }
            if (policy.separation_of_duties_enabled) {
              if (!slip.prepared_by || !slip.finalized_by) {
                throw new ValidationError(
                  'Payroll preparation and finalization actors are required by the configured separation-of-duties policy.',
                );
              }
              if (slip.prepared_by === c.userId || slip.finalized_by === c.userId) {
                throw new ForbiddenError('The payslip releaser cannot be the payroll preparer or finalizer.');
              }
            }
            workflowStatuses.set(
              String(slip.id),
              await this.payslipReleaseWorkflowStatus(c, String(slip.id), Number(slip.active_document_version)),
            );
          }
          const approvalPending = Array.from(workflowStatuses.values()).some(
            (workflow) => workflow.status !== 'APPROVED' && workflow.status !== 'COMPLETED',
          );
          if (approvalPending) {
            return slips.map((slip) => {
              if (slip.status === 'RELEASED') {
                return {
                  id: slip.id,
                  status: slip.status,
                  releaseVersion: Number(slip.release_version),
                  idempotent: true,
                };
              }
              const workflow = workflowStatuses.get(String(slip.id));
              return {
                id: slip.id,
                status: slip.status,
                releaseStatus: workflow?.status === 'RUNNING' ? 'PENDING_APPROVAL' : 'APPROVAL_BLOCKED',
                ...(workflow?.status ? { workflowStatus: workflow.status } : {}),
                ...(workflow?.instanceId ? { workflowInstanceId: workflow.instanceId } : {}),
              };
            });
          }
        }

        const results: Array<Record<string, unknown>> = [];
        for (const slip of slips) {
          const currentStatus = String(slip.status);
          const version = Number(slip.release_version);
          if (operation === 'RELEASED' && currentStatus === 'RELEASED') {
            results.push({ id: slip.id, status: currentStatus, releaseVersion: version, idempotent: true });
            continue;
          }
          if (operation === 'WITHDRAWN' && currentStatus === 'WITHDRAWN') {
            results.push({ id: slip.id, status: currentStatus, releaseVersion: version, idempotent: true });
            continue;
          }

          if (operation === 'RELEASED') {
            if (currentStatus !== 'FINALIZED') {
              throw new ValidationError('Only finalized payslips from approved and closed payroll can be released.');
            }
            if (slip.payroll_run_status !== 'CLOSED' || !slip.run_approved_at || !slip.run_closed_at) {
              throw new ValidationError('Payslip release requires an approved and closed payroll run.');
            }
            if (policy.separation_of_duties_enabled) {
              if (!slip.prepared_by || !slip.finalized_by) {
                throw new ValidationError(
                  'Payroll preparation and finalization actors are required by the configured separation-of-duties policy.',
                );
              }
              if (slip.prepared_by === c.userId || slip.finalized_by === c.userId) {
                throw new ForbiddenError('The payslip releaser cannot be the payroll preparer or finalizer.');
              }
            }
          } else if (currentStatus !== 'RELEASED') {
            throw new ValidationError('Only a currently released payslip can be withdrawn.');
          }
          if (Number(slip.active_document_version) > INITIAL_PAYSLIP_DOCUMENT_VERSION && !slip.display_metadata) {
            throw new ValidationError('The active payslip correction version is unavailable.');
          }

          const nextVersion = operation === 'RELEASED' ? version + 1 : version;
          const next = (
            await client.query(
              `UPDATE public.hr_payslips
                  SET status=$3,release_version=$4
                WHERE id=$1 AND tenant_id=$2 AND status=$5
                RETURNING id,status,release_version`,
              [slip.id, c.tenantId, operation, nextVersion, operation === 'RELEASED' ? 'FINALIZED' : 'RELEASED'],
            )
          ).rows[0];
          if (!next) throw new ValidationError('Payslip status changed during the operation; retry after refreshing.');

          const snapshot = {
            id: slip.id,
            payrollRunId: slip.payroll_run_id,
            payrollPeriodId: slip.payroll_period_id,
            employeeId: slip.employee_id,
            gross: slip.gross,
            deductions: slip.deductions,
            net: slip.net,
            earnings: slip.earnings,
            deductionDetails: slip.deduction_details,
            attendanceSnapshot: slip.attendance_snapshot,
            documentVersion: Number(slip.active_document_version),
            displayMetadata: slip.display_metadata ?? {},
            releaseVersion: nextVersion,
          };
          await client.query(
            `INSERT INTO public.hr_payslip_release_history
               (id,tenant_id,payslip_id,payroll_run_id,payroll_period_id,employee_id,event_type,
                release_version,document_version,actor_user_id,policy_version,authorization_context,snapshot)
             VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb,$13::jsonb)`,
            [
              uuidV7(),
              c.tenantId,
              slip.id,
              slip.payroll_run_id,
              slip.payroll_period_id,
              slip.employee_id,
              operation,
              nextVersion,
              Number(slip.active_document_version),
              c.userId,
              Number(policy.version),
              JSON.stringify({
                permission,
                branchId: c.branchId,
                policyVersion: Number(policy.version),
                separationOfDutiesEnabled: Boolean(policy.separation_of_duties_enabled),
              }),
              JSON.stringify(snapshot),
            ],
          );
          await this.audit.record(
            {
              tenantId: c.tenantId,
              actorUserId: c.userId,
              action: `hr.payslip.${operation.toLowerCase()}`,
              resourceType: 'hr_payslip',
              resourceId: String(slip.id),
              outcome: 'success',
              metadata: {
                operation: operation.toLowerCase(),
                employeeId: String(slip.employee_id),
                payrollRunId: String(slip.payroll_run_id),
                periodId: String(slip.payroll_period_id),
                releaseVersion: nextVersion,
                policyVersion: Number(policy.version),
                authorizationContext: `${permission};branch:${c.branchId}`,
              },
            },
            { requireTransaction: true },
          );
          results.push({ id: next.id, status: next.status, releaseVersion: next.release_version, idempotent: false });
        }
        return results;
      }),
    );
  }

  async closePayroll(c: HrContext, runId: string) {
    await this.auth(c, 'payroll', 'close');
    if (!isUuid(runId)) throw new ValidationError('Invalid payroll run id.');
    await this.tx.runInTransaction(async () =>
      withTenantContext(this.pool, this.tenantKey, c.tenantId, async (client) => {
        const run = (
          await client.query('SELECT id,status FROM public.hr_payroll_runs WHERE id=$1 AND tenant_id=$2 FOR UPDATE', [
            runId,
            c.tenantId,
          ])
        ).rows[0];
        if (!run || run.status !== 'APPROVED') {
          throw new ValidationError('Payroll run must be APPROVED before closing.');
        }
        await this.recordMissingPayrollAttendancePolicy(client, c, runId);
      }),
    );
    throw new ValidationError(PAYROLL_ATTENDANCE_POLICY_REQUIRED);
  }

  async finalizeAttendance(c: HrContext, attendanceId: string) {
    await this.auth(c, 'attendance', 'update', true);
    if (!isUuid(attendanceId)) throw new ValidationError('Invalid attendance id.');
    return withTenantContext(this.pool, this.tenantKey, c.tenantId, async (client) => {
      const existing = (
        await client.query(
          `SELECT a.id,a.status FROM public.hr_attendance a
             JOIN public.hr_employees e ON e.id=a.employee_id AND e.tenant_id=a.tenant_id
            WHERE a.id=$1 AND a.tenant_id=$2 AND e.branch_id=$3`,
          [attendanceId, c.tenantId, c.branchId],
        )
      ).rows[0];
      if (!existing) throw new NotFoundError('Attendance record not found.');
      if (existing.status === 'MISSING_PUNCH') {
        throw new ValidationError('Resolve missing punch before finalizing attendance.');
      }
      const q = await client.query(
        `UPDATE public.hr_attendance a
            SET finalized=true, updated_at=NOW()
           FROM public.hr_employees e
          WHERE a.id=$1 AND a.tenant_id=$2
            AND e.id=a.employee_id AND e.tenant_id=a.tenant_id AND e.branch_id=$3
          RETURNING a.*`,
        [attendanceId, c.tenantId, c.branchId],
      );
      return q.rows[0];
    });
  }

  async employeeExit(c: HrContext, employeeId: string, exitDate: string, reason?: string, exitType = 'EXIT') {
    await this.auth(c, 'employee', 'update', true);
    if (!isUuid(employeeId)) throw new ValidationError('Invalid employee id.');
    const normalizedExitDate = assertIsoDate(exitDate, 'Exit date');
    const employee = await this.tx.runInTransaction(() =>
      withTenantContext(this.pool, this.tenantKey, c.tenantId, async (client) => {
        const current = (
          await client.query(
            'SELECT * FROM public.hr_employees WHERE id=$1 AND tenant_id=$2 AND branch_id=$3 AND is_deleted=false FOR UPDATE',
            [employeeId, c.tenantId, c.branchId],
          )
        ).rows[0];
        if (!current) throw new NotFoundError('Employee not found.');
        if (['EXITED', 'TERMINATED'].includes(String(current.employment_status))) {
          throw new ValidationError(`Employee is already ${String(current.employment_status)}.`);
        }
        const joiningDate =
          current.joining_date instanceof Date
            ? current.joining_date.toISOString().slice(0, 10)
            : String(current.joining_date).slice(0, 10);
        if (normalizedExitDate < joiningDate) {
          throw new ValidationError('Exit date cannot be before joining date.');
        }
        const nextStatus =
          exitType === 'TERMINATION' ? 'TERMINATED' : exitType === 'RESIGNATION' ? 'RESIGNED' : 'EXITED';
        const q = await client.query(
          'UPDATE public.hr_employees SET employment_status=$1,exit_date=$2,updated_at=NOW(),version=version+1 WHERE id=$3 AND tenant_id=$4 AND branch_id=$5 AND is_deleted=false RETURNING *',
          [nextStatus, normalizedExitDate, employeeId, c.tenantId, c.branchId],
        );
        const employee = q.rows[0];
        if (employee.user_id) {
          await client.query(
            "UPDATE public.users SET status='inactive',updated_at=NOW(),version=version+1 WHERE tenant_id=$1 AND id=$2",
            [c.tenantId, employee.user_id],
          );
          await client.query(
            "UPDATE public.tenant_memberships SET status='revoked',revoked_at=NOW(),security_version=security_version+1,updated_at=NOW() WHERE tenant_id=$1 AND identity_id=$2",
            [c.tenantId, employee.identity_id],
          );
          await client.query(
            'UPDATE public.auth_login_identifiers SET is_active=false WHERE tenant_id=$1 AND user_id=$2',
            [c.tenantId, employee.user_id],
          );
          await client.query(
            "UPDATE public.user_sessions SET is_active=false,revoked_at=COALESCE(revoked_at,NOW()),logout_at=COALESCE(logout_at,NOW()),termination_reason='employee_exit',updated_at=NOW(),version=version+1 WHERE tenant_id=$1 AND user_id=$2 AND is_active=true",
            [c.tenantId, employee.user_id],
          );
          await client.query(
            "INSERT INTO public.hr_access_history(id,tenant_id,employee_id,user_id,action,reason,changed_by) VALUES($1,$2,$3,$4,'REVOKE',$5,$6)",
            [uuidV7(), c.tenantId, employeeId, employee.user_id, reason ?? 'Employee exit', c.userId],
          );
        }
        await client.query(
          'INSERT INTO public.hr_exit_records(id,tenant_id,employee_id,exit_date,exit_type,reason,created_by) VALUES($1,$2,$3,$4,$5,$6,$7)',
          [uuidV7(), c.tenantId, employeeId, normalizedExitDate, exitType, reason ?? null, c.userId],
        );
        await client.query(
          'INSERT INTO public.hr_employment_history(id,tenant_id,employee_id,effective_from,action,previous_value,new_value,notes,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)',
          [
            uuidV7(),
            c.tenantId,
            employeeId,
            normalizedExitDate,
            exitType,
            JSON.stringify({ employment_status: current.employment_status }),
            JSON.stringify({ employment_status: nextStatus, exit_date: normalizedExitDate }),
            reason ?? null,
            c.userId,
          ],
        );
        await this.audit.record(
          {
            tenantId: c.tenantId,
            actorUserId: c.userId,
            action: 'hr.employee.exited',
            resourceType: 'hr_employee',
            resourceId: employeeId,
            outcome: 'success',
          },
          { requireTransaction: true },
        );
        return employee;
      }),
    );
    return this.filterEmployeeRecord(employee, await this.employeeFieldAccess(c));
  }

  async transitionEmployeeStatus(
    c: HrContext,
    employeeId: string,
    nextStatus: EmploymentStatus,
    effectiveDate: string,
    reason?: string,
  ) {
    await this.auth(c, 'employee', 'update', true);
    if (!isUuid(employeeId)) throw new ValidationError('Invalid employee id.');
    const normalizedDate = assertIsoDate(effectiveDate, 'Effective date');
    const employee = await this.tx.runInTransaction(() =>
      withTenantContext(this.pool, this.tenantKey, c.tenantId, async (client) => {
        const current = (
          await client.query(
            'SELECT * FROM public.hr_employees WHERE id=$1 AND tenant_id=$2 AND branch_id=$3 AND is_deleted=false FOR UPDATE',
            [employeeId, c.tenantId, c.branchId],
          )
        ).rows[0];
        if (!current) throw new NotFoundError('Employee not found.');
        const fromStatus = String(current.employment_status) as EmploymentStatus;
        if (!EMPLOYEE_STATUS_TRANSITIONS[fromStatus]?.includes(nextStatus)) {
          throw new ValidationError(`Cannot transition employee status from ${fromStatus} to ${nextStatus}.`);
        }
        const joiningDate =
          current.joining_date instanceof Date
            ? current.joining_date.toISOString().slice(0, 10)
            : String(current.joining_date).slice(0, 10);
        if (normalizedDate < joiningDate) {
          throw new ValidationError('Effective date cannot be before the employee joining date.');
        }
        if (normalizedDate > new Date().toISOString().slice(0, 10)) {
          throw new ValidationError('Future-effective employee status changes are not supported.');
        }
        if (['EXITED', 'TERMINATED', 'RESIGNED'].includes(nextStatus)) {
          throw new ValidationError('Use the employee exit operation for separation transitions.');
        }
        const confirmationUpdate =
          fromStatus === 'PROBATION' && nextStatus === 'ACTIVE'
            ? ',confirmation_date=$5'
            : '';
        const params: unknown[] =
          fromStatus === 'PROBATION' && nextStatus === 'ACTIVE'
            ? [nextStatus, employeeId, c.tenantId, c.branchId, normalizedDate]
            : [nextStatus, employeeId, c.tenantId, c.branchId];
        const updated = (
          await client.query(
            `UPDATE public.hr_employees SET employment_status=$1${confirmationUpdate},updated_at=NOW(),version=version+1 WHERE id=$2 AND tenant_id=$3 AND branch_id=$4 RETURNING *`,
            params,
          )
        ).rows[0];
        await client.query(
          "INSERT INTO public.hr_employment_history(id,tenant_id,employee_id,effective_from,action,previous_value,new_value,notes,created_by) VALUES($1,$2,$3,$4,'STATUS_CHANGE',$5,$6,$7,$8)",
          [
            uuidV7(),
            c.tenantId,
            employeeId,
            normalizedDate,
            JSON.stringify({ employment_status: fromStatus }),
            JSON.stringify({ employment_status: nextStatus }),
            reason ?? null,
            c.userId,
          ],
        );
        await this.audit.record(
          {
            tenantId: c.tenantId,
            actorUserId: c.userId,
            action: 'hr.employee.status_changed',
            resourceType: 'hr_employee',
            resourceId: employeeId,
            outcome: 'success',
          },
          { requireTransaction: true },
        );
        if (fromStatus === 'PROBATION' && nextStatus === 'ACTIVE') {
          updated.confirmation_date = normalizedDate;
        } else if (updated.confirmation_date instanceof Date) {
          updated.confirmation_date = updated.confirmation_date.toISOString().slice(0, 10);
        }
        if (updated.joining_date instanceof Date) {
          updated.joining_date = updated.joining_date.toISOString().slice(0, 10);
        }
        return updated;
      }),
    );
    return this.filterEmployeeRecord(employee, await this.employeeFieldAccess(c));
  }

  async transferEmployee(
    c: HrContext,
    employeeId: string,
    input: {
      branchId?: string | null;
      departmentId?: string | null;
      positionId?: string | null;
      managerEmployeeId?: string | null;
      grade?: string | null;
      effectiveDate: string;
      reason?: string;
    },
  ) {
    await this.auth(c, 'employee', 'update', true);
    if (!isUuid(employeeId)) throw new ValidationError('Invalid employee id.');
    const effectiveDate = assertIsoDate(input.effectiveDate, 'Transfer effective date');
    if (effectiveDate > new Date().toISOString().slice(0, 10)) {
      throw new ValidationError('Future-effective transfers cannot be applied before their effective date.');
    }
    if (input.branchId && input.branchId !== c.branchId) {
      if (!isUuid(input.branchId)) throw new ValidationError('Invalid target branch id.');
      if (!(await this.authorization.hasBranchAccess(c.tenantId, c.userId, input.branchId))) {
        throw new ForbiddenError('User is not authorized for the target branch.');
      }
    }
    const employee = await this.tx.runInTransaction(() =>
      withTenantContext(this.pool, this.tenantKey, c.tenantId, async (client) => {
        const current = (
          await client.query(
            'SELECT * FROM public.hr_employees WHERE id=$1 AND tenant_id=$2 AND branch_id=$3 AND is_deleted=false FOR UPDATE',
            [employeeId, c.tenantId, c.branchId],
          )
        ).rows[0];
        if (!current) throw new NotFoundError('Employee not found.');
        if (!['ACTIVE', 'PROBATION'].includes(String(current.employment_status))) {
          throw new ValidationError('Only active or probation employees can be transferred.');
        }
        const targetBranchId = input.branchId ?? current.branch_id;
        const targetDepartmentId = input.departmentId === undefined ? current.department_id : input.departmentId;
        const targetPositionId = input.positionId === undefined ? current.position_id : input.positionId;
        const targetManagerId =
          input.managerEmployeeId === undefined ? current.manager_employee_id : input.managerEmployeeId;
        const targetGrade = input.grade === undefined ? current.grade : input.grade;
        await this.validateActiveGradeAssignment(client, c.tenantId, 'employees', targetGrade);
        if (targetManagerId === employeeId) {
          throw new ValidationError('An employee cannot report to themselves.');
        }
        await validateHrParentReferences(
          client,
          c.tenantId,
          targetBranchId,
          HR_RESOURCE_REGISTRY.employees,
          {
            department_id: targetDepartmentId,
            position_id: targetPositionId,
            manager_employee_id: targetManagerId,
          },
          employeeId,
        );
        const updated = (
          await client.query(
            `UPDATE public.hr_employees
              SET branch_id=$1, department_id=$2, position_id=$3, manager_employee_id=$4, grade=$5,
                  updated_at=NOW(), version=version+1
            WHERE id=$6 AND tenant_id=$7 RETURNING *`,
            [
              targetBranchId,
              targetDepartmentId,
              targetPositionId,
              targetManagerId,
              targetGrade,
              employeeId,
              c.tenantId,
            ],
          )
        ).rows[0];
        await client.query(
          `INSERT INTO public.hr_employment_history(id,tenant_id,employee_id,effective_from,action,department_id,position_id,manager_employee_id,grade,previous_value,new_value,notes,created_by)
         VALUES($1,$2,$3,$4,'TRANSFER',$5,$6,$7,$8,$9,$10,$11,$12)`,
          [
            uuidV7(),
            c.tenantId,
            employeeId,
            effectiveDate,
            targetDepartmentId,
            targetPositionId,
            targetManagerId,
            targetGrade,
            JSON.stringify({
              branch_id: current.branch_id,
              department_id: current.department_id,
              position_id: current.position_id,
              manager_employee_id: current.manager_employee_id,
              grade: current.grade,
            }),
            JSON.stringify({
              branch_id: targetBranchId,
              department_id: targetDepartmentId,
              position_id: targetPositionId,
              manager_employee_id: targetManagerId,
              grade: targetGrade,
            }),
            input.reason ?? null,
            c.userId,
          ],
        );
        await this.audit.record(
          {
            tenantId: c.tenantId,
            actorUserId: c.userId,
            action: 'hr.employee.transferred',
            resourceType: 'hr_employee',
            resourceId: employeeId,
            outcome: 'success',
          },
          { requireTransaction: true },
        );
        return updated;
      }),
    );
    return this.filterEmployeeRecord(employee, await this.employeeFieldAccess(c));
  }

  async rejoinEmployee(c: HrContext, employeeId: string, joiningDate: string, reason?: string) {
    await this.auth(c, 'employee', 'update', true);
    if (!isUuid(employeeId)) throw new ValidationError('Invalid employee id.');
    const normalizedDate = assertIsoDate(joiningDate, 'Rejoining date');
    if (normalizedDate > new Date().toISOString().slice(0, 10)) {
      throw new ValidationError('Future-effective rejoining dates are not supported.');
    }
    const employee = await this.tx.runInTransaction(() =>
      withTenantContext(this.pool, this.tenantKey, c.tenantId, async (client) => {
        const current = (
          await client.query(
            'SELECT * FROM public.hr_employees WHERE id=$1 AND tenant_id=$2 AND branch_id=$3 AND is_deleted=false FOR UPDATE',
            [employeeId, c.tenantId, c.branchId],
          )
        ).rows[0];
        if (!current) throw new NotFoundError('Employee not found.');
        if (!['EXITED', 'RESIGNED', 'TERMINATED'].includes(String(current.employment_status))) {
          throw new ValidationError('Only exited, resigned, or terminated employees can rejoin.');
        }
        const previousExit = (
          await client.query<{ latest_exit_date: string | null }>(
            `SELECT MAX(exit_date)::text AS latest_exit_date
               FROM public.hr_exit_records
              WHERE tenant_id=$1 AND employee_id=$2`,
            [c.tenantId, employeeId],
          )
        ).rows[0]?.latest_exit_date;
        if (previousExit && normalizedDate <= previousExit) {
          throw new ValidationError('Rejoining date must be after the previous exit date.');
        }
        const updated = (
          await client.query(
            "UPDATE public.hr_employees SET employment_status='ACTIVE',joining_date=$1,exit_date=NULL,updated_at=NOW(),version=version+1 WHERE id=$2 AND tenant_id=$3 RETURNING *",
            [normalizedDate, employeeId, c.tenantId],
          )
        ).rows[0];
        await client.query(
          "INSERT INTO public.hr_employment_history(id,tenant_id,employee_id,effective_from,action,previous_value,new_value,notes,created_by) VALUES($1,$2,$3,$4,'REJOIN',$5,$6,$7,$8)",
          [
            uuidV7(),
            c.tenantId,
            employeeId,
            normalizedDate,
            JSON.stringify({ employment_status: current.employment_status, exit_date: current.exit_date }),
            JSON.stringify({ employment_status: 'ACTIVE', joining_date: normalizedDate }),
            reason ?? null,
            c.userId,
          ],
        );
        await this.audit.record(
          {
            tenantId: c.tenantId,
            actorUserId: c.userId,
            action: 'hr.employee.rejoined',
            resourceType: 'hr_employee',
            resourceId: employeeId,
            outcome: 'success',
          },
          { requireTransaction: true },
        );
        return updated;
      }),
    );
    return this.filterEmployeeRecord(employee, await this.employeeFieldAccess(c));
  }

  async assertCanGrantAccess(c: HrContext, employeeId: string) {
    await this.auth(c, 'employee', 'grant_access', true);
    if (!isUuid(employeeId)) throw new ValidationError('Invalid employee id.');
    return withTenantContext(this.pool, this.tenantKey, c.tenantId, async (client) => {
      const emp = (
        await client.query(
          'SELECT id,branch_id,employment_status,user_id FROM public.hr_employees WHERE id=$1 AND tenant_id=$2 AND branch_id=$3 AND is_deleted=false FOR UPDATE',
          [employeeId, c.tenantId, c.branchId],
        )
      ).rows[0];
      if (!emp) throw new NotFoundError('Employee not found.');
      if (emp.user_id) {
        throw new ValidationError('Employee already has linked ERP access.');
      }
      assertEligibleForErpAccess(emp.employment_status);
      return emp;
    });
  }

  async linkUser(c: HrContext, employeeId: string, userId: string) {
    await this.auth(c, 'employee', 'grant_access', true);
    if (!isUuid(employeeId) || !isUuid(userId)) throw new ValidationError('Invalid employee or user id.');
    const employee = await withTenantContext(this.pool, this.tenantKey, c.tenantId, async (client) => {
      const emp = (
        await client.query(
          'SELECT id,employment_status,user_id FROM public.hr_employees WHERE id=$1 AND tenant_id=$2 AND branch_id=$3 AND is_deleted=false FOR UPDATE',
          [employeeId, c.tenantId, c.branchId],
        )
      ).rows[0];
      if (!emp) throw new NotFoundError('Employee not found.');
      assertEligibleForErpAccess(emp.employment_status);
      if (emp.user_id && emp.user_id !== userId) {
        throw new ValidationError('Employee is already linked to a different ERP user.');
      }
      const existingLink = await client.query(
        'SELECT id FROM public.hr_employees WHERE user_id=$1 AND id<>$2 AND is_deleted=false LIMIT 1',
        [userId, employeeId],
      );
      if (existingLink.rowCount) {
        throw new ValidationError('ERP user is already linked to another active employee.');
      }
      const u = (
        await client.query(
          'SELECT id,identity_id FROM public.users WHERE id=$1 AND tenant_id=$2 AND is_deleted=false',
          [userId, c.tenantId],
        )
      ).rows[0];
      if (!u) throw new NotFoundError('ERP user not found.');
      const q = await client.query(
        'UPDATE public.hr_employees SET user_id=$1,identity_id=$2,updated_at=NOW(),version=version+1 WHERE id=$3 AND tenant_id=$4 AND branch_id=$5 AND is_deleted=false RETURNING *',
        [u.id, u.identity_id, employeeId, c.tenantId, c.branchId],
      );
      await this.audit.record(
        {
          tenantId: c.tenantId,
          actorUserId: c.userId,
          action: 'hr.employee.access_linked',
          resourceType: 'hr_employee',
          resourceId: employeeId,
          outcome: 'success',
        },
        { requireTransaction: true },
      );
      return q.rows[0];
    });
    const filtered = await this.filterEmployeeRecord(employee, await this.employeeFieldAccess(c));
    return { ...filtered, user_id: userId };
  }

  async workforceSummary(c: HrContext) {
    await this.auth(c, 'analytics', 'read', true);
    return withTenantContext(this.pool, this.tenantKey, c.tenantId, async (client) => {
      const params: unknown[] = [c.tenantId, c.branchId];
      const head = (
        await client.query(
          "SELECT count(*)::int total,count(*) FILTER(WHERE employment_status='ACTIVE')::int active,count(*) FILTER(WHERE employment_status='EXITED')::int exited FROM public.hr_employees WHERE tenant_id=$1 AND is_deleted=false AND branch_id=$2",
          params,
        )
      ).rows[0];
      const departments = (
        await client.query(
          "SELECT d.id,d.code,d.name,count(e.id)::int headcount FROM public.hr_departments d LEFT JOIN public.hr_employees e ON e.department_id=d.id AND e.tenant_id=d.tenant_id AND e.is_deleted=false AND e.employment_status='ACTIVE' AND e.branch_id=$2 WHERE d.tenant_id=$1 AND d.is_deleted=false AND (d.branch_id IS NULL OR d.branch_id=$2) GROUP BY d.id,d.code,d.name ORDER BY d.name",
          params,
        )
      ).rows;
      return { headcount: head, departments };
    });
  }

  async postPayrollToFinance(c: HrContext, runId: string) {
    await this.auth(c, 'payroll', 'close');
    if (!isUuid(runId)) throw new ValidationError('Invalid payroll run id.');
    return withTenantContext(this.pool, this.tenantKey, c.tenantId, async (client) => {
      const run = (
        await client.query("SELECT * FROM public.hr_payroll_runs WHERE id=$1 AND tenant_id=$2 AND status='CLOSED'", [
          runId,
          c.tenantId,
        ])
      ).rows[0];
      if (!run) throw new ValidationError('Payroll run must be CLOSED before finance posting.');
      const existing = (
        await client.query('SELECT * FROM public.hr_finance_postings WHERE payroll_run_id=$1 AND tenant_id=$2', [
          runId,
          c.tenantId,
        ])
      ).rows[0];
      if (existing) return existing;
      return (
        await client.query(
          "INSERT INTO public.hr_finance_postings(id,tenant_id,payroll_run_id,posting_reference,status,payload) VALUES($1,$2,$3,$4,'PENDING',$5) RETURNING *",
          [
            uuidV7(),
            c.tenantId,
            runId,
            `HR-PAYROLL-${runId}`,
            JSON.stringify({ gross: run.gross_total, deductions: run.deduction_total, net: run.net_total }),
          ],
        )
      ).rows[0];
    });
  }

  async runLeaveAccrual(c: HrContext, year: number) {
    await this.auth(c, 'leave_accrual_run', 'create');
    if (!Number.isInteger(year) || year < 2000 || year > 2200) throw new ValidationError('Valid year is required.');
    return withTenantContext(this.pool, this.tenantKey, c.tenantId, async (client) => {
      const existing = (
        await client.query(
          'SELECT * FROM public.hr_leave_accrual_runs WHERE tenant_id=$1 AND year=$2 ORDER BY run_date DESC LIMIT 1',
          [c.tenantId, year],
        )
      ).rows[0];
      if (existing) return existing;
      const types = (
        await client.query(
          "SELECT id,annual_entitlement,accrual_method FROM public.hr_leave_types WHERE tenant_id=$1 AND status='ACTIVE'",
          [c.tenantId],
        )
      ).rows;
      const employees = (
        await client.query(
          "SELECT id FROM public.hr_employees WHERE tenant_id=$1 AND is_deleted=false AND employment_status='ACTIVE'",
          [c.tenantId],
        )
      ).rows;
      for (const e of employees) {
        for (const t of types) {
          const bal = (
            await client.query(
              'SELECT * FROM public.hr_leave_balances WHERE tenant_id=$1 AND employee_id=$2 AND leave_type_id=$3 AND year=$4 FOR UPDATE',
              [c.tenantId, e.id, t.id, year],
            )
          ).rows[0];
          const accrued =
            String(t.accrual_method).toUpperCase() === 'MONTHLY'
              ? Number(t.annual_entitlement) / 12
              : Number(t.annual_entitlement);
          if (bal) {
            await client.query('UPDATE public.hr_leave_balances SET accrued=accrued+$1 WHERE id=$2', [accrued, bal.id]);
          } else {
            await client.query(
              'INSERT INTO public.hr_leave_balances(id,tenant_id,employee_id,leave_type_id,year,opening,accrued,used,encashed,adjusted) VALUES($1,$2,$3,$4,$5,0,$6,0,0,0)',
              [uuidV7(), c.tenantId, e.id, t.id, year, accrued],
            );
          }
        }
      }
      return (
        await client.query(
          "INSERT INTO public.hr_leave_accrual_runs(id,tenant_id,year,run_date,status,created_by) VALUES($1,$2,$3,CURRENT_DATE,'COMPLETED',$4) RETURNING *",
          [uuidV7(), c.tenantId, year, c.userId],
        )
      ).rows[0];
    });
  }

  async encashLeave(c: HrContext, employeeId: string, leaveTypeId: string, year: number, days: number, amount: number) {
    await this.auth(c, 'leave_encashment', 'create', true);
    if (!isUuid(employeeId) || !isUuid(leaveTypeId) || days <= 0 || amount < 0) {
      throw new ValidationError('Valid employee, leave type, days and amount are required.');
    }
    return withTenantContext(this.pool, this.tenantKey, c.tenantId, async (client) => {
      const emp = await client.query(
        'SELECT id FROM public.hr_employees WHERE id=$1 AND tenant_id=$2 AND branch_id=$3 AND is_deleted=false',
        [employeeId, c.tenantId, c.branchId],
      );
      if (!emp.rowCount) throw new NotFoundError('Employee not found in current branch.');
      const leaveType = (
        await client.query('SELECT encashable FROM public.hr_leave_types WHERE id=$1 AND tenant_id=$2', [
          leaveTypeId,
          c.tenantId,
        ])
      ).rows[0];
      if (!leaveType) throw new NotFoundError('Leave type not found.');
      if (!leaveType.encashable) {
        throw new ValidationError('This leave type is not encashable.');
      }
      const bal = (
        await client.query(
          'SELECT * FROM public.hr_leave_balances WHERE tenant_id=$1 AND employee_id=$2 AND leave_type_id=$3 AND year=$4 FOR UPDATE',
          [c.tenantId, employeeId, leaveTypeId, year],
        )
      ).rows[0];
      if (!bal) throw new ValidationError('Leave balance is not initialized.');
      const available =
        Number(bal.opening) + Number(bal.accrued) + Number(bal.adjusted) - Number(bal.used) - Number(bal.encashed);
      if (available < days) throw new ValidationError('Insufficient leave balance for encashment.');
      const existing = await client.query(
        `SELECT id FROM public.hr_leave_encashments
          WHERE tenant_id=$1 AND employee_id=$2 AND leave_type_id=$3 AND year=$4
            AND status='PENDING'
          LIMIT 1`,
        [c.tenantId, employeeId, leaveTypeId, year],
      );
      if (existing.rowCount) {
        throw new ConflictError('A pending leave encashment already exists for this employee, type and year.');
      }
      return (
        await client.query(
          "INSERT INTO public.hr_leave_encashments(id,tenant_id,employee_id,leave_type_id,year,days,amount,status) VALUES($1,$2,$3,$4,$5,$6,$7,'PENDING') RETURNING *",
          [uuidV7(), c.tenantId, employeeId, leaveTypeId, year, days, amount],
        )
      ).rows[0];
    });
  }

  async approveLeaveEncashment(c: HrContext, encashmentId: string) {
    await this.auth(c, 'leave_encashment', 'update', true);
    if (!isUuid(encashmentId)) throw new ValidationError('Invalid leave encashment id.');
    return this.tx.runInTransaction(() =>
      withTenantContext(this.pool, this.tenantKey, c.tenantId, async (client) => {
        const encashment = (
          await client.query(
            `SELECT r.*
             FROM public.hr_leave_encashments r
             JOIN public.hr_employees e ON e.id=r.employee_id AND e.tenant_id=r.tenant_id
            WHERE r.id=$1 AND r.tenant_id=$2 AND e.branch_id=$3
            FOR UPDATE OF r`,
            [encashmentId, c.tenantId, c.branchId],
          )
        ).rows[0];
        if (!encashment) throw new NotFoundError('Leave encashment not found.');
        if (encashment.status !== 'PENDING') {
          throw new ValidationError('Only pending leave encashments can be approved.');
        }
        const balance = (
          await client.query(
            `SELECT id,opening,accrued,adjusted,used,encashed
             FROM public.hr_leave_balances
            WHERE tenant_id=$1 AND employee_id=$2 AND leave_type_id=$3 AND year=$4
            FOR UPDATE`,
            [c.tenantId, encashment.employee_id, encashment.leave_type_id, encashment.year],
          )
        ).rows[0];
        if (!balance) throw new ValidationError('Leave balance is not initialized.');
        const available =
          Number(balance.opening) +
          Number(balance.accrued) +
          Number(balance.adjusted) -
          Number(balance.used) -
          Number(balance.encashed);
        if (available < Number(encashment.days)) {
          throw new ValidationError('Insufficient leave balance for encashment.');
        }
        await client.query('UPDATE public.hr_leave_balances SET encashed=encashed+$1 WHERE id=$2', [
          encashment.days,
          balance.id,
        ]);
        await client.query(
          "INSERT INTO public.hr_leave_transactions(id,tenant_id,employee_id,leave_type_id,year,transaction_type,amount,reference_id,created_by) VALUES($1,$2,$3,$4,$5,'ENCASHMENT',$6,$7,$8)",
          [
            uuidV7(),
            c.tenantId,
            encashment.employee_id,
            encashment.leave_type_id,
            encashment.year,
            encashment.days,
            encashment.id,
            c.userId,
          ],
        );
        const approved = (
          await client.query(
            "UPDATE public.hr_leave_encashments SET status='APPROVED',approved_by=$2,approved_at=NOW() WHERE id=$1 AND tenant_id=$3 RETURNING *",
            [encashmentId, c.userId, c.tenantId],
          )
        ).rows[0];
        await this.audit.record(
          {
            tenantId: c.tenantId,
            actorUserId: c.userId,
            action: 'hr.leave_encashment.approved',
            resourceType: 'hr_leave_encashment',
            resourceId: encashmentId,
            outcome: 'success',
            metadata: { days: encashment.days, year: encashment.year },
          },
          { requireTransaction: true },
        );
        return approved;
      }),
    );
  }

  async rejectLeaveEncashment(c: HrContext, encashmentId: string, reason: string) {
    await this.auth(c, 'leave_encashment', 'update', true);
    if (!isUuid(encashmentId) || !reason?.trim()) {
      throw new ValidationError('Valid encashment id and rejection reason are required.');
    }
    return this.tx.runInTransaction(() =>
      withTenantContext(this.pool, this.tenantKey, c.tenantId, async (client) => {
        const encashment = (
          await client.query(
            `SELECT r.id,r.status
             FROM public.hr_leave_encashments r
             JOIN public.hr_employees e ON e.id=r.employee_id AND e.tenant_id=r.tenant_id
            WHERE r.id=$1 AND r.tenant_id=$2 AND e.branch_id=$3
            FOR UPDATE OF r`,
            [encashmentId, c.tenantId, c.branchId],
          )
        ).rows[0];
        if (!encashment) throw new NotFoundError('Leave encashment not found.');
        if (encashment.status !== 'PENDING') {
          throw new ValidationError('Only pending leave encashments can be rejected.');
        }
        const rejected = (
          await client.query(
            "UPDATE public.hr_leave_encashments SET status='REJECTED' WHERE id=$1 AND tenant_id=$2 RETURNING *",
            [encashmentId, c.tenantId],
          )
        ).rows[0];
        await this.audit.record(
          {
            tenantId: c.tenantId,
            actorUserId: c.userId,
            action: 'hr.leave_encashment.rejected',
            resourceType: 'hr_leave_encashment',
            resourceId: encashmentId,
            outcome: 'success',
            metadata: { reason: reason.trim() },
          },
          { requireTransaction: true },
        );
        return rejected;
      }),
    );
  }

  async calculateOvertime(c: HrContext, employeeId: string, attendanceId: string) {
    await this.auth(c, 'overtime_record', 'create', true);
    if (!isUuid(employeeId) || !isUuid(attendanceId)) {
      throw new ValidationError('Valid employee and attendance references are required.');
    }
    return withTenantContext(this.pool, this.tenantKey, c.tenantId, async (client) => {
      const a = (
        await client.query(
          `SELECT a.attendance_date,a.status,a.check_in,a.check_out,a.break_minutes,
                  s.shift_id AS overtime_shift_id,s.overtime_after_minutes
             FROM public.hr_attendance a
             JOIN public.hr_employees e ON e.id = a.employee_id AND e.tenant_id = a.tenant_id
             LEFT JOIN LATERAL (
               SELECT sh.overtime_after_minutes, sh.id AS shift_id
                 FROM public.hr_employee_shifts es
                 JOIN public.hr_shifts sh ON sh.id=es.shift_id AND sh.tenant_id=es.tenant_id
                WHERE es.employee_id=a.employee_id
                  AND es.tenant_id=a.tenant_id
                  AND es.effective_from<=a.attendance_date
                  AND (es.effective_to IS NULL OR es.effective_to>=a.attendance_date)
                  AND sh.status='ACTIVE'
                ORDER BY es.effective_from DESC
                LIMIT 1
             ) s ON true
            WHERE a.id=$1 AND a.employee_id=$2 AND a.tenant_id=$3 AND e.branch_id=$4`,
          [attendanceId, employeeId, c.tenantId, c.branchId],
        )
      ).rows[0];
      if (!a) throw new NotFoundError('Attendance record not found.');
      if (a.status === 'ABSENT') {
        throw new ValidationError('Cannot record overtime for an ABSENT attendance record.');
      }
      if (!a.check_in || !a.check_out) {
        throw new ValidationError('Overtime requires a completed check-in/check-out record.');
      }
      if (!a.overtime_shift_id) {
        throw new ValidationError('Overtime policy is unavailable: attendance is not assigned to a shift.');
      }
      const workedMinutes = Math.max(
        0,
        Math.round((new Date(String(a.check_out)).getTime() - new Date(String(a.check_in)).getTime()) / 60000) -
          Number(a.break_minutes ?? 0),
      );
      const overtimeMinutes = deriveShiftOvertimeMinutes(workedMinutes, Number(a.overtime_after_minutes));
      if (overtimeMinutes <= 0) {
        throw new ValidationError('No overtime is eligible under the configured shift threshold.');
      }
      const existing = await client.query(
        'SELECT id FROM public.hr_overtime_records WHERE tenant_id=$1 AND attendance_id=$2 LIMIT 1',
        [c.tenantId, attendanceId],
      );
      if (existing.rowCount) {
        throw new ValidationError('An overtime record is already recorded for this attendance.');
      }
      return (
        await client.query(
          "INSERT INTO public.hr_overtime_records(id,tenant_id,employee_id,attendance_id,work_date,minutes,rate,amount,status) VALUES($1,$2,$3,$4,$5,$6,0,0,'PENDING') RETURNING *",
          [uuidV7(), c.tenantId, employeeId, attendanceId, a.attendance_date, overtimeMinutes],
        )
      ).rows[0];
    });
  }

  async acceptOffer(c: HrContext, id: string) {
    await this.auth(c, 'job_offer', 'update', true);
    if (!isUuid(id)) throw new ValidationError('Invalid offer id.');
    return withTenantContext(this.pool, this.tenantKey, c.tenantId, async (client) => {
      const q = await client.query(
        `UPDATE public.hr_job_offers o
            SET status='ACCEPTED', accepted_at=NOW()
           FROM public.hr_applications ap
           JOIN public.hr_recruitment_requisitions rq ON rq.id = ap.requisition_id AND rq.tenant_id = ap.tenant_id
           LEFT JOIN public.hr_departments d ON d.id = rq.department_id AND d.tenant_id = rq.tenant_id
          WHERE o.id=$1 AND o.tenant_id=$2 AND o.status IN ('DRAFT','OFFERED','SENT')
            AND ap.id = o.application_id AND ap.tenant_id = o.tenant_id
            AND ap.status NOT IN ('HIRED','REJECTED','WITHDRAWN')
            AND (rq.branch_id = $3 OR (rq.branch_id IS NULL AND (d.id IS NULL OR d.branch_id IS NULL OR d.branch_id = $3)))
          RETURNING o.*`,
        [id, c.tenantId, c.branchId],
      );
      if (!q.rowCount) throw new NotFoundError('Offer not found or not actionable.');
      return q.rows[0];
    });
  }

  async rejectOffer(c: HrContext, id: string, reason?: string) {
    await this.auth(c, 'job_offer', 'update', true);
    if (!isUuid(id)) throw new ValidationError('Invalid offer id.');
    return withTenantContext(this.pool, this.tenantKey, c.tenantId, async (client) => {
      const q = await client.query(
        `UPDATE public.hr_job_offers o
            SET status='REJECTED', rejected_at=NOW(),
                terms = CASE WHEN $4::text IS NULL THEN o.terms ELSE o.terms || jsonb_build_object('rejectionReason', $4::text) END
           FROM public.hr_applications ap
           JOIN public.hr_recruitment_requisitions rq ON rq.id = ap.requisition_id AND rq.tenant_id = ap.tenant_id
           LEFT JOIN public.hr_departments d ON d.id = rq.department_id AND d.tenant_id = rq.tenant_id
          WHERE o.id=$1 AND o.tenant_id=$2 AND o.status IN ('DRAFT','OFFERED','SENT')
            AND ap.id = o.application_id AND ap.tenant_id = o.tenant_id
            AND (rq.branch_id = $3 OR (rq.branch_id IS NULL AND (d.id IS NULL OR d.branch_id IS NULL OR d.branch_id = $3)))
          RETURNING o.*`,
        [id, c.tenantId, c.branchId, reason?.trim() || null],
      );
      if (!q.rowCount) throw new NotFoundError('Offer not found or not actionable.');
      return q.rows[0];
    });
  }

  async completeTraining(c: HrContext, id: string, _score?: number) {
    await this.auth(c, 'training_enrollment', 'update', true);
    if (!isUuid(id)) throw new ValidationError('Invalid enrollment id.');
    return withTenantContext(this.pool, this.tenantKey, c.tenantId, async (client) => {
      const enrollment = await client.query(
        `SELECT en.id
           FROM public.hr_training_enrollments en
           JOIN public.hr_employees e ON e.id=en.employee_id AND e.tenant_id=en.tenant_id
          WHERE en.id=$1 AND en.tenant_id=$2 AND e.branch_id=$3`,
        [id, c.tenantId, c.branchId],
      );
      if (!enrollment.rowCount) throw new NotFoundError('Training enrollment not found.');
      throw new ValidationError(
        'Training completion is blocked until an approved program-specific assessment policy is configured.',
      );
    });
  }

  async createExitSettlement(c: HrContext, employeeId: string, exitRecordId?: string) {
    await this.auth(c, 'payroll_settlement', 'create', true);
    if (!isUuid(employeeId)) throw new ValidationError('Invalid employee id.');
    return withTenantContext(this.pool, this.tenantKey, c.tenantId, async (client) => {
      const emp = await client.query(
        'SELECT id FROM public.hr_employees WHERE id=$1 AND tenant_id=$2 AND branch_id=$3 AND is_deleted=false',
        [employeeId, c.tenantId, c.branchId],
      );
      if (!emp.rowCount) throw new NotFoundError('Employee not found in current branch.');
      const salary = (
        await client.query(
          'SELECT gross_monthly FROM public.hr_employee_salary WHERE tenant_id=$1 AND employee_id=$2 ORDER BY effective_from DESC LIMIT 1',
          [c.tenantId, employeeId],
        )
      ).rows[0];
      const gross = Number(salary?.gross_monthly ?? 0);
      return (
        await client.query(
          "INSERT INTO public.hr_payroll_settlements(id,tenant_id,employee_id,exit_record_id,settlement_date,earnings,deductions,net_amount,status,details) VALUES($1,$2,$3,$4,CURRENT_DATE,$5,0,$5,'CALCULATED',$6) RETURNING *",
          [
            uuidV7(),
            c.tenantId,
            employeeId,
            exitRecordId ?? null,
            gross,
            JSON.stringify({
              source: 'latest_salary',
              note: 'Final settlement is a calculation boundary; statutory/gratuity rules remain configuration-driven.',
            }),
          ],
        )
      ).rows[0];
    });
  }

  async resolveMissingPunch(
    c: HrContext,
    id: string,
    resolution: 'REGULARIZED' | 'ABSENT' | 'OFF' | 'LEAVE',
    reason?: string,
  ) {
    await this.auth(c, 'missing_punch_case', 'update', true);
    if (!isUuid(id)) throw new ValidationError('Invalid missing punch case id.');
    return withTenantContext(this.pool, this.tenantKey, c.tenantId, async (client) => {
      const q = await client.query(
        `UPDATE public.hr_missing_punch_cases m
            SET status='RESOLVED', resolution_type=$1, resolved_at=NOW(), resolved_by=$2, reason=COALESCE($3, m.reason)
           FROM public.hr_employees e
          WHERE m.id=$4 AND m.tenant_id=$5 AND m.status='OPEN'
            AND e.id=m.employee_id AND e.tenant_id=m.tenant_id AND e.branch_id=$6
          RETURNING m.*`,
        [resolution, c.userId, reason ?? null, id, c.tenantId, c.branchId],
      );
      if (!q.rowCount) throw new NotFoundError('Open missing punch case not found.');
      return q.rows[0];
    });
  }

  async importAttendance(
    c: HrContext,
    source: string,
    rows: Array<{ employeeId: string; punchAt: string; direction: 'IN' | 'OUT'; externalReference?: string }>,
  ) {
    await this.auth(c, 'attendance_import_batch', 'create', true);
    await this.auth(c, 'attendance_import_batch', 'update', true);
    const preview = await this.previewAttendanceImport(c, source, rows);
    return this.commitAttendanceImport(c, String(preview.id));
  }

  async previewAttendanceImport(
    c: HrContext,
    source: string,
    rows: Array<{ employeeId: string; punchAt: string; direction: 'IN' | 'OUT'; externalReference?: string }>,
  ) {
    await this.auth(c, 'attendance_import_batch', 'create', true);
    if (!source || !Array.isArray(rows)) throw new ValidationError('Attendance import source and rows are required.');
    return this.tx.runInTransaction(() =>
      withTenantContext(this.pool, this.tenantKey, c.tenantId, async (client) => {
        const batch = (
          await client.query(
            `INSERT INTO public.hr_attendance_import_batches
             (id,tenant_id,branch_id,source,row_count,status,created_by)
           VALUES($1,$2,$3,$4,$5,'PREVIEW',$6)
           RETURNING *`,
            [uuidV7(), c.tenantId, c.branchId, source, rows.length, c.userId],
          )
        ).rows[0];
        let valid = 0;
        let invalid = 0;
        for (const row of rows) {
          await client.query('SAVEPOINT hr_attendance_preview_row');
          try {
            if (!isUuid(row.employeeId) || !row.punchAt || !['IN', 'OUT'].includes(row.direction)) {
              throw new Error('Invalid attendance row');
            }
            const emp = await client.query(
              'SELECT id FROM public.hr_employees WHERE id=$1 AND tenant_id=$2 AND branch_id=$3 AND is_deleted=false',
              [row.employeeId, c.tenantId, c.branchId],
            );
            if (!emp.rowCount) throw new Error('Employee not found in current branch');
            const at = new Date(row.punchAt);
            if (Number.isNaN(at.getTime())) throw new Error('Invalid punch timestamp');
            const duplicatePunch = await client.query(
              'SELECT id FROM public.hr_attendance_punches WHERE tenant_id=$1 AND employee_id=$2 AND direction=$3 AND punched_at=$4 LIMIT 1',
              [c.tenantId, row.employeeId, row.direction, at],
            );
            const providerDuplicate = row.externalReference
              ? (
                  await client.query(
                    `SELECT id FROM public.hr_attendance_punches
                        WHERE tenant_id=$1 AND employee_id=$2 AND direction=$3
                          AND source=$4 AND device_reference=$5
                        LIMIT 1`,
                    [c.tenantId, row.employeeId, row.direction, source, row.externalReference],
                  )
                ).rowCount
              : 0;
            const status = duplicatePunch.rowCount || providerDuplicate ? 'DUPLICATE' : 'VALID';
            await client.query(
              'INSERT INTO public.hr_attendance_import_rows(id,tenant_id,batch_id,employee_id,punch_at,direction,external_reference,status) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',
              [
                uuidV7(),
                c.tenantId,
                batch.id,
                row.employeeId,
                at,
                row.direction,
                row.externalReference ?? null,
                status,
              ],
            );
            await client.query('RELEASE SAVEPOINT hr_attendance_preview_row');
            if (status === 'VALID') valid++;
            else invalid++;
          } catch (e) {
            await client.query('ROLLBACK TO SAVEPOINT hr_attendance_preview_row');
            await client.query('RELEASE SAVEPOINT hr_attendance_preview_row');
            invalid++;
            await client.query(
              "INSERT INTO public.hr_attendance_import_rows(id,tenant_id,batch_id,status,error_message) VALUES($1,$2,$3,'INVALID',$4)",
              [uuidV7(), c.tenantId, batch.id, e instanceof Error ? e.message : 'Invalid row'],
            );
          }
        }
        const previewed = (
          await client.query(
            'UPDATE public.hr_attendance_import_batches SET success_count=$2,error_count=$3,status=$4 WHERE id=$1 RETURNING *',
            [batch.id, valid, invalid, 'PREVIEW'],
          )
        ).rows[0];
        await this.audit.record(
          {
            tenantId: c.tenantId,
            actorUserId: c.userId,
            action: 'hr.attendance.import.previewed',
            resourceType: 'hr_attendance_import_batch',
            resourceId: batch.id,
            outcome: 'success',
            metadata: { validRows: valid, invalidRows: invalid, rowCount: rows.length },
          },
          { requireTransaction: true },
        );
        return previewed;
      }),
    );
  }

  async commitAttendanceImport(c: HrContext, batchId: string) {
    await this.auth(c, 'attendance_import_batch', 'update', true);
    if (!isUuid(batchId)) throw new ValidationError('Invalid attendance import batch id.');
    return this.tx.runInTransaction(() =>
      withTenantContext(this.pool, this.tenantKey, c.tenantId, async (client) => {
        const batch = (
          await client.query(
            `SELECT * FROM public.hr_attendance_import_batches
              WHERE id=$1 AND tenant_id=$2 AND branch_id=$3
              FOR UPDATE`,
            [batchId, c.tenantId, c.branchId],
          )
        ).rows[0];
        if (!batch) throw new NotFoundError('Attendance import batch not found.');
        if (batch.status === 'COMMITTED') return batch;
        if (batch.status !== 'PREVIEW') {
          throw new ValidationError('Only previewed attendance import batches can be committed.');
        }
        const previewRows = (
          await client.query(
            `SELECT id,employee_id,punch_at,direction,external_reference,status
               FROM public.hr_attendance_import_rows
              WHERE tenant_id=$1 AND batch_id=$2
              FOR UPDATE`,
            [c.tenantId, batchId],
          )
        ).rows;
        let committed = 0;
        for (const row of previewRows) {
          if (row.status !== 'VALID' || !row.employee_id || !row.punch_at || !row.direction) continue;
          await client.query('SAVEPOINT hr_attendance_import_commit');
          try {
            const duplicate = await client.query(
              'SELECT id FROM public.hr_attendance_punches WHERE tenant_id=$1 AND employee_id=$2 AND direction=$3 AND punched_at=$4 LIMIT 1',
              [c.tenantId, row.employee_id, row.direction, row.punch_at],
            );
            const providerDuplicate = row.external_reference
              ? (
                  await client.query(
                    `SELECT id FROM public.hr_attendance_punches
                        WHERE tenant_id=$1 AND employee_id=$2 AND direction=$3
                          AND source=$4 AND device_reference=$5
                        LIMIT 1`,
                    [c.tenantId, row.employee_id, row.direction, batch.source, row.external_reference],
                  )
                ).rowCount
              : 0;
            if (duplicate.rowCount || providerDuplicate) {
              await client.query(
                "UPDATE public.hr_attendance_import_rows SET status='DUPLICATE' WHERE id=$1 AND tenant_id=$2",
                [row.id, c.tenantId],
              );
              await client.query('RELEASE SAVEPOINT hr_attendance_import_commit');
              continue;
            }
            await client.query(
              'INSERT INTO public.hr_attendance_punches(id,tenant_id,employee_id,punched_at,direction,source,device_reference) VALUES($1,$2,$3,$4,$5,$6,$7)',
              [
                uuidV7(),
                c.tenantId,
                row.employee_id,
                row.punch_at,
                row.direction,
                batch.source,
                row.external_reference,
              ],
            );
            const date = new Date(row.punch_at).toISOString().slice(0, 10);
            const field = row.direction === 'IN' ? 'check_in' : 'check_out';
            await client.query(
              `INSERT INTO public.hr_attendance(id,tenant_id,employee_id,attendance_date,${field},status,source)
               VALUES($1,$2,$3,$4,$5,'PRESENT',$6)
               ON CONFLICT(tenant_id,employee_id,attendance_date)
               DO UPDATE SET ${field}=EXCLUDED.${field},source=EXCLUDED.source,updated_at=NOW()`,
              [uuidV7(), c.tenantId, row.employee_id, date, row.punch_at, batch.source],
            );
            await client.query(
              "UPDATE public.hr_attendance_import_rows SET status='IMPORTED' WHERE id=$1 AND tenant_id=$2",
              [row.id, c.tenantId],
            );
            await client.query('RELEASE SAVEPOINT hr_attendance_import_commit');
            committed++;
          } catch {
            await client.query('ROLLBACK TO SAVEPOINT hr_attendance_import_commit');
            await client.query('RELEASE SAVEPOINT hr_attendance_import_commit');
            await client.query(
              "UPDATE public.hr_attendance_import_rows SET status='ERROR',error_message='Commit failed' WHERE id=$1 AND tenant_id=$2",
              [row.id, c.tenantId],
            );
          }
        }
        const committedBatch = (
          await client.query(
            'UPDATE public.hr_attendance_import_batches SET success_count=$2,status=$3 WHERE id=$1 RETURNING *',
            [batchId, committed, 'COMMITTED'],
          )
        ).rows[0];
        await this.audit.record(
          {
            tenantId: c.tenantId,
            actorUserId: c.userId,
            action: 'hr.attendance.import.committed',
            resourceType: 'hr_attendance_import_batch',
            resourceId: batchId,
            outcome: 'success',
            metadata: { committedRows: committed },
          },
          { requireTransaction: true },
        );
        return committedBatch;
      }),
    );
  }

  async evaluateAttendance(c: HrContext, attendanceId: string) {
    await this.auth(c, 'attendance', 'update', true);
    if (!isUuid(attendanceId)) throw new ValidationError('Invalid attendance id.');
    return withTenantContext(this.pool, this.tenantKey, c.tenantId, async (client) => {
      const a = (
        await client.query(
          `SELECT a.*, s.start_time, s.end_time, s.grace_minutes, s.overtime_after_minutes
             FROM public.hr_attendance a
             JOIN public.hr_employees e ON e.id=a.employee_id AND e.tenant_id=a.tenant_id
             LEFT JOIN LATERAL (
               SELECT sh.*
                 FROM public.hr_employee_shifts es
                 JOIN public.hr_shifts sh ON sh.id=es.shift_id AND sh.tenant_id=es.tenant_id
                WHERE es.employee_id=a.employee_id
                  AND es.tenant_id=a.tenant_id
                  AND es.effective_from<=a.attendance_date
                  AND (es.effective_to IS NULL OR es.effective_to>=a.attendance_date)
                  AND sh.status='ACTIVE'
                ORDER BY es.effective_from DESC
                LIMIT 1
             ) s ON true
            WHERE a.id=$1 AND a.tenant_id=$2 AND e.branch_id=$3`,
          [attendanceId, c.tenantId, c.branchId],
        )
      ).rows[0];
      if (!a) throw new NotFoundError('Attendance record not found.');
      const old = a.status;
      let status = 'PRESENT';
      if (!a.check_in && !a.check_out) status = 'ABSENT';
      else if (!a.check_in || !a.check_out) status = 'MISSING_PUNCH';
      else if (a.start_time) {
        const actual = new Date(a.check_in).getUTCHours() * 60 + new Date(a.check_in).getUTCMinutes();
        const [h, m] = String(a.start_time).slice(0, 5).split(':').map(Number);
        if (actual > h * 60 + m + Number(a.grace_minutes ?? 0)) status = 'LATE';
      }
      if (a.check_in && a.check_out) {
        const mins = Math.max(
          0,
          Math.round((new Date(a.check_out).getTime() - new Date(a.check_in).getTime()) / 60000) -
            Number(a.break_minutes ?? 0),
        );
        const overtimeMinutes =
          a.overtime_after_minutes && Number(a.overtime_after_minutes) > 0
            ? deriveShiftOvertimeMinutes(mins, Number(a.overtime_after_minutes))
            : 0;
        await client.query(
          'UPDATE public.hr_attendance SET worked_minutes=$1,overtime_minutes=$2,status=$3,updated_at=NOW() WHERE id=$4 AND tenant_id=$5',
          [mins, overtimeMinutes, status, a.id, c.tenantId],
        );
      } else {
        await client.query('UPDATE public.hr_attendance SET status=$1,updated_at=NOW() WHERE id=$2 AND tenant_id=$3', [
          status,
          a.id,
          c.tenantId,
        ]);
      }
      if (old !== status) {
        await client.query(
          "INSERT INTO public.hr_attendance_state_history(id,tenant_id,attendance_id,from_status,to_status,reason,changed_by) VALUES($1,$2,$3,$4,$5,'RULE_EVALUATION',$6)",
          [uuidV7(), c.tenantId, a.id, old, status, c.userId],
        );
      }
      if (status === 'MISSING_PUNCH') {
        await client.query(
          'INSERT INTO public.hr_missing_punch_cases(id,tenant_id,employee_id,attendance_id,attendance_date,missing_direction) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING',
          [uuidV7(), c.tenantId, a.employee_id, a.id, a.attendance_date, a.check_in ? 'OUT' : 'IN'],
        );
      }
      return (await client.query('SELECT * FROM public.hr_attendance WHERE id=$1 AND tenant_id=$2', [a.id, c.tenantId]))
        .rows[0];
    });
  }

  async runLeavePolicy(c: HrContext, year: number) {
    await this.auth(c, 'leave_policy_run', 'create');
    if (!Number.isInteger(year)) throw new ValidationError('Valid year is required.');
    return withTenantContext(this.pool, this.tenantKey, c.tenantId, async (client) => {
      const existingRun = (
        await client.query(
          `SELECT * FROM public.hr_leave_policy_runs
            WHERE tenant_id=$1 AND year=$2 AND status='COMPLETED'
            ORDER BY run_date DESC LIMIT 1`,
          [c.tenantId, year],
        )
      ).rows[0];
      if (existingRun) return existingRun;
      const types = (
        await client.query("SELECT * FROM public.hr_leave_types WHERE tenant_id=$1 AND status='ACTIVE'", [c.tenantId])
      ).rows;
      const employees = (
        await client.query(
          "SELECT id,joining_date FROM public.hr_employees WHERE tenant_id=$1 AND is_deleted=false AND employment_status='ACTIVE'",
          [c.tenantId],
        )
      ).rows;
      for (const e of employees) {
        for (const t of types) {
          const b = (
            await client.query(
              'SELECT * FROM public.hr_leave_balances WHERE tenant_id=$1 AND employee_id=$2 AND leave_type_id=$3 AND year=$4 FOR UPDATE',
              [c.tenantId, e.id, t.id, year],
            )
          ).rows[0];
          if (!b) continue;
          const available = Math.max(
            0,
            Number(b.opening) + Number(b.accrued) - Number(b.used) - Number(b.encashed),
          );
          const derived = deriveCarryForward(available, t.carry_forward_mode, t.carry_forward_limit);
          await client.query(
            `UPDATE public.hr_leave_balances
                SET opening=$1,accrued=0,used=0,encashed=0,adjusted=0,
                    paid_used=0,unpaid_used=0,negative_balance=0
              WHERE id=$2`,
            [derived.carryForward, b.id],
          );
          if (derived.carryForward > 0) {
            await client.query(
              `INSERT INTO public.hr_leave_transactions
                (id,tenant_id,employee_id,leave_type_id,year,transaction_type,amount,reference_id,balance_category,reason,created_by)
               VALUES($1,$2,$3,$4,$5,'CARRY_FORWARD',$6,NULL,'PAID',$7,$8)`,
              [
                uuidV7(),
                c.tenantId,
                e.id,
                t.id,
                year,
                derived.carryForward,
                'Year-end carry-forward',
                c.userId,
              ],
            );
          }
          if (derived.expiry > 0) {
            await client.query(
              `INSERT INTO public.hr_leave_transactions
                (id,tenant_id,employee_id,leave_type_id,year,transaction_type,amount,reference_id,balance_category,reason,created_by)
               VALUES($1,$2,$3,$4,$5,'EXPIRY',$6,NULL,'PAID',$7,$8)`,
              [
                uuidV7(),
                c.tenantId,
                e.id,
                t.id,
                year,
                derived.expiry,
                'Year-end expiry',
                c.userId,
              ],
            );
          }
        }
      }
      return (
        await client.query(
          "INSERT INTO public.hr_leave_policy_runs(id,tenant_id,year,run_date,carry_forward_applied,expiry_applied,status,created_by) VALUES($1,$2,$3,CURRENT_DATE,true,true,'COMPLETED',$4) RETURNING *",
          [uuidV7(), c.tenantId, year, c.userId],
        )
      ).rows[0];
    });
  }

  async validatePayroll(c: HrContext, runId: string) {
    await this.auth(c, 'payroll', 'calculate');
    if (!isUuid(runId)) throw new ValidationError('Invalid payroll run id.');
    return this.tx.runInTransaction(async () =>
      withTenantContext(this.pool, this.tenantKey, c.tenantId, async (client) => {
        const run = (
          await client.query(
            `SELECT r.*,p.period_start,p.period_end
             FROM public.hr_payroll_runs r
             JOIN public.hr_payroll_periods p ON p.id=r.payroll_period_id AND p.tenant_id=r.tenant_id
            WHERE r.id=$1 AND r.tenant_id=$2`,
            [runId, c.tenantId],
          )
        ).rows[0];
        if (!run) throw new NotFoundError('Payroll run not found.');
        const invalidSalaryAssignments = this.invalidPayrollSalaryAssignments(
          await this.payrollEmployeeSalaryAssignments(client, c.tenantId, run.period_start, run.period_end),
        );
        await client.query(
          'DELETE FROM public.hr_payroll_validation_results WHERE payroll_run_id=$1 AND tenant_id=$2',
          [runId, c.tenantId],
        );
        const issues: Array<[string, string, string, string | null]> = [
          ['ERROR', 'ATTENDANCE_POLICY_NOT_CONFIGURED', PAYROLL_ATTENDANCE_POLICY_REQUIRED, null],
        ];
        for (const employee of invalidSalaryAssignments) {
          issues.push([
            'ERROR',
            'SALARY_ASSIGNMENT_INVALID',
            `Exactly one salary assignment must cover the entire payroll period for ${employee.employee_no}.`,
            employee.id,
          ]);
        }
        if (Number(run.net_total) < 0) {
          issues.push(['ERROR', 'NEGATIVE_NET', 'Payroll net total cannot be negative', null]);
        }
        if (
          Number(run.employee_count) !==
          (
            await client.query(
              'SELECT count(*)::int n FROM public.hr_payslips WHERE payroll_run_id=$1 AND tenant_id=$2',
              [runId, c.tenantId],
            )
          ).rows[0].n
        ) {
          issues.push(['ERROR', 'EMPLOYEE_COUNT_MISMATCH', 'Payroll employee count does not match payslips', null]);
        }
        const dup = (
          await client.query(
            'SELECT employee_id,count(*) n FROM public.hr_payslips WHERE payroll_run_id=$1 AND tenant_id=$2 GROUP BY employee_id HAVING count(*)>1',
            [runId, c.tenantId],
          )
        ).rows;
        for (const d of dup) {
          issues.push(['ERROR', 'DUPLICATE_PAYSLIP', 'Duplicate payslip for employee', d.employee_id]);
        }
        for (const x of issues) {
          await client.query(
            'INSERT INTO public.hr_payroll_validation_results(id,tenant_id,payroll_run_id,severity,code,message,employee_id) VALUES($1,$2,$3,$4,$5,$6,$7)',
            [uuidV7(), c.tenantId, runId, ...x],
          );
        }
        if (issues.some((issue) => issue[1] === 'ATTENDANCE_POLICY_NOT_CONFIGURED')) {
          await this.audit.record(
            {
              tenantId: c.tenantId,
              actorUserId: c.userId,
              action: 'hr.payroll.attendance_policy_missing',
              resourceType: 'hr_payroll_run',
              resourceId: runId,
              outcome: 'failure',
              metadata: { reasonCode: 'ATTENDANCE_POLICY_NOT_CONFIGURED', operation: 'validation' },
            },
            { requireTransaction: true },
          );
        }
        const status = issues.some((x) => x[0] === 'ERROR') ? 'FAILED' : 'PASSED';
        await client.query('UPDATE public.hr_payroll_runs SET validation_status=$1 WHERE id=$2 AND tenant_id=$3', [
          status,
          runId,
          c.tenantId,
        ]);
        return { status, issues };
      }),
    );
  }

  async calculateStatutory(c: HrContext, runId: string) {
    await this.auth(c, 'statutory_calculation', 'create');
    if (!isUuid(runId)) throw new ValidationError('Invalid payroll run id.');
    await this.tx.runInTransaction(async () =>
      withTenantContext(this.pool, this.tenantKey, c.tenantId, async (client) => {
        const run = (
          await client.query('SELECT * FROM public.hr_payroll_runs WHERE id=$1 AND tenant_id=$2', [runId, c.tenantId])
        ).rows[0];
        if (!run) throw new NotFoundError('Payroll run not found.');
        if (!['CALCULATED', 'SUBMITTED', 'APPROVED', 'CORRECTION'].includes(String(run.status))) {
          throw new ValidationError(
            'Statutory calculation requires a calculated payroll run that is not closed or reversed.',
          );
        }
        await this.recordMissingPayrollAttendancePolicy(client, c, runId);
      }),
    );
    throw new ValidationError(PAYROLL_ATTENDANCE_POLICY_REQUIRED);
  }

  async reversePayroll(c: HrContext, runId: string, reason: string) {
    await this.auth(c, 'payroll', 'close');
    if (!isUuid(runId) || !reason?.trim()) throw new ValidationError('Payroll run and reversal reason are required.');
    return withTenantContext(this.pool, this.tenantKey, c.tenantId, async (client) => {
      const run = (
        await client.query(
          "SELECT * FROM public.hr_payroll_runs WHERE id=$1 AND tenant_id=$2 AND status='CLOSED' FOR UPDATE",
          [runId, c.tenantId],
        )
      ).rows[0];
      if (!run) throw new ValidationError('Only CLOSED payroll can be reversed.');
      const released = await client.query(
        "SELECT id FROM public.hr_payslips WHERE payroll_run_id=$1 AND tenant_id=$2 AND status='RELEASED' LIMIT 1",
        [runId, c.tenantId],
      );
      if (released.rowCount) {
        throw new ValidationError('Withdraw released payslips explicitly before reversing payroll.');
      }
      const ref = `REV-${runId.slice(0, 8)}-${Date.now()}`;
      const reversal = (
        await client.query(
          "INSERT INTO public.hr_payroll_reversals(id,tenant_id,payroll_run_id,reversal_reference,reason,status,reversed_by,reversed_at) VALUES($1,$2,$3,$4,$5,'REVERSED',$6,NOW()) RETURNING *",
          [uuidV7(), c.tenantId, runId, ref, reason, c.userId],
        )
      ).rows[0];
      await client.query(
        "UPDATE public.hr_payroll_runs SET status='REVERSED',reversed_at=NOW() WHERE id=$1 AND tenant_id=$2",
        [runId, c.tenantId],
      );
      await client.query(
        "UPDATE public.hr_finance_postings SET status='REVERSED',posted_at=COALESCE(posted_at,NOW()) WHERE payroll_run_id=$1 AND tenant_id=$2",
        [runId, c.tenantId],
      );
      return reversal;
    });
  }

  async calculateLeaveWorkingDays(
    c: HrContext,
    employeeId: string,
    startDate: string,
    endDate: string,
  ) {
    await this.auth(c, 'leave_request', 'create', true);
    if (!isUuid(employeeId)) throw new ValidationError('Valid employee is required.');
    const start = assertIsoDate(startDate, 'Leave start date');
    const end = assertIsoDate(endDate, 'Leave end date');
    assertDateOrder(start, end, 'Leave request dates');
    return withTenantContext(this.pool, this.tenantKey, c.tenantId, async (client) => {
      const employee = await client.query(
        'SELECT id FROM public.hr_employees WHERE id=$1 AND tenant_id=$2 AND branch_id=$3 AND is_deleted=false',
        [employeeId, c.tenantId, c.branchId],
      );
      if (!employee.rowCount) throw new NotFoundError('Employee not found in current branch.');
      const assignment = (
        await client.query(
          `SELECT c.weekly_off_days
             FROM public.hr_leave_calendar_assignments a
             JOIN public.hr_leave_calendar_definitions c ON c.id=a.calendar_id AND c.tenant_id=a.tenant_id
            WHERE a.tenant_id=$1 AND a.employee_id=$2 AND a.status='ACTIVE'
               AND a.effective_from<=COALESCE($3::date,$3::date)
               AND (a.effective_to IS NULL OR a.effective_to>=COALESCE($3::date,$3::date))
            ORDER BY a.effective_from DESC LIMIT 1`,
          [c.tenantId, employeeId, start],
        )
      ).rows[0];
      let weeklyOffDays = assignment?.weekly_off_days;
      if (!weeklyOffDays) {
        const shift = (
          await client.query(
            `SELECT s.weekly_off_days
               FROM public.hr_employee_shifts es
               JOIN public.hr_shifts s ON s.id=es.shift_id AND s.tenant_id=es.tenant_id
              WHERE es.tenant_id=$1 AND es.employee_id=$2
                AND es.effective_from<=COALESCE($3::date,$3::date)
                AND (es.effective_to IS NULL OR es.effective_to>=COALESCE($3::date,$3::date))
              ORDER BY es.effective_from DESC LIMIT 1`,
            [c.tenantId, employeeId, start],
          )
        ).rows[0];
        weeklyOffDays = shift?.weekly_off_days;
      }
      const holidays = (
        await client.query(
          `SELECT h.holiday_date::text AS holiday_date
             FROM public.hr_holidays h
            WHERE h.tenant_id=$1
              AND h.holiday_date BETWEEN $2::date AND $3::date
              AND (h.branch_id IS NULL OR h.branch_id=$4)
              AND COALESCE(h.optional_holiday,false)=false
           UNION
           SELECT ch.holiday_date::text AS holiday_date
             FROM public.hr_leave_calendar_holidays ch
             JOIN public.hr_leave_calendar_assignments ca
               ON ca.calendar_id=ch.calendar_id AND ca.tenant_id=ch.tenant_id
            WHERE ch.tenant_id=$1
              AND ca.employee_id=$5
              AND ch.holiday_date BETWEEN $2::date AND $3::date
              AND ch.holiday_type IN ('PUBLIC','RESTRICTED')`,
          [c.tenantId, start, end, c.branchId, employeeId],
        )
      ).rows;
      const workingDays = deriveWorkingLeaveDays(
        start,
        end,
        weeklyOffDays,
        holidays.map((row) => row.holiday_date),
      );
      return { startDate: start, endDate: end, workingDays, holidayCount: holidays.length };
    });
  }

  async leaveCalendar(c: HrContext, startDate: string, endDate: string) {
    await this.auth(c, 'leave_request', 'read', true);
    return withTenantContext(
      this.pool,
      this.tenantKey,
      c.tenantId,
      async (client) =>
        (
          await client.query(
            `SELECT r.id,r.employee_id,r.leave_type_id,r.start_date,r.end_date,r.days,r.status,
                  e.employee_no,e.first_name,e.last_name,t.code leave_code,t.name leave_name
             FROM public.hr_leave_requests r
             JOIN public.hr_employees e ON e.id=r.employee_id AND e.tenant_id=r.tenant_id
             JOIN public.hr_leave_types t ON t.id=r.leave_type_id AND t.tenant_id=r.tenant_id
            WHERE r.tenant_id=$1 AND e.branch_id=$4 AND r.status='APPROVED'
              AND r.start_date<=COALESCE($3,r.start_date) AND r.end_date>=COALESCE($2,r.end_date)
            ORDER BY r.start_date,e.employee_no`,
            [c.tenantId, startDate || null, endDate || null, c.branchId],
          )
        ).rows,
    );
  }

  async analyticsReport(c: HrContext, report: string, startDate?: string, endDate?: string) {
    await this.auth(c, 'analytics', 'read', true);
    return withTenantContext(this.pool, this.tenantKey, c.tenantId, async (client) => {
      const s = startDate || '1900-01-01';
      const e = endDate || '2999-12-31';
      if (report === 'attrition') {
        return (
          await client.query(
            "SELECT date_trunc('month',exit_date)::date month,count(*)::int exits FROM public.hr_employees WHERE tenant_id=$1 AND branch_id=$4 AND exit_date BETWEEN $2 AND $3 GROUP BY 1 ORDER BY 1",
            [c.tenantId, s, e, c.branchId],
          )
        ).rows;
      }
      if (report === 'absenteeism') {
        return (
          await client.query(
            "SELECT a.attendance_date,a.status,count(*)::int count FROM public.hr_attendance a JOIN public.hr_employees e ON e.id=a.employee_id AND e.tenant_id=a.tenant_id WHERE a.tenant_id=$1 AND e.branch_id=$4 AND a.attendance_date BETWEEN $2 AND $3 AND a.status IN ('ABSENT','MISSING_PUNCH') GROUP BY a.attendance_date,a.status ORDER BY a.attendance_date",
            [c.tenantId, s, e, c.branchId],
          )
        ).rows;
      }
      if (report === 'leave_utilization') {
        return (
          await client.query(
            'SELECT t.code,t.name,b.year,b.accrued,b.used,b.encashed,(b.opening+b.accrued+b.adjusted-b.used-b.encashed) available FROM public.hr_leave_balances b JOIN public.hr_employees e ON e.id=b.employee_id AND e.tenant_id=b.tenant_id JOIN public.hr_leave_types t ON t.id=b.leave_type_id AND t.tenant_id=b.tenant_id WHERE b.tenant_id=$1 AND e.branch_id=$2 ORDER BY b.year DESC,t.name',
            [c.tenantId, c.branchId],
          )
        ).rows;
      }
      if (report === 'overtime') {
        return (
          await client.query(
            'SELECT o.employee_id,o.work_date,SUM(o.minutes)::int minutes,SUM(o.amount)::numeric amount FROM public.hr_overtime_records o JOIN public.hr_employees e ON e.id=o.employee_id AND e.tenant_id=o.tenant_id WHERE o.tenant_id=$1 AND e.branch_id=$4 AND o.work_date BETWEEN $2 AND $3 GROUP BY o.employee_id,o.work_date ORDER BY o.work_date',
            [c.tenantId, s, e, c.branchId],
          )
        ).rows;
      }
      if (report === 'payroll_cost') {
        return (
          await client.query(
            'SELECT p.code,r.status,r.gross_total,r.deduction_total,r.net_total FROM public.hr_payroll_runs r JOIN public.hr_payroll_periods p ON p.id=r.payroll_period_id WHERE r.tenant_id=$1 AND p.period_start<=$3 AND p.period_end>=$2 ORDER BY p.period_start',
            [c.tenantId, s, e],
          )
        ).rows;
      }
      if (report === 'headcount') {
        return (
          await client.query(
            'SELECT employment_status,count(*)::int count FROM public.hr_employees WHERE tenant_id=$1 AND branch_id=$2 AND is_deleted=false GROUP BY employment_status',
            [c.tenantId, c.branchId],
          )
        ).rows;
      }
      throw new ValidationError('Unsupported HR analytics report.');
    });
  }

  async finalizeAttendancePeriod(c: HrContext, startDate: string, endDate: string) {
    await this.auth(c, 'attendance', 'update', true);
    const s = assertIsoDate(startDate, 'Start date');
    const e = assertIsoDate(endDate, 'End date');
    if (s > e) throw new ValidationError('Start date cannot be after end date.');
    return withTenantContext(this.pool, this.tenantKey, c.tenantId, async (client) => {
      const missingCount = (
        await client.query(
          `SELECT count(*)::int AS cnt FROM public.hr_attendance a
             JOIN public.hr_employees emp ON emp.id=a.employee_id AND emp.tenant_id=a.tenant_id
            WHERE a.tenant_id=$1 AND emp.branch_id=$4 AND a.attendance_date BETWEEN $2 AND $3 AND a.status='MISSING_PUNCH'`,
          [c.tenantId, s, e, c.branchId],
        )
      ).rows[0].cnt;
      if (missingCount > 0) {
        throw new ValidationError('Resolve all missing-punch attendance records before finalizing the period.');
      }
      const rows = (
        await client.query(
          `SELECT a.id FROM public.hr_attendance a
             JOIN public.hr_employees emp ON emp.id=a.employee_id AND emp.tenant_id=a.tenant_id
            WHERE a.tenant_id=$1 AND emp.branch_id=$4 AND a.attendance_date BETWEEN $2 AND $3 AND a.finalized=false`,
          [c.tenantId, s, e, c.branchId],
        )
      ).rows;
      for (const r of rows) {
        await client.query(
          'UPDATE public.hr_attendance SET finalized=true,updated_at=NOW() WHERE id=$1 AND tenant_id=$2',
          [r.id, c.tenantId],
        );
      }
      return { finalized: rows.length, startDate: s, endDate: e };
    });
  }

  async updateAccess(c: HrContext, employeeId: string, action: 'SUSPEND' | 'REVOKE' | 'RESTORE', reason?: string) {
    await this.auth(c, 'employee', 'grant_access', true);
    if (!isUuid(employeeId)) throw new ValidationError('Invalid employee id.');
    if (!['SUSPEND', 'REVOKE', 'RESTORE'].includes(action)) {
      throw new ValidationError('Invalid access action.');
    }
    const normalizedReason = assertNonEmptyText(reason, 'ERP access change reason');
    if (normalizedReason.length > 500) {
      throw new ValidationError('ERP access change reason must not exceed 500 characters.');
    }
    return withTenantContext(this.pool, this.tenantKey, c.tenantId, async (client) => {
      const e = (
        await client.query(
          `SELECT e.id,e.user_id,e.identity_id,e.employment_status,u.status user_status,
                  tm.id membership_id,tm.status membership_status
             FROM public.hr_employees e
             LEFT JOIN public.users u ON u.id=e.user_id AND u.tenant_id=e.tenant_id
             LEFT JOIN public.tenant_memberships tm ON tm.identity_id=e.identity_id AND tm.tenant_id=e.tenant_id
            WHERE e.id=$1 AND e.tenant_id=$2 AND e.branch_id=$3 AND e.is_deleted=false
            FOR UPDATE OF e`,
          [employeeId, c.tenantId, c.branchId],
        )
      ).rows[0];
      if (!e) throw new NotFoundError('Employee not found.');
      if (!e.user_id || !e.identity_id || !e.membership_id) {
        throw new ValidationError('Employee has no complete ERP access mapping.');
      }
      if (action === 'RESTORE' && ['EXITED', 'TERMINATED', 'RESIGNED'].includes(String(e.employment_status))) {
        throw new ValidationError('Cannot restore ERP access for an exited employee.');
      }
      if (action !== 'RESTORE' && (e.user_status !== 'active' || e.membership_status !== 'active')) {
        throw new ValidationError('Only active tenant ERP access can be suspended or revoked.');
      }
      if (action === 'RESTORE') {
        const previousAction = (
          await client.query(
            `SELECT h.action,
                    h.changed_at=u.updated_at AS user_state_unchanged,
                    h.changed_at=tm.updated_at AS membership_state_unchanged
               FROM public.hr_access_history h
               JOIN public.users u ON u.id=h.user_id AND u.tenant_id=h.tenant_id
               JOIN public.tenant_memberships tm ON tm.id=$3 AND tm.tenant_id=h.tenant_id
              WHERE h.tenant_id=$1 AND h.employee_id=$2 AND h.user_id=$4
              ORDER BY h.changed_at DESC,h.id DESC
              LIMIT 1`,
            [c.tenantId, employeeId, e.membership_id, e.user_id],
          )
        ).rows[0];
        const expectedStatus = 'inactive';
        const expectedMembershipStatus = previousAction?.action === 'SUSPEND' ? 'suspended' : 'revoked';
        if (
          !['SUSPEND', 'REVOKE'].includes(String(previousAction?.action)) ||
          !previousAction.user_state_unchanged ||
          !previousAction.membership_state_unchanged ||
          e.user_status !== expectedStatus ||
          e.membership_status !== expectedMembershipStatus
        ) {
          throw new ValidationError('ERP access can only be restored from an unchanged HR suspension or revocation.');
        }
      }
      const status = action === 'RESTORE' ? 'active' : 'inactive';
      await client.query(
        'UPDATE public.users SET status=$1,updated_at=NOW(),version=version+1 WHERE id=$2 AND tenant_id=$3',
        [status, e.user_id, c.tenantId],
      );
      if (action === 'RESTORE') {
        await client.query(
          `UPDATE public.tenant_memberships
              SET status='active',revoked_at=NULL,suspended_at=NULL,
                  activated_at=COALESCE(activated_at,NOW()),
                  security_version=security_version+1,updated_at=NOW()
            WHERE id=$1 AND tenant_id=$2`,
          [e.membership_id, c.tenantId],
        );
        await client.query(
          'UPDATE public.auth_login_identifiers SET is_active=true WHERE tenant_id=$1 AND user_id=$2',
          [c.tenantId, e.user_id],
        );
      } else {
        const membershipStatus = action === 'SUSPEND' ? 'suspended' : 'revoked';
        await client.query(
          `UPDATE public.tenant_memberships
              SET status=$1,
                  suspended_at=CASE WHEN $1='suspended'::public.membership_status_enum THEN NOW() ELSE NULL END,
                  revoked_at=CASE WHEN $1='revoked'::public.membership_status_enum THEN NOW() ELSE NULL END,
                  security_version=security_version+1,updated_at=NOW()
            WHERE id=$2 AND tenant_id=$3`,
          [membershipStatus, e.membership_id, c.tenantId],
        );
        await client.query(
          'UPDATE public.auth_login_identifiers SET is_active=false WHERE tenant_id=$1 AND user_id=$2',
          [c.tenantId, e.user_id],
        );
        await client.query(
          `UPDATE public.user_sessions
              SET is_active=false,revoked_at=COALESCE(revoked_at,NOW()),
                  logout_at=COALESCE(logout_at,NOW()),termination_reason=$3,
                  updated_at=NOW(),version=version+1
            WHERE tenant_id=$1 AND user_id=$2 AND is_active=true`,
          [c.tenantId, e.user_id, `employee_access_${action.toLowerCase()}`],
        );
      }
      await client.query(
        'INSERT INTO public.hr_access_history(id,tenant_id,employee_id,user_id,action,reason,changed_by) VALUES($1,$2,$3,$4,$5,$6,$7)',
        [uuidV7(), c.tenantId, employeeId, e.user_id, action, normalizedReason, c.userId],
      );
      return { employeeId, userId: e.user_id, action, status };
    });
  }

  async onboardingFromOffer(c: HrContext, offerId: string) {
    await this.auth(c, 'onboarding', 'create', true);
    if (!isUuid(offerId)) throw new ValidationError('Invalid offer id.');
    return this.tx.runInTransaction(() =>
      withTenantContext(this.pool, this.tenantKey, c.tenantId, async (client) => {
        const offer = (
          await client.query(
            `SELECT o.*, a.candidate_id, a.requisition_id, a.status AS application_status,
                  c.name, c.email, c.phone,
                  rq.department_id, rq.position_id, rq.vacancies, rq.branch_id AS req_branch_id, d.branch_id AS dept_branch_id
             FROM public.hr_job_offers o
             JOIN public.hr_applications a ON a.id=o.application_id AND a.tenant_id=o.tenant_id
             JOIN public.hr_recruitment_requisitions rq ON rq.id=a.requisition_id AND rq.tenant_id=a.tenant_id
             LEFT JOIN public.hr_departments d ON d.id=rq.department_id AND d.tenant_id=rq.tenant_id
             JOIN public.hr_candidates c ON c.id=a.candidate_id AND c.tenant_id=a.tenant_id
            WHERE o.id=$1 AND o.tenant_id=$2 AND o.status='ACCEPTED'
              AND (rq.branch_id=$3 OR (rq.branch_id IS NULL AND (d.id IS NULL OR d.branch_id IS NULL OR d.branch_id=$3)))
            FOR UPDATE OF o, a`,
            [offerId, c.tenantId, c.branchId],
          )
        ).rows[0];
        if (!offer) throw new NotFoundError('Accepted offer not found.');
        const existing = (
          await client.query(
            'SELECT * FROM public.hr_applications a WHERE a.id=$1 AND a.tenant_id=$2 AND a.hired_employee_id IS NOT NULL',
            [offer.application_id, c.tenantId],
          )
        ).rows[0];
        if (existing) throw new ValidationError('Candidate is already converted to an employee.');
        const hiredCount = Number(
          (
            await client.query(
              'SELECT count(*)::int AS cnt FROM public.hr_applications WHERE tenant_id=$1 AND requisition_id=$2 AND hired_employee_id IS NOT NULL',
              [c.tenantId, offer.requisition_id],
            )
          ).rows[0].cnt,
        );
        if (offer.vacancies && hiredCount >= Number(offer.vacancies)) {
          throw new ValidationError('Requisition vacancy capacity has already been filled.');
        }
        const branchId = offer.req_branch_id ?? offer.dept_branch_id ?? c.branchId;
        const empNo = await this.allocateOrAdvanceEmployeeNumber(client, c.tenantId, undefined);
        const employee = (
          await client.query(
            "INSERT INTO public.hr_employees(id,tenant_id,branch_id,department_id,position_id,employee_no,first_name,last_name,personal_email,phone,joining_date,employment_status,employment_type) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'ACTIVE','PERMANENT') RETURNING *",
            [
              uuidV7(),
              c.tenantId,
              branchId,
              offer.department_id ?? null,
              offer.position_id ?? null,
              empNo,
              assertNonEmptyText(String(offer.name).split(' ')[0], 'Candidate first name'),
              String(offer.name).split(' ').slice(1).join(' ') || null,
              offer.email,
              offer.phone,
              offer.joining_date ?? new Date().toISOString().slice(0, 10),
            ],
          )
        ).rows[0];
        await client.query(
          "UPDATE public.hr_applications SET status='HIRED',hired_employee_id=$1 WHERE id=$2 AND tenant_id=$3",
          [employee.id, offer.application_id, c.tenantId],
        );
        await this.audit.record(
          {
            tenantId: c.tenantId,
            actorUserId: c.userId,
            action: 'hr.application.status_changed',
            resourceType: 'hr_application',
            resourceId: offer.application_id,
            outcome: 'success',
            metadata: {
              fromStatus: String(offer.application_status),
              toStatus: 'HIRED',
            },
          },
          { requireTransaction: true },
        );
        const onboarding = (
          await client.query(
            "INSERT INTO public.hr_onboarding_records(id,tenant_id,employee_id,checklist,status,started_on) VALUES($1,$2,$3,'[]','OPEN',CURRENT_DATE) RETURNING *",
            [uuidV7(), c.tenantId, employee.id],
          )
        ).rows[0];
        await client.query(
          "INSERT INTO public.hr_employment_history(id,tenant_id,employee_id,effective_from,action,new_value,created_by) VALUES($1,$2,$3,$4,'JOIN',$5,$6)",
          [
            uuidV7(),
            c.tenantId,
            employee.id,
            offer.joining_date ?? new Date().toISOString().slice(0, 10),
            JSON.stringify({ source: 'RECRUITMENT', offerId }),
            c.userId,
          ],
        );
        return {
          employee: await this.filterEmployeeRecord(employee, await this.employeeFieldAccess(c)),
          onboarding,
        };
      }),
    );
  }

  async ess(c: HrContext) {
    await this.authPermission(c, 'ess.profile.read', true);
    const [personal, bank, government, leave, attendancePermission, payslipPermission, requestPermission] =
      await Promise.all([
        this.authorization.hasPermission(c.tenantId, c.userId, 'ess.profile.personal.read'),
        this.authorization.hasPermission(c.tenantId, c.userId, 'ess.profile.bank.read'),
        this.authorization.hasPermission(c.tenantId, c.userId, 'ess.profile.government_id.read'),
        this.authorization.hasPermission(c.tenantId, c.userId, 'ess.leave.read'),
        this.authorization.hasPermission(c.tenantId, c.userId, 'ess.attendance.read'),
        this.authorization.hasPermission(c.tenantId, c.userId, 'ess.payslip.read'),
        this.authorization.hasPermission(c.tenantId, c.userId, 'ess.employee_request.read'),
      ]);
    const result = await withTenantContext(this.pool, this.tenantKey, c.tenantId, async (client) => {
      const employeeId = await this.ownEmployeeId(c, client);
      const personalColumns = personal
        ? ',e.middle_name,e.preferred_name,e.gender,e.date_of_birth::text AS date_of_birth,e.personal_email,e.phone,e.address,e.emergency_contacts'
        : '';
      const sensitiveColumns = `${bank ? ',e.bank_details' : ''}${government ? ',e.statutory_details' : ''}`;
      const employee = (
        await client.query(
          `SELECT e.employee_no,e.first_name,e.last_name,e.work_email,
                  b.name AS branch_name,d.name AS department_name,p.title AS designation,
                  concat_ws(' ',m.first_name,m.last_name) AS reporting_manager,
                  e.joining_date::text AS joining_date,e.employment_type,
                  e.employment_status${personalColumns}${sensitiveColumns}
             FROM public.hr_employees e
             LEFT JOIN public.branches b ON b.id=e.branch_id AND b.tenant_id=e.tenant_id
             LEFT JOIN public.hr_departments d ON d.id=e.department_id AND d.tenant_id=e.tenant_id
             LEFT JOIN public.hr_positions p ON p.id=e.position_id AND p.tenant_id=e.tenant_id
             LEFT JOIN public.hr_employees m ON m.id=e.manager_employee_id AND m.tenant_id=e.tenant_id
            WHERE e.id=$1 AND e.tenant_id=$2 AND e.user_id=$3 AND e.branch_id=$4 AND e.is_deleted=false`,
          [employeeId, c.tenantId, c.userId, c.branchId],
        )
      ).rows[0] as Record<string, unknown> | undefined;
      if (!employee) throw new NotFoundError('No employee profile is linked to this ERP user in the current branch.');
      const profile = { ...employee };
      if (bank) profile.bank_details = maskedProtectedValues(employee.bank_details, /.+/);
      if (government) {
        profile.government_identifiers = maskedProtectedValues(employee.statutory_details, /.+/);
        delete profile.statutory_details;
      }

      const response: Record<string, unknown> = { employee: profile };
      if (leave) {
        response.leaveBalances = (
          await client.query(
            `SELECT b.year,b.opening,b.accrued,b.adjusted,b.used,b.encashed,t.code,t.name
               FROM public.hr_leave_balances b
               JOIN public.hr_leave_types t ON t.id=b.leave_type_id AND t.tenant_id=b.tenant_id
              WHERE b.employee_id=$1 AND b.tenant_id=$2 ORDER BY b.year DESC,t.name`,
            [employeeId, c.tenantId],
          )
        ).rows;
        response.leaveHistory = (
          await client.query(
            `SELECT id,leave_type_id,start_date::text AS start_date,end_date::text AS end_date,
                    days,status,reason,requested_at
               FROM public.hr_leave_requests
              WHERE employee_id=$1 AND tenant_id=$2 ORDER BY requested_at DESC LIMIT 50`,
            [employeeId, c.tenantId],
          )
        ).rows;
      }
      if (attendancePermission) {
        response.attendance = (
          await client.query(
            `SELECT attendance_date::text AS attendance_date,check_in,check_out,status
               FROM public.hr_attendance WHERE employee_id=$1 AND tenant_id=$2
              ORDER BY attendance_date DESC LIMIT 31`,
            [employeeId, c.tenantId],
          )
        ).rows;
        response.shifts = (
          await client.query(
            `SELECT s.name,s.start_time,s.end_time,s.cross_midnight,
                    es.effective_from::text AS effective_from,es.effective_to::text AS effective_to
               FROM public.hr_employee_shifts es
               JOIN public.hr_shifts s ON s.id=es.shift_id AND s.tenant_id=es.tenant_id
              WHERE es.employee_id=$1 AND es.tenant_id=$2 ORDER BY es.effective_from DESC LIMIT 10`,
            [employeeId, c.tenantId],
          )
        ).rows;
      }
      if (payslipPermission) {
        response.payslips = (
          await client.query(
            `SELECT s.id,s.payroll_run_id,p.code AS period_code,p.period_start,p.period_end,
                    s.gross,s.deductions,s.net,s.earnings,s.deduction_details,
                    s.release_version,s.active_document_version AS document_version,
                    COALESCE(cv.display_metadata,'{}'::jsonb) AS display_metadata,s.created_at
               FROM public.hr_payslips s
               JOIN public.hr_payroll_runs r ON r.id=s.payroll_run_id AND r.tenant_id=s.tenant_id
               JOIN public.hr_payroll_periods p ON p.id=r.payroll_period_id AND p.tenant_id=r.tenant_id
               LEFT JOIN public.hr_payslip_correction_versions cv
                 ON cv.tenant_id=s.tenant_id AND cv.payslip_id=s.id
                AND cv.document_version=s.active_document_version AND cv.status='RELEASED'
              WHERE s.employee_id=$1 AND s.tenant_id=$2
                AND s.status='RELEASED' AND r.status='CLOSED'
                AND (s.active_document_version=1 OR cv.id IS NOT NULL)
              ORDER BY p.period_start DESC,s.release_version DESC LIMIT 12`,
            [employeeId, c.tenantId],
          )
        ).rows;
      }
      if (requestPermission) {
        response.requests = (
          await client.query(
            `SELECT id,request_type,payload,status,requested_at,resolved_at
               FROM public.hr_employee_requests
              WHERE employee_id=$1 AND tenant_id=$2 ORDER BY requested_at DESC LIMIT 20`,
            [employeeId, c.tenantId],
          )
        ).rows;
      }
      return { employeeId, response };
    });
    const categories = [
      'profile',
      personal && 'personal',
      bank && 'bank',
      government && 'government',
      leave && 'leave',
      attendancePermission && 'attendance',
      payslipPermission && 'payslip',
      requestPermission && 'employee_requests',
    ]
      .filter(Boolean)
      .join(',');
    await this.auditSensitiveRead(c, 'ess.profile.read', result.employeeId, categories);
    if (payslipPermission) {
      await this.auditSensitiveRead(c, 'ess.payslip.list.read', result.employeeId, 'payslip');
    }
    return result.response;
  }

  async listEssEmployeeRequests(c: HrContext) {
    await this.authPermission(c, 'ess.employee_request.read', true);
    const result = await withTenantContext(this.pool, this.tenantKey, c.tenantId, async (client) => {
      const employeeId = await this.ownEmployeeId(c, client);
      const requests = (
        await client.query(
          `SELECT id,request_type,payload,status,requested_at,resolved_at
             FROM public.hr_employee_requests
            WHERE employee_id=$1 AND tenant_id=$2 ORDER BY requested_at DESC LIMIT 100`,
          [employeeId, c.tenantId],
        )
      ).rows;
      return { employeeId, requests };
    });
    await this.auditSensitiveRead(c, 'ess.employee_request.list.read', result.employeeId, 'employee_requests');
    return result.requests;
  }

  async createEssEmployeeRequest(c: HrContext, input: { requestType: string; payload: Record<string, unknown> }) {
    await this.authPermission(c, 'ess.employee_request.create', true);
    const requestType = input.requestType.trim();
    if (!requestType || requestType.length > 50 || !isRecord(input.payload)) {
      throw new ValidationError('A valid employee request type and payload are required.');
    }
    return this.tx.runInTransaction(async () => {
      const request = await withTenantContext(this.pool, this.tenantKey, c.tenantId, async (client) => {
        const employeeId = await this.ownEmployeeId(c, client);
        const created = (
          await client.query(
            `INSERT INTO public.hr_employee_requests(id,tenant_id,employee_id,request_type,payload)
             VALUES($1,$2,$3,$4,$5::jsonb)
             RETURNING id,request_type,payload,status,requested_at,resolved_at`,
            [uuidV7(), c.tenantId, employeeId, requestType, JSON.stringify(input.payload)],
          )
        ).rows[0];
        await this.audit.record(
          {
            tenantId: c.tenantId,
            actorUserId: c.userId,
            action: 'ess.employee_request.created',
            resourceType: 'hr_employee_request',
            resourceId: created.id,
            outcome: 'success',
            metadata: { fieldCategories: 'employee_requests' },
          },
          { requireTransaction: true },
        );
        return created;
      });
      return request;
    });
  }

  async listManagerEmployees(c: HrContext, page = 1, pageSize = 20, search?: string) {
    await this.authPermission(c, 'hr.manager_employee.read', true);
    if (page < 1 || pageSize < 1 || pageSize > 100) throw new ValidationError('Invalid pagination.');
    const personal = await this.authorization.hasPermission(c.tenantId, c.userId, 'hr.manager_employee.personal.read');
    const result = await withTenantContext(this.pool, this.tenantKey, c.tenantId, async (client) => {
      const managerId = await this.ownEmployeeId(c, client);
      const params: unknown[] = [c.tenantId, c.branchId, managerId];
      let where = 'e.tenant_id=$1 AND e.branch_id=$2 AND e.manager_employee_id=$3 AND e.is_deleted=false';
      if (search?.trim()) {
        params.push(`%${search.trim()}%`);
        where += ` AND (e.employee_no ILIKE $${params.length} OR e.first_name ILIKE $${params.length} OR e.last_name ILIKE $${params.length})`;
      }
      const total = Number(
        (await client.query(`SELECT count(*)::int AS total FROM public.hr_employees e WHERE ${where}`, params)).rows[0]
          .total,
      );
      const limitIndex = params.length + 1;
      const offsetIndex = params.length + 2;
      params.push(pageSize, (page - 1) * pageSize);
      const personalColumns = personal
        ? ',e.date_of_birth,e.personal_email,e.phone,e.address,e.emergency_contacts'
        : '';
      const items = (
        await client.query(
          `SELECT e.id,e.employee_no,e.first_name,e.last_name,e.work_email,e.branch_id,
                  e.department_id,e.position_id,e.joining_date,e.employment_type,e.employment_status${personalColumns}
             FROM public.hr_employees e WHERE ${where}
            ORDER BY e.employee_no LIMIT $${limitIndex}::int OFFSET $${offsetIndex}::int`,
          params,
        )
      ).rows;
      return { managerId, items, total };
    });
    await this.auditSensitiveRead(c, 'hr.manager_employee.list.read', result.managerId, 'direct_reports');
    return { items: result.items, total: result.total };
  }

  async getManagerEmployee(c: HrContext, employeeId: string) {
    await this.authPermission(c, 'hr.manager_employee.read', true);
    if (!isUuid(employeeId)) throw new ValidationError('Invalid employee id.');
    const personal = await this.authorization.hasPermission(c.tenantId, c.userId, 'hr.manager_employee.personal.read');
    const employee = await withTenantContext(this.pool, this.tenantKey, c.tenantId, async (client) => {
      const managerId = await this.ownEmployeeId(c, client);
      const personalColumns = personal
        ? ',e.date_of_birth,e.personal_email,e.phone,e.address,e.emergency_contacts'
        : '';
      const row = (
        await client.query(
          `SELECT e.id,e.employee_no,e.first_name,e.last_name,e.work_email,e.branch_id,
                  e.department_id,e.position_id,e.joining_date,e.employment_type,e.employment_status${personalColumns}
             FROM public.hr_employees e
            WHERE e.id=$1 AND e.tenant_id=$2 AND e.branch_id=$3
              AND e.manager_employee_id=$4 AND e.is_deleted=false`,
          [employeeId, c.tenantId, c.branchId, managerId],
        )
      ).rows[0];
      if (!row) throw new NotFoundError('Employee not found in the manager reporting scope.');
      return { managerId, row };
    });
    await this.auditSensitiveRead(c, 'hr.manager_employee.detail.read', employee.row.id, 'direct_reports');
    return employee.row;
  }

  async complianceSweep(c: HrContext, days = 30) {
    await this.auth(c, 'compliance', 'update', true);
    const horizon = Math.max(0, Math.min(365, days));
    return withTenantContext(this.pool, this.tenantKey, c.tenantId, async (client) => {
      const expiry = (
        await client.query(
          `SELECT d.id,d.employee_id,d.document_type,d.expiry_date
             FROM public.hr_employee_documents d
             JOIN public.hr_employees e ON e.id=d.employee_id AND e.tenant_id=d.tenant_id
            WHERE d.tenant_id=$1 AND e.branch_id=$3
              AND d.expiry_date BETWEEN CURRENT_DATE AND CURRENT_DATE+$2::int
            ORDER BY d.expiry_date`,
          [c.tenantId, horizon, c.branchId],
        )
      ).rows;
      for (const d of expiry) {
        await client.query(
          `INSERT INTO public.hr_compliance_tasks
             (id,tenant_id,employee_id,task_type,source_type,source_id,expiry_date,due_date,status,details)
           VALUES($1,$2,$3,'DOCUMENT_EXPIRY','EMPLOYEE_DOCUMENT',$4,$5,$5,'OPEN',$6)
           ON CONFLICT DO NOTHING`,
          [
            uuidV7(),
            c.tenantId,
            d.employee_id,
            d.id,
            d.expiry_date,
            JSON.stringify({ documentId: d.id, documentType: d.document_type }),
          ],
        );
      }
      const cert = (
        await client.query(
          `SELECT c.id,en.employee_id,c.expires_on
             FROM public.hr_training_certificates c
             JOIN public.hr_training_enrollments en ON en.id=c.enrollment_id AND en.tenant_id=c.tenant_id
             JOIN public.hr_employees emp ON emp.id=en.employee_id AND emp.tenant_id=en.tenant_id
            WHERE c.tenant_id=$1 AND emp.branch_id=$3
              AND c.expires_on BETWEEN CURRENT_DATE AND CURRENT_DATE+$2::int`,
          [c.tenantId, horizon, c.branchId],
        )
      ).rows;
      for (const x of cert) {
        await client.query(
          `INSERT INTO public.hr_compliance_tasks
             (id,tenant_id,employee_id,task_type,source_type,source_id,expiry_date,due_date,status,details)
           VALUES($1,$2,$3,'TRAINING_EXPIRY','TRAINING_CERTIFICATE',$4,$5,$5,'OPEN',$6)
           ON CONFLICT DO NOTHING`,
          [uuidV7(), c.tenantId, x.employee_id, x.id, x.expires_on, JSON.stringify({ certificateId: x.id })],
        );
      }
      return { documents: expiry.length, certificates: cert.length, horizonDays: horizon };
    });
  }

  async createLeaveModification(
    c: HrContext,
    leaveRequestId: string,
    leaveTypeId: string,
    startDate: string,
    endDate: string,
    reason: string,
    segments?: unknown[],
  ) {
    await this.auth(c, 'leave_request', 'update', true);
    if (!isUuid(leaveRequestId) || !isUuid(leaveTypeId)) {
      throw new ValidationError('Valid leave request and leave type are required.');
    }
    const start = assertIsoDate(startDate, 'Modified leave start date');
    const end = assertIsoDate(endDate, 'Modified leave end date');
    assertDateOrder(start, end, 'Modified leave dates');
    const normalizedReason = assertNonEmptyText(reason, 'Modification reason');
    const leaveType = await withTenantContext(this.pool, this.tenantKey, c.tenantId, async (client) => {
      return (
        await client.query(
          "SELECT id FROM public.hr_leave_types WHERE id=$1 AND tenant_id=$2 AND status='ACTIVE'",
          [leaveTypeId, c.tenantId],
        )
      ).rows[0];
    });
    if (!leaveType) throw new NotFoundError('Leave type not found.');
    return this.tx.runInTransaction(() =>
      withTenantContext(this.pool, this.tenantKey, c.tenantId, async (client) => {
        const request = (
          await client.query(
            `SELECT r.* FROM public.hr_leave_requests r
               JOIN public.hr_employees e ON e.id=r.employee_id AND e.tenant_id=r.tenant_id
              WHERE r.id=$1 AND r.tenant_id=$2 AND e.branch_id=$3
              FOR UPDATE OF r`,
            [leaveRequestId, c.tenantId, c.branchId],
          )
        ).rows[0];
        if (!request) throw new NotFoundError('Leave request not found.');
        if (!['PENDING', 'SUBMITTED', 'APPROVED'].includes(String(request.status))) {
          throw new ValidationError('Leave request is not modifiable.');
        }
        const policy = (
          await client.query(
            `SELECT allow_modification,modification_approval_required
               FROM public.hr_leave_policies
              WHERE tenant_id=$1 AND leave_type_id=$2 AND status='ACTIVE'
              ORDER BY effective_from DESC NULLS LAST,created_at DESC LIMIT 1`,
            [c.tenantId, request.leave_type_id],
          )
        ).rows[0];
        if (policy?.allow_modification === false) {
          throw new ValidationError('Leave modification is disabled by policy.');
        }
        const calculation = await this.calculateLeaveWorkingDays(c, String(request.employee_id), start, end);
        let segmentSnapshot: unknown[] = [];
        if (request.is_mixed) {
          if (!Array.isArray(segments) || segments.length === 0) {
            throw new ValidationError('A mixed leave modification requires explicit segments.');
          }
          let segmentTotal = 0;
          for (const rawSegment of segments) {
            if (!rawSegment || typeof rawSegment !== 'object') {
              throw new ValidationError('Mixed leave modification segment is incomplete.');
            }
            const segment = rawSegment as Record<string, unknown>;
            if (!isUuid(String(segment.leave_type_id ?? segment.leaveTypeId ?? ''))) {
              throw new ValidationError('Mixed leave modification segment has an invalid leave type.');
            }
            const segmentDate = assertIsoDate(segment.date ?? segment.segment_date, 'Mixed leave segment date');
            if (segmentDate < start || segmentDate > end) {
              throw new ValidationError('Mixed leave modification segment is outside the modified dates.');
            }
            segmentTotal += Number(segment.duration_days ?? segment.durationDays);
          }
          if (Number(segmentTotal.toFixed(2)) !== Number(calculation.workingDays.toFixed(2))) {
            throw new ValidationError('Modified mixed segments must reconcile with the requested absence duration.');
          }
          segmentSnapshot = segments;
        }
        const row = (
          await client.query(
            `INSERT INTO public.hr_leave_request_modifications
              (id,tenant_id,leave_request_id,employee_id,leave_type_id,start_date,end_date,days,reason,status,requested_by,segment_snapshot)
             VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,'PENDING',$10,$11::jsonb)
             ON CONFLICT (tenant_id,leave_request_id)
             WHERE status='PENDING'
             DO NOTHING
             RETURNING *`,
            [
              uuidV7(),
              c.tenantId,
              leaveRequestId,
              request.employee_id,
              leaveTypeId,
              start,
              end,
              calculation.workingDays,
              normalizedReason,
              c.userId,
              JSON.stringify(segmentSnapshot),
            ],
          )
        ).rows[0];
        if (!row) throw new ConflictError('A pending leave modification already exists.');
        await this.audit.record(
          {
            tenantId: c.tenantId,
            actorUserId: c.userId,
            action: 'hr.leave_request.modification_requested',
            resourceType: 'hr_leave_request_modification',
            resourceId: row.id,
            outcome: 'success',
            metadata: { leaveRequestId, leaveTypeId, startDate: start, endDate: end },
          },
          { requireTransaction: true },
        );
        if (policy?.modification_approval_required === false) {
          await this.approveLeaveModification(c, row.id);
        }
        return row;
      }),
    );
  }

  async approveLeaveModification(c: HrContext, modificationId: string) {
    await this.auth(c, 'leave_request', 'update', true);
    if (!isUuid(modificationId)) throw new ValidationError('Valid modification is required.');
    return this.tx.runInTransaction(() =>
      withTenantContext(this.pool, this.tenantKey, c.tenantId, async (client) => {
        const modification = (
          await client.query(
            'SELECT * FROM public.hr_leave_request_modifications WHERE id=$1 AND tenant_id=$2 AND status=\'PENDING\' FOR UPDATE',
            [modificationId, c.tenantId],
          )
        ).rows[0];
        if (!modification) throw new NotFoundError('Pending leave modification not found.');
        const request = (
          await client.query(
            `SELECT r.* FROM public.hr_leave_requests r
               JOIN public.hr_employees e ON e.id=r.employee_id AND e.tenant_id=r.tenant_id
              WHERE r.id=$1 AND r.tenant_id=$2 AND e.branch_id=$3
              FOR UPDATE OF r`,
            [modification.leave_request_id, c.tenantId, c.branchId],
          )
        ).rows[0];
        if (!request) throw new NotFoundError('Leave request not found.');
        if (String(request.status) === 'APPROVED') {
          if (request.is_mixed) {
            await this.restoreMixedLeaveSegmentsWithClient(
              client,
              c,
              request.id,
              'Approved leave modification',
              'MODIFICATION',
            );
            const snapshot =
              typeof modification.segment_snapshot === 'string'
                ? JSON.parse(modification.segment_snapshot)
                : modification.segment_snapshot;
            if (!Array.isArray(snapshot) || snapshot.length === 0) {
              throw new ValidationError('Approved mixed modification has no segment snapshot.');
            }
            const ordinal = (
              await client.query(
                'SELECT COALESCE(MAX(ordinal),0)::int AS ordinal FROM public.hr_leave_request_segments WHERE tenant_id=$1 AND leave_request_id=$2',
                [c.tenantId, request.id],
              )
            ).rows[0].ordinal as number;
            for (let index = 0; index < snapshot.length; index += 1) {
              const segment = snapshot[index] as Record<string, unknown>;
              await client.query(
                `INSERT INTO public.hr_leave_request_segments
                  (id,tenant_id,leave_request_id,employee_id,leave_type_id,segment_date,duration_kind,duration_days,hourly_start_time,hourly_end_time,ordinal,status)
                 VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'PENDING')`,
                [
                  uuidV7(),
                  c.tenantId,
                  request.id,
                  modification.employee_id,
                  String(segment.leave_type_id ?? segment.leaveTypeId),
                  String(segment.date ?? segment.segment_date),
                  String(segment.duration_kind ?? segment.durationKind).toUpperCase(),
                  Number(segment.duration_days ?? segment.durationDays),
                  segment.hourly_start_time ?? segment.hourlyStartTime ?? null,
                  segment.hourly_end_time ?? segment.hourlyEndTime ?? null,
                  ordinal + index + 1,
                ],
              );
            }
            await client.query(
              `UPDATE public.hr_leave_requests
                  SET leave_type_id=$1,start_date=$2,end_date=$3,days=$4,
                      mixed_leave_segments=$5::jsonb,mixed_leave_types=$6::jsonb
                WHERE id=$7 AND tenant_id=$8`,
              [
                modification.leave_type_id,
                modification.start_date,
                modification.end_date,
                modification.days,
                JSON.stringify(snapshot),
                JSON.stringify([...new Set(snapshot.map((segment: Record<string, unknown>) => String(segment.leave_type_id ?? segment.leaveTypeId)))]),
                request.id,
                c.tenantId,
              ],
            );
            await this.consumeMixedLeaveSegmentsWithClient(client, c, {
              ...request,
              id: request.id,
              is_mixed: true,
            });
          } else {
          const year = new Date(modification.start_date).getUTCFullYear();
          const oldDays = Number(request.days);
          const newDays = Number(modification.days);
          const difference = newDays - oldDays;
          if (difference > 0) {
            const balance = (
              await client.query(
                'SELECT * FROM public.hr_leave_balances WHERE tenant_id=$1 AND employee_id=$2 AND leave_type_id=$3 AND year=$4 FOR UPDATE',
                [c.tenantId, modification.employee_id, modification.leave_type_id, year],
              )
            ).rows[0];
            if (!balance) throw new ValidationError('Leave balance is not initialized.');
            const available =
              Number(balance.opening) + Number(balance.accrued) + Number(balance.adjusted) -
              Number(balance.used) - Number(balance.encashed);
            if (available < difference) throw new ValidationError('Modified leave exceeds available leave balance.');
          }
          await client.query(
            `UPDATE public.hr_leave_balances
                SET used=GREATEST(0,used+$1),
                    paid_used=GREATEST(0,paid_used+$1)
              WHERE tenant_id=$2 AND employee_id=$3 AND leave_type_id=$4 AND year=$5`,
            [difference, c.tenantId, modification.employee_id, modification.leave_type_id, year],
          );
          await client.query(
            `INSERT INTO public.hr_leave_transactions
              (id,tenant_id,employee_id,leave_type_id,year,transaction_type,amount,reference_id,balance_category,reason,created_by)
             VALUES($1,$2,$3,$4,$5,'MODIFICATION',$6,$7,'PAID',$8,$9)`,
            [
              uuidV7(),
              c.tenantId,
              modification.employee_id,
              modification.leave_type_id,
              year,
              difference,
              request.id,
              'Approved leave modification',
              c.userId,
            ],
          );
          }
        }
        await client.query(
          `UPDATE public.hr_leave_requests
              SET leave_type_id=$1,start_date=$2,end_date=$3,days=$4
            WHERE id=$5 AND tenant_id=$6`,
          [
            modification.leave_type_id,
            modification.start_date,
            modification.end_date,
            modification.days,
            request.id,
            c.tenantId,
          ],
        );
        await client.query(
          `UPDATE public.hr_leave_request_modifications
              SET status='APPROVED',reviewed_by=$1,reviewed_at=NOW(),updated_at=NOW()
            WHERE id=$2 AND tenant_id=$3`,
          [c.userId, modificationId, c.tenantId],
        );
        await this.audit.record(
          {
            tenantId: c.tenantId,
            actorUserId: c.userId,
            action: 'hr.leave_request.modification_approved',
            resourceType: 'hr_leave_request_modification',
            resourceId: modificationId,
            outcome: 'success',
          },
          { requireTransaction: true },
        );
        return modification;
      }),
    );
  }

  async rejectLeaveModification(c: HrContext, modificationId: string, reason: string) {
    await this.auth(c, 'leave_request', 'update', true);
    if (!isUuid(modificationId) || !reason?.trim()) {
      throw new ValidationError('Modification and rejection reason are required.');
    }
    return withTenantContext(this.pool, this.tenantKey, c.tenantId, async (client) => {
      const result = await client.query(
        `UPDATE public.hr_leave_request_modifications
            SET status='REJECTED',reason=reason||' | Rejection: '||$1,
                reviewed_by=$2,reviewed_at=NOW(),updated_at=NOW()
          WHERE id=$3 AND tenant_id=$4 AND status='PENDING'
          RETURNING *`,
        [reason.trim(), c.userId, modificationId, c.tenantId],
      );
      if (!result.rowCount) throw new NotFoundError('Pending leave modification not found.');
      await this.audit.record(
        {
          tenantId: c.tenantId,
          actorUserId: c.userId,
          action: 'hr.leave_request.modification_rejected',
          resourceType: 'hr_leave_request_modification',
          resourceId: modificationId,
          outcome: 'success',
          metadata: { reason: reason.trim() },
        },
        { requireTransaction: true },
      );
      return result.rows[0];
    });
  }

  private async restoreMixedLeaveSegmentsWithClient(
    client: PoolClient,
    c: HrContext,
    leaveRequestId: string,
    reason: string,
    transactionType: 'CANCELLATION' | 'MODIFICATION' = 'CANCELLATION',
  ): Promise<void> {
    const segments = (
      await client.query(
        `SELECT * FROM public.hr_leave_request_segments
          WHERE tenant_id=$1 AND leave_request_id=$2
          ORDER BY ordinal FOR UPDATE`,
        [c.tenantId, leaveRequestId],
      )
    ).rows;
    for (const segment of segments) {
      if (String(segment.status) === 'RESTORED') continue;
      if (String(segment.status) !== 'CONSUMED') {
        throw new ValidationError('Mixed leave segment was not consumed and cannot be restored.');
      }
      const segmentDate =
        segment.segment_date instanceof Date
          ? segment.segment_date.toISOString().slice(0, 10)
          : String(segment.segment_date).slice(0, 10);
      const year = new Date(`${segmentDate}T00:00:00Z`).getUTCFullYear();
      const categories = (
        await client.query(
          `SELECT COALESCE(balance_category,'PAID') balance_category,SUM(amount)::numeric category_days
             FROM public.hr_leave_transactions
            WHERE tenant_id=$1 AND reference_id=$2
              AND transaction_type='USAGE'
            GROUP BY balance_category`,
          [c.tenantId, segment.id],
        )
      ).rows as Array<{ balance_category: string; category_days: string }>;
      const paidDays = Number(categories.find((x) => x.balance_category === 'PAID')?.category_days ?? 0);
      const unpaidDays = Number(categories.find((x) => x.balance_category === 'UNPAID')?.category_days ?? 0);
      const negativeDays = Number(categories.find((x) => x.balance_category === 'NEGATIVE')?.category_days ?? 0);
      await client.query(
        `UPDATE public.hr_leave_balances
            SET used=GREATEST(0,used-$1),
                paid_used=GREATEST(0,paid_used-$2),
                unpaid_used=GREATEST(0,unpaid_used-$3),
                negative_balance=GREATEST(0,negative_balance-$4)
          WHERE tenant_id=$5 AND employee_id=$6 AND leave_type_id=$7 AND year=$8`,
        [
          paidDays + unpaidDays + negativeDays,
          paidDays,
          unpaidDays,
          negativeDays,
          c.tenantId,
          segment.employee_id,
          segment.leave_type_id,
          year,
        ],
      );
      for (const [category, amount] of [
        ['PAID', paidDays],
        ['NEGATIVE', negativeDays],
        ['UNPAID', unpaidDays],
      ] as Array<[string, number]>) {
        if (amount <= 0) continue;
        await client.query(
          `INSERT INTO public.hr_leave_transactions
            (id,tenant_id,employee_id,leave_type_id,year,transaction_type,amount,reference_id,reason,balance_category,created_by)
           VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
          [
            uuidV7(),
            c.tenantId,
            segment.employee_id,
            segment.leave_type_id,
            year,
            transactionType,
            amount,
            segment.id,
            reason,
            category,
            c.userId,
          ],
        );
      }
      await client.query(
        `UPDATE public.hr_leave_request_segments
           SET status='RESTORED',updated_at=NOW()
         WHERE id=$1 AND tenant_id=$2 AND status='CONSUMED'`,
        [segment.id, c.tenantId],
      );
    }
  }

  async cancelLeave(c: HrContext, id: string, reason: string) {
    await this.auth(c, 'leave_cancellation', 'create', true);
    if (!isUuid(id) || !reason?.trim()) {
      throw new ValidationError('Leave request and cancellation reason are required.');
    }
    return withTenantContext(this.pool, this.tenantKey, c.tenantId, async (client) => {
      const req = (
        await client.query(
          `SELECT r.* FROM public.hr_leave_requests r
             JOIN public.hr_employees e ON e.id=r.employee_id AND e.tenant_id=r.tenant_id
            WHERE r.id=$1 AND r.tenant_id=$2 AND e.branch_id=$3
            FOR UPDATE OF r, e`,
          [id, c.tenantId, c.branchId],
        )
      ).rows[0];
      if (!req) throw new NotFoundError('Leave request not found.');
      if (!['APPROVED', 'PENDING', 'SUBMITTED'].includes(req.status)) {
        throw new ValidationError('Leave request is not cancellable.');
      }
      if (req.status === 'APPROVED') {
        if (req.is_mixed) {
          await this.restoreMixedLeaveSegmentsWithClient(client, c, id, reason);
        } else {
        const year = new Date(req.start_date).getUTCFullYear();
        const categories = (
          await client.query(
            `SELECT COALESCE(balance_category,'PAID') balance_category,SUM(amount)::numeric category_days
               FROM public.hr_leave_transactions
              WHERE tenant_id=$1 AND reference_id=$2 AND transaction_type='USAGE'
              GROUP BY balance_category`,
            [c.tenantId, id],
          )
        ).rows as Array<{ balance_category: string; category_days: string }>;
        const paidDays = Number(categories.find((x) => x.balance_category === 'PAID')?.category_days ?? 0);
        const unpaidDays = Number(categories.find((x) => x.balance_category === 'UNPAID')?.category_days ?? 0);
        const negativeDays = Number(categories.find((x) => x.balance_category === 'NEGATIVE')?.category_days ?? 0);
        await client.query(
          `UPDATE public.hr_leave_balances
              SET used=GREATEST(0,used-$1),
                  paid_used=GREATEST(0,paid_used-$2),
                  unpaid_used=GREATEST(0,unpaid_used-$3),
                  negative_balance=GREATEST(0,negative_balance-$4)
            WHERE tenant_id=$5 AND employee_id=$6 AND leave_type_id=$7 AND year=$8`,
          [paidDays + unpaidDays + negativeDays, paidDays, unpaidDays, negativeDays, c.tenantId, req.employee_id, req.leave_type_id, year],
        );
        for (const [category, amount] of [
          ['PAID', paidDays],
          ['NEGATIVE', negativeDays],
          ['UNPAID', unpaidDays],
        ] as Array<[string, number]>) {
          if (amount <= 0) continue;
          await client.query(
            `INSERT INTO public.hr_leave_transactions
              (id,tenant_id,employee_id,leave_type_id,year,transaction_type,amount,reference_id,reason,balance_category,created_by)
             VALUES($1,$2,$3,$4,$5,'CANCELLATION',$6,$7,$8,$9,$10)`,
            [uuidV7(), c.tenantId, req.employee_id, req.leave_type_id, year, amount, id, reason, category, c.userId],
          );
        }
        }
      }
      await client.query(
        "UPDATE public.hr_leave_requests SET status='CANCELLED',cancelled_at=NOW() WHERE id=$1 AND tenant_id=$2",
        [id, c.tenantId],
      );
      return (
        await client.query(
          "INSERT INTO public.hr_leave_cancellations(id,tenant_id,leave_request_id,reason,status,approved_by,approved_at) VALUES($1,$2,$3,$4,'APPROVED',$5,NOW()) RETURNING *",
          [uuidV7(), c.tenantId, id, reason, c.userId],
        )
      ).rows[0];
    });
  }
}
