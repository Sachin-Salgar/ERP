# HR Module Scope and Implementation Audit

**Audit date:** 2026-12-04
**Repository state audited:** `feat/hr-completion`, `d1c508b6c6cbaebb5ce3c67360e0a92d7deeadcc`
**Status:** Dated, non-authoritative audit snapshot
**Conclusion:** HR remains partially implemented; the exact-HEAD Backend CI run has a failing recruitment Browser E2E step.

> This report records an audit of implementation evidence at the commit above. It does not amend, replace, or add requirements to the authoritative [HR Module Architecture and Implementation Specification](./08-hr-module-architecture.md), approved ADRs, or [Implementation Roadmap](../00-overview/03-implementation-roadmap.md). Revalidate its implementation findings against current source and CI before acting on them.

## 1. Repository state and audit limits

- **Branch:** `feat/hr-completion`
- **HEAD and upstream:** `d1c508b6c6cbaebb5ce3c67360e0a92d7deeadcc`
- **Worktree at audit time:** only `M frontend/.flutter-plugins-dependencies`
- **Preserved file SHA-256:** `DD26C4043575C900349488BFE35350553E2F2989E678AE41E15E87646B27302F`
- The audit made no source, schema, test, or configuration changes; this file is the requested audit record. No local tests, database commands, migrations, Docker, or integration tests were run. No commit or push was made.

### CI evidence at the audited HEAD

**Not everything was green.** Backend CI [run 47249584882](https://github.com/Sachin-Salgar/ERP/actions/runs/47249584882) failed its HR recruitment Browser E2E: the test did not observe the expected finite-score validation message. The employee-lifecycle Browser E2E step was skipped afterward. The run’s quality, typecheck, unit/build/container, dependency-audit, and PostgreSQL integration jobs passed. No Frontend CI run was found for this exact HEAD; the recorded successful Frontend CI was on an earlier commit. No tests were run locally for this audit.

## 2. Authority and scope reviewed

The primary HR authority is [08-hr-module-architecture.md](./08-hr-module-architecture.md), including Section 20’s **102 requirement IDs**, Sections 21 and 23’s approved policy decisions, and Section 24’s implementation baseline and execution order. [08-hr-implementation-status.md](./08-hr-implementation-status.md) is a pointer to that authority, not a separate ledger. The [implementation roadmap](../00-overview/03-implementation-roadmap.md) puts **HR-ESS-01** next.

The audit also considered the documentation README and governance, relevant backend/frontend and database safety standards, and applicable ADRs, including [ADR-0041](../10-adr/0041-branch-working-context-and-authorization.md), [ADR-0042](../10-adr/0042-unified-login-and-membership-based-context-selection.md), [ADR-0043](../10-adr/0043-workflow-bpm-engine.md), and [ADR-0044](../10-adr/0044-hr-payslip-release-workflow.md).

A search for HR-related terms found 36 current documentation files. Besides the primary HR documents, relevant module and cross-cutting references include [business modules architecture](./01-business-modules-architecture.md), [Finance architecture](./07-finance-module-architecture.md), [Workflow architecture](./14-workflow-bpm-module-architecture.md), [BI analytics architecture](./13-bi-analytics-module-architecture.md), [module implementation catalog](./15-module-implementation-catalog.md), [Manufacturing architecture](./06-manufacturing-module-architecture.md), [Asset Maintenance architecture](./12-asset-maintenance-module-architecture.md), and the [business-modules README](./README.md).

Other HR-term matches reviewed as cross-cutting references were:

- Frontend: [modular frontend architecture](../05-frontend/03-modular-frontend-architecture.md), [frontend project structure](../05-frontend/04-project-structure.md), [routing strategy](../05-frontend/08-routing-strategy.md), [dashboard architecture](../05-frontend/16-dashboard-architecture.md), [reporting framework](../05-frontend/17-reporting-framework.md), and [notification system](../05-frontend/19-notification-system.md).
- Platform: [platform service architecture](../09-platform-services/01-platform-service-architecture.md), [AI platform architecture](../09-platform-services/03-ai-platform-architecture.md), [enterprise configuration framework](../09-platform-services/04-enterprise-configuration-framework.md), [localization and internationalization](../09-platform-services/05-localization-internationalization.md), and [platform-services README](../09-platform-services/README.md).
- Backend: [modular monolith](../04-backend/03-modular-monolith.md), [domain-driven design](../04-backend/04-domain-driven-design.md), [testing and database safety standard](../04-backend/24-testing-and-database-safety-standard.md), and [configuration reference](../04-backend/configuration-reference.md).
- ADR, vision, architecture and data: [ADR-0010](../10-adr/0010-organization-module-access.md), [ADR README](../10-adr/README.md), [business objectives](../01-vision/02-business-objectives.md), [scope and success](../01-vision/03-scope-and-success.md), [vision README](../01-vision/README.md), [system architecture](../02-architecture/02-system-architecture.md), [architecture README](../02-architecture/README.md), and [data ownership](../03-database/02-data-ownership.md).

### Consolidated scope

The documented HR scope spans organization and workforce planning; employee master and lifecycle; recruitment and onboarding; attendance and shifts; leave; compensation, payroll and statutory compliance; employee/manager self-service; performance and training; employee relations; separation; reporting; and HR policy administration.

The approved baseline does **not** authorize invented statutory rates, a universal training pass mark, appraisal scale, salary-proration or zero-attendance treatment, recruitment approver chain, or compliance recurrence rule. Those are governed configuration or explicitly unresolved policy inputs. Tenant remains the PostgreSQL RLS boundary; branch authorization is enforced in the application, not by treating branch as an RLS boundary.

## 3. Requirement completion matrix

**Status labels use exactly the requested classifications.** A requirement is not complete merely because its table, route, or screen exists.

Test references: [domain lifecycle](../../tests/integration/hr-domain-lifecycle.test.ts) (`dom`), [domain validation](../../tests/unit/hr-domain-validation.test.ts) (`val`), [authorization proof](../../tests/integration/hr-authorization-proof.test.ts) and [service security](../../tests/unit/hr-service-security.test.ts) (`auth`), [ESS authorization](../../tests/integration/hr-ess-authorization.test.ts) (`ess`), [Workflow transaction](../../tests/integration/hr-workflow-transaction.test.ts), [Workflow replay](../../tests/integration/hr-workflow-replay.test.ts), and [leave replay](../../tests/integration/hr-leave-workflow-idempotency.test.ts) (`wf`), [module proof](../../tests/integration/hr-module-proof.test.ts) (`module`), Flutter [screen tests](../../frontend/test/hr_screen_test.dart) and [service tests](../../frontend/test/hr_service_test.dart) (`UI`). Browser test files include [recruitment](../../frontend/integration_test/hr_recruitment_workflow_e2e_test.dart), [payroll](../../frontend/integration_test/hr_payroll_workflow_e2e_test.dart), [leave](../../frontend/integration_test/hr_leave_workflow_e2e_test.dart), [employee lifecycle](../../frontend/integration_test/hr_employee_lifecycle_e2e_test.dart), and [business workflows](../../frontend/integration_test/hr_business_workflows_e2e_test.dart) (`browser`).

### Organization and employee master — §§20.1–20.2

| ID / requirement | Source | Status | Existing implementation, gap, dependencies, security and test evidence |
|---|---|---|---|
| HR-ORG-01 — Organization hierarchy | §20.1 | PARTIALLY IMPLEMENTED | Organization records and parent checks exist in [hr-scope.ts](../../src/application/services/hr-scope.ts); configurable hierarchy, cycle rejection, effective history and full UI are missing. Tenant/branch parent ownership matters; no cycle test found (`val`, `auth`). |
| HR-ORG-02 — Positions and vacancies | §20.1 | DEFECTIVE | Position CRUD exists, but opening/application eligibility and position occupancy/headcount are not consistently connected; position hierarchy cycle checks are missing. Branch/department scope applies; no cycle/vacancy lifecycle test found (`dom`, `val`). |
| HR-ORG-03 — Grades and workforce classifications | §20.1 | PARTIALLY IMPLEMENTED | Grade/catalog records and employee grade fields exist; effective-dated category/grade policy mappings and historical enforcement are incomplete. Compensation-linked grade data is sensitive; category-specific authorization tests are incomplete (`auth`). |
| HR-ORG-04 — Branch and work-location assignment | §20.1 | DEFECTIVE | Branch-scoped employee assignment and transfer exist in [hr-service.ts](../../src/application/services/hr-service.ts), but a future-effective transfer changes the current branch immediately. Branch grants and employment history must remain aligned; add effective-date tests (`dom`, `auth`). |
| HR-ORG-05 — Reporting relationships and organization chart | §20.1 | DEFECTIVE | Manager IDs and direct-report queries exist; only self-reporting is rejected, so longer manager cycles are possible and no full org-chart workflow exists. Branch/reporting scope must be enforced; no cycle test found (`val`, `ess`). |
| HR-ORG-06 — Headcount planning | §20.1 | PARTIALLY IMPLEMENTED | Headcount-plan records exist, but period-based planning, vacancy reconciliation, budget linkage and recruiting controls are incomplete. Branch scope and tenant-owned catalogs apply; no full planning acceptance test found (`dom`). |
| HR-EMP-01 — Employee registration | §20.2 | PARTIALLY IMPLEMENTED | Employee creation and recruitment conversion exist. The approved tenant-wide sequential employee number is not implemented: generic creation expects a number and conversion uses a timestamp/UUID-derived value. Tenant uniqueness exists; add concurrent sequence tests (`dom`, `val`). |
| HR-EMP-02 — Personal and contact information | §20.2 | PARTIALLY IMPLEMENTED | Employee fields are allowlisted/masked by permissions; category-specific change-request/approval behavior and complete field history remain incomplete. PII needs least-privilege and sensitive-read audit; existing bounded checks in `auth`, `ess`. |
| HR-EMP-03 — Identity, education and experience | §20.2 | PARTIALLY IMPLEMENTED | Identity links and skills exist, but education and prior-experience records/workflows are absent; employee documents are only references, not verified evidence. PII/document categories require restricted access; no complete lifecycle tests (`dom`, `ess`). |
| HR-EMP-04 — Employment terms and category | §20.2 | PARTIALLY IMPLEMENTED | Employment type/status and some terms exist; effective-dated, category-governed contract lifecycle and policy mapping are incomplete. Employment data is branch-scoped and sensitive; category/term transition tests are missing (`dom`). |
| HR-EMP-05 — Probation and confirmation | §20.2 | PARTIALLY IMPLEMENTED | Probation/status fields exist, but no complete configured review, reminder, decision and effective-dated confirmation flow. Confirmation must not be automatic from elapsed time; tests for configured transitions are missing (`dom`). |
| HR-EMP-06 — Employee transfer | §20.2 | DEFECTIVE | Transfer/history code exists, but effective date is recorded while assignment changes immediately. Requires controlled branch/department/position update and approval policy; branch access and closed payroll constraints apply (`dom`, `auth`). |
| HR-EMP-07 — Promotion and designation change | §20.2 | PARTIALLY IMPLEMENTED | Promotion records and designation fields exist; authorized review and effective application to employee/salary assignment are incomplete. No automatic salary/grade change is approved; sensitive compensation tests are missing (`dom`, `auth`). |
| HR-EMP-08 — Employment history, exit and rejoining | §20.2 | DEFECTIVE | Exit/rejoin and history paths exist, but rejoin does not reject a date preceding the prior exit. History is sensitive and tenant/branch scoped; add chronology and replay tests (`dom`). |
| HR-EMP-09 — Employee documents | §20.2 | PARTIALLY IMPLEMENTED | `hr_employee_documents` stores a text reference, not a bound central-storage object with publication/revocation lifecycle. Requires document-service binding, category authorization and audit; no ESS document endpoint or access test (`ess`). |
| HR-EMP-10 — Employee ERP access lifecycle | §20.2 | DEFECTIVE | HR exit/access paths update global `identities.status`; [identity-provisioning-service.ts](../../src/application/services/identity-provisioning-service.ts) also changes it. This conflicts with ADR-0042’s context-specific membership/session model and can affect other usable contexts. Test tenant-specific revoke/restore and multi-context login (`auth`, `module`). |

### Recruitment and onboarding — §§20.3–20.4

| ID / requirement | Source | Status | Existing implementation, gap, dependencies, security and test evidence |
|---|---|---|---|
| HR-REC-01 — Manpower requisition | §20.3 | PARTIALLY IMPLEMENTED | Requisition creation and fail-closed Workflow-definition guard exist; approval-required task discovery/decision UX, cancellation and full policy interaction remain. Branch/tenant Workflow scope is critical; bounded transaction tests exist (`wf`, `browser`). |
| HR-REC-02 — Job opening | §20.3 | DEFECTIVE | Job-opening records exist, but application eligibility does not reliably require an active/open opening; requisition approval alone is insufficient. Branch-derived parent checks apply; add closed-opening and branch tests (`dom`, `auth`). |
| HR-REC-03 — Candidate profile | §20.3 | PARTIALLY IMPLEMENTED | Candidate CRUD and applicant links exist; sensitive PII field controls and full profile/document lifecycle are incomplete. Candidate data is sensitive and tenant-wide by the scope matrix; verify role-limited access and audit (`auth`, `dom`). |
| HR-REC-04 — Application pipeline | §20.3 | PARTIALLY IMPLEMENTED | Application states and duplicate-active checks exist; opening eligibility, complete transition history and non-joining/reopen behavior remain. Candidate/application data is sensitive and branch-derived; expand transition tests (`dom`, `browser`). |
| HR-REC-05 — Candidate screening | §20.3 | PARTIALLY IMPLEMENTED | Screening records exist, but assigned-reviewer authorization, policy-versioned criteria and complete evidence lifecycle are missing. Candidate PII and reviewer scope need backend enforcement; targeted authorization tests are missing (`auth`). |
| HR-REC-06 — Interview scheduling and evaluation | §20.3 | IMPLEMENTED BUT UNVERIFIED | Scheduling/evaluation UI and validation code exist, but the current exact-HEAD Browser E2E failed waiting for the finite-score validation message. Assigned-reviewer authorization and configured score bounds also need proof; CI failure [47249584882](https://github.com/Sachin-Salgar/ERP/actions/runs/47249584882), [browser]. |
| HR-REC-07 — Candidate selection and offer | §20.3 | PARTIALLY IMPLEMENTED | Offer states and acceptance/rejection exist; configured offer authority, expiry and compensation controls are incomplete. Compensation and candidate data are sensitive; add unauthorized-actor and transition tests (`dom`, `auth`). |
| HR-REC-08 — Accepted-offer conversion | §20.3 | PARTIALLY IMPLEMENTED | Conversion creates employee, onboarding record and JOIN history in one transaction, but uses non-sequential employee numbers and lacks complete configured activation/non-joining behavior. Must enforce requisition branch/vacancy and idempotency; test concurrent conversion (`dom`, `browser`). |
| HR-ONB-01 — Pre-joining checklist | §20.4 | PARTIALLY IMPLEMENTED | Conversion inserts an empty checklist; configurable tasks, owners, due dates and completion evidence are absent. Employee/manager/HR visibility must be scoped; no checklist lifecycle test (`dom`, `UI`). |
| HR-ONB-02 — Document collection and verification | §20.4 | PARTIALLY IMPLEMENTED | Employee document reference rows exist, but no upload/storage binding, verification workflow, expiry or publication state. Requires central document service and category access/audit; no document-flow test (`ess`). |
| HR-ONB-03 — Appointment and employment letters | §20.4 | NOT STARTED | No complete letter generation, approval, signature or employee delivery workflow found. Depends on approved templates/document storage and sensitive access; no acceptance tests. |
| HR-ONB-04 — Induction and initial assignment | §20.4 | PARTIALLY IMPLEMENTED | Conversion creates an onboarding row but no induction schedule or complete initial-assignment workflow. Depends on organization/position and checklist configuration; no end-to-end acceptance (`dom`, `UI`). |
| HR-ONB-05 — Asset and system-access coordination | §20.4 | NOT STARTED | No integrated clearance/task lifecycle for asset assignment and access provisioning found. Depends on Asset and identity membership contracts; access must be context-specific; no tests. |

### Attendance, shifts and leave — §§20.5–20.7

| ID / requirement | Source | Status | Existing implementation, gap, dependencies, security and test evidence |
|---|---|---|---|
| HR-ATT-01 — Attendance punch capture | §20.5 | DEFECTIVE | Punch capture and exact duplicate-time checks exist, but import replay can duplicate records and selected device/mobile paths are absent. Employee/branch ownership and source provenance must be enforced; add replay/concurrency tests (`dom`, `auth`). |
| HR-ATT-02 — Daily attendance calculation | §20.5 | DEFECTIVE | Evaluation uses a fixed 480-minute threshold rather than configured shift/attendance policy; cross-midnight and timezone rules are incomplete. Branch policy and employee scope apply; add boundary/overnight tests (`dom`, `val`). |
| HR-ATT-03 — Missing/incorrect punch correction | §20.5 | PARTIALLY IMPLEMENTED | Correction records and Workflow paths exist; complete original/corrected evidence, configurable route, and finalized-period adjustment handling need validation. Preserve raw punches and audit actor/reason; tests in `wf`, `auth`. |
| HR-ATT-04 — Attendance regularization | §20.5 | PARTIALLY IMPLEMENTED | Regularization and approval side effects exist, but full configured approver/task UX and locked payroll-input correction path remain. Employee/branch scope and replay safety apply; bounded tests in `wf`, `dom`. |
| HR-ATT-05 — Attendance import/device batches | §20.5 | DEFECTIVE | Import batch/row persistence exists, but there is no safe preview/commit boundary and replay deduplication is inadequate. Tenant/branch/source ownership must be checked; add duplicate and partial-failure tests (`dom`, `auth`). |
| HR-ATT-06 — Attendance period finalization | §20.5 | PARTIALLY IMPLEMENTED | Finalization and missing-punch checks exist; complete exception coverage, versioned payroll-input snapshot and post-finalization correction handling are missing. Must protect closed payroll; add no-partial-write/replay tests (`dom`, `wf`). |
| HR-ATT-07 — WFH and business travel | §20.5 | PARTIALLY IMPLEMENTED | Request records exist, but full approval, calendar/attendance impact and payroll-input behavior are incomplete. Employee/manager scope and no self-approval apply; tests for request decisions are incomplete (`ess`, `wf`). |
| HR-SHF-01 — Shift definitions and calendars | §20.6 | PARTIALLY IMPLEMENTED | Shift/calendar catalogs exist; effective-dated versions, cross-midnight policy and consistent leave/attendance interaction are incomplete. Tenant catalogs and branch assignments need validation; no full policy test (`dom`). |
| HR-SHF-02 — Employee shift assignment | §20.6 | DEFECTIVE | Employee shift assignments exist, but overlapping/conflicting effective assignments are not reliably rejected. Employee branch and effective-date scope apply; add overlap and history tests (`val`, `dom`). |
| HR-SHF-03 — Shift roster planning | §20.6 | PARTIALLY IMPLEMENTED | Calendar/assignment records exist; roster planning, coverage/conflict checks, publication and employee visibility are incomplete. Requires shift rules and branch scope; no roster acceptance tests (`UI`, `browser`). |
| HR-SHF-04 — Shift swap/change request | §20.6 | NOT STARTED | No complete swap/change request and approval flow found. Depends on roster/Workflow and manager authorization; no tests. |
| HR-SHF-05 — Overtime and shift allowances | §20.6 | DEFECTIVE | Overtime can be marked approved using client-supplied minutes/rate and is not included in payroll calculation. Requires configured eligibility/rate/approval and branch policy; add tampering and payroll reconciliation tests (`dom`, `auth`). |
| HR-LVE-01 — Leave types and policies | §20.7 | PARTIALLY IMPLEMENTED | Leave type/policy CRUD exists, but governed effective versions, precedence and complete policy administration are missing; UI defaults include unapproved entitlement values. Tenant policy and employee category govern; test policy boundaries (`val`, `dom`). |
| HR-LVE-02 — Leave balances and transactions | §20.7 | DEFECTIVE | Ledger structures/runs exist, but generic balance writes can bypass the ledger and policy/accrual processing can overwrite history or fail monthly idempotency. Tenant/employee scope applies; require ledger/replay/invariant tests (`wf`, `dom`). |
| HR-LVE-03 — Leave application | §20.7 | PARTIALLY IMPLEMENTED | Validation covers overlap, balance and basic policy; complete half-day/hourly, calendar and request evidence flows remain. Employee owns own request; no self-approval; expand date/calendar tests (`ess`, `val`). |
| HR-LVE-04 — Leave review and decision | §20.7 | PARTIALLY IMPLEMENTED | Workflow callback and replay protection exist, but full configurable approver task UX and all rejection/return/resubmit behavior are incomplete. Branch and manager scope apply; bounded tests in `wf`, `ess`. |
| HR-LVE-05 — Cancellation, carry-forward and encashment | §20.7 | DEFECTIVE | Cancellation/encashment paths can directly mark operations approved; carry-forward policy and auditable workflow are incomplete. Must preserve ledger and payroll integration; add unauthorized/replay tests (`wf`, `dom`). |
| HR-LVE-06 — Holiday and weekly-off calendar | §20.7 | PARTIALLY IMPLEMENTED | Holiday/calendar data exists but is not consistently applied to leave and attendance calculations; weekly-off policy is incomplete. Tenant/branch calendar scope applies; add interaction tests (`dom`). |

### Compensation, payroll and compliance — §§20.8–20.9

| ID / requirement | Source | Status | Existing implementation, gap, dependencies, security and test evidence |
|---|---|---|---|
| HR-PAY-01 — Salary components and structures | §20.8 | PARTIALLY IMPLEMENTED | Component/structure records exist, but formula evaluation, dependency validation, effective versioning and governed policy administration are incomplete. Compensation access is sensitive; add formula and unauthorized-field tests (`auth`, `dom`). |
| HR-PAY-02 — Employee salary assignment/revision | §20.8 | PARTIALLY IMPLEMENTED | Effective-dated assignments and full-period coverage validation exist; proposal/review/approval and controlled historical changes remain incomplete. Sensitive branch-scoped pay data; salary-coverage safeguards are CI-verified, but broader tests remain (`dom`, `auth`). |
| HR-PAY-03 — Payroll period and run preparation | §20.8 | PARTIALLY IMPLEMENTED | Period/run lifecycle and salary-assignment guard exist; complete idempotent preparation, period snapshots and all configured input reconciliation are missing. Payroll runs are tenant-wide aggregates while payslips are branch-scoped; tests in `dom`, `module`. |
| HR-PAY-04 — Payroll calculation | §20.8 | DEFECTIVE | Calculation applies attendance-based proration despite no approved proration policy, omits approved overtime, and lacks complete leave/statutory inputs. No zero-attendance treatment is approved; fail-closed policy is needed. Sensitive payroll data; add formula, policy and no-partial-write tests (`dom`). |
| HR-PAY-05 — Payroll validation and review | §20.8 | DEFECTIVE | Validation covers limited conditions; a run can remain `NOT_RUN` while submission/close proceeds. Blocking errors and acknowledged warnings must gate finalization with audit. Payroll permissions and separation of duties apply; add fail-closed tests (`dom`, `wf`). |
| HR-PAY-06 — Payroll approval and close | §20.8 | DEFECTIVE | Workflow and close paths exist, but the incomplete validation gate permits close without a successful validation state. Tenant-wide run plus branch Workflow context requires consistent authorization; add state/replay tests (`wf`, `module`). |
| HR-PAY-07 — Payslips and payroll statements | §20.8 | PARTIALLY IMPLEMENTED | Finalize/release/withdraw and immutable display-only correction versions are verified in prior CI; payroll register/bank statement and full disbursement output remain. ESS is own-released-payslip only; strong bounded `ess` and Browser E2E evidence. |
| HR-PAY-08 — Loans, advances, reimbursements and adjustments | §20.8 | PARTIALLY IMPLEMENTED | Loan/reimbursement records and approval paths exist; repayment reconciliation, complete adjustment workflow and duplicate-deduction protection need end-to-end proof. Financially sensitive, no self-approval; test replay/unauthorized cases (`wf`, `dom`). |
| HR-PAY-09 — Statutory declarations and calculations | §20.8 | DEFECTIVE | Declaration/rule/calculation structures exist, but calculations have inadequate applicability/effective-pay-period controls and do not establish statutory correctness. External legal/compliance validation is required; never infer rates. Tests need rule-version and unsupported-case assertions (`dom`). |
| HR-PAY-10 — Payroll-to-Finance posting | §20.8 | BLOCKED | HR creates only a pending HR-owned staging row; the Finance consumer contract is missing. Finance must specify payload, mapping ownership, idempotency, errors, retry, reversal and reconciliation; HR must not write Finance persistence. No posting acceptance is possible until contract is supplied. |
| HR-PAY-11 — Disbursement tracking | §20.8 | NOT STARTED | No complete bank output, payment confirmation, failure/reissue or reconciliation workflow found. Depends on approved provider/bank contract and payroll-finalization gates; no tests. |
| HR-CMP-01 — Compliance applicability | §20.9 | PARTIALLY IMPLEMENTED | Compliance records exist, but legal applicability is not calculated from validated jurisdiction, establishment and employee attributes. Requires external compliance review and effective-dated inputs; add applicability tests (`dom`). |
| HR-CMP-02 — Statutory rule versions | §20.9 | PARTIALLY IMPLEMENTED | Rule rows include effective dates, but governed version approval, overlap validation, impact analysis and audit are incomplete. Rule maintenance must be restricted and reviewed; no complete version transition tests (`auth`, `dom`). |
| HR-CMP-03 — PF, ESI, PT, TDS and other applicable deductions | §20.9 | DEFECTIVE | Simplified statutory calculations do not establish applicability, period-correct rules or complete input traceability. Requires legal validation, versioned rules and payroll integration; no comprehensive statutory acceptance tests (`dom`). |
| HR-CMP-04 — Gratuity, bonus, minimum wage and labour welfare | §20.9 | BLOCKED | No authoritative legal formulas/applicability are supplied for these cases. External compliance review and approved rules are prerequisites; do not implement guessed rates. |
| HR-CMP-05 — Compliance and expiry tasks | §20.9 | DEFECTIVE | Expiry sweep creates duplicate tasks on repeated runs; completed-task recurrence is unspecified. Needs an approved task identity/recurrence policy and concurrent-sweep tests; employee/branch scope and audit apply (`dom`, `auth`). |
| HR-CMP-06 — Grievances, warnings, discipline and investigations | §20.9 | DEFECTIVE | Resource records exist, but case-specific assignment/confidential access and complete workflow are lacking; generic sensitive metadata is not consistently enforced. Requires restricted case access, audit and retention; add negative-access tests (`auth`). |
| HR-CMP-07 — Policy acknowledgement and agreements | §20.9 | PARTIALLY IMPLEMENTED | Acknowledgement/agreement records exist, but versioned publication, audience, acknowledgement evidence and retention lifecycle are incomplete. Employee-specific access and audit apply; no full publication/withdrawal test (`ess`). |

### ESS, performance and training — §§20.10–20.12

| ID / requirement | Source | Status | Existing implementation, gap, dependencies, security and test evidence |
|---|---|---|---|
| HR-ESS-01 — Own profile and employee home | §20.10 | PARTIALLY IMPLEMENTED | Separate `/ess/me` identity-linked access, field masking and direct-report screen exist; approved employee-document visibility is not implemented because no stored-file binding/publication lifecycle or ESS document route exists. Own-user/branch scope and audit are essential; `ess`, UI; roadmap next. |
| HR-ESS-02 — Personal information change requests | §20.10 | PARTIALLY IMPLEMENTED | Own-request operations exist, but typed allowlisted change categories, configured approvals and application to employee master with before/after history are incomplete. Must not permit direct sensitive-field writes; tests in `ess`, `wf`. |
| HR-ESS-03 — Leave, attendance and roster self-service | §20.10 | PARTIALLY IMPLEMENTED | Some own leave/attendance views and requests exist; complete roster and request/action coverage is missing. Resolve strictly by authenticated employee identity, not client employee IDs; `ess`, UI; more workflow tests needed. |
| HR-ESS-04 — Payslip and compensation self-service | §20.10 | PARTIALLY IMPLEMENTED | Released payslip visibility is implemented and tested; complete compensation statements/download and broader disclosure controls are not demonstrated. Only own released versions may show; `ess` and payroll Browser evidence. |
| HR-ESS-05 — Employee service requests | §20.10 | PARTIALLY IMPLEMENTED | Generic employee requests exist, but categories, assignee queue, attachments, ownership, resolution and end-to-end employee status UX remain. Enforce own/manager and branch scope; `ess`, `wf`; no full service-request test. |
| HR-ESS-06 — Reimbursement, loan and advance requests | §20.10 | NOT STARTED | No complete employee-facing request path connected to HR loan/reimbursement workflows found. Depends on HR-PAY-08 approval and repayment contracts; own identity, no self-approval; no tests. |
| HR-PERF-01 — Performance cycle | §20.11 | BLOCKED | Cycles exist, but reviewer assignment, rating scale, review transitions and policy version are unresolved for operation. Approved direction is tenant-configurable policy, not a universal scale; implement configuration and keep disabled until configured. |
| HR-PERF-02 — Goals and KPIs | §20.11 | PARTIALLY IMPLEMENTED | Goal records/UI exist; policy-versioned measures, progress history, manager review and cycle linkage are incomplete. Employee/reporting scope applies; no full cycle/authorization acceptance (`UI`, `dom`). |
| HR-PERF-03 — Self and manager assessment | §20.11 | BLOCKED | Review persistence exists, but assessor authority, stages, rating policy and transitions are not established. Requires approved tenant-configured assessment before enabling; sensitive performance data; no full assessor-scope tests. |
| HR-PERF-04 — Peer feedback and calibration | §20.11 | BLOCKED | Feedback structures exist, but nomination, visibility, calibration and confidentiality rules are unresolved/unimplemented. Requires configured policy and restricted reviewer access; no negative-access acceptance (`auth`). |
| HR-PERF-05 — Development and improvement plans | §20.11 | PARTIALLY IMPLEMENTED | Development-plan records exist; complete manager/employee ownership, PIP confidentiality, milestone and review workflows are missing. Restrict sensitive performance records; no complete lifecycle test (`dom`). |
| HR-PERF-06 — Promotion/increment recommendations | §20.11 | PARTIALLY IMPLEMENTED | Promotion/recommendation entry points exist; review and authorized handoff to separate employee/salary changes are incomplete. No automatic compensation change is allowed; add separation-of-duties tests (`auth`, `dom`). |
| HR-TRN-01 — Employee skills and skill matrix | §20.12 | PARTIALLY IMPLEMENTED | Employee skill records exist, but assessed proficiency, assessor, evidence and historical skill-matrix views are incomplete. Employee branch scope applies; no meaningful matrix/authorization acceptance (`dom`). |
| HR-TRN-02 — Training program/catalog | §20.12 | BLOCKED | Catalog/program records exist, but `completeTraining` uses a hard-coded pass threshold. The approved policy is per-tenant/program configuration; no training process should be enabled without validated criteria. |
| HR-TRN-03 — Training batches and enrollment | §20.12 | PARTIALLY IMPLEMENTED | Batch/enrollment tables and some flows exist; complete UI, capacity/schedule checks and controlled enrollment are missing. Tenant catalog vs employee branch scope must be enforced; no batch acceptance (`dom`, `UI`). |
| HR-TRN-04 — Training attendance and completion | §20.12 | DEFECTIVE | Completion can use hard-coded attendance/score assumptions, including the 50-point threshold, rather than approved program policy. Add score-boundary, assessor, replay and authorization tests; keep unavailable when unconfigured. |
| HR-TRN-05 — Certificates and renewal | §20.12 | BLOCKED | Certificate structures exist, but issuance, validity, expiry reminders and renewal policy are not implemented/verified. Requires program-configured rules and evidence retention; no certificate lifecycle tests. |
| HR-TRN-06 — Training needs and skill gaps | §20.12 | NOT STARTED | No complete skill-gap analysis and training-needs workflow found. Depends on verified skill matrix and training catalog; no tests. |

### Engagement, separation, reporting and administration — §§20.13–20.16

| ID / requirement | Source | Status | Existing implementation, gap, dependencies, security and test evidence |
|---|---|---|---|
| HR-ENG-01 — Announcements | §20.13 | NOT STARTED | No HR announcement lifecycle found. Depends on shared notification service, audience targeting and publication permissions; no tests. |
| HR-ENG-02 — Feedback and surveys | §20.13 | NOT STARTED | No survey/feedback workflow found. Requires privacy, response visibility and retention policy; no tests. |
| HR-ENG-03 — Recognition and welfare | §20.13 | NOT STARTED | No recognition/welfare workflow found. Requires approved tenant policy and appropriate audience controls; no tests. |
| HR-ENG-04 — Grievances and workplace investigations | §20.13 | DEFECTIVE | Grievance/investigation records exist but lack case-specific assignment and confidential access controls. Sensitive employee-relations evidence needs narrow backend authorization, audit and retention; `auth` lacks complete case tests. |
| HR-EXT-01 — Resignation | §20.14 | PARTIALLY IMPLEMENTED | Exit records/status changes exist, but employee initiation, configured approval, reason/evidence and workflow history are incomplete. Exit currently reaches the global identity-status defect (HR-EMP-10); add authorized multi-context tests (`dom`, `auth`). |
| HR-EXT-02 — Notice and early release | §20.14 | PARTIALLY IMPLEMENTED | Notice-period data exists but contractual calculation, waiver/buyout approvals and payroll impact are incomplete. Sensitive terms and effective-date controls apply; no notice/early-release tests (`dom`). |
| HR-EXT-03 — Exit checklist, handover and asset recovery | §20.14 | DEFECTIVE | Exit records exist, but clearance/asset/handover workflows are absent; access revocation uses global identity status, conflicting with ADR-0042. Depends on Asset and context-specific membership revocation; add integration and replay tests (`module`, `auth`). |
| HR-EXT-04 — Exit interview | §20.14 | PARTIALLY IMPLEMENTED | Exit-interview data field/records exist, but confidential interview lifecycle, access restrictions and reporting are incomplete. Restrict to authorized HR; no case-level authorization tests (`auth`). |
| HR-EXT-05 — Full and final settlement | §20.14 | DEFECTIVE | Settlement entry/reporting is partial and can mark a calculation without complete leave, notice, recovery/statutory and Finance validation. Requires approved HR/Finance contract and immutable closed-period handling; comprehensive calculation tests absent (`dom`). |
| HR-EXT-06 — Relieving and experience documents | §20.14 | NOT STARTED | No complete approved letter generation, publication and employee delivery workflow found. Depends on document storage and finalized separation; no tests. |
| HR-RPT-01 — Employee register | §20.15 | PARTIALLY IMPLEMENTED | Employee list/search/pagination exist; complete authorized filters, export, audit and data-minimization controls are missing. Employee branch scope and PII permissions apply; extend `auth`, UI tests. |
| HR-RPT-02 — Headcount, movement and vacancy reports | §20.15 | PARTIALLY IMPLEMENTED | Workforce summary exists; historical as-of headcount, movement reconciliation and vacancy/headcount-plan reporting are incomplete. Employee metrics are branch scoped; add period and cross-branch tests (`dom`, `auth`). |
| HR-RPT-03 — Attendance, leave, shift and overtime reports | §20.15 | PARTIALLY IMPLEMENTED | Some attendance/leave/overtime analytics exist; shift coverage and complete calendar/policy reporting are absent. Employee metrics must remain branch scoped; `auth`; no complete report acceptance. |
| HR-RPT-04 — Payroll cost and compensation reports | §20.15 | PARTIALLY IMPLEMENTED | Payroll-cost aggregation exists and is **tenant-wide by the Section 16.1 scope matrix**. Report catalog, field-level permission distinction, export audit and complete compensation dimensions remain; ensure only explicitly authorized payroll roles receive tenant-wide access (`auth`). |
| HR-RPT-05 — Recruitment, performance and training reports | §20.15 | NOT STARTED | No complete metrics/report catalog found. Depends on verified recruitment/performance/training lifecycle and sensitive-field controls; no tests. |
| HR-RPT-06 — Compliance and employee-relations reports | §20.15 | NOT STARTED | No complete compliance/employee-relations report suite found. Depends on recurrence/task resolution, legal applicability and confidential case controls; no tests. |
| HR-ADM-01 — HR policies and catalogs | §20.16 | PARTIALLY IMPLEMENTED | Generic catalog CRUD exists; governed policy ownership, version/effective-date lifecycle, validation and change audit are incomplete. Tenant-wide configuration must not bypass employee branch checks; `auth`, `dom`. |
| HR-ADM-02 — Workflow and approval configuration | §20.16 | PARTIALLY IMPLEMENTED | HR uses the canonical Workflow engine and bounded atomic submission path; HR-specific approver task inbox, policy/configuration UX and full delegation/escalation/rejection administration are missing. Depends on Workflow task-discovery contract; `wf`, `module`. |
| HR-ADM-03 — Audit, retention and privacy | §20.16 | DEFECTIVE | Some audit hooks exist, but sensitive generic resources and case access are not comprehensively category-audited; retention/privacy controls are incomplete. `sensitive` resource metadata is not a substitute for enforcement; require backend field/case checks and audit tests (`auth`, `ess`). |

## 4. Security and technical findings

### Controls that exist

- HR migrations establish tenant RLS; migration 0028 adds composite tenant-aware foreign-key constraints, and later migrations add branch/ESS and payslip-release/correction controls. Examples include [migration 0028](../../src/infrastructure/database/migrations/0028_hr_tenant_foreign_key_hardening.sql), [migration 0033](../../src/infrastructure/database/migrations/0033_hr_ess_authorization.sql), and [migration 0037](../../src/infrastructure/database/migrations/0037_hr_payslip_correction_versions.sql).
- Branch enforcement is application-side, consistent with ADR-0041; the scope registry is in [hr-scope.ts](../../src/application/services/hr-scope.ts).
- Bounded HR Workflow transactions/replay, ESS authorization, module optionality, and payslip release/correction have meaningful integration evidence in `wf`, `ess`, and `module`.

### Material risks and blockers

1. **Global identity revocation:** HR exit/access paths change `identities.status`, while ADR-0042 requires context-specific usable-context/session handling. Revoking access for one employment context can affect other tenant/platform contexts; “restore” can also reactivate an identity disabled for another reason. This needs a security-first fix and multi-context tests.
2. **Sensitive/case authorization:** Resource metadata marking data sensitive does not itself enforce field/category permissions. Grievances, investigations, candidate data, compensation and documents need explicit backend category/case authorization and audit.
3. **Payroll finalization:** Hard-coded attendance proration and a `NOT_RUN` validation path can produce/payroll-finalize results without the documented policy and blocking validation gates.
4. **External contracts:** Payroll-to-Finance lacks a Finance-owned posting contract. Recruitment approval-required flows lack an assignee-scoped Workflow task inbox/decision UX. Employee documents lack HR-to-central-storage binding and publication/revocation integration.
5. **Statutory validation:** Legal applicability/rates and gratuity/bonus/minimum-wage treatment require qualified compliance review; code cannot supply or infer those rules.
6. **Local DB-test authorization:** No local database tests were run. Any later local database-backed test execution still requires the explicit user authorization and canonical safeguards in the [Testing and Database Safety Standard](../04-backend/24-testing-and-database-safety-standard.md).

### Documentation conflicts and ambiguities

- **Payroll-to-Finance order:** General Section 7’s “typical lifecycle” places Finance posting before Payroll Close. Specific HR-PAY-10 says approved/closed payroll precedes the HR posting request, and Q30 places it after required approval/finalization gates. No ADR expressly reconciles the sequence. The specific requirement is the stronger implementation target, but the lifecycle diagram should be clarified.
- **Legal-entity catalog:** Section 16.1 defers multi-legal-entity employment/payroll/accounting and prohibits new workflow dependencies, while the resource matrix lists `legalEntities` as a tenant-wide catalog. Existing structures must not be removed without usage/migration review. Whether the existing catalog remains writable metadata or becomes read-only should be clarified.
- Section 23 already resolves many apparent product questions as **tenant-configurable policy**, including approval routes, attendance/overtime, leave, salary rules, appraisal, training, statutory rules, documents and reporting. Those should not be turned into new universal defaults. The process must remain unavailable until its required tenant configuration is validated.

## 5. Decisions required

The following are the genuine unresolved decisions found in the reviewed authority. Other missing policy values are already assigned to tenant configuration by Section 23; they are not requests for a new global rule.

### D-01 — Payroll-to-Finance posting sequence

- **Question:** Should Finance posting be permitted only after payroll is approved and closed/finalized, as HR-PAY-10 specifies, or should posting precede Payroll Close as the general Section 7 lifecycle diagram suggests?
- **Why:** The sequence changes close gates, failure/retry behavior and the Finance adapter contract.
- **Options:** Post before close; post after close; or make the trigger tenant-configurable within mandatory approval/finalization gates.
- **Recommendation:** Use the specific HR-PAY-10/Q30 rule—posting after approved/closed/finalized state—and reconcile the general diagram to it.
- **Affected:** HR-PAY-10, PAY-03/05/06, Finance integration and close/reconciliation tests. Unrelated HR work can continue.

### D-02 — Compliance expiry recurrence

- **Question:** For a source document/certificate with a given expiry occurrence, should a completed compliance task remain closed on repeated sweeps, or reopen?
- **Why:** Current sweeps can duplicate tasks, and Section 24 explicitly says completed-task recurrence is undefined.
- **Options:** Reopen the same task; create a new occurrence task; or keep the same occurrence completed and create a new task only when the source expiry changes.
- **Recommendation:** Idempotency key = source record plus expiry occurrence; repeated sweeps do not duplicate or reopen a completed occurrence; a changed expiry creates a new task.
- **Affected:** HR-CMP-05, `complianceSweep`, task constraints and repeated/concurrent/completed-task tests. Unrelated work can continue.

### D-03 — Payroll behavior when attendance/proration policy is missing

- **Question:** Should payroll calculation/finalization fail closed when no tenant-configured attendance-proration and zero-attendance treatment exists?
- **Why:** Current calculation infers a salary ratio from attendance even though the policy is explicitly not approved.
- **Options:** Require explicit tenant policy before calculation; adopt a universal no-proration rule; or approve a universal formula and zero-attendance treatment.
- **Recommendation:** Fail closed until the tenant configures a versioned policy; do not set a global formula or infer zero-attendance pay.
- **Affected:** HR-PAY-04/05/06, attendance-to-payroll input and tests. Other payroll and HR work can proceed, but finalizing affected runs cannot.

### D-04 — Existing `legalEntities` catalog

- **Question:** Should the existing tenant-wide `legalEntities` catalog remain writable as metadata-only, or become read-only/hidden until a usage and migration review?
- **Why:** Section 16.1 defers multi-entity workflows but lists the catalog as tenant-wide configuration.
- **Options:** Keep metadata-only CRUD with explicit prohibition on employment/payroll dependencies; make it read-only/hidden pending review; or authorize a later multi-entity phase.
- **Recommendation:** Preserve existing data/schema, make no new HR workflow depend on it, and treat it as read-only/hidden until the usage review is approved.
- **Affected:** HR-ADM-01 and legal-entity resource/UI/API behavior. Unrelated HR work can continue.

### Not user decisions, but external prerequisites

- Finance owner must publish the payroll posting payload, mapping ownership, idempotency, failure/retry/reversal and reconciliation contract.
- Workflow/platform owner must supply an assignee-scoped task discovery and decision interaction contract for approval-required recruitment.
- Statutory calculations require qualified compliance review and validated jurisdiction-specific rules. No statutory rates should be invented.
- Document workflows require using the shared document-storage service, with HR binding, publication state and category authorization.

## 6. Ordered implementation backlog

The existing roadmap’s sequence remains appropriate; security and the active CI failure should be addressed before broadening HR access.

| Stage | Tasks | Dependencies and acceptance | Complexity |
|---|---|---|---|
| 0. Security and current regression | Fix context-specific employee access revoke/restore (EMP-10, EXT-01/03); enforce sensitive/case authorization and audit (CMP-06, ENG-04, ADM-03); resolve recruitment score-feedback Browser E2E failure (REC-06). | ADR-0042 context preservation; verify tenant/branch/multi-context revocation, role/case denial, safe restore, finite/invalid score UI feedback; run affected unit/CI checks. | Large |
| 1. ESS — roadmap gate | Complete ESS-01/02/03/04/05 and document flow: central-file binding, publication/revocation, own access, request lifecycle, manager scope, payslip access. | Must preserve direct-report-only scope, branch authorization and field/category controls; tests for own/other employee, manager direct vs indirect, branch, document state, audit and released payslips. | Large |
| 2. Organization and employee foundation | Complete ORG-01…06 and EMP-01…09: cycles, effective-dated hierarchy/transfers, employee-number sequence, categories/terms/history, promotion, documents. | HR-ESS scope and organization policy; add cycle, concurrency, chronology, effective date, history and permission tests. | Large |
| 3. Recruitment and onboarding | Complete REC-01…08 and ONB-01…05, including opening eligibility, configured reviewers/offers, assignee task flow, checklists, letters, documents and conversion/non-joining outcomes. | Workflow task-inbox/platform contract and configured tenant profile; tests for rejection/cancel/replay/unauthorized actors, vacancy limits, duplicate conversion and browser acceptance. | Large |
| 4. Attendance, shifts and leave | Complete ATT-01…07, SHF-01…05 and LVE-01…06: import idempotency, configured shift/calendar, roster/swap/overtime, ledger-based leave and approvals. | Tenant configuration for attendance/overtime/leave; tests for overnight shifts, duplicate imports, replay, no raw-punch mutation, ledger invariants and closed-period adjustments. | Large |
| 5. Payroll, compliance and Finance | Complete PAY-01…11 and CMP-01…05; address Finance contract, payroll validation/finalization, statutory inputs, disbursement and compliance recurrence. | D-01–D-03 plus external Finance and legal/compliance inputs. Tests for payroll policy gates, no partial writes, effective rules, posting retry/reversal, recurrence and audit. | Large |
| 6. Performance, training and employee relations | Complete PERF-01…06, TRN-01…06, ENG-01…04. | Use approved per-tenant/per-program policy model; no universal scales/thresholds. Add reviewer/assessor authorization, lifecycle, confidentiality and certificate tests. | Large |
| 7. Separation, retention and communications | Complete EXT-01…06 and remaining document/notification requirements, including access revocation, clearance, settlement and letters. | Depends on Stage 0 identity fix, HR-ESS document contract, Asset/Finance contracts and approved retention configuration; test replay, data retention and cross-context access. | Large |
| 8. Reporting, administration and full acceptance | Complete RPT-01…06 and ADM-01…03; verify report catalog, exports, field controls, policy versioning and all unresolved requirement evidence. | Explicit tenant-wide payroll-cost authorization; complete negative tenant/branch/role tests and browser acceptance. Update Section 24 only with evidence. | Large |

**Can proceed while decisions are pending:** security fixes, failed recruitment E2E diagnosis, ESS/document integration discovery, hierarchy/employee numbering, configured policy machinery, and unrelated workflows. Do not enable a payroll behavior or compliance recurrence whose required policy remains undecided. Finance posting cannot be completed without the Finance contract.

## 7. Validation strategy and final state

The repository contains meaningful bounded tests in domain validation/lifecycle, authorization, ESS, Workflow replay/transactions and optional-module proof. Prior CI has verified some bounded slices, including Workflow atomicity, salary-assignment coverage safeguards and payslip correction/release. These do not establish full HR completion.

For subsequent implementation, use targeted unit/API tests first, then authorized database-backed integration tests through the canonical harness, then relevant Flutter/browser tests and CI. The current HEAD’s failing recruitment Browser E2E must be resolved; employee-lifecycle E2E must then run rather than remain skipped. Reconcile Section 24’s requirement statuses and evidence after implementation.

**Audit artifact only:** No implementation, schema, test, configuration, or authoritative-specification changes are made by this report.
