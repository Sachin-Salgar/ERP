# Architecture Decision Records (ADRs)

This directory contains the Architecture Decision Records (ADRs) for the ERP platform.

## What is an ADR?

An ADR records an important architectural decision, its context, alternatives, rationale, consequences, scope, and affected documentation.

Each ADR should document:

- **Context** — the problem and circumstances.
- **Decision** — what was decided.
- **Rationale** — why it was decided.
- **Alternatives Considered** — other options and why they were not selected.
- **Consequences** — positive and negative effects.
- **Scope** — the architecture area governed by the decision.
- **Implementation Notes** — implementation guidance without silently turning unresolved TODOs into decisions.
- **References** — affected canonical documentation and related ADRs.

## ADR Status

- **Proposed** — under consideration; not binding.
- **Approved** — approved and binding within the ADR's explicit scope.
- **Superseded** — replaced by a later approved ADR.
- **Deprecated** — no longer recommended for new decisions.

Only **Approved** ADRs are authoritative architectural decisions.

## Authority Rules

Approved ADRs override conflicting architecture documentation only within the scope explicitly covered by the ADR.

If an ADR conflicts with another authoritative document and the scope cannot be resolved unambiguously, implementation must stop until the conflict is resolved.

## ADR Format

```text
# ADR-NNNN: [Decision Title]

**Date**: YYYY-MM-DD
**Status**: Proposed | Approved | Superseded | Deprecated
**Approval Date**: YYYY-MM-DD (if approved)
**Approved By**: [Approver]
**Scope**: [Explicit scope]

## Context
## Decision
## Rationale
## Alternatives Considered
## Consequences
## Implementation Notes
## Related Documents
```

## Current ADRs

| ID | Title | Status | Date | Scope |
|----|-------|--------|------|-------|
| [0005](./0005-uuid-version-standard.md) | UUID Version Standard | Approved | 2026-08-07 | UUID primary identifier generation |
| [0006](./0006-identity-based-tenant-context.md) | Identity-Based Tenant Context and PostgreSQL RLS | Superseded | 2026-08-27 | Historical tenant-resolution decision; superseded by ADR-0042 |
| [0007](./0007-zero-downtime-migrations.md) | Zero-Downtime Migration Strategy | Approved | 2026-08-07 | Production database migrations |
| [0008](./0008-event-contracts-versioning.md) | Event Contracts and Versioning | Approved | 2026-08-07 | Cross-module/integration event contract versioning |
| [0009](./0009-token-refresh-rotation.md) | Token Strategy — Refresh Token Rotation | Approved | 2026-08-07 | Refresh-token lifecycle |
| [0010](./0010-organization-module-access.md) | Tenant Module Entitlement and Access | Approved | 2026-09-08 | Tenant-level module entitlement, membership, permissions, and Branch authorization |
| [0011](./0011-organization-branch-location-context.md) | Tenant and Branch Context Architecture | Approved | 2026-09-08 | Automatic Tenant context, Tenant RLS, and Branch application authorization |
| [0012](./0012-branch-access-representation.md) | Branch Access Representation | Approved | 2026-09-08 | Tenant-scoped Branch access and application/domain authorization |
| [0013](./0013-centralized-tls-managed-postgresql.md) | Centralized PostgreSQL Connection Policy for Managed Endpoints | Approved | 2026-09-03 | Centralized PostgreSQL connection configuration, endpoint selection, and transport security |
| [0014](./0014-audit-logging-foundation.md) | Audit Logging Foundation | Approved | 2026-09-04 | Security, authorization, identity, and business audit records |
| [0015](./0015-email-verification-password-recovery.md) | Email Verification and Password Recovery | Approved | 2026-09-04 | Local-account verification and password recovery |
| [0016](./0016-mfa-totp.md) | Multi-Factor Authentication with TOTP | Approved | 2026-09-04 | TOTP-based MFA |
| [0017](./0017-notification-service.md) | Notification Service | Approved | 2026-09-04 | Notification orchestration and delivery abstraction |
| [0018](./0018-file-storage-service.md) | File Storage Service | Approved | 2026-09-04 | ERP-managed file and attachment storage |
| [0019](./0019-scheduler-service.md) | Scheduler Service | Approved | 2026-09-04 | Durable scheduled and recurring background work |
| [0020](./0020-event-driven-architecture.md) | Event-Driven Architecture | Approved | 2026-09-04 | Domain and integration events |
| [0021](./0021-jwt-key-rotation-jwks.md) | JWT Signing-Key Rotation and JWKS | Approved | 2026-09-04 | JWT signing-key lifecycle and public-key distribution |
| [0022](./0022-query-performance-monitoring.md) | Query Performance Monitoring | Approved | 2026-09-04 | PostgreSQL query performance measurement and diagnosis |
| [0023](./0023-table-partitioning.md) | Table Partitioning Strategy | Approved | 2026-09-04 | Selective partitioning of high-volume PostgreSQL tables |
| [0024](./0024-api-versioning-strategy.md) | API Versioning Strategy | Approved | 2026-09-04 | Public HTTP API compatibility and version lifecycle |
| [0025](./0025-sales-transaction-context.md) | Sales Transaction Branch and Financial-Year Context | Approved | 2026-09-05 | Sales transactional documents and reusable session context |
| [0026](./0026-sales-order-minimum-policy.md) | Sales Order Minimum Policy | Approved | 2026-09-05 | First Sales Order backend vertical slice |
| [0027](./0027-sales-delivery-minimum-policy.md) | Sales Delivery Minimum Policy | Approved | 2026-09-05 | Sales-owned delivery traceability without Inventory execution |
| [0028](./0028-sales-invoice-minimum-policy.md) | Sales Invoice Minimum Policy | Approved | 2026-09-05 | Initial Sales Invoice implementation |
| [0029](./0029-sales-return-minimum-policy.md) | Sales Return Minimum Policy | Approved | 2026-09-05 | Initial Sales Return implementation |
| [0030](./0030-sales-credit-note-minimum-policy.md) | Sales Credit Note Minimum Policy | Approved | 2026-09-05 | Initial Sales Credit Note implementation |
| [0031](./0031-sales-pricing-minimum-policy.md) | Sales Pricing Minimum Policy | Approved | 2026-09-05 | Bounded Sales pricing implementation |
| [0032](./0032-sales-discount-minimum-policy.md) | Sales Discount Minimum Policy | Approved | 2026-09-05 | Tenant-scoped Sales discount rules and server-resolved document snapshots |
| [0033](./0033-sales-reporting-minimum-policy.md) | Sales Reporting Minimum Policy | Approved | 2026-09-05 | Bounded Sales reporting implementation |
| [0034](./0034-inventory-sales-fulfillment-foundation.md) | Minimum Inventory Foundation for Sales Fulfillment | Approved | 2026-09-05 | Tenant-scoped Inventory warehouse, stock, reservation, fulfillment, and return contracts used by Sales |
| [0035](./0035-sales-item-warehouse-integration.md) | Sales Item and Warehouse Integration | Approved | 2026-09-05 | Bounded Sales/Inventory item and warehouse integration |
| [0036](./0036-sales-delivery-inventory-fulfillment.md) | Sales Delivery Inventory Fulfillment | Approved | 2026-09-05 | Bounded Sales/Inventory delivery fulfillment |
| [0037](./0037-sales-return-inventory-stock.md) | Sales Return Inventory Stock Integration | Approved | 2025-03-08 | Sales Return lifecycle integration with Inventory stock-return operations |
| [0038](./0038-bounded-tax-foundation.md) | Bounded Tax Foundation | Approved | 2026-09-05 | Tenant-scoped tax rule configuration, date resolution, and Sales snapshots |
| [0039](./0039-bounded-finance-posting.md) | Bounded Finance Posting | Approved | 2026-09-05 | Bounded Finance receivable posting integration for Sales documents |
| [0041](./0041-branch-working-context-and-authorization.md) | Branch Working Context and Authorization | Approved | 2026-09-09 | Tenant-scoped branch access, server-authoritative branch context, Financial Year compatibility, and branch-scoped operations |
| [0042](./0042-unified-login-and-membership-based-context-selection.md) | Unified Login and Membership-Based Context Selection | Approved | 2026-09-10 | Identity, memberships, unified login, platform/tenant sessions, branch boundaries, authorization, audit, and PostgreSQL RLS |
| [0043](./0043-workflow-bpm-engine.md) | Configurable Branch-Specific Workflow and Approval Engine | Approved | 2026-09-12 | Generic workflow foundation first integrated with Procurement Purchase Orders |
| [0044](./0044-hr-payslip-release-workflow.md) | Optional Workflow Approval for Payslip Release | Approved | 2026-12-02 | HR payslip-release approval integration and tenant configuration ownership |
| [0045](./0045-installation-specific-api-configuration.md) | Installation-Specific API Configuration | Approved | 2026-12-05 | Frontend backend-endpoint configuration across Web, Windows, and Android installations |
| [0046](./0046-configurable-leave-policy-foundation.md) | Configurable Leave Policy Foundation | Approved | 2026-12-06 | Tenant-configurable leave catalogue, entitlement, leave-year, balance and application policies |

This table is the authoritative status index for the ADRs listed above. Each ADR's `Status` field must use one of the canonical statuses and agree with this table. The Project Owner is the final approval authority under current project governance. A bounded scope belongs in the ADR's `Scope` field, not in an alternate status value.

## ADR Lifecycle

```text
Proposed
    ↓
Architecture Review
    ├── Rejected → close without implementation
    └── Approved
          ↓
      Implementation
          ↓
      May later be superseded or deprecated
```

Implementation must not rely on a Proposed ADR.

## ADR Numbering

ADRs use sequential identifiers: `ADR-0001`, `ADR-0002`, etc.

The next available identifier after the current index is **ADR-0047**.

## Related Documentation

- [Document Control & Governance](../00-overview/02-governance.md)
- [Architectural Principles](../00-overview/01-architectural-principles.md)
- [Core System Architecture](../02-architecture/README.md)

## Summary

ADRs provide traceability for major architectural decisions. Only approved decisions are binding within their defined scope.
