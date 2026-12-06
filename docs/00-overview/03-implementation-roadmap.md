# Implementation Roadmap

**Status:** Living implementation roadmap  
**Authority:** Architecture documents and Approved ADRs define the intended system; this document records what is actually implemented and what remains to be validated or built.

**Last reconciled:** 2026-12-06 (HR-LEAVE-014 Batch 1 accounting acceptance commit `17c73712` passed focused canonical PostgreSQL, full backend unit, typecheck, lint, build, migration-recovery, Flutter analysis, and focused HR Flutter checks. Backend CI run [47659776994](https://github.com/Sachin-Salgar/ERP/actions/runs/47659776994) first exposed a duplicate empty-valued leave-type dropdown; follow-up commit `b9ce881c` fixed it and passed 42 focused Flutter HR tests and analysis. Backend CI run [47665665318](https://github.com/Sachin-Salgar/ERP/actions/runs/47665665318) then exposed the browser test entering `1` into an hourly-start field. Commit `c21a7590` corrected the test, and Backend CI run [47669661977](https://github.com/Sachin-Salgar/ERP/actions/runs/47669661977) passed PostgreSQL integration and the HR leave Browser E2E step. The overall Browser E2E job failed later in the unrelated HR recruitment workflow waiting for `Requisition submitted for approval`; browser artifacts were uploaded. HR-LEAVE-014 remains in progress pending remaining audit closure, and the separate minimum-staffing policy remains unresolved.)
**Branch:** `main`

## Status definitions

- **COMPLETED** — implementation exists and repository/CI evidence supports completion for the stated scope.
- **IMPLEMENTED — VALIDATION PENDING** — implementation exists, but required end-to-end, security, or operational validation remains.
- **PARTIAL** — meaningful implementation exists, but material capability remains incomplete.
- **PENDING** — not implemented in the current repository.
- **BLOCKED** — validation/implementation is currently blocked by a known issue.
- **DEFERRED** — intentionally outside the current sequence.

## 1. Architecture baseline

The system is a **layered modular monolith** with Flutter clients, REST API, backend services, repositories/data access, and PostgreSQL.

The current consolidated identity and tenancy authority is **ADR-0042**. The
platform is the system administration boundary; Tenant is the security,
authorization, data-isolation, and PostgreSQL RLS boundary; Branch is the only
business subdivision below Tenant. Unified login resolves zero, one, or multiple
usable tenant/platform contexts. Multiple contexts require login-time selection;
post-login tenant switching remains unsupported.

**ADR-0042 is Approved architecture. Phase 1 backend implementation is complete
for identity-wide usable-context resolution, pending-selection challenges, and
context-specific session issuance. Phase 2 Flutter integration is also complete,
including direct tenant/platform routing and pending context selection.**
Deployment hostname, frontend URL, client-supplied tenant ID, and deployment
configuration are not tenant authorities.

PostgreSQL RLS remains the database isolation boundary, with trusted server-side tenant context established transaction-locally.

The old host/deployment **TenantResolver is retired** and is not a current implementation target.

## 2. Current checkpoint

**Current phase:** Unified Login Phase 1 backend and Phase 2 Flutter integration
are complete. The bounded Audit Query / Read API slice is implemented and
validated. The approved Workflow/BPM foundation is implemented through the
bounded Procurement Purchase Order integration and the HR/Sales document
profiles authorized by ADR-0043. HR workflow requester self-approval,
Workflow read-permission alignment, and HR-E2E-10 payroll close acceptance are
verified; the user-approved application-to-opening policy is implemented and
locally PostgreSQL-verified, while HR-E2E-09 remains partial because
approval-required recruitment task UX is incomplete. The 2026-12-02 branch audit found that Workflow permissions
were grouped under Core despite a distinct non-core Workflow module; migration
0029 and regression assertions correct the grouping. The selected new-tenant
default is to enable only catalog modules marked `is_core=true`; optional
modules require explicit tenant entitlement, with no plan-to-module mapping
inferred. Application bootstrap, the database trigger, and the custom-tenant
seed path now follow this policy. Migration 0030 changes future bootstrap
behavior only; existing tenant grants remain untouched. The approved HR
architecture requires HR to be optional. Migration 0031 corrects HR's catalog
classification without changing existing grants; future tenants therefore
receive core modules only, while HR and Workflow require explicit tenant
entitlement. Backend CI run
[46820029261](https://github.com/Sachin-Salgar/ERP/actions/runs/46820029261)
passed the new PostgreSQL entitlement proof and all configured Browser E2E
steps on commit `cd6cf4837083344d1c83ef83bc78f26ca728e5f3`.
HR Browser
E2E test data uses run-specific keys and assertions scoped to each test's own
records. ADR-0010 now explicitly establishes the selected core-only default,
the absence of plan-derived grants, preservation of existing tenant grants,
and policy review when `is_core` changes. A unit regression also verifies that
ordinary module management rejects disabling a core module. Tenant module
management now writes through the existing executor connection while retaining
the authenticated tenant RLS context; an absent optional entitlement can be
explicitly enabled, and disabling updates only an existing grant. At that
earlier 2026-12-02 checkpoint, local quality, typecheck, 249 unit tests, build,
and migration-recovery verification passed; local PostgreSQL integration was
not configured. Backend CI
[run 46805812106](https://github.com/Sachin-Salgar/ERP/actions/runs/46805812106)
passed on `a599e78b844f9d3edfae77d05e72e8da4156327a`: quality/typecheck/unit/
build/Docker, both dependency audits, PostgreSQL 18 integration (31/31 files,
45/45 tests), and Browser E2E all passed. The PostgreSQL suite verified the
core-only defaults, Workflow permission grouping, explicit Workflow enable/
disable behavior, and HR tenant/branch authorization. Browser E2E executed the
admin, limited-user, navigation-matrix, and five HR workflows, including the
scoped recruitment persistence checks. The production image upgraded
`libcrypto3` and `libssl3` from `3.5.9-r0` to `3.5.10-r0`; Trivy reported no
security findings, including neither CVE-2026-107494 nor CVE-2026-124709.
The earlier scan-blocked runs are superseded by this verified run. HR and Sales
remain partial modules.

Testing and database-target procedures are defined in the [Testing and Database
Safety Standard](../04-backend/24-testing-and-database-safety-standard.md). This
reference does not change roadmap priorities or validation statuses.

### Historical validation evidence captured on referenced refs

The entries in this subsection are historical evidence from the explicitly
named branches and commits. They are useful implementation history, but they
must not be interpreted as validation of current `main` unless the referenced
commit is an ancestor of the audited `main` revision and the cited workflow run
validates that exact commit. The former `chore/adr42-self-hosted-deployment`
branch has been deleted; references to it below are historical provenance only.

- Audit branch `ai/audit-fixes-2026-09` adds the documented `erp_app` bootstrap
  before migrations, standardizes integration CI on Node 22 and `npm ci`,
  seeds active local password credentials for both E2E identities, and aligns
  ADR-0042 challenge snapshots and canonical context ordering with the domain
  contract.
- On the audit branch, `npm ci`, `npm run typecheck`, `npm run build`,
  `npm run lint -- --no-fix`, `npm run db:verify-recovery`,
  `npm run test:unit`, the focused migration/security integration tests,
  `flutter analyze`, and the full Flutter test suite pass. The full
  PostgreSQL integration suite remains unavailable against the configured
  shared local database because it contains invalid stale identity data and
  encounters concurrent RLS setup updates; no database was modified to bypass
  those failures.
- GitHub Actions integration run **34677762985** on the audit branch passed
  database setup, migrations, fixture seeding, backend startup, admin E2E,
  limited-user E2E, and browser navigation matrix E2E. AI Workflow Validation
  run **34677763002** also passed.
- Subsequent audit commits `495b448` and `9a1776b` corrected release-test
  database URL resolution and provisioned the non-login, non-superuser,
  non-RLS-bypassing `erp_app` role in every remaining backend integration
  workflow. GitHub Actions integration run **34678706337** and AI Workflow
  Validation run **34678706323** both passed on commit `9a1776b`.
- The ADR terminology audit confirms `Approved` as the only authoritative
  binding status vocabulary. ADR-0025 through ADR-0039 are now indexed with
  canonical statuses and explicit scopes. ADR-0032's `Approved` status was
  confirmed by the repository owner; its 2026-09-05 date is supported by the
  original feature/ADR commit, and its scope is taken from the decision text.
  ADR-0043 and Approved ADR-0044 are indexed; ADR-0045 is the next available
  identifier.
- `npx vitest run tests/integration/authentication-flow.test.ts tests/integration/rbac-role-permissions.test.ts --reporter=basic` → exit code 0 on the current `main` branch.
- ADR-0041 defines the branch working-context and authorization model. The
  historical feature-branch implementation passed unit, typecheck, lint, build,
  and diff validation; database-backed branch authorization proof remained
  pending at that historical checkpoint. Do not interpret that entry as
  validation of current `main` without exact-commit evidence.
- The bounded Audit Query / Read API uses the existing
  `/api/v1/security/audit-logs` route and `security.audit_log.read` permission,
  adds repository-backed tenant-scoped filtering for actor, action, resource,
  correlation ID, and timestamp range, deterministic timestamp/ID ordering, and
  page/page_size pagination. Unit tests, the PostgreSQL audit atomicity/RLS
  integration test, typecheck, build, lint, AI workflow validation, repository
  scanning, and `git diff --check` pass. No migration was required because the
  existing audit query indexes cover the approved filters.
- ADR-0043's bounded Purchase Order workflow integration adds branch-specific
  versioned configuration, workflow instances/levels/tasks/decisions,
  delegation, durable escalation state, Procurement integration, platform
  configuration permission, API routes, PostgreSQL RLS, and focused unit tests.
  Typecheck, build, lint, unit tests, migration-role fidelity, and Purchase API
  integration tests pass. Broader workflow-specific PostgreSQL proofs remain
  validation pending.
- GitHub Actions run **33486274877**, workflow `CI - Integration Tests (Postgres)`, commit `8dd4d17edd3f050a66c1bd2c25e47597fda21a95` → **success**.
- The successful CI run completed the Postgres setup/migration/fixture/backend startup path and both Flutter Web E2E steps: **Run admin E2E test → success** and **Run limited-user E2E test → success**.
- This CI run validates the repository-controlled test environment; it does not use or depend on future managed deployment configuration.
- Historical browser validation residual: run `33948006417` failed after
  navigation assertions with a Flutter teardown exception. Backend CI run
  [46467712023](https://github.com/Sachin-Salgar/ERP/actions/runs/46467712023)
  later passed the navigation assertions while the harness still filtered that
  exception; at that point the teardown issue was not proven fixed. Follow-up
  commit `0b118037d5e860154cdbf56fdb116d53bb6e69f9` removes the exception
  suppression and explicitly unfocuses login fields before submission.
  Backend CI run
  [46490828886](https://github.com/Sachin-Salgar/ERP/actions/runs/46490828886)
  then passed the browser navigation matrix with `All tests passed` and no
  `FocusManager` exception. The teardown issue is resolved for this covered
  flow; browser forward and representative desktop/tablet/mobile widths are now
  covered. Real browser reload restoration remains a separate residual.
- ADR-0042 consolidated identity/tenancy zero-state acceptance passed against a temporary local PostgreSQL database: all migrations from zero, production bootstrap CLI, platform and tenant HTTP authentication/context, tenant isolation, platform-to-tenant separation, membership revocation, audit attribution, and audit-failure rollback.
- Focused ADR-0042 proof on `audit/strict-architecture-proof-20260908`: `npx vitest run --config vitest.integration.config.ts tests/integration/authentication-flow.test.ts tests/integration/authorization-flow.test.ts tests/integration/phase2-platform-security.test.ts tests/integration/zero-state-platform-acceptance.test.ts tests/integration/tenant-rls.test.ts tests/integration/custom-tenant-seed.test.ts --reporter=basic` → **6 files / 9 tests passed**. The zero-state test now resolves its temporary database through the administrative integration configuration rather than application `DATABASE_URL`.
- `npm run typecheck`, `npm run lint -- --no-fix`, `python tools/ai/validate_ai_workflow.py`, `python tools/ai/repository_scanner.py`, `npm run db:diagnose`, and `git diff --check` passed for this proof run.
- Machine-derived permission inventory passed with zero catalog-only or missing enforcement references.
- Phase 4C seed cleanup now uses Tenant → Branch fixtures only; targeted seed lint and JavaScript syntax validation pass. The custom-tenant integration test remains blocked before test execution by migration `0009_tenant_branch_architecture.sql` failing with `ON CONFLICT DO UPDATE command cannot affect row a second time`.
- Unified Login Phase 1 backend: commit `a0b20b8442853923f368da1749bc67977dba22ea`; serialized PostgreSQL integration suite passed with 21/21 files and 30/30 tests.
- Unified Login Phase 2 Flutter integration: commit `97dfcb9da058c4ebedeae1acc33d683eec66e964`; Flutter analyzer, 86 Flutter tests, formatting, Flutter Web release build, repository typecheck/lint/build, 159 unit tests, migration-recovery verification, AI workflow validation, and diff checks passed.

### Implemented

- Production Flutter Web login against deployed backend/database.
- Unified Login establishes direct tenant or platform sessions for exactly one usable context and uses server-authorized pending selection for multiple contexts; Phase 1 backend and Phase 2 Flutter integration are complete under ADR-0042.
- Platform administrator operator bootstrap (`scripts/platform-admin.ts`) and separate platform-session authorization are proven; the custom tenant seed does not create a platform administrator.
- Tenant-scoped authentication/session context derived from trusted server state.
- TenantContext and PostgreSQL transaction-local tenant context infrastructure.
- PostgreSQL RLS integration coverage for tenant isolation/rollback/pool context behavior.
- Branch and user administration backend/API surfaces under the Platform → Tenant → Branch architecture.
- Flutter tenant, branch, user, role, permission, dashboard, and authentication surfaces.
- Backend RBAC and permission enforcement.
- Flutter permission state, permission-aware navigation and route guards.
- Module enablement enforcement.
- Responsive admin UI foundation based on the adopted upstream responsive admin template direction.
- Poppins typography and Material 3-based theme foundation.
- Project-wide light/dark theme switching.
- Persistent authenticated application shell with responsive sidebar/top bar.
- Canonical Flutter Web Router 2.0 navigation implementation with shared route metadata, persistent content navigation, authorization-aware route gates, and controlled not-found handling.
- Deterministic Postgres-backed CI environment for backend integration and Flutter Web E2E login/dashboard validation.
- Customer foundation and HTTP API vertical slice, including tenant-scoped persistence, RLS, authorization, soft delete, audit, pagination, validation, and dedicated API integration coverage.
- Customer Flutter frontend vertical slice, including CRM navigation, permission/module-aware routing, authenticated CRUD screens, server-side search/pagination, soft-delete confirmation, and focused service/routing tests.
- Bounded Purchase module backend and Flutter navigation vertical slice, including supplier soft-delete, requisition/order lifecycle actions, receipt-to-Inventory integration, purchase permissions/module registration, tenant RLS, optimistic versioning, and migration recovery governance.

### Remaining work and residuals

- The authenticated browser navigation matrix passed without exception
  suppression in Backend CI run
  [46490828886](https://github.com/Sachin-Salgar/ERP/actions/runs/46490828886)
  on commit `0b118037d5e860154cdbf56fdb116d53bb6e69f9`. The later matrix
  also expands browser forward and representative desktop/tablet/mobile
  width validation. Real browser reload/session restoration remains covered
  by the AuthService restoration unit proof and must not be inferred solely
  from navigation assertions.
- No authoritative retention or cleanup period is defined for expired or
  consumed `pending_login_challenges`; lifecycle policy remains a documentation
  and governance gap, so no purge mechanism has been invented.
- Production deployment and operational security evidence remains deferred; the current development target is Vercel Flutter Web with a self-hosted backend and PostgreSQL on the developer's machine.
- The frontend connectivity correction was pushed to `main` as
  `4bf68885`. Live browser verification on 2026-12-05 confirmed the deployed
  Flutter application requested
  `https://erp-api.salgar.in/api/v1/bootstrap` successfully (HTTP 200); login
  CORS preflight returned HTTP 204, and a credential-free login probe reached
  the endpoint and returned HTTP 400. The live bundle contains the configured
  API origin and no legacy hostname or duplicated prefix. This follow-up adds
  approved ADR-0045, removes the implicit localhost fallback, enforces HTTPS
  for Release builds and Vercel Production and Preview, and allows
  per-deployment HTTPS origins. Persisted authentication state is bound to its
  canonical API origin; startup and request guards clear mismatched sessions.
  The local release bundle was built with the current production origin and
  contains the expected origin and bootstrap/login paths, with no legacy
  hostname, localhost endpoint, or duplicated API prefix. The full Flutter
  suite (146 tests), Vercel URL validation tests (4), analysis, formatting,
  `git diff --check`, and the release build passed at that point. A subsequent
  security-hardening pass added refresh/logout and login-persistence race
  protection plus verification of the pinned Flutter SDK archive. Revalidation
  passed the full Flutter suite (150 tests), analysis, formatting, Vercel URL
  validation tests (4), Bash syntax and checksum acceptance/rejection checks,
  and `git diff --check`. A direct local Flutter Web release build with the
  production API origin passed after these final changes; the generated bundle
  contains the configured origin and bootstrap/login paths, with no legacy
  hostname, localhost endpoint, or duplicated prefix. The Vercel script itself
  was not run, avoiding its SDK download/install path. Windows and Android
  setup remain future work; no production settings or deployment were changed.
  The subsequent ADR-0045 review remediation adds authentication-operation
  generations for login, context selection, refresh, logout, and origin changes;
  transactional session-state markers and a durable cleanup tombstone; complete
  deletion attempts with aggregated storage failures; and bounded five-second
  storage waits that quarantine late writes and fail closed. Regression coverage
  now includes late login/context responses after logout, token/origin write and
  deletion failures, incomplete-cleanup startup, refresh rotation failure, and
  a permanently stalled write. The Vercel build now discards any cached Flutter
  installation and verifies the pinned 3.47.1 archive SHA-256 before extraction;
  isolated shell fixtures cover verified install, cached executable replacement,
  checksum mismatch, and failed download. Final validation passed all 161
  Flutter tests, `flutter analyze`, the Dart formatting check, all five Vercel
  URL tests, Bash syntax and installer fixtures,
  `git diff --check`, and a local Production-origin Web release build. The
  generated bundle contains
  `https://erp-api.salgar.in`, with no localhost or duplicated `/api/v1` prefix.
  The Vercel build script and any deployment were not run; production settings
  remain unchanged. HR-ATT-05 row-repair/rejection contract inspection remains
  the immediate next implementation task.
- Full business-module implementation.

## IMMEDIATE NEXT IMPLEMENTATION TASK

**Current continuation and resume point — 2026-12-05 (HR-ATT-05 row inspection):**
The prior HR-EMP-02 work and its field-level authorization proof are complete
for this slice but remain partial overall: configurable field ownership,
change requests, and complete history are unresolved. ESS document access
remains blocked by the missing shared storage binding and publication
lifecycle. The attendance-import row list previously used nullable-employee
branch scope, which allowed invalid rows with `employee_id IS NULL` to appear
in another authorized branch. Row access is now derived from the owning
tenant/branch batch, row lists require a batch filter, and generic row
mutations are blocked outside preview/commit. List/detail reads are audited;
the Flutter attendance workspace displays batch-specific row status and
validation outcomes behind the row-read permission. Verification on the
canonical `newerp_test` harness passed the HR lifecycle integration test (1
file / 1 test), HR service-security unit tests (1 file / 16 tests), Flutter HR
screen/service tests (2 files / 41 tests), Flutter analysis, backend typecheck,
build, targeted lint/format checks, and `git diff --check`. No migration or
development-database write was required. HR-ATT-05 remains partial: row repair
and rejection workflows, broader reconciliation, and optional provider
adapters remain. Next, inspect the approved row repair/reject contract; do not
invent one if the implementation specification does not define its lifecycle.

**Current branch update — 2026-12-04 (D-03 fail-closed implementation and local PostgreSQL verification):**
No approved tenant-scoped, versioned attendance/payroll policy schema or
explicit applicable-version input exists. Payroll calculation, validation,
submission, approval, statutory calculation and close now fail closed; the
missing-policy reason is persisted in payroll validation results and immutable
audit events. Generic HR updates cannot set payroll validation status or
calculated totals, and calculation creates/replaces no payslips. The
authorized dedicated local PostgreSQL integration tests verify those guards,
case access, employee-context revocation and compliance-expiry idempotency;
migrations `0039` and `0040` are applied on that target. Generic leave-balance
and transaction writes are also blocked; the controlled initialization,
accrual, approved-leave and encashment paths remain responsible for ledgered
changes. The configured
policy's ownership, version/effective-date rules, attendance inputs and
calculation behavior remain a genuine external policy contract; do not infer
or implement formulas until approved. HR-PAY-SAL-01 is partial while this
earlier gate blocks salary-specific calculation and close verification.
The current worktree's `hr-ess-authorization.test.ts` also passes on the
verified local integration target; focused Flutter HR screen/service tests
(23 tests) and `flutter analyze` pass. This does not resolve the approved
employee-document or binary-payslip gap: no HR document download is enabled
because there is no bound file/publication lifecycle. No Browser E2E or CI run
covers the current uncommitted worktree.

**Current continuation update — 2026-12-04 (authorized local validation):**
The integration configuration was confirmed in sanitized form as local mode,
targeting `newerp_test`, with migrations enabled; the canonical integration
setup applied pending migrations `0039`–`0041`. No development database,
standalone migration command, alternate environment file, or database
provisioning was used. The following focused PostgreSQL-backed tests passed:
`hr-domain-lifecycle.test.ts` (rerun after adding an assertion that the
persisted application references the selected opening and derives its
requisition), `hr-authorization-proof.test.ts`,
`hr-ess-authorization.test.ts`, `hr-module-proof.test.ts`,
`hr-workflow-replay.test.ts`, `hr-leave-workflow-idempotency.test.ts`, and
`tenant-rls.test.ts`. These verify the opening eligibility/link, case access,
context-specific employee access and rejoin chronology, direct-versus-indirect
manager scope, compliance expiry occurrence idempotency, payroll fail-closed
behavior, HR optional-module behavior, workflow replay and tenant RLS slices.

Backend typecheck, lint, formatting, build, migration-recovery verification
(42 migration records), and all 414 unit tests pass. Focused Flutter HR
screen/service tests (23), `flutter analyze`, and the Flutter Web release
build pass. No Browser E2E or CI run validates the current uncommitted
worktree. HR-REC-06 remains unverified in a browser; HR-REC-02/04, HR-ESS-01,
case access, and D-03 remain partial for the outstanding lifecycle, document,
policy, and external-contract gaps recorded in the HR specification.

**HR organization continuation — 2026-12-04:** The current worktree adds
permission-filtered organization resources, paginated department/position
hierarchy views, and parent-reference inputs for department and position
creation. Server-side search is supported, and no records are requested when
the user lacks organization read permissions. A regression test proves that
cross-branch department parent references are rejected. Organization
create/edit/deactivation actions are permission-gated, and audit events are
written in the data transaction. PostgreSQL coverage verifies department
lifecycle audits and preserved inactive rows for hierarchy resources.
Validation passed: 29 focused Flutter HR tests,
`flutter analyze --no-pub`, and the canonical PostgreSQL lifecycle integration
test (1 file, 1 test against `newerp_test`). No migration was required. These
slices do not complete HR-ORG-01/02: scoped parent pickers, configurable
hierarchy, vacancy/headcount workflows, effective-dated reorganization, and
Browser/CI acceptance remain outstanding. The previously recorded next step
of safe future-effective transfer processing remains unresolved; its runtime
execution contract must be established before applying a future assignment.

**Historical branch update — 2026-12-02 (HR-PAY-SAL-01 PostgreSQL-verified; HR-REC-APP-01 core safeguard CI-verified):**
Payroll calculation now rejects an active employee unless exactly one salary
assignment covers the complete payroll period. Missing, partial-period, and
overlapping assignments are reported before existing payslips are replaced;
payroll validation records blocking employee-specific issues and close
rechecks assignments. No proration or zero-pay policy is inferred. Regression
coverage includes the API validation response, invalid assignment cases,
unchanged draft payroll state, validation failure, and stale-assignment close
rejection. Backend CI [run 46941616825](https://github.com/Sachin-Salgar/ERP/actions/runs/46941616825)
passed PostgreSQL integration (34 files / 55 tests) and all eight configured
Browser E2E steps on exact commit
`56f634ecfa33ec432efc9627852fa295f5798c8f`. This verifies the salary-assignment
guard on isolated PostgreSQL 18; the local database setup issue remains an
environment limitation and was not worked around.

HR requisition submission now fails closed without an active branch-specific
Workflow definition; an explicitly approval-disabled definition remains the
opt-in path to proceed without human approval. The Flutter submit action is
permission-gated and reports missing configuration. Backend CI
[run 46941616825](https://github.com/Sachin-Salgar/ERP/actions/runs/46941616825)
passed PostgreSQL integration and all eight configured Browser E2E steps on
the exact commit above. The recruitment Browser E2E configures an explicit
approval-disabled policy and verifies the supported lifecycle; this does not
verify an approval-required path or approver task UX. The Workflow API exposes
instances by document filter and decisions by known IDs, but has no
assignee-scoped task inbox; do not substitute a broad instance list.
Rejection/cancellation policy and task-discovery contracts remain unresolved;
no approval hierarchy or policy has been invented.

**Next implementation:** Continue with independent, documented HR gaps while
keeping HR-REC-APP-01 and D-03 payroll work partial. Approval-required recruitment acceptance needs
an authorized task-discovery/decision surface and defined rejection,
cancellation, and approver-policy contracts before it can be claimed complete.

**Current branch update — 2026-12-02 (CI validated):**
Workflow permission grouping is aligned with the separate `workflow` catalog
module through the seed correction, additive migration
`0029_workflow_permission_module_group`, and permission-inventory/module-gate
regression assertions. HR Browser E2E business identifiers are run-specific,
UI actions target test-owned records, and negative/persistence assertions are
scoped to records created by the current test; PostgreSQL persistence checks
and CI ordering remain intact. The selected default enables only modules whose
catalog row has `is_core=true`; optional modules require explicit entitlement,
and subscription plans remain unmapped. Application bootstrap, trigger
behavior, and manual tenant seeding now align. Additive migration
`0030_core_only_tenant_module_defaults` affects future tenants only and does
not rewrite existing entitlements. HR and Workflow are non-core; HR became
optional through migration `0031_hr_optional_module`, which changes only the
catalog flag and preserves existing grants. The CI E2E fixture explicitly
grants HR while leaving its catalog classification optional. Backend CI
[run 46820029261](https://github.com/Sachin-Salgar/ERP/actions/runs/46820029261)
passed on `cd6cf4837083344d1c83ef83bc78f26ca728e5f3`: 31 PostgreSQL
integration files / 45 tests, all eight configured Browser E2E steps, and the
quality/typecheck/unit/build/Docker/security-audit jobs. The new proof covers
bootstrap exclusion, employee-independent ERP registration/login, access to
other entitled modules, Finance posting replay, and HR enable/disable/data
retention/re-enable. Local PostgreSQL execution was unavailable because
`TEST_DATABASE_URL` is not configured. Migration recovery verification,
typecheck, lint, unit tests, and build pass locally. Full Finance, Projects,
and Assets workflows remain unavailable in the current application surface.

The approved source-module isolation decision is implemented by additive
migration `0032_workflow_source_module.sql`: Workflow ownership is derived
server-side from the ADR-0043 Purchase, HR and Sales document profiles and
persisted across definitions, versions and instances. Reads and actions are
gated by the source module's tenant entitlement. Disabling HR hides and
suspends its Workflow records without changing their state; re-enabling HR
restores access. Unknown legacy document types fail migration closed instead
of being assigned an inferred owner. Backend CI
[run 46825928789](https://github.com/Sachin-Salgar/ERP/actions/runs/46825928789)
passed PostgreSQL integration (32 files / 46 tests) and all eight configured
Browser E2E steps,
along with quality/typecheck/unit/build/Docker and dependency audits, on
`c006a51a97b319caa652ddfa41f69de13b0c615d`. Local PostgreSQL execution remains
unavailable because `TEST_DATABASE_URL` is not configured. At that entitlement
checkpoint HR-INT-WF-01 remained open; its subsequent implementation and
validation are recorded immediately below.

**HR-INT-WF-01 — COMPLETED (bounded HR submission path):** HR submission,
Workflow instance/tasks, HR submitted-state update, workflow submission audit,
and escalation scheduling now run through the established shared PostgreSQL
`UnitOfWork`. A failed operation before commit rolls back both domains;
post-commit retry/restart reconciles the existing operation key and pinned
workflow version without duplicate instance, audit, escalation job, or business
transition. Workflow decision callbacks and their HR lifecycle effects share
the UnitOfWork; duplicate decision replay does not repeat the callback or
notifications. Tenant, branch, and HR source-module entitlement checks remain
enforced. No migration was required. Backend CI
[run 46834288060](https://github.com/Sachin-Salgar/ERP/actions/runs/46834288060)
passed on the exact implementation commit
`a6f4cbf947a3e79b7bac4b07668623c383d6d244`: PostgreSQL integration (33 files /
54 tests, including all 8 cases in
`tests/integration/hr-workflow-transaction.test.ts`), all eight configured
Browser E2E steps, quality/typecheck/unit/build/container checks, and both
dependency audits. Local PostgreSQL execution remains unavailable because
`TEST_DATABASE_URL` is not configured.

This is atomicity within the existing shared PostgreSQL transaction, not a
distributed transaction across independent databases/services and not a new
outbox or background recovery worker. The guarantee depends on these operations
continuing to use the same pool and ambient tenant-scoped UnitOfWork.

**HR-ESS-01 — IN PROGRESS (BUSINESS DECISIONS APPROVED):** The user-approved
employee-vs-HR route/permission separation and employee-visible field rules are
recorded in Section 21.12 of the authoritative HR architecture. Separate ESS
endpoints, identity-linked own-record resolution, field filtering/masking,
manager direct-report endpoints, audit hooks, permission migration `0033`, and
Flutter navigation are implemented. The explicit payslip release/withdrawal
slice adds tenant policy, immutable release history, ESS visibility filtering,
and tenant/branch Workflow configuration through migration `0035`.
Backend CI
[run 46872589509](https://github.com/Sachin-Salgar/ERP/actions/runs/46872589509)
passed on exact commit `738d61b2a1885eba341861c9249ef13efd39035f`, including
PostgreSQL 18 integration (34 files/55 tests) and all eight configured Browser
E2E steps. Backend CI
[run 46941616825](https://github.com/Sachin-Salgar/ERP/actions/runs/46941616825)
passed on exact commit `56f634ecfa33ec432efc9627852fa295f5798c8f`: PostgreSQL
integration (34 files/55 tests), the fresh-database migration-role fidelity
test, and all eight configured Browser E2E steps, including HR payroll,
business, leave, recruitment and employee-lifecycle flows. The run applied
migrations `0037_hr_payslip_correction_versions` and
`0038_hr_payslip_correction_app_grants`. Frontend CI
[run 46944841717](https://github.com/Sachin-Salgar/ERP/actions/runs/46944841717)
on the same commit passed formatting, analysis, 107 Flutter tests and the Web
release build.
The isolated PostgreSQL target is configured at `127.0.0.1:5433/newerp_test`.
The focused HR ESS integration test was attempted with migration setup skipped
to avoid the setup's PostgreSQL-role changes; fixture initialization stopped
because the database catalog lacked the HR module. No migrations or PostgreSQL
roles were changed. The previous exact-commit CI evidence below is therefore
not verification of the newly added direct/indirect-report and document-denial
assertions. In the local worktree, payroll correction/version UI and ESS display/request protections
pass focused Flutter tests and `flutter analyze`; their Flutter unit/widget
coverage is included in Frontend CI run
[46944841717](https://github.com/Sachin-Salgar/ERP/actions/runs/46944841717).
The payslip correction Browser E2E is now verified in Backend CI
[47030179930](https://github.com/Sachin-Salgar/ERP/actions/runs/47030179930)
on exact commit `d087f009237e85131658fdc7143a8382aa980ac8`. Its PostgreSQL
integration suite and migration-role fidelity test passed, as did all eight
configured Browser E2E steps, including payroll correction: the flow sets an
explicit release policy through the authenticated API, releases the original,
creates a display-only replacement, confirms v2 remains pending while v1 is
current and the amounts are unchanged, then explicitly releases v2 and checks
both versions and release history. Local Flutter widget tests (14 HR screen
tests) and `flutter analyze` pass; the new commit did not run Frontend CI.
Do not mark HR-ESS-01 complete: employee-visible document access/download and
remaining authorization acceptance remain open. The manager policy is direct
reports only, using the explicit employee-manager relationship;
department/team/indirect scope is not authorized. The employee document
visibility policy was approved on
2026-12-03, but the current HR document record has no bound stored-file ID or
publication/revocation lifecycle, and File Storage has no registered HTTP
upload/download routes or HR access-policy wiring. No ESS document category is
currently exposed for file view/download; do not infer publication from
`ACTIVE`, approval, ownership, or a reference string.

The current working tree adds a read-only, permission-gated `/hr/manager`
direct-report screen using the existing branch-scoped endpoint. Its focused
Flutter test verifies the endpoint, rendered work fields and permission
denial; this mocked UI coverage does not verify database-backed
direct/indirect-report, tenant or branch authorization. The
`hr-ess-authorization.test.ts` manager-scope assertions have not been run
against this working-tree revision.
Cross-branch grants/revocations and tenant-RLS proof passed Backend CI
[46885375306](https://github.com/Sachin-Salgar/ERP/actions/runs/46885375306)
on exact commit `4b6cd72764fde2b601b6ca3ee4fb901974009212`, including
PostgreSQL integration and Browser E2E. Q29's replacement policy is now
Project Owner-approved; the existing
`hr_payroll_adjustments` table is only consumed by calculation and has no
authorized create/approval operation, so amount-changing corrections remain
blocked rather than bypassing payroll adjustment controls. Optional
release-specific Workflow/BPM approval is authorized by Approved ADR-0044.
Sachin Salgar approved it as Project Owner on 2026-12-02; no Architecture
Review Board approval or unanimity is asserted. ADR-0043's
workflow-configuration ownership was amended to Tenant Administrator-controlled
tenant RBAC. Workflow cancellation remains unimplemented; the approved generic
capability and actor authorization require implementation and verification.
The discussion remains tracked in
[#65](https://github.com/Sachin-Salgar/ERP/issues/65).
HR-E2E-09 recruitment approval policy/task UX, Finance posting, compliance
recurrence, and other HR policy gaps also remain open; HR remains PARTIAL.

**ADR-0044 approval:** Approved by Sachin Salgar — Project Owner on
2026-12-02. The Project Owner is the final approval authority under current
project governance; no Board approval or unanimity is claimed.

**ADR-0044 implementation checklist (audited 2026-12-02):**

| ADR-0044 criterion                                                         | Status                                                                                          | Evidence and remaining work                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| -------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. Governance approval before integration                                  | **APPROVED**                                                                                    | ADR-0044 is Approved by the Project Owner.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| 2. No additional approval by default; optional branch workflow             | **IMPLEMENTED — VERIFIED**                                                                      | PostgreSQL integration verifies the default path and tenant-configured `HR_PAYSLIP_RELEASE` through the shared profile map and authenticated tenant/branch Workflow configuration permission `workflow.configuration.manage`; exact-commit CI passed.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| 3. Payroll approval and closure prerequisites                              | **IMPLEMENTED — VERIFIED**                                                                      | PostgreSQL integration and Browser E2E verify payroll approval/closure gates; release rejects an ineligible payroll run.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| 4. Separate release action and permission                                  | **IMPLEMENTED — VERIFIED**                                                                      | Workflow callbacks validate eligibility and pinned version without publishing. PostgreSQL integration verifies explicit release after approval, required `hr.payroll.payslip.release`, and denial when an approver lacks that permission.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| 5. Separate withdrawal authorization/history                               | **IMPLEMENTED — VERIFIED**                                                                      | PostgreSQL integration verifies independent withdrawal authorization and append-only release/withdrawal history.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| 6. Version-specific correction/reissue release                             | **BACKEND POSTGRESQL + FLUTTER CI + CORRECTION BROWSER VERIFIED; FINANCIAL ADJUSTMENT BLOCKED** | Migrations `0037_hr_payslip_correction_versions` and `0038_hr_payslip_correction_app_grants` and immutable, reasoned, idempotent display-only replacement versions passed PostgreSQL integration CI run [46941616825](https://github.com/Sachin-Salgar/ERP/actions/runs/46941616825), 34 files/55 tests, on exact commit `56f634ecfa33ec432efc9627852fa295f5798c8f`; the test suite includes the fresh-database migration-role fidelity test. A corrected version requires its own version-pinned Workflow gate and explicit release, and ESS retains the prior released version until then. Frontend CI run [46944841717](https://github.com/Sachin-Salgar/ERP/actions/runs/46944841717) on the same commit passed 107 Flutter tests, analyzer, formatting and Web release build. Payslip correction/release Browser E2E passed in Backend CI [47030179930](https://github.com/Sachin-Salgar/ERP/actions/runs/47030179930) on exact commit `d087f009237e85131658fdc7143a8382aa980ac8`, including pending-version visibility, unchanged amounts, explicit release and retained history. Amount/calculation changes remain blocked until an authorized payroll-adjustment create/approval path exists. |
| 7. Authorization, tenant/branch scope, audit, idempotency, version pinning | **IMPLEMENTED — VERIFIED**                                                                      | Existing PostgreSQL integration verifies tenant authorization/isolation, permission revocation, audit/history, idempotency/replay, concurrency, and exact Workflow document-version pinning. Cross-branch grant/revocation, tenant-RLS proof, and migration `0036_user_branch_access_multi_branch` passed Backend CI [46885375306](https://github.com/Sachin-Salgar/ERP/actions/runs/46885375306) on exact commit `4b6cd72764fde2b601b6ca3ee4fb901974009212`. RLS remains tenant-only; branch isolation is application-enforced under ADR-0041.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| 8. Required security, replay, concurrency and PostgreSQL tests             | **BACKEND POSTGRESQL + FLUTTER CI + CORRECTION BROWSER ACCEPTANCE VERIFIED**                    | Backend CI [run 46941616825](https://github.com/Sachin-Salgar/ERP/actions/runs/46941616825) on exact commit `56f634ecfa33ec432efc9627852fa295f5798c8f` passed PostgreSQL integration (34 files/55 tests), including correction authorization, idempotent retries, competing requests, amount-field rejection, immutable version records, tenant RLS, configured approval before explicit release, permission revocation and ESS visibility. Frontend CI [run 46944841717](https://github.com/Sachin-Salgar/ERP/actions/runs/46944841717) passed 107 Flutter tests on the same commit. Payslip correction/release Browser E2E, the PostgreSQL suite and migration-role fidelity passed Backend CI [47030179930](https://github.com/Sachin-Salgar/ERP/actions/runs/47030179930) on exact commit `d087f009237e85131658fdc7143a8382aa980ac8`.                                                                                                                                                                                                                                                                                                                                                             |
| 9. Additive migration, recovery and rollback                               | **PARTIAL — MIGRATIONS 0035–0038 VERIFIED; EXPLICIT RECOVERY EXERCISE NOT RUN**                 | Migrations `0035`–`0038` passed PostgreSQL integration CI; migrations `0037`/`0038` also ran through the fresh-database production-equivalent migration-role test in run [46941616825](https://github.com/Sachin-Salgar/ERP/actions/runs/46941616825). CI's migration recovery-manifest validation passed. A separate rollback/recovery rehearsal was not run and must not be inferred; no destructive rollback was attempted. No document-profile migration is needed.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |

**Local validation evidence (2026-12-02):** Backend typecheck, lint, build,
unit tests (254 tests), migration recovery metadata verification, Docker image
build, and focused Flutter HR screen tests pass. PostgreSQL integration tests
were not run locally because `TEST_DATABASE_URL` is not configured; no local
database was created or substituted. Exact-commit GitHub Actions evidence:
Backend CI
[run 46872589509](https://github.com/Sachin-Salgar/ERP/actions/runs/46872589509)
passed on `738d61b2a1885eba341861c9249ef13efd39035f`. It passed PostgreSQL 18
integration (34 files/55 tests), all eight configured Browser E2E steps,
quality/typecheck/unit/build/container checks, dependency audits, container
vulnerability scan, and migration recovery-manifest verification.

**Configuration authority:** The Project Owner approved and ADR-0043 was
amended on 2026-12-02 so Tenant Administrators control grants and revocations
of `workflow.configuration.manage` through tenant RBAC. Implementation must
use existing tenant permission assignment, branch context, audit, and
effective-dated Workflow definition versions; it must not retain
platform-only configuration routing.

**Entitlement policy selected:** only catalog modules marked `is_core=true`
are enabled by default for newly bootstrapped tenants. Non-core modules require
explicit tenant-level enablement. No plan mapping is inferred from subscription
data or catalog presence. This policy does not alter existing tenant grants.
HR-SEC-06 records the decision and regression acceptance.

HR-E2E-11 — Compliance expiry sweep is verified in Backend CI
[run 46775132004](https://github.com/Sachin-Salgar/ERP/actions/runs/46775132004)
on commit `4cfe8695a231b310e0c0d810da457141c4e652e4`. HR-SEC-05 — compliance
sweep tenant and branch scope — is verified in Backend CI
[run 46777892002](https://github.com/Sachin-Salgar/ERP/actions/runs/46777892002)
on commit `118718f1fc701f48569bec7189ce411f5f823b87`. Local PostgreSQL
integration execution was unavailable because `TEST_DATABASE_URL` is not
configured; CI ran the proof against its isolated test database. D-02 now
defines expiry-occurrence identity and completion behavior; migration `0039`,
transactional conflict handling, and repeated/concurrent/changed-expiry
regression coverage are in the worktree pending PostgreSQL CI. Task-resolution
workflow and statutory/legal compliance remain unverified.

**Historical implementation gate — 2026-12-04, before authorized local PostgreSQL validation:** HR-INT-WF-01 is completed and CI-verified. The
2026-12-04 execution slice also addressed HR-EMP-10 context-specific access,
the HR-REC-06 finite-score Browser E2E failure, D-02 compliance occurrence
idempotency, and D-04 legal-entity catalog safety; these changes still require
CI verification. The user-approved case-level access policy is recorded in
Section 23.15. Its migration `0040_hr_case_access_control.sql`, backend
authorization/assignment paths, and focused regression coverage are now in
progress. Safe local validation now passes: `pnpm run typecheck`,
`pnpm run lint`, `pnpm run format:check`, `pnpm run build`,
`pnpm run test:unit` (67 files/413 tests), `pnpm run db:verify-recovery`
(41 migrations), and `git diff --check`. The new PostgreSQL authorization,
RLS, migration-application and concurrency cases have not run; local database
operations remain unauthorized, so this slice is not verified. Obtain
PostgreSQL CI evidence before treating HR-ENG-04/HR-CMP-06/HR-ADM-03 as
anything beyond PARTIAL. After that P0 slice is validated, resume HR-ESS-01
under its approved authorization and field-visibility decisions.
Approval-required recruitment (HR-E2E-09), appraisal lifecycle (HR-PERF-01),
training assessment and certification (HR-TRN-04), and Finance payroll
posting (HR-INT-FIN-01) remain blocked by their documented policy or platform
contracts. Keep HR PARTIAL and do not infer policy, authorization, event, or
accounting behavior.

HR-BIZ-01 audit evidence: performance has cycle/goal entry points but no
verified assessment lifecycle; training has program/enrollment/completion
surfaces but batch creation is not exposed and assessment/certificate rules
are not authoritative; compliance occurrence idempotency is implemented but
awaits PostgreSQL validation, and task resolution remains unverified; ESS is
partially implemented under the approved HR-ESS-01 decisions, with the bounded payslip
release path and correction/reissue browser acceptance verified by CI.
Cross-branch grant/revocation coverage passed Backend CI
[46885375306](https://github.com/Sachin-Salgar/ERP/actions/runs/46885375306).
The direct-report-only manager scope is now explicit; add regression proof for
direct versus indirect reports. Employee document policy is approved, but
document/file binding, publication lifecycle and category authorization are
not implemented. Active-policy recruitment remains blocked by HR-E2E-09. The
accepted compliance duplicate/reopen semantics are recorded in the HR
architecture; appraisal transitions, training pass/certificate rules, and
ESS/recruitment authorization contracts still need authoritative decisions
before implementation. Do not invent these rules.

**HR-E2E-09 — Approval-required recruitment acceptance (BLOCKED):**
ADR-0043 authorizes the recruitment document type and configurable required
approvals, but does not define recruitment-specific approval rules or document
lifecycle behavior. The browser fixture has no active required-approval profile;
the HR Flutter workspace has no approver task discovery/decision UI, and
Workflow instance detail does not expose task assignments. Do not invent a
policy, UI, or task API. Resume only after an authoritative recruitment
approval-policy and approver-interaction contract is established.
HR-SEC-02 requester self-approval prevention is verified on commit
`ec4e0ef8af4bb4cb0b38a9fcafbb7a36fc6cfe05` in Backend CI
[run 46756038405](https://github.com/Sachin-Salgar/ERP/actions/runs/46756038405).
The authenticated decision route rejects requester approval and missing
requester identity without changing task/instance state; the same regression
exercises a distinct reviewer, correction, approval, and replay. The `workflow`
module is seeded for new tenant bootstrap. Existing tenant entitlements are not
backfilled and their rollout remains unverified.
HR-SEC-03 aligns Workflow read routes with `workflow.definition.read` and
`workflow.task.read`, with PostgreSQL-backed HR API assertions that do not grant
Procurement read access; it passed Backend CI
[run 46762461501](https://github.com/Sachin-Salgar/ERP/actions/runs/46762461501)
on commit `87f21556e39425617e0e1a1cb6c0fdf395533ded`.
HR-E2E-10 payroll close acceptance is verified on commit
`6e92c10c299bfb0d0374ccd648716d68c1f71a40` in Backend CI
[run 46771630202](https://github.com/Sachin-Salgar/ERP/actions/runs/46771630202).
The live browser flow proves premature close rejection without state change,
then exercises the no-active-policy approval path and verifies closure,
finalized payslip, and closed period. The Flutter action requires
`hr.payroll_run.update`; this is not evidence of human approval under an active
Workflow policy and does not resolve HR-PAY-01 or Finance posting.
HR-E2E-08 candidate screening is verified on commit
`c2adb3c09208283b2e83b13f7d7366e06e5623de` in Backend CI
[run 46745523034](https://github.com/Sachin-Salgar/ERP/actions/runs/46745523034),
including PostgreSQL integration and recruitment Browser E2E. It records and
reloads screening date/notes with candidate/application linkage and rejects a
mismatched candidate/application pair; it retains the database's `PENDING`
default and defines no score scale, outcome, or status transition.
HR-E2E-07 interview scheduling/evaluation is verified on commit `96741f3` in
Backend CI [run 46730502499](https://github.com/Sachin-Salgar/ERP/actions/runs/46730502499).
The UI test verifies interview/application linkage, evaluation persistence and
reload, and that malformed score input creates no record. It does not define a
rating scale or approval decision. HR-E2E-06 payroll calculation/review is
verified on commit `0601eae` in Backend CI
[run 46725254805](https://github.com/Sachin-Salgar/ERP/actions/runs/46725254805).
It does not resolve HR-PAY-01, add statutory behavior, close payroll, or stage
Finance posting. HR remains PARTIAL. Employee ESS acceptance is tracked under
HR-ESS-01 and must use the approved separate route/permission contract; do not
grant employee users access to branch-scoped HR request lists.
The next Sales credit-exposure unit remains blocked until Finance publishes an
authoritative receivable-balance and settlement contract. Sales must not
estimate exposure from its own invoices or query Finance tables.

HR's bounded workflow submission path has also been hardened: branch context is
required, retries reuse a running instance, corrected resubmissions use a new
operation key, and concurrent repository inserts resolve against the unique
tenant/operation-key constraint. The HR Flutter list now rebuilds from service
notifications. On `feat/hr-foundation-hardening`, Task 1 (HR resource-to-scope
matrix, `hr-scope.ts`, migration `0027_hr_branch_scope_hardening.sql`,
fail-closed branch context for branch/employee-scoped HR resources, parent FK
branch/tenant validation, `grant-access` pre-validation, and
`tests/integration/hr-authorization-proof.test.ts`), Task 2 (focused replay
regression tests in `tests/integration/hr-workflow-replay.test.ts` for
`HR_RECRUITMENT_REQUISITION`, `HR_ATTENDANCE_CORRECTION`, `HR_EMPLOYEE_REQUEST`,
`HR_PAYROLL_REIMBURSEMENT`, and `HR_PAYROLL_LOAN`, plus `PostgresWorkflowRepository`
`result_json` replay fix and `hr_payroll_loans` `PENDING` default), and Task 3
(`hr-validation.ts`, employee lifecycle transitions/transfer/rejoin, recruitment
approval/vacancy guards, attendance punch/finalization guards, leave
overlap/policy/encashment guards, payroll close loan-amortization, and
`tests/unit/hr-domain-validation.test.ts` + `tests/integration/hr-domain-lifecycle.test.ts`),
and Phase 2 Stages A–F (`employeeId`/`payrollRunId` list filters in
`hr-service.ts`/`routes/hr.ts`, modular Flutter HR screens in
`frontend/lib/modules/hr/`, and deep-linked HR domain routes in `AppRoutes`)
have been implemented on PR [#63](https://github.com/Sachin-Salgar/ERP/pull/63),
alongside PR #63 P2 security review hardening (atomic `UnitOfWork` `grant-access`
with `ACTIVE`/`PROBATION` pre-check before user registration, `candidate_id`
tenant validation, and migration `0028_hr_tenant_foreign_key_hardening.sql`).
At commit `b116bf3`, the latest PR #63 Backend CI checks
[46672493613](https://github.com/Sachin-Salgar/ERP/actions/runs/46672493613),
[46672478819](https://github.com/Sachin-Salgar/ERP/actions/runs/46672478819),
Frontend CI [46672494516](https://github.com/Sachin-Salgar/ERP/actions/runs/46672494516),
and AI Workflow Validation
[46672494387](https://github.com/Sachin-Salgar/ERP/actions/runs/46672494387)
passed, including PostgreSQL 18 integration, Browser E2E, typecheck, lint,
Docker build, Flutter tests/release build, and AI workflow validation. At that
CI checkpoint HR remained PARTIAL pending cross-service HR/Workflow
consistency, approval-required recruitment acceptance, broader payroll
policy/statutory coverage, ESS authorization resolution, and an authoritative
downstream Finance payroll-posting contract. HR-INT-WF-01 has since been
verified, and the ESS authorization decision has since been approved; current
HR-ESS-01 implementation and remaining acceptance criteria are recorded above.
The leave request/balance, bounded requisition/application/onboarding, employee
lifecycle, payroll calculation/review, interview scheduling/evaluation, and
candidate-screening browser slices below are verified in Backend CI.

## HR Completion branch — milestone HR-E2E-01 (verified)

The current feature branch adds real PostgreSQL-backed Flutter browser
acceptance for employee creation/detail and branch assignment visibility,
attendance check-in/check-out, rejection of a check-out earlier than check-in,
and limited-user denial in both protected navigation and direct API access.
The test uses fixed employee/date values against the disposable database in the
Backend CI Browser E2E job. Existing PostgreSQL authorization proofs remain the
cross-tenant and cross-branch evidence; the browser scenario does not claim
those proofs.

Local checks passed: backend lint/typecheck/unit tests (248), Flutter analyze,
Flutter tests (95), targeted HR service tests (2), and Flutter Web release
build. Local PostgreSQL/Browser E2E was unavailable because the supported
integration database environment is not configured. Backend CI
[run 46688586346](https://github.com/Sachin-Salgar/ERP/actions/runs/46688586346)
passed on `284b98acf78b273b9b16cde23dee5693db052c15`, including backend quality,
typecheck/unit/build/Docker, PostgreSQL integration, and all Browser E2E steps,
including the new HR employee/attendance workflow. The E2E regression also
identified and fixed nested HR API error-envelope extraction so the UI exposes
the server's validation message. Milestone **HR-E2E-01 is verified**; HR overall
remains **PARTIAL**.

Audit findings:

- **HR-WF-01 (P1, governed):** HR business state and canonical workflow
  submission use separate transaction contexts. Retry reconciliation exists,
  but complete durable recovery is not proven. The stronger consistency model
  needs an approved resolution of the recorded architecture boundary before
  implementation.
- **HR-FIN-01 (P1, blocked):** HR stages payroll postings in its own table;
  Finance's available posting contract is limited to Sales Invoice/Credit Note.
  Payroll integration waits for an authoritative Finance contract.
- **HR-E2E-01 (P1, first slice verified):** employee/attendance browser slice
  passes exact-commit CI; broader recruitment, payroll, and ESS flows remain.
- **HR-E2E-02 (P1, verified):** live leave UI coverage creates an
  employee, annual leave type, initialized balance, and one-day request; it
  checks balance/request visibility and overlapping-date rejection. Fixed
  employee/date fixtures pass exact-commit Backend CI. Approval browser
  coverage remains out of scope until an authoritative deterministic workflow
  fixture is available.
- **HR-E2E-03 (P1, verified):** requisition, job-opening, candidate, and
  application UI acceptance passes exact-commit CI. Draft-requisition gating
  and duplicate active-application rejection are verified; approval-required
  human-task coverage remains pending an authoritative deterministic fixture.
- **HR-E2E-04 (P1, verified):** exact-commit PostgreSQL-backed browser
  acceptance verifies department transfer/history, invalid exit-date
  rejection without status change, resignation, and rejoin.
- **HR-E2E-05 (P1, verified):** exact-commit PostgreSQL-backed browser
  acceptance verifies accepted-offer conversion, branch assignment, hired
  application, open onboarding record, JOIN history, pre-acceptance rejection,
  and duplicate-conversion rejection.
- **HR-E2E-06 (P1, verified):** the live payroll UI creates an employee and
  configured salary assignment, payroll period, and run; calculates and
  validates it; and verifies persisted run totals and payslip. Backend CI
  [run 46725254805](https://github.com/Sachin-Salgar/ERP/actions/runs/46725254805)
  passed on `0601eaebfe5170d3dce62aa2056d04ee7ccf795c`. Statutory calculation,
  payroll close, Finance posting, and HR-PAY-01 remain outside this acceptance.
- **HR-E2E-07 (P1, verified):** the live recruitment UI schedules an interview
  for an application, records an evaluation, verifies persisted linkage after
  reload, and rejects malformed numeric score input without creating a record.
  Backend CI [run 46730502499](https://github.com/Sachin-Salgar/ERP/actions/runs/46730502499)
  passed on `96741f3331bd76411526e32931030b7cfd25052d`. No rating scale or
  approval behavior is inferred.
- **HR-E2E-08 (P1, verified):** the live recruitment UI records and reloads
  candidate screening date/notes with candidate/application linkage and rejects
  a mismatched candidate/application pair. Backend CI
  [run 46745523034](https://github.com/Sachin-Salgar/ERP/actions/runs/46745523034)
  passed on `c2adb3c09208283b2e83b13f7d7366e06e5623de`, including PostgreSQL
  integration and recruitment Browser E2E. It retains the existing `PENDING`
  default and does not infer a score scale, outcome, or status transition.
- **HR-E2E-09 (P1, blocked — business contract/fixture):** verify the
  authoritative Workflow profile and deterministic CI fixture for
  approval-required recruitment. Add browser coverage only for documented
  states/transitions; otherwise record the missing contract/fixture as a
  blocker. HR-ESS-01 is the current ordered slice under its approved
  employee-vs-HR authorization and field-visibility decisions.
- **HR-ESS-01 (P1, partially implemented):** distinct `ess.*` permissions and
  `/ess/me` routes now resolve the authenticated employee and scope own
  profile/request operations; generic `/hr/*` routes retain HR permissions.
  The Flutter route is separate. A separate tenant-configured release/withdraw
  lifecycle filters ESS payslips and records immutable snapshots. The optional
  release-specific Workflow integration under Approved ADR-0044 is implemented
  and verified by PostgreSQL/Browser CI run
  [46872589509](https://github.com/Sachin-Salgar/ERP/actions/runs/46872589509)
  on exact commit `738d61b2a1885eba341861c9249ef13efd39035f`. Backend
  correction/reissue migrations and tests now pass PostgreSQL CI run
  [46932187581](https://github.com/Sachin-Salgar/ERP/actions/runs/46932187581)
  on exact commit `a0579aac4f512466c2072529012ec26f3429342c`; the local
  Flutter correction workflow and ESS version display pass 14 focused HR screen
  tests locally. Backend CI [47030179930](https://github.com/Sachin-Salgar/ERP/actions/runs/47030179930)
  passed on exact commit `d087f009237e85131658fdc7143a8382aa980ac8`, including
  PostgreSQL integration, migration-role fidelity and payslip correction/release
  Browser E2E. Frontend CI was not run on this newer commit. Configured
  manager scope is now direct reports only; the new direct/indirect-report
  regression assertion is not yet verified. Employee document policy is
  approved, but current records lack a stored-file binding and publication/
  revocation lifecycle and File Storage has no registered HTTP route. No ESS
  document categories are currently exposed. The remaining authorization
  criteria remain open. The cross-branch release grant/revocation
  and tenant-RLS proof passed Backend CI run [46885375306](https://github.com/Sachin-Salgar/ERP/actions/runs/46885375306)
  on exact commit `4b6cd72764fde2b601b6ca3ee4fb901974009212`.
- **HR-BIZ-01 (P2, partial):** performance, learning, compliance, ESS, and
  broader lifecycle/review workflows have varying code surfaces but lack
  complete business acceptance. Continue with authoritative, independently
  testable workflows; do not infer completion from screens or CRUD.
- **HR-SEC-01:** existing PostgreSQL authorization tests cover the audited
  tenant/branch controls; the new browser slice adds permission-denial
  regression coverage.

### Milestone HR-E2E-03 — Recruitment requisition and application (verified)

- **Scope:** the live Flutter workflow creates and submits a requisition,
  creates a job opening, adds a candidate, and creates an application against
  the approved requisition. It rejects a job opening and an application against
  a draft requisition, and rejects a duplicate active application.
- **Workflow boundary:** the CI fixture's requisition submission completed as
  `APPROVED`. This slice verifies the configured browser path; it does not
  exercise an approval-required human-task workflow or establish behavior for
  other branch workflow configurations.
- **Determinism and cleanup:** fixed requisition, opening, candidate, and
  candidate-email fixtures use the disposable PostgreSQL browser database.
  Application IDs are read from API-backed UI state; failed submissions are
  followed by API reloads that verify no invalid row persisted.
- **Local evidence:** `dart format --set-exit-if-changed` and targeted Flutter
  analysis passed; backend quality/lint, typecheck, 248 unit tests, backend
  build, seed syntax validation, AI workflow validation, and `git diff --check`
  passed. The live browser test cannot run locally because the supported
  integration database environment is not configured.
- **CI evidence:** Backend CI
  [run 46705001959](https://github.com/Sachin-Salgar/ERP/actions/runs/46705001959)
  passed on `c99cf2e94b7f43cad8a9d4d5f7d29efe9b4d0b25`, including PostgreSQL
  integration and the HR recruitment Browser E2E step.
- **Migration impact:** none.
- **Remaining:** recruitment screening, interviews, offers, onboarding, and
  approval-required workflow acceptance are not covered by this slice.

### HR-REC-02 / HR-REC-04 — Opening-to-application eligibility (partial)

- **Approved contract:** each new application selects one specific opening;
  its requisition is derived from that opening. Only uniquely matched legacy
  applications are backfilled. New applications require an approved opening
  and requisition, publication, activity, acceptance, and an eligible server-
  time window. Start is inclusive, close is exclusive, and absent boundaries
  impose no restriction.
- **Implementation:** migration `0041_hr_job_opening_application_eligibility`
  adds the tenant-bound opening relationship and flags/timestamps, preserves
  ambiguous historical links for reconciliation, and enforces the insertion
  guard in PostgreSQL. Requisition/opening approval uses the existing
  branch-specific Workflow service. Closing or deactivating an opening does
  not alter existing applications. The list UI displays effective boundaries
  in the tenant's configured timezone.
- **Migration/test execution:** the canonical local PostgreSQL integration
  harness validated the dedicated `newerp_test` target and applied migration
  `0041` after `0039` and `0040`. The following targeted PostgreSQL tests
  passed locally: `hr-domain-lifecycle.test.ts`,
  `hr-authorization-proof.test.ts`, and `hr-module-proof.test.ts`.
- **Other local validation:** all backend unit tests passed (67 files / 414
  tests); typecheck, lint, build, and format check passed. Flutter analysis,
  23 focused HR screen/service tests, and the web release build passed.
- **Browser/CI:** the recruitment Browser E2E fixture was updated for opening
  approval and specific-opening applications, but it was not run locally; no
  CI run validates this uncommitted worktree.
- **Remaining:** the requirement remains partial. Approval-required recruiter
  task discovery/decision UX, historical ambiguous-link reconciliation,
  broader screening/interview/offer pipeline acceptance, and independent
  Browser E2E/CI validation remain open.

### Milestone HR-E2E-04 — Employee lifecycle (verified)

- **Scope:** the live Flutter flow creates two departments in the current
  branch, creates an employee assigned to the first, transfers the employee to
  the second, and verifies persisted department assignment and transfer
  history. An exit date before the original joining date is rejected without
  changing `ACTIVE` status; a valid resignation and rejoin update the employee
  and record `RESIGNATION`/`REJOIN` history. Rejoin does not automatically grant
  ERP access.
- **Isolation boundary:** the browser test verifies branch assignment for its
  own records; PostgreSQL authorization proofs remain the evidence for
  cross-tenant and cross-branch rejection.
- **Local evidence:** targeted Flutter analysis and formatting, backend
  quality/typecheck/unit/build checks, E2E seed syntax, AI workflow validation,
  and `git diff --check` passed. Live Browser E2E requires the CI PostgreSQL
  fixture and was not claimed as a local pass.
- **CI evidence:** Backend CI
  [run 46710643105](https://github.com/Sachin-Salgar/ERP/actions/runs/46710643105)
  passed on commit `c7942cf148786c7473972c6cb98ef399853e0fc3`, including
  PostgreSQL integration and `Run HR employee lifecycle E2E test`.
- **Migration impact:** none.
- **Remaining:** this bounded slice does not establish completion of all
  employee lifecycle, onboarding, payroll, or ESS workflows.

### Milestone HR-E2E-05 — Accepted-offer onboarding (verified)

- **Scope:** the live Flutter recruitment flow creates an offer for the
  approved-requisition application, rejects onboarding before offer acceptance,
  accepts the offer, and converts the candidate. PostgreSQL-backed API reads
  verify the branch-scoped active employee, `HIRED` application reference,
  `OPEN` onboarding record, and `JOIN` employment history. Repeated conversion
  is rejected and does not create another employee or onboarding record.
- **Workflow boundary:** the requisition fixture reaches `APPROVED` without an
  approval-required human task. This test follows the documented
  accepted-offer-to-onboarding lifecycle; it does not establish screening,
  interview, or configurable approval workflow completeness.
- **Local evidence:** `dart format --set-exit-if-changed`, targeted Flutter
  analysis, E2E seed syntax validation, and `git diff --check` passed. The live
  Browser E2E requires the CI PostgreSQL fixture and was not claimed as a
  local pass.
- **CI evidence:** Backend CI
  [run 46717542579](https://github.com/Sachin-Salgar/ERP/actions/runs/46717542579)
  passed on commit `55013bbad3664ea0b61e484045b57d6be1cfe130`, including
  PostgreSQL integration, the extended recruitment Browser E2E, and the
  employee-lifecycle regression step.
- **Migration impact:** none.
- **Remaining:** candidate-screening and approval-required recruitment
  acceptance, payroll policy/statutory/Finance boundaries, and ESS
  authorization/acceptance remain separate slices.

### Milestone HR-E2E-06 — Payroll calculation and review (verified)

- **Scope:** the live Flutter workspace creates an employee, salary structure
  and effective salary assignment, payroll period, and payroll run; calculates
  and validates the run; and reviews its persisted payslip.
- **Acceptance:** the isolated PostgreSQL fixture contains one active HR
  employee; the calculated run has one payslip with the configured salary and
  a `PASSED` validation result. The test does not infer statutory rules, close
  the run, stage Finance posting, or establish behavior for employees without
  effective salary assignments.
- **Determinism and cleanup:** fixed employee, salary structure, period, and
  effective-date fixtures run first among HR Browser E2E tests in the
  disposable PostgreSQL CI database.
- **Local evidence:** `dart format`, targeted Flutter analysis,
  `node --check scripts/ci/seed-e2e.js`, AI workflow validation, and
  `git diff --check` passed. Live PostgreSQL browser execution is verified by
  CI rather than claimed locally.
- **CI evidence:** Backend CI
  [run 46725254805](https://github.com/Sachin-Salgar/ERP/actions/runs/46725254805)
  passed on `0601eaebfe5170d3dce62aa2056d04ee7ccf795c`, including PostgreSQL
  integration, payroll Browser E2E, quality/typecheck/unit/build/Docker, and
  dependency security audits.
- **Migration impact:** none.
- **Remaining:** HR-PAY-01, statutory/jurisdictional breadth, approval/close,
  and the Finance payroll contract remain unresolved or unverified.

### Milestone HR-E2E-07 — Interview scheduling and evaluation (verified)

- **Scope:** the live Flutter recruitment workspace schedules an interview
  linked to the created application, records an evaluation, and reloads the
  persisted evaluation through the HR API.
- **Acceptance:** verify interview type/time/application linkage and evaluation
  interview linkage, numeric score value, recommendation, and notes. Malformed
  score input must display an error and create no evaluation. No universal
  score scale or approval result is inferred.
- **Local evidence:** `dart format`, targeted Flutter analysis, all 96 Flutter
  tests, `node --check scripts/ci/seed-e2e.js`, and `git diff --check` passed.
  The live PostgreSQL browser flow was verified in CI.
- **CI evidence:** Backend CI
  [run 46730502499](https://github.com/Sachin-Salgar/ERP/actions/runs/46730502499)
  passed on `96741f3331bd76411526e32931030b7cfd25052d`; PostgreSQL integration
  and all Browser E2E steps passed, including recruitment interview evaluation.
- **Migration impact:** none.
- **Remaining:** approval-required recruitment and business-defined
  score/decision semantics remain outside this slice.

### Milestone HR-E2E-08 — Candidate screening record (verified)

- **Scope:** the live Flutter recruitment workspace records and reloads a
  candidate screening date and notes linked to an existing candidate and
  application.
- **Acceptance:** verify the persisted candidate/application linkage and date
  and notes after reload. Reject an application paired with a different valid
  candidate. Retain the database's `PENDING` default; do not infer a score
  scale, screening outcome, or status transition.
- **Local evidence:** `dart format`, targeted Flutter analysis,
  `node --check scripts/ci/seed-e2e.js`, and `git diff --check` passed. The
  live PostgreSQL browser flow was verified in CI.
- **CI evidence:** Backend CI
  [run 46745523034](https://github.com/Sachin-Salgar/ERP/actions/runs/46745523034)
  passed on `c2adb3c09208283b2e83b13f7d7366e06e5623de`; PostgreSQL integration
  and all Browser E2E steps passed, including recruitment screening.
- **Migration impact:** none.
- **Remaining:** approval-required recruitment acceptance is the next bounded
  slice, subject to confirming an authoritative Workflow profile and
  deterministic test fixture.

### Milestone HR-SEC-02 — Workflow requester self-approval prevention (verified)

- **Scope:** prevent an assigned requester from approving their own workflow;
  fail closed when the requester identity is absent; verify denial through the
  authenticated decision route without changing task or instance state.
- **Local evidence:** `npm run typecheck`, targeted ESLint on changed files,
  all 9 `workflow-service.test.ts` cases, and `git diff --check` passed.
- **CI evidence:** Backend CI
  [run 46756038405](https://github.com/Sachin-Salgar/ERP/actions/runs/46756038405)
  passed on `ec4e0ef8af4bb4cb0b38a9fcafbb7a36fc6cfe05`. PostgreSQL integration,
  all configured Browser E2E workflows, quality/typecheck/unit/build/Docker,
  and dependency audit jobs passed.
- **Module access (historical):** this earlier implementation added a default
  `workflow` module seed so new tenant bootstrap included the module required
  by the authenticated decision route. The seed behavior is superseded by the
  2026-12-02 core-only default policy; migration
  `0030_core_only_tenant_module_defaults` keeps Workflow opt-in for future
  tenants and does not rewrite existing grants.
- **Migration impact:** none.
- **Remaining:** this security invariant does not establish approval-required
  recruitment acceptance or complete HR workflow UX. HR-E2E-09 remains next.

### HR-PAY-SAL-01 — Active employees without a valid salary assignment

- **Priority / state:** P1 — IMPLEMENTED; PostgreSQL VERIFIED.
- **Decision:** calculation fails closed for an active employee without
  exactly one salary assignment covering the entire payroll period. Partial
  coverage and overlapping assignments also block calculation; no proration
  or zero-pay policy is inferred.
- **Implementation:** validation occurs before existing payslips are replaced
  and identifies affected employee numbers. API, missing/partial/overlap, and
  unchanged-draft-state regression assertions have been added.
- **Local verification:** backend typecheck, targeted ESLint, and Flutter
  payroll error-display tests pass. The local PostgreSQL integration setup
  stopped because the configured admin database lacks the `erp_app` role; no
  database or role provisioning was attempted.
- **CI verification:** Backend CI
  [run 46941616825](https://github.com/Sachin-Salgar/ERP/actions/runs/46941616825)
  passed PostgreSQL integration (34 files / 55 tests) and all eight configured
  Browser E2E steps on exact commit
  `56f634ecfa33ec432efc9627852fa295f5798c8f`. This verifies the salary guard
  against the isolated PostgreSQL 18 service; it does not complete payroll
  domain acceptance.

Audit Query is not a pending implementation unit: the bounded API and the
Security Administration UI filters and pagination are implemented. The
September frontend gap below is retained as historical evidence and marked as
superseded by the later reconciliation.

The bounded Purchase v1 implementation and its dedicated hardening validation
are complete for suppliers, requisitions, purchase orders, receipts, lifecycle
transitions, optimistic version checks, FORCE RLS, authorization, Inventory
receipt integration, transaction rollback, idempotency, and the focused Flutter
workflow client. Sales remains PARTIAL; bounded workflow profiles and invoice payment-term
snapshots are implemented in the current branch. Finance-owned credit exposure
remains blocked, and broader end-to-end coverage remains to be verified and
completed.

Prerequisites already satisfied:

- Core Enterprise architecture and security gate is complete; the previously
  reported navigation scenario passes in CI without teardown-exception
  suppression. Browser back/forward and representative responsive widths are
  verified; real browser refresh/session restoration remains pending.
- ADR-0042 tenant/platform identity, session, and RLS foundations are in place.
- ADR-0041 branch working-context and authorization implementation and focused
  proofs are in place.
- ADR-0042 Unified Login Phase 1 backend and Phase 2 Flutter integration are
  complete and validated.
- Procurement Purchase v1 backend/frontend bounded implementation and module
  contracts already exist.

Remaining blockers and residuals:

- Procurement Purchase v1 is complete for its bounded implementation and
  validation scope; broader Procurement capabilities remain out of scope.
- Browser navigation routes and back/forward navigation pass in CI without
  teardown-exception suppression. Representative 1280x800, 768x1024, and
  390x844 widths pass; real browser refresh/session restoration remains
  pending.
- Purchase returns, RFQ/supplier quotations, vendor invoices, and payment
  processing remain outside Purchase v1 and are not part of this task.

## Workflow/BPM architecture audit — 2026-09-19

- Audited the central Workflow/BPM architecture, ADR-0043, Procurement module architecture, Sales module architecture, Sales Workflow integration specification, and Manufacturing module architecture against the executable branch implementation.
- **Procurement:** the code removal is aligned with the higher-level Workflow/BPM architecture and ADR-0043. Procurement retains domain lifecycle operations while canonical Workflow/BPM owns configurable approval decisions. The Procurement module architecture's old bounded-implementation text was stale because it still described direct approve/reject transitions and workflow permissions; that documentation has now been reconciled to the canonical engine.
- **Sales Return:** the direct approve/reject endpoints and permissions were removed. The Sales Return service now requests canonical workflow approval and applies APPROVED/REJECTED through an explicit module callback. The Sales Workflow specification previously said NOT CONNECTED; that was stale relative to approved ADR-0043 and has now been reconciled to the bounded implemented integration.
- **Manufacturing:** at the time of this historical audit, Work Order Scheduling called the generic Workflow/BPM service. Reconciliation against ADR-0043 found no approved Manufacturing profile or registered callback; the unsupported call has since been removed.
- **Canonical engine:** workflow definitions/instances/tasks/decisions remain in the shared Workflow/BPM layer. Business modules remain authoritative for business state and invariants. The current foundation remains bounded; ADR-0043 capabilities such as parallel approval levels, dynamic routing, delegation, escalation/SLA, and affected-level restart are not claimed implemented.
- **Legacy approval surface audit:** the removed Procurement and Sales Return approval endpoints/permissions are absent from the branch source/bootstrap fixtures, and migration 0014 removes the legacy permission records. Domain lifecycle transitions and non-approval operations remain module-owned.
- **Procurement no-workflow behavior:** when no published approval workflow is configured, submission is treated as requiring no approval and the module completes the domain transition to APPROVED. When a published workflow exists, submission remains SUBMITTED until the canonical workflow callback applies the outcome. This preserves configurable approval policy without restoring module-local approval endpoints.

**Historical validation status:** validation was pending when this audit was
recorded; that note does not describe the current Actions state. Current branch
CI evidence is recorded in section 8. The general CI results do not imply that
advanced Workflow/BPM capabilities are implemented or independently validated.

## Workflow/BPM adoption

- **IMPLEMENTED — canonical engine foundation and bounded integrations.** Procurement Purchase Order approval and the HR/Sales profiles authorized by ADR-0043 use the shared Workflow/BPM capability. Module-local approval decision endpoints are not permitted; modules retain domain lifecycle transitions and explicit workflow integration callbacks. Manufacturing Work Order Scheduling is not an authorized workflow profile and no longer invokes the engine.
- Advanced BPM capabilities defined by ADR-0043 (parallel approval levels, dynamic rule evaluation, delegation, escalation/SLA, affected-level restart, etc.) remain future vertical slices and are not represented as completed functionality.

**2026-12-01 scope reconciliation:** ADR-0043 is expanded by the Project Owner
to authorize bounded HR and Sales workflow document profiles. HR payroll and
attendance-regularization approval routes now submit through the canonical
engine; HR lifecycle callback behavior is registered by document type. Sales
Return direct approve/reject routes are replaced by a canonical submit route
plus an explicit module callback. Unit, typecheck, lint, build, and AI workflow
validation pass. Backend CI run
[46571115782](https://github.com/Sachin-Salgar/ERP/actions/runs/46571115782),
Frontend CI run
[46571115831](https://github.com/Sachin-Salgar/ERP/actions/runs/46571115831),
and AI Workflow Validation run
[46571115767](https://github.com/Sachin-Salgar/ERP/actions/runs/46571115767)
passed on commit `469b208136a17f9deff22a1aa669e2c1f3c094d2`.

**2026-12-01 workflow integration boundary correction:** the generic workflow
service previously routed unregistered document types through the Procurement
Purchase Order transition. Its Procurement fallback is now limited to Purchase
Order document types; approval-required submissions without a registered
handler fail before instance creation, and decisions for unsupported documents
fail rather than mutating Procurement data. Manufacturing Work Order Scheduling
no longer calls Workflow/BPM because ADR-0043 does not authorize that profile;
it uses the existing domain scheduling operation. Focused workflow and
Manufacturing unit tests pass (14 tests), as do the full unit suite (215 tests),
typecheck, build, lint, and AI Workflow Validation. Exact-commit validation
passed on commit `64bdd316fc15d9024612abda14f5e78288c6b1b5`: Backend CI
[46583597380](https://github.com/Sachin-Salgar/ERP/actions/runs/46583597380)
passed quality, dependency audits, PostgreSQL integration, and Browser E2E;
Frontend CI
[46583597442](https://github.com/Sachin-Salgar/ERP/actions/runs/46583597442)
and AI Workflow Validation
[46583597455](https://github.com/Sachin-Salgar/ERP/actions/runs/46583597455)
also passed.

**2026-12-01 bounded Sales workflow expansion:** Sales Quotation, Order,
Invoice, Return, and Credit Note submission surfaces now use canonical
Workflow/BPM callback handlers. Module lifecycle states and Tax/Finance/
Inventory invariants remain owned by the respective Sales application
services. Backend CI
[46575119633](https://github.com/Sachin-Salgar/ERP/actions/runs/46575119633),
Frontend CI
[46575119625](https://github.com/Sachin-Salgar/ERP/actions/runs/46575119625),
and AI Workflow Validation
[46575119590](https://github.com/Sachin-Salgar/ERP/actions/runs/46575119590)
passed on commit `f1d3ecc37ef6d5d94f4d74205b4a1b10693e5eec`.

**2026-12-01 commercial-rule enforcement:** the 50% maximum non-stacking
Sales discount policy and ROUND_HALF_UP two-decimal Tax result policy are
enforced by backend commercial and Tax calculations. Backend CI
[46577188100](https://github.com/Sachin-Salgar/ERP/actions/runs/46577188100),
Frontend CI
[46577188528](https://github.com/Sachin-Salgar/ERP/actions/runs/46577188528),
and AI Workflow Validation
[46577188133](https://github.com/Sachin-Salgar/ERP/actions/runs/46577188133)
passed on commit `5f1204235fe2724854b4743226559bd02961d65f`.

**2026-12-01 HR/Sales frontend workflow controls:** HR approval-bearing
records expose canonical submit actions, and the Sales service exposes canonical
submit helpers for Quotation, Order, Invoice, Return, and Credit Note. Exact-commit
GitHub Actions verification passed on Backend CI
[46580275668](https://github.com/Sachin-Salgar/ERP/actions/runs/46580275668),
Frontend CI
[46580275634](https://github.com/Sachin-Salgar/ERP/actions/runs/46580275634),
and AI Workflow Validation
[46580275742](https://github.com/Sachin-Salgar/ERP/actions/runs/46580275742)
on commit `8a49bf71a93a1aa5ec5df267b5a5080c5a28b84f`.

**2026-12-01 HR approval-path hardening:** removed unused service-level
methods that could directly approve payroll runs or attendance regularizations.
The HTTP approval actions submit to the canonical Workflow/BPM engine, and
registered HR callbacks apply decisions. The focused HR unit tests (5), full
unit suite (220 tests), lint, typecheck, and backend build pass locally.
Backend CI
[46589396884](https://github.com/Sachin-Salgar/ERP/actions/runs/46589396884),
Frontend CI
[46589397015](https://github.com/Sachin-Salgar/ERP/actions/runs/46589397015),
and AI Workflow Validation
[46589396963](https://github.com/Sachin-Salgar/ERP/actions/runs/46589396963)
passed on implementation commit `9b41059339fe235fa2adf6c33580d8e86f6f25ca`.
Backend CI included dependency audits, PostgreSQL integration, and Browser E2E.

**2026-12-01 HR leave approval idempotency:** a replayed leave decision could
previously increment the balance and append a second usage transaction. The HR
callback now locks the leave request and returns without repeating side effects
when the same final status is already persisted. A PostgreSQL regression test
was added. Local unit tests (220), lint, typecheck, and backend build pass;
local PostgreSQL execution is blocked because `TEST_DATABASE_URL` is not
configured. The regression test and full PostgreSQL integration suite (28
files, 39 tests) passed in Backend CI
[46592501769](https://github.com/Sachin-Salgar/ERP/actions/runs/46592501769);
Backend CI, Frontend CI
[46592501762](https://github.com/Sachin-Salgar/ERP/actions/runs/46592501762),
and AI Workflow Validation
[46592501728](https://github.com/Sachin-Salgar/ERP/actions/runs/46592501728)
passed on commit `d48c8593f7b1c6d06498ea2b273d95594790bc7b`. Backend CI also
passed Browser E2E.

## 3. Tenancy, identity and authentication

| Area                                       | Status                               | Current implementation / remaining work                                                                                                                                                                                                                                                  |
| ------------------------------------------ | ------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Tenant data boundary                       | **COMPLETED**                        | Tenant-scoped model and PostgreSQL RLS architecture implemented.                                                                                                                                                                                                                         |
| Identity-wide usable-context resolution    | **COMPLETED**                        | Unified backend login resolves current tenant/platform contexts after credential authentication; zero fails closed, one issues a direct context session, and multiple issue only a one-time pending challenge. Phase 1 is recorded in commit `a0b20b8442853923f368da1749bc67977dba22ea`. |
| Tenant-scoped session                      | **COMPLETED**                        | Normal login resolves exactly one active tenant server-side, fails closed on ambiguity/no match, and issues a tenant-bound session and JWT.                                                                                                                                              |
| TenantContext                              | **IMPLEMENTED — VALIDATION PENDING** | Server derives tenant from authenticated session; DB helper establishes transaction-local context.                                                                                                                                                                                       |
| PostgreSQL RLS                             | **COMPLETED**                        | Integration coverage proves tested tenant visibility/write isolation, rollback and pooled-connection context isolation.                                                                                                                                                                  |
| Legacy host/deployment TenantResolver      | **DEFERRED / RETIRED**               | Tenant authority remains server-established from the authenticated tenant account; do not reintroduce host or client tenant resolution.                                                                                                                                                  |
| Login/session frontend                     | **COMPLETED**                        | Flutter authentication/session restoration and Unified Login Phase 2 direct tenant/platform routing and pending selection are complete in commit `97dfcb9da058c4ebedeae1acc33d683eec66e964`; the broader browser matrix remains a separate known residual.                               |
| Cross-deployment tenancy verification      | **PENDING**                          | Deployment-independent architecture exists, but required representative cross-deployment verification is not yet evidenced.                                                                                                                                                              |
| Ambiguous multi-tenant credential handling | **IMPLEMENTED**                      | Fail-closed behavior is covered by tests.                                                                                                                                                                                                                                                |

## 4. Core Enterprise

| Capability                            | Status                                 | Evidence / remaining work                                                                                                                                                                                                                                                                    |
| ------------------------------------- | -------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Authentication                        | **COMPLETED**                          | Backend authentication, token/session handling, security tests, and admin/limited-user browser E2E pass in CI.                                                                                                                                                                               |
| Session management / refresh / logout | **COMPLETED**                          | Rotation, replay detection, invalidation, logout, and lifecycle tests pass; browser matrix teardown remains a validation residual.                                                                                                                                                           |
| Login-time context selection          | **COMPLETED**                          | `/auth/select-context` atomically consumes a short-lived challenge, re-resolves current membership state, and issues only the selected tenant/platform session; no post-login tenant switching is introduced. Backend and Flutter implementation and validation are complete under ADR-0042. |
| Branch selection                      | **IMPLEMENTED — VALIDATION PENDING**   | Branch is the only business subdivision below Tenant; branch defaults/access remain the supported working-context contract.                                                                                                                                                                  |
| Generic location selection            | **DEFERRED / RETIRED**                 | Generic Location is not an architecture level; domain-specific physical locations remain owned by their bounded module where applicable.                                                                                                                                                     |
| Active tenant/branch context          | **IMPLEMENTED — VALIDATION PENDING**   | Active fixture/bootstrap context is tenant-scoped with branch access.                                                                                                                                                                                                                        |
| Tenant administration                 | **COMPLETED**                          | Tenant lifecycle and membership administration are the active platform boundary.                                                                                                                                                                                                             |
| Branch administration                 | **COMPLETED**                          | Backend lifecycle operations, Flutter module, integration coverage, and CI validation exist.                                                                                                                                                                                                 |
| User administration                   | **COMPLETED**                          | Backend administration and Flutter list/create/edit/details/access surfaces are covered by tests and CI.                                                                                                                                                                                     |
| User → role assignment                | **COMPLETED**                          | Backend endpoints and Flutter assignment UI are covered by tests and CI.                                                                                                                                                                                                                     |
| Backend RBAC                          | **COMPLETED**                          | Roles, permissions, assignments, effective permissions and middleware implemented.                                                                                                                                                                                                           |
| Role management UI                    | **COMPLETED**                          | Flutter role module and backend CRUD are covered by tests and CI.                                                                                                                                                                                                                            |
| Permission catalog UI                 | **COMPLETED**                          | Flutter permission module and gated backend listing are covered by tests and CI.                                                                                                                                                                                                             |
| Role → permission assignment UI       | **COMPLETED**                          | Backend assignment/removal and Flutter surfaces are covered by tests and CI.                                                                                                                                                                                                                 |
| Frontend authorization state          | **COMPLETED**                          | AuthZ state and widget/service tests pass.                                                                                                                                                                                                                                                   |
| Permission-aware navigation           | **COMPLETED**                          | Sidebar and shell consume canonical route metadata; backend remains authoritative.                                                                                                                                                                                                           |
| Permission-aware route guards         | **COMPLETED**                          | Flutter guards wait for authorization readiness and are covered by tests.                                                                                                                                                                                                                    |
| Module enablement/licensing           | **COMPLETED**                          | Module access service/middleware and CRM enablement are implemented and tested.                                                                                                                                                                                                              |
| Persistent authenticated shell        | **COMPLETED**                          | Router owns one authenticated shell and nested content navigator; login/dashboard shell is exercised by CI E2E.                                                                                                                                                                              |
| Responsive admin UI migration         | **COMPLETED WITH VALIDATION RESIDUAL** | Responsive layout, breakpoints, cards/spacing and Material 3 foundation are implemented; broad browser-width matrix remains residual.                                                                                                                                                        |
| Web navigation/routing                | **COMPLETED WITH VALIDATION RESIDUAL** | Router 2.0, route parser/delegate, persistent shell/content navigator, shared route metadata and controlled not-found behavior are implemented; matrix teardown remains residual.                                                                                                            |
| Project-wide theme switching          | **COMPLETED**                          | Shared light/dark theme infrastructure is active across login and authenticated responsive layouts.                                                                                                                                                                                          |
| Core frontend/backend E2E             | **COMPLETED WITH VALIDATION RESIDUAL** | Admin and limited-user Flutter Web E2E scenarios pass in GitHub Actions against deterministic Postgres-backed CI. The broader matrix fails only during Flutter teardown after assertions complete.                                                                                           |

## 5. Platform foundation

| Platform capability                                    | Status                               |
| ------------------------------------------------------ | ------------------------------------ |
| Authentication service                                 | **IMPLEMENTED — VALIDATION PENDING** |
| Authorization/RBAC service                             | **COMPLETED**                        |
| Tenant context / RLS infrastructure                    | **IMPLEMENTED — VALIDATION PENDING** |
| Platform bootstrap/reference data                      | **IMPLEMENTED — VALIDATION PENDING** |
| Module access/licensing enforcement                    | **IMPLEMENTED — VALIDATION PENDING** |
| Audit service / complete audit framework               | **PENDING**                          |
| Notification service / complete notification framework | **PENDING**                          |
| File storage service                                   | **PENDING**                          |
| Enterprise configuration framework                     | **PENDING**                          |
| Scheduler/background-job platform                      | **PENDING**                          |
| Reporting service/infrastructure                       | **PENDING**                          |
| Enterprise integration platform                        | **PENDING**                          |
| AI platform capability                                 | **PENDING**                          |
| Localization/internationalization platform             | **PENDING**                          |

## 6. Database, quality and operational foundation

| Area                                                       | Status                                        | Notes                                                                                                                                                                                                                                                                                                                          |
| ---------------------------------------------------------- | --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| PostgreSQL/Drizzle database layer                          | **IMPLEMENTED — VALIDATION PENDING**          | Current schema, repositories, migrations, connection and RLS infrastructure exist.                                                                                                                                                                                                                                             |
| Migration system                                           | **IMPLEMENTED**                               | Migration runner and migration set exist.                                                                                                                                                                                                                                                                                      |
| Tenant RLS integration tests                               | **COMPLETED**                                 | Current integration coverage proves tested transaction-local tenant isolation behavior.                                                                                                                                                                                                                                        |
| Backend unit/integration CI                                | **COMPLETED**                                 | The consolidated Backend CI uses isolated PostgreSQL 18 jobs for integration and Browser E2E. Run [46805812106](https://github.com/Sachin-Salgar/ERP/actions/runs/46805812106) passed quality/typecheck/unit/build/Docker, production and full dependency audits, PostgreSQL integration (31 files/45 tests), and Browser E2E. |
| Flutter unit/widget tests                                  | **COMPLETED**                                 | Flutter format, analyzer, and test steps passed in Frontend CI run [46467712088](https://github.com/Sachin-Salgar/ERP/actions/runs/46467712088). Browser navigation and responsive validation are tracked separately.                                                                                                          |
| Flutter frontend→backend E2E                               | **PARTIAL**                                   | Admin/limited-user E2E, the authenticated navigation matrix, and HR payroll, business, leave, recruitment, and employee-lifecycle Browser E2E tests passed in Backend CI run [46805812106](https://github.com/Sachin-Salgar/ERP/actions/runs/46805812106). Real browser refresh/session restoration remains pending.           |
| Security audit against authoritative security architecture | **COMPLETED WITH DEPLOYMENT-ONLY ITEMS**      | Production and full dependency audits passed in Backend CI run [46805812106](https://github.com/Sachin-Salgar/ERP/actions/runs/46805812106). Production key rotation, provider TLS, backup recovery, and operational monitoring remain deployment evidence.                                                                    |
| CORE final completion audit                                | **COMPLETED WITH BROWSER-COVERAGE RESIDUALS** | The expanded navigation scenario passed without teardown-exception suppression in run [46562727006](https://github.com/Sachin-Salgar/ERP/actions/runs/46562727006); browser back/forward and representative responsive widths pass, while real browser refresh/session restoration remains pending.                            |
| Production deployment validation                           | **IMPLEMENTED — VALIDATION PENDING**          | Frontend/backend/database deployment remains provider-specific; broader release validation remains.                                                                                                                                                                                                                            |

## 7. Business modules — implementation queue

Project Management is explicitly removed/deferred and is not an implementation target.

| Sequence | Module             | Status                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| -------- | ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1        | Core Enterprise    | **COMPLETED WITH KNOWN VALIDATION RESIDUAL — READY FOR SALES**                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| 2        | Sales              | **PARTIAL — QUOTATION, ORDER, DELIVERY, INVOICE, RETURN, CREDIT NOTE, PRICING, AND DISCOUNT BOUNDED FOUNDATIONS IMPLEMENTED** — [Sales specification package](../08-business-modules/03-sales-module-architecture.md)                                                                                                                                                                                                                                                                                                                                                                                                                        |
| 3        | Procurement        | **COMPLETE** — bounded Purchase v1 backend/frontend slice and dedicated API, RLS, transaction, Inventory, idempotency, concurrency, authorization, Flutter, and repository validation are complete; configurable Requisition/Purchase Order approvals now use the canonical Workflow/BPM engine and legacy direct approve/reject endpoints are removed.                                                                                                                                                                                                                                                                                      |
| 4        | Inventory          | **PARTIAL — ITEM MASTER, WAREHOUSE, STOCK, RESERVATION, FULFILLMENT, AND RETURN MOVEMENT FOUNDATION IMPLEMENTED; ADVANCED OPERATIONS REMAIN DEFERRED**                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| 5        | Manufacturing      | **IMPLEMENTED — Functional Specification v1.4 FEAT-009 through FEAT-011 and FEAT-001 through FEAT-008 execution foundation implemented; Work Order Scheduling uses the domain service without a configurable Workflow/BPM gate because ADR-0043 does not authorize a Manufacturing profile; advanced OEE/analytics, HR, maintenance planning, and broader optimization remain outside this slice.**                                                                                                                                                                                                                                          |
| 6        | Finance            | **PARTIAL — bounded posting foundation implemented; broader accounting remains pending**                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| 7        | Human Resources    | **PARTIAL — bounded PostgreSQL Browser E2E including HR payroll, business, leave, recruitment, and employee-lifecycle flows passed Backend CI run [46805812106](https://github.com/Sachin-Salgar/ERP/actions/runs/46805812106); PostgreSQL integration passed 31 files/45 tests.** Employee/attendance, leave, recruitment/onboarding, lifecycle, payroll calculation/review, interview scheduling/evaluation, candidate screening, and test-data isolation are verified in bounded scope. ESS authorization, approval-required recruitment, HR-PAY-01, statutory breadth, HR/Workflow consistency, and Finance payroll posting remain open. |
| 8        | CRM                | **PARTIAL** — Customer foundation and HTTP API are implemented; Customer-owned contacts now require names and enforce tenant-wide email uniqueness. Leads, opportunities, activities, and broader CRM capabilities remain pending.                                                                                                                                                                                                                                                                                                                                                                                                           |
| 9        | Quality Management | **PENDING**                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| 10       | Asset Maintenance  | **PENDING**                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| 11       | BI & Analytics     | **PENDING**                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| 12       | Workflow / BPM     | **IMPLEMENTED — canonical tenant-scoped configurable approval engine foundation (definitions, versioning, role-based sequential approval tasks, approve/reject/return, segregation-of-duties guard, audit hook, and business-operation callback) added; additional module handlers and richer conditional routing remain to be integrated where applicable.**                                                                                                                                                                                                                                                                                |

Business modules must not open until the Core Enterprise gate is completed unless an approved architectural decision changes the sequence. Manufacturing implementation is being delivered from the Functional Specification v1.4 in dependency order; current status is not treated as complete until repository and CI evidence exists.

### Current Sales implementation step

The implemented Sales capability includes quotation management, the Sales Order
backend slice under approved ADR-0026, the Sales Delivery backend slice under
ADR-0027, and the Sales Invoice backend slice under ADR-0028. Sales Return,
Credit Note, Pricing, and Discount bounded foundations are also implemented.
Canonical audit,
optimistic-concurrency, and session-scoped branch/financial-year context
remediation are complete, including forward migrations, repository/schema
contracts, authorization, and validation. Quotation updates and lifecycle
transitions now require and atomically enforce the expected version, and
canceling a reserved order releases its Inventory reservations before the
order transition. Legacy quotation rows without
authoritative context remain a documented data-remediation residual. Canonical
Workflow/BPM submission and registered decision callbacks are now connected
for the bounded HR/Sales document profiles; provider-neutral integration
boundaries and a bounded Sales document-summary report are implemented. Finance and Tax
remain authoritative bounded dependencies. Transaction-facing Pricing/Discount
resolution is implemented for quotation creation and draft updates, with
immutable snapshots copied through order and invoice conversion. The Inventory
provider is
implemented. Under approved ADR-0035, new Sales quotation lines can carry Item
Master identity, order conversion requires an active tenant-owned warehouse and
item identity, and confirmed orders expose an idempotent reservation operation
through the typed Inventory boundary. Historical rows remain nullable and are
not backfilled. Delivery fulfillment is now activated through the typed
Inventory boundary: delivery creation requires order reservations, copies
item/warehouse identity, and delivery completion fulfills all source
reservations idempotently. Sales Return processing now invokes Inventory
return-to-stock under ADR-0037 with deterministic idempotency and transaction
rollback. An inventory-bounded
Item Master vertical slice is now implemented under the Inventory boundary with
RLS/FORCE RLS, permission/module gating, audit/versioning, optimistic concurrency,
and authenticated API coverage. The bounded Inventory foundation now persists
tenant-owned warehouses, stock balances, reservations, fulfillment issues,
receipts, and return movements under ADR-0034. Sales transaction item/warehouse
references are now additive in the order contract; delivery and return
orchestration are connected for new Inventory-backed records. The bounded Tax foundation is implemented under
ADR-0038 with tenant-scoped deterministic rules, authenticated API
administration, RLS/FORCE RLS, and invoice tax snapshots. The bounded Finance
posting foundation is implemented under ADR-0039 with idempotent invoice and
credit-note postings, RLS/FORCE RLS, and Sales references. Documents, Notifications, and external adapters remain provider-neutral where
no concrete provider exists. Richer Workflow/BPM rule evaluation and complete
cross-module atomicity remain partial.
Invoice issuance now also snapshots the UTC issue date, effective `Net N`
payment terms, and due date from Customer `creditDays` (null defaults to 30,
range 0–365). Finance-owned credit-exposure enforcement remains blocked until
Finance publishes an authoritative receivables/settlement contract; Sales does
not calculate exposure from Sales invoices.

**2026-12-01 Sales workflow callback replay handling:** the five approved Sales
document profiles (Quotation, Order, Invoice, Return, and Credit Note) now
return an already-final matching record instead of repeating its business
lifecycle transition on callback replay. Focused unit tests cover both
approved and rejected replays for each profile.

**2026-12-01 invoice payment-term vertical:** commit
`70d49b008cdff559d1d7a619ec61d827a2a97def` passed Backend CI
[46586995523](https://github.com/Sachin-Salgar/ERP/actions/runs/46586995523)
and Frontend CI
[46586995530](https://github.com/Sachin-Salgar/ERP/actions/runs/46586995530).
Backend CI included dependency audits, typecheck, unit/build/Docker checks,
PostgreSQL integration, and Browser E2E on PostgreSQL 18. Locally, unit tests,
typecheck, lint, build, migration-recovery validation, Flutter analysis, web
build, and focused Sales Flutter tests passed. Local PostgreSQL integration
could not run because `TEST_DATABASE_URL` is not configured; CI supplied that
database validation.
Sales administration
and lifecycle frontend coverage is implemented, including confirmed-order to
delivery creation; historical quotation rows without authoritative context
remain decision-gated and must not be arbitrarily reclassified.

The Sales quotation slice has passed its documented behavioral backend,
PostgreSQL/RLS, frontend, routing, security, and documentation validation
gates. The navigation matrix passed without teardown-exception suppression in
[46490828886](https://github.com/Sachin-Salgar/ERP/actions/runs/46490828886).
That shared navigation test does not independently validate the Sales
quotation flow or the remaining responsive/refresh cases.

Implementation evidence: backend unit and integration suites pass,
including quotation HTTP authentication coverage and restricted-role
PostgreSQL tenant isolation, soft-delete, rollback, search, and
RLS/FORCE RLS validation. Backend typecheck, lint, build, migration-recovery
verification, production dependency audit, Flutter analyzer, full Flutter
tests, focused Sales route/service tests, and Flutter Web build pass. Full
focused Sales route/service/widget coverage and Flutter Web build pass. The
Sales Order minimum backend slice is implemented under ADR-0026 with
accepted-quotation conversion, immutable session context, server numbering,
RLS/FORCE RLS, audit/versioning, explicit lifecycle routes, and optimistic
transition checks; focused Sales Order unit coverage passes. Docker and Trivy
were unavailable in that historical local validation, but the latest Backend
CI run [46467712023](https://github.com/Sachin-Salgar/ERP/actions/runs/46467712023)
successfully built and scanned the production container. The Sales slice still
requires its own browser-specific validation where applicable.

Specification package evidence:

- [Sales Order](../08-business-modules/sales/02-sales-order.md)
- [Sales Delivery](../08-business-modules/sales/03-sales-delivery.md)
- [Sales Invoice](../08-business-modules/sales/04-sales-invoice.md)
- [Sales Return](../08-business-modules/sales/05-sales-return.md)
- [Sales Credit Note](../08-business-modules/sales/06-sales-credit-note.md)
- [Sales Pricing](../08-business-modules/sales/07-sales-pricing.md)
- [Sales Discounts](../08-business-modules/sales/08-sales-discount.md)
- [Sales Workflow](../08-business-modules/sales/09-sales-workflow.md)
- [Sales Integrations](../08-business-modules/sales/10-sales-integrations.md)
- [Sales Reporting](../08-business-modules/sales/11-sales-reporting.md)

These documents record the implemented bounded foundations and the remaining
dependency boundaries. Workflow/BPM is connected for the bounded HR/Sales
profiles, while advanced rule behavior and cross-module integration effects
remain partial.

## 8. Verification gate disposition

The current verification pass must cover:

1. Flutter Web production build and compilation.
2. Login at desktop, tablet and mobile breakpoints.
3. Light/dark theme switching from login and authenticated layouts.
4. Responsive navigation/sidebar/top-bar behavior.
5. Branch/user/role/permission screens.
6. Authentication → tenant/branch context → authorization flow.
7. Backend authorization enforcement independent of frontend visibility.
8. Tenant isolation and transaction-local RLS behavior.
9. Regression check for existing backend tests and frontend tests.
10. Vercel production build/deployment verification.
11. Browser route deep-link, back/forward, refresh, and shell-persistence verification.
12. Final security and Core Enterprise audit after technical verification.

**Historical evidence (not current-branch verification):** The referenced
audit branch reported successful local dependency installation, typecheck,
lint, build, unit, focused migration/security integration, migration recovery,
Flutter analyzer, and Flutter tests. GitHub Actions run `34677762985` passed
database setup, migrations, fixtures, backend startup, admin E2E, limited-user
E2E, and browser navigation matrix E2E; AI Workflow Validation run
`34677763002` also passed. These run IDs must be checked against their recorded
branch and commit before being used as evidence for another ref.

**Historical branch verification:** Commit
`1600d600b39c4934772aad64fea4c56d9b6c31df` passed its backend quality and
PostgreSQL integration jobs, but its overall Backend CI run failed because the
full dependency audit reported vulnerabilities. That finding was subsequently
remediated; the old result is not the current dependency status. The previously
recorded shared-local-PostgreSQL contamination and concurrent RLS setup issue
remain historical environment notes, not proof of a current-branch failure.

**Current repository-audit verification (2026-11-30):** Full and
production-only dependency audits passed at the configured moderate threshold
on commit `b07ed44f1b89b95cabe5d07849a9378621af9b5d` (Backend CI
[46458187754](https://github.com/Sachin-Salgar/ERP/actions/runs/46458187754)
and Frontend CI
[46458194477](https://github.com/Sachin-Salgar/ERP/actions/runs/46458194477)
both passed). The consolidated PostgreSQL 18 integration and Browser E2E
workflow, including its quality and full dependency-audit jobs, passed on
`89ec8ddf39e345b0485a2833b7671f17b06cbcbc` (Backend CI
[46464937441](https://github.com/Sachin-Salgar/ERP/actions/runs/46464937441));
Frontend CI [46464937150](https://github.com/Sachin-Salgar/ERP/actions/runs/46464937150)
and AI Workflow Validation
[46464937158](https://github.com/Sachin-Salgar/ERP/actions/runs/46464937158)
also passed. These runs validate the named commits only. Production deployment
and any required developer-local verification remain outstanding.

The latest Backend CI run on commit
`340c1266833215a8ac5ad0cc4244d2863ae375c6`
([46467712023](https://github.com/Sachin-Salgar/ERP/actions/runs/46467712023))
also passed the production and full dependency audits, quality/typecheck/unit
tests/build/container scan, PostgreSQL integration, and Browser E2E jobs.
Frontend CI [46467712088](https://github.com/Sachin-Salgar/ERP/actions/runs/46467712088)
and AI Workflow Validation
[46467711988](https://github.com/Sachin-Salgar/ERP/actions/runs/46467711988)
passed on the same commit.

**Browser matrix update (2026-11-30):** Backend CI run
[46490828886](https://github.com/Sachin-Salgar/ERP/actions/runs/46490828886)
passed the authenticated route/navigation matrix, including settings/detail
routes, browser back navigation, and protected routing for admin and limited
users on commit `0b118037d5e860154cdbf56fdb116d53bb6e69f9`. The test passes
without filtering the previously reported `FocusManager` exception. Browser
forward navigation and representative responsive widths are verified; real
browser refresh/session restoration and production deployment remain residual.

**Roadmap rule:** a verification item is not marked COMPLETED until actual repository/CI/deployment evidence supports it.

## 9. Development rules

- Inspect the current repository before changing a status.
- Do not infer implementation from architecture documentation alone.
- Do not mark a capability completed merely because a screen, service stub, or specification exists.
- Do not resurrect the retired host/deployment TenantResolver architecture.
- Identity-based tenant context is canonical unless superseded by an approved ADR.
- Frontend permission visibility and route guards never replace backend authorization.
- PostgreSQL RLS remains mandatory for tenant-owned data.
- Maintain exactly one roadmap document.
- Work on the current feature branch unless explicitly instructed otherwise; do not create unnecessary branches.
- When implementation materially changes architecture, update the affected authoritative architecture/ADR documentation as required.

## 10. Reconciliation summary

The Core Enterprise frontend has the planned persistent shell and Router 2.0 implementation with shared navigation metadata and authorization readiness handling. **Core Enterprise is implementation/security ready for progression to Sales, with Browser Matrix E2E retained as a known validation residual.** This residual must not be described as a green browser matrix or as completed production deployment evidence.

### Functional Specification v1.4 implementation trace

The original Functional Specification v1.4 implementation report listed FEAT-009 Machine / Asset Master, FEAT-010 Machine Process Capability Matrix, FEAT-011 Product Process Details / Routing, FEAT-001 Work Order / Scheduling, FEAT-002 Task Sheet / Route Card, FEAT-003 Material Requisition / Issue, FEAT-004 Machine & Tooling Readiness Gate, FEAT-005 Production Output Punching, FEAT-006 Quality Output Punching, FEAT-007 Material Return Note, and FEAT-008 Rework / Rejection Variance Cost. Its statement that CI and integration validation were deferred is historical, not current: the integration suite contains `tests/integration/manufacturing-functional-spec.test.ts`, and Backend CI run [46470028738](https://github.com/Sachin-Salgar/ERP/actions/runs/46470028738) passed on commit `22a2a90e5645b93395ca96dd6888520d73cc514e`. That test covers a bounded capability-to-quality execution path; it does not by itself verify every listed feature or establish production deployment evidence.

## Frontend Functional UI Reconciliation — 2026-09-20

- **Scope:** reconciled the branch's newly implemented Functional Specification v1.4 backend additions against the Flutter UI, following `.ai/authority.md`, `.ai/workflows/feature-development.md`, and `.ai/workflows/canonical-workflow-bpm.md`.
- **Evidence inspected:** manufacturing machine/execution routes and services, workflow routes/service/contracts, existing Flutter manufacturing/workflow clients/screens, frontend route metadata, and the branch's main-vs-feature diff.
- **Implemented:** ManufacturingService now exposes machine get/update/soft-delete operations in addition to the existing creation/execution APIs. Manufacturing UI now exposes the machine master fields, status, version-aware edit/delete actions, and machine detail loading instead of only machine creation.
- **Validation:** GitHub Frontend CI and PostgreSQL Integration CI were triggered for commit `b40ff11be1aff70247464fef1c2260860c2f75d9`; both were running at reconciliation time. No pass is claimed until the runs complete.
- **Historical gap note:** the canonical Workflow/BPM UI was present for inbox/definition creation/publishing/decisions, while the backend ADR-0043 foundation remained intentionally bounded. The audit-query filtering/pagination gap recorded at that time was later closed; advanced BPM capabilities remain out of scope unless supported by approved architecture.
- **Historical immediate next step:** reconcile backend routes against Flutter surfaces and prioritize the audit-query UI. This next step was superseded by the continued reconciliation recorded below; do not treat it as current work.

## Frontend Functional UI Reconciliation — 2026-09-20 (continued)

- Re-audited backend route surfaces against the current Flutter branch instead of assuming prior gaps remained open.
- Confirmed Item Master is already implemented and routed at `/inventory/items`; tenant administration, RBAC role/permission administration, user-role/effective-permission surfaces, MFA, tax configuration, security/audit query, and the existing platform administration foundations are also present.
- Implemented the remaining concrete platform tenant lifecycle gap in `frontend/lib/modules/platform/platform_administration_screen.dart`: platform tenant creation/bootstrap, tenant edit, activate/deactivate/suspend/reactivate, guarded deletion, and refresh/error handling are now exposed against the canonical `/api/v1/platform/tenants*` endpoints.
- The implementation preserves the existing architecture boundary: platform tenant lifecycle remains a platform capability and does not introduce a second tenant/workflow engine in the frontend.
- Commit: `ab561046e6291219b10e3847861b8b7180d11d21`.
- CI status at reconciliation: AI Workflow Validation passed; Backend CI, PostgreSQL Integration CI, and Frontend CI were still running. No green claim is made until those runs complete.
- The Security Administration UI includes Audit Query filters for actor, action, resource type/ID, and correlation ID, plus ordering and page-size controls; the bounded API supports tenant-scoped filters and pagination. The earlier September audit-query gap is therefore historical, not pending work.

## Development deployment direction — 2026-11-30

The selected development setup is Vercel-hosted Flutter Web with a
self-hosted Fastify backend and developer-managed PostgreSQL on the developer's
machine. The backend and database are not deployed to a managed provider.
Vercel receives only frontend-safe build configuration; the browser calls the
backend through `API_BASE_URL`. The backend is the only application component
that connects to PostgreSQL.

The backend endpoint must be reachable from the browser/device using the
hosted frontend. A localhost API URL is only usable from a browser on the same
machine. The method for remote reachability, TLS, and CORS must be configured
before remote devices use the hosted frontend; no tunnel or reverse proxy is
assumed by this repository.

Database provisioning remains an explicit developer operation using
`npm run db:provision`; it is not coupled to normal backend startup.
Production hosting and operations remain a future decision.

## PostgreSQL Integration Remediation — 2026-11-30

- **Branch / commit:** `chore/adr42-self-hosted-deployment` /
  `1600d600b39c4934772aad64fea4c56d9b6c31df`.
- **Root cause:** integration requests and fixtures were sharing a database
  connection role that did not match the explicit `erp_app` and
  `erp_platform_executor` RLS/privilege boundaries. The CI database owner was
  also incorrectly set to `erp`, causing the procedure-owner membership
  preserved for a managed database owner to conflict with the lifecycle-function
  privilege verifier.
- **Corrected test topology:** privileged fixture setup uses the administrative
  connection; API runtime uses `erp_app`; platform operations use
  `erp_platform_executor`; and the CI database has a separate non-login owner.
  Backend CI and release test-database setup use the same topology.
- **Tenant provisioning correction:** the platform executor creates the tenant
  root and module entitlements under the required target-tenant RLS scope.
  Tenant-owned rows are then inserted by `erp_app` in a tenant-scoped
  transaction. The tenant stays suspended until that transaction commits,
  after which the platform executor applies the requested status. Failed
  tenant-data bootstrap triggers cleanup of the platform-owned rows.
- **Validation evidence:** Backend CI run
  [46422567105](https://github.com/Sachin-Salgar/ERP/actions/runs/46422567105)
  completed the quality/build job and PostgreSQL integration job successfully.
  The PostgreSQL suite passed **27/27 files and 38/38 tests**. AI Workflow
  Validation run
  [46422567168](https://github.com/Sachin-Salgar/ERP/actions/runs/46422567168)
  and Frontend CI run
  [46422567315](https://github.com/Sachin-Salgar/ERP/actions/runs/46422567315)
  also passed for the same commit.
- **Historical independent finding:** at this checkpoint, the full dependency
  security audit still failed. It was subsequently remediated and verified as
  recorded in the current repository-audit verification above.

## Main-branch audit remediation — 2026-12-01

The independent audit of `main` is being remediated in draft PR
[#61](https://github.com/Sachin-Salgar/ERP/pull/61). The changes are isolated
on `fix/main-audit-remediation` and have not been merged.

Implemented in the PR:

- Workflow submissions fail closed for unsupported document types even when
  no active policy exists or approval is disabled.
- Workflow decision callbacks receive the document version captured at
  submission. Sales submissions and callbacks reject stale versions across
  quotations, orders, invoices, returns, and credit notes.
- HR callback writes now lock the target record, short-circuit matching final
  decisions, and reject conflicting final decisions. The existing PostgreSQL
  regression proof covers leave replay; focused replay tests for the other HR
  profiles remain outstanding.
- The database provisioning contract and deployment/security guidance now
  agree that privileged platform-administrator seeding uses
  `DB_PROVISIONING_DATABASE_URL`, while `DATABASE_URL` remains the runtime
  `erp_app` connection.
- Dependency refresh proposes a reviewable automation PR instead of pushing
  dependency changes directly to `main`; it limits routine updates to
  declared semver ranges and explicitly dispatches validation against the
  candidate branch revision.
- Frontend CI builds the Flutter Web release artifact; the frontend README,
  CI workflow inventory, Python runtime pin, and historical roadmap dates have
  been reconciled.

Validation and remaining governance:

- Backend CI, Frontend CI, and AI Workflow Validation are running on PR #61;
  no pass is claimed until the latest PR head has completed all required jobs.
- The Vercel status check is independently rate-limited by the account's daily
  deployment quota. This is not evidence of a Flutter build failure; the
  release build is now checked in GitHub Actions.
- The `main` branch still has no protection rule/ruleset. Configure this in
  GitHub repository Settings after selecting the required status checks:
  require pull requests, require Backend CI, Frontend CI, and AI Workflow
  Validation to pass, block force pushes and branch deletion, and do not
  require an approval count that a single-maintainer repository cannot satisfy.
- Live Vercel environment configuration, remote backend reachability, and
  production operational health remain outside repository CI evidence.

## PostgreSQL 18 provisioning and integration-safety remediation

This bounded follow-up addresses the PostgreSQL 18 provisioning and
integration-target audit findings on `feat/hr-completion`. It does not replace
or reprioritize the current HR `IMMEDIATE NEXT STEP` above.

- Provisioning validates all four configured PostgreSQL URLs and their shared
  host, port, and database before connecting; restricted role setup is
  transactional, and the executor password comes from its configured URL.
- Integration setup now has explicit local and CI target modes, validates the
  pinned system identifier before mutation, establishes only integration roles,
  runs migrations as `erp`, and checks both runtime-role connections. The
  migration-skip setting skips migrations only.
- E2E seeding uses the same validated integration target and verified
  administrative/runtime connections. CI relies on canonical provisioning
  rather than a separate executor-password mutation.
- Seed commands load the development environment explicitly without replacing
  inherited process values. Platform executor grants, role restrictions, tests,
  and security documentation use the same exact allowlist.
- Repository-only validation passed: TypeScript typecheck, ESLint, 54 focused
  database-independent unit tests, configuration-reference generation, CI
  workflow YAML parsing, and `git diff --check`.
- No database connection, migration, provisioning, seed, integration/E2E test,
  Docker operation, or live cluster validation was performed. Local database
  readiness remains unverified until the documented safety checks are run
  against the dedicated integration cluster by an authorized operator.

### Follow-up audit — current repository state

- The HR module catalog is migration-driven: migration `0015_hr_module.sql`
  registers `hr`, while reference-data seeding does not. When integration
  migrations were skipped, setup previously lacked a readiness check and the
  HR fixture could fail later with an unknown module code. Skipped-migration
  setup now verifies every repository migration hash and the HR catalog entry
  before any role setup.
- Database provisioning now performs a read-only PostgreSQL 18/database
  preflight through the configured operator connection before role changes,
  then verifies all four dedicated connections. All four configured role
  passwords must be distinct.
- Repository validation passed: `pnpm run typecheck`, `pnpm run lint`,
  `pnpm run test:unit` (65 files, 298 tests), targeted database/config tests
  (4 files, 29 tests), `pnpm run docs:config`, `pnpm run build`, and scoped
  `git diff --check`. The optional Prettier check reported formatting warnings
  in 10 touched files; no broad formatting rewrite was applied.
- Read-only connections to the four configured development roles returned
  `ECONNREFUSED`. No PostgreSQL 18 server or integration target was available;
  integration settings were absent. No database connection was established,
  and no migration, provisioning, seed, role change, integration test, or
  Docker start/stop operation was performed. Live roles, grants, migration
  state, RLS state, and HR integration behavior therefore remain unverified.
- This follow-up does not change the roadmap's HR `IMMEDIATE NEXT STEP`.
  Database readiness is **PARTIALLY READY** pending operator-provided local
  PostgreSQL infrastructure and a safely verified dedicated integration
  target.

### Provisioning target profiles

- The canonical provisioning entry point now validates all four database URLs
  before creating database operations. Local provisioning accepts only
  `127.0.0.1:5432/newerp` with the expected operator, migration, runtime, and
  platform usernames; the four passwords must be non-empty and distinct.
- Browser E2E provisioning is available only when `CI=true` and
  `DB_PROVISIONING_PROFILE=ci-e2e`, and accepts only
  `127.0.0.1:5432/newerp_test`. All other CI/profile combinations and any
  mismatched host, port, database, or username fail before database access.
- The Browser E2E workflow generates unique role passwords for each run,
  checks that the operator password is non-empty and distinct from them, and
  does not print credentials or URLs. The existing provisioning sequence and
  PostgreSQL 18/security verification are unchanged.
- Validation passed: focused provisioning tests (72 tests), TypeScript
  typecheck, targeted ESLint, and scoped `git diff --check`. Prettier passed
  for the changed unit test and CI workflow. Its check still reports other
  modified files that were already unformatted in `HEAD`; no broad formatting
  rewrite was applied.
- No PostgreSQL connection, Docker operation, migration, seed, provisioning,
  or integration test was performed. Database infrastructure and live
  provisioning remain unverified. This work does not change the HR
  `IMMEDIATE NEXT STEP`.

### Single-file local integration configuration

- Development and integration scopes now load the same uncommitted
  `.env.local`; integration variables remain separately named, and inherited
  process values retain precedence. Local integration Compose scripts also use
  `.env.local`; CI and production continue to skip application environment
  loading.
- Integration validation still requires all four explicit integration URLs
  and the pinned `127.0.0.1:5433/newerp_test` target with system identifier
  `7715015530864635947`. Missing URLs do not fall back to development
  `DATABASE_URL`; integration URLs targeting port 5432 are rejected.
- Validation passed: 3 focused unit-test files (32 tests), TypeScript
  typecheck, targeted ESLint, and configuration-reference generation. No
  `.env.local` contents were read or changed, and no database or Docker
  operation was performed. The HR `IMMEDIATE NEXT STEP` remains unchanged.

### Verified destructive integration cleanup

- Destructive integration cleanup now validates the explicit integration target
  before connecting, then queries `SELECT system_identifier FROM
pg_control_system()` on the same administrative connection used for cleanup.
  Cleanup aborts when connection or identity verification fails.
- Teardown paths clean only resources recorded as successfully created by their
  test. Protected development/integration databases and shared roles are
  rejected, and dynamic database, role, relation, function, and trigger
  identifiers are quoted. The PostgreSQL role-security teardown tracks
  successfully created temporary roles and its disposable database, so a
  partially completed setup can clean only those recorded resources after
  revalidating the integration system identifier.
- Subsequent validation: all 34 integration files passed individually,
  including the two role-security tests isolated with test-owned roles and a
  disposable database; the prior per-file test counts do not reconcile with
  the recorded aggregate, so the exact cumulative assertion count is unknown.
  The full unit suite (408 tests), typecheck, lint, build, migration-recovery
  verification, generated configuration-reference check, and `git diff --check`
  passed. The repository-wide formatting check still reports existing
  formatting issues. The HR `IMMEDIATE NEXT STEP` remains unchanged.

### HR continuation checkpoint — 2026-12-04

- **Migration reconciliation — 2026-12-06 — COMPLETE:** the 53 migration SQL
  files, 53 `_journal.json` entries, and 53 `recovery-manifest.json` entries are
  aligned. All journal tags match the SQL file tags and every journal migration
  has exactly one matching manifest entry; migration 0048 through migration
  0052 are registered in both metadata files and have verification checks.
  The focused unit suite passed 437/437 tests, including the SQL/journal/
  manifest count-alignment regression, and
  `npx tsx scripts/verify-migration-recovery.ts` verified 53 migrations. An
  attempted integration-configured command that targeted the unit test path
  did not find an integration test and is not recorded as integration evidence.
- **Leave approval application workflows — 2026-12-06 — COMPLETE for this slice:**
  branch-specific `HR_LEAVE_REQUEST` Workflow/BPM submission, multiple approval
  levels and ALL/ANY completion, task assignment, correction/rejection,
  delegated task decisions, escalation, replay recovery, tenant/branch isolation,
  automatic approval and direct `approval_required=false` policy behavior are
  implemented and exercised. A PostgreSQL calendar-fallback parameter defect
  that blocked leave creation was fixed in `hr-service.ts`. Validation passed:
  33 focused workflow/HR unit tests and 9 PostgreSQL leave/workflow integration
  tests across `hr-workflow-transaction.test.ts` and
  `hr-leave-workflow-idempotency.test.ts`, including direct-policy approval
  and duplicate usage prevention.
- **Leave duration semantics — 2026-12-06 — PARTIAL:**
  half-day and hourly requests are now same-date constrained, and half/hourly
  leave is checked against tenant leave-type capability flags. Mixed requests
  persist `is_mixed=true` and a tenant-validated JSONB type-ID list instead of
  violating the database constraint. Full-day normalization now safely writes
  `is_mixed=false` and `[]`. Validation passed 19 HR domain unit tests, 9
  PostgreSQL leave/workflow integration tests and TypeScript typecheck.
  Mixed requests still lack an approved per-segment/date/duration allocation
  contract; no split ledger formula or segment allocation was invented.
- **Leave calendar assignment UI and precedence — 2026-12-06 — COMPLETE for
  this slice:** the Flutter leave workspace now loads and displays calendar
  definitions, employee assignments and the approved leave calendar, and
  permission-gated assignment creation uses employee/calendar selections and
  effective dates. Backend precedence remains employee-specific assignment
  first, then department/branch/company scoped calendar, then shift weekly offs.
  Validation passed Flutter analysis and 41 focused HR screen/service tests,
  plus TypeScript typecheck and HR unit coverage.
- **Leave cancellation/modification/restrictions — 2026-12-06 — PARTIAL:**
  pending/submitted and approved cancellation policy gates now cover
  policy-disable and approved-leave deadlines. Modification creation now
  enforces `allow_modification`, and `modification_approval_required=false`
  applies the existing approved-modification balance/request transaction in the
  same tenant transaction. Advance notice, duration, consecutive limits,
  blackout periods and concurrent employee limits remain enforced by backend
  policy checks. Non-empty `minimum_staffing_config` is fail-closed with an
  explicit policy-contract error because no approved staffing schema or
  headcount formula exists; no staffing threshold was invented.
  Validation passed 19 HR domain unit tests, 9 PostgreSQL leave/workflow
  integration tests and TypeScript typecheck.
- **Leave entitlement/ledger verification — 2026-12-06 — PARTIAL:**
  fixed, periodic and employee-specific entitlement plus carry-forward/
  expiry derivation pass unit coverage. PostgreSQL leave replay/idempotency
  passes one leave lifecycle test; paid, negative and LWP consumption branches
  remain inspected in source and require focused positive/negative acceptance.
  The broad `hr-domain-lifecycle.test.ts` ran against `newerp_test` but stopped
  on an unrelated position `occupied_headcount` assertion returning `undefined`
  at line 112, before later leave assertions could execute. This is recorded
  as an outstanding defect, not attributed to leave implementation.
- **Leave frontend-to-backend integration — 2026-12-06 — COMPLETE for this slice:**
  Flutter leave requests, balances, types, policies, working-day calculation,
  modifications, cancellation, workflow inbox, calendar assignments and approved
  leave calendar call existing tenant-scoped backend routes. The Policies tab
  now exposes backend-backed creation for approval and cancellation/modification
  settings. Validation passed Flutter analysis and 41 focused HR screen/service
  tests.
- **Leave test matrix — 2026-12-06 — PARTIAL:**
  migration recovery verification passed for 56 migrations; 437/437 backend
  unit tests, TypeScript typecheck, lint, build, Flutter analysis and 42 focused
  Flutter HR tests pass. Focused canonical PostgreSQL leave/workflow acceptance
  verifies paid, negative and LWP ledger categories, modification, cancellation,
  replay, rollback, and concurrent approval. The broad HR lifecycle suite
  previously stopped against `newerp_test` on an unrelated position vacancy
  assertion (`occupied_headcount` undefined) before its later leave assertions.
  Local Browser E2E was not run because ChromeDriver is unavailable. Exact-HEAD
  Backend CI run [47669661977](https://github.com/Sachin-Salgar/ERP/actions/runs/47669661977)
  passed PostgreSQL integration and the HR leave Browser E2E step. The overall
  Browser E2E job later failed in the unrelated HR recruitment workflow while
  waiting for `Requisition submitted for approval`; failure artifacts were
  uploaded. The preceding run
  [47665665318](https://github.com/Sachin-Salgar/ERP/actions/runs/47665665318)
  failed leave-request submission because the backend received invalid
  PostgreSQL time input `"1"`.
  The prior run [47659776994](https://github.com/Sachin-Salgar/ERP/actions/runs/47659776994)
  failed on the duplicate empty-valued leave-type dropdown, now fixed. The test
  field correction is in `c21a7590`; its HR leave Browser E2E step passes.
  That browser test still exercises a single leave type, not mixed-segment
  accounting. Leave acceptance remains partial pending remaining audit closure,
  and minimum staffing remains a separate unresolved policy.
- **Exact next task:** continue the HR-LEAVE-014 audit against its approved
  acceptance criteria and record any remaining gaps before declaring
  completion. Track the unrelated HR recruitment Browser E2E failure
  separately. Do not change the unapproved minimum-staffing policy.
- **HR-LEAVE-014 Mixed Leave Segment Allocation — 2026-12-06 — IMPLEMENTATION
  IN PROGRESS (audit closure pending):** Project Owner approval explicitly allows date-wise and
  same-date/partial-day segments. Migration 0053 adds normalized
  tenant-isolated segment rows and modification snapshots; migration 0054
  removes the obsolete cross-generation uniqueness restriction. Backend
  validation, append-only history, approval/replay, paid/negative/LWP
  consumption, modification and cancellation restoration are implemented.
  PostgreSQL proof passes same-date two-type halves, replay, modification,
  cancellation, invalid totals, tenant-invalid type references and paid/negative/
  LWP ledger categories. Flutter analysis and focused 42 HR tests pass. The
  isolated CI HR leave Browser E2E step passes, but covers single-type requests,
  not mixed-segment accounting. Minimum staffing remains a separate unresolved
  policy.
- **HR-LEAVE-014 ledger accounting correction — 2026-12-06:** mixed and
  single-type negative/LWP consumption now keep `used`, `paid_used`,
  `unpaid_used` and `negative_balance` in their established categories.
  Negative segments consume only negative usage; LWP segments consume paid and
  unpaid portions independently. Mixed cancellation and modification restore
  original category totals and write category-correct restoration ledger rows
  referenced by segment id. The focused PostgreSQL idempotency test passed
  all-category, repeated-cancellation, modification-replay and midpoint-rollback
  cases. GitHub Actions already executes `hr_leave_workflow_e2e_test.dart`, but
  that browser test currently covers a single leave type and overlapping dates;
  it does not provide mixed-segment Browser acceptance.
- **HR-LEAVE-014 Batch 1 continuation — 2026-12-06 — IMPLEMENTATION IN
  PROGRESS:** Accounting service corrections were already present in the
  reviewed `main` baseline; this continuation adds persisted PostgreSQL
  assertions and Browser E2E diagnostics, without changing service accounting
  code or the minimum-staffing policy. The focused canonical PostgreSQL tests
  assert aggregate balances, transaction categories and amounts, segment
  statuses, modification/cancellation restoration, replay behavior, transaction
  rollback, and concurrent approval. The workflow now captures failure response
  data, screenshots and verbose Chrome/WebDriver logs for upload. These workflow
  changes ran in Backend CI [47659776994](https://github.com/Sachin-Salgar/ERP/actions/runs/47659776994):
  isolated PostgreSQL integration passed, while the HR leave Browser E2E
  failed. The uploaded screenshot exposed duplicate empty values for the
  optional `standard_code` dropdown (`Custom leave type` plus the generic
  `None` item). The shared form now avoids adding `None` when a caller already
  supplies an empty-valued option; the focused widget regression and all
  `hr_screen_test.dart` tests pass locally. Follow-up Backend CI
  [47665665318](https://github.com/Sachin-Salgar/ERP/actions/runs/47665665318)
  passed PostgreSQL integration and cleared that dropdown assertion, then
  failed because the E2E's stale positional field index put `"1"` into the
  hourly-start time input. Commit `c21a7590` makes the test target the final
  Reason field and no longer supplies a client-calculated day count. Backend CI
  [47669661977](https://github.com/Sachin-Salgar/ERP/actions/runs/47669661977)
  passes PostgreSQL integration and the HR leave Browser E2E step; the full
  Browser E2E job fails later in HR recruitment, with artifacts uploaded.
  HR-LEAVE-014 remains in progress pending audit closure; minimum staffing
  remains unchanged and unresolved.
- **Leave policy batch 1 — 2026-12-06:** migration 0048 registers
  tenant-configurable leave foundation fields and a standard leave catalogue.
  Approved decisions HR-POL-001 and HR-LEAVE-001 through HR-LEAVE-013 are
  recorded in the authoritative HR architecture and ADR-0046. Existing leave
  types and policies remain compatible through additive columns and safe
  defaults. Implementation continues with leave catalogue activation and
  entitlement/balance verticals.
- **Leave batches 2–3 — 2026-12-06:** migration 0049 registers employee-specific
  entitlement overrides and paid/unpaid/negative balance categories. The
  entitlement engine, insufficient-balance modes and append-only carry-forward/
  expiry processing are implemented in source with focused unit coverage.
- **Leave batches 4–7 — 2026-12-06:** migration 0050 adds calendar and holiday
  assignments; leave working days are server-derived. Migration 0051 adds
  leave modification proposals and approval/rejection routes. Full Browser,
  PostgreSQL integration and CI evidence remains pending; no database-backed
  integration or migration execution was performed locally.
- **HR-EMP-05 probation confirmation follow-up — 2026-12-06:** the
  existing probation-to-active status transition now validates the effective
  date against the employee joining date and rejects future-effective status
  changes. Probation confirmation writes the controlled effective date to
  `confirmation_date` and retains status-history audit evidence. This does not
  implement configurable probation review, extension or approval policy.
- The ordered HR gate remains HR-ESS-01, but its remaining employee document
  view/download work is blocked by the shared document-storage contract. The
  HR specification explicitly prohibits adding file bindings, publication
  state, routes, permissions, or storage behavior before that contract is
  defined and verified.
- The authorized local canonical integration run passed
  `tests/integration/hr-ess-authorization.test.ts` (1 file, 1 test) against
  `newerp_test`, including own-record ownership, direct-versus-indirect
  manager scope, protected-field filtering, document-route denial, and
  disabled-HR behavior. HR-ESS-01 remains PARTIAL.
- The HR-ORG-05 worktree slice now renders the branch-scoped organization chart
  from the existing authorized, paginated employee list and exposes
  reporting-manager assignment through the existing transfer workflow.
  Generic employee updates can no longer bypass manager history; manager
  references are tenant- and branch-validated. Validation passed: 25 focused
  Flutter HR tests, `flutter analyze --no-pub`, seven HR domain unit tests,
  backend typecheck and targeted lint, and two canonical PostgreSQL integration
  tests against `newerp_test` (lifecycle and authorization). The requirement
  remains PARTIALLY IMPLEMENTED: no Browser/CI acceptance has run for this
  worktree, and future-effective transfers are rejected rather than scheduled.
- Backend CI run
  [47309153216](https://github.com/Sachin-Salgar/ERP/actions/runs/47309153216)
  passed dependency audits, quality/typecheck/unit/build/container checks and
  PostgreSQL integration. Recruitment Browser E2E passed, including corrected
  interview score submission. Employee-lifecycle E2E failed because its
  transfer test used stale field indices after the manager input was added.
  Commit `606e330` targets the current grade/date/reason fields. Exact-HEAD
  run [47312339702](https://github.com/Sachin-Salgar/ERP/actions/runs/47312339702)
  passed all non-browser jobs and PostgreSQL integration. Recruitment E2E and
  the other Browser steps passed; employee-lifecycle transfer, exit, rejoin and
  history assertions completed, but the final UI-error check found a
  223-pixel horizontal `RenderFlex` overflow. Follow-up run
  [47316259891](https://github.com/Sachin-Salgar/ERP/actions/runs/47316259891)
  passed all non-browser jobs and the other Browser steps, then localized a
  228-pixel `RenderFlex` overflow to the organization screen after creating
  the target department. Exact-HEAD run
  [47320640999](https://github.com/Sachin-Salgar/ERP/actions/runs/47320640999)
  reproduced the overflow at 225 pixels. The compact organization widget test
  passes with two long department records at 400px; the current local E2E test
  change prints Flutter diagnostics synchronously before the next Browser run.
- The HR-ORG-01/02 worktree slice now uses parent selectors populated only from
  resources the authenticated user may read. Focused Flutter screen tests
  (25), `flutter analyze --no-pub`, and the Flutter Web release build pass.
  Configurable hierarchy, effective-dated reorganization, vacancy/headcount
  lifecycle and Browser/CI acceptance remain incomplete.
- HR-SHF-02 now rejects overlapping effective-dated shift assignments on
  create/update, with employee-row locking and a concurrent-write regression
  test. Migration
  `0042_hr_employee_shift_permissions.sql` adds missing tenant-scoped CRUD
  permissions without granting them to existing roles. The canonical
  `hr-domain-lifecycle.test.ts` passed on `newerp_test` after the harness
  applied migration 0042. Bulk assignment and complete shift-history/
  acceptance remain incomplete.
- HR-SHF-02 was advanced ahead of the remaining employee/organization work
  because it was an independent, explicitly specified data-integrity defect;
  future-effective transfers still require an operational scheduler contract
  before any assignment may take effect early.
- HR-TRN-04 no longer applies an unapproved score threshold or assumes 100%
  attendance during completion. The service fails closed without changing the
  enrollment until a versioned program assessment/completion policy is
  approved and configurable. The targeted PostgreSQL lifecycle regression,
  backend typecheck and ESLint pass locally. HR-TRN-02/04 remain blocked/partial;
  no pass mark, score range or attendance rule has been invented.
- HR-EMP-01 now records the initial JOIN event transactionally and reports a
  tenant-unique employee-number collision as a conflict. The PostgreSQL
  lifecycle regression, backend typecheck and targeted ESLint pass. Approved
  Section 23.2 decision Q5-A requires concurrency-safe tenant-wide sequential
  allocation; no sequence format or prefix is specified, and allocation is
  not implemented.
- Exact-HEAD CI run 47333252026 passed security audits,
  quality/typecheck/unit/build/container checks and PostgreSQL integration.
  The HR reference-option dropdown now expands to available width and
  ellipsizes long labels. Every Browser E2E step passed, including employee
  lifecycle transfer, exit, rejoin and history; the 237-pixel organization-
  screen overflow no longer occurs. The full HR screen suite (26 tests),
  targeted Flutter analysis, formatting and `git diff --check` pass locally.
- **Immediate next implementation:** verify the HR-ORG-01/02 organization
  hierarchy Browser E2E extension in Backend CI. It exercises department
  parent selection, position department/reporting-position selection, persisted
  relationships, and hierarchy rendering. Local Flutter tests, analysis,
  formatting, CI fixture syntax validation, and `git diff --check` pass; the
  PostgreSQL-backed Browser E2E has not yet run. Do not mark the acceptance
  complete until that exact CI step passes. Afterward, continue only with
  organization/employee-master behavior that has an established data and
  operational contract. Grade mapping, headcount semantics, employment
  categories, future-effective transfer scheduling, and shared document
  storage remain blocked; do not infer them.
- **HR-EMP-01 sequence continuation — 2026-12-04:** Implemented one tenant-wide
  `EMP-000001` employee-number sequence. Omitted numbers are allocated under a
  tenant sequence row lock and existing records are used to seed the sequence;
  supplied `EMP-######` values remain supported and advance the sequence when
  their numeric suffix is higher. Branch and employee category do not create
  separate sequences. Migration `0043_hr_employee_number_sequence.sql`,
  backend/UI/unit coverage and migration recovery governance are implemented.
  Authorized canonical `newerp_test` lifecycle integration passed, including
  concurrent create allocation of `EMP-000002` and `EMP-000003`.
- **Comprehensive HR audit reconciliation — 2026-12-04:** Exact-HEAD run
  `47361043874` passed at `7d1db856` with dependency audits, quality/typecheck/
  unit/build/container checks, PostgreSQL integration and every configured
  Browser E2E step, including recruitment and employee lifecycle. The audit
  snapshot and HR architecture/roadmap status are being reconciled without
  changing approved requirements or starting new backlog implementation.
- **HR-SHF-05 / HR-ATT-02 overtime correction — 2026-12-04:** Removed
  client-supplied overtime minutes/rate. The backend resolves the employee's
  effective active shift, derives server-side eligible minutes, rejects
  duplicate/ineligible records and keeps new records `PENDING` with no
  invented amount. Authorized canonical `newerp_test` lifecycle integration,
  targeted unit/security tests, backend typecheck and Flutter checks passed.
- **HR-LVE-02 / HR-LVE-05 leave ledger correction — 2026-12-04:** Generic
  leave balance/transaction writes remain controlled and append-only.
  Encashment now enters `PENDING`, rejects duplicate pending requests and
  changes balance/ledger only on explicit transactional approval. Rejection
  does not change balance and is audited. Authorized canonical
  `newerp_test` lifecycle integration passed.
- **HR-ATT-01 attendance import replay — 2026-12-04:** Migration
  `0044_hr_attendance_import_replay.sql` and service/savepoint handling prevent
  replayed attendance punches and external references from creating duplicate
  punch state. The authorized canonical `newerp_test` lifecycle proof passed
  repeated import replay.
- **HR-ATT-05 attendance preview/commit — 2026-12-04:** Preview now validates
  attendance import rows without creating punch state. Commit is branch-
  scoped, transactional, replay-safe and idempotent after the batch reaches
  `COMMITTED`; the Flutter workspace exposes preview and commit actions.
  Unit, Flutter, typecheck, formatting and authorized canonical
  `newerp_test` lifecycle tests passed.
- **HR-ATT-05 security compatibility verification — 2026-12-04:** The legacy
  `/hr/attendance/import` and `importAttendance` compatibility path now runs
  preview and commit and requires both import create and update permissions.
  Generic batch status/count updates are blocked. Concurrent commit,
  replay and cross-branch denial passed the authorized canonical
  `newerp_test` lifecycle proof. Migration `0045` removes external-reference
  uniqueness while retaining tenant-safe punch replay protection.
- **HR cross-batch and confidential-case security — 2026-12-04:** Migration
  `0046` protects provider events by tenant/employee/direction/source/
  device-reference when supplied. Events without external references remain
  protected by employee/timestamp/direction replay identity. Legacy
  `employeeRelations` mutations are generic-read-only and list/detail access
  requires `hr.case.manage` plus branch authorization. Authorized
  `newerp_test` lifecycle verification passed.
- **HR-ADM-03 bounded audit export — 2026-12-04:** Audit export now applies
  tenant, actor, action, resource, correlation and date filters, requires
  the dedicated export permission and was verified by the authorized
  `newerp_test` audit atomicity/export integration suite. Retention/privacy
  policy and complete sensitive-category coverage remain incomplete.
- **HR-EMP-01 / HR-REC-08 employee-number sequence integration — 2026-12-05:**
  Accepted-offer conversion now uses the same tenant-locked employee-number
  allocator as direct employee creation. The focused
  `tests/integration/hr-domain-lifecycle.test.ts` regression verifies the next
  tenant sequence value and that duplicate conversion does not advance it.
  The local PostgreSQL integration test (1 file / 1 test), backend typecheck,
  and targeted ESLint passed. No migration was required. Recruitment and
  onboarding remain PARTIALLY IMPLEMENTED; Browser/CI validation for this
  exact worktree change is pending.
- **HR-EMP-01 generated-number Browser acceptance — 2026-12-05:** The
  employee-lifecycle Browser E2E now leaves the optional employee number blank
  in the supported UI, identifies the new employee by a run-unique name, and
  verifies that the generated number is non-empty, unique in the loaded
  employee set, and displayed in employee details. This covers the UI-to-
  allocator path only; duplicate-code, invalid-reference and broader
  employee-master acceptance remain separate. Flutter analysis, all 34
  focused HR screen tests, formatting and `git diff --check` pass. Backend CI
  run 47492774697 passed on exact commit `0710d5ae`, including PostgreSQL
  integration and all configured Browser E2E steps.
- **HR-EMP-01 exact sequence precision — 2026-12-05:** Migration `0047`
  widens sequence persistence from `bigint` to exact PostgreSQL `numeric`,
  while application allocation and supplied-number advancement use `BigInt`.
  The existing `employee_no varchar(50)` ceiling is enforced before sequence
  mutation. The canonical PostgreSQL lifecycle test passed exact allocation
  beyond JavaScript's safe-integer and PostgreSQL `bigint` limits, max-length
  handling, numeric-integrity checks, and tenant-RLS isolation. Typecheck,
  lint, build, targeted formatting, `git diff --check` and recovery-manifest
  verification passed. Repository-wide formatting still reports the
  pre-existing unformatted `tests/unit/hr-domain-validation.test.ts`; that
  unrelated file was not changed. HR-EMP-01 remains PARTIAL.
- **HR-EMP-01 duplicate-number conflict — 2026-12-05:** Commit `135ce78e`
  verifies the duplicate-code path at the HR API (HTTP 409 and the established
  tenant-conflict message) and at the Flutter screen (server conflict shown to
  the operator; no success message). The focused PostgreSQL lifecycle test and
  all 36 HR screen widget tests pass; Flutter analysis reports no issues.
  Employee-lifecycle Browser coverage now includes a duplicate submission and
  a reload confirming only one employee remains, but this new E2E assertion
  has not yet run against the isolated Backend CI browser service. No local
  E2E target was used because the available local backend target is not proven
  to be isolated from development data. HR-EMP-01 remains PARTIAL.
- **HR employee, transfer, and requisition reference selectors — 2026-12-05:**
  Employee and requisition creation now use department and position selectors
  populated through the existing paginated service only when the corresponding
  read permission is present. Transfer uses permission-gated department,
  position, and manager selectors, preserving current assignments when a field
  is unavailable. Empty optional references are omitted from create requests.
  The focused Flutter HR screen suite passes (32 tests),
  `flutter analyze --no-pub` reports no issues, and Dart formatting passes. No
  database or backend change was required. Continue the existing organization
  and employee-master roadmap work; future-effective transfers and HR-ESS
  document access retain their documented blockers.
- **HR-EMP-02 scalar personal information — 2026-12-05:** The employee detail
  screen displays supported scalar personal fields only with
  `hr.employee.personal.read` and offers edits only with
  `hr.employee.personal.update`; the backend independently enforces both
  employee-update and field-category permissions. Update validation now keeps
  date of birth before joining date when either value changes. Address and
  emergency-contact JSON shapes and dependant lifecycle remain undefined and
  were not invented. Validation passed: 32 Flutter HR screen tests,
  `flutter analyze --no-pub`, the 10-test
  `tests/unit/hr-domain-validation.test.ts`, TypeScript typecheck, targeted
  ESLint, and Dart format check. No database or migration change was required.
- **Organization/employee-master boundary review — 2026-12-05:** HR-ORG-03
  remains blocked from catalog-backed grade assignment: `hr_grades` has
  separate IDs/codes while employee and position grade fields are free-text
  values, with no documented mapping. HR-ORG-06 remains blocked from
  occupied/vacant/requisitioned reporting: the plan schema stores planned,
  approved and filled values, but does not define their authoritative update
  source, fiscal-period interpretation, employee allocation, or requisition
  linkage. HR-EMP-04 has no configured employment-category catalog or contract
  date fields. These contracts were not inferred or added.
- **HR-REC-02 approved-requisition creation gate — 2026-12-05:** Backend
  creation now rejects non-approved requisitions and locks the tenant-scoped
  parent row during the transaction. The Flutter form requires requisition
  read permission and offers only approved records from the current authorized
  scope and exposes the existing description column. The authorized canonical
  `newerp_test` lifecycle test passed (1 file, 1 test); all 33 Flutter HR
  screen tests, Flutter analysis, Dart formatting, backend typecheck, and
  targeted ESLint passed. No migration was required. Requirements, location,
  and publication-channel columns are absent and remain blocked pending an
  explicit data contract. Opening publication/approval lifecycle and Browser/
  CI acceptance remain incomplete. Continue with unblocked organization/
  employee-master work; preserve the documented grade, headcount,
  future-effective transfer, and shared document-storage blockers.
- **HR-REC-03 candidate profile slice — 2026-12-05:** The Flutter recruitment
  workspace supports permission-gated candidate search, profile display, and
  edits to existing name, email, phone, and source fields. Backend candidate
  create/update mutations are transactionally audited, and candidate list and
  detail reads are audited as sensitive access. Generic writes to
  `resume_document_id` fail closed because the shared document-storage
  workflow is not implemented. Skills and experience remain blocked: the
  current candidate schema has no corresponding fields or data contract.
  Focused validation passed: the canonical `newerp_test` HR lifecycle test
  (1 file, 1 test), all 34 Flutter HR screen tests, Flutter analysis, Dart
  format check, TypeScript typecheck, targeted ESLint, and `git diff --check`.
  No migration was required; candidate-profile lifecycle completeness remains
  partial.
- **HR-ORG-01/02 hierarchy Browser acceptance extension — 2026-12-05:** The
  existing employee-lifecycle Browser E2E now creates a child department via
  the authorized parent selector, creates a reporting-position relationship
  through the UI, verifies both persisted foreign-key values, and checks
  hierarchy indentation for departments and positions. The CI fixture grants
  only the existing `hr.position.read` and `hr.position.create` permissions
  required by this flow. Validation passed: 34 Flutter HR screen tests,
  `flutter analyze --no-pub`, Dart formatting, `node --check
  scripts/ci/seed-e2e.js`, and `git diff --check`. The actual Browser E2E was
  not run locally. Initial Backend CI passed audits, quality/typecheck/unit/
  build/container checks and PostgreSQL integration, but Browser E2E stopped
  in the earlier recruitment flow because its test used stale text-field
  indices after reference controls became dropdowns; the employee-lifecycle
  step was skipped. After fixing requisition fields, the next run exposed
  stale job-opening form assumptions: job-opening requisitions are now
  selected from approved-only options. The Browser test now uses those
  selectors. A later run verified the draft-opening POST but found that the
  second opening form did not close or persist. The Browser test now uses one
  UI-created draft opening, verifies that the unapproved requisition is not
  selectable and that applications are denied before approval, then submits
  the opening and enables availability through its supported UI before
  verifying a successful application. The latest run then reached candidate
  creation and found exact-text assertions that ignored the candidate-number
  prefix on list cards; those assertions now use partial-text matching.
  Backend CI run
  [47483018064](https://github.com/Sachin-Salgar/ERP/actions/runs/47483018064)
  passed its non-browser jobs and recruitment E2E, then failed the
  employee-lifecycle E2E at a stale `fields.at(8)` lookup. The employee form
  now exposes department and position as dropdowns, not text fields. The
  follow-up selects both references through the UI during employee creation
  and transfer and verifies their persisted IDs. Local validation passed:
  Flutter analysis, all 34 focused HR screen tests, Dart formatting, and
  `git diff --check`. Exact-HEAD Backend CI run
  [47484695648](https://github.com/Sachin-Salgar/ERP/actions/runs/47484695648)
  passed dependency audits, quality/typecheck/unit/build/container checks,
  PostgreSQL integration, and all Browser E2E steps, including employee
  lifecycle, on commit `99690159`. No migration or development-database write
  was performed.
- **HR-ESS-03 assigned-shift and leave-history display — 2026-12-05:** The
  identity-scoped `/ess/me` response returns shift names/effective dates under
  `ess.attendance.read`, including configured start/end times and the
  overnight flag, and attendance history under `ess.attendance.read`; leave
  request history is returned under `ess.leave.read`. PostgreSQL calendar-date
  fields (employee birth/joining dates, shift effective dates, leave start/end
  dates, and attendance dates) are returned as text to prevent JavaScript
  timezone shifts. Leave history uses the schema's `requested_at` field for
  ordering.
  The Flutter ESS screen renders shift hours/effective periods and leave request
  dates/status/day count. The canonical PostgreSQL
  `tests/integration/hr-ess-authorization.test.ts` passed (1 file / 1 test
  against the verified `newerp_test` target), proving own-record values and
  date fidelity, plus omission without the corresponding ESS permissions. The
  focused Flutter HR screen suite passed (35 tests),
  Flutter analysis, Dart formatting, backend typecheck, targeted ESLint,
  Prettier check, backend build and `git diff --check` passed. No migration or
  development-database write was performed. HR-ESS-03 remains PARTIAL: full
  published roster/calendar and leave/attendance request/action coverage
  remain. Employee leave submission remains blocked: only `ess.leave.read` is
  registered, the generic HR create path requires HR authorization and accepts
  client-supplied day counts, and approved leave rules do not yet define the
  calendar/day-count calculation for ESS. HR-ATT-03 ESS correction submission
  remains blocked because no authorized correction-window policy is defined;
  no such window was invented.
  HR-SHF-03 published roster remains blocked because the existing calendar
  rows do not establish a versioned publication lifecycle. HR-ESS-01 employee
  document access remains blocked by the shared document-storage contract.
  The HR-ORG-01/02 Browser acceptance extension remains unverified on this
  exact worktree and must not be reported as CI-verified until the isolated
  Backend CI step runs.
- **HR-ESS-01 profile summary display — 2026-12-05:** The Flutter ESS profile
  now renders designation, reporting manager, employment type/status, joining
  date, and date of birth only when that personal field is present in the
  backend's permission-filtered projection. The focused HR screen suite passed
  (35 tests), `flutter analyze --no-pub` reported no issues, and Dart format
  verification passed. No backend, migration, or database change was required.
  HR-ESS-01 remains PARTIAL because employee document visibility is blocked by
  the shared storage binding/publication contract; continue with the next
  independently implementable HR requirement rather than inferring that
  contract.
- **HR-REC-03 candidate authorization / HR-REC-04 status history — 2026-12-05:**
  Candidate list/detail/create are verified to deny actors without HR
  permissions; candidate read and mutation audit remains in place. No
  field-category candidate PII matrix is documented, so role-specific
  redaction remains unresolved. Applications now record initial and changed
  statuses as tenant-scoped append-only audit events in the mutation
  transaction. Generic creation cannot set an initial status and generic
  mutation cannot set `HIRED`; accepted-offer conversion records `HIRED` in
  the same transaction as employee/onboarding creation. Validation passed:
  the canonical `newerp_test` lifecycle and authorization proofs (2 files /
  2 tests), TypeScript typecheck, targeted ESLint, all 35 HR screen tests,
  Flutter analysis, Dart formatting and `git diff --check`. No schema
  migration or development-database write was performed. HR-REC-03 remains
  partial for approved PII field policy, skills/experience and document
  storage; HR-REC-04 remains partial for non-joining/reopen behavior and
  Browser acceptance.
- **HR-REC-05 candidate screening safeguards — 2026-12-05:** Screening
  attribution now uses the authenticated actor; caller-supplied reviewer,
  score and status fields are rejected, and screening reads/mutations are
  audited with mutation events in the same transaction. The canonical
  `newerp_test` lifecycle and authorization proofs pass (2 files / 2 tests),
  including permission denial, actor attribution, audit evidence and
  fail-closed policy fields. No migration was required. Assigned-reviewer
  authorization remains blocked by the absent reviewer-assignment contract;
  score/outcome criteria, evidence lifecycle and HR-REC-05 remain partial.
- **HR-EMP-02 personal-field authorization and address UX — 2026-12-05:**
  Employee profile address is now displayed and editable only in the existing
  personal-information panel, which is shown only with
  `hr.employee.personal.read`; the edit field is included only with
  `hr.employee.personal.update`. `tests/integration/hr-employee-field-authorization.test.ts`
  passed against the canonical `newerp_test` harness: an actor without
  personal-field permissions receives 403 and cannot read the field, while an
  authorized edit/read succeeds and produces category-only audit metadata.
  The focused Flutter HR screen suite passed (35 tests), Flutter analysis and
  Dart format checks passed, and `pnpm exec tsc --noEmit` passed. No migration
  or development-database write was performed. HR-EMP-02 remains PARTIAL:
  category-specific ownership/change-request policy, complete field history,
  and a structured emergency-contact/dependant contract remain incomplete.
  Continue with the next independently implementable employee-master item;
  do not infer those contracts.
