# ADR-0042: Unified Login and Membership-Based Context Selection

**Date**: 2026-09-10
**Status**: Approved
**Scope**: Identity, memberships, unified login, platform and tenant sessions, branch boundaries, authorization, audit, and PostgreSQL RLS
**Approval**: Approved by the Architecture Review Board

## 1. Decision

The ERP should provide one login UI. After credential authentication, the
server should resolve all currently usable application contexts for the
authenticated identity.

The resolution rule is:

```text
0 usable contexts  -> safe authentication/context failure
                    -> no tenant or platform session
                    -> no usable application JWT

1 usable context   -> create that context's session
                    -> navigate directly to its destination
                    -> no selector

2+ usable contexts  -> create no application session
                    -> issue only short-lived pending selection state
                    -> show server-provided context choices
                    -> revalidate the selected context
                    -> create the selected context's session
```

The governing rule is: **direct if exactly one usable context; select only
when multiple usable contexts exist.**

This ADR is the single consolidated, approved authority for identity, membership,
login-context resolution, platform/tenant separation, sessions, tenant isolation,
branch boundaries, PostgreSQL RLS, and backend authorization. The implementation
status is recorded separately from the normative decision below.

## 2. Context / Problem

Historically, tenant and platform authentication were separate flows. The
current implementation now uses `POST /api/v1/auth/login` for unified
identity-wide context resolution, retains `POST /api/v1/auth/platform-login`
for compatibility, and exposes `POST /api/v1/auth/select-context` to complete
pending selection. The implementation reuses the existing identity,
credential, membership, tenant/platform session, JWT, and authorization models.

## 3. Current State

The current implementation includes:

- `unifiedAuthenticationService.authenticate()` resolves zero, one, or multiple
  usable contexts after credential verification.
- The login route returns `ZERO` as a safe failure, `DIRECT` with the selected
  context-specific session, or `SELECT` with server-authorized context choices
  and a pending selection token.
- `unifiedAuthenticationService.selectContext()` consumes and revalidates the
  pending challenge before issuing the selected tenant or platform session.
- Pending challenges are short-lived, identity-bound, single-use, and stored
  with a digest plus a canonical server-side security snapshot.
- The Flutter authentication flow handles direct routing and context selection.
- Tenant middleware rejects platform tokens; platform middleware revalidates
  platform session, identity, and membership.
- The legacy platform-login endpoint remains available for compatibility.

Source code and tests are implementation evidence for completion and must
continue to be checked against this decision.

## 4. Decision Details

The server authenticates the identity first, then resolves usable contexts
from authoritative database state. A raw membership-row count is not a
context count.

The decision does not introduce:

- a generic membership table;
- Organization;
- generic Location;
- tenant switching;
- branch-as-login-context.

Multiple active tenant memberships are distinct usable tenant contexts and
require login-time selection. This does not create post-login tenant
switching.

## 5. Usable Context Definition

A usable context is an application security context for which the
authenticated identity, membership, and associated state satisfy the
existing authoritative security and lifecycle rules.

### Tenant context

A tenant context is usable only when the complete authoritative chain is
valid, including as applicable:

- the authenticated identity is active;
- the login identifier is active and valid;
- the local credential is active and valid;
- the tenant membership is active;
- the tenant membership is not revoked or otherwise invalid;
- the associated tenant is in a valid state;
- the associated tenant user/account is active and valid;
- existing tenant authorization and security requirements are satisfied.

The current unified login implementation performs identity-wide usable-context
discovery after credential verification. Tenant contexts are resolved from the
authoritative identity, credential, tenant-membership, tenant, and tenant-user
state. Membership status, revocation, and associated security versions are
revalidated during initial context resolution and again when a pending context
is selected. A raw `tenant_memberships` row does not by itself create a usable
context.

### Platform context

A platform context is usable only when the existing platform rules are
satisfied, including:

- the authenticated identity is active;
- the credential is active and valid;
- the platform membership is active;
- the platform membership is not revoked or otherwise invalid;
- associated platform state and authorization are valid.

No new membership statuses are defined by this ADR. Existing status,
revocation, identity, tenant, account, and platform authorization semantics
remain authoritative.

## 6. Direct vs Selection Resolution

### Zero contexts

The server fails safely with the existing authentication/account-state
conventions. It must not create a tenant session, platform session, or usable
application JWT, and must not unnecessarily disclose membership details.

### Exactly one context

The server creates the corresponding context-specific session and JWT:

- one tenant context -> tenant session -> `/dashboard`;
- one platform context -> platform session -> `/platform`.

### Multiple contexts

The server creates no tenant or platform application session before selection.
It returns only server-authorized context descriptors and short-lived pending
selection state. The user selects one displayed context, after which the
server re-resolves and revalidates the selected membership before creating
the appropriate session and JWT.

If the membership becomes inactive, revoked, stale, or otherwise unusable
between initial resolution and selection, selection fails closed.

## 7. Pending Selection Security

Pending selection state is not an application session and is not equivalent to
tenant or platform authentication. It must not be accepted as:

- tenant authentication;
- platform authentication;
- a tenant session;
- a platform session;
- a tenant JWT;
- a platform JWT;
- authorization for normal tenant or platform APIs;
- a PostgreSQL tenant RLS context;
- a value that sets or establishes `app.current_tenant_id`.

Pending selection state exists only to complete context selection. It does not
establish tenant authorization and must not cause any tenant RLS context to be
established. It must not bypass or weaken existing PostgreSQL RLS enforcement.

The state must be:

- short-lived;
- bound to the authenticated identity;
- single-use;
- expiry-bound;
- invalid after successful completion;
- invalid when the selected membership is no longer usable;
- incapable of authorizing normal application APIs.

The accepted implementation design uses a PostgreSQL-backed one-time challenge
with an opaque `challengeId.secret` token. The challenge identifier is a UUID;
the secret is 256-bit cryptographically secure random data. Only a secure
digest of the secret is persisted, and the plaintext secret exists only for
the response/transport lifecycle. The complete token must never be logged or
included in audit metadata. Knowing the challenge identifier without the
secret is insufficient.

The challenge is consumed atomically with a conditional update requiring the
matching digest, an unconsumed row, and an unexpired challenge. Concurrent
selection requests therefore permit exactly one successful consumption. If
final validation fails after consumption, the challenge remains consumed and
the user must authenticate again.

The challenge stores an internal JSONB security snapshot containing only the
minimum canonical state needed to bind the offered usable contexts and detect
relevant changes: identity security version; offered context type; and, for
tenant contexts, tenant membership ID, tenant ID, tenant user ID, tenant
membership security version, tenant security version, and tenant-user security
version; and, for platform contexts, platform membership ID, platform
membership security version, and platform security version. The snapshot is
server-side security state, is not client authorization, and is never returned
to the client. Implementations must serialize snapshot fields in a fixed
lexicographic field order with explicit JSON null/number/string types and a
canonical context ordering of context type followed by context identifier.
The snapshot is compared only after independently re-querying and validating
current authoritative state; it is never the sole authorization source.

## 8. Session Model

The architecture distinguishes:

1. **Authenticated identity state** — credentials are verified, but no
   application context has yet been entered.
2. **Pending context-selection state** — short-lived, identity-bound,
   non-authorizing state used only to complete selection.
3. **Tenant application session** — server-established tenant membership,
   tenant ID, optional branch/financial-year working context, and tenant JWT.
4. **Platform application session** — server-established platform membership,
   null tenant authorization context, platform JWT, and platform
   authorization.

The pending state must never be treated as either application session.

## 9. Tenant / Platform / Branch Boundaries

The existing hierarchy remains:

```text
Platform
  └── Tenant
       └── Branch
```

Tenant and platform sessions remain separate:

- a tenant JWT/session cannot satisfy platform authorization;
- a platform JWT/session cannot satisfy tenant authorization;
- a platform JWT does not establish tenant RLS context;
- platform authorization does not automatically grant tenant application
  access;
- PostgreSQL RLS remains the final tenant-isolation boundary;
- backend authorization remains authoritative.

Branch is a tenant-internal working context governed by ADR-0041. It is not a
login context, tenant, platform context, RLS boundary, or tenant-switching
mechanism. This ADR does not introduce branch selection during login.

## 10. API Contract and Implementation

`POST /api/v1/auth/login` is the unified credential-authentication and
identity-wide usable-context resolution endpoint.

Its implemented resolution contract is:

- **DIRECT**: exactly one usable context exists; return the corresponding
  context-specific session and tokens, with a server-controlled destination;
- **SELECT**: multiple usable contexts exist; return only server-authorized
  context descriptors and short-lived pending selection state, without
  creating an application session or issuing an application JWT;
- **ZERO**: no usable context exists; fail safely without unnecessary account
  or membership enumeration and without creating an application session.

`POST /api/v1/auth/select-context` completes a pending selection. It:

- accept only server-issued pending selection state/reference;
- treat a client-selected context reference only as a selection request;
- never trust client membership IDs as authorization;
- bind the request to the authenticated identity and pending state;
- re-resolve the selected context server-side;
- revalidate membership status, revocation, identity, and associated state;
- fail closed if the context changed;
- create the correct tenant or platform session;
- issue the appropriate context JWT.

The frontend must never become the authorization authority.

Post-authentication destinations must be server-controlled and allowlisted.
The only approved destinations are `/dashboard` for a tenant context and
`/platform` for a platform context. Client-controlled arbitrary redirect URLs,
external redirect targets, attacker-controlled return URLs, and
client-controlled navigation destinations that bypass these application routes
must not be accepted. The frontend may navigate based on the
server-authorized context result, but the destination mapping remains
constrained to these approved routes.

## 11. Platform Login Migration

`POST /api/v1/auth/platform-login` must not be removed by this ADR.

The current compatibility posture is:

1. keep the existing endpoint functional for compatibility;
2. share context-specific platform session issuance and security validation
   with the unified authentication path where the implementation permits;
3. use `POST /api/v1/auth/login` as the standard unified login entry point;
4. remove or deprecate the legacy endpoint only through a separately governed
   change after confirming that no supported consumer depends on it.

The repository does not establish external integrations, so no external
consumer is assumed. Unified login is implemented; the legacy endpoint remains
available during the compatibility period.

## 12. Frontend UX

There is one login screen:

- tenant-only identity -> direct `/dashboard`;
- platform-only identity -> direct `/platform`;
- mixed tenant/platform identity -> selector;
- multiple usable tenant contexts -> selector;
- zero usable contexts -> safe error.

The frontend receives only server-authorized context descriptors. It must not:

- query membership tables directly;
- determine authorization locally;
- choose an arbitrary tenant;
- trust local storage, route parameters, or client-supplied context IDs;
- bypass server validation.

After selection, there is still no generic tenant-switching capability.

## 13. Security Invariants

This decision must not weaken existing controls. Implementations must preserve:

- authentication and authorization as separate concerns;
- server-authoritative identity-wide context resolution;
- explicit revalidation of inactive, revoked, or stale memberships;
- identity binding, expiry, single-use, and replay prevention for pending state;
- rejection of forged or altered context references;
- no usable application session before selection completes;
- pending selection state cannot establish tenant RLS context, set
  `app.current_tenant_id`, or weaken RLS enforcement;
- fail-closed behavior on zero contexts or changed membership state;
- server-controlled allowlisted post-auth destinations only; no arbitrary
  external redirect or client-controlled return URL;
- tenant/platform JWT and session separation;
- no platform-to-tenant privilege escalation;
- no tenant-to-platform privilege escalation;
- no authorization based on client-controlled identifiers;
- PostgreSQL RLS as tenant isolation enforcement;
- frontend state as UX only, never authorization authority.

## 14. Database Impact

The implementation uses an additive migration for a dedicated pre-session
challenge table:

```sql
CREATE TABLE public.pending_login_challenges (
  challenge_id uuid PRIMARY KEY,
  identity_id uuid NOT NULL REFERENCES public.identities(id),
  secret_hash varchar(64) NOT NULL UNIQUE,
  context_snapshot jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz NULL,
  CONSTRAINT pending_login_challenges_expiry_check
    CHECK (expires_at > created_at),
  CONSTRAINT pending_login_challenges_consumed_check
    CHECK (consumed_at IS NULL OR consumed_at >= created_at)
);
```

The migration must add indexes for `(identity_id, expires_at)` and
unconsumed expiry lookup. It must grant `erp_app` only the operations the
repository uses: `INSERT`, `SELECT`, and `UPDATE`. It must not grant
`DELETE`, `TRUNCATE`, `REFERENCES`, or broad schema privileges. No sequence
privilege is required because `challenge_id` is supplied by the application.

This identity-wide pre-session table deliberately has no tenant RLS policy:
there is no tenant context before final selection. Access remains limited to
the application role and the pending-challenge repository boundary. The table
does not modify `user_sessions`, tenant RLS, platform sessions, or existing
security controls.

The implementation should prefer the existing:

- identities;
- authentication login identifiers;
- identity credentials;
- tenant memberships;
- platform memberships;
- tenant users/accounts;
- tenant sessions;
- platform sessions.

This ADR does not add a generic membership, Organization, or Location table.
The challenge table is not a generic membership or sessions table. It is the
minimum persistence required for true one-time, replay-protected,
multi-process-safe selection state.

## 15. Current Platform Administrator Example

The current local identity `platformadmin@magodfusion.in` has one active
platform membership, `platform_owner` authorization, and zero active tenant
memberships.

Under this accepted decision it therefore follows:

```text
authenticate
  -> exactly one usable context
  -> platform context
  -> create platform session
  -> redirect directly to /platform
```

No selector appears.

If the identity later has one usable tenant context and one usable platform
context:

```text
authenticate
  -> two usable contexts
  -> show selector
```

The selector displays only contexts authorized by the server.

## 16. Backward Compatibility

Existing tenant-only users continue to experience direct navigation to
`/dashboard` without an unnecessary selector.

Existing platform-login functionality remains functional during transition.
The current tenant session model, platform session model, branch working
context, tenant RLS, and platform authorization boundaries remain intact.

## 17. Required Regression and Validation Coverage

The implementation and future changes to this decision must retain coverage
for at least:

1. one tenant membership -> direct tenant session;
2. one platform membership -> direct platform session;
3. tenant plus platform -> selector;
4. multiple tenant memberships -> selector;
5. zero usable contexts -> safe failure and no application session;
6. inactive tenant membership excluded;
7. revoked tenant membership excluded;
8. inactive/revoked platform membership excluded;
9. membership revoked between authentication and selection -> rejection;
10. forged, altered, expired, replayed, or identity-mismatched selection state
    rejected;
11. pending state cannot access tenant or platform APIs;
12. tenant session rejected by platform middleware;
13. platform session rejected by tenant middleware;
14. client tenant/platform identifiers cannot bypass server validation;
15. existing tenant administrator login remains direct;
16. current platform administrator reaches `/platform` directly;
17. legacy platform-login remains functional during migration;
18. refresh, logout, revocation, and security-version behavior remain
    context-specific.

## 18. Consolidated Identity, Tenancy, and Security Rules

This section consolidates the platform, tenant, branch, authentication, session,
JWT, authorization, audit, and RLS boundaries into this ADR. It replaces the
former separate identity/tenancy decision; there is no second tenancy authority.

### Platform / Tenant / Branch hierarchy

```text
Platform
  └── Tenant
       └── Branch
            ├── Users
            ├── Roles
            └── Tenant-owned data
```

1. Platform is the system-level administration boundary.
2. Tenant is the security, authorization, and data-isolation boundary.
3. Every tenant-owned record belongs to exactly one tenant.
4. Branch is the only business subdivision below Tenant. Branch is not a tenant,
   platform context, database, RLS boundary, or independent security boundary.
5. Branch-specific data uses a domain relationship such as `branch_id` only
   where the business domain requires it. Branch working context and access are
   governed in detail by ADR-0041.
6. Organisation/Organization and generic Location are not additional levels in
   the current architecture. No generic membership, Organization, or Location
   model is introduced by this ADR.

### Tenant and platform authentication/session separation

1. Tenant and platform sessions, JWT context claims, permissions, and
   authorization remain separate security domains.
2. A tenant session/JWT cannot satisfy platform authorization.
3. A platform session/JWT cannot satisfy tenant authorization and does not
   establish a tenant RLS context.
4. Platform authorization does not automatically grant tenant application
   access; any tenant operation must use an explicitly authorized tenant
   context and the established tenant authorization path.
5. Session context and `tenantId` are established from validated server state.
   Client-supplied tenant IDs, hostnames, URLs, query parameters, headers, or
   local-storage values are never authorization inputs.
6. Session revocation and identity/membership/security-version checks remain
   server-authoritative and context-specific.

### Tenant isolation and backend authority

Tenant-owned operations execute within an explicit tenant-scoped database
transaction. The trusted tenant identifier comes from the authenticated
server-side tenant session, not from client input. PostgreSQL RLS/FORCE RLS
remains the final database enforcement boundary. Transaction-local tenant
context must be set on the same connection that executes protected queries;
pooled connections must not leak context between requests or tenants.

Backend authorization is authoritative. Frontend visibility, route guards,
local state, or client-supplied identifiers are UX/request inputs only and must
never grant access. Web and mobile clients communicate with the ERP backend;
they never connect directly to PostgreSQL.

### Platform administration and audit

Platform administration uses platform membership, platform-scoped sessions,
platform permissions, and dedicated platform database execution boundaries.
Tenant permissions cannot authorize platform operations. Platform audit events
are distinct from tenant audit events; tenant users cannot read or write
platform audit records through tenant authorization. Platform bootstrap,
recovery, and lifecycle operations remain operator-controlled and use the
repository's approved security procedures.

Tenant provisioning preserves the same database boundary. The platform executor
creates the tenant root and module entitlements; tenant-owned bootstrap records
are then created by the tenant application role inside a transaction-local RLS
context. The new tenant remains suspended until its tenant-owned bootstrap
transaction commits, after which the platform executor applies the requested
lifecycle status. If tenant-owned bootstrap fails, platform-owned rows are
cleaned up; if final activation fails after tenant data commits, the tenant
remains suspended for safe recovery. The platform executor's tenant-module
operations set only the target tenant's RLS scope and do not establish a tenant
user session or tenant authorization context.

### Branch and post-login context

Branch is a tenant-internal working context, not a login context. Login-time
selection chooses among usable tenant/platform security contexts only; it does
not create branch selection or post-login tenant switching. Branch access is
revalidated by backend authorization for each operation that requires it.

ADR-0041 remains authoritative for the detailed branch working-context,
financial-year compatibility, and branch authorization contract.

## 19. Roadmap Impact

ADR-0042 is accepted architecture and its unified-login capability is recorded
as implemented in the roadmap. The roadmap must distinguish implementation
from validation evidence, retain the prohibition on post-login tenant switching,
and keep branch working context as a separate capability.

## 20. Implementation Status

The repository roadmap records unified login backend and Flutter integration as
implemented. The implementation includes direct tenant/platform resolution,
zero-context failure, pending selection, challenge revalidation, context-specific
session issuance, and frontend routing. The legacy `/auth/platform-login`
endpoint remains for compatibility; its later removal requires a separate
compatibility review and governed change.

Validation status and any remaining test limitations must be reported from
current CI/local evidence; this ADR does not imply that every later commit has
passed every test.

## 21. Approval Requirement

This authentication-flow and session-management change has been accepted by
the Architecture Review Board. This ADR is the consolidated authority for the
identity and tenancy rules above.
It does not authorize unrelated business-module or infrastructure changes.
