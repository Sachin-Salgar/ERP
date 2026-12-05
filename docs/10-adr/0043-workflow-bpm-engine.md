# ADR-0043: Configurable Branch-Specific Workflow and Approval Engine

**Date**: 2026-09-12  
**Status**: Approved  
**Approval Date**: 2026-09-12  
**Approved By**: Project Owner following architecture review  
**Scope**: Generic configurable workflow and approval capability for Procurement, HR, and Sales business documents

## Context

The ERP contains multiple business documents and processes that may require approval before they can proceed to their next business state. Approval requirements must be configurable rather than hard-coded into individual modules, while preserving tenant and branch isolation, authorization, auditability, and deterministic historical behavior.

## Decision

The ERP will provide a generic, configurable, branch-specific Workflow/BPM engine. It can be attached to supported ERP business document types. Individual modules determine which document types expose workflow configuration; the workflow platform remains generic. Workflow configuration is managed by tenant-authorized users with the `workflow.configuration.manage` permission and is branch-specific. The Tenant Administrator controls assignment and revocation of this permission through the existing tenant RBAC contract.

The approved integrations are Purchase Order in Procurement, configured HR
approval-bearing records, and configured Sales approval-bearing records.
Procurement, HR, and Sales remain authoritative owners of their private data,
persistence, and document lifecycles. Workflow owns workflow definitions,
versioned definitions, instances, approval levels, assignments, decisions,
delegation, and escalation state, and must integrate with modules through
explicit application/domain contracts rather than writing module private tables.

The approved HR document types are `HR_LEAVE_REQUEST`,
`HR_RECRUITMENT_REQUISITION`, `HR_PAYROLL_RUN`,
`HR_ATTENDANCE_CORRECTION`, `HR_EMPLOYEE_REQUEST`,
`HR_PAYROLL_REIMBURSEMENT`, and `HR_PAYROLL_LOAN`.

The approved Sales document types are `SALES_QUOTATION`, `SALES_ORDER`,
`SALES_RETURN`, `SALES_INVOICE`, and `SALES_CREDIT_NOTE`. Sales approval
configuration is branch-specific and must not bypass Sales lifecycle invariants,
Pricing/Discount snapshots, Tax/Finance posting, Inventory effects, or document
immutability rules.

## Workflow Configuration

Each supported workflow may configure:

- whether approval is required;
- approval rules;
- approval levels;
- approver resolution;
- approval completion policy;
- rejection behavior;
- delegation behavior;
- escalation behavior;
- cancellation behavior.

A workflow may explicitly require approval or allow the underlying module lifecycle to proceed without an approval workflow.

For the bounded Purchase Order integration, configuration scope is exactly
tenant + branch + document/workflow type. There is no tenant-wide fallback,
inheritance, cross-branch workflow, or cross-tenant workflow. Configuration
versions use `DRAFT -> VALIDATED -> ACTIVE -> SUPERSEDED/RETIRED`; invalid
versions cannot activate, only one active version applies to a branch/document
combination, and existing instances remain pinned to their starting version.
Activation and effective dating reuse the Enterprise Configuration Framework.
The tenant permission `workflow.configuration.manage` is required for
configuration administration and is managed through existing tenant RBAC.

The bounded Purchase Order profile uses `approval_required`, parallel approval
levels, and `ALL` or `ANY` completion policies. A submitted Purchase Order with
approval disabled completes workflow without approval tasks and may become
`APPROVED`; an approval-required order becomes approved only after every level
is satisfied. Rejection permanently ends the current instance and sets the
Purchase Order to `REJECTED`. Correction returns the order to `DRAFT` while
retaining the historical instance; every later submission creates a new
instance. Where restart is configured, only affected levels restart.

Delegation is validity-bound, authorized, revocable, expiring, and
non-recursive. Escalation uses the existing durable Scheduler Service with
calendar time (weekends and holidays do not pause it), durable idempotent state,
and the existing Notification Service for notification intents. Protected
Procurement and Workflow transitions, audit records, and required outbox records
share the existing UnitOfWork boundary. Workflow actions are idempotent and
concurrency-safe through existing optimistic checks and row locking patterns.

## Rule Model

Workflow rules are configurable rather than hard-coded. The model shall support conditions including document type, branch, department, requester/user, role, amount, currency, supplier, customer, item/category, cost center, project, and applicable document attributes/custom fields. The architecture remains extensible for future rule conditions.

## Approver Resolution

The engine shall support resolution from a specific user, role, department/role combination, dynamically resolved relationship, branch-specific organizational relationship, and other explicitly supported resolver types. Resolution uses workflow configuration and document/request context.

## Approval Execution

Approval levels execute in parallel. When multiple approvers are assigned to a level, completion behavior is configurable, including all assigned approvers or any assigned approver, subject to the supported rule set.

## Rejection

Rejection behavior is configurable per workflow. Supported outcomes may include permanent rejection, return to requester for correction, return to a previous approval level, workflow restart, or document cancellation.

## Modification After Approval

If document changes affect approval conditions, only affected approval levels are restarted. Unaffected levels are not unnecessarily restarted. Affected-level determination follows configured rule conditions and data dependencies.

## Delegation

An approver may delegate approval responsibility to another user. Delegation is controlled and auditable. A delegated approver cannot further delegate the delegated responsibility.

## Escalation

Escalation is configurable per workflow and may include reminders, escalation to another approver, escalation to a manager, escalation to a branch administrator, or subsequent escalation levels. Escalation timing is configurable and uses calendar time; weekends and holidays do not pause or extend escalation timers.

## Cancellation

Cancellation is configurable. The workflow configuration determines which authorized actors may cancel an active workflow, such as requester, current approver, administrator, or another configured role.

## Workflow Versioning

Workflow configurations are versioned. New documents use the newly active configuration version. Existing active workflows continue using the version under which they were created and are not automatically recalculated when a new version is published.

## Configuration Ownership

The Tenant Administrator controls which tenant users and roles receive
`workflow.configuration.manage` through existing tenant RBAC grants and
revocations. Assignment and revocation are audited. Workflow definition
versions retain their existing effective dating and branch-specific scope;
configuration changes do not alter in-flight workflow instances. A user may
administer only the branch configuration available in their authenticated
tenant and branch context. Ordinary users without the permission cannot modify
workflow definitions.

## Branch Scope

Workflow configurations are branch-specific. A workflow configured for one branch does not automatically apply to another. Workflow execution uses the branch associated with the applicable business document and does not cross branch boundaries. Cross-branch workflow behavior requires a future explicit architectural decision.

## Audit Requirements

Significant workflow actions shall be auditable, including creation, submission, assignment, approval, rejection, return for correction, delegation creation/execution, escalation, reminders, cancellation, restart, affected-level restart, and completion. Workflow audit records identify workflow/document context and actor and use the existing ERP audit foundation rather than an independent audit architecture.

## Authorization and Isolation

Workflow execution respects authentication, authorization, tenant isolation, branch isolation, PostgreSQL RLS, and transaction boundaries. Workflow cannot bypass authorization of the underlying business document. Approval authority is validated against effective workflow configuration and actor authorization context.

## Transactional Behavior

Where a business document transition and workflow state transition must be atomic, they occur within the same transaction boundary. The workflow implementation does not introduce an independent transaction model that can leave document and workflow state inconsistent.

## Idempotency and Concurrency

Workflow actions are safe against duplicate requests and concurrent approval attempts. The implementation prevents duplicate approvals/rejections/escalations, conflicting transitions, and approval of invalid workflow states. Persistence follows existing transaction, concurrency, and idempotency patterns.

## Notifications and Asynchronous Processing

Workflow may integrate with the existing Notification and Scheduler platform services. This ADR does not select a new provider. Workflow notifications, reminders, and escalation jobs use approved platform contracts where applicable. New provider or operational behavior requires its own approved decision if not already covered.

## Alternatives Considered

### Fixed approval hierarchy

Rejected because it cannot adequately support different organizational approval policies.

### Hard-coded approval logic in each ERP module

Rejected because it duplicates workflow behavior and makes policy changes require code changes.

### Global workflow configuration

Rejected because approval policy must be capable of differing between branches.

### Recalculate existing workflows after configuration changes

Rejected because historical approval processes must remain deterministic and continue using their original policy version.

### Sequential approval only

Rejected because the workflow platform must support parallel approval.

## Consequences

Positive consequences include reusable approval behavior, configurable business policies, branch-specific policies, deterministic history, first-class delegation/escalation, auditable actions, configurable completion policies, and affected-level-only restart.

Negative consequences include administrative configuration complexity, rule evaluation complexity, versioning lifecycle complexity, dependency on organizational/role data, concurrency requirements, and careful authorization/audit handling for delegation and escalation.

## Explicit Non-Goals

This ADR does not define workflow administration UI, a specific workflow vendor/provider, a specific notification provider, a specific scheduler provider, cross-branch workflows, cross-tenant workflows, arbitrary executable code inside workflow rules, an external BPM engine, accounting-specific approval rules, module-specific document lifecycle rules, module-specific approval thresholds, or a universal list of ERP documents requiring approval.

Individual modules must define their document-specific workflow configuration and business rules.

## Acceptance Criteria

1. A supported document type can be configured with approval required or not required.
2. Workflow configuration is branch-specific.
3. Workflow rules evaluate approved configurable conditions.
4. Approvers can be resolved using supported user, role, department, and dynamic mechanisms.
5. Approval levels execute in parallel.
6. Approval-level completion behavior is configurable.
7. Rejection behavior is configurable.
8. Modification can restart only affected approval levels.
9. Delegation is supported and cannot be recursively delegated.
10. Escalation is configurable per workflow.
11. Escalation uses calendar time and is not paused by holidays/weekends.
12. Cancellation behavior is configurable.
13. Workflow configurations are versioned.
14. Existing workflows retain their original configuration version.
15. New workflows use the currently active configuration version.
16. Workflow actions are audited.
17. Authorization is enforced for workflow actions.
18. Tenant and branch isolation are preserved.
19. PostgreSQL RLS remains effective.
20. Concurrent/duplicate workflow actions cannot produce invalid state transitions.
21. Workflow state transitions preserve required ERP transaction boundaries.
22. No workflow operation bypasses authorization of the underlying business document.
23. The implementation supports the approved Procurement, HR, and Sales
    document types listed in this ADR.
24. Purchase Order submission starts a branch-specific workflow, and every
    resubmission starts a new historical instance.
25. Workflow does not directly mutate Procurement private tables.
26. Configuration administration requires `workflow.configuration.manage` in
    an authenticated tenant context and is scoped to the user's authorized
    branch.
27. Delegation, escalation, notification intents, audit, idempotency, and
    concurrency use the existing platform contracts.

## Implementation Guidance

This ADR authorizes implementation of the generic Workflow/BPM foundation
through the bounded Procurement Purchase Order, HR, and Sales integrations
described above. It does not authorize arbitrary module workflows, a workflow
designer UI, an external BPM provider, or an external message broker.
Implementation shall proceed as bounded vertical slices while preserving each
module's ownership and the existing platform contracts. Manufacturing and future
Quality/Asset integrations require separate implementation evidence and, if they
introduce a new document profile or business callback, an explicit ADR scope
extension.

**Approved amendment (2026-12-02):** The Project Owner approved the Tenant
Administrator-controlled assignment and revocation of
`workflow.configuration.manage`. This supersedes the former Global
Administrator/platform-context configuration ownership rule; all other
decisions in this ADR remain unchanged.

## Current Implementation Status (reconciled 2026-12-02)

The canonical Workflow/BPM foundation is implemented with bounded Purchase Order integration and registered callback paths for the approved HR and Sales document profiles. Sales callbacks must enforce the document version captured by the workflow instance; a Sales document edited after submission must not be approved against its newer state. HR callbacks currently use row locks and final-state guards for replay safety; universal optimistic-version enforcement is not claimed because not every HR workflow table has a version column. Unsupported document types fail closed even when no active policy exists or the policy disables approval. The foundation currently covers versioned definitions, publication, tenant/branch-scoped instances and tasks, role-based approval assignment, configurable required approval counts for the current sequential-level model, approve/reject/correction decisions, requester self-approval prevention, decision audit, delegation persistence/API foundation, escalation trigger/scheduling foundation, notification hooks, idempotency/concurrency controls, and a module callback/handler mechanism.

Migration `0032_workflow_source_module.sql` persists source ownership for
definitions, versions and instances. Ownership is derived from the approved
Purchase, HR and Sales document profiles listed by this ADR; unsupported
document types fail closed rather than receiving an inferred owner. Workflow
reads and operations are gated by the tenant entitlement for the owning
module. Disabling a source module suspends access and actions while retaining
workflow/task/escalation state; re-enabling restores access. PostgreSQL
integration coverage is in
`tests/integration/workflow-source-module-entitlement.test.ts`, with related
canonicalization and Purchase API fixture updates. Backend CI
[run 46825928789](https://github.com/Sachin-Salgar/ERP/actions/runs/46825928789)
passed PostgreSQL integration (32 files / 46 tests) and all eight configured
Browser E2E steps,
plus quality/typecheck/unit/build/Docker and dependency-audit jobs on commit
`c006a51a97b319caa652ddfa41f69de13b0c615d`. This does not establish a durable
cross-module transaction/recovery contract or expand the approved document
profiles.

For the bounded HR path, submissions require branch context, retries reuse a
running instance, and a corrected resubmission receives a new operation key.
PostgreSQL instance creation resolves concurrent duplicate operation keys
against the unique tenant/key constraint and rejects a key rebound to a
different submission payload. HR frontend list state is observed through its
service notifier.

HR-INT-WF-01 is implemented for the bounded HR submission path using the
existing shared PostgreSQL `UnitOfWork`: HR record reconciliation/state,
canonical Workflow instance/task creation, submission audit, and scheduled
escalation persistence commit or roll back together. Workflow decision state,
decision audit, and the HR callback use the same transaction. A stable
tenant-scoped operation key and pinned definition version support duplicate
submission/restart reconciliation; idempotent decision replay avoids repeating
the HR callback and notification side effects. The PostgreSQL regression suite
is `tests/integration/hr-workflow-transaction.test.ts` (8 cases). Backend CI
[run 46834288060](https://github.com/Sachin-Salgar/ERP/actions/runs/46834288060)
passed on implementation commit
`a6f4cbf947a3e79b7bac4b07668623c383d6d244`, including PostgreSQL integration
(33 files / 54 tests), all eight configured Browser E2E steps, and the
quality/typecheck/unit/build/container and dependency-audit jobs. No migration
was required. This is a shared-database transaction/replay contract, not
distributed atomicity or a separate recovery worker; it depends on HR and
Workflow continuing to share the same pool and ambient tenant-scoped
UnitOfWork.

The following capabilities remain future or partial extensions and are not
claimed as fully implemented by this ADR: parallel approval levels, general
condition/rule evaluation beyond the current definition shape, dynamic
approver resolution, complete delegation execution semantics, complete
escalation/SLA processing, affected-level restart, cancellation policy
execution, and atomicity across independent module transaction boundaries.

Manufacturing Work Order Scheduling is not an approved integration under this ADR. The previous unregistered scheduling call into Workflow/BPM has been removed; Manufacturing scheduling currently uses its domain service without a configurable workflow gate. Any future Manufacturing workflow integration requires an explicit ADR scope extension and a registered, verified domain callback. Sales Return and the other Sales profiles listed above now use the canonical workflow callbacks.

## Decision Status

**Approved**
