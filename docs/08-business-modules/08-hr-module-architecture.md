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
Disbursement Integration
        ↓
Finance Posting
        ↓
Payroll Close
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

| Area | HR responsibility | Other authoritative boundary |
|---|---|---|
| Identity | Employee-to-user relationship where applicable | Identity and access architecture |
| Finance | Payroll financial inputs/posting requests | Finance/accounting |
| Attendance devices | Attendance integration | External device/integration boundary |
| Projects | Workforce/project assignment data | Project Management |
| Manufacturing | Workforce/shift-related inputs | Manufacturing |
| Assets | Employee/asset assignment references | Asset Management |
| Workflow | HR process requirements | Workflow/BPM |
| Documents | Employee document references | Document/file-storage architecture |
| Notifications | HR notification requirements | Notification framework |
| Analytics | HR metrics/data definitions | Central reporting/analytics architecture |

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

Where the deployment supports multiple legal entities or branches, HR records and permissions shall follow the established tenant scope and authorization model.

The module shall not invent a separate tenant-isolation mechanism.

### 16.1 HR Resource-to-Scope Matrix

Per **ADR-0041**, PostgreSQL Row-Level Security (`ENABLE ROW LEVEL SECURITY` + `FORCE ROW LEVEL SECURITY` using `app.current_tenant_id`) enforces **tenant isolation** across all HR tables, while **HrService** enforces branch working-context authorization (`hasBranchAccess` and fail-closed `c.branchId` requirement for all branch-scoped and employee-scoped operations). Branch is never a PostgreSQL RLS boundary.

Every HR resource is classified into one of the following authorization scopes in [`hr-scope.ts`](../../src/application/services/hr-scope.ts):

| Resource Group / Kind | Classification | Employee-Specific | Sensitive | Read / Create / Update / Delete Auth | Workflow Approval Auth | DB RLS Policy | Required Integration Coverage |
|---|---|---|---|---|---|---|---|
| `employees` (`hr_employees`) | Branch-scoped (strict `branch_id = c.branchId`) | Yes | Yes (PII, bank, statutory) | `hr.employee.{read,create,update,delete}` + `hr.employee.grant_access` + branch context required | N/A | Tenant `FORCE RLS` (`hr_employees_tenant_policy`) | Cross-tenant, cross-branch read/create/update/delete, unauthorized branch, missing permission |
| `headcountPlans` (`hr_headcount_plans`) | Branch-scoped (strict `branch_id = c.branchId`) | No | No | `hr.headcount_plan.{read,create,update}` + branch context required (no generic delete) | N/A | Tenant `FORCE RLS` | Cross-tenant, cross-branch read/write |
| `departments` (`hr_departments`), `divisions` (`hr_divisions`), `holidays` (`hr_holidays`), `attendanceImportBatches` (`hr_attendance_import_batches`) | Branch-scoped (`branch_id IS NULL OR branch_id = c.branchId`; `create` stamps `c.branchId`) | No | No | `hr.<resource>.{read,create,update}` (+ `delete` on `departments`) + branch context required | N/A | Tenant `FORCE RLS` | Cross-tenant, cross-branch isolation, shared `NULL` branch visibility |
| `positions`, `sections`, `teams` | Branch-derived via parent `department_id` / `division_id` / `section_id` | No | No | `hr.<resource>.{read,create,update}` (+ `delete` on `positions`) + branch context required | N/A | Tenant `FORCE RLS` | Cross-tenant, cross-branch parent FK rejection |
| `requisitions` (`hr_recruitment_requisitions`) | Branch-scoped (`rq.branch_id = c.branchId` or parent department branch) | No | No | `hr.recruitment_requisition.{read,create,update}` + branch context required | `HR_RECRUITMENT_REQUISITION` (`workflow.task.decide` + branch match) | Tenant `FORCE RLS` | Cross-branch read/update, workflow callback replay & scope rejection |
| `jobOpenings`, `applications`, `candidateScreenings`, `interviews`, `interviewEvaluations`, `jobOffers` | Branch-derived via `requisition_id` / `application_id` / `interview_id` (nullable parent on `jobOpenings` and `candidateScreenings`) | No | Yes (`applications`, `candidateScreenings`, `interviews`, `interviewEvaluations`, `jobOffers`) | `hr.<resource>.{read,create,update}` + branch context required | N/A (`jobOffers` uses `acceptOffer`) | Tenant `FORCE RLS` | Cross-branch recruitment pipeline isolation |
| Employee-scoped PII/Financial/ER: `employeeDocuments`, `employeeRelations`, `exitRecords`, `employmentHistory`, `accessHistory` (read-only generic), `overtimeRecords`, `leaveEncashments`, `employeeSalary`, `payslips`, `payrollAdjustments`, `payrollLoans`, `payrollReimbursements`, `payrollStatutoryDeclarations`, `payrollSettlements`, `statutoryCalculations`, `performanceReviews`, `performanceFeedback`, `promotionRecords`, `grievances`, `warnings`, `disciplinaryActions`, `employeeAgreements`, `exitInterviews` | Branch-scoped via `hr_employees.branch_id = c.branchId` | Yes | Yes | `hr.<resource>.{read,create,update}` (except `accessHistory` read-only generic; `create`/`update` verify employee belongs to branch) + branch context required | `HR_PAYROLL_REIMBURSEMENT`, `HR_PAYROLL_LOAN` (`workflow.task.decide` + `e.branch_id = c.branchId`) | Tenant `FORCE RLS` | Cross-tenant, cross-branch read/create/update, missing RBAC permission, loan/reimbursement replay & scope |
| Employee-scoped Operational: `employeeSkills`, `onboarding`, `employeeShifts`, `attendance`, `punches`, `attendanceCorrections`, `attendanceRegularizations`, `wfhRequests`, `businessTravelRequests`, `missingPunchCases`, `leaveBalances`, `leaveTransactions`, `leaveRequests`, `performanceGoals`, `developmentPlans`, `trainingRecords`, `trainingEnrollments`, `employeeRequests`, `policyAcknowledgements` | Branch-scoped via `hr_employees.branch_id = c.branchId` | Yes | No | `hr.<resource>.{read,create,update}` + branch context required (`ess/me` scoped strictly to `user_id = c.userId`) | `HR_LEAVE_REQUEST`, `HR_ATTENDANCE_CORRECTION`, `HR_EMPLOYEE_REQUEST` (`workflow.task.decide` + `e.branch_id = c.branchId`) | Tenant `FORCE RLS` | Cross-branch read/create/update, leave/attendance/ESS replay & side-effect idempotency |
| Employee-nullable (`shiftCalendars`, `compliance`, `complianceTasks`, `investigations`, `attendanceImportRows`, `payrollValidationResults`) | Branch-scoped when `employee_id IS NOT NULL`; tenant-wide when `employee_id IS NULL` | Yes (when linked) | Yes (`compliance`, `investigations`, `payrollValidationResults`) | `hr.<resource>.{read,create,update}` + branch context required | N/A | Tenant `FORCE RLS` | Cross-branch rejection when `employee_id` belongs to another branch |
| Indirect employee-scoped (`attendanceStateHistory`, `leaveCancellations`, `trainingAssessments`, `trainingCertificates`) | Branch-scoped via parent (`attendance_id`, `leave_request_id`, `enrollment_id` -> `hr_employees.branch_id`) | Yes | No | `hr.<resource>.{read,create,update}` + branch context required | N/A | Tenant `FORCE RLS` | Cross-branch parent rejection |
| `analytics` (`workforceSummary`, `analyticsReport`) | Branch-scoped for employee metrics (`attrition`, `absenteeism`, `leave_utilization`, `overtime`, `headcount`); tenant-wide for `payroll_cost` | Aggregate | Yes (aggregate compensation/attrition) | `hr.analytics.read` + branch context required | N/A | Underlying tables `FORCE RLS` | Cross-branch isolation on workforce summary & employee reports |
| Tenant-wide configuration & catalogs: `legalEntities`, `businessUnits`, `grades` (sensitive), `shifts`, `attendanceRules`, `leaveTypes`, `leavePolicies`, `salaryComponents`, `salaryStructures`, `statutoryRules`, `performanceCycles`, `competencies`, `ratingScales`, `trainingPrograms`, `trainingCatalog`, `trainingBatches`, `candidates` (sensitive PII) | **Tenant-wide** (rationale: shared enterprise policies, compensation templates, leave catalogs, shift templates, and shared applicant pool apply across branches; individual assignments/applications remain branch-scoped) | No | Yes (`grades`, `candidates`) | `hr.<resource>.{read,create,update}` (+ `delete` on `shifts`); tenant-isolated + branch access checked if session carries a branch | N/A | Tenant `FORCE RLS` | Cross-tenant read/write denial |
| Tenant-wide batch & payroll runs: `leaveAccrualRuns`, `leavePolicyRuns`, `payrollPeriods`, `payrollRuns` (sensitive), `payrollReversals` (sensitive), `financePostings` (sensitive) | **Tenant-wide** aggregate (rationale: `hr_payroll_periods` and `hr_leave_accrual_runs` have tenant-unique period/year keys and `hr_payroll_runs` aggregates tenant payroll; individual `hr_payslips` are strictly branch-scoped, and `HR_PAYROLL_RUN` workflow approval is branch-scoped per ADR-0043) | No | Yes (`payroll*`, `financePostings`) | `hr.<resource>.{read,create,update}` + `hr.payroll.{calculate,close}` + `hr.leave_accrual_run.create` + `hr.leave_policy_run.create` | `HR_PAYROLL_RUN` (`workflow.task.decide` + branch workflow context) | Tenant `FORCE RLS` | Cross-tenant isolation, `HR_PAYROLL_RUN` concurrent replay & conflicting decision rejection |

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
entitlement. No subscription-plan mapping is inferred. HR is currently marked
core by migration `0016`, so it remains enabled by default; Workflow is
non-core and remains opt-in. The application bootstrap, tenant-insert trigger,
and custom-tenant seed path follow this rule. Migration
`0030_core_only_tenant_module_defaults` changes future tenant bootstrap only
and does not rewrite existing tenant grants. ADR-0010 now explicitly defines
this default, preserves existing entitlements, and treats changes to the
`is_core` classification as entitlement-policy changes. HR-SEC-06 records the
policy and its PostgreSQL-backed verification. Backend CI
[run 46805812106](https://github.com/Sachin-Salgar/ERP/actions/runs/46805812106)
passed the core-only default and explicit Workflow enable/disable regressions.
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
