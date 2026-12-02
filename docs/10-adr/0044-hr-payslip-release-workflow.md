# ADR-0044: Optional Workflow Approval for Payslip Release

**Date**: 2026-12-02
**Status**: Approved
**Approval Date**: 2026-12-02
**Approved By**: Sachin Salgar — Project Owner
**Scope**: HR payslip-release integration with the existing Workflow/BPM platform

> **Approval record:** Sachin Salgar approved this ADR as Project Owner on
> 2026-12-02. Project Owner approval is final under
> [project governance](../00-overview/02-governance.md); no Architecture Review
> Board approval or unanimity is asserted. This ADR amends ADR-0043's
> workflow-configuration ownership as specified below and authorizes the
> bounded `HR_PAYSLIP_RELEASE` integration.

## Context

ADR-0043 authorizes the shared Workflow/BPM platform and enumerates its
supported HR document types. `HR_PAYSLIP_RELEASE` is not currently among them.
The HR architecture separately defines an explicit, permission-protected
payslip release after the payroll run has been approved and closed. A second
release approval is not mandatory by default, but a tenant may need to require
an additional approval before employee disclosure.

Implementing that optional gate as HR-specific approval logic would duplicate
the platform workflow engine and violate the shared Workflow ownership
boundary. The integration therefore uses the existing Workflow/BPM
platform, subject to the same tenant, branch, authorization, audit,
idempotency, and transaction requirements.

## Decision

Add `HR_PAYSLIP_RELEASE` as a supported HR Workflow document type under ADR-0043,
using the existing Workflow/BPM platform and its branch-specific, versioned
configuration.

This decision preserves the approved baseline:

- The existing payroll-run Workflow approval remains mandatory; the run must be
  approved and closed before a payslip can be released.
- No additional payslip-release approval is required by default. Tenants may
  opt into a separate release workflow through the existing Workflow
  configuration. Tenant Administrators control the assignment and revocation
  of `workflow.configuration.manage` through existing tenant RBAC; only
  authorized tenant users may configure workflows in their authenticated
  branch context.
- Release remains a distinct business action and requires the explicit
  `hr.payroll.payslip.release` permission. Workflow approval does not grant that
  permission or itself disclose the payslip.
- Withdrawal remains a distinct action requiring
  `hr.payroll.payslip.withdraw`; it is not implicitly approved by a release
  workflow.
- Existing separation-of-duties policy, immutable release history, and
  employee visibility rules remain in force. This ADR does not change
  their defaults or configuration.

For a tenant/branch with an active release Workflow configuration requiring
approval, an authorized release request starts a Workflow instance for a
specific payslip version. Successful Workflow completion would only authorize
the release to proceed; it would not itself publish the payslip. An actor with
the separate release permission must explicitly perform the release action,
which revalidates the payroll run, payslip version, separation-of-duties policy,
tenant entitlement, and branch scope. If no release-approval configuration is
active, the existing explicit release path remains available without a second
approval. An invalid or contradictory active configuration must fail closed
rather than bypass its configured approval. Workflow definition versions
remain audited and effective-dated; permission assignment and revocation use
the existing audited tenant RBAC contract.

## Lifecycle and Boundaries

### Payroll finalization and release

1. The existing payroll-run Workflow and finalization lifecycle complete under
   the current HR/payroll rules.
2. The run is verified approved and closed before a release request is accepted.
3. If the tenant's active branch-specific release policy requires approval, the
   request creates a Workflow instance pinned to the active configuration
   version and the exact payslip version.
4. Workflow completion is not itself publication. An actor holding the
   dedicated release permission must explicitly perform the separate release
   transition, which rechecks all current authorization and business
   preconditions and creates the existing immutable release snapshot.
5. Where no separate approval is configured, the existing direct, explicit
   release action continues to apply.

HR remains authoritative for payroll and payslip state. Workflow owns its
definitions, instances, tasks, decisions, delegation, and escalation state; it
must not write HR-private tables directly. Where the Workflow decision and HR
release transition share a database transaction, they must use the existing
UnitOfWork contract. No distributed atomicity is implied.

### Withdrawal

Withdrawal remains a separate, explicitly authorized HR operation. A pending
release workflow must not disclose a payslip; cancellation or withdrawal of
that pending request must use the existing Workflow cancellation and audit
contracts and leave its history intact. Withdrawing an already released payslip
must use the dedicated withdrawal permission, retain the immutable release
history, and prevent further ESS visibility according to the existing HR
contract. Withdrawal must not be interpreted as a successful release approval.

### Correction and reissue

This proposal does not select among the payroll correction modes recorded in
HR policy decision Q29. A correction must use the separately authorized payroll
correction path and must not overwrite an existing finalized or released
version. A replacement payslip version, when produced by that path, is a new
release subject and must pass the then-active release policy independently;
its Workflow instance must reference that exact version. Existing release and
Workflow history remains immutable. Any decision to withdraw a previously
released version continues to use the explicit withdrawal operation; no
implicit withdrawal or replacement is introduced here.

### Authorization, isolation, audit, and idempotency

- Every request, Workflow callback, release, cancellation, and withdrawal
  revalidates the authenticated actor, dedicated HR action permission, HR
  entitlement, tenant and branch scope, payroll-run state, payslip ownership
  and version, and configured separation-of-duties policy.
- Workflow task authority does not imply the HR release permission. A Workflow
  approver cannot publish a payslip solely by approving its task.
- Tenant and branch context are server-derived. PostgreSQL RLS and the existing
  Workflow source-module entitlement checks remain mandatory. Cross-tenant or
  disabled-HR actions fail closed.
- The existing audit platform records the request, workflow decision, release
  or cancellation outcome, withdrawal, actor, tenant, branch, payslip version,
  workflow instance/version, and relevant authorization context. Sensitive
  reads and disclosures continue to follow the HR ESS audit policy.
- Replayed or concurrent requests and callbacks must not create duplicate
  workflow instances, duplicate release snapshots, or conflicting lifecycle
  transitions. They use the existing idempotency, transaction, and concurrency
  controls, scoped to the tenant and exact payslip version.

### In-flight workflow behavior

An in-flight release workflow remains pinned to the definition version with
which it began, consistent with ADR-0043. Later configuration changes affect
new requests only. A workflow must never silently migrate to a new route or
version. Cancellation, explicit reassignment, or any migration of an existing
instance follows the existing Workflow contracts and is audited.

Disabling HR suspends access and actions while retaining workflow instances,
tasks, decisions, and HR release data; re-enabling HR restores access to
permitted retained state. It must not delete, auto-approve, or rewrite an
in-flight release workflow.

## Rationale

This decision permits tenant-specific release controls without creating a
second workflow engine or weakening the existing payroll approval, explicit
release permission, HR ownership, immutable history, or tenant isolation
boundaries.

## Alternatives Considered

### Keep all release approvals outside Workflow

Rejected as the target architecture because it would require tenant-specific
release approval to be implemented outside the shared Workflow/BPM platform.
The existing direct-release behavior remains until the approved integration is
implemented and verified.

### Require a second approval for every payslip release

Rejected because the approved HR policy does not require a second approval by
default and tenant policy must remain configurable.

### Treat payroll-run approval as payslip-release approval

Rejected because payroll finalization and employee disclosure are separate
business actions with distinct permissions and audit events.

## Compatibility

On implementation, existing tenants and release configurations retain their current
behavior. No release Workflow becomes required solely because the type is
registered. Tenant/branch configurations that opt in apply only to new release
requests; existing release records are not converted into Workflow instances.
The existing no-second-approval path remains the baseline when no active
release-approval configuration requires approval.

The implementation must use the established Workflow profile mechanism and
additive, forward-compatible migrations where required. It must not add a
profile-registration migration when existing registration is sufficient.

## Migration and Rollback Considerations

Implementation must:

- register the Workflow profile and callback through the approved mechanism;
- add the tenant-scoped `workflow.configuration.manage` permission through an
  additive migration and use the existing tenant RBAC assignment and audit
  contracts; do not retain platform-only configuration routing;
- add other persistence only where required by the established lifecycle and
  use the existing migration and recovery conventions;
- preserve all existing tenant grants, release records, Workflow history, and
  in-flight instances;
- provide migration and recovery verification against PostgreSQL; and
- prevent a direct release from racing or bypassing a pending required Workflow
  for the same payslip version.

Rollback must stop new Workflow submissions for the profile without deleting
instances, tasks, decisions, or release history. In-flight requests must be
completed or explicitly cancelled through authorized, audited Workflow
operations; they must not be silently converted to direct releases. Direct
release may be restored for new requests only after the configured workflow
gate is safely disabled and no pending required instance can be bypassed.

## Security Considerations

The integration adds a security-sensitive disclosure gate. Workflow approval
must not replace HR authorization, tenant/branch checks, module entitlement,
separation of duties, or explicit release permission. All checks must be
re-evaluated at the final release transition to prevent stale authorization,
version substitution, IDOR, cross-tenant access, replay, and time-of-check /
time-of-use errors. Failure of Workflow, audit, authorization, or transactional
consistency must not result in a success-shaped release.

## Consequences

When implemented, tenants can configure an optional, branch-specific, versioned
approval step before payslip disclosure while preserving the existing default
and separation between HR-owned payslip state and Workflow-owned approval
state. The integration adds callback, cancellation, concurrency, migration,
recovery, and security-test obligations. It does not complete payroll
correction/reissue behavior or select a correction mode.

## Acceptance Criteria

1. The Project Owner approval is recorded; no Architecture Review Board
   approval or unanimity is required or claimed.
2. No second release approval is required by default; a tenant can configure
   the optional Workflow using the existing Workflow configuration and
   tenant-authorized permission.
3. Payroll Workflow approval and run closure remain prerequisites.
4. A separate release action and explicit release permission remain mandatory
   after Workflow completion.
5. Withdrawal remains separately authorized and does not erase release or
   Workflow history.
6. Every replacement payslip version follows its own configured release gate;
   earlier versions are never overwritten.
7. Workflow authorization, audit, tenant/branch isolation, module entitlement,
   idempotency, and in-flight version pinning are verified against PostgreSQL.
8. Replays, concurrent callbacks, permission revocation, disabled HR,
   cross-tenant requests, and direct-release attempts during pending approval
   fail safely or resolve idempotently.
9. Migration, recovery, rollback, and compatibility tests preserve existing
   grants, data, and workflow instances.

## Implementation Status

The current implementation work registers `HR_PAYSLIP_RELEASE` through the
shared Workflow profile map, adds a validation-only callback and a pending
approval release gate, preserves the separate explicit release action, and
routes workflow configuration through authenticated tenant/branch RBAC. The
additive migration registers `workflow.configuration.manage`; a separate
document-profile migration is not required.

Backend typecheck, lint, build, 254 unit tests, migration recovery metadata
verification, and focused Flutter HR screen tests pass locally. PostgreSQL
integration tests could not start because `TEST_DATABASE_URL` is not configured.
Exact-commit GitHub Actions evidence is pending. Replacement payslip versioning
remains unimplemented because HR policy Q29 has not selected a correction or
reissue mode. See the roadmap checklist for acceptance-criterion evidence and
remaining validation.

## Related Documents

- [ADR-0043: Configurable Branch-Specific Workflow and Approval Engine](./0043-workflow-bpm-engine.md)
- [HR Module Architecture](../08-business-modules/08-hr-module-architecture.md)
- [Implementation Roadmap](../00-overview/03-implementation-roadmap.md)

## Implementation Status — 2026-12-02

The Project Owner approved this ADR on 2026-12-02. Implementation is authorized
but not complete. At the time this status was recorded, no Workflow profile,
callback, production behavior, or migration for `HR_PAYSLIP_RELEASE` had been
implemented.

The existing release/withdrawal code and PostgreSQL integration test are
uncommitted in the worktree; the test has not run because `TEST_DATABASE_URL`
is unset. No current-commit GitHub Actions run verifies those changes.
Readiness findings and acceptance-criteria status are tracked in the HR
implementation roadmap. ADR-0043's workflow-configuration ownership is
amended by this ADR and its 2026-12-02 Project Owner-approved amendment.
