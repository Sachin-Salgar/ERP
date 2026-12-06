# HR Module Architecture

## Purpose

The HR module manages the employee lifecycle and workforce processes within the ERP. It is a logical business module within the modular monolith and integrates with other modules through established application, API, workflow, event, and data contracts.

The HR module is not an independently deployed service by default.

## 1. Scope

The HR module covers:

- Employee master and employment history
- Organizational structure and positions
- Recruitment and applicant tracking
- Attendance and time management
- Leave management
- Payroll
- Performance management
- Learning and training
- Employee self-service
- HR analytics and workforce planning
- HR compliance and employee relations

Tenants may enable only the capabilities applicable to their deployment, subject
to the platform's module/capability configuration model.

## 2. Employee Master

The Employee Master is the authoritative HR record for employee information.

An employee record may contain:

- Employee identifiers
- Personal and contact information
- Employment status and dates
- Organization, branch, department, division, team and position assignments
- Manager/reporting relationships
- Cost-center and project assignments where applicable
- Payroll-related references
- Statutory information
- Supporting document references

Historical employment and organizational assignments shall be preserved where required for audit and business history.

Employee documents shall use the established document/file-storage architecture rather than embedding a separate document-storage mechanism in HR.

## 3. Organizational Structure

HR shall maintain the workforce-facing organizational model, including:

- Organizations/legal entities where applicable
- Business units
- Branches
- Divisions
- Departments
- Sections
- Teams
- Positions
- Reporting relationships

Positions may exist independently of employees and may contain attributes such as position code, title, department, reporting position, grade, employment type, vacancy state and budgeted headcount.

Matrix reporting relationships may be supported where required.

Historical assignments and reorganizations shall remain traceable.

## 4. Recruitment and Applicant Tracking

Recruitment manages the hiring lifecycle from workforce requisition through candidate selection and onboarding initiation.

Core capabilities include:

- Job requisitions
- Job openings
- Candidate records
- Applications
- Resume/document references
- Screening
- Interview scheduling and feedback
- Candidate evaluation
- Offer management
- Onboarding initiation

A typical lifecycle is:

```text
Workforce Requirement
        ↓
Requisition / Approval
        ↓
Job Opening
        ↓
Applications
        ↓
Screening
        ↓
Interviews
        ↓
Selection
        ↓
Offer
        ↓
Joining / Onboarding
        ↓
Employee Record
```

Recruitment workflows and approval levels shall be configurable rather than hard-coded.

## 5. Attendance and Time Management

Attendance records employee working time and related exceptions for workforce operations and payroll inputs.

Attendance may originate from supported integrations or manual/application entry, including biometric or access-control systems where deployed.

Capabilities include:

- Check-in/check-out records
- Shifts and shift calendars
- Working hours
- Breaks
- Overtime
- Attendance exceptions
- Holidays and weekly offs
- Work-from-home/business-travel states where applicable

External attendance devices are integration options, not assumed infrastructure requirements.

Attendance policy and overtime rules shall be configurable according to organizational requirements.

## 6. Leave Management

Leave Management handles leave requests, approvals, balances and policy application.

Capabilities include:

- Configurable leave types
- Accrual
- Carry-forward
- Expiry
- Encashment where applicable
- Leave balances
- Multi-level approvals
- Leave calendars
- Attendance integration

A typical lifecycle is:

```text
Leave Request
      ↓
Approval Workflow
      ↓
Approved / Rejected
      ↓
Attendance / Calendar Update
      ↓
Balance Update
      ↓
Payroll Impact where applicable
```

Leave policies are tenant-specific configuration and must not be replaced by fixed universal rules.

## 7. Payroll

Payroll calculates and processes employee compensation based on configured salary structures, attendance/leave inputs, deductions, benefits, reimbursements and applicable statutory rules.

Capabilities include:

- Salary structures
- Payroll periods
- Earnings
- Deductions
- Overtime
- Bonuses/incentives
- Loans and advances
- Reimbursements
- Payroll calculation
- Review and approval
- Payslips
- Payroll posting
- Disbursement integration

Payroll rules must be configurable for the organization's applicable jurisdiction and policy. The architecture does not assume specific tax rates, statutory percentages, banking providers, or payment rails.

Financial posting shall use the Finance module's established accounting boundary. Payroll must not directly manipulate Finance's internal persistence.

A typical lifecycle is:

```text
Payroll Period Open
        ↓
Input Validation
        ↓
Payroll Calculation
        ↓
Verification
        ↓
Approval
        ↓
Payroll Close / Finalization
        ├── Finance Posting (eligible only after close; contract pending)
        └── Disbursement Integration (finalized payroll)
```

## 8. Performance Management

Performance Management supports configurable appraisal cycles, goals, assessments and development plans.

Capabilities include:

- Goals and KPIs
- Review cycles
- Self-assessment
- Manager assessment
- Peer feedback where applicable
- Competency assessment
- Configurable rating systems
- Development plans
- Promotion/development recommendations

Performance records shall remain historically traceable.

## 9. Learning and Training

Learning and Training manages employee development and certification records.

Capabilities include:

- Training programs
- Enrollment
- Training schedules
- Attendance
- Assessments
- Completion records
- Certifications
- Expiry/renewal tracking
- Skills and learning history

Training policies and categories shall be configurable.

## 10. Employee Self-Service

Employee Self-Service provides controlled employee access to permitted HR functions.

Possible capabilities include:

- View/update permitted personal information
- Attendance viewing and correction requests
- Leave requests
- Leave balances
- Payslips
- Expense/other configured requests
- Training registration
- Performance information
- Approved company documents

Employees shall only access records permitted by backend authorization. Frontend visibility is not a security boundary.

ESS requests that require approval shall use the established workflow architecture.

## 11. HR Analytics and Workforce Planning

HR analytics provides reporting and analysis over authorized HR data.

Typical measures include:

- Headcount
- Hiring and separation trends
- Attrition/turnover
- Tenure
- Attendance
- Leave utilization
- Payroll costs
- Training completion
- Workforce availability

Workforce planning may support:

- Headcount planning
- Skill-gap analysis
- Recruitment planning
- Succession planning

Predictive analytics and AI-assisted workforce planning are future capabilities unless separately implemented and approved. Analytical features must not modify authoritative HR records without an explicit business operation.

## 12. HR Compliance and Employee Relations

HR may manage tenant-specific compliance and employee-relations processes, including:

- Grievances
- Disciplinary actions
- Warning records
- Policy acknowledgements
- Employee agreements
- Exit interviews
- Workplace investigations
- Compliance tasks
- Mandatory training/document expiry tracking

Applicable legal and statutory requirements vary by organization and jurisdiction. The architecture therefore supports configurable rules and records without claiming universal legal compliance by default.

Sensitive employee-relations information shall follow the central security, authorization, audit, privacy, and data-protection architecture.

## 13. Module Integration Boundaries

HR integrates with other ERP capabilities while preserving ownership boundaries.

| Area               | HR responsibility                              | Other authoritative boundary             |
| ------------------ | ---------------------------------------------- | ---------------------------------------- |
| Identity           | Employee-to-user relationship where applicable | Identity and access architecture         |
| Finance            | Payroll financial inputs/posting requests      | Finance/accounting                       |
| Attendance devices | Attendance integration                         | External device/integration boundary     |
| Projects           | Workforce/project assignment data              | Project Management                       |
| Manufacturing      | Workforce/shift-related inputs                 | Manufacturing                            |
| Assets             | Employee/asset assignment references           | Asset Management                         |
| Workflow           | HR process requirements                        | Workflow/BPM                             |
| Documents          | Employee document references                   | Document/file-storage architecture       |
| Notifications      | HR notification requirements                   | Notification framework                   |
| Analytics          | HR metrics/data definitions                    | Central reporting/analytics architecture |

HR shall not bypass these ownership boundaries by directly modifying another module's authoritative data.

## 14. Events and Integration

Business events may be used for appropriate cross-module integration, such as employee lifecycle changes, approved leave, payroll completion, certification expiry, or organizational changes.

Events are an integration mechanism, not a requirement that every HR interaction be asynchronous.

The authoritative transaction boundary remains explicit in the application architecture.

## 15. Security and Privacy

HR contains sensitive personal and employment information and therefore follows the central security architecture.

Requirements include:

- Backend authorization
- Tenant isolation, with Branch authorization where required
- Role and permission controls
- Least privilege
- Auditability of sensitive operations
- Protected personal data
- Secure document access
- Appropriate logging without exposing sensitive data

Optional capabilities such as MFA must not be represented as implemented unless established by the authentication/security architecture.

## 16. Tenant and Organization Scope

HR data shall respect the ERP's tenant model.

Current release scope: one tenant represents one business/legal employer and may contain multiple branches. Employees belong to the tenant and are assigned to an operational branch. Tenant isolation remains the PostgreSQL RLS boundary; branch access remains enforced by the existing HR application authorization layer. Multi-legal-entity employment, payroll and accounting within one tenant are deferred until a later product phase. Do not add new legal-entity dependencies to current HR workflows. Existing hr_legal_entities structures or references must not be removed without a separate usage and migration review.

The module shall not invent a separate tenant-isolation mechanism.

### 16.1 HR Resource-to-Scope Matrix

Per **ADR-0041**, PostgreSQL Row-Level Security (`ENABLE ROW LEVEL SECURITY` + `FORCE ROW LEVEL SECURITY` using `app.current_tenant_id`) enforces **tenant isolation** across all HR tables, while **HrService** enforces branch working-context authorization (`hasBranchAccess` and fail-closed `c.branchId` requirement for all branch-scoped and employee-scoped operations). Branch is never a PostgreSQL RLS boundary.

Every HR resource is classified into one of the following authorization scopes in [`hr-scope.ts`](../../src/application/services/hr-scope.ts):

| Resource Group / Kind                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | Classification                                                                                                                                                                                                                                                                                         | Employee-Specific | Sensitive                                                                                      | Read / Create / Update / Delete Auth                                                                                                                           | Workflow Approval Auth                                                                                                      | DB RLS Policy                                     | Required Integration Coverage                                                                             |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------- | ---------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| `employees` (`hr_employees`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | Branch-scoped (strict `branch_id = c.branchId`)                                                                                                                                                                                                                                                        | Yes               | Yes (PII, bank, statutory)                                                                     | `hr.employee.{read,create,update,delete}` + `hr.employee.grant_access` + branch context required                                                               | N/A                                                                                                                         | Tenant `FORCE RLS` (`hr_employees_tenant_policy`) | Cross-tenant, cross-branch read/create/update/delete, unauthorized branch, missing permission             |
| `headcountPlans` (`hr_headcount_plans`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | Branch-scoped (strict `branch_id = c.branchId`)                                                                                                                                                                                                                                                        | No                | No                                                                                             | `hr.headcount_plan.{read,create,update}` + branch context required (no generic delete)                                                                         | N/A                                                                                                                         | Tenant `FORCE RLS`                                | Cross-tenant, cross-branch read/write                                                                     |
| `departments` (`hr_departments`), `divisions` (`hr_divisions`), `holidays` (`hr_holidays`), `attendanceImportBatches` (`hr_attendance_import_batches`)                                                                                                                                                                                                                                                                                                                                                                           | Branch-scoped (`branch_id IS NULL OR branch_id = c.branchId`; `create` stamps `c.branchId`)                                                                                                                                                                                                            | No                | No                                                                                             | `hr.<resource>.{read,create,update}` (+ `delete` on `departments`) + branch context required                                                                   | N/A                                                                                                                         | Tenant `FORCE RLS`                                | Cross-tenant, cross-branch isolation, shared `NULL` branch visibility                                     |
| `positions`, `sections`, `teams`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | Branch-derived via parent `department_id` / `division_id` / `section_id`                                                                                                                                                                                                                               | No                | No                                                                                             | `hr.<resource>.{read,create,update}` (+ `delete` on `positions`) + branch context required                                                                     | N/A                                                                                                                         | Tenant `FORCE RLS`                                | Cross-tenant, cross-branch parent FK rejection                                                            |
| `requisitions` (`hr_recruitment_requisitions`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | Branch-scoped (`rq.branch_id = c.branchId` or parent department branch)                                                                                                                                                                                                                                | No                | No                                                                                             | `hr.recruitment_requisition.{read,create,update}` + branch context required                                                                                    | `HR_RECRUITMENT_REQUISITION` (`workflow.task.decide` + branch match)                                                        | Tenant `FORCE RLS`                                | Cross-branch read/update, workflow callback replay & scope rejection                                      |
| `jobOpenings`, `applications`, `candidateScreenings`, `interviews`, `interviewEvaluations`, `jobOffers`                                                                                                                                                                                                                                                                                                                                                                                                                          | Branch-derived via `requisition_id` / `application_id` / `interview_id` (nullable parent on `jobOpenings` and `candidateScreenings`)                                                                                                                                                                   | No                | Yes (`applications`, `candidateScreenings`, `interviews`, `interviewEvaluations`, `jobOffers`) | `hr.<resource>.{read,create,update}` + branch context required                                                                                                 | N/A (`jobOffers` uses `acceptOffer`)                                                                                        | Tenant `FORCE RLS`                                | Cross-branch recruitment pipeline isolation                                                               |
| Employee-scoped PII/Financial/ER: `employeeDocuments`, `employeeRelations`, `exitRecords`, `employmentHistory`, `accessHistory` (read-only generic), `overtimeRecords`, `leaveEncashments`, `employeeSalary`, `payslips`, `payrollAdjustments`, `payrollLoans`, `payrollReimbursements`, `payrollStatutoryDeclarations`, `payrollSettlements`, `statutoryCalculations`, `performanceReviews`, `performanceFeedback`, `promotionRecords`, `grievances`, `warnings`, `disciplinaryActions`, `employeeAgreements`, `exitInterviews` | Branch-scoped via `hr_employees.branch_id = c.branchId`                                                                                                                                                                                                                                                | Yes               | Yes                                                                                            | `hr.<resource>.{read,create,update}` (except `accessHistory` read-only generic; `create`/`update` verify employee belongs to branch) + branch context required | `HR_PAYROLL_REIMBURSEMENT`, `HR_PAYROLL_LOAN` (`workflow.task.decide` + `e.branch_id = c.branchId`)                         | Tenant `FORCE RLS`                                | Cross-tenant, cross-branch read/create/update, missing RBAC permission, loan/reimbursement replay & scope |
| Employee-scoped Operational: `employeeSkills`, `onboarding`, `employeeShifts`, `attendance`, `punches`, `attendanceCorrections`, `attendanceRegularizations`, `wfhRequests`, `businessTravelRequests`, `missingPunchCases`, `leaveBalances`, `leaveTransactions`, `leaveRequests`, `performanceGoals`, `developmentPlans`, `trainingRecords`, `trainingEnrollments`, `employeeRequests`, `policyAcknowledgements`                                                                                                                | Branch-scoped via `hr_employees.branch_id = c.branchId`                                                                                                                                                                                                                                                | Yes               | No                                                                                             | `hr.<resource>.{read,create,update}` + branch context required (`ess/me` scoped strictly to `user_id = c.userId`)                                              | `HR_LEAVE_REQUEST`, `HR_ATTENDANCE_CORRECTION`, `HR_EMPLOYEE_REQUEST` (`workflow.task.decide` + `e.branch_id = c.branchId`) | Tenant `FORCE RLS`                                | Cross-branch read/create/update, leave/attendance/ESS replay & side-effect idempotency                    |
| Employee-nullable (`shiftCalendars`, `compliance`, `complianceTasks`, `investigations`, `attendanceImportRows`, `payrollValidationResults`)                                                                                                                                                                                                                                                                                                                                                                                      | Branch-scoped when `employee_id IS NOT NULL`; tenant-wide when `employee_id IS NULL`                                                                                                                                                                                                                   | Yes (when linked) | Yes (`compliance`, `investigations`, `payrollValidationResults`)                               | `hr.<resource>.{read,create,update}` + branch context required                                                                                                 | N/A                                                                                                                         | Tenant `FORCE RLS`                                | Cross-branch rejection when `employee_id` belongs to another branch                                       |
| Indirect employee-scoped (`attendanceStateHistory`, `leaveCancellations`, `trainingAssessments`, `trainingCertificates`)                                                                                                                                                                                                                                                                                                                                                                                                         | Branch-scoped via parent (`attendance_id`, `leave_request_id`, `enrollment_id` -> `hr_employees.branch_id`)                                                                                                                                                                                            | Yes               | No                                                                                             | `hr.<resource>.{read,create,update}` + branch context required                                                                                                 | N/A                                                                                                                         | Tenant `FORCE RLS`                                | Cross-branch parent rejection                                                                             |
| `analytics` (`workforceSummary`, `analyticsReport`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | Branch-scoped for employee metrics (`attrition`, `absenteeism`, `leave_utilization`, `overtime`, `headcount`); tenant-wide for `payroll_cost`                                                                                                                                                          | Aggregate         | Yes (aggregate compensation/attrition)                                                         | `hr.analytics.read` + branch context required                                                                                                                  | N/A                                                                                                                         | Underlying tables `FORCE RLS`                     | Cross-branch isolation on workforce summary & employee reports                                            |
| Tenant-wide configuration & catalogs: `legalEntities`, `businessUnits`, `grades` (sensitive), `shifts`, `attendanceRules`, `leaveTypes`, `leavePolicies`, `salaryComponents`, `salaryStructures`, `statutoryRules`, `performanceCycles`, `competencies`, `ratingScales`, `trainingPrograms`, `trainingCatalog`, `trainingBatches`, `candidates` (sensitive PII)                                                                                                                                                                  | **Tenant-wide** (rationale: shared enterprise policies, compensation templates, leave catalogs, shift templates, and shared applicant pool apply across branches; individual assignments/applications remain branch-scoped)                                                                            | No                | Yes (`grades`, `candidates`)                                                                   | `hr.<resource>.{read,create,update}` (+ `delete` on `shifts`); tenant-isolated + branch access checked if session carries a branch                             | N/A                                                                                                                         | Tenant `FORCE RLS`                                | Cross-tenant read/write denial                                                                            |
| Tenant-wide batch & payroll runs: `leaveAccrualRuns`, `leavePolicyRuns`, `payrollPeriods`, `payrollRuns` (sensitive), `payrollReversals` (sensitive), `financePostings` (sensitive)                                                                                                                                                                                                                                                                                                                                              | **Tenant-wide** aggregate (rationale: `hr_payroll_periods` and `hr_leave_accrual_runs` have tenant-unique period/year keys and `hr_payroll_runs` aggregates tenant payroll; individual `hr_payslips` are strictly branch-scoped, and `HR_PAYROLL_RUN` workflow approval is branch-scoped per ADR-0043) | No                | Yes (`payroll*`, `financePostings`)                                                            | `hr.<resource>.{read,create,update}` + `hr.payroll.{calculate,close}` + `hr.leave_accrual_run.create` + `hr.leave_policy_run.create`                           | `HR_PAYROLL_RUN` (`workflow.task.decide` + branch workflow context)                                                         | Tenant `FORCE RLS`                                | Cross-tenant isolation, `HR_PAYROLL_RUN` concurrent replay & conflicting decision rejection               |

## 17. Reporting

HR reports and dashboards may include:

- Employee register
- Headcount
- Organization structure
- Recruitment pipeline
- Attendance
- Leave
- Payroll
- Performance
- Training/certification
- Compliance
- Workforce analytics

Reports are read-oriented views over authorized data and shall not become an alternate source of truth.

## 18. Configuration

Organization-specific behavior shall be represented as configuration/data where practical, including:

- Employment statuses
- Leave types and policies
- Approval workflows
- Shift rules
- Overtime policies
- Salary components
- Payroll calendars
- Performance templates
- Training categories
- Compliance tasks

Specific statutory or organizational rules shall not be hard-coded into generic module architecture without an explicit requirement.

## 19. Modular Monolith Boundary

The HR module is a logical business boundary within the ERP modular monolith.

Its internal domain/application/infrastructure implementation shall remain encapsulated behind appropriate contracts. Other modules should consume published application/API/event contracts rather than reach into HR persistence directly.

The architecture may support future extraction of selected capabilities, but independent deployment is **not** assumed unless explicitly decided.

## 20. AI Implementation Rules

When implementing HR features, AI coding tools shall:

1. Read this document and the relevant platform/security/workflow documents before changing code.
2. Respect HR ownership boundaries.
3. Never bypass backend authorization.
4. Never create duplicate employee master records in another module without an explicit requirement.
5. Never invent statutory rules, tax rates, payroll percentages, or compliance requirements.
6. Never assume an external biometric, banking, payment, or identity provider exists unless established by repository configuration/architecture.
7. Preserve historical HR records where the business requirement requires auditability.
8. Reuse established platform services for workflow, notifications, documents, security, and API communication.
9. If requirements conflict with existing architecture or are materially ambiguous, **STOP and ask** before implementing.

## Cross References

- [Business Modules Architecture](./01-business-modules-architecture.md)
- [Core Enterprise Modules](./02-core-enterprise-modules.md)
- [Finance Module](./07-finance-module-architecture.md)
- [Workflow/BPM Module](./14-workflow-bpm-module-architecture.md)
- [Security Architecture](../06-security/04-enterprise-security-architecture.md)
- [Backend Architecture](../04-backend/README.md)
- [Frontend Architecture](../05-frontend/README.md)

## 21. Implemented Domain Business Validation Rules & Finance Boundary

The HR backend enforces explicit domain validation and state-transition invariants in [`hr-validation.ts`](../../src/application/services/hr-validation.ts) and [`hr-service.ts`](../../src/application/services/hr-service.ts):

- **Employee lifecycle:** `PROBATION`, `ACTIVE`, `SUSPENDED`, `RESIGNED`, `TERMINATED`, `EXITED`, and `INACTIVE` statuses with controlled transitions (`transitionEmployeeStatus`, `transferEmployee`, `employeeExit`, `rejoinEmployee`). Date ordering (`date_of_birth < joining_date`, `joining_date <= confirmation_date / exit_date`) and non-self-reporting (`manager_employee_id !== id`) are enforced. Only `ACTIVE` or `PROBATION` employees may receive ERP access (`assertCanGrantAccess` + `linkUser`); `POST /hr/employees/:id/grant-access` executes pre-check, user registration, and employee linking inside a single `UnitOfWork` DB transaction (failing closed with HTTP `503` if `dbPool` is unavailable in non-test environments, and logging + surfacing `ORPHANED_USER_COMPENSATION_FAILED` without suppression if test-harness compensation fails), rejecting `EXITED`, `TERMINATED`, `RESIGNED`, `SUSPENDED`, and `INACTIVE` employees before registration. Rejoining requires an explicit `rejoinEmployee` transition and never auto-restores revoked ERP access.
- **Recruitment & cross-tenant FK integrity:** Job openings and candidate applications require an `APPROVED` recruitment requisition; `candidate_id` and all HR parent foreign keys are verified against `c.tenantId` in [`hr-scope.ts`](../../src/application/services/hr-scope.ts) and enforced in PostgreSQL via composite `(fk_col, tenant_id)` foreign keys in migration `0028_hr_tenant_foreign_key_hardening.sql`. Duplicate active applications for the same `(candidate_id, requisition_id)` are rejected; job offers validate `offered_on <= joining_date`, non-negative salary, and `DRAFT/OFFERED/SENT -> ACCEPTED/REJECTED` transitions; `onboardingFromOffer` verifies requisition vacancy capacity and stamps the target branch onto the created employee.
- **Attendance:** Punches require `ACTIVE` or `PROBATION` employment status, reject exact duplicate punch timestamps, reject `OUT` punches preceding `IN` on the same date, and block mutations on `finalized = true` attendance records. `finalizeAttendance` and `finalizeAttendancePeriod` require `MISSING_PUNCH` cases to be resolved first.
- **Leave:** Requests require `start_date <= end_date` within the same calendar year, positive `days`, active/probation employment, no overlapping `PENDING`/`SUBMITTED`/`APPROVED` requests, active policy compliance (`min_service_days`, `max_consecutive_days`, `allow_half_day`), and sufficient balance unless `allow_negative_balance` is enabled. Leave encashment requires `hr_leave_types.encashable = true` and records an `ENCASHMENT` ledger entry.
- **Payroll & Finance Boundary:** Payroll periods validate `period_start <= period_end <= pay_date`. Payroll runs follow `DRAFT -> CALCULATED -> SUBMITTED -> APPROVED -> CLOSED -> REVERSED` (closed periods cannot be recalculated; runs failing validation cannot be submitted or closed; closing finalizes payslips, reduces active/approved loan `outstanding` balances, and closes the payroll period). Approved payroll results are staged in `hr_finance_postings` (`PENDING` / `REVERSED`) as HR's decoupled integration boundary; HR never writes directly to Finance ledger/journal tables.

## 22. Flutter HR Domain Workspaces & Routing

The Flutter frontend exposes dedicated domain screens and service actions under `/hr`, `/hr/employees/details`, `/hr/attendance`, `/hr/leave`, `/hr/recruitment`, `/hr/payroll`, and `/hr/talent-compliance` (`frontend/lib/modules/hr/`). All UI actions remain gated by `AuthzService` permissions for usability, while backend service and route authorization remains authoritative.
The Payroll Runs `Submit Approval` action is visible only with
`hr.payroll_run.update`; the backend remains authoritative for submission
authorization.

## 23. Bounded implementation and validation boundary

The current repository implements a bounded HR foundation and domain workspace,
not the complete architecture-wide HR target. PostgreSQL integration and
workflow replay proofs establish tenant/branch isolation, lifecycle guards,
approval idempotency, and the listed payroll/attendance/leave behaviors.
The existing `main` Browser CI baseline validates authenticated Flutter shell
and navigation behavior. The `feat/hr-completion` branch adds dedicated live
HR business-flow acceptance in discrete PostgreSQL-backed slices; this remains
partial coverage, not proof of the complete HR target.

The `feat/hr-completion` branch adds a PostgreSQL-backed Browser E2E slice for
employee creation/detail, branch assignment visibility, attendance punches,
out-of-order check-out rejection, and limited-user UI/API denial. Backend CI
[run 46688586346](https://github.com/Sachin-Salgar/ERP/actions/runs/46688586346)
passed on commit `284b98acf78b273b9b16cde23dee5693db052c15`. The test does not
establish cross-tenant or cross-branch isolation; those guarantees continue to
rely on the PostgreSQL authorization proof suite. The bounded recruitment
workflow below is covered, and HR-E2E-07 verifies interview scheduling and
evaluation linkage. Candidate screening UI and ESS authorization acceptance
remain outstanding.

The `feat/hr-completion` branch also adds a live leave request/balance browser
slice: it configures an annual leave type, initializes a branch employee's
balance, submits a request, and verifies that overlapping dates are rejected.
Backend CI
[run 46698757047](https://github.com/Sachin-Salgar/ERP/actions/runs/46698757047)
passed on commit `773557518dbb4e5ef1038fc1ff3183ec6d56b410`. The slice does not
test the approval UI; PostgreSQL workflow integration tests remain the
evidence for approval callback idempotency until an authoritative browser
workflow fixture is available.

The `feat/hr-completion` branch also adds live recruitment browser acceptance:
the UI submits a requisition, creates a job opening, adds a candidate, and
creates an application. It verifies that job openings and applications against
a draft requisition are rejected, and that duplicate active applications do
not persist. Backend CI
[run 46705001959](https://github.com/Sachin-Salgar/ERP/actions/runs/46705001959)
passed on commit `c99cf2e94b7f43cad8a9d4d5f7d29efe9b4d0b25`. In that CI fixture,
requisition submission completed as `APPROVED`; the test does not exercise an
approval-required human task or establish behavior for other branch workflow
configurations. It adds no migration and does not change the HR/Workflow
transaction boundary described below.

The branch also adds live employee lifecycle acceptance: the UI creates
same-branch departments and an employee, transfers the employee and checks
history, rejects an exit date before the original joining date without changing
status, then records resignation and rejoin. Backend CI
[run 46710643105](https://github.com/Sachin-Salgar/ERP/actions/runs/46710643105)
passed on commit `c7942cf148786c7473972c6cb98ef399853e0fc3`, including
PostgreSQL integration and the lifecycle Browser E2E step. The test verifies
branch assignment for its records; cross-tenant and cross-branch isolation
remain established by the PostgreSQL authorization proof suite. It adds no
migration and does not grant ERP access on rejoin.

The recruitment Browser E2E now continues through accepted-offer onboarding.
It rejects conversion before acceptance, then verifies the converted employee's
branch, hired-application reference, open onboarding record, and JOIN history;
a repeated conversion is rejected without creating duplicates. Backend CI
[run 46717542579](https://github.com/Sachin-Salgar/ERP/actions/runs/46717542579)
passed on commit `55013bbad3664ea0b61e484045b57d6be1cfe130`, including the
PostgreSQL integration suite and extended recruitment Browser E2E. The
requisition fixture reached `APPROVED` without an approval-required human task.
No migration was added.

Dedicated live coverage now includes employee/attendance, leave,
requisition/application, accepted-offer onboarding, employee lifecycle,
payroll calculation/review, and interview scheduling/evaluation slices. Backend CI
[run 46725254805](https://github.com/Sachin-Salgar/ERP/actions/runs/46725254805)
passed on commit `0601eaebfe5170d3dce62aa2056d04ee7ccf795c`; the payroll test
verifies a configured salary, period/run creation, calculation, validation,
and persisted payslip. Backend CI
[run 46730502499](https://github.com/Sachin-Salgar/ERP/actions/runs/46730502499)
passed on commit `96741f3331bd76411526e32931030b7cfd25052d`; the recruitment
test verifies interview scheduling and evaluation persistence, including
malformed-score rejection. No score scale or approval decision is inferred.
HR-E2E-08 adds a live candidate-screening workflow that records and reloads
screening date and notes linked to an existing candidate/application, and
rejects an application paired with a different candidate. Backend CI
[run 46745523034](https://github.com/Sachin-Salgar/ERP/actions/runs/46745523034)
passed on commit `c2adb3c09208283b2e83b13f7d7366e06e5623de`, including
PostgreSQL integration and recruitment Browser E2E. The existing `PENDING`
status default is retained; no score scale, outcome, or status transition is
inferred, and no migration was added.
Workflow decision authorization also enforces ADR-0043 requester
self-approval prevention: an `APPROVE` decision is rejected when the actor is
the recorded requester or when the requester identity is missing. The
PostgreSQL regression returned HTTP 403 without changing the workflow instance
or task in Backend CI [run 46756038405](https://github.com/Sachin-Salgar/ERP/actions/runs/46756038405)
on commit `ec4e0ef8af4bb4cb0b38a9fcafbb7a36fc6cfe05`. The same test exercises
correction, distinct-reviewer approval, and replay through the authenticated
route. This guard does not change correction/rejection behavior or claim a
broader HR approval workflow is complete.

The selected default for newly bootstrapped tenants is to enable only catalog
modules marked `is_core=true`; non-core modules require explicit tenant-level
entitlement. No subscription-plan mapping is inferred. Migration
`0031_hr_optional_module` corrects the catalog classification changed by
`0016`, making HR non-core while leaving every existing `tenant_modules` grant
untouched. Migration `0030_core_only_tenant_module_defaults` continues to
enable only core modules during tenant bootstrap, so fresh tenants no longer
receive HR automatically. Explicit tenant module management remains the path
to enable or disable HR. The new PostgreSQL regression covers fresh bootstrap,
ERP registration/login without an employee, disabled HR API denial, non-HR
module operations, explicit enablement, non-destructive disablement, and
re-enablement. Backend CI
[run 46820029261](https://github.com/Sachin-Salgar/ERP/actions/runs/46820029261)
passed on commit `cd6cf4837083344d1c83ef83bc78f26ca728e5f3`: 31 PostgreSQL
integration files / 45 tests and all eight configured Browser E2E steps,
including the HR workflows. Quality, typecheck, unit, build, Docker, and
dependency-audit jobs also passed. At this earlier 2026-12-02 checkpoint,
local typecheck, lint, 249 unit tests, build, and migration-recovery checks
passed; local PostgreSQL integration could not run because `TEST_DATABASE_URL`
was not configured. This change follows
the approved optional-HR requirement and does not infer a subscription-plan
mapping.
Workflow definition reads require `workflow.definition.read`; workflow
instance list/detail reads require `workflow.task.read`; decisions require
`workflow.task.decide`. These routes are tenant/branch-context scoped. The
instance detail response does not expose task assignments, and the HR Flutter
workspace has no approver task-discovery or decision UI. ADR-0043 authorizes
configurable HR workflow types but does not define a recruitment-specific
approval policy or module lifecycle rules. Approval-required recruitment
acceptance is therefore blocked pending an authoritative policy and
approver-interaction contract; no test-only policy is presented as a product
rule. Backend CI [run 46762461501](https://github.com/Sachin-Salgar/ERP/actions/runs/46762461501)
passed on commit `87f21556e39425617e0e1a1cb6c0fdf395533ded` after Workflow
read-permission alignment and PostgreSQL API regression assertions.
HR-E2E-10 now verifies the no-active-policy payroll submission path,
`APPROVED -> CLOSED`, finalized payslip and closed period, plus rejection of
premature close. Backend CI [run 46771630202](https://github.com/Sachin-Salgar/ERP/actions/runs/46771630202)
passed on commit `6e92c10c299bfb0d0374ccd648716d68c1f71a40`; this does not
establish human approval under an active Workflow policy.
HR-E2E-11 adds live acceptance for generating an expiry task from an employee
document and denying an unauthorized sweep request. Backend CI
[run 46775132004](https://github.com/Sachin-Salgar/ERP/actions/runs/46775132004)
passed on commit `4cfe8695a231b310e0c0d810da457141c4e652e4`. A focused
PostgreSQL authorization proof for compliance-sweep tenant and branch scope
has since been added to `hr-authorization-proof.test.ts`. Backend CI
[run 46777892002](https://github.com/Sachin-Salgar/ERP/actions/runs/46777892002)
passed on commit `118718f1fc701f48569bec7189ce411f5f823b87`, including
PostgreSQL integration tests and Browser E2E.
The `workflow.*` permission keys are checked against the Workflow tenant
module; their stored module grouping now uses `workflow` rather than `core`.
Migration `0029_workflow_permission_module_group` updates existing permission
metadata without changing authorization behavior. The HR replay integration
test starts with Workflow absent, verifies an authorized tenant admin can
enable it, disables it and verifies HTTP 403, then reenables it and verifies
authorized access. The permission-grouping and entitlement API regressions
passed in Backend CI
[run 46805812106](https://github.com/Sachin-Salgar/ERP/actions/runs/46805812106)
(31 PostgreSQL integration files/45 tests).
HR Browser E2E identifiers and business-record assertions use run-specific
keys and test-owned records rather than empty global tables. The isolation
update passed the same run's PostgreSQL and Browser E2E jobs without changing
HR business workflows.
`HrService.complianceSweep` inserts tasks on every invocation, so repeated
sweeps can duplicate tasks. The completed-task recurrence rule is unspecified
and must be decided before adding deduplication behavior.
These browser slices do not establish statutory calculation, Finance posting,
or policy for active employees without an effective salary assignment.
Approval-required recruitment, ESS authorization, and talent/compliance
acceptance remain outstanding. HR remains PARTIAL.

HR submission and canonical Workflow/BPM instance creation use separate service
transaction contexts. The implementation therefore provides retry and replay
protection but does not claim distributed atomicity. A future cross-service
transaction or durable recovery contract requires an approved architectural
decision before implementation.

The submission path retries by reusing a running workflow instance and
reconciling HR status, but does not provide a shared durable recovery boundary
for every partial-failure state. Any stronger atomicity/outbox mechanism
remains subject to the consistency contract and governance decision recorded
in the implementation status; no distributed transaction guarantee is implied.

Payroll results are staged in HR-owned `hr_finance_postings`. HR does not write
Finance ledger tables and must not invent posting or settlement semantics until
Finance publishes an authoritative consumer contract.

---

# 20. Detailed Functional Specification

## 20.1 Purpose and interpretation

This section converts the HR capability map into a functional contract. It defines the expected operations, actors, normal flow, validations, outcomes, exceptions and acceptance expectations. It is a target specification, not a claim that every listed function is implemented.

This specification extends the existing modular-monolith HR implementation. It must reuse the current HR service/API, Flutter HR workspace, tenant/branch authorization, canonical Workflow/BPM, central document storage, audit, identity/access, notification and Finance boundaries. It must not create parallel platform services.

### 20.1.1 Current-release business boundary

- One ERP tenant represents one business/legal employer.
- A tenant may operate multiple branches.
- An employee belongs to the tenant and has a current operational branch assignment; branch transfers preserve employment history.
- A branch is a work location, not a separate employer.
- Permanent, probationary, fixed-term, temporary and contractual are workforce categories within the tenant model.
- Multiple employing legal entities within one tenant, simultaneous employment across group companies and legal-entity-specific payroll are deferred.
- Existing legal-entity schema/catalog artifacts are not automatically deleted. Their usage must be reviewed before cleanup.

### 20.1.2 Functional actors

These are responsibility labels, not a proposal for hard-coded roles. Actual access must use the existing RBAC and permission catalog.

| Actor                     | Responsibility                                                           |
| ------------------------- | ------------------------------------------------------------------------ |
| Employee                  | View permitted own information and submit own requests                   |
| Reporting manager         | Review assigned employees, attendance, leave, goals and requests         |
| Department/branch manager | Review local workforce, staffing and assigned approvals                  |
| HR executive              | Maintain employee records and execute HR operations                      |
| HR manager                | Own HR policies and oversee sensitive HR operations                      |
| Recruiter                 | Manage requisitions, candidates, interviews and offers                   |
| Payroll executive         | Prepare, calculate and validate payroll                                  |
| Payroll approver          | Review payroll actions where an approval policy requires it              |
| Training coordinator      | Schedule training, manage enrolment and completion evidence              |
| Compliance officer        | Maintain compliance records and due/expiry tasks                         |
| Tenant administrator      | Configure authorized tenant settings and access                          |
| Finance user              | Consume or reconcile Finance-owned postings through an approved contract |

A user may hold multiple responsibilities. Backend authorization and tenant/branch scope remain authoritative; hiding a frontend action is not security.

### 20.1.3 Common functional rules

1. **Scope:** every read/write applies tenant isolation and the resource's existing branch scope. Branch-scoped operations fail closed if required branch context is missing.
2. **Authorization:** check the operation-specific permission plus employee-self, manager or branch relationship where required.
3. **Validation:** validate required fields, reference ownership, effective dates, status transitions, numeric ranges and policy eligibility on the server.
4. **Approval:** where a configured Workflow policy requires approval, the business record is not finally approved until the canonical Workflow decision is applied. Do not invent approval policy when none is configured.
5. **Audit:** sensitive operations retain actor, timestamp, action, record, reason where applicable and before/after values through the established audit mechanism.
6. **History:** effective-dated changes preserve prior values and periods where business, payroll or compliance history depends on them.
7. **Documents:** central document/file storage owns file bytes; HR stores references and metadata and enforces access.
8. **Notifications:** use the shared notification framework where configured. Notification failure does not silently reverse an already committed transaction.
9. **Idempotency:** retries/callbacks must not duplicate employee conversion, leave consumption, payroll effects or other irreversible actions.
10. **Status:** distinguish draft, submitted, pending approval, approved, rejected, cancelled, completed and closed. Never display a state the backend has not committed.
11. **Privacy:** bank, identity, salary, statutory, grievance and disciplinary data require least-privilege access and must not leak into ordinary logs or broad lists.
12. **Configuration:** policy-dependent values are tenant configuration. Missing mandatory policy must be visible and block or flag the operation rather than trigger an invented default.

Each feature below specifies its purpose, user operations, flow, business rules and minimum acceptance expectations. Exact policy values (leave accrual, overtime multiplier, rating scales, statutory rates, etc.) require approved tenant policy or authoritative legal configuration.

## 20.2 HR foundation and organization

### HR-ORG-01 — Organization hierarchy

- **Operations:** create, view, edit, deactivate and search business units, divisions, departments, sections and teams using the existing hierarchy.
- **Flow:** HR selects parent and branch scope → enters code/name/description → server validates uniqueness and parent ownership → saves and audits.
- **Rules:** parent must belong to the same tenant and permitted scope; prevent circular hierarchy; referenced nodes are deactivated rather than destructively deleted; shared/null-branch behavior follows the existing scope matrix.
- **Acceptance:** cross-tenant/branch parent references fail; historical employee assignments remain readable after reorganization.

### HR-ORG-02 — Positions and vacancies

- **Operations:** create/edit/deactivate position; maintain code, title, department, reporting position, grade, employment type, vacancy state and budgeted headcount where supported.
- **Flow:** create position under valid organization node → validate reporting hierarchy and attributes → make available for employee assignment/recruitment.
- **Rules:** position exists independently of an employee; reporting positions cannot form cycles; budgeted headcount is not automatically hiring authorization.
- **Acceptance:** invalid/circular references fail; occupied positions are not shown as vacant.

### HR-ORG-03 — Grades and workforce classifications

- **Operations:** maintain grade and configured employee-category catalogs; assign active values to employees/positions where supported.
- **Flow:** administrator maintains catalog → authorized user assigns value → historical value is retained where relevant.
- **Rules:** grade does not imply salary range or promotion eligibility unless a separate policy defines it; inactive values cannot be newly assigned.
- **Acceptance:** historical records remain readable and inactive catalog entries cannot be selected for new assignments.

### HR-ORG-04 — Branch and work-location assignment

- **Operations:** view tenant branches; assign or transfer employee branch through the employee lifecycle; view branch-wise workforce.
- **Flow:** authorized user requests assignment → server validates tenant membership and branch access → effective date/reason recorded → current assignment and history updated.
- **Rules:** branch is operational location, not employer/legal entity; no cross-tenant branch assignment.
- **Acceptance:** invalid branch is rejected; transfer retains prior assignment and audit history.

### HR-ORG-05 — Reporting relationships and organization chart

- **Operations:** assign/change manager; view direct reports; display organization chart; identify vacancies where supported.
- **Flow:** change relationship → validate both employees and scope → reject self-reporting/cycles → save effective-dated relationship.
- **Rules:** primary reporting is distinct from future matrix reporting; matrix reporting is not assumed implemented.
- **Acceptance:** self/circular reporting fails; manager access is limited to assigned scope; prior relationships can be reconstructed.

### HR-ORG-06 — Headcount planning

- **Operations:** create/edit plans by period, branch, department or position; compare planned, occupied and vacant headcount; link approved requisitions where supported.
- **Flow:** manager/HR enters plan → validate period/scope → approval if configured → reports compare plan and actual workforce.
- **Rules:** plan is not itself a vacancy or requisition; avoid double-counting.
- **Acceptance:** plan respects branch scope and report distinguishes planned, occupied, vacant and requisitioned counts.

## 20.3 Employee master and lifecycle

### HR-EMP-01 — Employee registration

- **Operations:** create employee; allocate/validate employee code; enter required identity, contact, joining and organization details; save draft or activate through supported lifecycle.
- **Flow:** HR enters mandatory fields → validate code and tenant/branch references → create employee → record initial employment history.
- **Rules:** employee creation does not create an ERP login; employee code uniqueness follows tenant constraints; do not duplicate employee records because a login is absent.
- **Acceptance:** duplicate codes and invalid references fail; employee appears only in authorized scope.

### HR-EMP-02 — Personal and contact information

- **Operations:** view/edit legal/preferred name, date of birth, contact details, addresses, emergency contacts and dependants where supported.
- **Flow:** employee/HR submits change → validate field-level self-service permission → approval/review for protected fields → save and audit.
- **Rules:** employees edit only explicitly permitted fields; verified identity/bank changes may require HR review; dependant data is restricted.
- **Acceptance:** direct API cannot bypass field permissions; sensitive edits are auditable.

### HR-EMP-03 — Identity, education and experience

- **Operations:** maintain identity references, qualifications, education and prior experience; attach supporting documents; mark verification status.
- **Flow:** submit record/document → central storage retains file → HR verifies or requests correction → status and verifier history saved.
- **Rules:** upload is not verification; mask identifiers and restrict document access.
- **Acceptance:** unauthorized access is denied; verification records who and when.

### HR-EMP-04 — Employment terms and category

- **Operations:** record permanent/probationary/fixed-term/temporary/contractual category, joining date, status, contract dates and supported notice terms.
- **Flow:** HR enters terms → validate category and dates → save effective-dated record → create reminders for configured milestones.
- **Rules:** contract expiry does not silently terminate employment; category is configuration; contractual workers remain in the tenant workforce model.
- **Acceptance:** invalid date ranges fail; reminders do not change status without authorization.

### HR-EMP-05 — Probation and confirmation

- **Operations:** set probation period; view due employees; record manager/HR review; extend or confirm with effective date.
- **Flow:** milestone due → manager/HR reviews → configured approval → status/terms updated and employee notified.
- **Rules:** no automatic confirmation or termination merely because a date elapsed.
- **Acceptance:** decisions are authorized, effective-dated and historically traceable.

### HR-EMP-06 — Employee transfer

- **Operations:** propose branch/department/section/team/position/manager change; set effective date/reason; approve where configured; view history.
- **Flow:** proposal → validate target references and scope → approval → apply assignment → retain employment history.
- **Rules:** transfer does not create a new employee or tenant; historical attendance/payroll remains linked to its original period; do not rewrite past assignments.
- **Acceptance:** invalid targets fail; history shows before/after/effective date.

### HR-EMP-07 — Promotion and designation change

- **Operations:** propose grade/designation/position/responsibility change; record reason and date; approve; update current assignment.
- **Flow:** proposal → validate target position/grade → approval → effective-dated update.
- **Rules:** promotion does not automatically change salary; compensation change is a separate operation.
- **Acceptance:** assignment history remains; salary changes only through authorized compensation flow.

### HR-EMP-08 — Employment history, exit and rejoining

- **Operations:** view lifecycle history; record authorized rejoin; validate prior exit and new joining date.
- **Flow:** select eligible former employee → validate status/date → record rejoin and current assignment → retain all prior events.
- **Rules:** prevent contradictory/overlapping dates under current single-employer model; never erase exit history.
- **Acceptance:** invalid dates and duplicate rejoin fail safely.

### HR-EMP-09 — Employee documents

- **Operations:** upload/reference, categorize, view/download, version/replace, verify, expire and restrict employee documents.
- **Flow:** central document upload → HR metadata/reference saved → authorization checked on every retrieval → expiry may create compliance task.
- **Rules:** no parallel HR file store; retain required document history. Employee publication and ESS visibility follow the explicit HR-ESS-01 policy in Section 21.12; an `ACTIVE` HR record is not proof of employee publication.
- **Acceptance:** unauthorized download denied; expiry searchable; document operations audited.

### HR-EMP-10 — Employee ERP access lifecycle

- **Operations:** provision/link identity; assign roles and branch access; suspend, restore or revoke; inspect access history.
- **Flow:** authorized request → canonical identity/tenant membership → role and branch access assignment → audit.
- **Rules:** employee may exist without login; non-employee ERP users remain valid; HR is not universal user provisioning; respect existing unique employee/identity mapping.
- **Acceptance:** employee creation alone creates no login; revoked access is denied; branch changes are enforced server-side.

## 20.4 Recruitment and applicant tracking

### HR-REC-01 — Manpower requisition

- **Operations:** create requisition with branch, department, position, employment type, headcount, reason, target date and requirements; draft, submit, amend or cancel.
- **Flow:** manager/HR drafts → server validates scope and fields → configured Workflow approval → eligible requisition may create opening.
- **Rules:** draft/submitted/rejected is not approved; approval profile/task UX must be explicitly configured; absence of policy must not be described as human approval.
- **Acceptance:** opening cannot bypass required state; branch authorization and callback replay are tested.

### HR-REC-02 — Job opening

- **Operations:** create opening from eligible requisition; define title, description, requirements, location, opening count, publication dates and channel; publish/close/withdraw.
- **Flow:** recruiter selects eligible requisition → validates dates/headcount → publishes or keeps internal → applications accepted while eligible.
- **Rules:** closed/withdrawn openings reject applications; external portals are optional integrations.
- **Acceptance:** ineligible requisition cannot be used; opening state controls application eligibility.

### HR-REC-03 — Candidate profile

- **Operations:** create/search/view/update candidate; maintain contact, source, skills, experience and resume reference.
- **Flow:** recruiter captures candidate → validates profile → central storage retains resume → profile can be linked to applications.
- **Rules:** candidate PII is restricted; candidate is not an employee until authorized conversion.
- **Acceptance:** candidate data protected; invalid application/candidate pair rejected.

### HR-REC-04 — Application pipeline

- **Operations:** create application; view pipeline; update allowed status; reject/withdraw/close.
- **Flow:** select candidate and open job → validate linkage and eligibility → create application → apply permitted transitions.
- **Rules:** prevent duplicate active application where policy requires; maintain status history.
- **Acceptance:** mismatched references and duplicate active applications fail.

### Approved application-to-opening data and eligibility contract (2026-12-04)

- Each new application references one `job_opening_id`; its requisition is
  derived from that opening. Existing applications are backfilled only where
  exactly one opening matches the tenant/requisition pair. Ambiguous or
  unmatched historical rows remain unchanged for reconciliation.
- A new application requires an approved opening and its approved requisition,
  with publication, activity, and application acceptance enabled. The service
  validates these conditions transactionally with authoritative server time;
  PostgreSQL repeats the insertion guard and locks the opening/requisition.
- Explicit application window fields are UTC-offset timestamps stored as
  `timestamptz`: the start is inclusive and the close is exclusive. A missing
  boundary imposes no restriction. Existing date-only fields remain supported
  as organization-timezone boundaries: opening date at local midnight and
  closing date at midnight after the stated close date.
- Closing, suspending, or deactivating an opening does not invalidate existing
  applications. Reopening returns it to draft for configured Workflow
  submission; the normal eligibility checks must pass before new applications
  are accepted. Changing the requisition is blocked once the opening is
  approved or has applications.

### HR-REC-05 — Candidate screening

- **Operations:** record screening date, reviewer, notes, criteria and outcome only when approved screening policy defines outcome.
- **Flow:** reviewer records evidence → save → explicit authorized action advances/rejects application.
- **Rules:** no inferred score scale or automatic transition; notes are sensitive.
- **Acceptance:** linkage validated; screening persists; no unapproved status transition.

### HR-REC-06 — Interview scheduling and evaluation

- **Operations:** schedule/reschedule/cancel; assign interviewer; record meeting details; capture feedback and scores only under configured scale.
- **Flow:** link interview to application → validate schedule and ownership → interviewer records evaluation → recruiter decides next step.
- **Rules:** evaluation is not itself selection/offer; score range and meaning require policy.
- **Acceptance:** invalid numeric input and mismatched references fail; unauthorized reviewer is denied.

### HR-REC-07 — Candidate selection and offer

- **Operations:** record selection; create/revise/issue/withdraw offer; record proposed position, compensation reference, joining date, expiry and candidate response.
- **Flow:** authorized selection → offer preparation → configured approval → issue → accept/decline/expire.
- **Rules:** offer compensation does not silently become salary; only valid accepted offer can convert.
- **Acceptance:** pre-acceptance conversion fails; offer history retained.

### HR-REC-08 — Accepted-offer conversion

- **Operations:** validate accepted offer; map candidate data; choose joining date/branch/department/position; create employee and onboarding; mark application hired.
- **Flow:** conversion request → validate offer and mandatory fields → create linked employee/onboarding/JOIN history → mark application hired.
- **Rules:** idempotent; retries cannot create duplicate employee/onboarding. Employee numbers follow the tenant-wide sequence in Section 23.2.
- **Acceptance:** unaccepted offer rejected; duplicate conversion safely rejected; all references reconcile.

## 20.5 Onboarding and induction

### HR-ONB-01 — Pre-joining checklist

- **Operations:** create checklist from configured template; assign tasks/owners/due dates; mark pending/completed/waived.
- **Flow:** accepted offer or HR initiation opens onboarding → tasks assigned → evidence/status updated → HR reviews readiness.
- **Rules:** checklist completion requires evidence/authorized confirmation where appropriate; overdue task does not automatically cancel employment.
- **Acceptance:** tasks remain linked to employee/offer and restricted by role.

### HR-ONB-02 — Document collection and verification

- **Operations:** request/upload documents; mark received, pending, verified, rejected or resubmission required.
- **Flow:** HR requests → employee uploads → central reference saved → HR verifies or requests correction.
- **Rules:** upload is not verification; missing mandatory items follow tenant policy.
- **Acceptance:** verification history persists; unauthorized download denied.

### HR-ONB-03 — Appointment and employment letters

- **Operations:** select template; preview/generate draft; approve/sign through configured process; store final reference.
- **Flow:** validate employee/offer data → generate through approved document mechanism → store final version.
- **Rules:** draft is not signed; templates/clauses are controlled; e-signature provider is optional.
- **Acceptance:** generated values match authoritative data and access is restricted.

### HR-ONB-04 — Induction and initial assignment

- **Operations:** schedule induction; assign owner/trainer; record attendance/completion; confirm initial organization and manager assignment.
- **Flow:** onboarding opened → sessions scheduled → attendance/completion recorded → HR closes tasks.
- **Rules:** induction does not automatically confirm probation or grant ERP access.
- **Acceptance:** induction evidence links to employee; incomplete mandatory tasks remain visible.

### HR-ONB-05 — Asset and system-access coordination

- **Operations:** request asset allocation through Asset Management; request ERP access through identity/access boundary; track returned references.
- **Flow:** HR creates onboarding tasks → owning module processes → HR records reference/status.
- **Rules:** HR is not asset inventory or identity source of truth.
- **Acceptance:** downstream references resolve; failures remain visible for retry/reconciliation.

## 20.6 Attendance and time management

### HR-ATT-01 — Attendance punch capture

- **Operations:** capture manual, mobile, imported or device-originated punches where configured; view punch source.
- **Flow:** punch arrives → validate employee, tenant, branch and timestamp → store raw event → attendance calculation consumes eligible events.
- **Rules:** preserve raw events; prevent duplicate replay; use consistent timezone policy; device integration is optional.
- **Acceptance:** invalid scope rejected; duplicate source event does not duplicate attendance; raw history retained.

### HR-ATT-02 — Daily attendance calculation

- **Operations:** calculate duration, first-in/last-out, breaks, late/early status and day result; show explanation.
- **Flow:** punches + effective shift + calendar + attendance policy → calculation → result/exception → employee/manager/HR review.
- **Rules:** grace, rounding and overtime values are configured; ambiguous/missing punches create exceptions; overnight shift work-date is explicit.
- **Acceptance:** calculation reproducible from inputs/policy version; recalculation does not erase raw punches.

### HR-ATT-03 — Missing/incorrect punch correction

- **Operations:** submit correction with date, proposed time and reason; review; approve/reject; inspect original/corrected values.
- **Flow:** request → validate correction window/scope → approval if configured → recalculate attendance → notify requester.
- **Rules:** original punch retained; requester cannot approve own request where prohibited; conflicting corrections handled safely.
- **Acceptance:** invalid window rejected; approved correction applied once; rejection leaves authoritative attendance unchanged.

### HR-ATT-04 — Attendance regularization

- **Operations:** request day-level attendance correction where raw punches are absent/insufficient; provide requested status/hours and reason.
- **Flow:** request → policy validation → manager/HR decision → update derived attendance → update open payroll input if applicable.
- **Rules:** regularization is not raw punch editing; closed payroll corrections use controlled adjustment/reopen.
- **Acceptance:** rejected request has no side effect; approved request is idempotent and audited.

### HR-ATT-05 — Attendance import/device batches

- **Operations:** upload/import batch; validate rows; preview errors/duplicates; commit valid rows; repair/reject invalid rows; inspect history.
- **Flow:** submit file/provider batch → parse/validate → preview → explicit commit → row-level outcome report.
- **Rules:** provider adapters are optional; replay-safe import; malformed rows cannot corrupt unrelated records.
- **Acceptance:** totals reconcile to accepted/rejected/skipped rows; duplicate import safe; batch audited.

### HR-ATT-06 — Attendance period finalization

- **Operations:** review exceptions; preview totals; close period; reopen only with permission/reason where supported.
- **Flow:** review → identify unresolved items → authorized close → payroll consumes stable attendance snapshot.
- **Rules:** no silent discard of exceptions; post-close corrections use controlled process.
- **Acceptance:** blocking exceptions prevent close where configured; payroll can identify source period/version.

### HR-ATT-07 — WFH and business travel

- **Operations:** request/record date range and reason; approve; view attendance calendar and effect.
- **Flow:** employee submits → manager/HR decides → approved state informs attendance calculation.
- **Rules:** WFH/travel is not leave; overlapping leave/state is validated; travel expenses remain in their owning process.
- **Acceptance:** unapproved request does not alter attendance; conflicting states are resolved explicitly.

## 20.7 Shift and workforce scheduling

### HR-SHF-01 — Shift definitions and calendars

- **Operations:** create/edit/deactivate shift; define start/end, breaks, overnight behavior, weekly offs and effective dates.
- **Flow:** configure → validate time ranges → make available for assignments.
- **Rules:** overtime interpretation is policy-driven; overnight work date is unambiguous; closed periods retain historical shift basis.
- **Acceptance:** invalid ranges rejected; calculations use shift effective on work date.

### HR-SHF-02 — Employee shift assignment

- **Operations:** assign/change shift for employee or group; bulk assign where authorized; view history.
- **Flow:** select employee, shift and period → validate employment and branch → save effective assignment.
- **Rules:** reject overlapping assignments unless policy supports them; preserve history.
- **Acceptance:** cross-branch unauthorized assignment denied; effective date deterministic.

### HR-SHF-03 — Shift roster planning

- **Operations:** create roster; assign workers; inspect coverage; publish/revise; employee views published roster.
- **Flow:** manager plans → system checks leave, availability and shift conflicts → manager publishes.
- **Rules:** roster cannot override approved leave or employment status; conflict policy explicit.
- **Acceptance:** conflicts visible before publication; roster versioned and scoped.

### HR-SHF-04 — Shift swap/change request

- **Operations:** request swap with counterpart/date; validate coverage; approve/reject; update roster.
- **Flow:** request → validate both employees → approval → update both assignments → notify.
- **Rules:** prevent duplicate/conflicting swaps and rest/working-hour violations.
- **Acceptance:** rejection leaves roster unchanged; approved swap updates once.

### HR-SHF-05 — Overtime and shift allowances

- **Operations:** request/authorize overtime; record actual hours; validate attendance; classify eligible allowance; pass approved inputs to payroll.
- **Flow:** request/record → manager approval → attendance validation → payroll input.
- **Rules:** multiplier, limits and allowances are tenant/jurisdiction policy; never infer statutory rates.
- **Acceptance:** unapproved hours are not paid automatically; payroll traces amounts to approved source.

## 20.8 Leave and holiday management

### HR-LVE-01 — Leave types and policies

- **Operations:** configure types, eligibility, accrual, carry-forward, expiry, encashment, attachments and approval route.
- **Flow:** HR configures → validates effective dates/rules → activates for eligible groups.
- **Rules:** tenant-specific, versioned policies; no retroactive rewrite of consumed balances without explicit adjustment.
- **Acceptance:** only eligible types shown; transaction policy version traceable.

### HR-LVE-02 — Leave balances and transactions

- **Operations:** initialize opening balance; run accrual; adjust; carry forward; view transaction ledger and available balance.
- **Flow:** opening/accrual/approved leave → ledger transaction → balance recalculated.
- **Rules:** balance derives from ledger; negative balance only if policy allows; duplicate accrual idempotent.
- **Acceptance:** balance reconciles; repeated accrual does not double-credit; adjustment requires reason/permission.

### HR-LVE-03 — Leave application

- **Operations:** select type/date range/part-day/reason/attachment; submit; track status; cancel where permitted.
- **Flow:** request → eligibility, balance and overlap validation → configured approval → calendar/balance/attendance/payroll effects.
- **Rules:** weekend/holiday/half-day behavior configured; overlapping requests prevented; submission is not approval; cancellation reverses through ledger.
- **Acceptance:** overlap rejected; rejected request does not consume balance; approved leave consumes once.

### HR-LVE-04 — Leave review and decision

- **Operations:** view assigned requests; inspect balance/team coverage; approve/reject with comment.
- **Flow:** Workflow task where configured → authorized reviewer decides → HR callback applies effect → employee sees final state.
- **Rules:** prevent requester self-approval where required; validate branch/reviewer authority; conflicting decisions rejected.
- **Acceptance:** unauthorized reviewer denied; callback replay does not duplicate leave transaction.

### HR-LVE-05 — Cancellation, carry-forward and encashment

- **Operations:** cancel request; process carry-forward/expiry; request/process encashment where applicable.
- **Flow:** authorized action → policy validation → approval if required → reversal/credit/debit ledger transaction.
- **Rules:** do not delete consumed transactions; eligibility and approval explicit.
- **Acceptance:** reversal references original transaction; repeated processing idempotent.

### HR-LVE-06 — Holiday and weekly-off calendar

- **Operations:** maintain holidays, weekly offs and calendar assignment by applicable branch/group.
- **Flow:** HR configures → validates dates/scope → assigns calendar → attendance and leave consume effective calendar.
- **Rules:** resolve overlaps; calendar edits do not silently alter closed payroll.
- **Acceptance:** correct effective calendar used; employees see applicable calendar only.

## 20.9 Payroll and compensation

### HR-PAY-01 — Salary components and structures

- **Operations:** maintain earnings/deductions, classification, calculation ordering and reusable structures.
- **Flow:** payroll admin configures → validates formula/dependency/effective dates → activates structure.
- **Rules:** formula and tax treatment must be explicit; component changes versioned; no unverified statutory assumption.
- **Acceptance:** invalid dependencies rejected; historical payslips retain calculation basis.

### HR-PAY-02 — Employee salary assignment/revision

- **Operations:** assign structure and effective compensation; revise; approve; inspect salary history.
- **Flow:** prepare assignment → validate employee/structure/dates → approval → effective assignment.
- **Rules:** no ambiguous overlapping effective assignments; sensitive data audited; promotion does not implicitly revise salary.
- **Acceptance:** payroll uses correct effective assignment; salary access restricted; history retained.

### HR-PAY-03 — Payroll period and run preparation

- **Operations:** open period; define date range; identify eligible population; review inputs; create run.
- **Flow:** payroll executive opens period → validate dates/duplicates → snapshot input scope → create run.
- **Rules:** prevent duplicate periods/runs; snapshot input scope traceable. Every active employee in a payroll calculation must have exactly one salary assignment covering the entire period. A missing, partial-period, or overlapping assignment blocks calculation; no zero-pay substitution or proration is inferred.
- **Acceptance:** invalid/overlapping period rejected; run input scope traceable; missing or ambiguous salary inputs identify affected employees and prevent payslip creation/replacement.

### HR-PAY-04 — Payroll calculation

- **Operations:** calculate/recalculate eligible run; inspect employee components; view errors.
- **Flow:** salary + attendance/leave + approved overtime + adjustments/loans/reimbursements + configured statutory rules → calculation → payslips/totals → validation.
- **Rules:** deterministic from persisted inputs; no unverified legal rates; calculation requires exactly one assignment covering the full period for every active employee; missing, partial-period, or overlapping assignments block before payslip writes; validation records the affected employees as blocking errors; close rechecks assignments to prevent stale validation from finalizing an invalid run; closed/approved run cannot be silently recalculated.
- **Acceptance:** totals reconcile; unchanged inputs produce deterministic results; invalid salary assignments block calculation with affected employee identifiers and leave existing payslips/run state unchanged; invalid assignments found during validation or close prevent progression.

### HR-PAY-05 — Payroll validation and review

- **Operations:** run validations; inspect exceptions; compare period changes; correct source inputs; recalculate; record review.
- **Flow:** calculate → validate → resolve exceptions → reviewer sign-off → ready for approval.
- **Rules:** distinguish warning from blocking error; no silent employee exclusion; validation policy versioned.
- **Acceptance:** blocking error prevents progression; warning acknowledgement audited.

### HR-PAY-06 — Payroll approval and close

- **Operations:** submit for approval; approve/reject; close run/period; controlled reopen if supported.
- **Flow:** reviewed run → canonical Workflow where configured → HR callback → close/finalize.
- **Rules:** requester self-approval prevention where required; replay safe; close requires valid prior state.
- **Acceptance:** premature close rejected; replay has no duplicate effect; closed period resists unauthorized edits.

### HR-PAY-07 — Payslips and payroll statements

- **Operations:** generate payslips, payroll register and bank-transfer statement; explicitly release or withdraw individual or branch-scoped batches; employees view only their own currently released payslips.
- **Flow:** approved Workflow/BPM payroll run → close/finalize → explicit authorized release → ESS disclosure; withdrawal is explicit and retains release history.
- **Rules:** `DRAFT` and `FINALIZED` are hidden from ESS; `RELEASED` is visible only to its linked employee; `WITHDRAWN` is hidden and retained. Release requires a closed, approved payroll run and the dedicated `hr.payroll.payslip.release` permission; payroll, generic HR and manager permissions do not imply release. A releaser must also have explicit access to the employee's branch through the tenant's user-to-branch access assignments. Tenant Administrators may grant or revoke selected branch access; revocation blocks subsequent operations. Branch is an application authorization scope, while PostgreSQL RLS remains tenant-scoped under ADR-0041. No automatic release or mandatory second approval. Tenant-configured separation of duties, when enabled, prevents the releaser from being the preparer or finalizer. The optional `HR_PAYSLIP_RELEASE` Workflow/BPM integration is implemented and verified for the bounded path by PostgreSQL CI; approval remains separate from the explicit release action. A correction requires `hr.payslip.update`, a mandatory reason, an expected active document version and an idempotency key. It creates an immutable replacement with allowlisted display metadata only; payroll calculations and amounts cannot be changed through this operation. Each replacement has a separate release gate, preserves prior release/audit history, and becomes current in ESS only after explicit release. Migrations `0037_hr_payslip_correction_versions` and `0038_hr_payslip_correction_app_grants` passed PostgreSQL CI run [46941616825](https://github.com/Sachin-Salgar/ERP/actions/runs/46941616825) on exact commit `56f634ecfa33ec432efc9627852fa295f5798c8f` (34 integration files/55 tests, including the production-equivalent migration-role test). Frontend CI run [46944841717](https://github.com/Sachin-Salgar/ERP/actions/runs/46944841717) on the same commit passed formatting, analysis, 107 Flutter tests, and the Web release build. Backend CI run [47030179930](https://github.com/Sachin-Salgar/ERP/actions/runs/47030179930) passed on exact commit `d087f009237e85131658fdc7143a8382aa980ac8`, including the PostgreSQL integration suite, migration-role fidelity, and all eight Browser E2E steps. The HR payroll browser flow verifies initial release, immutable display-only correction, pending-version visibility, unchanged payroll amounts, explicit corrected-version release and retained release history. A separate migration rollback/recovery rehearsal is not verified; amount-changing corrections remain blocked pending an authorized payroll-adjustment create/approval path.
- **Acceptance:** unreleased/withdrawn and cross-employee records are not visible; authorized release and withdrawal are idempotent and audited with actor, tenant, time, period, employee, release version and authorization context; batch actions enforce the same branch and payroll gates.

### HR-PAY-08 — Loans, advances, reimbursements and adjustments

- **Operations:** request/record loan or advance; define repayment schedule; submit reimbursement with evidence; approve; track balance.
- **Flow:** request → validation → Workflow where configured → HR records approved item → payroll consumes approved item.
- **Rules:** not a second accounting system; no self-approval; prevent duplicate deductions; Finance contract owns posting.
- **Acceptance:** unauthorized claim denied; repayment reconciles; replay cannot duplicate deductions.

### HR-PAY-09 — Statutory declarations and calculations

- **Operations:** collect declarations/proofs; verify; configure effective statutory rules; calculate applicable deductions/contributions; report exceptions.
- **Flow:** employee submits → HR verifies → payroll applies effective rule → reviewer validates.
- **Rules:** PF, ESI, PT, TDS, labour welfare fund, gratuity, bonus and minimum-wage coverage depends on law, establishment and employee applicability; no universal legal-compliance claim.
- **Acceptance:** calculation identifies rule version and input basis; unsupported cases flagged; evidence audited.

### HR-PAY-10 — Payroll-to-Finance posting

- **Operations:** prepare idempotent posting request; validate payroll totals; submit; inspect Finance reference/status; reconcile failures.
- **Flow:** approved and closed/finalized payroll → HR request → Finance validates and creates accounting entry → Finance returns reference → HR reconciles.
- **Rules:** HR never writes Finance ledger tables; do not invent accounts, journal rules or endpoints. Current implementation status records the payroll Finance consumer contract as missing.
- **Acceptance:** no posting before eligible state; duplicate request safe; failure visible; Finance owns accounting persistence.

### HR-PAY-11 — Disbursement tracking

- **Operations:** prepare authorized bank output; export; import/reconcile payment confirmation; record failed/reissued payments.
- **Flow:** finalized payroll → payment output → external bank/provider → confirmation/reconciliation.
- **Rules:** provider not assumed; payroll close, accounting posting and bank settlement are distinct; protect account data.
- **Acceptance:** payment status traceable per employee/period; failed payment not marked paid.

## 20.10 Indian statutory and employment compliance

### HR-CMP-01 — Compliance applicability

- **Operations:** record establishment/registration, jurisdiction, employee group applicability, effective dates and responsible owner.
- **Flow:** compliance user records applicability → validates evidence/dates → applicable tasks/rules become available.
- **Rules:** no blanket assumption every statutory scheme applies to every tenant/employee; legal applicability requires review.
- **Acceptance:** obligation has basis, owner and effective period; missing applicability is visible.

### HR-CMP-02 — Statutory rule versions

- **Operations:** maintain verified rule versions and effective dates; approve/publish; inspect history.
- **Flow:** authorized admin enters reviewed rule → validate → publish → payroll uses period-effective version.
- **Rules:** thresholds/rates from authoritative reviewed source; do not retroactively alter closed payroll.
- **Acceptance:** calculation records rule version; overlapping active versions prevented or resolved.

### HR-CMP-03 — PF, ESI, PT, TDS and other applicable deductions

- **Operations:** maintain employee applicability/identifiers; calculate contributions/deductions; review exceptions; generate supported registers/exports.
- **Flow:** verified inputs + effective rule → calculation → validation → authorized report/export.
- **Rules:** eligibility, wage definitions, caps, location and establishment coverage are rule-specific; no claim of complete filing/return capability without evidence.
- **Acceptance:** input/rule traceability; inapplicable employee not charged without rule; exceptions reviewable.

### HR-CMP-04 — Gratuity, bonus, minimum wage and labour welfare

- **Operations:** maintain service/wage inputs; calculate estimates/obligations where supported; review eligibility; provide settlement/report inputs.
- **Flow:** history + effective rule → eligibility → calculation/exception → review.
- **Rules:** estimates are not legally certified; qualifying service/wage/coverage need approved rules.
- **Acceptance:** output explains inputs/rule; unsupported case flagged.

### HR-CMP-05 — Compliance and expiry tasks

- **Operations:** run expiry sweep; view/assign due tasks; update status; attach evidence; close/reopen according to approved lifecycle.
- **Flow:** scan finds due item → create/reconcile task → owner acts → evidence reviewed → task closed.
- **Rules:** identify an expiry occurrence by tenant, source type, source record and expiry date. Repeated/concurrent sweeps must not duplicate an occurrence or reopen a completed task; a changed expiry date is a new occurrence. Do not invent a recurrence interval.
- **Acceptance:** first-run task creation remains verified; repeat/concurrent sweeps must not create uncontrolled duplicates; tenant/branch isolation enforced.

### HR-CMP-06 — Grievances, warnings, discipline and investigations

- **Operations:** register case; assign handler; record chronology/evidence/response/outcome; close; restrict access.
- **Flow:** restricted intake → case assignment → investigation/review → decision → communication → archive.
- **Rules:** case-specific least privilege; protect complainant/witness details; company/legal procedure requires approval.
- **Acceptance:** unauthorized user denied; chronology complete; access/change audited.

### HR-CMP-07 — Policy acknowledgement and agreements

- **Operations:** publish versioned policy/agreement; target employees; collect acknowledgement; remind; report.
- **Flow:** HR publishes version → employee receives task → acknowledges or records exception → HR reports.
- **Rules:** acknowledgement references exact version/time; it is not legal consent where separate consent is required.
- **Acceptance:** revised policy can require new acknowledgement; historical acknowledgements retained.

## 20.11 Employee self-service and HR requests

### HR-ESS-01 — Own profile and employee home

- **Operations:** view own profile, branch, department, manager, employment summary and permitted document links.
- **Flow:** authenticated user resolves through canonical identity-to-employee link → backend filters to linked employee → returns permitted fields.
- **Rules:** use separate ESS routes and `ess.*` permissions from generic HR routes and `hr.*` permissions. Resolve ownership only from the authenticated ERP identity-to-employee link; never accept a client-supplied employee ID as ownership proof. ESS availability is configurable by tenant policy, employee category and permissions. Unlinked users fail safely. Employees may see only allowlisted own fields returned by the backend; bank and government identifiers remain masked, compensation is limited to released own statements, and documents require the explicit publication and category policy in Section 21.12. Medical, disciplinary, grievance, investigation and confidential-note data are hidden unless a specific policy and permission allow access.
- **Acceptance:** API proves own-only access; unlinked and cross-employee attempts denied.

### HR-ESS-02 — Personal information change requests

- **Operations:** submit permitted changes with reason/evidence; track approval; withdraw if allowed.
- **Flow:** employee submits → validate linked employee and editable-field policy → review/approval → update master data → notify.
- **Rules:** ESS permission is distinct from HR-wide employee update; protected identity/bank fields require explicit authorization.
- **Acceptance:** cannot update another employee; unapproved change does not alter master data.

### HR-ESS-03 — Leave, attendance and roster self-service

- **Operations:** view own balances/calendar/attendance/roster; submit leave, correction and regularization; track decisions.
- **Flow:** resolve linked employee → validate policy → invoke existing HR operation → reflect workflow result.
- **Rules:** own-record filter mandatory; frontend route permission must match backend ESS contract; request and approval rights are separate. Leave records may be downloaded only where an explicitly released document exists; record visibility alone does not publish an attachment.
- **Acceptance:** test own/other/unlinked user, manager and unauthorized branch cases.

### HR-ESS-04 — Payslip and compensation self-service

- **Operations:** list and view the authenticated employee's currently released payslips; document download requires the explicit publication policy in Section 21.12 and a bound, authorized file.
- **Flow:** resolve employee link → select only released payslips from closed payroll runs → return the allowlisted statement and audit the read.
- **Rules:** `DRAFT`, `FINALIZED` and `WITHDRAWN` remain hidden; no cross-employee or cross-tenant access; no salary-master disclosure. Release is a distinct, audited action and withdrawal hides the slip without deleting history. A released payslip is currently viewable as statement data; no ESS binary-download path is implemented.
- **Acceptance:** own released payslip succeeds; unreleased, withdrawn, other-employee, unlinked, disabled-HR and unauthorized requests fail safely; release/withdrawal and ESS visibility are verified against PostgreSQL.

### HR-ESS-05 — Employee service requests

- **Operations:** request employment/salary certificate, ID card, address correction, document copy or HR clarification; attach evidence; track response.
- **Flow:** categorized request → HR queue/owner → assignment and processing → response/document → closure.
- **Rules:** category, SLA and approval configurable; request does not itself mutate master/payroll without corresponding authorized operation.
- **Acceptance:** requester sees own request; assigned HR sees permitted queue; status history retained.

### HR-ESS-06 — Reimbursement, loan and advance requests

- **Operations:** submit claim/request with evidence; inspect approval and repayment status.
- **Flow:** employee submits → validate → configured approval → HR/payroll records approved item → owning Finance integration applies.
- **Rules:** ESS is request surface, not accounting ledger; no self-approval; limits are policy-controlled.
- **Acceptance:** duplicate/unauthorized requests rejected; approved amount flows once.

## 20.12 Performance management

### HR-PERF-01 — Performance cycle

- **Operations:** create/edit/publish cycle; define eligible population, period, stages, reviewers, deadlines, templates and rating scale.
- **Flow:** HR configures → validates dates/reviewer policy → publishes → tasks assigned.
- **Rules:** do not invent reviewer assignment or rating scale; full appraisal policy is unresolved in implementation status.
- **Acceptance:** eligible population and reviewer assignment deterministic and auditable.

### HR-PERF-02 — Goals and KPIs

- **Operations:** create goals; assign owner/period/target/measurement/weight where configured; track progress; revise historically.
- **Flow:** employee/manager proposes → review if configured → active goal → progress updates.
- **Rules:** formulas/weights configured; goals do not automatically change salary/promotion.
- **Acceptance:** ownership/period validated; history retained.

### HR-PERF-03 — Self and manager assessment

- **Operations:** self-assessment; manager assessment; evidence/comments; submit/review/reopen through authorized action.
- **Flow:** cycle opens → self-review → manager review → calibration if configured → final review.
- **Rules:** stages/scales/reviewer assignments require policy; generic performance records do not prove complete assessment lifecycle.
- **Acceptance:** unauthorized reviewer denied; stage history retained; final record immutable except controlled correction.

### HR-PERF-04 — Peer feedback and calibration

- **Operations:** nominate reviewers; collect feedback; manage visibility; calibrate where policy defines it.
- **Flow:** nomination → feedback → HR/manager review → calibration → final rating.
- **Rules:** confidentiality and visibility must be explicit; calibration changes require reason/audit.
- **Acceptance:** only authorized users see feedback; original ratings retained.

### HR-PERF-05 — Development and improvement plans

- **Operations:** create development plan/PIP; assign goals, training, mentor and milestones; review progress; close/extend.
- **Flow:** review outcome → manager/HR creates actions → employee acknowledges → progress review.
- **Rules:** PIP is sensitive and does not automatically trigger discipline or termination.
- **Acceptance:** ownership/due dates traceable; restricted access enforced.

### HR-PERF-06 — Promotion/increment recommendations

- **Operations:** propose promotion/increment; record rationale; route approval; hand off to employee and compensation operations.
- **Flow:** recommendation → policy/budget review → decision → approved effective-dated change.
- **Rules:** recommendation is not an actual promotion/salary change.
- **Acceptance:** rejected recommendation has no side effect; approved change references resulting records.

## 20.13 Training, skills and certification

### HR-TRN-01 — Employee skills and skill matrix

- **Operations:** add skill, proficiency, evidence, assessor and date; view matrix by employee/team/branch.
- **Flow:** record skill → validate/assess → update matrix with history.
- **Rules:** proficiency scale configured; skill claim is not certification.
- **Acceptance:** history retained; unverified skills distinguishable.

### HR-TRN-02 — Training program/catalog

- **Operations:** create/edit/deactivate program; define objectives, duration, category, prerequisites, trainer and certification applicability.
- **Flow:** coordinator defines → validates metadata → program becomes available.
- **Rules:** pass threshold, assessment and certificate rules must be explicit; current implementation status flags hard-coded threshold as unapproved.
- **Acceptance:** inactive program cannot receive new enrolments; policy versioned.

### HR-TRN-03 — Training batches and enrollment

- **Operations:** create batch/session; set trainer, venue, dates and capacity; enroll/waitlist/cancel employees.
- **Flow:** create batch from program → validate capacity/dates → enroll → publish schedule.
- **Rules:** complete batch-creation UI is not currently verified; prevent duplicate enrolment and schedule conflicts.
- **Acceptance:** capacity/linkage correct; unauthorized branch enrolment denied.

### HR-TRN-04 — Training attendance and completion

- **Operations:** record attendance, completion evidence and assessment outcome under program policy.
- **Flow:** employee attends → trainer records attendance → assessment captured → completion calculated from approved criteria.
- **Rules:** do not treat hard-coded score threshold as policy; score range/pass criteria configured; attendance and pass are distinct where required.
- **Acceptance:** invalid score rejected; result reproducible; branch authorization enforced.

### HR-TRN-05 — Certificates and renewal

- **Operations:** issue/verify/revoke/renew certificate; record issuer, issue/expiry dates and evidence; track expiry.
- **Flow:** eligibility met → authorized issue → expiry task → renewal/revocation recorded.
- **Rules:** enrollment/completion alone does not imply certificate; program rules govern.
- **Acceptance:** certificate linked to evidence; expiry tracked; previous certificate history retained.

### HR-TRN-06 — Training needs and skill gaps

- **Operations:** define role skill requirements; compare verified employee skills; identify gaps; recommend training; report coverage.
- **Flow:** role requirements + employee matrix → gap analysis → recommendation → manager/HR review.
- **Rules:** skill levels configured; recommendation does not automatically enroll.
- **Acceptance:** missing/stale evidence visible; branch report scoped.

## 20.14 Engagement, welfare and communication

### HR-ENG-01 — Announcements

- **Operations:** draft/review/publish/schedule/expire/archive HR notices; target branch/department/group.
- **Flow:** HR prepares → review if required → publish through shared notification/document channels → track acknowledgement where supported.
- **Rules:** validate target audience; confidential content excluded from broad notices.
- **Acceptance:** target restrictions enforced; publication history retained.

### HR-ENG-02 — Feedback and surveys

- **Operations:** configure survey/audience/period; collect responses; report aggregates; close survey.
- **Flow:** prepare → publish → employee response → close → authorized analysis.
- **Rules:** anonymity must be explicit; do not claim anonymous if identity stored; suppress unauthorized individual responses.
- **Acceptance:** audience and retention match stated survey design.

### HR-ENG-03 — Recognition and welfare

- **Operations:** create recognition/activity; nominate employee; record reason/date; manage participation.
- **Flow:** nomination/activity → authorized review → publish/record → report.
- **Rules:** recognition does not change payroll unless a separate approved incentive is created.
- **Acceptance:** history auditable; payroll impact explicit and separate.

### HR-ENG-04 — Grievances and workplace investigations

- **Operations:** submit grievance; acknowledge; assign investigator; record evidence/actions; communicate outcome; close/reopen by policy.
- **Flow:** restricted intake → case assignment → investigation → decision → communication → retention.
- **Rules:** case-specific access; protect complainant/witness data; legal/company procedure requires approval.
- **Acceptance:** unauthorized access denied; chronology and access audit complete.

## 20.15 Separation and exit management

### HR-EXT-01 — Resignation

- **Operations:** submit resignation; record requested last day/reason; acknowledge; review/decide; track notice.
- **Flow:** employee/HR initiates → manager/HR review → configured approval → confirmed exit date → exit checklist.
- **Rules:** request is not completed exit; date cannot precede joining; status changes only through authorized decision.
- **Acceptance:** invalid dates rejected; history retained; callback replay safe.

### HR-EXT-02 — Notice and early release

- **Operations:** calculate notice; request waiver/buyout/early release; approve; record revised last day.
- **Flow:** accepted resignation → derive notice from terms/policy → exception request → decision → final date.
- **Rules:** no universal notice duration or deduction; source terms shown.
- **Acceptance:** waiver authorized/audited; calculation traceable.

### HR-EXT-03 — Exit checklist, handover and asset recovery

- **Operations:** create checklist; assign manager/IT/asset/HR tasks; record handover; confirm asset return through Asset Management; request access revocation through identity boundary.
- **Flow:** exit initiated → tasks assigned → owning teams complete → HR reviews outstanding items.
- **Rules:** HR does not duplicate asset inventory or identity records.
- **Acceptance:** outstanding items visible; references reconcile; completion audited.

### HR-EXT-04 — Exit interview

- **Operations:** schedule interview; record feedback/reason; restrict access; report aggregate trends.
- **Flow:** eligible exit → interview → restricted record → authorized analysis.
- **Rules:** sensitive feedback excluded from ordinary employee view; participation policy explicit.
- **Acceptance:** access restricted; aggregate reports do not leak notes.

### HR-EXT-05 — Full and final settlement

- **Operations:** assemble final salary, attendance, leave, notice, reimbursement, loan, statutory/gratuity/bonus items where applicable; validate, review, approve and finalize.
- **Flow:** last day confirmed → inputs collected → calculation/exceptions → approval → settlement statement → payroll/Finance handoff.
- **Rules:** no unapproved deduction; statutory rules require applicability; closed payroll not silently rewritten; Finance owns accounting.
- **Acceptance:** every line traces to source/rule; blocking inputs prevent finalization; duplicate finalization prevented.

### HR-EXT-06 — Relieving and experience documents

- **Operations:** prepare template; validate dates; generate draft; approve/sign; store final; provide permitted employee copy.
- **Flow:** required exit gates satisfied → generate → store → deliver.
- **Rules:** draft not represented as issued; templates controlled.
- **Acceptance:** dates match employee history; final version retrievable and audited.

## 20.16 HR reporting, analytics and administration

### HR-RPT-01 — Employee register

- **Operations:** search/filter by branch, department, status, category, manager, position and joining date; export permitted fields.
- **Flow:** select filters → backend applies tenant/branch and field permissions → return results.
- **Rules:** salary/bank/identity/case data excluded unless separately authorized; pagination/filtering server-side.
- **Acceptance:** no cross-scope records; export follows screen permissions.

### HR-RPT-02 — Headcount, movement and vacancy reports

- **Operations:** as-of headcount; joins/exits/transfers; planned versus actual; vacancy reports.
- **Flow:** select period/scope → effective-dated records aggregated → authorized drill-down.
- **Rules:** inclusion rules for active, notice, suspended, contract and temporary categories must be defined; do not double-count.
- **Acceptance:** reconciles to lifecycle records; as-of behavior explicit.

### HR-RPT-03 — Attendance, leave, shift and overtime reports

- **Operations:** absenteeism, late/early, missing punches, overtime, leave use, shift coverage and exceptions.
- **Flow:** select period/branch/team → aggregate authorized records → permitted drill-down.
- **Rules:** distinguish approved events from draft requests.
- **Acceptance:** totals reconcile; employee drill-down restricted.

### HR-RPT-04 — Payroll cost and compensation reports

- **Operations:** payroll register, gross/net, component totals, overtime, deductions and branch/department cost.
- **Flow:** select identified run state → aggregate authorized payroll data → summary/drill-down.
- **Rules:** distinguish calculated, approved, closed, posted and paid; payroll visibility restricted.
- **Acceptance:** totals reconcile to run/payslips; status is not overstated.

### HR-RPT-05 — Recruitment, performance and training reports

- **Operations:** pipeline, time-to-hire, review completion, training participation and certification status.
- **Flow:** query source records → apply metric definitions and scope → report.
- **Rules:** metric numerator/denominator/date basis documented; do not infer missing milestones.
- **Acceptance:** metrics reproducible; sensitive candidate/review data restricted.

### HR-RPT-06 — Compliance and employee-relations reports

- **Operations:** due/overdue obligations, document expiry, statutory exceptions and case workload.
- **Flow:** applicability/task records → filters → authorized report and action.
- **Rules:** distinguish tracking from legally validated filing; grievance details excluded from broad dashboards.
- **Acceptance:** counts reconcile; scope enforced; no unsupported compliance claim.

### HR-ADM-01 — HR policies and catalogs

- **Operations:** maintain employment categories/statuses and attendance, leave, shift, payroll, performance, training and compliance configuration.
- **Flow:** authorized admin edits → validate dependencies → approval/publication if configured → effective configuration used by new transactions.
- **Rules:** version/effective-date policy; existing records retain historical basis; no generic hard-coded policy defaults.
- **Acceptance:** inactive config cannot be newly selected; changes audited.

### HR-ADM-02 — Workflow and approval configuration

- **Operations:** configure supported HR document profiles using existing Workflow administration; view submissions/decisions in HR.
- **Flow:** HR submits supported document/version/branch context → Workflow owns tasks/decisions → callback applies HR effect → status reconciled.
- **Rules:** no parallel approval engine; unsupported document types fail closed; no unsupported policy is described as human approval; recovery limits remain as implementation status documents.
- **Acceptance:** supported profile has positive, negative, branch-scope, replay and recovery tests.

### HR-ADM-03 — Audit, retention and privacy

- **Operations:** inspect authorized audit history; use central governance for retention/privacy requests.
- **Flow:** sensitive operation → central audit metadata → authorized review → retention/privacy process.
- **Rules:** no separate HR audit store; avoid unnecessary PII/secrets in logs; retention requires approved policy/legal review.
- **Acceptance:** sensitive changes/decisions/access are auditable; users cannot alter audit records.

**HR-ADM-03 audit export security — 2026-12-04:** Tenant audit reads
and exports require separate `security.audit_log.read` /
`security.audit_log.export` permissions and security-module entitlement.
Export now applies actor, action, resource type/id, correlation and date
filters consistently with audit read, is tenant-scoped, and does not expose
other tenant events. Security-critical audit writes remain in the existing
transaction/audit framework. Retention, privacy-request and complete
sensitive-category audit coverage remain outside this bounded slice.

## 20.17 Cross-module contracts

| Integration            | HR responsibility                                      | System of record / boundary                                             | Rule                                                                    |
| ---------------------- | ------------------------------------------------------ | ----------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| Identity/access        | Employee-user link and access lifecycle request        | Platform identity, tenant membership, RBAC and branch access            | Employee creation is separate from login                                |
| Workflow/BPM           | Submit supported HR document and apply callback effect | Canonical Workflow owns definitions/tasks/decisions; HR owns HR records | No second workflow engine                                               |
| Documents              | Employee/candidate/HR document references              | Central file/document storage                                           | No parallel file store                                                  |
| Finance                | Approved payroll posting request and reconciliation    | Finance owns accounting persistence                                     | No direct Finance table writes; payroll consumer contract remains a gap |
| Asset Management       | Asset issue/return request and reference               | Asset Management                                                        | No duplicate asset inventory                                            |
| Manufacturing/Projects | Employee/skill/shift/availability references           | Owning operational module                                               | HR remains authoritative for employee data                              |
| Attendance devices     | Device/import events                                   | Integration adapter/provider                                            | Optional integration; replay-safe events                                |
| Notifications          | HR event and recipient intent                          | Shared notification framework                                           | Notification is not authoritative transaction                           |
| Analytics              | HR metric definitions and authorized data              | Shared reporting boundary                                               | Reports do not mutate HR source records                                 |

## 20.18 Acceptance and release rules

A table, service method, API route, navigation item or screen alone does not make a feature complete. Each feature requires risk-appropriate evidence:

1. Unit tests for validation, calculation and state transitions.
2. API/security tests for authentication, permission, employee-self access, tenant isolation and branch scope.
3. PostgreSQL integration tests for RLS, foreign-key ownership, transactions, concurrency, replay and persistence.
4. Workflow tests for configured approval, rejection, unauthorized decision, self-approval denial, callback replay and recovery where applicable.
5. Flutter tests for rendering, validation, permission visibility and error states.
6. Browser E2E for representative PostgreSQL-backed end-to-end flows, negative cases and reload/persistence.
7. Documentation reconciliation after implementation evidence exists.

This architecture document is authoritative for current requirements, status and evidence; the companion implementation-status document is only a pointer. Keep bounded verified slices distinct from the broader target. HR remains PARTIAL. Unresolved implementation or policy boundaries include approval-required recruitment, completion and acceptance of the approved ESS authorization contract, statutory breadth, payroll-to-Finance contract, appraisal policy, training pass/certificate policy and compliance task assignment/resolution. HR-PAY-SAL-01 adopts the fail-closed full-period salary assignment rule recorded in Section 20.9; proration and zero-pay policy remain undefined, and D-03 blocks payroll calculation pending an approved policy input. HR-INT-WF-01 is recorded as verified in Section 24. This specification does not silently resolve other open decisions.

## 20.19 Existing implementation preservation checklist

The following existing capabilities must be retained in future gap analysis rather than recreated. Their existence does not imply complete UI or lifecycle acceptance:

- Employee master, employee code/identity references, employment status, branch/department/position/manager assignment, employment history, transfer, exit and rejoin.
- Business units, divisions, departments, sections, teams, positions, grades and headcount plans.
- Recruitment requisitions, job openings, candidates, applications, screening records, interview scheduling/evaluations, job offers and accepted-offer onboarding/conversion.
- Employee documents and central document references; employee access lifecycle and access history.
- Attendance punches, calculations/state history, corrections/regularizations, missing-punch cases, attendance imports/batches/rows, WFH and business-travel requests, overtime, shifts, calendars and employee shift assignments.
- Leave types/policies, balances, transactions, requests, cancellations, accrual/policy runs, holidays and leave encashments.
- Salary components/structures and employee salary assignments; payroll periods/runs, payslips, adjustments, loans, reimbursements, statutory declarations/calculations/records, settlements, reversals and HR-side Finance posting staging.
- Performance cycles, goals, reviews, feedback, competencies, rating scales, promotion records and development plans.
- Training programs/catalog/batches, employee skills, training records/enrollments/assessments/certificates.
- Compliance records/tasks, investigations, grievances, warnings, disciplinary actions, employee agreements, policy acknowledgements, exit records and exit interviews.
- Employee requests, ESS entry points, workforce analytics/report endpoints and Flutter HR workspaces.
- Existing HR permission/scope checks, tenant RLS, branch authorization, composite tenant ownership constraints, Workflow integration and replay/idempotency protections.

Use the implementation-status document and current source/tests to classify each item as implemented and verified, partially implemented, blocked by a business decision/contract, or not implemented.

## 20.20 Deferred capabilities and explicit non-goals

Do not add by implication:

- Multiple employing legal entities within one tenant, simultaneous group-company employment or legal-entity-specific payroll.
- A new HR microservice or separate HR database.
- A second identity, RBAC, Workflow, document, notification, audit or accounting subsystem.
- Assumed biometric hardware, bank/payment provider, job portal, e-signature or external training provider.
- Universal Indian statutory rates or blanket applicability of every statutory scheme.
- Automatic salary changes from promotion; automatic confirmation/termination from elapsed dates; automatic candidate selection from interview scores.
- Unapproved appraisal rating scales, training pass thresholds, certificate rules, compliance recurrence behavior, recruitment approval profiles, salary proration, or zero-pay treatment.
- Predictive/AI workforce decisions that modify authoritative HR records.

These require a separate approved business decision and, where relevant, an ADR or integration contract before implementation.

## 21. HR Business Rules and Decision Register

This section records the business decisions approved during HR product discovery. These rules extend the functional specification in Section 20; they do not replace, narrow, or remove any existing HR capability, implementation-preservation requirement, acceptance criterion, or deferred-scope statement.

**Preservation rule:** Existing HR tables, APIs, services, permissions, workflows, Flutter screens, integrations, tests, and documented capabilities must be inspected and preserved. Do not delete, rename, redesign, or duplicate an existing capability merely to fit this decision register. Where an existing implementation differs from an approved rule, document the gap and plan a compatible change; do not silently discard existing behavior or data.

**Implementation status:** These are approved business requirements, not evidence that the corresponding functionality is implemented. The HR module remains `PARTIAL` until each capability has implementation and acceptance evidence recorded in the implementation-status document.

### 21.1 Approval architecture — approved policy

All HR processes that require approval shall use the existing canonical Workflow/BPM engine (ADR-0043). HR shall not introduce a second approval engine.

Use a **hybrid approval model**:

- Provide standard approval templates for applicable HR processes.
- Allow each tenant to customize its approval templates and routing within platform security and workflow constraints.
- Make approval configuration available per workflow/process, rather than hard-coding a universal approver hierarchy or job title.
- Support the configured approval levels and sequence required by the process, including single-step and multi-step approval.
- Resolve approvers using configured users, roles/permissions, reporting relationships or other supported organizational references, always constrained by tenant and applicable branch/organizational scope.
- Keep process-specific business rules in HR; let the canonical Workflow/BPM engine execute and record approval tasks and decisions.

Examples such as Employee → Reporting Manager → HR for leave, or Payroll Executive → Payroll Reviewer → Authorized Approver for payroll are illustrative templates, not mandatory fixed chains. A tenant's authorized configuration determines the actual route.

### 21.2 Workflow configuration authority

Workflow configuration permissions shall be configurable:

- The Tenant Administrator controls which users or roles receive or lose HR workflow-configuration permissions.
- Authorized workflow administrators may create, edit, activate, deactivate and maintain templates only within their granted permissions and scope.
- Separate permissions should be available for viewing configuration, editing drafts, activating/publishing changes and administering access where supported by the platform's permission model.
- Every configuration change must record the actor, timestamp, changed values, reason where required, and effective date in the established audit mechanism.
- Configuration changes are effective-dated and versioned.
- A change must not silently rewrite the route of an in-progress request. Existing requests retain the workflow version/approval path with which they started unless an explicitly authorized migration or reassignment is performed and audited.

### 21.3 Approver unavailability, delegation and reassignment

Each workflow may independently configure the following mechanisms:

- **Manual reassignment:** an authorized person can reassign a pending task to another eligible approver.
- **Automatic escalation:** a pending task can be escalated after its configured elapsed-time threshold.
- **Temporary delegation:** an approver may delegate to another eligible person for a defined period, subject to the configured delegation authority and scope.

The system must validate that replacement approvers/delegates are active and authorized for the task's tenant, branch and business scope. Delegation must have a defined validity period. Reassignment, escalation and delegation must be auditable, including the original and replacement/delegate identities and the reason or triggering rule. Delegation does not grant broader permissions than the delegator is authorized to exercise.

### 21.4 Rejection, correction and resubmission

Rejection behavior is configurable per workflow. A workflow may permit:

- **Final rejection:** close the request as rejected; a new request is required for a subsequent attempt.
- **Return for correction:** return the request to its requester with approver comments; require correction and explicit resubmission before approval continues.

The configuration determines which action(s) are available for each approval step. Where correction is permitted, retain the prior submitted values, comments, decisions and resubmission history. A resubmission must follow the configured workflow policy; it must not erase or falsify earlier decisions.

### 21.5 Self-approval and conflict-of-interest controls

Self-approval rules are configurable per workflow, with a strict default:

- A requester must not approve their own request for leave, expenses/reimbursements, payroll, employee master/employment changes, or other sensitive or financially consequential transactions.
- A workflow may permit a narrowly defined exception only when an authorized administrator explicitly configures it.
- Any exception must identify the permitted scope and any compensating higher-level approval required, and must be recorded in the audit trail.
- The system must also prevent approval by an actor who is otherwise ineligible under the workflow's configured authority or organizational scope.

The existing platform/Workflow self-approval protections remain mandatory. A tenant configuration must not weaken a platform-level prohibition or bypass an existing security invariant.

### 21.6 Stalled approvals, timeout and fallback

Timeout, escalation and fallback behavior are configurable per workflow. Configuration may define:

- The elapsed time before a reminder or escalation.
- The escalation destination or next eligible approver.
- The action when no eligible approver is available.
- The exception queue/authorized role responsible for resolving an unrouteable or stalled request.

A timeout must never silently approve a transaction or bypass a required approval. In particular, payroll, employee master/employment changes and other sensitive or financially consequential transactions must not be auto-approved merely because an approver did not respond. Where the route cannot proceed, create an actionable exception for an authorized person and preserve the pending business state until an authorized resolution is recorded. All timeout, notification, escalation and exception-resolution events must be auditable.

### 21.7 HR information access and confidentiality

HR data access shall combine:

1. **Role/permission authorization** — permitted actions such as read, create, update, submit, approve, export and administer.
2. **Organizational scope** — tenant and authorized branch, department, team and reporting relationships, as applicable to the resource.
3. **Field/category restrictions** — access to specific classes of information, including personal/contact data, attendance, leave, compensation, bank/payment details, statutory identifiers, performance, employee relations and confidential documents.

Authorization must be enforced by backend services and existing tenant/branch security boundaries. Frontend hiding is not authorization. Access to sensitive fields and records must be least-privilege and auditable. Do not infer that a broad HR role automatically grants access to every employee field.

### 21.8 Reporting-manager permissions

Reporting-manager access is separately configurable by information category and action. It is limited to employees within the manager's authorized reporting scope and the platform's branch/organizational scope.

Examples of independently configurable manager capabilities include viewing team attendance, leave balances, shifts, performance or training; initiating or approving permitted team requests; and editing specifically delegated information. Manager access does not automatically include compensation, salary, bank/payment details, statutory identifiers or confidential HR/employee-relations records. A manager's reporting relationship alone is not a grant of unrestricted HR access.

### 21.9 Employee Self-Service (ESS)

ESS is fully configurable by tenant policy, employee category and permission. Configuration may enable or disable individual features and actions for office, factory/shift and contract workforce categories, without assuming every category receives the same portal or device experience.

Configurable ESS capabilities include viewing permitted personal/profile, attendance, shift, leave, payslip, onboarding, training, performance and asset-assignment information; and submitting permitted leave, attendance correction, reimbursement/expense, personal-detail change, loan/advance, training, onboarding or separation requests where those capabilities are in scope.

Employees may access only their own records unless a separate, explicit authorization grants another scope. Sensitive changes shall be submitted as requests and routed through the applicable configured approval workflow where required. ESS presentation must never replace backend authorization.

### 21.10 Employee master data ownership

Ownership and maintenance permissions are configurable by employee-information category. For each category, the tenant's authorized configuration shall determine:

- The responsible owner role(s) or user(s), such as HR, manager, employee, payroll or another authorized function.
- Which actions are allowed (view, create, edit, submit for change, verify, approve and administer).
- The applicable employee, branch, department or reporting scope.
- Whether a change is direct or must be submitted as a request.
- Whether verification or one or more approvals are required.
- Effective-date, history and audit requirements.

This is distributed ownership with controlled authority, not unrestricted distributed editing. HR retains the ability to administer employee master governance within its granted permissions. Employees may request changes to permitted personal information; managers may maintain only specifically delegated team information; payroll users may maintain only assigned payroll-related categories. Compensation, bank/payment details, statutory data, employment status, hiring/termination, reporting-line and other sensitive fields require explicit ownership and approval policy. Existing authoritative data ownership and service boundaries must be preserved.

### 21.11 Configuration, safety and acceptance rules

- Approval templates, access policies, manager permissions, ESS features and employee-data ownership are tenant-configurable only within platform-level security, tenant isolation and branch-scope invariants.
- Configuration must have safe defaults, validation before activation, effective dates, version history and audit records.
- The system must reject invalid or ambiguous configurations, including no eligible approver where an approval is mandatory, an unauthorized delegate, an out-of-scope approver, or a self-approval path prohibited by platform policy.
- In-flight requests must remain explainable against the exact policy/workflow version that governed them.
- Every configurable action must have backend authorization and negative tests for unauthorized, cross-tenant and cross-branch access where applicable.
- Tests must cover approval routing, multi-level decisions, final rejection, return/resubmission, reassignment, delegation expiry, escalation, no-approver exceptions, self-approval denial, effective-dated configuration, in-flight version stability, manager scope, ESS own-record boundaries, field-level restrictions and employee-data ownership.
- Configuration changes and workflow decisions must be traceable through the existing audit and Workflow/BPM records. Do not create duplicate audit or workflow stores.

These approved decisions close the business-policy questions listed above. They do not by themselves define every process-specific HR policy (for example, exact leave eligibility, payroll review thresholds, appraisal reviewers, recruitment panel composition or statutory applicability). Such process-specific values must be defined in the relevant HR policy/configuration before the corresponding workflow is implemented or enabled.

### 21.12 Employee and ESS authorization — approved decision

- Generic HR employee routes and permissions remain separate from ESS routes and `ess.*` permissions. Generic HR access requires explicit HR action permission and applicable tenant, branch, department, team, reporting, field/category and action scope. An employee record alone grants no generic HR access.
- ESS ownership is resolved server-side from the authenticated ERP identity-to-employee relationship in the current tenant and branch. Client-supplied employee IDs in paths, queries or request bodies never establish ownership. Missing identity linkage fails safely.
- Employees may read and manage only their own permitted data. Manager reads are limited to employees whose explicit current `manager_employee_id` relationship points to the authenticated manager's linked employee record, within the authorized tenant and current branch. Indirect reports and department/team/business-unit-wide scope remain denied. Manager status alone grants no salary, bank, government-identifier or confidential-record visibility.
- The employee-visible profile is an explicit backend allowlist. It may include employee number, basic identity, date of birth, permitted contacts/address/emergency contacts, organization and employment summary, reporting information, work location, assigned shift, permitted attendance, own leave information, explicitly released own payslips and explicitly shared own documents, subject to tenant policy, employee category and field/category permissions. Fields not explicitly returned by the backend are not made visible.
- Ordinary profile responses never return full bank account numbers or government identifiers. Bank details are masked; government identifiers are masked and full values require a distinct explicitly authorized and audited operation. Compensation access is restricted to released own payslips/statements, not salary-master or internal payroll configuration.
- Medical records, disciplinary records, grievances, investigations, confidential HR notes and other sensitive categories are excluded from ordinary ESS responses unless a specific policy and permission explicitly authorizes them.
- List, detail, search, update, delete, export, and document operations enforce backend authorization, tenant/branch/reporting scope, field/category filtering and audit requirements. Flutter route hiding is supplementary only. Sensitive reads, changes, downloads and protected disclosures use the existing audit platform.
- **Approved HR-ESS-01 employee document policy (2026-12-03):** Employees may view/download released payslips, Form 16/tax documents, appointment letters, accepted offer letters, issued employment/experience letters, approved salary revision letters, and approved promotion/designation letters. Employees may view their own attendance and leave records; leave-record downloads require an explicitly released document. Appraisal documents are visible only after HR explicitly releases the employee-facing final version. Disciplinary records, internal HR notes, payroll workings, bank/identity verification documents, and confidential medical/personal documents are inaccessible through ESS. Server-side access is default-deny and requires employee ownership, explicit HR publication, category-based authorization, and auditable publication, access, download, and revocation. Approval is not publication. Draft, pending, rejected, archived, superseded, or revoked documents are not accessible. Visibility is never inferred from ownership, storage location, or attachment association.
- **Implementation gap:** The current `hr_employee_documents` record contains `document_type`, a text `document_reference`, `issued_on`, `expiry_date`, a generic `status` defaulting to `ACTIVE`, and unstructured `metadata`; it has no bound stored-file identifier or explicit publication/revocation lifecycle. The generic `FileStorageService` and metadata repository have no registered HTTP route or HR association/access-policy wiring. The ESS profile has no document list/download route; generic `/hr/employeeDocuments` access requires HR permission. Released payslips are returned as statement data, not downloadable files; leave and attendance ESS reads expose own records but no released-document download contract. Therefore no employee document category is currently enabled for file view/download through ESS. Do not treat `ACTIVE`, Workflow approval, record ownership, or a reference string as publication; do not add fields, permissions, routes, or storage behavior until the existing document/storage contract is defined and verified.
- ESS permissions do not imply employee-master update authority. Requests do not themselves alter employee master or payroll data; the authorized change/verification/approval path remains in force.
- Payslip publication is a distinct tenant-authorized operation. A tenant must explicitly configure its separation-of-duties setting before any release operation; an absent policy fails closed rather than assuming a default. Only `hr.payroll.payslip.release` can publish and only `hr.payroll.payslip.withdraw` can withdraw; neither employee self-service, generic HR access nor manager access implies either permission. Release requires a Workflow-approved and closed payroll run and explicit user-to-branch access for the payslip's branch. Tenant Administrators manage those branch grants through tenant membership administration; each grant and revocation is audited, and revocation is effective on the next sensitive action. Branch access is not a PostgreSQL RLS boundary; RLS continues to enforce tenant isolation as required by ADR-0041. The dedicated release history stores immutable statement snapshots and actor, tenant, period, employee, release version, policy version and authorization context. Approved ADR-0044's optional `HR_PAYSLIP_RELEASE` document type, separate explicit release action, and Tenant Administrator control of Workflow configuration are implemented and verified for the bounded path by PostgreSQL CI. The Project Owner has approved replacing the active payslip with a new immutable version for corrections. The current correction operation requires `hr.payslip.update`, a reason, expected version and idempotency key, and is restricted to allowlisted display metadata; it never changes payroll-owned values or mutates/reopens a closed run. Each replacement must pass the release gate independently, and ESS continues showing the prior released version until the replacement is explicitly released. Amount-changing corrections remain unavailable until an authorized payroll-adjustment workflow exists. Migrations `0037_hr_payslip_correction_versions` and `0038_hr_payslip_correction_app_grants` and the backend integration suite passed PostgreSQL CI run [46932187581](https://github.com/Sachin-Salgar/ERP/actions/runs/46932187581) on exact commit `a0579aac4f512466c2072529012ec26f3429342c`; local Flutter workflow tests are not included in that commit.

## 23. Consolidated HR Functional Policy Decisions

### 23.1 Decision baseline

This section records the user's completed 53-question HR policy discovery. It supplements Sections 20–22 and does not replace, narrow, or delete any existing capability, requirement, acceptance criterion, implementation-status statement, or deferred-scope decision.

The approved default is tenant-configurable policy wherever a configurable option exists. Configuration must remain bounded by platform security, tenant/branch isolation, authorization, audit, effective dating, versioning, and transaction integrity. Reuse the existing Workflow/BPM engine (ADR-0043), authorization, audit, document storage, notifications, and Finance integration contracts; do not create parallel HR-specific engines or stores.

The only explicit non-configurable selection is Q5-A: one sequential employee-number sequence per tenant. Generation must be concurrency-safe and tenant-unique. Branch and employee category do not create separate sequences. Preserve the assigned number and audit any exceptional correction.

### 23.2 Organization and employee master

- **Q1-D — Configurable organization hierarchy:** tenants may enable and arrange supported organizational levels, such as company, business unit, division, branch, department, section, team and position. Validate parent-child relationships, prevent cycles, preserve historical assignments, and do not introduce multi-legal-entity employment into the initial one-employer/multiple-branches scope.
- **Q2-D — Configurable employee creation authority:** configure permitted roles and organizational scope by employee category and lifecycle context, including recruitment/onboarding conversion. Separate creation, verification, approval and activation permissions where required.
- **Q3-D — Configurable employee changes:** configure direct update versus request-and-approval per change category, with effective date, reason, evidence, validation, approval route and before/after history.
- **Q4-D — Controlled backdating:** configure permitted backdating by change category and role. Require reason and audit evidence; protect processed/closed payroll periods through controlled adjustments rather than silent historical mutation.
- **Q5-A — Tenant-wide sequential employee number:** use one sequence per tenant, not per branch or employee category; enforce uniqueness and concurrency safety.

Employee master ownership, ESS, manager visibility, field-level access and approval safeguards remain governed by Section 21, the HR Business Rules and Decision Register.

### 23.3 Recruitment and onboarding

All Q6–Q11 selections are **D — configurable** by tenant policy, role, organizational scope, position/employee category and workflow template:

- **Q6:** requisition-raising authority and scope; validate headcount/budget controls where enabled.
- **Q7:** job-opening publication prerequisites, including configured requisition approvals, HR checks, budget/headcount checks, channels and publisher authority.
- **Q8:** screening/interview panel composition, evaluation stages, reviewer permissions, recommendation rules and final decision authority; retain evidence and rationale.
- **Q9:** offer approval by position, compensation, category, branch and recruitment policy; enforce compensation authority and separation of duties.
- **Q10:** onboarding milestones and the configured event that activates an employee record; preserve candidate/application/offer/onboarding linkage and prevent premature or duplicate conversion.
- **Q11:** non-joining outcome, including whether the requisition stays open, another candidate proceeds, or the requisition is reopened/closed; preserve history.

No universal reviewer chain or offer authority is inferred. Each enabled recruitment process requires an explicit versioned policy and an approver task-discovery/interaction contract.

### 23.4 Attendance, shifts and overtime

All Q12–Q17 selections are **D — configurable** by branch, department, shift and employee category, subject to available integrations:

- **Q12:** support manual, configured biometric/device, and mobile/web attendance methods; enable by branch/category and retain source, timestamps, timezone and correction provenance. Device integration is optional.
- **Q13:** configure missing-punch detection, employee correction requests, manager/HR review, direct correction rights and unresolved-case treatment. Preserve original punch data and correction audit.
- **Q14:** configure overtime approver and route by branch, department, shift and employee category.
- **Q15:** configure overtime eligibility, thresholds, rates, rounding, grace, shift linkage and treatment as paid overtime, time-off compensation or disallowed.
- **Q16:** configure attendance verification/finalization chain and create a versioned, locked payroll-input snapshot. Post-snapshot changes require controlled adjustment/recalculation.
- **Q17:** configure cross-midnight attribution by shift/business date, including shift-start date or calendar-date split; apply consistently to attendance, leave and payroll.

### 23.5 Leave and holidays

All Q18–Q23 selections are **D — configurable** per leave type, employee category, grade, branch, department and effective-dated policy:

- **Q18:** configure eligibility, entitlement, probation, service thresholds, location/category applicability and policy precedence.
- **Q19:** configure upfront, monthly, quarterly or other permitted accrual; define proration, carry-forward caps, expiry and rounding.
- **Q20:** configure whether advance/negative leave is prohibited, capped or allowed with special approval; enforce limits and recovery treatment.
- **Q21:** configure full-day, half-day and hourly leave, increments, minimum/maximum duration and shift/calendar interaction.
- **Q22:** configure lapse, carry-forward, encashment, caps and expiry per leave type; encashment integrates with payroll through an explicit contract.
- **Q23:** configure leave approver chain by leave type/category/scope through Workflow/BPM, applying the Section 21 safeguards for self-approval, delegation, escalation, rejection and in-flight versions.

### 23.6 Payroll and compensation

All Q24–Q31 selections are **D — configurable** by employee category, grade, branch, payroll group and effective-dated tenant policy:

- **Q24:** configure salary components, formulas, eligibility, frequency, statutory/tax treatment, effective dates and category/grade mappings; validate dependencies.
- **Q25:** configure salary proposal, review and approval authority; enforce separation of preparation and approval and restrict compensation access.
- **Q26:** configure effective dates, including permitted approved backdating; protect processed/closed periods and use controlled arrears/adjustments.
- **Q27:** configure payroll preparation, validation, calculation, review, approval, finalization, disbursement handoff and Finance posting; mandatory controls precede finalization.
- **Q28:** configure validation severity. Blocking errors prevent finalization; warnings require authorized acknowledgement, reason and audit.
- **Q29:** replace the active payslip with a new immutable version while preserving history. A correction that changes payroll calculations or amounts must use the authorized payroll-adjustment process; it must not mutate or reopen an approved or closed payroll run. Each replacement independently passes the current release gate.
- **Q30:** configure the Finance posting trigger within the approved HR-to-Finance contract, after required approval/finalization gates. HR must not write Finance-owned persistence directly.
- **Q31:** configure payslip visibility and publication event. The approved release lifecycle is `DRAFT` → `FINALIZED` → explicit `RELEASED`, with explicit `WITHDRAWN` retaining history. Tenant policy controls separation of duties; the system does not auto-release. A release-specific second approval is not mandatory. Optional Workflow/BPM configuration for `HR_PAYSLIP_RELEASE` is implemented and verified for the bounded path by PostgreSQL CI under ADR-0044. Q29 now selects immutable replacement versions; implementation remains blocked because no authorized payroll-adjustment create/approval operation exists.

### 23.7 Indian statutory compliance

All Q32–Q35 selections are **D — configurable, effective-dated statutory rules**. Configurability does not itself guarantee legal compliance; tenants must maintain validated rules with appropriate compliance review:

- **Q32:** determine applicability using configured jurisdiction, location, establishment, employee category, wage/threshold and other legally relevant attributes; retain rule version and calculation inputs.
- **Q33:** allow designated payroll/compliance administrators to maintain rules with validation, configured approval, effective dates, versioning, audit and restricted access.
- **Q34:** apply changes from their legally effective dates through controlled versioning and impact analysis; identify affected employees/payrolls and never silently rewrite finalized payroll.
- **Q35:** support configurable compliance calendar, due dates, calculations, reports, evidence, challan/return references, filing status and audit. External filing/payment remains an explicit integration.

### 23.8 Performance, training and development

All Q36–Q40 selections are **D — configurable** by tenant policy, employee category and organizational scope:

- **Q36:** configure appraisal cycles, goals, competencies, rating scales, milestones, review windows and policy versions.
- **Q37:** configure self, manager, department-head, peer and other authorized reviewers, including calibration where enabled; enforce scope and conflict controls.
- **Q38:** configure whether ratings produce recommendations or a separately approved process. No salary, grade, promotion or employee-master change occurs automatically without explicit approval and an authorized transaction.
- **Q39:** support HR assignment, manager assignment and employee training requests with configurable ownership, eligibility, approval, capacity and scheduling.
- **Q40:** configure certification validity, expiry reminders, renewal, grace periods and compliance escalation; preserve certificate evidence and status history.

### 23.9 Separation and final settlement

All Q41–Q45 selections are **D — configurable** by separation type, employee category, branch, contract and applicable policy, subject to mandatory security safeguards:

- **Q41:** configure whether employee, HR or authorized manager may initiate each separation type and scope; record reason, dates and evidence with restricted access.
- **Q42:** configure resignation/separation approval chain through Workflow/BPM; preserve comments, decisions, delegation and escalation.
- **Q43:** configure notice-period defaults and employee-specific contractual terms, waiver/buyout approvals, effective dates and payroll impact.
- **Q44:** configure exit checklist and clearances, including department clearance, asset recovery, document return, handover and access revocation. Required security/access revocation controls cannot be disabled where applicable.
- **Q45:** configure full-and-final preparation, payroll calculation, HR/Finance review and approval, recoveries, evidence and Finance posting. Respect Finance ownership and finalized-record immutability.

### 23.10 Notifications, documents and records

All Q46–Q49 selections are **D — configurable** by event, employee category, lifecycle stage, document classification and retention policy:

- **Q46:** configure in-app, email and push delivery by event/category/user preference, subject to channel availability; retain delivery/failure evidence without sensitive log payloads.
- **Q47:** configure document types, mandatory status, category/lifecycle applicability, verification authority, expiry and renewal; reuse central document storage.
- **Q48:** enforce document-level access for HR, employee, manager and explicitly authorized reviewers, with expiry, download/export restrictions, audit and retention.
- **Q49:** configure retention schedules for applicable legal/business requirements, legal holds and controlled anonymization/deletion after retention/hold checks. Employment exit alone is not grounds for deletion.

### 23.11 Reporting and HR administration

All Q50–Q53 selections are **D — configurable** by permission, organizational scope, field sensitivity, employee category and policy ownership:

- **Q50:** configure report-builder permissions and scope; apply backend row/field authorization, not merely report filters.
- **Q51:** enforce field-level permissions, masking, export/download controls and audit for salary, bank, statutory and other sensitive data. Explicit authorization is required.
- **Q52:** configure policy owner, proposer, reviewer/approver, effective date, review cycle and scope. Version changes; use Workflow/BPM where approval is required. In-flight transactions retain their governing policy version unless explicitly migrated by an authorized action.
- **Q53:** allow configurable employee categories and policy mappings, including permanent, probationary, contractual, temporary, apprentice and trainee. Category configuration cannot bypass statutory applicability, authorization or employment-history requirements.

### 23.12 Cross-cutting invariants and acceptance

1. Tenant isolation remains PostgreSQL RLS; branch/reporting scope remains backend-enforced. Configurable hierarchy and policy scope must never weaken either boundary.
2. Role, organizational scope, employee relationship, document classification and field permissions are checked server-side. Frontend visibility and report filters are not security controls.
3. All approvals reuse Workflow/BPM and the Section 21 safeguards. No parallel HR workflow engine or hard-coded job-title hierarchy.
4. Every policy is owned, validated, versioned and effective-dated, with audit history. Transactions retain their governing policy/workflow version unless an authorized migration is explicitly performed.
5. Record who proposed, approved, changed, applied, overrode or corrected a policy/transaction, with reason and timestamp. Reuse the platform audit store.
6. Finalized payroll/payslip evidence is immutable. Corrections use controlled adjustments, supplementary runs or reversals; closed-period restrictions are enforced.
7. Statutory rules are effective-dated and traceable to their source/review. Configurable rules alone do not establish statutory compliance.
8. Required exit security controls, including access revocation where applicable, cannot be made optional merely by tenant preference.
9. Reject invalid hierarchy cycles, conflicting effective dates, missing approvers, unrouteable workflows, incompatible category mappings and incomplete mandatory policies. Surface actionable configuration errors; never silently approve or skip.
10. Do not invent rates, thresholds, reviewer chains, statutory values, training pass marks or other process parameters. If a required value/policy is missing, keep the capability in a safe unavailable/pending state and identify the missing configuration.
11. This is an approved requirements baseline, not implementation evidence. HR remains PARTIAL until each capability has verified persistence, backend authorization, workflow, audit, negative tenant/branch/role tests and appropriate end-to-end acceptance.

### 23.13 Configuration prerequisites before enabling processes

Before enabling each process in production, provide validated tenant configuration for applicable rates, thresholds, leave entitlements, attendance rules, salary components, statutory parameters, appraisal scales, training pass criteria, document retention periods and approval profiles. Store these as governed configuration, not unreviewed hard-coded assumptions. Implementation findings, blockers, evidence, and requirement-level completion status are maintained in Section 24 of this same document. No separate implementation-status document is authoritative.

### 23.14 Accepted implementation decisions (2026-12-04)

- **D-01 — Finance posting sequence:** Finance posting is eligible only after payroll is approved and closed/finalized. This specific rule governs over any general lifecycle diagram. It does not define the Finance payload, mapping, idempotency, failure/retry, reversal or reconciliation contract; posting remains blocked until the Finance owner supplies that contract.
- **D-02 — Compliance expiry occurrences:** use the source record and its expiry date as the occurrence identity. Repeated or concurrent sweeps do not create duplicates or reopen a completed occurrence. A changed expiry date creates a new occurrence. Do not add a recurrence interval.
- **D-03 — Attendance/proration policy:** payroll must fail closed until an approved, tenant-scoped, versioned attendance/payroll policy and its explicit applicable version are available as payroll input. Do not assume a universal work-minute divisor, zero-attendance treatment or proration formula. Missing/invalid policy or required inputs must block dependent payroll transitions with auditable reasons.
- **D-04 — Legal-entity catalog:** preserve the existing `legalEntities` schema and data. Keep it read-only or hidden from HR workflows pending a separate usage review; do not add HR workflow dependencies or infer approval for multi-entity employment.

### 23.15 Approved case-level access model

Sensitive grievances, warnings, disciplinary actions, and investigations require
tenant and branch scope plus a dedicated case permission and an explicit
case-specific participant assignment for access to case content. Generic HR
resource permissions and a `sensitive` metadata flag are not authorization.
Case-manager access to list metadata and manage assignments does not by itself
grant access to case narratives, responses, evidence, or restricted identity
details. No administrator receives case-content access automatically.

Assignments identify a participant role and reason, are tenant-bound, and may
expire or be explicitly revoked. Assignment, reassignment, expiry, revocation,
and authorized case access must be auditable. Conflicted participants and the
case subject are denied generic case access; a conflicted participant cannot
receive another access role. Investigation access is stricter and requires an
explicit investigator relationship and permission. Readers and editors receive
only the fields required by their assigned role; lifecycle, decision, and
assignment fields are not editable through generic CRUD.

Requester, complainant, subject, witness, and referrer disclosures require
separate, allowlisted operations and must not expose the generic case record.
Evidence and attachments must use the shared document-storage architecture,
with case/category authorization checked on each access; HR must not create a
parallel file store. Case closure, communication, retention, export, and any
break-glass path remain subject to their governing policies and are not
implicitly enabled by this access model.

## 23.16 Approved configurable leave policy decisions

The following Project Owner-approved decisions are authoritative implementation
requirements. They are policy configuration capabilities, not a claim that each
business option is already verified.

| Decision | Approved requirement | Implementation status |
|---|---|---|
| HR-POL-001 | Hybrid tenant-configurable defaults plus company-specific policy configuration, validation and audit. | PARTIALLY IMPLEMENTED — migration 0048 adds configurable leave fields; workflow/UI/acceptance remain in progress |
| HR-LEAVE-001 | Select and activate standard leave types independently. | PARTIALLY IMPLEMENTED — standard catalogue and activation fields exist; catalogue UI and tenant activation proof remain |
| HR-LEAVE-002 | Create custom leave types under the same controls. | PARTIALLY IMPLEMENTED — existing leave-type CRUD is tenant/RBAC controlled; custom-policy fields are additive |
| HR-LEAVE-003 | Fixed, periodic accrual and employee-specific entitlement with precedence. | PARTIALLY IMPLEMENTED — entitlement fields exist; employee override precedence and calculation engine remain |
| HR-LEAVE-004 | Joining/leaving mid-year full/pro-rata configuration and rounding. | PARTIALLY IMPLEMENTED — pro-rata fields exist; engine and year-cycle tests remain |
| HR-LEAVE-005 | None/full/limited/expiry carry-forward and encashment modes. | PARTIALLY IMPLEMENTED — policy fields exist; year-end processing and historical ledger safety remain |
| HR-LEAVE-006 | Configurable reporting-manager, department-head, HR, assigned approver and automatic approval workflows. | PARTIALLY IMPLEMENTED — canonical Workflow exists; leave profile and approver discovery remain |
| HR-LEAVE-007 | Reject, negative balance or LWP conversion with limits and paid/unpaid/negative history. | PARTIALLY IMPLEMENTED — policy fields exist; LWP conversion and ledger separation remain |
| HR-LEAVE-008 | Configurable custom leave-year periods independently by policy. | PARTIALLY IMPLEMENTED — leave-year fields exist; period engine remains |
| HR-LEAVE-009 | Company, branch, department and group calendars with weekly/rotational/restricted holidays. | PARTIALLY IMPLEMENTED — calendar and shift foundations exist; assignment engine remains |
| HR-LEAVE-010 | Full/half/hourly/mixed leave duration configuration. | PARTIALLY IMPLEMENTED — half-day/hourly fields exist; application duration calculator remains |
| HR-LEAVE-011 | Pending/approved cancellation and modification with balance restoration and approval. | PARTIALLY IMPLEMENTED — cancellation exists; modification and policy-deadline behavior remain |
| HR-LEAVE-012 | Advance notice, consecutive days, staffing, blackout and emergency restrictions. | PARTIALLY IMPLEMENTED — restriction fields exist; enforcement and explanatory violations remain |
| HR-LEAVE-013 | Employee, direct-report, department, HR and tenant-admin leave visibility boundaries. | PARTIALLY IMPLEMENTED — backend scope checks exist; complete list/detail/export negative acceptance remains |
| HR-LEAVE-014 | Mixed Leave Segment Allocation — explicit date-wise and partial-day type/duration segments, independently validated and transactionally consumed/restored. | IMPLEMENTATION IN PROGRESS — migrations 0053/0054, backend normalization, append-only segment history, Flutter JSON segment entry and PostgreSQL mixed/ledger acceptance are implemented; Browser E2E acceptance remains pending |

These decisions use safe defaults: reject insufficient paid leave, disable
negative balances and hourly leave, disable encashment, use no carry-forward,
and preserve historical ledger transactions. The implementation must not infer
legal rates or statutory leave formulas.

**Leave Batch 1 — policy foundation:** Migration 0048 adds the standard leave
catalogue and tenant-configurable entitlement, leave-year, carry-forward,
encashment, insufficient-balance, duration and restriction fields. Standard
leave activation and custom leave creation use the existing tenant leave-type
CRUD authorization boundary.

**Leave Batch 2 — entitlement and balance engine:** Migration 0049 adds
employee-specific entitlement overrides and paid, unpaid and negative balance
categories. Leave initialization derives fixed, periodic or override entitlement
with joining/leaving pro-rata safeguards. Leave consumption is fail-closed for
rejected balance, limited for negative balance, or configured for LWP conversion.
Approved cancellation restores category-specific usage and appends history.

**Leave Batch 3 — carry-forward and expiry:** Year-end policy processing now
supports none/full/limited/limited-expiry carry modes, reuses an existing
completed run for the tenant/year, and appends carry-forward/expiry ledger
transactions instead of deleting historical accrual transactions.

**Leave Batch 4 — calendars and working days:** Migration 0050 adds
company/branch/department/group calendar definitions, employee assignments,
public/restricted/optional holidays and tenant RLS. Leave working-day
calculation combines employee calendar/shift weekly offs with authoritative
holidays and is exposed before leave submission.

**Leave Batch 5 — leave application restrictions:** Leave creation now derives
working days instead of trusting the caller, enforces configured notice,
minimum/maximum duration and consecutive-day limits, validates blackout periods
and concurrent leave limits, and applies reject/negative/LWP balance handling.
Full/mixed-duration workflow policy remains separately governed.

**Leave Batch 7 — modification and balance adjustment:** Migration 0051 adds
append-only leave modification proposals. Employees or authorized HR users can
request modification, an authorized reviewer can approve or reject it, and an
approved modification adjusts approved-leave usage and preserves audit history.

## 24. Implementation Baseline, Requirement Status and AI Execution Ledger

### 24.1.1 Authoritative requirement ID reconciliation

Section 20 contains exactly 102 requirement headings. The legacy identifier
`HR-TRAIN-01` was a roadmap and ledger alias for training assessment and
certification. The authoritative Section 20 identifier is `HR-TRN-04`; its
policy and implementation blockers apply to that requirement. `HR-TRN-01`
through `HR-TRN-06` remain separate Section 20 requirements. This reconciliation
does not rename, delete or merge any of the 102 Section 20 requirement IDs.

**HR-ORG-03 active-grade assignment — current slice:** `hr_grades`
remain tenant-owned catalogs. Employee and position creation, generic updates,
and controlled employee transfers now reject a supplied grade that does not
match an `ACTIVE` grade code or name in the same tenant. Grade/salary
boundaries are not inferred; existing salary fields remain separate. Flutter
HR forms now load active grades as dropdown values. Focused unit and
PostgreSQL integration regressions cover catalog range validation and inactive
grade rejection. Browser verification remains pending for this batch.

**HR-EMP-05 probation and confirmation hardening — current slice:** the
existing controlled status-transition operation now rejects effective dates
before the employee joining date or after the current date. Confirming an
employee in `PROBATION` records the controlled effective date as
`confirmation_date` and preserves the status-change audit history. Automatic
confirmation or termination remains prohibited. Configurable probation period,
review and approval policy remain outside this bounded implementation.

**HR-EMP-10 access lifecycle reason hardening — current slice:** ERP
suspension, revocation and restoration now require an explicit non-empty,
500-character-bounded reason in the application service and audit history.
Flutter action dialogs collect the reason instead of recording hardcoded
administrative text. Initial-password entry in the employee-access dialog is
obscured; password values remain excluded from audit metadata and are sent only
through the existing authenticated API contract.

**HR-ORG-02 position vacancy projection — current slice:** position list and
detail responses now derive active/probation employee occupancy, available
headcount and vacancy state from live tenant employee assignments. Closed
positions report `NOT_AVAILABLE`; positions with remaining budget report
`VACANT`; fully occupied positions report `OCCUPIED`. This is a derived read
projection and does not infer requisition, hiring approval or vacancy
authorization. Position budget remains a capacity value, not hiring authority.

**HR-EMP-07 promotion proposal — current slice:** the existing
`hr_promotion_records` table now has server validation for employee, source
position, target position, effective date and reason. Records are created only
as `DRAFT`; generic updates cannot change proposal identity or status, and
salary values are not stored or mutated. Approval policy, compensation handoff
and automatic employee position assignment remain unresolved and are not
inferred.

**HR-EMP-08 rejoin hardening — current slice:** rejoin remains restricted to
exited, resigned or terminated employees, requires a rejoin date after the
latest exit, and now rejects future-effective rejoin dates until scheduler
execution ownership exists. Prior exit and rejoin history remain preserved.

### 24.1 Authority and source of truth

This file is the **single authoritative HR domain specification and implementation ledger**. It combines the business requirements, approved policy decisions, architecture boundaries, implementation rules, current implementation baseline, open gaps, and acceptance evidence.

The implementation-status document is now only a compatibility pointer to this section. Do not create a second independent HR status register. When code changes, update the relevant requirement status and evidence here in the same change set.

The target requirements in Sections 1–23 define what HR must do. This section records what the repository currently proves. Where a target requirement and current implementation differ, the target requirement governs unless a documented decision is explicitly revised.

### 24.2 Status vocabulary — mandatory

Use only these statuses for each feature/requirement ID:

- **NOT STARTED** — no meaningful implementation exists.
- **PARTIALLY IMPLEMENTED** — some behavior exists, but one or more mandatory operations, rules, authorization paths, UI paths, integrations, or acceptance tests are missing.
- **IMPLEMENTED — UNVERIFIED** — code appears complete, but required automated acceptance evidence has not passed.
- **IMPLEMENTED — VERIFIED** — all acceptance criteria for that requirement pass, including relevant persistence, backend authorization, tenant/branch scope, audit, workflow/integration, negative cases, and UI/API tests where applicable.
- **BLOCKED — BUSINESS DECISION** — an authoritative business policy/value is missing. Do not invent it.
- **BLOCKED — PLATFORM CONTRACT** — another platform/module owner must publish or confirm a contract.
- **DEFERRED** — explicitly outside the current release scope.
- **REGRESSION** — a previously verified requirement no longer passes.

Never mark a whole domain implemented because a table, generic CRUD endpoint, permission, route, or screen exists. A feature is complete only when its complete behavior and acceptance evidence satisfy the requirement.

### 24.3 Current repository baseline

The employee-number Browser acceptance baseline was verified on `0710d5ae82fe4bdc5881cca9f0dc1d9d8034f4f1`, which includes HR migrations `0015`–`0046`, `HrService`, `hr-scope.ts`, authenticated HR routes, Flutter HR workspaces, PostgreSQL integration tests, and Browser E2E. Migration `0043` adds tenant-wide sequential employee-number state while preserving supplied numbers; local implementation commit `bd202f98` adds migration `0047` for exact numeric sequence precision.

Current exact-HEAD evidence was expanded by Backend CI
[47361043874](https://github.com/Sachin-Salgar/ERP/actions/runs/47361043874),
which passed dependency audits, quality/typecheck/unit/build/container checks,
PostgreSQL integration and every configured Browser E2E step, including
recruitment and employee lifecycle. This verification is bounded: it does not
change the 102-requirement completion status of unrelated partial, defective
or blocked capabilities.

The employee-number Browser acceptance was extended on `0710d5ae`: the
employee lifecycle flow omits the optional number, then verifies the generated
value is present, unique in the loaded list, and shown in employee details.
Backend CI [47492774697](https://github.com/Sachin-Salgar/ERP/actions/runs/47492774697)
passed on this exact commit, including PostgreSQL integration and every
configured Browser E2E step. This verifies only the UI-to-allocator path;
HR-EMP-01 remains partial.

The sequence precision follow-up in `bd202f98` changes `last_number` from
`bigint` to exact PostgreSQL `numeric` with finite, nonnegative-integer
constraints. `HrService` uses `BigInt` for legacy-number seeding, supplied
number advancement and generation, and rejects values that would exceed the
existing `employee_no varchar(50)` limit before changing sequence state. The
canonical PostgreSQL lifecycle test verifies values beyond JavaScript's
safe-integer and PostgreSQL `bigint` limits, maximum-length generation,
invalid numeric-state rejection, and tenant RLS isolation. The test, backend
typecheck/lint/build and migration recovery verification pass. This does not
complete HR-EMP-01 or the HR module.

The duplicate-code acceptance follow-up in `135ce78e` verifies that the API
returns HTTP 409 with the existing tenant-conflict message and that the Flutter
screen displays that server error without a success notification. The focused
PostgreSQL lifecycle test and all 36 HR screen widget tests pass. The
employee-lifecycle Browser E2E now submits a duplicate and checks the refreshed
employee list, but this newly added Browser assertion has not yet run against
the isolated Backend CI browser service. No local Browser E2E was run because
the available local API/database target is not proven isolated from development
data. HR-EMP-01 remains partial pending Browser verification and broader
employee-master acceptance.

Backend CI run [47304066627](https://github.com/Sachin-Salgar/ERP/actions/runs/47304066627) validates that exact commit. Dependency audits, quality/typecheck/unit/build/container checks, and PostgreSQL integration passed. Recruitment Browser E2E failed when its corrected interview-score input remained `NaN` instead of `7.50`; employee-lifecycle Browser E2E was skipped. The current uncommitted follow-up scrolls/focuses the score and notes fields before editing, but has not yet been browser/CI verified.

Backend CI run [46805812106](https://github.com/Sachin-Salgar/ERP/actions/runs/46805812106) passed PostgreSQL 18 integration (31 files/45 tests) and the configured Browser E2E steps, including HR payroll, business, leave, recruitment, and employee-lifecycle workflows. The later payslip-release validation is recorded below. This is bounded evidence only. It does not prove complete HR acceptance.

The latest reviewed commit is `d087f009237e85131658fdc7143a8382aa980ac8`.
Backend CI run [47030179930](https://github.com/Sachin-Salgar/ERP/actions/runs/47030179930)
passed quality, typecheck, unit/build/container checks, both dependency audits,
PostgreSQL integration including migration-role fidelity, and all eight
configured Browser E2E steps. The payroll correction/release browser flow is
included. Frontend CI run [46944841717](https://github.com/Sachin-Salgar/ERP/actions/runs/46944841717)
passed on the earlier commit `56f634ecfa33ec432efc9627852fa295f5798c8f`;
the latest commit did not run Frontend CI.

The current overall HR status is **PARTIALLY IMPLEMENTED**. Do not change the overall status to IMPLEMENTED until every in-scope requirement ID has reached IMPLEMENTED — VERIFIED or has an explicitly approved DEFERRED status.

### 24.4 Domain-level implementation ledger

| Domain                                        | Current status                                      | Verified implementation baseline                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | Remaining work / acceptance boundary                                                                                                                                                                                                                                                                           |
| --------------------------------------------- | --------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Organization structure and workforce planning | PARTIALLY IMPLEMENTED                               | Organization records, parent references and bounded branch-scope validation exist.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | Configurable hierarchy and lifecycle, position/headcount planning, matrix relationships, effective-dated reorganization and complete UI/API acceptance.                                                                                                                                                        |
| Employee master and lifecycle                 | PARTIALLY IMPLEMENTED                               | Employee creation enforces tenant-scoped employee-number uniqueness, maps duplicate codes to HTTP 409, and records initial JOIN history transactionally. Migration 0047 and `BigInt` provide exact tenant sequence allocation through the existing `employee_no varchar(50)` boundary, with PostgreSQL lifecycle evidence beyond JavaScript and PostgreSQL integer limits and for tenant RLS. API and Flutter widget tests verify that duplicate numbers fail and the conflict is shown; a Browser regression is added but not yet run. Lifecycle transitions, transfer, exit/rejoin and access eligibility also have bounded evidence.                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | Complete category-specific ownership, field-level permissions, effective-dated change requests, configurable direct-vs-approval rules, full employee master UI and acceptance.                                                                                                                                 |
| Recruitment and onboarding                    | PARTIALLY IMPLEMENTED                               | Requisition submission requires an active branch-specific Workflow definition; explicitly approval-disabled definitions can proceed through the shared Workflow engine. Requisition/application creation, screening records, interview scheduling/evaluation, offers, accepted-offer conversion and bounded onboarding acceptance exist.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | Recruitment-specific approver task discovery/decision UX, complete recruitment lifecycle, offer authority rules, non-joining outcomes, onboarding checklist/configuration and end-to-end approval acceptance.                                                                                                  |
| Attendance and shifts                         | PARTIALLY IMPLEMENTED                               | Punches, attendance corrections/regularization, missing-punch handling, imports, evaluation/finalization, and employee shift-assignment overlap validation have bounded PostgreSQL evidence.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | Complete shift/calendar policy administration, device integration adapters where selected, cross-midnight rules, overtime policy/approval and full employee/manager/HR acceptance.                                                                                                                             |
| Leave and holidays                            | PARTIALLY IMPLEMENTED                               | Leave policies, controlled balance initialization, policy/accrual runs, requests, overlap validation, encashment, calendar and bounded workflow replay/Browser E2E exist. Generic balance and transaction writes are blocked so balances cannot bypass policy or ledger history.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | Define and implement the controlled adjustment workflow with reason/permission; complete policy configuration, holiday interactions, cancellation/return-to-work rules, notification/calendar coverage and full approval acceptance under active configured workflows.                                         |
| Compensation and payroll                      | PARTIALLY IMPLEMENTED — D-03 BLOCKED                | Salary structures/assignments and validation remain; payroll calculation, validation pass, submission, approval, statutory calculation and close fail closed because no approved versioned attendance/payroll policy input exists. No payslips are created/replaced by blocked calculations.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | Resolve D-03 policy ownership/version/input contract, then complete payroll controls, statutory breadth, Finance posting contract, disbursement integration and full payroll acceptance.                                                                                                                       |
| ESS and employee requests                     | PARTIALLY IMPLEMENTED                               | Separate `/ess/me` and `/hr/*` routes, independent permission namespaces, authenticated identity-to-employee ownership lookup, allowlisted/masked profile data, own-request operations, direct-report manager reads, sensitive-read audit events, and separate Flutter navigation exist. The existing `/ess/me` response conditionally returns the identity-resolved employee's shift names, effective periods, configured start/end times and overnight flag under `ess.attendance.read`, and leave history under `ess.leave.read`; Flutter renders the shift schedule summary and leave request dates/status/day count. The canonical PostgreSQL ESS authorization integration test proves own-assignment fields and permission gating; the focused Flutter HR screen suite (35 tests), Flutter analysis, Dart formatting, backend typecheck, targeted lint and build pass on the current worktree. Migrations `0033`–`0038` provide ESS authorization, release history, tenant Workflow configuration, branch grants, and immutable display-only correction versions. Backend CI [46932187581](https://github.com/Sachin-Salgar/ERP/actions/runs/46932187581) passed 34 integration files/55 tests on exact commit `a0579aac4f512466c2072529012ec26f3429342c`. Focused Flutter correction UI tests (14 HR screen tests) and `flutter analyze` pass locally. Backend CI [47030179930](https://github.com/Sachin-Salgar/ERP/actions/runs/47030179930) passed on exact commit `d087f009237e85131658fdc7143a8382aa980ac8`, including the correction Browser E2E and PostgreSQL integration suite. | Complete published roster/calendar and remaining leave/attendance request/action coverage. HR-ATT-03 employee correction submission requires an approved correction-window policy; HR-SHF-03 employee roster visibility requires a versioned publication lifecycle. Verify direct-report-only scope including indirect-report denial; implement the approved employee document policy only after the HR-to-file binding, explicit publication/revocation lifecycle, category authorization and audit contract are available. No ESS document view/download routes currently exist. |
| Performance and appraisal                     | BLOCKED — BUSINESS DECISION / PARTIALLY IMPLEMENTED | Performance cycles/goals and persistence/UI entry points exist.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | Define reviewer assignment, self/manager/peer assessments, rating scale, review states, calibration, outcome/development-plan lifecycle and acceptance.                                                                                                                                                        |
| Learning, training and certification          | BLOCKED — BUSINESS DECISION / PARTIALLY IMPLEMENTED | Programs and enrollments exist. Training completion now fails closed without changing enrollment or assessment records because no approved program-specific assessment/completion policy is configurable.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | Define and implement versioned program-specific score bounds, pass criteria, attendance/completion rules and certificate policy; complete batch creation, certificate lifecycle and acceptance.                                                                                                                                                 |
| Employee relations and engagement             | PARTIALLY IMPLEMENTED / UNVERIFIED                  | Some employee-relations, grievance, warning and investigation resource surfaces exist.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | Verify complete confidential lifecycle, restricted field/document access, investigation state transitions, evidence retention and role/scope acceptance.                                                                                                                                                       |
| Separation and final settlement               | PARTIALLY IMPLEMENTED                               | Employee exit, exit records and settlement entry points exist.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | Complete configurable separation initiation/approval, notice, exit clearance, mandatory access revocation, Finance contract and full-and-final acceptance.                                                                                                                                                     |
| Compliance and statutory records              | PARTIALLY IMPLEMENTED                               | First-run document/training expiry sweep and scoped task creation have bounded PostgreSQL/Browser evidence.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | Idempotent recurrence, task resolution lifecycle, statutory applicability/rules/returns, evidence and compliance acceptance.                                                                                                                                                                                   |
| HR reporting and analytics                    | PARTIALLY IMPLEMENTED                               | Bounded workforce summary and report endpoints exist.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | Complete report catalog, configurable report permissions, row/field-level sensitive-data controls, export audit and workforce planning acceptance.                                                                                                                                                             |
| HR administration and policy configuration    | PARTIALLY IMPLEMENTED                               | Catalogs, permissions, tenant-scoped records and workflow integration foundations exist.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | Complete governed policy administration, effective dating/versioning, validation, permission delegation, change audit and configuration acceptance.                                                                                                                                                            |

**Current working-tree frontend validation (local, not CI):** HR numeric form
fields that previously silently substituted numeric defaults now reject
malformed integer/decimal input before payload parsing. Previously ungated
create and workflow-submission actions in attendance, recruitment, payroll and
talent are gated by their resource permissions. A read-only `/hr/manager`
screen uses the existing branch-scoped direct-report endpoint and displays work
fields only. `flutter test test/hr_screen_test.dart` passes 21 widget tests,
and scoped `flutter analyze` reports no issues. These mocked UI checks do not
validate database-backed tenant, branch or direct-report isolation; the HR
domain remains partially implemented.

### 24.5 Confirmed high-priority gaps and blockers

These findings must be tracked against the corresponding feature IDs in Section 20. Do not close them merely by documenting an intended design.

| ID                                            | Priority                                                                     | Finding                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Required resolution and proof                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| --------------------------------------------- | ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| HR-INT-FIN-01                                 | P1 — BLOCKED — PLATFORM CONTRACT                                             | D-01 is accepted: the HR-side posting boundary is eligible only after payroll is approved and CLOSED/finalized. HR currently stages a PENDING request in HR-owned `hr_finance_postings`; it does not transmit to Finance. The Finance posting adapter/contract remains undefined.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | Finance must define accepted payroll journal payload, account mapping ownership, idempotency key, posting/rejection response, retry, reversal and reconciliation. HR must use that contract and must not write Finance-owned tables. Test success, rejection, retry, duplicate delivery and reversal.                                                                                                                                                                                                                                                                                                                  |
| HR-INT-WF-01                                  | P1 — RESOLVED FOR THE BOUNDED HR SUBMISSION PATH; CI VERIFIED                | HR submission and canonical Workflow creation, decision callbacks, and their HR lifecycle effects use the existing shared PostgreSQL UnitOfWork.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | Implementation and PostgreSQL proof are recorded below. This is not distributed atomicity across independent databases/services.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| HR-LVE-02                                     | P1 — PARTIALLY IMPLEMENTED; LOCAL POSTGRESQL VERIFIED                        | Balances can be initialized through the controlled service path; generic create/update/delete of balances and generic create/update/delete of ledger transactions are rejected. The local `hr-leave-workflow-idempotency.test.ts` verifies generic-write denial and that approved leave consumes balance through one ledger entry on callback replay.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | Define a controlled balance-adjustment operation with reason, permission, and append-only ledger semantics; verify accrual idempotency and carry-forward/expiry policy behavior.                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| HR-REC-02 / HR-REC-04                         | P1 — PARTIAL; OPENING ELIGIBILITY IMPLEMENTED, VALIDATION PENDING            | The 2026-12-04 user-approved contract adds a tenant-bound opening link, backfills only unambiguous historical relationships, and requires an approved opening/requisition, publication, activity, acceptance, and an eligible server-time window for new applications. Existing date-only windows use organization-local day boundaries; timestamp windows are stored in UTC and displayed in organization timezone. Closing/deactivation preserves submitted applications.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | Complete migration 0041 and add service/database enforcement, Workflow approval, UI, and regression coverage. Keep historical ambiguous links visible for reconciliation; keep this requirement partial until PostgreSQL and browser validation pass.                                                                                                                                                                                                                                                                                                                                                                  |
| HR-ESS-01                                     | P1 — PARTIALLY IMPLEMENTED                                                   | Separate HR/ESS routes, identity-linked own access, field allowlisting/masking, own requests, direct-report manager reads, audit hooks and Flutter navigation are implemented. Backend CI [run 46941616825](https://github.com/Sachin-Salgar/ERP/actions/runs/46941616825) on exact commit `56f634ecfa33ec432efc9627852fa295f5798c8f` applied and verified migrations `0037`/`0038`; PostgreSQL integration passed (34 files / 55 tests, including migration-role fidelity), and all eight configured Browser E2E steps passed. Frontend CI [run 46944841717](https://github.com/Sachin-Salgar/ERP/actions/runs/46944841717) on the same commit passed formatting, analysis, 107 Flutter tests, and the Web release build. Backend CI [47030179930](https://github.com/Sachin-Salgar/ERP/actions/runs/47030179930) passed on exact commit `d087f009237e85131658fdc7143a8382aa980ac8`; the PostgreSQL suite and migration-role fidelity passed, and all eight Browser E2E steps passed, including payslip correction/release browser acceptance. The 2026-12-03 user-approved manager scope is direct reports only. The approved employee document policy is not implemented: current records have no stored-file binding or explicit publication/revocation state, and no ESS document endpoint exists. CI migration recovery-manifest validation passed; a separate rollback/recovery rehearsal was not run. | Verify direct-report/indirect-report/tenant/branch authorization; implement category-aware employee document view/download only after storage binding, publication lifecycle, category permissions and audit paths are established. Amount-changing corrections remain blocked pending an authorized payroll-adjustment create/approval contract. Cross-branch release grant/revocation coverage passed Backend CI [46885375306](https://github.com/Sachin-Salgar/ERP/actions/runs/46885375306) on exact commit `4b6cd72764fde2b601b6ca3ee4fb901974009212`. HR remains partial until the full HR-ESS-01 criteria pass. |
| HR-EMP-02                                     | P1 — PARTIALLY IMPLEMENTED                                                   | Employee field reads/writes are allowlisted by personal-category permissions; the new canonical PostgreSQL proof verifies default-deny field reads/writes and category-only audit evidence. The Flutter employee detail screen now displays and edits the supported `address` field only under the personal read/update permissions; 35 focused HR screen tests and Flutter analysis pass. | Implement tenant-configurable employee-data ownership and the appropriate direct-vs-request/approval behavior with effective history. Preserve default-deny for protected fields. Do not invent emergency-contact/dependant payload structure or claim the requirement complete. |
| HR-REC-APP-01                                 | P1 — PARTIALLY IMPLEMENTED; CORE GUARD VERIFIED; TASK UX / POLICY REMAIN     | Requisition submission fails closed without an active branch-specific Workflow definition; an explicit approval-disabled definition can proceed through the shared engine. Flutter submission is permission-gated and reports missing configuration. Backend CI [run 46941616825](https://github.com/Sachin-Salgar/ERP/actions/runs/46941616825) passed PostgreSQL integration (34 files / 55 tests) and all eight configured Browser E2E steps on exact commit `56f634ecfa33ec432efc9627852fa295f5798c8f`. The recruitment browser flow activates an explicit no-approval policy; approval-required recruitment remains unverified. No universal approval hierarchy is inferred.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | Complete recruitment-specific approver task discovery/decision UX and approved configurable profile interaction. Current Workflow APIs expose instance listing by document filters and decisions by known instance/task IDs, but no assignee-scoped task inbox; do not use a broad instance list as an inbox. Define task-discovery and cancellation/rejection policy contracts, then test required approval, rejection, cancellation, unauthorized actor, branch/tenant scope, duplicate callback and transaction failure. Keep HR partial.                                                                           |
| HR-PAY-SAL-01                                 | P1 — PARTIALLY IMPLEMENTED; D-03 BLOCKED                                     | Payroll validation still records employee-specific missing, partial-period, and overlapping salary assignments. Calculation and closure now fail earlier under D-03 because no approved, versioned attendance/payroll policy is available; salary-specific calculation and stale-close assertions therefore remain unverified in the current worktree. No inferred proration or zero-pay behavior is used.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | After the D-03 policy contract is approved and implemented, restore focused missing/partial/overlap calculation and stale-close verification without weakening the current fail-closed gate.                                                                                                                                                                                                                                                                                                                                                                                                                           |
| HR-PERF-01                                    | P1 — BLOCKED — BUSINESS DECISION                                             | Full appraisal assessment lifecycle is not implemented/verified; reviewer assignment, rating scale and transitions are not defined.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | Define versioned appraisal policy and reviewer lifecycle; implement self/manager/peer flows, authorized review, historical outcomes and development plans; test scope and conflicts.                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| HR-TRN-04                                     | P1 — BLOCKED — BUSINESS DECISION                                             | `completeTraining` fails closed without writing completion or assessment state because the schema has no approved, configurable program assessment policy. Batch/certificate workflows also remain incomplete.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Define score bounds, pass criteria, attempts, assessor, attendance/completion rules and certificate issuance/expiry/renewal in a versioned per-program policy. Implement configuration and test boundaries, replay and authorization.                                                                                                                                                                                                                                                                                                                                                                                  |
| HR-EMP-10                                     | P0 — IMPLEMENTED — LOCAL POSTGRESQL VERIFIED                                 | Access suspension, revocation and restoration change only the employee's tenant user, tenant membership, tenant login identifiers and tenant sessions; membership security versions advance, and employee exit does not disable the global identity. The local `hr-domain-lifecycle.test.ts` PostgreSQL test resolves two tenant contexts for one identity and verifies the sibling context survives revoke, restore, suspension and exit.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | Retain CI coverage and verify tenant-membership restoration and session revocation under the production migration role.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| HR-REC-06                                     | P0 — PARTIALLY IMPLEMENTED                                                   | Backend create/update validation rejects non-finite interview evaluation scores. The recruitment Browser E2E now submits `NaN` and asserts the existing inline finite-number validation message; it also checks that no evaluation is persisted. The previous assertion waited for a snackbar that the form validator prevents from being reached. Reviewer assignment/authorization and configured score bounds remain unimplemented because the interview schema has no authoritative assignment or scale contract.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | Validate the E2E change; establish the interviewer assignment and tenant-configured score-scale contract before implementing reviewer authorization or bounds.                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| HR-CMP-05                                     | P2 — IMPLEMENTED — LOCAL POSTGRESQL VERIFIED                                 | Accepted D-02 uses source type, source ID and expiry date as occurrence identity, with a unique index and transactional `ON CONFLICT DO NOTHING`; repeated/concurrent sweeps do not duplicate or reopen a completed occurrence, and changed expiry creates a distinct task. Migration `0039_hr_compliance_expiry_occurrences.sql` is applied on the configured dedicated local integration target. `hr-domain-lifecycle.test.ts` passed locally with the repeated/completed/changed-expiry cases.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | Retain occurrence identity and tenant/branch evidence in CI; task assignment/resolution workflow remains incomplete.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| HR-ENG-04 / HR-CMP-06 / HR-ADM-03             | PARTIALLY IMPLEMENTED — LOCAL POSTGRESQL SLICE VERIFIED                      | Additive migration `0040_hr_case_access_control.sql` adds tenant-RLS participant assignments and case permissions. Backend list/detail/create/update enforce branch-scoped permissions, participant roles, conflict/subject denial, projections and field allowlists; assignment/reassignment/revocation and access events are audited, and generic case deletion is blocked. Migrations `0039` and `0040` are applied on the configured dedicated local integration target; the focused `hr-domain-lifecycle.test.ts` passed.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | Separate requester/subject disclosure, complete investigation/decision/closure workflows, evidence/document authorization through shared storage, retention/export and any approved break-glass path remain incomplete. Keep these requirements partial.                                                                                                                                                                                                                                                                                                                                                               |
| HR-PAY-03 / HR-PAY-04 / HR-PAY-05 / HR-PAY-06 | PARTIAL — D-03 POLICY CONTRACT BLOCKER; FAIL-CLOSED PATH POSTGRESQL VERIFIED | No approved tenant-scoped, versioned attendance/payroll policy schema or explicit run-version input exists. Calculation, validation, payroll submission/approval, statutory calculation and close now fail closed; missing policy creates a blocking validation result and immutable audit event. Generic updates cannot set validation status or calculated totals, and no payslips are created/replaced. The local PostgreSQL lifecycle, module-proof, workflow-replay and leave-idempotency integration tests passed.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | Obtain the approved policy ownership, version/effective-date contract, required attendance/payroll inputs and applicable-version selection. Then implement the configuration/input path and restore successful payroll calculation/finalization tests. Do not invent formulas, zero-attendance behavior or statutory rates.                                                                                                                                                                                                                                                                                            |
| D-04 — legal-entity catalog                   | IMPLEMENTED — UNVERIFIED                                                     | The existing `legalEntities` catalog remains in place and generic HR create/update are now blocked; no new workflow dependency is introduced.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | Run the focused unit checks and review other HR workflow entry points for catalog writes before treating the catalog as read-only.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |

**Current local worktree validation update — 2026-12-04 (supersedes earlier
validation-pending notes for the slices below):**

- **HR-REC-02 / HR-REC-04 — PARTIALLY IMPLEMENTED; opening/application slice
  locally PostgreSQL-verified.** The canonical integration setup applied
  migration `0041_hr_job_opening_application_eligibility.sql` to the authorized
  `newerp_test` target with migrations enabled. `hr-domain-lifecycle.test.ts`
  and `hr-authorization-proof.test.ts` passed; the lifecycle test also asserts
  that a newly persisted application references its selected opening and
  derives `requisition_id` from that opening. The tests cover approved/opening
  eligibility, configured windows, closed-opening preservation, and
  cross-tenant rejection. Legacy ambiguous/unresolved rows still require
  reconciliation, and browser acceptance remains unverified.
- **HR-ENG-04 / HR-CMP-06 / HR-ADM-03 — PARTIALLY IMPLEMENTED; case-access
  slice locally PostgreSQL-verified.** Migration `0040_hr_case_access_control.sql`
  was applied by the same harness. The lifecycle and authorization proofs pass
  for assigned case access, conflict denial/revocation, audited access, tenant
  and branch boundaries, and tenant RLS. Requester/subject disclosures,
  complete investigation decisions/closure, shared-file evidence access,
  retention/export, and break-glass policy remain incomplete.
- **HR-EMP-08 / HR-EMP-10 — lifecycle safeguards locally PostgreSQL-verified.**
  `hr-domain-lifecycle.test.ts` rejects rejoining before the prior exit date
  and verifies that employee access suspension/revocation/restoration affects
  only the tenant membership and preserves the identity's sibling context.
  Complete lifecycle and employer-specific history requirements remain partial.
- **HR-ESS-01 — PARTIALLY IMPLEMENTED; manager-scope slice locally
  PostgreSQL-verified.** `hr-ess-authorization.test.ts` passes with a direct
  report and an indirect report; only the direct report is returned and
  accessible. The existing identity-linked own-record, field filtering,
  permission, branch and audit checks also pass. Employee document binding,
  explicit publication/revocation, category-authorized downloads and
  binary-payslip delivery remain blocked on the shared document-storage
  contract; this does not complete HR-ESS-01.
- **HR-CMP-05 — expiry-occurrence slice remains IMPLEMENTED — LOCAL
  POSTGRESQL VERIFIED.** The focused lifecycle test passed against migration
  `0039_hr_compliance_expiry_occurrences.sql`; complete task assignment and
  resolution are still missing.
- **HR-PAY-03 / HR-PAY-04 / HR-PAY-05 / HR-PAY-06 — fail-closed path locally
  PostgreSQL-verified; business operations remain PARTIAL/BLOCKED.** The
  lifecycle, module-proof, workflow-replay and leave-idempotency tests pass.
  Successful calculation/approval/close still requires the approved
  tenant-scoped, versioned attendance/payroll policy and explicit applicable
  version. No payroll formula or statutory value was introduced.
- `hr-module-proof.test.ts`, `hr-workflow-replay.test.ts`,
  `hr-leave-workflow-idempotency.test.ts`, and `tenant-rls.test.ts` each pass
  through the canonical local harness. Backend typecheck, lint, format check,
  build, migration recovery (42 entries), and all 414 unit tests pass; focused
  Flutter HR screen/service tests (23), Flutter analysis, and web release
  build pass. Browser E2E and CI have not run against this uncommitted
  worktree; HR-REC-06's updated finite-score browser assertion therefore
  remains unverified.

**HR-INT-WF-01 implementation and validation evidence (2026-12-02):** HR
submission runs record lookup/reconciliation, Workflow instance/task creation,
HR state transition, submission audit, and scheduled escalation persistence
under one existing PostgreSQL `UnitOfWork`. Workflow decision state, its audit,
and the registered HR callback share that transaction. Before-commit failure
rolls back both domains; retries and restart reconciliation reuse the stable
tenant-scoped operation key and original workflow version. Replayed decisions
do not repeat HR business transitions or notifications. The PostgreSQL proof
also verifies callback ordering, tenant/branch scope, and disabled HR
entitlement behavior.

The eight cases in
`tests/integration/hr-workflow-transaction.test.ts` are:

1. `commits one instance, audit entry, and escalation job for concurrent duplicate submissions and replay`
2. `leaves the HR record unsubmitted when Workflow creation fails, then recovers on retry`
3. `rolls back Workflow, audit, and scheduled work when interrupted after instance creation`
4. `recovers a committed Workflow instance if the process stopped before HR reconciliation`
5. `reconciles an ambiguous committed submission after simulated process restart without changing its route`
6. `rejects a Workflow callback before submission commit, then accepts and replays it after recovery`
7. `enforces tenant and branch boundaries when submitting an HR request`
8. `does not create Workflow state while the HR source-module entitlement is disabled`

Backend CI
[run 46834288060](https://github.com/Sachin-Salgar/ERP/actions/runs/46834288060)
passed on the exact implementation commit
`a6f4cbf947a3e79b7bac4b07668623c383d6d244`: PostgreSQL integration (33 files /
54 tests, including all eight cases above), all eight configured Browser E2E
steps, quality/typecheck/unit/build/container checks, and dependency audits.
No migration was required; the change reuses the established UnitOfWork and
tenant-scoped workflow operation-key uniqueness. Local PostgreSQL execution
was unavailable because `TEST_DATABASE_URL` is not configured.

This contract is atomic only while HR and Workflow operations share the same
PostgreSQL pool and ambient tenant-scoped UnitOfWork. It does not claim
distributed atomicity, cross-database recovery, or a new outbox/worker. HR
remains PARTIAL overall; the unrelated Finance, ESS, recruitment, and HR
business-policy blockers below remain open.

**Approved ADR-0044 — bounded implementation verified:** Sachin Salgar approved
optional `HR_PAYSLIP_RELEASE` Workflow/BPM support as Project Owner on
2026-12-02. Project Owner approval is final under current project governance;
no Architecture Review Board approval or unanimity is asserted. The decision
preserves the default of no additional release approval, mandatory payroll
approval/closure, and a separately permissioned release action. Q29 separately
approves immutable replacement versions for display metadata; that correction
path is implemented and PostgreSQL-integration verified. Financial or
amount-changing corrections remain blocked because no authorized
payroll-adjustment create/approval path exists. Tenant
Administrators control assignment and revocation of
`workflow.configuration.manage` through tenant RBAC. The bounded release path's
PostgreSQL integration and Browser E2E passed Backend CI
[46872589509](https://github.com/Sachin-Salgar/ERP/actions/runs/46872589509)
on exact commit `738d61b2a1885eba341861c9249ef13efd39035f`. See
[ADR-0044](../10-adr/0044-hr-payslip-release-workflow.md).

**ADR-0044 implementation readiness:** The existing Workflow platform stores
`document_version` on instances and scopes configuration by tenant, branch,
and document type. The HR handler registration now passes the expected
document version; the `HR_PAYSLIP_RELEASE` profile and validation-only callback
are registered, and direct release refuses to publish while a required
approval is pending. Tenant configuration routes use authenticated tenant and
branch context. The additive permission migration and recovery metadata are
present. Backend CI run [46872589509](https://github.com/Sachin-Salgar/ERP/actions/runs/46872589509)
passed PostgreSQL integration and Browser E2E on exact commit
`738d61b2a1885eba341861c9249ef13efd39035f`. The approved explicit-branch
authorization uses the existing `user_branch_access` model and tenant member
administration. Migration `0036_user_branch_access_multi_branch` aligns the
index with explicit multi-branch grants without changing grant rows. Its
grant/revoke audit and cross-branch PostgreSQL proof passed Backend CI
[46885375306](https://github.com/Sachin-Salgar/ERP/actions/runs/46885375306)
on exact commit `4b6cd72764fde2b601b6ca3ee4fb901974009212`. Branch isolation is enforced by
application authorization; PostgreSQL RLS remains tenant-only. Additive
migrations `0037_hr_payslip_correction_versions` and
`0038_hr_payslip_correction_app_grants` and backend replacement versioning for
allowlisted, non-financial display metadata passed the PostgreSQL integration
suite in Backend CI run [46932187581](https://github.com/Sachin-Salgar/ERP/actions/runs/46932187581)
on exact commit `a0579aac4f512466c2072529012ec26f3429342c`; the suite includes
the fresh-database production-equivalent migration-role test. The local
Flutter correction workflow has focused tests but is not in that commit.
Amount-changing corrections remain blocked because the current
`hr_payroll_adjustments` table is only consumed by payroll calculation and has
no authorized create/approval operation. Workflow
cancellation and platform-default configuration remain open. The roadmap
checklist tracks the remaining acceptance criteria and blockers.

**Current worktree continuation — 2026-12-04:** The canonical local
PostgreSQL integration harness passed
`tests/integration/hr-ess-authorization.test.ts` against the dedicated
`newerp_test` target (1 file, 1 test). The proof covers identity-linked
employee ownership, own-request ownership, unlinked-user denial, direct-report
allowance and indirect-report denial, protected-field filtering, missing ESS
document-route denial, cross-employee released-payslip exclusion, and
disabled-HR behavior. HR-ESS-01 remains partial:
Section 21.12 explicitly prohibits adding document bindings, publication state,
routes, permissions, or storage behavior until the shared document-storage
contract is defined and verified. Do not infer publication from an active HR
record or its text reference.

**HR-ESS-03 assigned-shift and leave-history display — 2026-12-05:** The
identity-scoped `/ess/me` response returns assigned shift names, effective
dates, configured start/end times and the overnight flag under
`ess.attendance.read`, attendance history under the same permission, and leave
history under `ess.leave.read`. PostgreSQL date-only fields for the employee
birth/joining dates, shift periods, leave dates and attendance dates are
returned as text to prevent JavaScript timezone shifts; leave history is
ordered by its schema-defined `requested_at`. Flutter displays shift
times/effective periods and own leave request dates, status and day count. The canonical
`tests/integration/hr-ess-authorization.test.ts` passed against verified
`newerp_test` (1 file / 1 test), proving own-record date fidelity and permission
gating for each projection. The focused Flutter HR screen suite passed (35
tests), Flutter analysis, Dart formatting, backend typecheck, targeted ESLint,
Prettier check, backend build and `git diff --check` passed. No migration or
development-database write was performed. HR-ESS-03 remains partial: a
published roster/calendar and employee leave/attendance actions are
incomplete.

**HR-ATT-03 ESS correction blocker — 2026-12-05:** The authoritative flow
requires validating a correction window, but no correction-window policy or
tenant configuration is established in the current repository. Do not expose
an employee correction action or choose a time limit until that policy exists.

**HR-ESS-02 change-request blocker — 2026-12-05:** The current employee-request
record stores an arbitrary request type and payload; there is no typed
change-category/field allowlist or per-category approval configuration. The
approved Q3-D decision requires those rules to be tenant-configured. Do not
allow arbitrary request payloads to mutate employee master data; an approved
category/field map and review policy are prerequisites.

**HR-ESS-03 leave-submission blocker — 2026-12-05:** The permission catalog
registers only `ess.leave.read`; no ESS leave-create/submit route exists. The
generic HR leave-create operation requires HR authorization and accepts a
caller-supplied day count. The current leave-policy schema does not define the
calendar rules needed to calculate that count, including configured
weekend/holiday treatment. Do not expose employee leave submission until the
ESS write policy and authorized day-count calculation are established.

**HR-ESS-01 employee profile display — 2026-12-05:** The Flutter ESS profile
now renders the backend-projected designation, reporting manager, employment
type/status, joining date and, when included by the permission-filtered
`/ess/me` response, date of birth. This consumes the existing allowlisted
projection and does not expand backend disclosure. The focused HR screen suite
passed (35 tests), `flutter analyze --no-pub` reported no issues, and Dart
format verification passed. HR-ESS-01 remains partial: employee document
visibility still requires the shared storage binding/publication contract, and
the current Browser/CI authorization acceptance is not complete.
HR-SHF-03 roster visibility also remains blocked: existing calendar records
have no verified publication/version lifecycle, so they cannot be represented
as a published employee roster.

The recruitment Browser E2E now waits for the newly created draft-opening card
to render before locating its approval action. This addresses the recorded
empty-finder failure without weakening the assertion, but the changed Browser
test has not yet been rerun; interview evaluation and employee-lifecycle
Browser E2E therefore remain unverified on this worktree.

**HR-ORG-05 worktree slice — 2026-12-04:** The employee workspace now renders a
branch-scoped organization chart from the existing authorized, paginated
employee list, and the employee transfer form exposes reporting-manager
assignment through the existing effective-dated transfer API. Direct generic
employee updates can no longer bypass that history path; manager references
are tenant- and branch-validated, and self/cycle rejection and transfer audit
behavior remain enforced. Focused Flutter HR tests (25 tests),
`flutter analyze --no-pub`, seven HR domain unit tests, backend typecheck and
targeted lint pass. The canonical PostgreSQL lifecycle and authorization
integration tests pass (2 files, 2 tests against `newerp_test`), including
generic-update denial, same-branch manager validation, and cycle rejection.
This remains PARTIALLY IMPLEMENTED: a complete Browser/CI acceptance run is
outstanding, and future-effective transfers are rejected rather than
scheduled, so the relationship/history acceptance and related HR-ORG-04/
HR-EMP-06 effective-date work are not complete. The recruitment Browser E2E
change and employee-lifecycle Browser E2E also remain unverified. Continue
with correct future-effective transfer processing without applying the new
assignment early. HR-ESS-01 document access remains blocked by the shared
platform contract.

**HR-ORG-01/02 worktree slice — 2026-12-04:** The Flutter organization
workspace exposes permission-filtered business-unit, division, department,
section, team, grade, headcount-plan, and position resources. Departments and
positions can be loaded across all pages and displayed as hierarchies. Create
and edit forms now use parent selectors populated only when the authenticated
user has read permission for the referenced resource; optional relationships
can be cleared. Organization resources support server-side search and
permission-gated create/edit/deactivate actions; the screen does not request
resources without read permission. A regression test verifies that a
cross-branch department parent is rejected by the backend. Organization
create/update/deactivation audit writes share the record transaction;
PostgreSQL lifecycle coverage verifies audit events and confirms deactivation
preserves rows as INACTIVE for departments, business units, divisions, sections,
and teams. Focused Flutter HR screen tests (25 tests), `flutter analyze
--no-pub`, and the Flutter Web release build pass. No migration or backend
change was required. HR-ORG-01 and HR-ORG-02 remain PARTIALLY IMPLEMENTED:
configurable hierarchy, effective-dated reorganization, complete
position/vacancy/headcount behavior, and Browser/CI acceptance remain
outstanding. The generic paginated loader now fails rather than looping if
pages stop making progress. Parent-selector changes have only local widget,
analysis, and build evidence.

**HR-ORG-01/02 hierarchy Browser acceptance extension — 2026-12-05:** The
employee-lifecycle Browser E2E now creates a child department through the
authorized parent selector, creates a reporting-position relationship through
the UI, verifies the persisted parent references, and checks hierarchy
indentation for both resource types. The CI fixture grants the existing
`hr.position.read` and `hr.position.create` permissions required by this
scenario. Local Flutter screen tests, analysis, Dart formatting, and fixture
syntax validation pass. Initial Backend CI passed audits,
quality/typecheck/unit/build/container checks and PostgreSQL integration, but
Browser E2E stopped in the earlier recruitment flow because its test used
stale text-field indices after reference controls became dropdowns; the
employee-lifecycle step was skipped. After fixing requisition fields, the next
run exposed stale job-opening form assumptions: job-opening requisitions are
selected from approved-only options. A later run verified the draft-opening
POST but found that the second opening form did not close or persist. The
Browser test now uses one UI-created draft opening, verifies that the
unapproved requisition is not selectable and that applications are denied
before approval, then submits the opening and enables availability through
its supported UI before verifying a successful application. The latest run
then reached candidate creation and found exact-text assertions that ignored
the candidate-number prefix on list cards; those assertions now use
partial-text matching.
Backend CI run
[47483018064](https://github.com/Sachin-Salgar/ERP/actions/runs/47483018064)
passed its non-browser jobs and recruitment E2E, then failed the
employee-lifecycle E2E at a stale text-field index: employee department and
position are now dropdown references. The follow-up test selects department
and position through the supported UI for both employee creation and transfer
and asserts the resulting IDs. Local analysis, all 34 focused Flutter HR
tests, formatting, and diff checks passed. Exact-HEAD Backend CI run
[47484695648](https://github.com/Sachin-Salgar/ERP/actions/runs/47484695648)
passed dependency audits, quality/typecheck/unit/build/container checks,
PostgreSQL integration, and all Browser E2E steps, including employee
lifecycle, on commit `99690159`.
Vacancy/headcount semantics, configurable hierarchy, and effective-dated
reorganization remain incomplete; this slice adds acceptance coverage only
and does not resolve those business or operational gaps.

**Employee-lifecycle Browser E2E verification — 2026-12-04:** The organization
dropdown fix in commit `d9cdb329` was verified by exact-HEAD Backend CI
[47333252026](https://github.com/Sachin-Salgar/ERP/actions/runs/47333252026).
The run passed dependency audits, quality/typecheck/unit/build/container
checks, PostgreSQL integration, and every Browser E2E step, including HR
employee transfer, exit, rejoin and history. The HR organization and employee
workspace continues to be PARTIALLY IMPLEMENTED; future-effective
reorganization and transfer processing remains fail-closed until scheduler
runtime ownership and handler deployment are established.

**HR-EMP-01 / HR-REC-08 employee-number sequence integration — 2026-12-05:**
Accepted-offer conversion now uses the same tenant-scoped employee-number
allocator as direct employee creation, within the existing conversion
transaction. The PostgreSQL lifecycle test verifies that conversion receives
the next tenant sequence value and a duplicate conversion does not advance the
sequence. The focused local integration test, backend typecheck and targeted
lint pass. No migration was required. HR-REC-08 remains PARTIALLY IMPLEMENTED;
the broader onboarding, recruitment approval and Browser/CI acceptance gaps
remain.

**HR employee, transfer, and requisition reference selectors — 2026-12-05:**
Employee and recruitment requisition forms now load department and position
choices through the existing paginated HR service and display selectors only
when the authenticated user has the corresponding read permission. Transfer
forms use the same permission-gated department/position selectors and display
readable employee names for manager selection; hidden fields preserve their
current assignments. Optional unselected references are omitted from create
requests. Focused Flutter widget coverage verifies the selected-reference
payloads and confirms that organization records are not requested without read
access; all 32 HR screen tests and `flutter analyze --no-pub` pass. No backend
or database change was required. HR-EMP-01 and HR-ORG-01/02 remain PARTIALLY
IMPLEMENTED; broader recruitment/onboarding gaps also remain. This does not
address the documented future-effective transfer or shared document-storage
blockers.

**HR-EMP-02 scalar personal information — 2026-12-05:** The employee detail
screen now displays supported scalar personal fields only with
`hr.employee.personal.read` and exposes their edit fields only with
`hr.employee.personal.update`; the backend continues to require
`hr.employee.update` and independently enforces field-category permissions.
The editor covers middle/preferred name, date of birth, personal email, and
phone. Update validation now preserves the existing rule that date of birth
must precede joining date, including when joining date changes. Focused widget
tests cover permission gating and updates; the HR validation unit suite,
backend typecheck, targeted ESLint, Flutter analysis, and all 32 HR screen
tests pass. Address/emergency-contact JSON fields and dependants remain
unimplemented because their data shape and supported lifecycle are not defined
by the current contract; no migration was required.

**HR-REC-02 approved-requisition creation gate — 2026-12-05:** Job-opening
creation now requires an `APPROVED` requisition in the current tenant, checked
inside the creation transaction while holding a shared row lock. The Flutter
form loads requisitions only with read permission and offers approved records
in the caller's authorized scope, and exposes the schema-backed text
description field. The focused PostgreSQL lifecycle test verifies draft
rejection and approved creation; the 33-test HR screen suite verifies the
approved-only selector and description payload. Requirements, location, and
publication-channel fields are not present in the current opening schema and
remain unimplemented pending an explicit data contract. This does not claim
that opening publication, workflow approval, or Browser E2E acceptance is
complete.

**HR-REC-03 candidate profile — 2026-12-05:** The Flutter recruitment
workspace adds permission-gated candidate search and profile display, with
editing limited to the schema-backed name, email, phone, and source fields.
Backend create/update mutations and list/detail reads are audited using the
existing audit service. Generic writes to `resume_document_id` are rejected
until the shared document-storage workflow is available. The candidate schema
does not define skills or experience fields, so those operations remain
unimplemented pending an approved data contract. The focused PostgreSQL
lifecycle test verifies candidate create/search/detail/update audit events and
rejects resume-reference writes on create and update; the Flutter suite
verifies search and permission-gated profile editing. Candidate profile
requirements remain partially implemented; no migration was required.

**HR-REC-03 candidate authorization and HR-REC-04 application status history —
2026-12-05:** The canonical PostgreSQL authorization proof now confirms
candidate list, detail and create requests fail with `403` when the actor lacks
the corresponding HR permission. Candidate list/detail reads and mutations
remain audited; field-category PII visibility is not specified and is not
inferred. Application list/detail reads are audited, generic creation fixes
the initial state to `APPLIED`, and validated status transitions append
allowlisted `fromStatus`/`toStatus` audit metadata in the same transaction as
the mutation. Generic updates cannot set `HIRED`; accepted-offer conversion
records the transition to `HIRED` atomically with employee, onboarding and
employment-history creation. The canonical `newerp_test` lifecycle and
authorization proofs passed (2 files / 2 tests), including
`APPLIED → SCREENING → OFFERED → HIRED`, denied invalid transitions, and
denied candidate endpoints without permission. No migration was required.
HR-REC-03 remains partial pending approved PII field/category rules and shared
document storage; HR-REC-04 remains partial pending non-joining/reopen behavior
and Browser acceptance.

**HR-REC-05 screening authorization and evidence safeguards — 2026-12-05:**
Candidate screening creation now attributes `screened_by` to the authenticated
actor and rejects client attempts to set or change that field. Screening
`score` and `status` writes fail closed until an approved screening policy
defines their meaning. Sensitive list/detail reads and create/update mutations
use the existing audit logger; mutation events share a transaction with the
screening write. The canonical `newerp_test` authorization and lifecycle
proofs passed (2 files / 2 tests), verifying permission denial, actor
attribution, sensitive-read/mutation auditing and rejection of score/status
and reviewer spoofing. No migration was required. Assigned-reviewer
authorization remains unavailable because no reviewer-assignment relation or
policy is defined; criteria, evidence and lifecycle requirements remain
partial.

**HR-SHF-05 / HR-ATT-02 overtime integrity — 2026-12-04:** The
client-supplied overtime minutes/rate defect is removed. The backend derives
worked minutes from attendance timestamps and resolves overtime eligibility
from the employee's effective active shift threshold. It rejects missing shift
assignment, missing punch boundaries, ineligible duration and duplicate
attendance overtime; the created record remains `PENDING` with zero amount and
rate until an approved allowance policy exists. Payroll integration is not
invented. Focused unit/typecheck/Flutter checks and the authorized
`newerp_test` HR lifecycle integration passed.

**HR-LVE-02 / HR-LVE-05 leave ledger integrity — 2026-12-04:** Generic
`leaveBalances` and `leaveTransactions` mutations remain read-only/append-only.
Leave encashment now creates a pending request and mutates balance plus ledger
only through an explicitly authorized approve transaction. Reject preserves
balance and creates no ledger usage. Duplicate pending requests are denied and
approval/rejection are audited in the existing UnitOfWork. The authorized
`newerp_test` lifecycle proof passed.

**HR-ATT-01 attendance import replay — 2026-12-04:** Migration
`0044_hr_attendance_import_replay.sql` adds unique replay identities for
employee/direction/timestamp punches and non-null import external references.
The import service prechecks replayed punches, records replay rows as
`DUPLICATE` within savepoints, and continues batch processing without
aborting the transaction or creating duplicate attendance punch state.
The authorized `newerp_test` lifecycle proof passed repeated import replay.

**HR-ATT-05 compatibility/security verification — 2026-12-04:** The legacy
`importAttendance` service method and `/hr/attendance/import` route do not
bypass preview/commit. They require create and update permissions, create a
preview batch, then commit that same tenant/branch batch. Commit uses batch-row
locking and a concurrent-commit-safe `COMMITTED` status; repeated commit
returns the committed batch without reprocessing punches. Generic updates
cannot mutate attendance import batch status/count/control fields. Migration
`0045` removes external-reference uniqueness that could reject legitimate
replays while migration `0044` retains punch timestamp uniqueness. The
authorized `newerp_test` lifecycle proof passed legacy replay, concurrent
commit and cross-branch denial.

**Cross-batch and confidential-case security verification — 2026-12-04:**
Migration `0046_hr_attendance_import_provider_event_identity.sql` adds a
tenant/employee/direction/source/device-reference unique identity when an
external reference is supplied. Events without an external reference remain
protected only by employee/timestamp/direction replay identity. No provider
identity contract is inferred beyond the existing source and
device_reference fields. Legacy `employeeRelations` records are now
read-only through generic mutation and require `hr.case.manage` plus branch
authorization for list/detail access. The authorized `newerp_test` lifecycle
proof passed provider cross-batch and cross-branch cases.

**HR-ATT-05 preview/commit import boundary — 2026-12-04:** The service
now provides preview and commit operations for attendance import batches.
Preview validates tenant/branch employee ownership, timestamps, directions,
and existing punch replay without writing attendance punch state. Commit locks
the preview batch, processes valid rows transactionally, records
imported/duplicate/error outcomes and is idempotent after `COMMITTED`.
The Flutter attendance workspace exposes preview and commit actions.
Device/mobile provider adapters, preview payload schema UI, reconciliation
reports and broader partial-failure acceptance remain outstanding.

**HR-ATT-05 branch-safe row inspection — 2026-12-05:** Import-row reads are
scoped through their owning tenant/branch batch, including invalid rows whose
employee reference is null. The generic row list requires a batch filter;
generic row mutations are prohibited, and list/detail reads are audited. The
Flutter workspace displays the selected batch's row outcomes when the caller
has the row-read permission. The canonical `newerp_test` lifecycle proof
verified same-branch visibility, cross-branch list/detail denial for an
explicitly multi-branch-authorized user, and read audit events. HR-ATT-05
remains partial; row repair/rejection and broader reconciliation are not
implemented.

**HR-EMP-01 tenant sequence — 2026-12-04:** Employee creation now supports
omitting `employee_no` for tenant-wide `EMP-000001`-style allocation. The
backend locks tenant sequence state, seeds from existing matching employee
numbers, and allocates sequentially in the employee insert transaction.
Supplied numbers remain supported for controlled corrections and advance the
sequence when they contain a higher matching numeric suffix. The work is
implemented and verified by the targeted unit validation, Flutter widget suite,
migration recovery governance, and authorized canonical `newerp_test` lifecycle
integration, including concurrent allocation. It remains PARTIALLY
IMPLEMENTED until broader employee-master Browser/CI acceptance is added.

**HR-EMP-01 generated-number Browser acceptance — 2026-12-05:** The
employee-lifecycle E2E now leaves the optional employee number blank in the
supported UI, identifies the employee by a run-unique name, and verifies the
returned number is non-empty, unique in the loaded employee set and rendered
in employee details. This verifies UI-to-allocator integration only; the
remaining HR-EMP-01 acceptance criteria stay open. Local Flutter analysis,
the 34 focused HR screen tests, formatting and diff checks pass. Backend CI
run 47492774697 passed on exact commit `0710d5ae`, including PostgreSQL
integration and all configured Browser E2E steps.

**HR-EMP-01 exact sequence precision — 2026-12-05:** Migration
`0047_hr_employee_number_sequence_precision.sql` widens sequence state to
exact PostgreSQL `numeric`, constrains it to finite nonnegative integers, and
preserves tenant RLS. `HrService` uses `BigInt`, and the canonical
`hr-domain-lifecycle.test.ts` regression proves exact allocation beyond
`Number.MAX_SAFE_INTEGER` and signed PostgreSQL `bigint`, supplied large-number
advancement, the existing 50-character employee-number boundary, rejection of
fractional/NaN state, and isolation between tenant sequences. Typecheck, lint,
build, migration recovery verification (48 migrations), targeted formatting
and `git diff --check` pass. Repository-wide formatting check still reports
the untouched `tests/unit/hr-domain-validation.test.ts`; HR-EMP-01 remains
PARTIALLY IMPLEMENTED.

**HR-EMP-01 duplicate employee-number conflict — 2026-12-05:** The backend
integration regression asserts HTTP 409 and the established error message for
a duplicate employee number. The Flutter screen widget regression verifies
that the same server conflict is presented as an error and does not show
success. Both passed locally with all 36 HR screen tests. The employee lifecycle
Browser E2E also verifies duplicate submission and that a refreshed employee
list contains only the original row, but this newly added Browser regression
has not yet run against isolated Backend CI. It is not marked verified.

**Recruitment Browser E2E follow-up — 2026-12-04:** Backend CI
[47304066627](https://github.com/Sachin-Salgar/ERP/actions/runs/47304066627)
progressed through recruitment opening/application and interview scheduling
to evaluation. The invalid-score assertion passed, but after entering a valid
score the test observed `NaN` rather than `7.50`; inspection of the CI artifact
showed the score field had scrolled out of view after submission. The
worktree's Browser E2E now brings the score and notes fields into view and
focuses them before correcting input, while retaining the dialog-close and
persisted-evaluation assertions. This change is unverified until a new
Browser/CI run passes. Assigned-reviewer authorization and a configured
interview score range/meaning remain incomplete; Section 20.3 prohibits
inventing the score policy.

**HR-SHF-02 overlap-safety slice — 2026-12-04:** Employee shift assignment
create and update now reject intersecting inclusive effective-date ranges.
The operation locks the employee row before checking assignments so concurrent
changes for one employee are serialized. New assignments remain tenant- and
branch-validated by the existing scope checks. The integration test covers
overlap rejection on create, allowing an adjacent non-overlapping period,
rejecting an update that would create an overlap, and serializing simultaneous
overlapping assignments. The first run exposed that
the permission catalog did not register `hr.employee_shift` CRUD permissions;
additive migration `0042_hr_employee_shift_permissions.sql` adds the
tenant-scoped catalog entries without granting them to existing roles. The
canonical PostgreSQL integration test passed (1 file, 1 test against
`newerp_test`) after the harness applied migration 0042. The requirement
remains PARTIALLY IMPLEMENTED: bulk assignment, complete history/acceptance,
and any policy-approved overlapping exception remain outside this slice.
Migration 0042 is expand-only and forward-only for recovery; no existing
assignments or role grants are changed.

### 24.6 Requirement-level execution order

The AI agent shall work in this order unless a dependency requires an earlier task:

1. **Module isolation and entitlement** — make HR truly optional and prove non-HR ERP behavior without HR.
2. **Cross-module contracts and consistency** — HR-INT-WF-01 is completed for
   the bounded submission path; Finance payroll posting and event ownership
   remain.
3. **Security and ESS** — HR-ESS-01 is in progress under the approved
   employee-vs-HR and field-visibility decision recorded in Section 21.12.
   Complete its remaining backend scope, document/payslip, negative-test and
   CI evidence before moving to the next ordered slice.
4. **Employee master and organization** — complete configurable ownership, categories, effective dates and hierarchy.
5. **Recruitment and onboarding** — approval-required recruitment and complete lifecycle.
6. **Attendance, shifts and leave** — configurable operational policies and end-to-end flows.
7. **Compensation, payroll and statutory compliance** — payroll edge cases, statutory configuration and Finance integration.
8. **Performance, training and employee relations** — complete assessment, certification and confidential workflows.
9. **Separation, documents and notifications** — exit/settlement, retention, access revocation and communication.
10. **Reporting, administration and full acceptance** — field-level controls, exports, policy administration and regression suite.

Dependencies may be implemented earlier when required, but the agent must preserve this priority and record why the order changed.

### 24.7 Mandatory AI-agent execution loop

For every feature ID in Section 20, the agent must execute this loop independently:

1. Read the complete requirement, related business decisions, cross-references and relevant platform architecture.
2. Locate the current database schema/migrations, domain logic, application services, routes/contracts, frontend screens, permissions, seeds, background jobs, integrations and tests.
3. Record current behavior with exact repository paths and relevant symbols. Do not assume an implementation exists because a similarly named file/table/API exists.
4. Classify the feature using Section 24.2 and list the precise gap between target and current behavior.
5. Check whether all business decisions and integration contracts needed for implementation are authoritative. If not, mark BLOCKED with the missing decision/owner; do not invent a default.
6. Implement the smallest coherent vertical slice: migration (if needed), domain/service behavior, authorization, API, UI, audit, integration and tests. Preserve backward compatibility and existing data.
7. Add positive, negative, tenant-isolation, branch/scope, permission, replay/idempotency and failure-path tests appropriate to the feature.
8. Run relevant local checks and the required GitHub Actions workflow. A feature is not verified until the relevant required CI jobs pass on the exact commit containing the change.
9. Review the diff for security, data migration safety, cross-module ownership, regressions and documentation consistency.
10. Update this document's feature status, implementation paths, test names, CI run URL/commit SHA, migration impact and any remaining limitation.
11. Commit the completed slice, then move to the next unblocked feature ID. Do not stop after one completed task unless blocked by a genuine business decision, platform contract, unavailable credential/environment or failing external dependency.
12. Never mark a requirement IMPLEMENTED — VERIFIED based only on typecheck, unit tests, a green unrelated CI run, a generic CRUD screen, or documentation changes.

If a test fails, fix the cause or record a precise blocker. Do not weaken/remove a test or reduce acceptance scope just to obtain green CI. Do not silently change approved business decisions. Ask the user only for a material business decision that cannot be inferred from this specification or approved configurable-policy direction.

### 24.8 Completion record template

For each feature ID, maintain one row or record with:

- Requirement ID and exact Section 20 reference
- Status from Section 24.2
- Current implementation paths and symbols
- Gap/behavior before change
- Implemented paths and migration(s)
- Permission and tenant/branch scope
- Workflow/integration and audit behavior
- Acceptance test names and negative cases
- GitHub Actions workflow/run URL and exact commit SHA
- Data migration/backward-compatibility notes
- Remaining limitation or explicit blocker

The agent must preserve prior evidence and update it when code changes invalidate the earlier result.

### 24.9 Plug-and-play / optional HR module contract

**Product requirement: HR is an independently optional, tenant-entitled ERP module.** A customer that has not purchased/enabled HR must be able to use all other entitled ERP modules without HR being installed, enabled, seeded or operational.

The following rules are mandatory:

1. HR must not be a non-disableable core module. Its catalog entitlement classification must permit explicit tenant-level enablement/disablement according to subscription/entitlement policy. Do not equate “available in the product catalog” with “included in every tenant”.
2. Fresh tenant bootstrap must not silently grant HR to a tenant that has not purchased or selected HR. Existing tenants' grants must not be changed by a migration unless an explicit, reviewed entitlement migration is approved.
3. HR routes, UI navigation, commands, background jobs, scheduled tasks, seeds and module-specific APIs must be gated by tenant entitlement. A disabled tenant must receive a consistent authorization/feature-unavailable response; hiding a menu is not sufficient.
4. Core platform identity and tenant membership must work independently of HR. ERP users do not need employee records. Employee-to-user linking is an optional HR capability, not a universal identity prerequisite.
5. No non-HR module may require an HR-owned employee row, HR migration, HR seed, HR permission, HR service, or HR process merely to execute its normal workflow.
6. Other modules may reference HR through optional, versioned contracts. If HR is disabled, those integrations must degrade safely: omit HR-specific enrichment, disable only the dependent optional action, or surface a clear configuration message. They must not crash, block unrelated transactions, or fabricate employee data.
7. Payroll-to-Finance posting is available only when HR payroll and Finance are both entitled/enabled and the approved integration contract is configured. Finance accounting, sales invoices, purchases, payments and journals must work without HR.
8. Manufacturing, Projects, Assets, Inventory and other modules may optionally consume HR workforce/employee/shift data, but their core transactions must not depend on HR. Any required worker/operator identity must use a module-owned or platform-owned reference that remains valid when HR is disabled; optional HR enrichment must be guarded.
9. Shared platform capabilities such as authentication, authorization, audit, Workflow/BPM, documents, notifications, tenant/branch context and reporting infrastructure must not be implemented as HR-owned dependencies. HR consumes these services; other modules continue using them when HR is disabled.
10. HR-owned tables may remain physically present in the shared database when the module is disabled, but no tenant may access or mutate HR data without entitlement and authorization. Do not require dropping HR tables to disable the module.
11. Disabling HR must be safe and non-destructive. It must not delete employee, payroll, compliance or audit history. Re-enabling HR must restore access to retained data and resume only explicitly configured jobs/integrations.
12. Test module absence/disablement against at least one representative workflow in every major non-HR module, including user registration/login, Sales, Purchasing, Inventory, Manufacturing and Finance. Include tenant bootstrap, migrations, API authorization, navigation, jobs and integration failure cases.

**Implementation status — IMPLEMENTED — VERIFIED (tenant-entitlement slice; overall HR remains PARTIALLY IMPLEMENTED):** the additive migration
`0031_hr_optional_module.sql` sets only `modules.is_core=false` for HR; it does
not alter `tenant_modules`, so existing enabled and disabled tenant grants are
preserved. Existing core-only bootstrap, tenant module management, and HR
service entitlement checks are reused: `TenantBootstrapService` and
`PostgresPlatformRepository` keep core-only bootstrap, `ModuleAccessService`
owns explicit toggles, and `HrService.auth` / `authWorkflowCallback` enforce
HR entitlement. The CI E2E fixture in `scripts/ci/seed-e2e.js` still
explicitly grants HR while correctly classifying it as optional.
`tests/integration/hr-module-proof.test.ts` covers fresh-tenant exclusion,
registration/login with no HR employee, HR API denial while disabled,
CRM/Sales/Purchasing/Inventory/Manufacturing operations without HR,
PostgreSQL-backed Finance posting/replay, explicit enablement, data retention
while disabled, and re-enablement. `permission-inventory.test.ts`,
`hr-authorization-proof.test.ts`, `hr-domain-lifecycle.test.ts`, and
`hr-workflow-replay.test.ts` now explicitly assert or grant HR where the test
requires HR behavior. Local
PostgreSQL-backed execution is unavailable because `TEST_DATABASE_URL` is not
configured. The regression and migration passed Backend CI
[run 46820029261](https://github.com/Sachin-Salgar/ERP/actions/runs/46820029261)
on commit `cd6cf4837083344d1c83ef83bc78f26ca728e5f3`.

The same integration proof exposed and corrected a placeholder/lookup mismatch
in the existing `PostgresFinanceRepository.postSalesDocument` adapter; the
test now verifies the adapter's persisted posting and idempotent replay while
HR is disabled. This is not a claim that the full Finance module is complete.

The Finance proof covers the existing Sales posting adapter only, not the
architecture-defined full Finance application surface. Finance remains
architecture-defined without a full Finance service/route surface in the
module catalog. Projects and Assets likewise have no implemented application
surface in the reviewed code, so their core workflows cannot yet be exercised
by this acceptance test.

The shared Workflow source-module isolation gap is now
**IMPLEMENTED — VERIFIED** as a bounded optional-module slice. Migration
`0032_workflow_source_module.sql` adds owner metadata to definitions, versions
and instances, backfills only the Purchase, HR and Sales document profiles
approved by ADR-0043, and fails closed with the unsupported legacy document
types if it cannot map an existing definition. The owner is derived
server-side by `WORKFLOW_DOCUMENT_SOURCE_MODULES` and
`workflowSourceModuleForDocumentType` in
`src/domain/contracts/workflow.ts`; `WorkflowService` in
`src/application/services/workflow-service.ts` enforces the derived owner and
entitlement, and `PostgresWorkflowRepository` in
`src/infrastructure/database/repositories/postgres-workflow-repository.ts`
filters persistence operations by the owning module's enabled tenant grant.
`src/presentation/http/app.ts` injects the established `ModuleAccessService`.
Workflow reads and mutations, including decisions, delegation revocation and
escalation, require the owning module's current tenant entitlement. Disabling
HR hides its workflow metadata and suspends actions without deleting or
changing instances, tasks, delegations or escalation state; re-enabling HR
restores access.
`tests/integration/workflow-source-module-entitlement.test.ts` verifies the
PostgreSQL-backed case “suspends HR workflow reads and actions while disabled
and resumes retained state after re-enablement” through service and HTTP paths.
`tests/integration/workflow-canonicalization.test.ts` verifies concurrent
idempotent creation persists the HR owner; `tests/unit/workflow-service.test.ts`
covers unentitled submissions and unsupported document types.
`tests/integration/purchase-api.test.ts` updates its direct SQL fixtures with
the required Purchase owner. Backend CI
[run 46825928789](https://github.com/Sachin-Salgar/ERP/actions/runs/46825928789)
passed PostgreSQL integration (32 files / 46 tests), all eight configured
Browser E2E steps, and quality/typecheck/unit/build/Docker and dependency-audit
jobs on commit
`c006a51a97b319caa652ddfa41f69de13b0c615d`. Local PostgreSQL integration
remains unavailable because `TEST_DATABASE_URL` is not configured.

The later HR-INT-WF-01 slice resolves the bounded HR submission consistency
gap using the existing shared PostgreSQL transaction contract; its evidence
and limits are recorded in Section 24.5. This does not add Workflow profiles
beyond ADR-0043 or change subscription plan-to-module mapping.

The existing Flutter `AuthService.hasModule`, `AppShell._navigationItems`,
and `_RouteAuthorizationGate.build` consume `/auth/modules` and gate HR
navigation and direct routes. No Flutter code changed for this migration; the
current Browser E2E fixture explicitly enables HR, so an HR-disabled Flutter
navigation/route regression is not yet demonstrated. No HR-specific scheduled
job registration was found; the compliance sweep remains an authorized HR
endpoint, and shared Workflow operations now enforce their source-module
entitlement.

### 24.10 Definition of complete

HR is complete for a release only when:

- Every in-scope Section 20 requirement is IMPLEMENTED — VERIFIED, or has an explicit approved DEFERRED status.
- All P1 platform/business blockers are resolved or explicitly accepted as release exclusions by the product owner.
- The module can be independently enabled and disabled per tenant without affecting unrelated ERP functionality.
- All required migrations, seeds, authorization, APIs, Flutter workflows, integrations, audit and background jobs are covered.
- Required PostgreSQL integration, security, replay/failure, Flutter, Browser E2E, quality, typecheck, build and migration-recovery checks pass on the release commit.
- This document accurately records the exact implementation and CI evidence.

Until then, overall status remains **PARTIALLY IMPLEMENTED**.
