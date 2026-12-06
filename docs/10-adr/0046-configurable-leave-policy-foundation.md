# ADR-0046: Configurable Leave Policy Foundation

**Date**: 2026-12-06
**Status**: Approved
**Approval Date**: 2026-12-06
**Approved By**: Sachin Salgar - Project Owner
**Scope**: Tenant-configurable leave types, leave-year cycles, entitlement, carry-forward, encashment, balances, approval and application restrictions

## Context

The ERP already contains tenant-scoped leave types, leave policies, balances,
transactions, requests and cancellation/encashment surfaces. Those tables do not
express the complete approved leave-policy model for standard leave selection,
custom leave types, entitlement methods, leave-year cycles, negative balances,
LWP conversion, duration rules and application restrictions.

Hardcoded leave rules or statutory assumptions would create tenant-specific
behavior that is not governed or auditable.

## Decision

HR leave behavior will use tenant-configurable policy data:

1. Standard leave types are offered through a shared catalogue and activated
   independently by each tenant.
2. Custom leave types use the same validation, authorization, audit and RLS
   controls as standard types.
3. Entitlement may be fixed annual, periodic accrual or employee-specific.
4. Joining/leaving mid-year, leave-year cycles, carry-forward, encashment,
   negative balances and LWP conversion are explicit configurable policy fields.
5. Half-day, hourly and mixed-duration support is independently configurable.
6. Approval routing, delegation and replacement approvers use ADR-0043.
7. Restrictions are tenant-configurable and enforced by backend services.
8. Employee balances and transaction history use existing ledger records.
9. HR-LEAVE-014: mixed leave applications use explicit date-wise and
   partial-day segments. Every segment specifies its date, tenant-owned leave
   type and duration. Segments may allocate different types on consecutive
   dates or different types/partial durations on the same date. Each segment
   independently validates eligibility, policy, calendar, entitlement and
   balance; the backend must reject invalid totals, overlaps or incomplete
   allocations. Segment changes, approvals, rejections, modifications and
   cancellations preserve segment-level audit history and use transactional,
   idempotent balance consumption/restoration.

The backend remains authoritative. Frontend controls are usability only.

## Safe Defaults

Where a policy value is absent, implementation must fail closed or retain the
existing conservative behavior:

- Reject applications exceeding available paid leave.
- Disable negative balance.
- Disable hourly leave.
- Disable encashment.
- Use no carry-forward unless explicitly configured.
- Preserve existing approved or consumed transactions.

## Consequences

- Leave configuration becomes tenant-isolated and auditable.
- Existing leave tables remain compatible through additive migrations.
- Policy changes require version/effective-date handling for submitted
  applications.
- Carry-forward, expiry and year-end operations require idempotent jobs.

## Related Documents

- [HR Module Architecture](../08-business-modules/08-hr-module-architecture.md)
- [ADR-0043 Workflow/BPM Engine](./0043-workflow-bpm-engine.md)
- [Implementation Roadmap](../00-overview/03-implementation-roadmap.md)
