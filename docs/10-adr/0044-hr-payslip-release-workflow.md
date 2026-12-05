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
- The actor must also have explicit access to the payslip's branch through the
  tenant-scoped `user_branch_access` relationship. Tenant Administrators may
  assign or revoke selected branch access through existing tenant membership
  administration. Permission and branch access are revalidated for each
  sensitive operation; revocation blocks subsequent operations. Branch is an
  application authorization scope, not a PostgreSQL RLS boundary; RLS remains
  tenant-scoped under ADR-0041.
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

The Project Owner-approved correction policy replaces the active payslip with
a new immutable version while preserving historical versions and release
records. A correction requires an authorized HR actor, a mandatory reason, an
expected active version, and an idempotency key. The current implementation
allows only the payslip display metadata keys `employeeDisplayName`,
`employeeCode`, `employeeIdentificationReference`, `description`, `remarks`,
and `presentationFormat`; it does not change payroll-owned calculations or
amounts. A correction that changes payroll calculations or amounts must use
the authorized payroll-adjustment process; it must not mutate or reopen an
approved or closed payroll run. Every replacement is a new release subject and
must pass the then-active release policy independently; its Workflow instance
must reference that exact version. ESS shows only the latest successfully
released version as current and continues to show the prior released version
while a replacement is pending. Any decision to withdraw a previously
released version continues to use the explicit withdrawal operation;
correction does not erase prior release or Workflow history.

### Authorization, isolation, audit, and idempotency

- Every request, Workflow callback, release, cancellation, and withdrawal
  revalidates the authenticated actor, dedicated HR action permission, HR
  entitlement, tenant and branch scope, payroll-run state, payslip ownership
  and version, and configured separation-of-duties policy.
- Branch authorization requires both the explicit release permission and
  active user-to-branch access. Branch grants and revocations are controlled
  by Tenant Administrators through tenant membership administration and are
  audited. The existing authorization schema has no effective-date fields for
  these grants; no effective-date semantics are inferred or added here.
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

Tenants can configure an optional, branch-specific, versioned approval step
before payslip disclosure while preserving the existing default and separation
between HR-owned payslip state and Workflow-owned approval state. Q29-approved
display corrections create immutable, version-pinned release subjects; this
ADR defines their release gate, not authorization for payroll-amount
adjustments. The integration adds callback, cancellation, concurrency,
migration, recovery, and security-test obligations.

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
   earlier versions and release records are never overwritten. Amount-changing
   corrections use the authorized payroll-adjustment process and never mutate
   an approved or closed payroll run.
7. Workflow authorization, audit, tenant and application-level branch
   isolation, module entitlement, idempotency, and in-flight version pinning
   are verified against PostgreSQL. PostgreSQL RLS continues to enforce
   tenant isolation only, consistent with ADR-0041.
8. Replays, concurrent callbacks, permission revocation, disabled HR,
   cross-tenant requests, and direct-release attempts during pending approval
   fail safely or resolve idempotently.
9. Migration, recovery, rollback, and compatibility tests preserve existing
   grants, data, and workflow instances.

## Implementation Status

`HR_PAYSLIP_RELEASE` is registered through the shared Workflow profile map.
Its callback validates eligibility and the pinned document version without
publishing; the separate, explicitly authorized release action remains
mandatory. Authenticated tenant/branch routes use `workflow.configuration.manage`
for Workflow configuration. Additive migration
`0035_workflow_config_tenant_authorization` registers that permission, and
`0036_user_branch_access_multi_branch` aligns the grant index with explicit
multi-branch access without changing existing grants. No document-profile
migration is needed. Additive migration `0037_hr_payslip_correction_versions`
adds immutable tenant-RLS display-correction records, per-document-version
release history, and the active-version pointer. Backend correction and
version-history routes require `hr.payslip.update` and an explicit separate
release action; each replacement is version-pinned to the shared Workflow
profile. ESS selects only the active released document version. The focused
PostgreSQL integration assertions and migration recovery entry are present,
but PostgreSQL CI has not yet verified migration `0037` or those tests.

Backend CI
[run 46872589509](https://github.com/Sachin-Salgar/ERP/actions/runs/46872589509)
passed on exact commit `738d61b2a1885eba341861c9249ef13efd39035f`, including
PostgreSQL 18 integration (34 files/55 tests), all eight configured Browser
E2E steps, quality/typecheck/unit/build/container checks, dependency audits,
container vulnerability scan, and migration recovery-manifest verification.
Local PostgreSQL integration could not run because `TEST_DATABASE_URL` is not
configured; no local database was created or substituted.

That run verifies the original release-workflow baseline, not the current
correction implementation or every acceptance criterion. The in-progress
correction operation is restricted to display metadata; amount-changing
corrections remain unavailable because no authorized payroll-adjustment
create/approval workflow exists and the existing adjustment table is only
consumed by payroll calculation. Explicit cross-branch grant/revoke audit,
PostgreSQL integration coverage, and migration
`0036_user_branch_access_multi_branch` passed Backend CI
[46885375306](https://github.com/Sachin-Salgar/ERP/actions/runs/46885375306)
on exact commit `4b6cd72764fde2b601b6ca3ee4fb901974009212`, including
PostgreSQL integration and Browser E2E. Workflow cancellation and platform-default configuration
remain outstanding; see the roadmap checklist for evidence and blockers.

## Related Documents

- [ADR-0043: Configurable Branch-Specific Workflow and Approval Engine](./0043-workflow-bpm-engine.md)
- [HR Module Architecture](../08-business-modules/08-hr-module-architecture.md)
- [Implementation Roadmap](../00-overview/03-implementation-roadmap.md)
