# HR Module Implementation Status

**Current status: PARTIAL.** Bounded HR database, backend service/API, and
Flutter workspace implementations exist in the modular monolith, but the
architecture-wide HR target is not verified as complete.

Current evidence includes migrations `0015_hr_module.sql` through
`0020_hr_identity_access_invariants.sql`, `HrService`, tenant-authenticated HR
routes, a Flutter HR workspace, focused HR service-security unit tests, and
PostgreSQL integration and Browser E2E coverage. Backend CI
[run 46805812106](https://github.com/Sachin-Salgar/ERP/actions/runs/46805812106)
passed PostgreSQL 18 integration (31 files/45 tests) and all configured
Browser E2E steps, including HR payroll, business, leave, recruitment, and
employee-lifecycle workflows. This evidence does not establish completion or
end-to-end acceptance of every architecture-listed HR capability.

## Functional specification expansion — 2026-12-02

The HR architecture now includes a detailed functional specification in
[Section 20](./08-hr-module-architecture.md#20-detailed-functional-specification).
It expands the target capability map into feature-level operations, actors,
process flows, business rules, validation, integration boundaries and
acceptance expectations across the HR domains.

This Section 20 expansion is a documentation/specification change only; it
does not implement the remaining features. The subsequent Section 21 decision
register records the business-policy decisions approved during discovery.
Neither section changes the implementation evidence recorded below. **Overall
HR status remains PARTIAL.** Existing verified slices and known blockers in
this document remain authoritative for implementation status.
The current product scope is one tenant/business/legal employer with multiple
branches; multiple employing legal entities within one tenant are deferred.

## HR business-rule decisions — 2026-12-02

Section 21 of the [HR architecture](./08-hr-module-architecture.md#21-hr-business-rules-and-decision-register) records the approved business decisions for configurable approval routing, workflow administration, approver delegation/reassignment/escalation, rejection and resubmission, self-approval safeguards, timeout/fallback handling, HR data access, manager access, ESS, and employee-master data ownership.

These are approved requirements for subsequent implementation, not claims that the corresponding capabilities are complete. Existing implementation, verified acceptance evidence, and blockers below remain authoritative. Preserve existing HR functionality and data while reconciling implementation with the approved rules. **Overall HR status remains PARTIAL.**

## Consolidated HR functional policy decisions — 2026-12-02

Section 23 of the [HR architecture](./08-hr-module-architecture.md#23-consolidated-hr-functional-policy-decisions) records the completed 53-question decision set. The approved direction is tenant-configurable policy wherever a configurable option exists, with one explicit exception: employee numbers use one sequential sequence per tenant. Section 23 defines target behavior and safeguards for organization/employee master, recruitment/onboarding, attendance/shifts/overtime, leave, payroll/compensation, Indian statutory compliance, performance/training, separation, documents/notifications, reporting and administration.

This is an approved requirements baseline, not an implementation-completion claim. It supplements Sections 20–22 and does not supersede existing implementation evidence or blockers. Process-specific numeric/legal parameters and workflow profiles must be explicitly configured and validated before the relevant capability is enabled. **Overall HR status remains PARTIAL.**
## Final bounded audit — 2026-12-01

| Domain | Audit result | Evidence / remaining boundary |
|---|---|---|
| Employee master and lifecycle | Implemented and verified for bounded scope | Lifecycle guards, access eligibility, transfer/rejoin, exit, history, tenant/branch proofs |
| Organization and reporting | Partially implemented | Organization records and parent-scope validation exist; broader matrix reporting and planning remain unverified |
| Recruitment and onboarding | Partially verified | Live browser acceptance covers requisition/application creation, accepted-offer conversion, interview scheduling/evaluation, and candidate screening date/notes with candidate/application linkage; approval-required workflow acceptance remains unverified |
| Attendance and time | Implemented and verified for bounded scope | Punch, correction, regularization, finalization, import and missing-punch guards are covered; device integrations are not assumed |
| Leave | Implemented and verified for bounded scope | Policy, balance, overlap, approval replay and encashment paths are covered; broader calendar/notification acceptance is pending |
| ESS and employee requests | Partially implemented; employee-role contract unresolved | `HrService.ess` returns records for the employee linked to the caller, but the ESS endpoint shares `hr.employee_request.read` with a generic branch-scoped list and `/hr/leave` requires `hr.leave_request.read`; do not grant employee access until the intended permission boundary is decided |
| Payroll and loans | Implemented and verified for bounded calculation/review/close | Live PostgreSQL Browser E2E verifies configured salary, period/run creation, calculation, validation, persisted payslip, the no-active-policy approval path, and payroll close; statutory/jurisdictional breadth, HR-PAY-01, human approval under an active policy, and Finance consumer remain pending |
| Performance management | Partially implemented | Persistence/API/UI entry points exist; complete appraisal-cycle acceptance is not established |
| Training and development | Partially implemented | Training, enrollment and certification surfaces exist; complete development workflows are not established |
| Compliance and statutory records | Partially implemented; first-run expiry-sweep acceptance verified | The backend scans expiring employee documents and training certificates into compliance tasks; first-run task creation is verified, while task resolution/recurrence and jurisdictional/legal compliance remain incomplete |
| Reports and analytics | Implemented for bounded reports | Authorized workforce/report endpoints exist; architecture-wide analytics and planning remain partial |
| Workflow, approvals and replay | Implemented and verified for bounded profiles | ADR-0043 profiles, branch scope and replay proofs pass; HR submission and workflow creation are not one distributed transaction |
| Authorization, tenancy and branch access | Implemented and verified | `hr-scope.ts`, composite tenant FKs, fail-closed branch context, RLS and proof tests pass |
| Flutter UI and integration | Implemented bounded workspace | Real service-backed screens/routes and widget coverage exist; live PostgreSQL browser slices cover employee/attendance, leave, recruitment/onboarding, employee lifecycle, payroll calculation/review, interview scheduling/evaluation, and candidate screening; ESS authorization and broader domain acceptance remain pending |

This audit deliberately retains **PARTIAL** overall status. Passing CI validates
the bounded implementation and repository-controlled environment; it does not
close the Finance posting contract, distributed transaction limitation, or
remaining payroll policy/statutory scope, ESS authorization, approval-required
recruitment, and talent/compliance browser acceptance.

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

## HR Completion Audit and Milestones — 2026-12-01

The audit below checks the post-PR-63 implementation and current governing
documents. Existing service/API/UI surfaces are not treated as proof of
end-to-end workflow completion.

| Finding | Priority / state | Evidence and current behavior | Impact, dependency, and acceptance |
|---|---|---|---|
| HR-WF-01 — HR/Workflow consistency | P1 — blocked at architecture decision | [`HrService.submitForApproval`](../../src/application/services/hr-service.ts) updates HR records through separate `withTenantContext` calls around [`WorkflowService.onDocumentSubmitted`](../../src/application/services/workflow-service.ts). Retries reconcile an existing running instance, but there is no shared durable recovery transaction for every partial-failure state. | A failure may leave workflow and HR state temporarily divergent. ADR-0043 requires a common transaction boundary where atomicity is required, while this HR specification records that a future cross-boundary transaction/outbox requires an approved decision. Resolve the consistency contract/governance boundary first; then add failure injection, recovery/reconciliation, and replay tests. No distributed atomicity is claimed. |
| HR-FIN-01 — Payroll-to-Finance contract | P1 — blocked by authoritative contract | [`HrService.postPayrollToFinance`](../../src/application/services/hr-service.ts) stages a `PENDING` row in HR-owned `hr_finance_postings`. The current [`FinancePostingPort`](../../src/domain/contracts/finance.ts) and [`PostgresFinanceRepository`](../../src/infrastructure/database/repositories/postgres-finance-repository.ts) expose the bounded Sales Invoice/Credit Note posting contract, not payroll posting. | Do not write Finance tables or invent payroll journal/account rules. Finance must publish a payroll posting/rejection/retry/reconciliation contract before implementation. Acceptance requires approved amount/batch/period references, idempotency, balanced accounting validation, authorization, and auditable reconciliation. |
| HR-PAY-01 — Active employee without effective salary | P1 — business rule unresolved | [`HrService.calculatePayroll`](../../src/application/services/hr-service.ts) left-joins effective salary assignments, substitutes zero when none exists, then creates a payslip for every active tenant employee. | The architecture does not establish whether employees without an effective salary should be excluded, block a run, or receive a zero-valued payslip. Do not change behavior by inference. Obtain the product owner's rule and add a focused PostgreSQL test. HR-E2E-06 isolates an employee with a configured salary and does not claim to verify this policy. |
| HR-ESS-01 — Employee self-service permission boundary | P1 — authorization contract unresolved | [`HrService.ess`](../../src/application/services/hr-service.ts) requires `hr.employee_request.read` and filters by the caller's linked `user_id`. The generic `employeeRequests` resource uses the same permission but [`buildHrScopePredicate`](../../src/application/services/hr-scope.ts) limits it to the caller's branch, not the linked employee. In the frontend, `/hr/leave` is statically gated by `hr.leave_request.read`, although [`HrScreen`](../../frontend/lib/modules/hr/hr_screen.dart) allows `hr.employee_request.read` to view its Leave & ESS section. | The current permission does not distinguish an ESS employee from a branch-level HR reader, and the route gate is inconsistent with the workspace gate. Do not grant the shared permission to employee users or expose an ESS route until the authorized employee-vs-HR access contract and intended generic-list scope are decided. Then add direct-API and browser authorization proofs. |
| HR-E2E-01 — Live HR business acceptance | P1 — first slice verified; additional flows remain | New `frontend/integration_test/hr_business_workflows_e2e_test.dart` exercises live employee creation/detail, branch assignment, attendance punches, an invalid check-out, and a limited user's UI/API denial against the PostgreSQL-backed CI API. The test exposed and led to correction of HR's nested API error extraction so business-rule messages are shown instead of a serialized error object. | Backend CI [run 46688586346](https://github.com/Sachin-Salgar/ERP/actions/runs/46688586346) passed on `284b98acf78b273b9b16cde23dee5693db052c15`, including PostgreSQL integration and Browser E2E. Existing PostgreSQL [`hr-authorization-proof.test.ts`](../../tests/integration/hr-authorization-proof.test.ts) remains the evidence for cross-tenant and cross-branch rejection; this browser test does not claim to prove those scenarios by itself. HR-E2E-02 and HR-E2E-03 now add live leave and bounded recruitment acceptance; approval-required workflows, payroll, ESS, and broader talent/compliance flows remain follow-up slices. |
| HR-E2E-04 — Employee lifecycle acceptance | P1 — verified | Live Flutter Browser E2E creates same-branch departments and an employee, transfers the employee and verifies history, rejects an exit date before joining without status change, then verifies resignation/rejoin and retained branch/department scope. | Backend CI [run 46710643105](https://github.com/Sachin-Salgar/ERP/actions/runs/46710643105) passed on `c7942cf148786c7473972c6cb98ef399853e0fc3`, including PostgreSQL integration and the lifecycle Browser E2E step. This is a bounded lifecycle slice, not complete HR acceptance. |
| HR-E2E-05 — Accepted-offer onboarding | P1 — verified | Live Browser E2E follows an approved-requisition application through offer creation/acceptance and candidate conversion; it checks branch-scoped employee creation, `HIRED` application, `OPEN` onboarding record, `JOIN` history, pre-acceptance rejection, and duplicate-conversion rejection. | Backend CI [run 46717542579](https://github.com/Sachin-Salgar/ERP/actions/runs/46717542579) passed on `55013bbad3664ea0b61e484045b57d6be1cfe130`, including PostgreSQL integration and the extended recruitment Browser E2E. This bounded test does not verify approval-required recruitment workflows, screening, or interviews. |
| HR-E2E-06 — Payroll calculation and review | P1 — verified | `frontend/integration_test/hr_payroll_workflow_e2e_test.dart` creates an employee and configured salary, period, and run through the Flutter UI; it calculates/validates and verifies persisted totals and the linked payslip. | Backend CI [run 46725254805](https://github.com/Sachin-Salgar/ERP/actions/runs/46725254805) passed on `0601eaebfe5170d3dce62aa2056d04ee7ccf795c`, including PostgreSQL integration and the payroll Browser E2E. No migration; no statutory calculation, close, Finance posting, or HR-PAY-01 policy claim. |
| HR-E2E-07 — Interview scheduling and evaluation | P1 — verified | Live Flutter Browser E2E schedules an interview linked to an application, records an evaluation, verifies persisted linkage and reload, and confirms malformed numeric score input is rejected without creating a record. No score scale or approval decision is inferred. | Backend CI [run 46730502499](https://github.com/Sachin-Salgar/ERP/actions/runs/46730502499) passed on `96741f3331bd76411526e32931030b7cfd25052d`, including PostgreSQL integration and Browser E2E. No migration. |
| HR-E2E-08 — Candidate screening record | P1 — verified bounded slice | The recruitment UI records and reloads screening date and notes against an existing candidate/application; the live test rejects an application paired with a different candidate. | Backend CI [run 46745523034](https://github.com/Sachin-Salgar/ERP/actions/runs/46745523034) passed on `c2adb3c09208283b2e83b13f7d7366e06e5623de`, including PostgreSQL integration and recruitment Browser E2E. Existing `PENDING` default retained; no score, outcome, status transition, or migration added. Approval-required recruitment remains unverified. |
| HR-E2E-09 — Approval-required recruitment acceptance | P1 — BLOCKED by missing recruitment approval-policy/task-UX contract | ADR-0043 authorizes `HR_RECRUITMENT_REQUISITION` and configurable required approvals, but does not define a recruitment-specific policy or document lifecycle rules. The deterministic browser fixture has no active required-approval definition and reaches `APPROVED`; the Flutter HR workspace has no approver task discovery/decision UI, and Workflow instance detail does not return task assignments. | Do not invent a recruitment policy, reviewer UX, or task API. Obtain an authoritative approval profile and task-discovery/approver interaction contract, then add a deterministic active profile and live requester/reviewer acceptance with negative authorization and branch-scope cases. |
| HR-E2E-10 — Payroll close lifecycle | P1 — verified bounded slice | The PostgreSQL-backed Flutter Browser E2E exercises calculation, validation and payslip review, rejects premature close without changing the `CALCULATED` run, submits through the existing no-active-policy path, then verifies `APPROVED -> CLOSED`, finalized payslip, and closed period. The Submit Approval action is permission-gated by `hr.payroll_run.update`. | Local `dart format`, Flutter analysis, all 97 Flutter tests, Flutter Web release build, seed-script syntax/ESLint, and `git diff --check` passed. Backend CI [run 46771630202](https://github.com/Sachin-Salgar/ERP/actions/runs/46771630202) passed on `6e92c10c299bfb0d0374ccd648716d68c1f71a40`, including PostgreSQL integration and Browser E2E. No migration; no claim of human approval under an active policy, HR-PAY-01 resolution, statutory breadth, or Finance posting. |
| HR-E2E-11 — Compliance expiry sweep | P1 — verified bounded slice | The live Flutter test creates an employee and expiring document through the authenticated HR API, runs the 30-day sweep in the Talent & Compliance workspace, and verifies the persisted `DOCUMENT_EXPIRY` task and its due date. A limited user receives HTTP 403 from the direct sweep API. | Backend CI [run 46775132004](https://github.com/Sachin-Salgar/ERP/actions/runs/46775132004) passed on `4cfe8695a231b310e0c0d810da457141c4e652e4`, including PostgreSQL integration and Browser E2E. The separate scope proof is tracked as HR-SEC-05. This slice does not establish task-resolution policy, duplicate-sweep semantics, or statutory/legal compliance. No migration. |
| HR-BIZ-01 — Remaining business workflows audit | P2 — audit complete; policy-bound workflow gaps remain | Performance surfaces provide cycles/goals but not verified self/manager/peer assessment lifecycle; training has programs/enrollment/completion but no batch-creation UI or authoritative assessment pass/certificate issuance rules; compliance has first-run expiry-task generation but no verified task-resolution or recurrence lifecycle; ESS employee-vs-HR authorization remains unresolved; approval-required recruitment remains blocked by HR-E2E-09. | Prioritize independently verifiable slices only where authoritative behavior exists. HR-E2E-11 verifies first-run task creation; recurrence and resolution remain open. Do not infer assessment thresholds, appraisal transitions, certificate rules, ESS permissions, or recruitment approval policy. |
| HR-PERF-01 — Appraisal assessment lifecycle | P1 — blocked by missing appraisal policy | `hr_talent_compliance_view.dart` creates cycles/goals; `HrService` exposes generic records, but no verified self/manager/peer assessment lifecycle, review transition, or development-plan flow exists. The architecture lists these capabilities but does not define reviewer assignment, rating scale, or lifecycle rules. | Obtain the appraisal policy and authorization contract before implementing transitions or review UX. Acceptance requires a configured cycle through authorized self/manager assessment, historical persistence, and negative reviewer/employee-scope tests. |
| HR-TRAIN-01 — Training completion and certification rules | P1 — blocked by missing assessment policy | Training programs/enrollments and a completion action exist; the UI has no training-batch creation workflow. `HrService.completeTraining` marks completion and hard-codes `passed = score >= 50`; no authoritative pass threshold, score bounds, or certificate issuance rule was found. | Do not treat the hard-coded threshold as approved policy. Obtain per-program assessment/certification rules; then test batch creation, enrollment, completion, assessment outcome, certificate issuance/expiry, and unauthorized cross-branch references. |
| HR-COMP-01 — Expiry sweep replay semantics | P2 — behavior decision required | `HrService.complianceSweep` inserts document/training-expiry tasks on every sweep, and `hr_compliance_tasks` has no source-identity uniqueness constraint. Repeating the operation can create duplicates. The architecture requires expiry tracking but does not state whether completed tasks should be recreated or reopened. | Define source identity and completed-task recurrence before deduplication changes. Acceptance should cover repeated/concurrent sweeps and the chosen behavior for open and completed tasks. HR-E2E-11 verifies only first-run task creation. |
| HR-SEC-01 — Authorization and data integrity | Verified bounded controls; continue regression validation | `hr-scope.ts`, `hr-validation.ts`, migrations `0027`/`0028`, `hr-authorization-proof.test.ts`, and `hr-workflow-replay.test.ts` cover resource scopes, parent ownership, tenant/branch isolation, lifecycle guards, and replay behavior. The compliance-sweep-specific proof is verified under HR-SEC-05. | Preserve backend authorization and current tenant/branch rules. Browser RBAC denial is included in HR-E2E-01 and HR-E2E-11; database proofs remain mandatory for branch and tenant isolation. HR-ESS-01 records an unresolved employee-vs-HR permission boundary; do not infer a role contract. |
| HR-SEC-02 — Workflow requester self-approval | P1 — verified; module entitlement API regression verified | Approved ADR-0043 requires requester self-approval prevention. `PostgresWorkflowRepository.decide` rejects `APPROVE` when the actor is the recorded requester or the requester identity is absent. `hr-workflow-replay.test.ts` verifies self-approval denial, unchanged task/instance state, distinct-reviewer correction/approval, replay, and starts with Workflow absent; an authorized tenant admin enables it, verifies access, disables it, verifies HTTP 403, and reenables it. Module writes use the dedicated executor under the authenticated tenant RLS context. | Backend CI [run 46805812106](https://github.com/Sachin-Salgar/ERP/actions/runs/46805812106) passed PostgreSQL integration (31 files/45 tests) and all Browser E2E steps on `a599e78b844f9d3edfae77d05e72e8da4156327a`. Workflow remains opt-in by default. |
| HR-SEC-03 — Workflow read authorization | P1 — verified | Workflow definition reads now require `workflow.definition.read`; workflow instance list/detail reads require `workflow.task.read`, rather than the unrelated `purchase.order.read`. The PostgreSQL-backed HR replay test exercises all three routes using a role with the Workflow permissions and without Procurement read permission. | Local typecheck, targeted ESLint, all 248 backend unit tests, backend build, and `git diff --check` passed. Backend CI [run 46762461501](https://github.com/Sachin-Salgar/ERP/actions/runs/46762461501) passed on `87f21556e39425617e0e1a1cb6c0fdf395533ded`, including PostgreSQL integration, Browser E2E, quality/typecheck/unit/build/Docker, and dependency audits. No migration. |
| HR-SEC-04 — Payroll approval action visibility | P1 — verified | The Flutter Payroll Runs workspace shows Submit Approval only when the actor has `hr.payroll_run.update`; backend authorization remains authoritative. | Widget test `hides payroll approval submission without update permission` passes. The live payroll Browser E2E verifies the authorized action through PostgreSQL-backed APIs in Backend CI [run 46771630202](https://github.com/Sachin-Salgar/ERP/actions/runs/46771630202). |
| HR-SEC-05 — Compliance sweep tenant and branch scope | P1 — verified | `hr-authorization-proof.test.ts` creates expiring documents for a second branch in tenant A and for tenant B, then verifies each branch/tenant sweep creates and lists only its own task; an unauthorized branch context is denied. | Backend CI [run 46777892002](https://github.com/Sachin-Salgar/ERP/actions/runs/46777892002) passed on `118718f1fc701f48569bec7189ce411f5f823b87`, including PostgreSQL integration and Browser E2E. Local integration execution was unavailable because `TEST_DATABASE_URL` is not configured; no test database was created locally. No migration or product behavior change. |
| HR-SEC-06 — Workflow default module entitlement | P1 — policy and implementation verified | The selected default enables only catalog modules marked `is_core=true`; non-core modules require explicit tenant-level enablement. No subscription-plan mapping is inferred. `PostgresPlatformRepository.bootstrapTenant`, the tenant-insert trigger, and the custom-tenant seed path now apply this policy. HR remains default-enabled because its catalog row is core; Workflow remains optional. Migration `0030_core_only_tenant_module_defaults` affects future tenants only; existing grants are unchanged. ADR-0010 authoritatively defines these rules and treats `is_core` reclassification as an entitlement-policy change. The authorized module API uses the dedicated executor while PostgreSQL RLS retains the authenticated tenant scope. | `permission-inventory.test.ts` verifies fresh-tenant defaults and disabled Workflow; `custom-tenant-seed.test.ts` verifies existing optional grants are preserved; `module-access-service.test.ts` verifies core modules cannot be disabled; `hr-workflow-replay.test.ts` verifies explicit enablement, disable, and re-enable. Local typecheck, lint, 249 unit tests, build, and migration-recovery verification passed. Backend CI [run 46805812106](https://github.com/Sachin-Salgar/ERP/actions/runs/46805812106) passed PostgreSQL integration (31 files/45 tests) on `a599e78b844f9d3edfae77d05e72e8da4156327a`. |
| HR-SEC-07 — Workflow permission grouping | P2 — corrected and database-verified | Authorization derives the module gate from the `workflow.*` permission prefix, but permission-management views group by stored `module_code`. The catalog marks Workflow as a separate non-core module; its five tenant permissions were seeded as `core`. The seed now uses `workflow`; migration `0029_workflow_permission_module_group` corrects existing rows. | `permission-inventory.test.ts` asserts all five Workflow permissions group under the non-core Workflow module; `hr-workflow-replay.test.ts` verifies deny/allow behavior when the module is disabled/enabled. Backend CI [run 46805812106](https://github.com/Sachin-Salgar/ERP/actions/runs/46805812106) passed PostgreSQL integration (31 files/45 tests) on `a599e78b844f9d3edfae77d05e72e8da4156327a`. |
| HR-E2E-12 — Repeatable HR Browser E2E data | P2 — implemented and Browser E2E verified | HR browser tests reused fixed natural keys, asserted whole resource tables were empty, and inspected global list cardinality/history. They execute sequentially against a persistent seeded tenant, so reruns could conflict with earlier data or fail on unrelated rows. | Tests now use run-specific natural keys, target UI actions to test-owned requisition/interview/offer/payroll records, and scope negative/persistence assertions to records created by the current test. Existing PostgreSQL persistence assertions and CI sequence are retained; the shared tenant fixture remains by design. Flutter formatting and analysis, backend typecheck/lint/unit/build, E2E seed syntax, migration-recovery verification, and diff checks passed locally. Backend CI [run 46805812106](https://github.com/Sachin-Salgar/ERP/actions/runs/46805812106) passed PostgreSQL integration and all Browser E2E steps, including payroll, business, leave, recruitment, and employee-lifecycle tests, on `a599e78b844f9d3edfae77d05e72e8da4156327a`. |

### Milestone HR-E2E-01 acceptance record

- **Scope:** employee creation and detail, current-branch assignment visibility,
  attendance check-in/check-out, rejection of a check-out before check-in, and
  limited-user denial at both route and API boundaries.
- **Determinism and cleanup:** fixed test employee and dates run in the
  disposable PostgreSQL service created for the Backend CI browser job; the
  service/database lifecycle provides isolation and cleanup.
- **Local evidence:** `npm run quality`, backend typecheck, 248 unit tests,
  `dart format`, Flutter analysis, 95 Flutter tests, targeted
  `flutter test test/hr_service_test.dart` (2 tests), and Flutter Web release
  build passed. Local PostgreSQL/Browser E2E could not be run because
  `TEST_DATABASE_URL` and `INTEGRATION_ADMIN_DATABASE_URL` are not configured.
- **CI evidence:** Backend CI
  [run 46688586346](https://github.com/Sachin-Salgar/ERP/actions/runs/46688586346)
  passed on `284b98acf78b273b9b16cde23dee5693db052c15`; quality/typecheck/unit
  tests/build/Docker, PostgreSQL integration, and Browser E2E jobs all passed.
  The browser job ran the existing admin and limited-user tests, navigation
  matrix, and this HR workflow test.
- **Out of scope:** cross-tenant/branch proof is covered by the existing
  PostgreSQL authorization suite, not this browser scenario. Leave approval,
  recruitment screening/interviews/offers/onboarding, approval-required
  workflows, payroll, ESS, and broader talent/compliance browser workflows
  remain pending.

### Milestone HR-E2E-02 — Leave request and balance (verified)

- **Scope:** use the real HR UI and PostgreSQL-backed CI API to create an
  employee, configure a leave type, initialize the employee's annual balance,
  submit one leave request, and verify persisted request/balance visibility.
- **Determinism:** the isolated CI database uses fixed employee, leave-type,
  joining-date, balance-year, and request-date values; the job lifecycle cleans
  up the database.
- **Acceptance:** reject an overlapping request through the UI with the
  server's business-rule message and verify by reloading the API-backed list
  that only one request exists.
- **Boundary:** approval/rejection browser behavior is not included until a
  deterministic, authoritative workflow fixture is established. Existing
  PostgreSQL workflow integration tests remain the approval callback and
  idempotency evidence; no distributed atomicity is claimed.
- **Local evidence:** Flutter analysis and all 96 Flutter unit/widget tests
  passed. The live PostgreSQL browser test is unavailable locally because the
  supported integration database environment is not configured.
- **CI evidence:** Backend CI
  [run 46698757047](https://github.com/Sachin-Salgar/ERP/actions/runs/46698757047)
  passed on `773557518dbb4e5ef1038fc1ff3183ec6d56b410`, including PostgreSQL
  integration and the HR leave Browser E2E step.
- **Migration impact:** none.

### Milestone HR-E2E-03 — Recruitment requisition and application (verified)

- **Scope:** the live Flutter UI creates/submits a requisition, creates a job
  opening, creates a candidate, and submits an application against the approved
  requisition.
- **Negative cases:** a job opening and application against a draft requisition
  are rejected with backend business-rule messages; a duplicate active
  application is rejected and an API reload confirms only the original row
  persists.
- **Workflow boundary:** the CI fixture submitted the requisition to `APPROVED`.
  This does not exercise an approval-required human task or establish behavior
  for other branch workflow configurations.
- **Determinism and cleanup:** fixed test identifiers run in the disposable
  PostgreSQL Browser E2E database. Candidate/requisition IDs are obtained from
  actual API-backed UI records.
- **Local evidence:** targeted Flutter analysis and format check, backend
  quality/lint, typecheck, 248 unit tests, backend build, seed syntax check, AI
  workflow validation, and diff check passed. Local live browser execution is
  unavailable because the supported integration database environment is not
  configured.
- **CI evidence:** Backend CI
  [run 46705001959](https://github.com/Sachin-Salgar/ERP/actions/runs/46705001959)
  passed on `c99cf2e94b7f43cad8a9d4d5f7d29efe9b4d0b25`; PostgreSQL integration
  and the recruitment Browser E2E step passed.
- **Migration impact:** none.
