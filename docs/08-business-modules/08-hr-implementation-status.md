# HR Module Implementation Status

**Current status: PARTIAL.** Bounded HR database, backend service/API, and
Flutter workspace implementations exist in the modular monolith, but the
architecture-wide HR target is not verified as complete.

Current evidence includes migrations `0015_hr_module.sql` through
`0020_hr_identity_access_invariants.sql`, `HrService`, tenant-authenticated HR
routes, a Flutter HR workspace, five focused HR service-security unit tests,
and one PostgreSQL integration proof. The integration proof exercises employee
creation, cross-tenant read denial, attendance check-in/check-out, payroll
calculation, and payslip retrieval. This evidence does not establish completion
or end-to-end acceptance of every architecture-listed HR capability.

## Final bounded audit — 2026-12-01

| Domain | Audit result | Evidence / remaining boundary |
|---|---|---|
| Employee master and lifecycle | Implemented and verified for bounded scope | Lifecycle guards, access eligibility, transfer/rejoin, exit, history, tenant/branch proofs |
| Organization and reporting | Partially implemented | Organization records and parent-scope validation exist; broader matrix reporting and planning remain unverified |
| Recruitment and onboarding | Implemented but insufficiently tested | Requisition/application/offer/onboarding paths and replay tests exist; live browser workflow coverage is pending |
| Attendance and time | Implemented and verified for bounded scope | Punch, correction, regularization, finalization, import and missing-punch guards are covered; device integrations are not assumed |
| Leave | Implemented and verified for bounded scope | Policy, balance, overlap, approval replay and encashment paths are covered; broader calendar/notification acceptance is pending |
| ESS and employee requests | Partially implemented | Backend ESS/request paths and authorization exist; broader employee-facing workflow acceptance is pending |
| Payroll and loans | Implemented but insufficiently tested | Deterministic calculation, validation, close, loans and reimbursements are covered; statutory/jurisdictional breadth and Finance consumer remain pending |
| Performance management | Partially implemented | Persistence/API/UI entry points exist; complete appraisal-cycle acceptance is not established |
| Training and development | Partially implemented | Training, enrollment and certification surfaces exist; complete development workflows are not established |
| Compliance and statutory records | Partially implemented | Configurable records/calculation exist; universal legal compliance is not claimed |
| Reports and analytics | Implemented for bounded reports | Authorized workforce/report endpoints exist; architecture-wide analytics and planning remain partial |
| Workflow, approvals and replay | Implemented and verified for bounded profiles | ADR-0043 profiles, branch scope and replay proofs pass; HR submission and workflow creation are not one distributed transaction |
| Authorization, tenancy and branch access | Implemented and verified | `hr-scope.ts`, composite tenant FKs, fail-closed branch context, RLS and proof tests pass |
| Flutter UI and integration | Implemented bounded workspace | Real service-backed screens/routes and widget coverage exist; dedicated live HR browser E2E is still pending |

This audit deliberately retains **PARTIAL** overall status. Passing CI validates
the bounded implementation and repository-controlled environment; it does not
close the Finance posting contract, distributed transaction limitation, or
dedicated live HR browser coverage.

The code contains persistence and API surfaces for organization, employee
lifecycle, attendance, leave, payroll, recruitment, performance, training,
compliance, employee self-service, and workforce reporting. Implemented behavior
and validation depth vary by capability; the broader architecture remains a
target, not a completion claim.

**Workflow scope:** current HR source exposes submission and decision handling
for `HR_*` workflow document types. ADR-0043 now authorizes the bounded HR
integration profiles; HR remains authoritative for HR persistence and lifecycle
effects, while the canonical engine owns workflow instances/tasks/decisions.
Payroll and attendance-regularization approval routes submit through the
canonical engine and apply outcomes through the registered HR callback.
Unused service-level methods that could directly approve those records have
been removed.
HR workflow submissions now require an explicit branch context, reuse an
existing running instance on retries, and allocate a distinct operation key
when a corrected document is resubmitted. The PostgreSQL workflow repository
creates instances with conflict-safe operation-key handling and rejects reuse
of a key for a different branch, document, version, or definition. A regression
test covers concurrent duplicate creation and HR retry/correction behavior.
The Flutter HR screen now listens to `HrService` changes so asynchronously
loaded records render without a manual refresh; a widget test covers initial
load rendering.
Repeated or concurrent HR workflow callbacks now lock the target record,
return an already-final matching decision without repeating business side
effects, and reject conflicting final decisions. Leave approval additionally
locks the leave request and balance before consuming leave, so a replay cannot
write another usage transaction. Attendance-regularization approval locks its
regularization row before applying the attendance side effect. The PostgreSQL regression test now covers leave-balance replay and concurrent
payroll-run callback replay. Focused replay tests for recruitment, attendance
correction, employee requests, reimbursements, and loans remain a validation
follow-up. The full
integration suite passed in Backend CI run
[46592501769](https://github.com/Sachin-Salgar/ERP/actions/runs/46592501769)
on commit `d48c8593f7b1c6d06498ea2b273d95594790bc7b`.

Payroll calculation is deterministic from configured salary, attendance, adjustment, loan and reimbursement inputs. Statutory behavior remains configuration-driven; no universal tax, PF, ESI, professional-tax, banking or payment-provider assumptions are embedded.

Financial posting remains an integration boundary: HR owns payroll calculation and payroll records, while Finance owns accounting persistence and posting semantics.

The frontend exposes HR employee, organization, attendance, leave, payroll,
recruitment, performance, training, compliance, ESS and reporting workspaces.
These are UI entry points, not proof of complete workflows. Backend
authorization remains the security boundary.


## ERP Access and Identity Boundary (Current Implementation)

HR employee records and ERP access are intentionally separate concerns.

An Employee may exist without an ERP login. When authorized access is granted, HR uses the canonical platform identity/access boundary:

Employee
→ Identity
→ Tenant Membership
→ ERP User
→ Roles / Branch Access / Permissions

Employee creation does not automatically create an ERP user.

The HR access lifecycle is exposed through tenant administration and HR-aware access history. Supported operations include provisioning access, suspension, revocation, restoration, branch access assignment/revocation, and invitation/password lifecycle through the existing account-security mechanism.

ERP users who are not HR employees remain valid platform users. Tenant administration is the canonical non-HR entry point for such users; HR must not become a universal user-provisioning system.

## HR Foundation Hardening Progress Record (Branch: `feat/hr-foundation-hardening`)

| Task | Status | Evidence & Notes |
|---|---|---|
| Task 1: HR Authorization & Branch-Scope Audit | **COMPLETE** | Created [`hr-scope.ts`](../../src/application/services/hr-scope.ts) and migrations `0027_hr_branch_scope_hardening.sql` & `0028_hr_tenant_foreign_key_hardening.sql`. Reconciled all 91 HR tables + `analytics` in the Resource-to-Scope Matrix. Enforced fail-closed `branchId` context, composite `(fk, tenant_id)` database FKs across candidate/requisition/employee/payroll/application tables, full parent FK branch/tenant validation (`candidate_id`, etc.), `accessHistory` read-only guard, atomic `grant-access` (`UnitOfWork` transaction + `ACTIVE`/`PROBATION` pre-check before registration), `onboardingFromOffer` branch assignment, and branch-scoped workflow callbacks. Unit (`tests/unit/hr-service-security.test.ts`: 11 tests) and PostgreSQL 18 integration (`tests/integration/hr-authorization-proof.test.ts`) passed in Backend CI [46657355090](https://github.com/Sachin-Salgar/ERP/actions/runs/46657355090) (`8524368`). |
| Task 2: Workflow Replay Regression Suite | **COMPLETE** | Added `tests/integration/hr-workflow-replay.test.ts` covering `HR_RECRUITMENT_REQUISITION`, `HR_ATTENDANCE_CORRECTION`, `HR_EMPLOYEE_REQUEST`, `HR_PAYROLL_REIMBURSEMENT`, and `HR_PAYROLL_LOAN`. Fixed `PostgresWorkflowRepository.decide` replay (`result_json`), `hr_payroll_loans` default `'PENDING'` status, `HR_ATTENDANCE_CORRECTION` attendance upsert on `hr_attendance_corrections`, and `approved_by`/`approved_at`/`resolved_at` metadata. Guarantees: row locking `FOR UPDATE`, idempotent replay on matching final status, rejection of conflicting final decisions, no duplicate side effects on attendance/payroll. Remaining architectural limitation: HR submission and Workflow instance creation are not wrapped in a single cross-service `UnitOfWork` transaction. Passed in Backend CI [46645487196](https://github.com/Sachin-Salgar/ERP/actions/runs/46645487196) (`d129325`). |
| Task 3: HR Domain Business Validation Rules | **COMPLETE** | Implemented [`hr-validation.ts`](../../src/application/services/hr-validation.ts), DB-backed domain guards in `HrService`, and employee/offer lifecycle endpoints in `routes/hr.ts` (`/status`, `/transfer`, `/rejoin`, `/job-offers/:id/reject`), plus aligned `hr_employment_history` columns in `0027` and `onboardingFromOffer`. Unit (`tests/unit/hr-domain-validation.test.ts`: 4 tests) and PostgreSQL 18 integration (`tests/integration/hr-domain-lifecycle.test.ts`) passed in Backend CI [46645487196](https://github.com/Sachin-Salgar/ERP/actions/runs/46645487196) (`d129325`). |
| Phase 2: Actual HR User Workflows (Stages A–F) | **COMPLETE (bounded PR #63 workflows)** | Added optional `employeeId` and `payrollRunId` list filters in [`hr-service.ts`](../../src/application/services/hr-service.ts) and [`hr.ts`](../../src/presentation/http/routes/hr.ts), and built modular Flutter domain workspaces (`employee_detail_screen.dart`, `hr_employees_org_view.dart`, `hr_attendance_view.dart`, `hr_leave_ess_view.dart`, `hr_recruitment_view.dart`, `hr_payroll_view.dart`, `hr_talent_compliance_view.dart`, `hr_widgets.dart`, `hr_service.dart`, `hr_screen.dart`) and domain routes (`/hr/employees/details`, `/hr/attendance`, `/hr/leave`, `/hr/recruitment`, `/hr/payroll`, `/hr/talent-compliance`). Passed `dart format`, `flutter analyze`, Flutter Web release build, and 95 Flutter tests in Frontend CI [46645487377](https://github.com/Sachin-Salgar/ERP/actions/runs/46645487377), Backend CI [46645487196](https://github.com/Sachin-Salgar/ERP/actions/runs/46645487196), and AI Workflow Validation [46645487193](https://github.com/Sachin-Salgar/ERP/actions/runs/46645487193) (`d129325`). Finance GL consumer and dedicated live HR Playwright E2E scenarios remain outside this milestone. |

## Current HR Code-to-Implementation Map

| HR capability | Existing code surface (verification depth varies) | Primary implementation |
|---|---|---|
| Employee Master | Employee CRUD/lifecycle, employment history, skills, documents | hr-service + HR repositories/routes |
| Organization | Business units, divisions, departments, sections, teams, positions | hr-service + organization persistence |
| ERP Access | Explicit employee-to-identity/user linking and lifecycle | identity-provisioning-service + tenant-administration routes |
| Recruitment | Requisitions, openings, candidates/applications, interviews, offers, accepted-offer onboarding | hr-service |
| Attendance | Punches, evaluation, correction, import, finalization, shifts/holidays | hr-service |
| Leave | Types, policies, balances, requests, approval/cancellation, calendar/policy processing | hr-service |
| Payroll | Salary structures, periods/runs, calculation, validation, close, reversal, payslips, adjustments, loans/reimbursements | hr-service |
| Statutory | Versioned configuration and configuration-driven calculation | hr-service + HR migrations |
| ESS | Current employee-scoped ESS operations and approved requests | hr-service + HR routes |
| Performance | Performance cycles/goals/assessments | hr-service |
| Learning/Training | Training and learning records/certification | hr-service |
| Compliance/Employee Relations | Compliance tasks and ER records | hr-service |
| Reporting | Workforce/HR summary reporting | hr-service/reporting routes |
| Workflow | Bounded HR document profiles are authorized by ADR-0043 and registered through HR application-service callbacks; broader HR workflow behavior remains partial | workflow-service + HR integration |

### Evidence requirements

A capability is considered fully documented only when its owning specification explains its business purpose, lifecycle, validation/invariants, authorization, persistence ownership, API/application contract, workflow behavior where applicable, audit/transaction semantics, frontend entry point, tests, and known limitations.

Architecture-only or future HR capabilities must be labelled as such and must not be described as available functionality.
