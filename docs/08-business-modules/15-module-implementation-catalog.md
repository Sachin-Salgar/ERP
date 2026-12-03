# ERP Module Implementation & Documentation Catalog

**Status:** Point-in-time implementation/documentation audit snapshot; not a current verified baseline
**Branch audited:** feat/complete-hr-module-2026-09-21  
**Commit audited:** feaa8c5e6b4573fb0846561b472892c2fd623390

The matrix below retains evidence inspected at the audited commit above. The
HR and Workflow rows include a separate 2026-12-02 `feat/hr-completion`
validation update; this is not a broader re-audit of unaffected modules.

## Main branch documentation reference (2026-12-01)

The matrix below remains a historical snapshot and its HR `Implemented` state
must not be treated as the current verified baseline. The current `main`
branch's roadmap row and
[HR implementation status](./08-hr-implementation-status.md) classify HR as
**PARTIAL**. This dependency and CI audit did not reassess HR/Sales module
completion; rely on those module documents and their cited evidence for that
scope.

The `feat/hr-completion` branch adds PostgreSQL-backed employee/attendance,
leave request/balance, bounded recruitment/onboarding, employee lifecycle,
payroll calculation/review, interview scheduling/evaluation, and candidate
screening browser flows. Candidate screening passed Backend CI
[run 46745523034](https://github.com/Sachin-Salgar/ERP/actions/runs/46745523034)
on `c2adb3c09208283b2e83b13f7d7366e06e5623de`; it verifies date/notes and
candidate/application linkage and rejects a mismatched candidate/application
pair. The test retains the existing `PENDING` default and does not define a
score scale, outcome, or status transition. Interview acceptance passed Backend
CI [run 46730502499](https://github.com/Sachin-Salgar/ERP/actions/runs/46730502499)
on `96741f3331bd76411526e32931030b7cfd25052d`; it verifies interview and
evaluation linkage and rejects malformed score input without persistence. The
payroll evidence verifies a configured-salary run, not statutory behavior,
payroll close, Finance posting, or the unresolved no-effective-salary policy.
This branch evidence does not change the current `main` baseline or HR's
overall **PARTIAL** state. Approval-required recruitment remains open; the ESS
authorization decision is now approved, with implementation and verification
tracked in the current `feat/hr-completion` worktree below.

On `feat/hr-completion`, HR-INT-WF-01 now uses the existing shared PostgreSQL
`UnitOfWork` for HR submission, Workflow state, audit and escalation scheduling,
with restart/replay recovery and idempotent callbacks. The focused PostgreSQL
proof is `tests/integration/hr-workflow-transaction.test.ts` (8 cases). Backend
CI [run 46834288060](https://github.com/Sachin-Salgar/ERP/actions/runs/46834288060)
passed on the exact implementation commit
`a6f4cbf947a3e79b7bac4b07668623c383d6d244`: 33 PostgreSQL integration files /
54 tests, all eight configured Browser E2E steps, quality/typecheck/unit/build/
container checks and dependency audits. No migration was required. This is a
single shared-database transaction/replay contract, not distributed
atomicity or an outbox worker. HR remains PARTIAL overall; HR-ESS-01
implementation/acceptance, Finance posting and the other documented policy
gaps remain open.

**HR-ESS-01 decision and implementation update:** The employee-vs-HR route and
permission boundary, identity-derived own-employee scope, profile allowlist,
masked bank/government identifiers, manager-specific reporting access, and
sensitive-read audit requirements are approved in Section 21.12 of
`08-hr-module-architecture.md`. Separate ESS endpoints and Flutter navigation,
permission migration `0033_hr_ess_authorization`, and the PostgreSQL/API proof
are implemented. Migration `0034_hr_payslip_release` adds explicit
individual/batch release and withdrawal, tenant separation-of-duties policy,
immutable release snapshots, payroll actor tracking, and ESS visibility
filtering. Approved ADR-0044's optional `HR_PAYSLIP_RELEASE` Workflow profile,
validation-only callback, pending-release gate, and tenant-authorized
configuration are implemented; migration `0035_workflow_config_tenant_authorization`
adds the configuration permission. Backend CI
[run 46872589509](https://github.com/Sachin-Salgar/ERP/actions/runs/46872589509)
passed PostgreSQL integration (34 files/55 tests) and all configured Browser
E2E steps on exact commit `738d61b2a1885eba341861c9249ef13efd39035f`.
The approved manager scope is direct reports only through an explicit current
employee-manager relationship; department/team and indirect reports remain
denied. The approved employee document policy is recorded in the HR
architecture, but no employee document category is currently enabled for ESS
file view/download because HR records contain only text references, lack an
explicit publication/revocation lifecycle, and have no registered File Storage
route/access-policy binding. The generic HR employee-document route remains
permission-protected and is not an ESS publication path.

The focused HR ESS integration test was attempted against the isolated
`127.0.0.1:5433/newerp_test` target with migration setup skipped to avoid
PostgreSQL-role changes; fixture initialization stopped because the catalog
lacked the HR module. The standard integration setup, which changes PostgreSQL
role passwords, was not run. No migrations or PostgreSQL roles were changed;
the new direct/indirect-report and document-denial assertions remain
unverified locally and no new GitHub Actions run covers them. The Project
Owner has approved immutable payslip replacement under Q29. Migrations `0037`
and `0038` and the backend display-only correction routes passed the
PostgreSQL integration suite in Backend CI
[run 46941616825](https://github.com/Sachin-Salgar/ERP/actions/runs/46941616825)
on exact commit `56f634ecfa33ec432efc9627852fa295f5798c8f` (34 files/55 tests,
including migration-role fidelity); all eight configured Browser E2E steps,
quality/typecheck/unit/build/container checks and dependency audits passed on
that commit. Frontend CI
[run 46944841717](https://github.com/Sachin-Salgar/ERP/actions/runs/46944841717)
on the same commit passed formatting, analysis, 107 Flutter tests, and the Web
release build. Backend CI
[run 47030179930](https://github.com/Sachin-Salgar/ERP/actions/runs/47030179930)
passed on exact commit `d087f009237e85131658fdc7143a8382aa980ac8`,
including PostgreSQL integration, migration-role fidelity and all eight
Browser E2E steps. The HR payroll browser flow verifies original release,
display-only version creation, pending-state visibility, unchanged amounts,
explicit replacement release and retained version/release history. Local
Flutter analysis and 14 HR screen tests pass; Frontend CI was not run on this
new commit.
The CI migration recovery-manifest check passed; a separate rollback/recovery
rehearsal was not run.
Amount-changing corrections remain blocked because `hr_payroll_adjustments`
is only consumed by payroll calculation and has no authorized create/approval
path.
Employee document policy is approved but file-access implementation remains
blocked on a stored-file binding, publication/revocation lifecycle,
category-level authorization and audit integration. Cross-branch release grant/revocation auditing, PostgreSQL
integration coverage and migration `0036_user_branch_access_multi_branch`
passed Backend CI
[46885375306](https://github.com/Sachin-Salgar/ERP/actions/runs/46885375306)
on exact commit `4b6cd72764fde2b601b6ca3ee4fb901974009212`. Sachin
Salgar approved ADR-0044 as Project Owner on 2026-12-02; no
Architecture Review Board approval or unanimity is claimed. Tenant
Administrators control workflow-configuration permission assignments through
tenant RBAC, as amended in ADR-0043. Shared Workflow cancellation and
platform-default configuration remain unimplemented; their authorization and
configuration contracts require completion. Review remains open in
[#65](https://github.com/Sachin-Salgar/ERP/issues/65). Do not treat this
feature as complete overall: HR-ESS-01 has remaining acceptance work and HR
remains PARTIAL.

Backend CI run
[46492624561](https://github.com/Sachin-Salgar/ERP/actions/runs/46492624561)
passed the HR PostgreSQL integration proof for employee creation,
cross-tenant read denial, attendance punches, payroll calculation, and payslip
retrieval. The focused HR unit-security tests also pass locally (5 tests).

The current HR code contains `HR_*` workflow submission/decision handling.
ADR-0043 now authorizes the bounded HR workflow profiles; HR remains
authoritative for employee and workforce persistence and lifecycle effects.
Payroll and attendance-regularization approval routes submit through the
canonical workflow engine. Unused service-level direct approval mutations have
been removed so those decisions are applied through the registered HR callback.
The change at commit `9b41059339fe235fa2adf6c33580d8e86f6f25ca` passed Backend
CI [46589396884](https://github.com/Sachin-Salgar/ERP/actions/runs/46589396884),
Frontend CI
[46589397015](https://github.com/Sachin-Salgar/ERP/actions/runs/46589397015),
and AI Workflow Validation
[46589396963](https://github.com/Sachin-Salgar/ERP/actions/runs/46589396963).
Backend CI included PostgreSQL integration and Browser E2E.
Leave workflow callbacks also guard against duplicate balance consumption by
locking the request and returning when the same final status is already stored;
the PostgreSQL regression proof is in
`tests/integration/hr-leave-workflow-idempotency.test.ts`.
The proof passed in Backend CI
[46592501769](https://github.com/Sachin-Salgar/ERP/actions/runs/46592501769)
on commit `d48c8593f7b1c6d06498ea2b273d95594790bc7b`; the full integration
suite passed (28 files, 39 tests), as did Browser E2E, Frontend CI, and AI
Workflow Validation.

HR workflow submissions now fail closed without branch context, return an
existing running workflow for a retry, and use a later operation key after
correction. On `feat/hr-foundation-hardening`, HR authorization and branch
scope have been reconciled across all 91 HR tables (`hr-scope.ts`, migration
`0027_hr_branch_scope_hardening.sql`, and `tests/integration/hr-authorization-proof.test.ts`),
focused replay regression coverage (`tests/integration/hr-workflow-replay.test.ts`)
has been added for `HR_RECRUITMENT_REQUISITION`, `HR_ATTENDANCE_CORRECTION`,
`HR_EMPLOYEE_REQUEST`, `HR_PAYROLL_REIMBURSEMENT`, and `HR_PAYROLL_LOAN`, domain
validation and lifecycle rules (`hr-validation.ts`,
`tests/unit/hr-domain-validation.test.ts`,
`tests/integration/hr-domain-lifecycle.test.ts`) have been implemented, and the
modular Flutter HR domain workspaces (`frontend/lib/modules/hr/`) and backend
`employeeId`/`payrollRunId` list filters have been added.
In PR #63 (`d129325`), Backend CI [46645487196](https://github.com/Sachin-Salgar/ERP/actions/runs/46645487196) (31 integration test files / 43 tests on PostgreSQL 18 + Browser E2E), Frontend CI [46645487377](https://github.com/Sachin-Salgar/ERP/actions/runs/46645487377) (95 Flutter tests + Web release build), and AI Workflow Validation [46645487193](https://github.com/Sachin-Salgar/ERP/actions/runs/46645487193) all passed. HR remains **PARTIAL** overall because cross-service HR+Workflow transaction atomicity, live browser HR E2E flows, and Finance GL consumer posting remain outside this milestone.

Sales workflow callbacks for Quotation, Order, Invoice, Return, and Credit Note
now return an already-final matching business state instead of applying the
same lifecycle transition again. Focused unit tests cover approved and rejected
decision replays for all five document types.

Sales invoice issuance snapshots UTC issue date, effective `Net N` terms, and
due date through the Customer credit-day contract. Credit-limit enforcement
remains blocked because the bounded Finance contract does not expose
authoritative receivable exposure or payment settlement.
The payment-term implementation at commit
`70d49b008cdff559d1d7a619ec61d827a2a97def` passed Backend CI
[46586995523](https://github.com/Sachin-Salgar/ERP/actions/runs/46586995523)
and Frontend CI
[46586995530](https://github.com/Sachin-Salgar/ERP/actions/runs/46586995530),
including PostgreSQL integration and Browser E2E.

## Purpose

This catalog keeps business-module architecture, documented feature scope, implementation state, API/runtime entry points, and architectural decisions aligned.

It deliberately separates:

- **Implemented** — current backend/domain/API implementation exists, with frontend/tests where applicable.
- **Bounded / Partial** — a working slice exists, but the architecture describes a broader target.
- **Architecture-only** — documented target capability with no equivalent current application-service/route implementation identified in this audit.
- **Platform capability** — shared functionality used by modules.

A feature appearing in an architecture document is not treated as proof that it is implemented.

## Module Matrix at Audited Commit

| Module | Documented feature scope | State at audited commit | Primary evidence |
|---|---|---|---|
| Core Enterprise | Tenant, Branch, Identity, Users, Roles, Permissions, Membership, context | Implemented | platform/authentication/authorization services, tenant/branch/RBAC routes, migrations and integration tests |
| Sales | Quotation, Order, Delivery, Invoice, Return, Credit Note, Pricing, Discount, Reporting | Implemented bounded slices | quotation, order, delivery, invoice, sales-return, credit-note, pricing, discount and sales-reporting services |
| Procurement | Supplier, Requisition, Purchase Order, Receipt; broader RFQ/vendor invoice/return/analytics architecture | Bounded implementation | procurement service/routes/repositories/migrations |
| Inventory | Warehouse, stock, reservations, fulfillment/return, item master | Implemented bounded operational slice | inventory-service and item-master-service plus routes/repositories/migrations |
| Manufacturing | Machine/capability, process/routing, work order, task sheet, material requisition/issue, readiness, production, quality output, return, variance | Implemented execution slice | manufacturing-machine-service and manufacturing-execution-service plus routes/repositories/migrations |
| Finance | Accounting, receivables/payables, posting, financial controls | Architecture-defined; no full Finance application-service surface identified in this audit | Finance architecture + bounded integration contracts/ADRs |
| HR | Employee, organization, ERP access, recruitment, attendance, leave, payroll, statutory configuration, ESS, performance, training, compliance/ER, reporting | Bounded / Partial | `hr-service`, identity-provisioning-service, HR routes/repositories/migrations/frontend. Migration `0031_hr_optional_module` classifies HR as non-core for future tenant bootstrap without rewriting existing tenant grants; explicit tenant entitlement is required. No plan-to-module mapping is inferred. Backend CI [run 46820029261](https://github.com/Sachin-Salgar/ERP/actions/runs/46820029261) passed the entitlement/disable/re-enable PostgreSQL proof and all eight configured Browser E2E steps on `cd6cf4837083344d1c83ef83bc78f26ca728e5f3`. Migration `0032_workflow_source_module` gates HR-originated Workflow reads/actions while disabled and resumes access to retained state after re-enablement; Backend CI [run 46825928789](https://github.com/Sachin-Salgar/ERP/actions/runs/46825928789) passed 32 PostgreSQL integration files / 46 tests and all eight Browser E2E steps on `c006a51a97b319caa652ddfa41f69de13b0c615d`. HR-INT-WF-01 is now verified on implementation commit `a6f4cbf947a3e79b7bac4b07668623c383d6d244`; Backend CI [run 46834288060](https://github.com/Sachin-Salgar/ERP/actions/runs/46834288060) passed 33 PostgreSQL integration files / 54 tests and all eight Browser E2E steps. No migration was required; the shared UnitOfWork contract does not claim distributed atomicity. HR remains PARTIAL: Finance posting, ESS authorization, Projects/Assets application surfaces, approval-required recruitment, appraisal/training policies, compliance recurrence/resolution, HR-PAY-01, and statutory coverage remain open. |
| CRM | CRM/customer relationship and customer-facing sales support | Architecture-only in current backend service surface | CRM architecture |
| Quality Management | Specifications, inspections, sampling, NCR, CAPA, audits, supplier/customer quality, analytics | Architecture-only in current backend service surface | Quality architecture |
| Asset Maintenance | Asset registry, hierarchy, lifecycle, warranty/contracts, condition, maintenance, spares, resources, cost/KPIs | Architecture-only in current backend service surface | Asset Maintenance architecture |
| BI & Analytics | Reporting, dashboards, KPIs, analytical storage, self-service, forecasting, enterprise reporting, AI-assisted analytics | Architecture-only; operational reporting foundations exist elsewhere | BI architecture + module reporting services |
| Workflow/BPM | Canonical workflow definitions, versions, instances, tasks, decisions, delegation/escalation foundations | Implemented foundation; bounded integration | workflow-service, Workflow routes/repository, migrations, ADR-0043; Workflow is non-core and opt-in for new tenants. Application bootstrap and the database trigger enable only `is_core=true` modules; migration 0030 affects future tenants only. Workflow permissions are grouped under `workflow` by migration `0029_workflow_permission_module_group`. Migration `0032_workflow_source_module` derives and persists source-module ownership for approved Purchase, HR and Sales document types; reads/actions are filtered by the owning module's tenant entitlement, with retained state suspended during disablement and accessible again after re-enablement. Unknown legacy document types fail migration closed. Backend CI [run 46825928789](https://github.com/Sachin-Salgar/ERP/actions/runs/46825928789) passed 32 PostgreSQL integration files / 46 tests and all eight configured Browser E2E steps on `c006a51a97b319caa652ddfa41f69de13b0c615d`. |

**HR-PAY-SAL-01 update (2026-12-02):** Payroll calculation fails closed for
missing, partial-period, or overlapping salary assignments before payslip
replacement; payroll validation records blocking employee-specific issues and
payroll close rechecks assignment validity. Backend CI
[run 46941616825](https://github.com/Sachin-Salgar/ERP/actions/runs/46941616825)
passed PostgreSQL integration (34 files / 55 tests), including the assignment
validity, no-partial-write, validation, recalculation, and stale-close
assertions, plus all eight configured Browser E2E steps on exact commit
`56f634ecfa33ec432efc9627852fa295f5798c8f`. This bounded safeguard is verified;
HR remains PARTIAL overall.

**HR-REC-APP-01 update (2026-12-02):** HR requisition submission fails closed
without an active branch-specific Workflow definition; approval-disabled
behavior requires an explicit active definition. Flutter hides submission
without update permission and reports missing configuration. Backend CI
[run 46941616825](https://github.com/Sachin-Salgar/ERP/actions/runs/46941616825)
passed PostgreSQL integration (34 files / 55 tests) and all eight configured
Browser E2E steps on exact commit
`56f634ecfa33ec432efc9627852fa295f5798c8f`. The recruitment browser flow uses
an explicit no-approval policy; approval-required recruitment remains
unverified. Recruitment-specific approver task discovery/decision UX, and
rejection/cancellation policy, remain unresolved. No approval hierarchy is
inferred.

## Core Enterprise / Identity and Access

Core Enterprise owns the platform security and tenant boundary:

- Tenant lifecycle and tenant isolation.
- Branch lifecycle and branch working context.
- Identity and credentials.
- Tenant membership.
- ERP User records.
- Roles and permissions.
- User-role assignment.
- Branch access.
- Unified login and membership/context resolution.
- Session lifecycle.
- Authorization and module entitlements.
- Audit/security administration.

The authentication boundary is:

login identifier -> identity -> credential -> tenant membership -> ERP user -> roles/permissions/branch access

HR Employee is not the definition of an ERP User.

The current relationship is:

Employee -> optional identity_id -> Identity
Employee -> optional user_id -> ERP User

Therefore an ERP user can exist without being an HR employee. HR provisioning is a specialized employee-to-access operation and must not become a second identity system.

Canonical platform behavior covers account registration, password recovery, email verification, MFA/TOTP, refresh-token rotation, sessions, tenant membership, roles/permissions, branch access, access suspension/revocation/restoration, and audit logging.

## Sales

### Implemented working features

- Quotation: create, read/list, update, delete, lifecycle transition.
- Sales Order: create, read/list, update, delete, lifecycle transition, inventory reservation.
- Delivery: create, read/list, update, lifecycle transition.
- Invoice: create, read/list, update, lifecycle transition; issuance snapshots
  issue date, effective payment terms, and due date, which are displayed in the
  Flutter invoice views.
- Sales Return: create, read/list, update, inspect/approve/reject/process/close/cancel lifecycle; processed returns call Inventory using an idempotent stock-return contract.
- Credit Note: create, read/list, update, lifecycle transition.
- Pricing: create/list/get/update, item association, price resolution, lifecycle.
- Discount: create/list/get/update, discount resolution, lifecycle.
- Reporting: sales document summary reporting.
- Backend authorization, tenant/branch/financial-year context, optimistic version checks, audit, and transaction boundaries are enforced by the relevant services.

The Sales architecture correctly distinguishes broad target architecture from bounded implementation specifications. The quotation specification explicitly calls out architectural remediation before full compliance.

## Procurement

### Implemented working features

- Supplier create/list/get/update/delete.
- Purchase requisition create/list/get/update.
- Requisition submit/cancel/transition.
- Purchase Order create/list/get/update.
- Purchase Order submit/cancel/transition.
- Purchase receipt create/list/get/update.
- Receipt creation supports operation-key/idempotency semantics.
- Inventory is consumed through an explicit dependency contract.
- Purchase Order submission invokes the canonical Workflow/BPM service.
- Workflow completion transitions the Procurement-owned Purchase Order; Workflow does not own Procurement persistence.

Broader RFQ, supplier quotations, vendor invoices, vendor returns, three-way matching, procurement analytics, and vendor performance remain architecture capabilities unless separately implemented.

## Inventory

### Implemented working features

- Warehouse create/list/update.
- Stock listing.
- Stock receipt.
- Stock reservation.
- Reservation lookup by source.
- Reservation fulfillment by source.
- Reservation release.
- Reservation fulfillment.
- Stock return.
- Item Master through the separate Item Master service.
- Sales, Procurement, and Manufacturing consume Inventory through explicit application/domain contracts rather than direct persistence access.

Broader batch/serial traceability, valuation/costing, physical inventory/cycle counting, and advanced warehouse functions remain subject to their implementation state.

## Manufacturing

### Implemented working features

- Machine master.
- Tool master.
- Fixture master.
- Calibration records for machine/tool/fixture.
- Machine capability matrix.
- Product/process detail.
- Routing operations.
- Work order creation/listing.
- Work-order scheduling.
- Task-sheet status updates.
- Material requisition.
- Material issue.
- Machine/tool/fixture readiness gate.
- Production output punching with GOOD/REWORK/REJECT/RETURN outcomes.
- Quality output punching.
- Material return.
- Production variance records.
- Module enablement and fine-grained manufacturing permissions.
- Tenant/branch/financial-year authorization, audit, transactions, and optimistic/concurrency controls.

Manufacturing Work Order Scheduling currently uses its domain service without a configurable Workflow/BPM gate. ADR-0043 does not authorize a Manufacturing workflow profile; any future integration requires an explicit scope extension and a verified domain callback.

## HR

### Implemented working features

- Organization hierarchy: business units, divisions, departments, sections, teams, positions.
- Employee master and employment history.
- Employee skills and documents.
- Onboarding and exit lifecycle.
- Employee relations.
- Explicit Employee -> Identity -> ERP User access linkage.
- ERP access suspend/revoke/restore.
- Invitation/password lifecycle through canonical account-security services.
- Attendance punches, records, corrections, import/evaluation, finalization.
- Shifts, assignments, holidays.
- Leave types, policies, balances, ledger, requests, approval/cancellation/calendar processing.
- Payroll structures/components, employee salary, periods, runs, payslips, adjustments, loans, reimbursements.
- Payroll validation, calculation, close and reversal.
- Versioned statutory configuration.
- Recruitment requisitions/openings/candidates/applications/interviews/offers and accepted-offer onboarding.
- Performance management.
- Learning/training.
- Compliance.
- ESS.
- Workforce/reporting summaries.

Employee creation does not create ERP login automatically. Canonical platform access remains independent of HR employment.

HR does not contain a local approval engine. Approval-bearing HR processes use the canonical Workflow/BPM boundary.

## Finance

Finance remains authoritative for accounting persistence and financial posting semantics. HR, Sales, Procurement, Inventory, and other modules must not write Finance private tables directly.

Current repository evidence supports Finance as an architectural authority and integration boundary, but this audit did not identify a full Finance application-service/route implementation comparable to Sales, Procurement, Inventory, Manufacturing, or HR.

Finance documentation must therefore distinguish architecture, bounded integration contracts, and full module implementation.

## CRM, Quality, Asset Maintenance and BI

These architecture documents contain substantial target feature definitions. Their feature lists are authoritative target specifications, but current implementation must be demonstrated by corresponding service/API/frontend/test evidence.

### CRM target features

Customer relationship management, customer-facing sales support, opportunities/interactions and related CRM processes.

### Quality target features

- Quality specifications.
- Inspection planning/execution.
- Sampling plans.
- Acceptance quality control.
- Non-conformance.
- CAPA.
- Quality audits.
- Supplier/customer quality.
- Quality analytics.

### Asset Maintenance target features

- Asset registry/master.
- Asset hierarchy/location.
- Lifecycle.
- Warranty/service contracts.
- Condition monitoring.
- Maintenance planning/scheduling.
- Preventive/predictive/corrective/breakdown/emergency maintenance.
- Work orders.
- Spare-parts coordination.
- Resources/contractors.
- Maintenance cost/KPIs.

### BI & Analytics target features

- Operational/management reporting.
- Executive dashboards.
- KPI/scorecard management.
- Analytical storage.
- Self-service analytics.
- Enterprise reporting/distribution.
- Forecasting/predictive analytics.
- Enterprise search/knowledge discovery.
- AI-assisted analytics.

These capabilities must not be represented as current implementations until their code/API/frontend/test evidence exists.

## Workflow/BPM

### Current implementation

The repository contains one canonical WorkflowService and Workflow repository/contracts. Modules invoke it through application contracts.

The current foundation includes:

- Workflow definitions.
- Validation.
- Activation/version lifecycle.
- Tenant + branch scoping.
- Workflow instances.
- Approval tasks.
- Role-based approval assignment.
- Required approval counts in the current sequential-level model.
- Approve/reject/correction decisions.
- Requester self-approval prevention.
- Audit records.
- Idempotency/concurrency handling.
- Delegation persistence/API foundation.
- Escalation trigger/scheduling foundation.
- Notification integration hooks.
- Module callback/handler mechanism.

### Current bounded integration

Purchase Order is the authoritative end-to-end integration documented by ADR-0043.

Workflow must not directly mutate Procurement private tables. Procurement owns Purchase Order state; Workflow owns workflow state.

Manufacturing is not currently integrated with Workflow/BPM. Its previous unregistered scheduling call was removed because ADR-0043 does not authorize a Manufacturing profile; any future integration requires an explicit scope extension and a verified module callback.

## Cross-module rules

1. One canonical Workflow/BPM engine; modules do not create local approval engines.
2. The module owns business state; Workflow owns process/approval state.
3. Identity/User is independent of HR Employee.
4. Tenant is the security/data-isolation boundary.
5. Branch is a tenant-scoped authorization/working-context dimension, not a second tenant.
6. Frontend is never the security boundary.
7. Cross-module private tables are not directly accessed.
8. Finance owns accounting persistence and posting semantics.
9. Inventory owns stock state.
10. HR owns employee/HR state.
11. Configuration and statutory rules are data/configuration where the architecture requires it.
12. Historical business state remains auditable and deterministic.
13. Business rules remain in backend services, not frontend code.
14. Every implementation claim must be supported by code/API/test evidence.

## Documentation maintenance rule

For every implemented feature, the owning module documentation should record:

- business purpose;
- actor/permission requirements;
- lifecycle/status transitions;
- validation/invariants;
- data ownership;
- API/application contract;
- cross-module dependencies;
- transaction/idempotency/concurrency behavior;
- audit behavior;
- workflow behavior where applicable;
- frontend entry point where implemented;
- tests/evidence;
- known limitations and future extensions.

For every target feature that is not implemented, documentation must say Architecture/Target or Planned rather than implying current availability.

This catalog is the cross-module index; detailed business rules remain in the owning module specification.
