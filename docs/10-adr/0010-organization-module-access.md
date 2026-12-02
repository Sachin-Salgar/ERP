# ADR-0010: Tenant Module Entitlement and Access

- **Status:** Approved
- **Date:** 2026-09-08
- **Scope:** Tenant-level module entitlement, authentication context, and permission-gated module access

## Context

The ERP has two distinct authorization concerns:

1. `tenant_modules` records which business modules a Tenant is entitled to use.
2. Tenant roles and permissions determine which authenticated users may perform
   actions within an entitled module.

Tenant is the ERP account/company, security, authorization, and PostgreSQL RLS
boundary. A normal application user belongs to exactly one Tenant through
`tenant_memberships`. Normal login establishes that Tenant automatically from
trusted authenticated identity and membership state.

Module entitlement must not be derived from deployment configuration, client
input, Branch access, or an individual user's permissions. Branch is an
operational subdivision below Tenant and is not a module-entitlement or RLS
boundary.

## Decision

Module entitlement is owned by Tenant and represented by `tenant_modules`.
There is no `organization_modules`, no Organization-level module boundary, and
no Organization membership or context model.

Runtime access to a protected module requires all applicable conditions:

1. the authenticated session establishes a valid Tenant;
2. the Tenant has the module enabled or entitled in `tenant_modules`;
3. the authenticated user has the required tenant permission through the
   tenant's roles and permission assignments;
4. any additional Branch authorization required by the domain operation passes.

New tenant bootstrap enables only catalog modules marked `is_core = true`.
Non-core modules require explicit tenant-level enablement through an authorized
provisioning or module-management action. Subscription plans currently do not
map to module entitlements; no entitlement may be inferred from a plan or from
the mere presence of a module in the catalog.

This default applies when a tenant is first bootstrapped. It does not
retroactively rewrite existing `tenant_modules` grants. Core modules cannot be
disabled through ordinary tenant-level module management. Changing a module's
`is_core` classification changes the entitlement policy for future tenants and
must be treated as a reviewed policy change, including an explicit decision
about any required existing-tenant migration; it is not routine catalog
metadata maintenance.

The catalog classifies HR and Workflow as non-core. HR's classification is
corrected by migration `0031_hr_optional_module` in accordance with the
approved HR requirement that it be independently optional. That migration
changes the default for future tenants only and leaves existing
`tenant_modules` grants unchanged. These are current classifications, not a
guarantee that either classification can never change.

Core platform behavior must not create a second module boundary below Tenant.

### Rationale and alternatives

The core-only default preserves the catalog distinction between mandatory
platform capabilities and optional business modules. Enabling every catalog
module would grant optional capabilities without an explicit tenant-level
decision. Deriving entitlements from subscription plans was not selected
because the current plan model contains no module mapping. Existing tenant
grants are preserved rather than silently changed when this default is
deployed.

Frontend module visibility is only a user-experience optimization. Backend
authorization remains authoritative, and PostgreSQL RLS remains the final
Tenant-isolation boundary for tenant-owned data.

## Current authorization flow

```text
Authenticated identity
  ↓
tenant_memberships
  ↓
Automatic Tenant context
  ↓
tenant_modules entitlement
  ↓
Tenant role and permission evaluation
  ↓
Branch authorization where the domain requires it
  ↓
Backend module operation
  ↓
Tenant transaction and PostgreSQL RLS
```

There is no Tenant selector or switching flow. The client cannot select a
Tenant or module entitlement through a request body, query parameter, header,
URL, or local state. A missing, invalid, revoked, or unauthorized Tenant
context fails closed.

## Consequences

- Module entitlement has one clear owner: Tenant.
- `tenant_modules` and RBAC remain separate but composable access controls.
- New tenants receive only `is_core = true` catalog modules by default;
  optional modules require explicit tenant-level enablement.
- Subscription plans do not currently determine module entitlements.
- Existing tenant grants are not retroactively changed by the bootstrap
  default. Any migration of those grants requires a separate explicit decision.
- Core modules cannot be disabled through ordinary tenant module management.
- Changing `is_core` is an entitlement-policy change and requires review of
  future bootstrap behavior and any existing-tenant consequences.
- A permission cannot make a module available when the Tenant is not entitled.
- Branch authorization can constrain an operation without becoming a second
  security boundary.
- The design avoids Organization-level enablement, Organization membership,
  Organization context, and generic Location context.
- New modules must define their catalog entry, Tenant entitlement behavior,
  required permissions, and any domain-specific Branch authorization.

## Validation

Validation must cover:

- new tenants receive only modules currently marked `is_core = true`;
- non-core modules remain unavailable until explicitly enabled;
- ordinary tenant module management rejects disabling core modules;
- existing tenant module grants remain unchanged unless an explicit migration
  is separately approved;
- subscription plans do not implicitly enable modules;
- tenant membership and automatic Tenant establishment during authentication;
- denial when `tenant_modules` does not entitle the requested module;
- denial when the user lacks the required permission;
- Branch authorization for branch-aware operations;
- tenant isolation through PostgreSQL RLS;
- frontend visibility not bypassing backend authorization.

## Related Documents

- [Authentication Context and Module Access](../04-backend/08-authentication-context-and-module-access-implementation.md)
- [Implementation Roadmap](../00-overview/03-implementation-roadmap.md)
- [HR Implementation Status](../08-business-modules/08-hr-implementation-status.md)
- [Workflow/BPM Module Architecture](../08-business-modules/14-workflow-bpm-module-architecture.md)
