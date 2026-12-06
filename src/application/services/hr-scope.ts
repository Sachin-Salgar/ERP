import { validate as isUuid } from 'uuid';
import type { PoolClient } from 'pg';
import { NotFoundError, ValidationError } from '../../domain/errors.js';

/** Authoritative HR resource scope, table, permission, and sensitivity metadata. */

export type HrResourceScope =
  | 'branch_strict'
  | 'branch_nullable'
  | 'employee'
  | 'employee_nullable'
  | 'attendance_import_batch'
  | 'employee_via_attendance'
  | 'employee_via_leave_request'
  | 'employee_via_enrollment'
  | 'org_via_department'
  | 'org_via_department_or_division'
  | 'org_via_section'
  | 'requisition_branch'
  | 'org_via_requisition'
  | 'org_via_requisition_nullable'
  | 'org_via_opening_requisition'
  | 'org_via_application'
  | 'org_via_application_nullable'
  | 'org_via_interview'
  | 'tenant_wide';

export interface HrResourceMetadata {
  table: string;
  resource: string;
  scope: HrResourceScope;
  employeeSpecific: boolean;
  sensitive: boolean;
  softDelete?: boolean;
  updatedAt?: boolean;
  supportsDelete?: boolean;
  readOnlyGeneric?: boolean;
  searchColumns: readonly string[];
  parentFk?: string;
}

export const HR_RESOURCE_REGISTRY: Record<string, HrResourceMetadata> = {
  // Direct branch-scoped (strict)
  employees: {
    table: 'hr_employees',
    resource: 'employee',
    scope: 'branch_strict',
    employeeSpecific: true,
    sensitive: true,
    softDelete: true,
    updatedAt: true,
    supportsDelete: true,
    searchColumns: ['t.employee_no', 't.first_name', 't.last_name', 't.work_email'],
  },
  headcountPlans: {
    table: 'hr_headcount_plans',
    resource: 'headcount_plan',
    scope: 'branch_strict',
    employeeSpecific: false,
    sensitive: false,
    searchColumns: ['t.fiscal_year', 't.status'],
  },

  // Direct branch-scoped (nullable for tenant-shared org units/holidays/batches)
  departments: {
    table: 'hr_departments',
    resource: 'department',
    scope: 'branch_nullable',
    employeeSpecific: false,
    sensitive: false,
    softDelete: true,
    updatedAt: true,
    supportsDelete: true,
    searchColumns: ['t.code', 't.name'],
  },
  divisions: {
    table: 'hr_divisions',
    resource: 'division',
    scope: 'branch_nullable',
    employeeSpecific: false,
    sensitive: false,
    supportsDelete: true,
    updatedAt: true,
    searchColumns: ['t.code', 't.name'],
  },
  holidays: {
    table: 'hr_holidays',
    resource: 'holiday',
    scope: 'branch_nullable',
    employeeSpecific: false,
    sensitive: false,
    searchColumns: ['t.name'],
  },
  attendanceImportBatches: {
    table: 'hr_attendance_import_batches',
    resource: 'attendance_import_batch',
    scope: 'branch_nullable',
    employeeSpecific: false,
    sensitive: false,
    searchColumns: ['t.source', 't.status'],
  },

  // Org & recruitment branch-derived
  positions: {
    table: 'hr_positions',
    resource: 'position',
    scope: 'org_via_department',
    employeeSpecific: false,
    sensitive: false,
    softDelete: true,
    updatedAt: true,
    supportsDelete: true,
    searchColumns: ['t.code', 't.title'],
    parentFk: 'department_id',
  },
  sections: {
    table: 'hr_sections',
    resource: 'section',
    scope: 'org_via_department_or_division',
    employeeSpecific: false,
    sensitive: false,
    supportsDelete: true,
    updatedAt: true,
    searchColumns: ['t.code', 't.name'],
  },
  teams: {
    table: 'hr_teams',
    resource: 'team',
    scope: 'org_via_section',
    employeeSpecific: false,
    sensitive: false,
    supportsDelete: true,
    updatedAt: true,
    searchColumns: ['t.code', 't.name'],
    parentFk: 'section_id',
  },
  requisitions: {
    table: 'hr_recruitment_requisitions',
    resource: 'recruitment_requisition',
    scope: 'requisition_branch',
    employeeSpecific: false,
    sensitive: false,
    searchColumns: ['t.requisition_no', 't.title', 't.status'],
    parentFk: 'department_id',
  },
  jobOpenings: {
    table: 'hr_job_openings',
    resource: 'job_opening',
    scope: 'org_via_requisition_nullable',
    employeeSpecific: false,
    sensitive: false,
    searchColumns: ['t.opening_code', 't.title', 't.status'],
    parentFk: 'requisition_id',
  },
  applications: {
    table: 'hr_applications',
    resource: 'application',
    scope: 'org_via_opening_requisition',
    employeeSpecific: false,
    sensitive: true,
    searchColumns: ['t.status'],
    parentFk: 'job_opening_id',
  },
  candidateScreenings: {
    table: 'hr_candidate_screenings',
    resource: 'candidate_screening',
    scope: 'org_via_application_nullable',
    employeeSpecific: false,
    sensitive: true,
    searchColumns: ['t.status'],
    parentFk: 'application_id',
  },
  interviews: {
    table: 'hr_interviews',
    resource: 'interview',
    scope: 'org_via_application',
    employeeSpecific: false,
    sensitive: true,
    searchColumns: ['t.interview_type', 't.result'],
    parentFk: 'application_id',
  },
  interviewEvaluations: {
    table: 'hr_interview_evaluations',
    resource: 'interview_evaluation',
    scope: 'org_via_interview',
    employeeSpecific: false,
    sensitive: true,
    searchColumns: ['t.recommendation'],
    parentFk: 'interview_id',
  },
  jobOffers: {
    table: 'hr_job_offers',
    resource: 'job_offer',
    scope: 'org_via_application',
    employeeSpecific: false,
    sensitive: true,
    searchColumns: ['t.offer_no', 't.status'],
    parentFk: 'application_id',
  },

  // Employee-scoped (direct employee_id NOT NULL -> branch derived from hr_employees.branch_id)
  employmentHistory: {
    table: 'hr_employment_history',
    resource: 'employment_history',
    scope: 'employee',
    employeeSpecific: true,
    sensitive: true,
    searchColumns: ['t.action', 't.notes'],
    parentFk: 'employee_id',
  },
  employeeSkills: {
    table: 'hr_employee_skills',
    resource: 'employee_skill',
    scope: 'employee',
    employeeSpecific: true,
    sensitive: false,
    searchColumns: ['t.skill_code', 't.skill_name'],
    parentFk: 'employee_id',
  },
  employeeDocuments: {
    table: 'hr_employee_documents',
    resource: 'employee_document',
    scope: 'employee',
    employeeSpecific: true,
    sensitive: true,
    searchColumns: ['t.document_type', 't.document_reference', 't.status'],
    parentFk: 'employee_id',
  },
  employeeRelations: {
    table: 'hr_employee_relations',
    resource: 'employee_relation',
    scope: 'employee',
    employeeSpecific: true,
    sensitive: true,
    readOnlyGeneric: true,
    searchColumns: ['t.case_type', 't.subject', 't.status'],
    parentFk: 'employee_id',
  },
  exitRecords: {
    table: 'hr_exit_records',
    resource: 'exit_record',
    scope: 'employee',
    employeeSpecific: true,
    sensitive: true,
    searchColumns: ['t.exit_type', 't.final_settlement_status'],
    parentFk: 'employee_id',
  },
  onboarding: {
    table: 'hr_onboarding_records',
    resource: 'onboarding',
    scope: 'employee',
    employeeSpecific: true,
    sensitive: false,
    searchColumns: ['t.status'],
    parentFk: 'employee_id',
  },
  accessHistory: {
    table: 'hr_access_history',
    resource: 'access_history',
    scope: 'employee',
    employeeSpecific: true,
    sensitive: true,
    readOnlyGeneric: true,
    searchColumns: ['t.action', 't.reason'],
    parentFk: 'employee_id',
  },
  employeeShifts: {
    table: 'hr_employee_shifts',
    resource: 'employee_shift',
    scope: 'employee',
    employeeSpecific: true,
    sensitive: false,
    searchColumns: [],
    parentFk: 'employee_id',
  },
  attendance: {
    table: 'hr_attendance',
    resource: 'attendance',
    scope: 'employee',
    employeeSpecific: true,
    sensitive: false,
    updatedAt: true,
    searchColumns: ['t.status', 't.source'],
    parentFk: 'employee_id',
  },
  punches: {
    table: 'hr_attendance_punches',
    resource: 'punch',
    scope: 'employee',
    employeeSpecific: true,
    sensitive: false,
    searchColumns: ['t.direction', 't.source'],
    parentFk: 'employee_id',
  },
  attendanceCorrections: {
    table: 'hr_attendance_corrections',
    resource: 'attendance_correction',
    scope: 'employee',
    employeeSpecific: true,
    sensitive: false,
    searchColumns: ['t.status', 't.reason'],
    parentFk: 'employee_id',
  },
  attendanceRegularizations: {
    table: 'hr_attendance_regularizations',
    resource: 'attendance_regularization',
    scope: 'employee',
    employeeSpecific: true,
    sensitive: false,
    searchColumns: ['t.status', 't.reason'],
    parentFk: 'employee_id',
  },
  overtimeRecords: {
    table: 'hr_overtime_records',
    resource: 'overtime_record',
    scope: 'employee',
    employeeSpecific: true,
    sensitive: true,
    searchColumns: ['t.status'],
    parentFk: 'employee_id',
  },
  wfhRequests: {
    table: 'hr_wfh_requests',
    resource: 'wfh_request',
    scope: 'employee',
    employeeSpecific: true,
    sensitive: false,
    searchColumns: ['t.status', 't.reason'],
    parentFk: 'employee_id',
  },
  businessTravelRequests: {
    table: 'hr_business_travel_requests',
    resource: 'business_travel_request',
    scope: 'employee',
    employeeSpecific: true,
    sensitive: false,
    searchColumns: ['t.destination', 't.status'],
    parentFk: 'employee_id',
  },
  missingPunchCases: {
    table: 'hr_missing_punch_cases',
    resource: 'missing_punch_case',
    scope: 'employee',
    employeeSpecific: true,
    sensitive: false,
    searchColumns: ['t.missing_direction', 't.status'],
    parentFk: 'employee_id',
  },
  leaveBalances: {
    table: 'hr_leave_balances',
    resource: 'leave_balance',
    scope: 'employee',
    employeeSpecific: true,
    sensitive: false,
    readOnlyGeneric: true,
    searchColumns: [],
    parentFk: 'employee_id',
  },
  leaveTransactions: {
    table: 'hr_leave_transactions',
    resource: 'leave_transaction',
    scope: 'employee',
    employeeSpecific: true,
    sensitive: false,
    readOnlyGeneric: true,
    searchColumns: ['t.transaction_type'],
    parentFk: 'employee_id',
  },
  leaveRequests: {
    table: 'hr_leave_requests',
    resource: 'leave_request',
    scope: 'employee',
    employeeSpecific: true,
    sensitive: false,
    searchColumns: ['t.status', 't.reason'],
    parentFk: 'employee_id',
  },
  leaveRequestModifications: {
    table: 'hr_leave_request_modifications',
    resource: 'leave_request_modification',
    scope: 'employee',
    employeeSpecific: true,
    sensitive: false,
    readOnlyGeneric: true,
    searchColumns: ['t.status', 't.reason'],
    parentFk: 'employee_id',
  },
  leaveEncashments: {
    table: 'hr_leave_encashments',
    resource: 'leave_encashment',
    scope: 'employee',
    employeeSpecific: true,
    sensitive: true,
    searchColumns: ['t.status'],
    parentFk: 'employee_id',
  },
  employeeSalary: {
    table: 'hr_employee_salary',
    resource: 'employee_salary',
    scope: 'employee',
    employeeSpecific: true,
    sensitive: true,
    searchColumns: ['t.currency'],
    parentFk: 'employee_id',
  },
  payslips: {
    table: 'hr_payslips',
    resource: 'payslip',
    scope: 'employee',
    employeeSpecific: true,
    sensitive: true,
    searchColumns: ['t.status'],
    parentFk: 'employee_id',
  },
  payrollAdjustments: {
    table: 'hr_payroll_adjustments',
    resource: 'payroll_adjustment',
    scope: 'employee',
    employeeSpecific: true,
    sensitive: true,
    searchColumns: ['t.adjustment_type', 't.description'],
    parentFk: 'employee_id',
  },
  payrollLoans: {
    table: 'hr_payroll_loans',
    resource: 'payroll_loan',
    scope: 'employee',
    employeeSpecific: true,
    sensitive: true,
    searchColumns: ['t.loan_type', 't.status'],
    parentFk: 'employee_id',
  },
  payrollReimbursements: {
    table: 'hr_payroll_reimbursements',
    resource: 'payroll_reimbursement',
    scope: 'employee',
    employeeSpecific: true,
    sensitive: true,
    searchColumns: ['t.category', 't.status'],
    parentFk: 'employee_id',
  },
  payrollStatutoryDeclarations: {
    table: 'hr_payroll_statutory_declarations',
    resource: 'payroll_statutory_declaration',
    scope: 'employee',
    employeeSpecific: true,
    sensitive: true,
    searchColumns: ['t.fiscal_year', 't.declaration_type', 't.status'],
    parentFk: 'employee_id',
  },
  payrollSettlements: {
    table: 'hr_payroll_settlements',
    resource: 'payroll_settlement',
    scope: 'employee',
    employeeSpecific: true,
    sensitive: true,
    searchColumns: ['t.status'],
    parentFk: 'employee_id',
  },
  statutoryCalculations: {
    table: 'hr_statutory_calculations',
    resource: 'statutory_calculation',
    scope: 'employee',
    employeeSpecific: true,
    sensitive: true,
    searchColumns: [],
    parentFk: 'employee_id',
  },
  performanceReviews: {
    table: 'hr_performance_reviews',
    resource: 'performance_review',
    scope: 'employee',
    employeeSpecific: true,
    sensitive: true,
    searchColumns: ['t.status'],
    parentFk: 'employee_id',
  },
  performanceGoals: {
    table: 'hr_performance_goals',
    resource: 'performance_goal',
    scope: 'employee',
    employeeSpecific: true,
    sensitive: false,
    searchColumns: ['t.title', 't.status'],
    parentFk: 'employee_id',
  },
  performanceFeedback: {
    table: 'hr_performance_feedback',
    resource: 'performance_feedback',
    scope: 'employee',
    employeeSpecific: true,
    sensitive: true,
    searchColumns: ['t.feedback_type'],
    parentFk: 'employee_id',
  },
  developmentPlans: {
    table: 'hr_development_plans',
    resource: 'development_plan',
    scope: 'employee',
    employeeSpecific: true,
    sensitive: false,
    searchColumns: ['t.title', 't.status'],
    parentFk: 'employee_id',
  },
  promotionRecords: {
    table: 'hr_promotion_records',
    resource: 'promotion_record',
    scope: 'employee',
    employeeSpecific: true,
    sensitive: true,
    searchColumns: ['t.status'],
    parentFk: 'employee_id',
  },
  trainingRecords: {
    table: 'hr_training_records',
    resource: 'training_record',
    scope: 'employee',
    employeeSpecific: true,
    sensitive: false,
    searchColumns: ['t.status', 't.result'],
    parentFk: 'employee_id',
  },
  trainingEnrollments: {
    table: 'hr_training_enrollments',
    resource: 'training_enrollment',
    scope: 'employee',
    employeeSpecific: true,
    sensitive: false,
    searchColumns: ['t.status'],
    parentFk: 'employee_id',
  },
  employeeRequests: {
    table: 'hr_employee_requests',
    resource: 'employee_request',
    scope: 'employee',
    employeeSpecific: true,
    sensitive: false,
    searchColumns: ['t.request_type', 't.status'],
    parentFk: 'employee_id',
  },
  policyAcknowledgements: {
    table: 'hr_policy_acknowledgements',
    resource: 'policy_acknowledgement',
    scope: 'employee',
    employeeSpecific: true,
    sensitive: false,
    searchColumns: ['t.policy_code', 't.status'],
    parentFk: 'employee_id',
  },
  grievances: {
    table: 'hr_grievances',
    resource: 'grievance',
    scope: 'employee',
    employeeSpecific: true,
    sensitive: true,
    searchColumns: ['t.grievance_no', 't.subject', 't.status'],
    parentFk: 'employee_id',
  },
  warnings: {
    table: 'hr_warnings',
    resource: 'warning',
    scope: 'employee',
    employeeSpecific: true,
    sensitive: true,
    searchColumns: ['t.subject', 't.severity', 't.status'],
    parentFk: 'employee_id',
  },
  disciplinaryActions: {
    table: 'hr_disciplinary_actions',
    resource: 'disciplinary_action',
    scope: 'employee',
    employeeSpecific: true,
    sensitive: true,
    searchColumns: ['t.action_type', 't.status'],
    parentFk: 'employee_id',
  },
  employeeAgreements: {
    table: 'hr_employee_agreements',
    resource: 'employee_agreement',
    scope: 'employee',
    employeeSpecific: true,
    sensitive: true,
    searchColumns: ['t.agreement_type', 't.status'],
    parentFk: 'employee_id',
  },
  exitInterviews: {
    table: 'hr_exit_interviews',
    resource: 'exit_interview',
    scope: 'employee',
    employeeSpecific: true,
    sensitive: true,
    searchColumns: ['t.reason'],
    parentFk: 'employee_id',
  },

  // Employee-nullable (branch-scoped when employee_id is present; tenant-wide when employee_id IS NULL)
  shiftCalendars: {
    table: 'hr_shift_calendars',
    resource: 'shift_calendar',
    scope: 'employee_nullable',
    employeeSpecific: true,
    sensitive: false,
    searchColumns: ['t.status'],
    parentFk: 'employee_id',
  },
  compliance: {
    table: 'hr_compliance_records',
    resource: 'compliance',
    scope: 'employee_nullable',
    employeeSpecific: true,
    sensitive: true,
    searchColumns: ['t.record_type', 't.title', 't.status'],
    parentFk: 'employee_id',
  },
  complianceTasks: {
    table: 'hr_compliance_tasks',
    resource: 'compliance_task',
    scope: 'employee_nullable',
    employeeSpecific: true,
    sensitive: false,
    searchColumns: ['t.task_type', 't.status'],
    parentFk: 'employee_id',
  },
  investigations: {
    table: 'hr_investigations',
    resource: 'investigation',
    scope: 'employee_nullable',
    employeeSpecific: true,
    sensitive: true,
    searchColumns: ['t.case_no', 't.status'],
    parentFk: 'employee_id',
  },
  attendanceImportRows: {
    table: 'hr_attendance_import_rows',
    resource: 'attendance_import_row',
    scope: 'attendance_import_batch',
    employeeSpecific: true,
    sensitive: true,
    readOnlyGeneric: true,
    searchColumns: ['t.status'],
  },
  payrollValidationResults: {
    table: 'hr_payroll_validation_results',
    resource: 'payroll_validation_result',
    scope: 'employee_nullable',
    employeeSpecific: true,
    sensitive: true,
    searchColumns: ['t.severity', 't.code', 't.message'],
    parentFk: 'employee_id',
  },

  // Employee-scoped via parent FK
  attendanceStateHistory: {
    table: 'hr_attendance_state_history',
    resource: 'attendance_state_history',
    scope: 'employee_via_attendance',
    employeeSpecific: true,
    sensitive: false,
    searchColumns: ['t.to_status', 't.reason'],
    parentFk: 'attendance_id',
  },
  leaveCancellations: {
    table: 'hr_leave_cancellations',
    resource: 'leave_cancellation',
    scope: 'employee_via_leave_request',
    employeeSpecific: true,
    sensitive: false,
    searchColumns: ['t.status', 't.reason'],
    parentFk: 'leave_request_id',
  },
  trainingAssessments: {
    table: 'hr_training_assessments',
    resource: 'training_assessment',
    scope: 'employee_via_enrollment',
    employeeSpecific: true,
    sensitive: false,
    searchColumns: ['t.remarks'],
    parentFk: 'enrollment_id',
  },
  trainingCertificates: {
    table: 'hr_training_certificates',
    resource: 'training_certificate',
    scope: 'employee_via_enrollment',
    employeeSpecific: true,
    sensitive: false,
    searchColumns: ['t.certificate_no', 't.status'],
    parentFk: 'enrollment_id',
  },

  // Legitimately tenant-wide configuration, catalogs, and enterprise-wide runs
  legalEntities: {
    table: 'hr_legal_entities',
    resource: 'legal_entity',
    scope: 'tenant_wide',
    employeeSpecific: false,
    sensitive: false,
    readOnlyGeneric: true,
    searchColumns: ['t.code', 't.name'],
  },
  businessUnits: {
    table: 'hr_business_units',
    resource: 'business_unit',
    scope: 'tenant_wide',
    employeeSpecific: false,
    sensitive: false,
    supportsDelete: true,
    updatedAt: true,
    searchColumns: ['t.code', 't.name'],
  },
  grades: {
    table: 'hr_grades',
    resource: 'grade',
    scope: 'tenant_wide',
    employeeSpecific: false,
    sensitive: true,
    searchColumns: ['t.code', 't.name'],
  },
  shifts: {
    table: 'hr_shifts',
    resource: 'shift',
    scope: 'tenant_wide',
    employeeSpecific: false,
    sensitive: false,
    softDelete: true,
    updatedAt: true,
    supportsDelete: true,
    searchColumns: ['t.code', 't.name'],
  },
  attendanceRules: {
    table: 'hr_attendance_rules',
    resource: 'attendance_rule',
    scope: 'tenant_wide',
    employeeSpecific: false,
    sensitive: false,
    searchColumns: ['t.code', 't.name'],
  },
  leaveTypes: {
    table: 'hr_leave_types',
    resource: 'leave_type',
    scope: 'tenant_wide',
    employeeSpecific: false,
    sensitive: false,
    searchColumns: ['t.code', 't.name'],
  },
  leavePolicies: {
    table: 'hr_leave_policies',
    resource: 'leave_policy',
    scope: 'tenant_wide',
    employeeSpecific: false,
    sensitive: false,
    searchColumns: ['t.name', 't.status'],
  },
  leaveCalendarDefinitions: {
    table: 'hr_leave_calendar_definitions',
    resource: 'leave_calendar',
    scope: 'tenant_wide',
    employeeSpecific: false,
    sensitive: false,
    updatedAt: true,
    supportsDelete: true,
    searchColumns: ['t.code', 't.name', 't.scope_type'],
  },
  leaveCalendarAssignments: {
    table: 'hr_leave_calendar_assignments',
    resource: 'leave_calendar_assignment',
    scope: 'employee',
    employeeSpecific: true,
    sensitive: false,
    searchColumns: ['t.status'],
    parentFk: 'employee_id',
  },
  leaveCalendarHolidays: {
    table: 'hr_leave_calendar_holidays',
    resource: 'leave_calendar_holiday',
    scope: 'tenant_wide',
    employeeSpecific: false,
    sensitive: false,
    searchColumns: ['t.name', 't.holiday_type'],
  },
  leaveAccrualRuns: {
    table: 'hr_leave_accrual_runs',
    resource: 'leave_accrual_run',
    scope: 'tenant_wide',
    employeeSpecific: false,
    sensitive: false,
    searchColumns: ['t.status'],
  },
  leavePolicyRuns: {
    table: 'hr_leave_policy_runs',
    resource: 'leave_policy_run',
    scope: 'tenant_wide',
    employeeSpecific: false,
    sensitive: false,
    searchColumns: ['t.status'],
  },
  salaryComponents: {
    table: 'hr_salary_components',
    resource: 'salary_component',
    scope: 'tenant_wide',
    employeeSpecific: false,
    sensitive: false,
    searchColumns: ['t.code', 't.name'],
  },
  salaryStructures: {
    table: 'hr_salary_structures',
    resource: 'salary_structure',
    scope: 'tenant_wide',
    employeeSpecific: false,
    sensitive: false,
    searchColumns: ['t.code', 't.name'],
  },
  statutoryRules: {
    table: 'hr_statutory_rules',
    resource: 'statutory_rule',
    scope: 'tenant_wide',
    employeeSpecific: false,
    sensitive: false,
    searchColumns: ['t.code', 't.name'],
  },
  payrollPeriods: {
    table: 'hr_payroll_periods',
    resource: 'payroll_period',
    scope: 'tenant_wide',
    employeeSpecific: false,
    sensitive: true,
    searchColumns: ['t.code', 't.status'],
  },
  payrollRuns: {
    table: 'hr_payroll_runs',
    resource: 'payroll_run',
    scope: 'tenant_wide',
    employeeSpecific: false,
    sensitive: true,
    searchColumns: ['t.status'],
  },
  payrollReversals: {
    table: 'hr_payroll_reversals',
    resource: 'payroll_reversal',
    scope: 'tenant_wide',
    employeeSpecific: false,
    sensitive: true,
    searchColumns: ['t.reversal_reference', 't.status'],
  },
  financePostings: {
    table: 'hr_finance_postings',
    resource: 'finance_posting',
    scope: 'tenant_wide',
    employeeSpecific: false,
    sensitive: true,
    searchColumns: ['t.posting_reference', 't.status'],
  },
  candidates: {
    table: 'hr_candidates',
    resource: 'candidate',
    scope: 'tenant_wide',
    employeeSpecific: false,
    sensitive: true,
    searchColumns: ['t.candidate_no', 't.name', 't.email'],
  },
  performanceCycles: {
    table: 'hr_performance_cycles',
    resource: 'performance_cycle',
    scope: 'tenant_wide',
    employeeSpecific: false,
    sensitive: false,
    searchColumns: ['t.code', 't.name'],
  },
  competencies: {
    table: 'hr_competencies',
    resource: 'competency',
    scope: 'tenant_wide',
    employeeSpecific: false,
    sensitive: false,
    searchColumns: ['t.code', 't.name'],
  },
  ratingScales: {
    table: 'hr_rating_scales',
    resource: 'rating_scale',
    scope: 'tenant_wide',
    employeeSpecific: false,
    sensitive: false,
    searchColumns: ['t.code', 't.name'],
  },
  trainingPrograms: {
    table: 'hr_training_programs',
    resource: 'training_program',
    scope: 'tenant_wide',
    employeeSpecific: false,
    sensitive: false,
    searchColumns: ['t.code', 't.name'],
  },
  trainingCatalog: {
    table: 'hr_training_catalog',
    resource: 'training_catalog',
    scope: 'tenant_wide',
    employeeSpecific: false,
    sensitive: false,
    searchColumns: ['t.code', 't.name'],
  },
  trainingBatches: {
    table: 'hr_training_batches',
    resource: 'training_batch',
    scope: 'tenant_wide',
    employeeSpecific: false,
    sensitive: false,
    searchColumns: ['t.batch_code', 't.status'],
  },
};

export function requiresBranchContext(scope: HrResourceScope): boolean {
  return scope !== 'tenant_wide';
}

export function buildHrScopePredicate(scope: HrResourceScope, branchParam: string): string | null {
  switch (scope) {
    case 'tenant_wide':
      return null;
    case 'branch_strict':
      return `t.branch_id = ${branchParam}`;
    case 'branch_nullable':
      return `(t.branch_id IS NULL OR t.branch_id = ${branchParam})`;
    case 'employee':
      return `EXISTS (SELECT 1 FROM public.hr_employees e WHERE e.id = t.employee_id AND e.tenant_id = t.tenant_id AND e.branch_id = ${branchParam})`;
    case 'employee_nullable':
      return `(t.employee_id IS NULL OR EXISTS (SELECT 1 FROM public.hr_employees e WHERE e.id = t.employee_id AND e.tenant_id = t.tenant_id AND e.branch_id = ${branchParam}))`;
    case 'attendance_import_batch':
      return `EXISTS (SELECT 1 FROM public.hr_attendance_import_batches b WHERE b.id = t.batch_id AND b.tenant_id = t.tenant_id AND b.branch_id = ${branchParam})`;
    case 'employee_via_attendance':
      return `EXISTS (SELECT 1 FROM public.hr_attendance a JOIN public.hr_employees e ON e.id = a.employee_id AND e.tenant_id = a.tenant_id WHERE a.id = t.attendance_id AND a.tenant_id = t.tenant_id AND e.branch_id = ${branchParam})`;
    case 'employee_via_leave_request':
      return `EXISTS (SELECT 1 FROM public.hr_leave_requests lr JOIN public.hr_employees e ON e.id = lr.employee_id AND e.tenant_id = lr.tenant_id WHERE lr.id = t.leave_request_id AND lr.tenant_id = t.tenant_id AND e.branch_id = ${branchParam})`;
    case 'employee_via_enrollment':
      return `EXISTS (SELECT 1 FROM public.hr_training_enrollments en JOIN public.hr_employees e ON e.id = en.employee_id AND e.tenant_id = en.tenant_id WHERE en.id = t.enrollment_id AND en.tenant_id = t.tenant_id AND e.branch_id = ${branchParam})`;
    case 'org_via_department':
      return `(t.department_id IS NULL OR EXISTS (SELECT 1 FROM public.hr_departments d WHERE d.id = t.department_id AND d.tenant_id = t.tenant_id AND (d.branch_id IS NULL OR d.branch_id = ${branchParam})))`;
    case 'org_via_department_or_division':
      return `((t.department_id IS NULL OR EXISTS (SELECT 1 FROM public.hr_departments d WHERE d.id = t.department_id AND d.tenant_id = t.tenant_id AND (d.branch_id IS NULL OR d.branch_id = ${branchParam}))) AND (t.division_id IS NULL OR EXISTS (SELECT 1 FROM public.hr_divisions v WHERE v.id = t.division_id AND v.tenant_id = t.tenant_id AND (v.branch_id IS NULL OR v.branch_id = ${branchParam}))))`;
    case 'org_via_section':
      return `(t.section_id IS NULL OR EXISTS (SELECT 1 FROM public.hr_sections s LEFT JOIN public.hr_departments d ON d.id = s.department_id AND d.tenant_id = s.tenant_id LEFT JOIN public.hr_divisions v ON v.id = s.division_id AND v.tenant_id = s.tenant_id WHERE s.id = t.section_id AND s.tenant_id = t.tenant_id AND (d.id IS NULL OR d.branch_id IS NULL OR d.branch_id = ${branchParam}) AND (v.id IS NULL OR v.branch_id IS NULL OR v.branch_id = ${branchParam})))`;
    case 'requisition_branch':
      return `(t.branch_id = ${branchParam} OR (t.branch_id IS NULL AND (t.department_id IS NULL OR EXISTS (SELECT 1 FROM public.hr_departments d WHERE d.id = t.department_id AND d.tenant_id = t.tenant_id AND (d.branch_id IS NULL OR d.branch_id = ${branchParam})))))`;
    case 'org_via_requisition':
      return `EXISTS (SELECT 1 FROM public.hr_recruitment_requisitions rq LEFT JOIN public.hr_departments d ON d.id = rq.department_id AND d.tenant_id = rq.tenant_id WHERE rq.id = t.requisition_id AND rq.tenant_id = t.tenant_id AND (rq.branch_id = ${branchParam} OR (rq.branch_id IS NULL AND (d.id IS NULL OR d.branch_id IS NULL OR d.branch_id = ${branchParam}))))`;
    case 'org_via_requisition_nullable':
      return `(t.requisition_id IS NULL OR EXISTS (SELECT 1 FROM public.hr_recruitment_requisitions rq LEFT JOIN public.hr_departments d ON d.id = rq.department_id AND d.tenant_id = rq.tenant_id WHERE rq.id = t.requisition_id AND rq.tenant_id = t.tenant_id AND (rq.branch_id = ${branchParam} OR (rq.branch_id IS NULL AND (d.id IS NULL OR d.branch_id IS NULL OR d.branch_id = ${branchParam})))))`;
    case 'org_via_opening_requisition':
      return `EXISTS (SELECT 1 FROM public.hr_recruitment_requisitions rq LEFT JOIN public.hr_departments d ON d.id = rq.department_id AND d.tenant_id = rq.tenant_id LEFT JOIN public.hr_job_openings jo ON jo.id = t.job_opening_id AND jo.tenant_id = t.tenant_id WHERE rq.id = COALESCE(jo.requisition_id, t.requisition_id) AND rq.tenant_id = t.tenant_id AND (rq.branch_id = ${branchParam} OR (rq.branch_id IS NULL AND (d.id IS NULL OR d.branch_id IS NULL OR d.branch_id = ${branchParam}))))`;
    case 'org_via_application':
      return `EXISTS (SELECT 1 FROM public.hr_applications ap JOIN public.hr_recruitment_requisitions rq ON rq.id = ap.requisition_id AND rq.tenant_id = ap.tenant_id LEFT JOIN public.hr_departments d ON d.id = rq.department_id AND d.tenant_id = rq.tenant_id WHERE ap.id = t.application_id AND ap.tenant_id = t.tenant_id AND (rq.branch_id = ${branchParam} OR (rq.branch_id IS NULL AND (d.id IS NULL OR d.branch_id IS NULL OR d.branch_id = ${branchParam}))))`;
    case 'org_via_application_nullable':
      return `(t.application_id IS NULL OR EXISTS (SELECT 1 FROM public.hr_applications ap JOIN public.hr_recruitment_requisitions rq ON rq.id = ap.requisition_id AND rq.tenant_id = ap.tenant_id LEFT JOIN public.hr_departments d ON d.id = rq.department_id AND d.tenant_id = rq.tenant_id WHERE ap.id = t.application_id AND ap.tenant_id = t.tenant_id AND (rq.branch_id = ${branchParam} OR (rq.branch_id IS NULL AND (d.id IS NULL OR d.branch_id IS NULL OR d.branch_id = ${branchParam})))))`;
    case 'org_via_interview':
      return `EXISTS (SELECT 1 FROM public.hr_interviews iv JOIN public.hr_applications ap ON ap.id = iv.application_id AND ap.tenant_id = iv.tenant_id JOIN public.hr_recruitment_requisitions rq ON rq.id = ap.requisition_id AND rq.tenant_id = ap.tenant_id LEFT JOIN public.hr_departments d ON d.id = rq.department_id AND d.tenant_id = rq.tenant_id WHERE iv.id = t.interview_id AND iv.tenant_id = t.tenant_id AND (rq.branch_id = ${branchParam} OR (rq.branch_id IS NULL AND (d.id IS NULL OR d.branch_id IS NULL OR d.branch_id = ${branchParam}))))`;
  }
}

function requireValidUuid(value: unknown, field: string): string {
  if (typeof value !== 'string' || !isUuid(value)) {
    throw new ValidationError(`Invalid ${field} UUID.`);
  }
  return value;
}

async function assertHrHierarchyEdgeIsAcyclic(
  client: PoolClient,
  tenantId: string,
  recordId: string,
  parentId: string,
  table: 'hr_departments' | 'hr_employees' | 'hr_positions',
  parentColumn: 'manager_employee_id' | 'parent_id' | 'reports_to_position_id',
): Promise<void> {
  await client.query('SELECT pg_advisory_xact_lock(hashtext($1), hashtext($2))', [tenantId, `hr-hierarchy-${table}`]);
  const hierarchy = await client.query<{ creates_cycle: boolean }>(
    `WITH RECURSIVE hierarchy AS (
       SELECT node.id,
              node.${parentColumn},
              ARRAY[node.id]::uuid[] AS visited,
              node.id = $3::uuid AS creates_cycle
         FROM public.${table} node
        WHERE node.id = $1 AND node.tenant_id = $2
       UNION ALL
       SELECT parent.id,
              parent.${parentColumn},
              hierarchy.visited || parent.id,
              parent.id = ANY(hierarchy.visited) OR parent.id = $3::uuid
         FROM hierarchy
         JOIN public.${table} parent
           ON parent.id = hierarchy.${parentColumn}
          AND parent.tenant_id = $2
        WHERE hierarchy.${parentColumn} IS NOT NULL
          AND NOT hierarchy.creates_cycle
     )
     SELECT COALESCE(bool_or(creates_cycle), false) AS creates_cycle
       FROM hierarchy`,
    [parentId, tenantId, recordId],
  );
  if (hierarchy.rows[0]?.creates_cycle) {
    throw new ValidationError('This hierarchy assignment would create a cycle.');
  }
}

export async function validateHrParentReferences(
  client: PoolClient,
  tenantId: string,
  branchId: string | null | undefined,
  meta: HrResourceMetadata,
  input: Record<string, unknown>,
  recordId?: string,
): Promise<void> {
  if (input.employee_id !== undefined && input.employee_id !== null) {
    const employeeId = requireValidUuid(input.employee_id, 'employee_id');
    const params: unknown[] = [employeeId, tenantId];
    let sql = 'SELECT id FROM public.hr_employees WHERE id = $1 AND tenant_id = $2 AND is_deleted = false';
    if (branchId && (meta.scope === 'employee' || meta.scope === 'employee_nullable')) {
      params.push(branchId);
      sql += ' AND branch_id = $3';
    }
    const found = await client.query(sql, params);
    if (!found.rowCount) {
      throw new NotFoundError('Employee not found in current branch.');
    }
  }

  if (input.manager_employee_id !== undefined && input.manager_employee_id !== null) {
    const managerId = requireValidUuid(input.manager_employee_id, 'manager_employee_id');
    const managerParams: unknown[] = [managerId, tenantId];
    let managerSql = 'SELECT id FROM public.hr_employees WHERE id = $1 AND tenant_id = $2 AND is_deleted = false';
    if (meta.table === 'hr_employees' && branchId) {
      managerParams.push(branchId);
      managerSql += ' AND branch_id = $3';
    }
    const found = await client.query(managerSql, managerParams);
    if (!found.rowCount) {
      throw new NotFoundError(
        meta.table === 'hr_employees' && branchId
          ? 'Manager employee not found in current branch.'
          : 'Manager employee not found.',
      );
    }
    if (recordId) {
      await assertHrHierarchyEdgeIsAcyclic(
        client,
        tenantId,
        recordId,
        managerId,
        'hr_employees',
        'manager_employee_id',
      );
    }
  }

  if (input.attendance_id !== undefined && input.attendance_id !== null) {
    const attendanceId = requireValidUuid(input.attendance_id, 'attendance_id');
    const params: unknown[] = [attendanceId, tenantId];
    let sql =
      'SELECT a.id FROM public.hr_attendance a JOIN public.hr_employees e ON e.id = a.employee_id AND e.tenant_id = a.tenant_id WHERE a.id = $1 AND a.tenant_id = $2';
    if (branchId) {
      params.push(branchId);
      sql += ' AND e.branch_id = $3';
    }
    const found = await client.query(sql, params);
    if (!found.rowCount) {
      throw new NotFoundError('Attendance record not found in current branch.');
    }
  }

  if (input.leave_request_id !== undefined && input.leave_request_id !== null) {
    const leaveRequestId = requireValidUuid(input.leave_request_id, 'leave_request_id');
    const params: unknown[] = [leaveRequestId, tenantId];
    let sql =
      'SELECT r.id FROM public.hr_leave_requests r JOIN public.hr_employees e ON e.id = r.employee_id AND e.tenant_id = r.tenant_id WHERE r.id = $1 AND r.tenant_id = $2';
    if (branchId) {
      params.push(branchId);
      sql += ' AND e.branch_id = $3';
    }
    const found = await client.query(sql, params);
    if (!found.rowCount) {
      throw new NotFoundError('Leave request not found in current branch.');
    }
  }

  if (input.enrollment_id !== undefined && input.enrollment_id !== null) {
    const enrollmentId = requireValidUuid(input.enrollment_id, 'enrollment_id');
    const params: unknown[] = [enrollmentId, tenantId];
    let sql =
      'SELECT en.id FROM public.hr_training_enrollments en JOIN public.hr_employees e ON e.id = en.employee_id AND e.tenant_id = en.tenant_id WHERE en.id = $1 AND en.tenant_id = $2';
    if (branchId) {
      params.push(branchId);
      sql += ' AND e.branch_id = $3';
    }
    const found = await client.query(sql, params);
    if (!found.rowCount) {
      throw new NotFoundError('Training enrollment not found in current branch.');
    }
  }

  if (input.department_id !== undefined && input.department_id !== null) {
    const departmentId = requireValidUuid(input.department_id, 'department_id');
    const params: unknown[] = [departmentId, tenantId];
    let sql =
      'SELECT id FROM public.hr_departments WHERE id = $1 AND tenant_id = $2 AND COALESCE(is_deleted, false) = false';
    if (branchId) {
      params.push(branchId);
      sql += ' AND (branch_id IS NULL OR branch_id = $3)';
    }
    const found = await client.query(sql, params);
    if (!found.rowCount) {
      throw new NotFoundError('Department not found in current branch.');
    }
  }

  if (input.division_id !== undefined && input.division_id !== null) {
    const divisionId = requireValidUuid(input.division_id, 'division_id');
    const params: unknown[] = [divisionId, tenantId];
    let sql = 'SELECT id FROM public.hr_divisions WHERE id = $1 AND tenant_id = $2';
    if (branchId) {
      params.push(branchId);
      sql += ' AND (branch_id IS NULL OR branch_id = $3)';
    }
    const found = await client.query(sql, params);
    if (!found.rowCount) {
      throw new NotFoundError('Division not found in current branch.');
    }
  }

  if (input.section_id !== undefined && input.section_id !== null) {
    const sectionId = requireValidUuid(input.section_id, 'section_id');
    const params: unknown[] = [sectionId, tenantId];
    let sql = `SELECT s.id FROM public.hr_sections s
      LEFT JOIN public.hr_departments d ON d.id = s.department_id AND d.tenant_id = s.tenant_id
      LEFT JOIN public.hr_divisions v ON v.id = s.division_id AND v.tenant_id = s.tenant_id
      WHERE s.id = $1 AND s.tenant_id = $2`;
    if (branchId) {
      params.push(branchId);
      sql +=
        ' AND (d.id IS NULL OR d.branch_id IS NULL OR d.branch_id = $3) AND (v.id IS NULL OR v.branch_id IS NULL OR v.branch_id = $3)';
    }
    const found = await client.query(sql, params);
    if (!found.rowCount) {
      throw new NotFoundError('Section not found in current branch.');
    }
  }

  if (input.position_id !== undefined && input.position_id !== null) {
    const positionId = requireValidUuid(input.position_id, 'position_id');
    const params: unknown[] = [positionId, tenantId];
    let sql = `SELECT p.id FROM public.hr_positions p
      LEFT JOIN public.hr_departments d ON d.id = p.department_id AND d.tenant_id = p.tenant_id
      WHERE p.id = $1 AND p.tenant_id = $2 AND COALESCE(p.is_deleted, false) = false`;
    if (branchId) {
      params.push(branchId);
      sql += ' AND (d.id IS NULL OR d.branch_id IS NULL OR d.branch_id = $3)';
    }
    const found = await client.query(sql, params);
    if (!found.rowCount) {
      throw new NotFoundError('Position not found in current branch.');
    }
  }

  if (input.requisition_id !== undefined && input.requisition_id !== null) {
    const requisitionId = requireValidUuid(input.requisition_id, 'requisition_id');
    const params: unknown[] = [requisitionId, tenantId];
    let sql = `SELECT rq.id FROM public.hr_recruitment_requisitions rq
      LEFT JOIN public.hr_departments d ON d.id = rq.department_id AND d.tenant_id = rq.tenant_id
      WHERE rq.id = $1 AND rq.tenant_id = $2`;
    if (branchId) {
      params.push(branchId);
      sql +=
        ' AND (rq.branch_id = $3 OR (rq.branch_id IS NULL AND (d.id IS NULL OR d.branch_id IS NULL OR d.branch_id = $3)))';
    }
    const found = await client.query(sql, params);
    if (!found.rowCount) {
      throw new NotFoundError('Recruitment requisition not found in current branch.');
    }
  }

  if (input.job_opening_id !== undefined && input.job_opening_id !== null) {
    const openingId = requireValidUuid(input.job_opening_id, 'job_opening_id');
    const params: unknown[] = [openingId, tenantId];
    let sql = `SELECT jo.id FROM public.hr_job_openings jo
      JOIN public.hr_recruitment_requisitions rq ON rq.id = jo.requisition_id AND rq.tenant_id = jo.tenant_id
      LEFT JOIN public.hr_departments d ON d.id = rq.department_id AND d.tenant_id = rq.tenant_id
      WHERE jo.id = $1 AND jo.tenant_id = $2`;
    if (branchId) {
      params.push(branchId);
      sql +=
        ' AND (rq.branch_id = $3 OR (rq.branch_id IS NULL AND (d.id IS NULL OR d.branch_id IS NULL OR d.branch_id = $3)))';
    }
    const found = await client.query(sql, params);
    if (!found.rowCount) {
      throw new NotFoundError('Job opening not found in current branch.');
    }
  }

  if (input.application_id !== undefined && input.application_id !== null) {
    const applicationId = requireValidUuid(input.application_id, 'application_id');
    const params: unknown[] = [applicationId, tenantId];
    let sql = `SELECT ap.id FROM public.hr_applications ap
      JOIN public.hr_recruitment_requisitions rq ON rq.id = ap.requisition_id AND rq.tenant_id = ap.tenant_id
      LEFT JOIN public.hr_departments d ON d.id = rq.department_id AND d.tenant_id = rq.tenant_id
      WHERE ap.id = $1 AND ap.tenant_id = $2`;
    if (branchId) {
      params.push(branchId);
      sql +=
        ' AND (rq.branch_id = $3 OR (rq.branch_id IS NULL AND (d.id IS NULL OR d.branch_id IS NULL OR d.branch_id = $3)))';
    }
    const found = await client.query(sql, params);
    if (!found.rowCount) {
      throw new NotFoundError('Application not found in current branch.');
    }
  }

  if (input.interview_id !== undefined && input.interview_id !== null) {
    const interviewId = requireValidUuid(input.interview_id, 'interview_id');
    const params: unknown[] = [interviewId, tenantId];
    let sql = `SELECT iv.id FROM public.hr_interviews iv
      JOIN public.hr_applications ap ON ap.id = iv.application_id AND ap.tenant_id = iv.tenant_id
      JOIN public.hr_recruitment_requisitions rq ON rq.id = ap.requisition_id AND rq.tenant_id = ap.tenant_id
      LEFT JOIN public.hr_departments d ON d.id = rq.department_id AND d.tenant_id = rq.tenant_id
      WHERE iv.id = $1 AND iv.tenant_id = $2`;
    if (branchId) {
      params.push(branchId);
      sql +=
        ' AND (rq.branch_id = $3 OR (rq.branch_id IS NULL AND (d.id IS NULL OR d.branch_id IS NULL OR d.branch_id = $3)))';
    }
    const found = await client.query(sql, params);
    if (!found.rowCount) {
      throw new NotFoundError('Interview not found in current branch.');
    }
  }

  if (input.candidate_id !== undefined && input.candidate_id !== null) {
    const candidateId = requireValidUuid(input.candidate_id, 'candidate_id');
    const found = await client.query('SELECT id FROM public.hr_candidates WHERE id = $1 AND tenant_id = $2', [
      candidateId,
      tenantId,
    ]);
    if (!found.rowCount) {
      throw new NotFoundError('Candidate not found.');
    }
    if (input.application_id !== undefined && input.application_id !== null) {
      const appMatch = await client.query(
        'SELECT 1 FROM public.hr_applications WHERE id = $1 AND tenant_id = $2 AND candidate_id = $3',
        [input.application_id, tenantId, candidateId],
      );
      if (!appMatch.rowCount) {
        throw new ValidationError('Candidate does not match the referenced application.');
      }
    }
  }

  if (input.hired_employee_id !== undefined && input.hired_employee_id !== null) {
    const hiredEmployeeId = requireValidUuid(input.hired_employee_id, 'hired_employee_id');
    const params: unknown[] = [hiredEmployeeId, tenantId];
    let sql = 'SELECT id FROM public.hr_employees WHERE id = $1 AND tenant_id = $2 AND is_deleted = false';
    if (branchId) {
      params.push(branchId);
      sql += ' AND branch_id = $3';
    }
    const found = await client.query(sql, params);
    if (!found.rowCount) {
      throw new NotFoundError('Hired employee not found in current branch.');
    }
  }

  const tenantOnlyChecks: Array<{ field: string; table: string; label: string; softDelete?: boolean }> = [
    { field: 'leave_type_id', table: 'hr_leave_types', label: 'Leave type' },
    { field: 'shift_id', table: 'hr_shifts', label: 'Shift', softDelete: true },
    { field: 'salary_structure_id', table: 'hr_salary_structures', label: 'Salary structure' },
    { field: 'payroll_period_id', table: 'hr_payroll_periods', label: 'Payroll period' },
    { field: 'payroll_run_id', table: 'hr_payroll_runs', label: 'Payroll run' },
    { field: 'replacement_run_id', table: 'hr_payroll_runs', label: 'Replacement payroll run' },
    { field: 'rule_id', table: 'hr_statutory_rules', label: 'Statutory rule' },
    { field: 'cycle_id', table: 'hr_performance_cycles', label: 'Performance cycle' },
    { field: 'review_id', table: 'hr_performance_reviews', label: 'Performance review' },
    { field: 'program_id', table: 'hr_training_programs', label: 'Training program' },
    { field: 'catalog_id', table: 'hr_training_catalog', label: 'Training catalog' },
    { field: 'business_unit_id', table: 'hr_business_units', label: 'Business unit' },
    { field: 'reports_to_position_id', table: 'hr_positions', label: 'Reporting position', softDelete: true },
    { field: 'from_position_id', table: 'hr_positions', label: 'Source position', softDelete: true },
    { field: 'to_position_id', table: 'hr_positions', label: 'Target position', softDelete: true },
  ];

  for (const check of tenantOnlyChecks) {
    const raw = input[check.field];
    if (raw === undefined || raw === null) continue;
    const fkId = requireValidUuid(raw, check.field);
    const softFilter = check.softDelete ? ' AND COALESCE(is_deleted, false) = false' : '';
    const found = await client.query(
      `SELECT id FROM public.${check.table} WHERE id = $1 AND tenant_id = $2${softFilter}`,
      [fkId, tenantId],
    );
    if (!found.rowCount) {
      throw new NotFoundError(`${check.label} not found.`);
    }
  }

  if (input.holiday_id !== undefined && input.holiday_id !== null) {
    const holidayId = requireValidUuid(input.holiday_id, 'holiday_id');
    const params: unknown[] = [holidayId, tenantId];
    let sql = 'SELECT id FROM public.hr_holidays WHERE id = $1 AND tenant_id = $2';
    if (branchId) {
      params.push(branchId);
      sql += ' AND (branch_id IS NULL OR branch_id = $3)';
    }
    const found = await client.query(sql, params);
    if (!found.rowCount) {
      throw new NotFoundError('Holiday not found in current branch.');
    }
  }

  if (input.parent_id !== undefined && input.parent_id !== null && meta.table === 'hr_departments') {
    const parentId = requireValidUuid(input.parent_id, 'parent_id');
    const params: unknown[] = [parentId, tenantId];
    let sql =
      'SELECT id FROM public.hr_departments WHERE id = $1 AND tenant_id = $2 AND COALESCE(is_deleted, false) = false';
    if (branchId) {
      params.push(branchId);
      sql += ' AND (branch_id IS NULL OR branch_id = $3)';
    }
    const found = await client.query(sql, params);
    if (!found.rowCount) {
      throw new NotFoundError('Parent department not found in current branch.');
    }
    if (recordId) {
      await assertHrHierarchyEdgeIsAcyclic(client, tenantId, recordId, parentId, 'hr_departments', 'parent_id');
    }
  }

  if (input.reports_to_position_id !== undefined && input.reports_to_position_id !== null && recordId) {
    const positionId = requireValidUuid(input.reports_to_position_id, 'reports_to_position_id');
    await assertHrHierarchyEdgeIsAcyclic(
      client,
      tenantId,
      recordId,
      positionId,
      'hr_positions',
      'reports_to_position_id',
    );
  }

  if (input.batch_id !== undefined && input.batch_id !== null) {
    const batchId = requireValidUuid(input.batch_id, 'batch_id');
    if (meta.table === 'hr_attendance_import_rows') {
      const params: unknown[] = [batchId, tenantId];
      let sql = 'SELECT id FROM public.hr_attendance_import_batches WHERE id = $1 AND tenant_id = $2';
      if (branchId) {
        params.push(branchId);
        sql += ' AND (branch_id IS NULL OR branch_id = $3)';
      }
      const found = await client.query(sql, params);
      if (!found.rowCount) {
        throw new NotFoundError('Attendance import batch not found in current branch.');
      }
    } else if (meta.table === 'hr_training_enrollments') {
      const found = await client.query('SELECT id FROM public.hr_training_batches WHERE id = $1 AND tenant_id = $2', [
        batchId,
        tenantId,
      ]);
      if (!found.rowCount) {
        throw new NotFoundError('Training batch not found.');
      }
    }
  }

  if (input.exit_record_id !== undefined && input.exit_record_id !== null) {
    const exitRecordId = requireValidUuid(input.exit_record_id, 'exit_record_id');
    const params: unknown[] = [exitRecordId, tenantId];
    let sql = `SELECT xr.id FROM public.hr_exit_records xr
      JOIN public.hr_employees e ON e.id = xr.employee_id AND e.tenant_id = xr.tenant_id
      WHERE xr.id = $1 AND xr.tenant_id = $2`;
    if (branchId) {
      params.push(branchId);
      sql += ' AND e.branch_id = $3';
    }
    const found = await client.query(sql, params);
    if (!found.rowCount) {
      throw new NotFoundError('Exit record not found in current branch.');
    }
  }
}
