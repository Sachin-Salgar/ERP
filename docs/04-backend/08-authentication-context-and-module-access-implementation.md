# Authentication Context and Module Access

**Status:** Current implementation guidance

## Authentication flow

The backend authenticates the submitted identity, then resolves all currently usable
contexts from authoritative identity, credential, membership, tenant, and platform
state:

1. Resolve the login identifier and verify the active credential.
2. Resolve all usable tenant and platform contexts.
3. For zero contexts, fail safely without creating an application session.
4. For one context, create that context's session and return its allowlisted destination.
5. For multiple contexts, issue short-lived pending-selection state only; revalidate the selected context before creating its session.
6. Load context-appropriate permissions and enabled tenant modules.
7. Authorize each requested operation on the backend.

Login-time context selection is supported under ADR-0042. It does not permit
post-login tenant switching. Platform administration uses a separate platform
session and permission domain.

## Module access model

Module access is evaluated as:

`tenant entitlement` + `user permission`

- `tenant_modules` is the tenant-level module entitlement boundary.
- Role and effective-permission records are the user authorization boundary.
- A protected route must satisfy both module enablement and permission authorization.

Tenant bootstrap enables only modules whose catalog entry has `is_core = true`.
Non-core modules require explicit tenant-level enablement; subscription plans
do not currently map to module entitlements. This bootstrap default does not
rewrite existing tenant grants. Core modules cannot be disabled through the
ordinary module-management API. Changing `is_core` changes the default
entitlement policy for future tenants and requires review of existing-tenant
consequences before any migration is considered.

## API surface

- `GET /api/v1/auth/modules` returns modules enabled for the authenticated tenant.
- `POST /api/v1/auth/modules/:code/enable` enables a tenant module when authorized.
- `POST /api/v1/auth/modules/:code/disable` disables a non-core tenant module when
  authorized.

Module mutations require `tenant.update` and use the dedicated database executor
for write privileges while retaining the authenticated tenant context, so
PostgreSQL RLS continues to scope the entitlement change to that tenant.

Protected permission checks enforce the module boundary before evaluating the
permission itself.

## Frontend behavior

The frontend may keep tenant, branch, module, and permission state for presentation
and navigation. Frontend state is never authoritative.

- Missing branch context does not change the authenticated tenant.
- Branch selection is a post-login business action only where a domain requires it.
- Navigation hides entries when the required module is disabled or permission is absent.
- The backend remains the security boundary for every protected route.

## Cross references

- [Authentication and Authorization](./07-authentication-and-authorization.md)
- [Multi-Tenant Architecture](../03-database/11-multi-tenancy.md)
- [Unified Login and Platform/Tenant Identity Architecture](../10-adr/0042-unified-login-and-membership-based-context-selection.md)
