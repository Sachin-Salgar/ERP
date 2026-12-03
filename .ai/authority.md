# AI Authority Contract

## Purpose

Define which repository information an AI coding assistant may rely on when understanding or changing ERP.

## Authority hierarchy

Use the repository's governance hierarchy exactly as defined by `docs/00-overview/02-governance.md`:

1. **Software Architecture Document (SAD)** — baseline architectural guidance.
2. **Approved ADRs** — supersede affected SAD decisions within their explicit scope.
3. **Development Standards** — implementation standards that operationalize architecture.
4. **Module Specifications** — module-specific application of the higher-level rules.
5. **Source code and tests** — evidence of current implementation, not architectural authority.
6. **AI inference** — lowest authority and never sufficient to override repository evidence.

## Current Identity and Tenancy Authority

`docs/10-adr/0042-unified-login-and-membership-based-context-selection.md` is the
single approved authority for identity, memberships, unified login, platform and
tenant sessions, Platform → Tenant → Branch boundaries, authorization, audit,
and PostgreSQL RLS. ADR-0041 remains authoritative for detailed branch working
context and branch authorization.

The hierarchy is:

```text
Platform
  └── Tenant
       └── Branch
            ├── Users
            ├── Roles
            └── Tenant-owned data
```

A login identity may have more than one usable tenant and/or platform context.
The backend resolves those contexts after credential verification:
- zero usable contexts: fail safely; issue no application session;
- exactly one usable context: issue that context's session directly;
- multiple usable contexts: issue only short-lived pending-selection state,
  then revalidate the chosen context before issuing a session.

This is login-time context selection, not post-login tenant switching. Branch
is a tenant-internal business working context and never a login or RLS context.
Tenant remains the security, authorization, and data-isolation boundary.
Organization and generic Location are not architecture hierarchy or generic
membership levels.

### Authentication and security contract

- The configured API URL is connectivity configuration only and is never tenant authority.
- Tenant and platform sessions, JWT claims, permissions, and authorization remain separate.
- A tenant session cannot authorize platform operations; a platform session cannot establish tenant authorization or tenant RLS context.
- The backend revalidates identity, membership, revocation, and session state; frontend state is never authorization authority.
- Pending context-selection state is short-lived, identity-bound, single-use, and non-authorizing. It cannot access normal APIs or establish `app.current_tenant_id`.
- PostgreSQL RLS/FORCE RLS remains the final tenant-isolation boundary. Tenant context is transaction-local on the same connection as protected queries.
- Web/mobile clients connect to the ERP backend and never directly to PostgreSQL.
- Deployment hostname, custom domain, client-supplied tenant IDs, query parameters, headers, and local-storage values are never authoritative tenant identity.

### Platform administration boundary

Platform administration uses a distinct platform context, platform membership,
platform-scoped session, platform permissions, dedicated platform executor,
operator bootstrap/recovery, and platform audit. It does not inherit tenant
permissions. Tenant audit and platform audit remain separate.

## Document status

- `Approved` ADR: authoritative for its stated scope.
- `Proposed` ADR: not an implementation authority.
- `Superseded` ADR: not authoritative; follow its replacement.
- `Deprecated` ADR: not authoritative for new implementation.
- `docs/archive/`: historical/reference material; do not treat its contents as current authority unless a current authoritative document explicitly directs its use.

## Conflict rules

### Architecture vs code

If authoritative documentation conflicts with source code, treat the source code as non-conforming implementation. Do not silently change the documentation to match the code.

### SAD vs ADR

An approved ADR wins only for the decision and scope it explicitly addresses. It does not globally invalidate unrelated SAD requirements.

### Standards vs architecture

Development standards clarify how to implement architecture. They may not silently contradict higher-level architectural decisions.

### Missing decision

If a feature requires a decision that the authoritative documentation does not establish, do not invent it. Report the missing decision and stop at the decision boundary.

### Contradictory documents

If two apparently authoritative documents conflict and the conflict cannot be resolved from an approved ADR or governance rule, stop and report the conflict. Do not select one by preference.

## Database infrastructure rule

Database infrastructure is developer-owned. AI agents must never create, modify, delete, replace, or provision PostgreSQL databases, PostgreSQL users, or PostgreSQL roles. AI agents must never invent database credentials or connection strings. AI agents must use the project's documented environment configuration and must fail clearly when the configured database is unavailable.

A database connection failure is NOT permission to create another database, create another user, change credentials, or switch to Docker PostgreSQL.

## Local PostgreSQL access contract

- Local development credentials are supplied through uncommitted `.env.local`; integration credentials belong only in `.env.integration.local`. Never display or copy credential values into `.ai`, logs, tests, or documentation.
- Development tools and provisioning load `.env.local` without overriding inherited process/CI variables. Integration setup loads only `.env.integration.local`.
- `DATABASE_URL`, `DB_MIGRATION_DATABASE_URL`, `DB_PROVISIONING_DATABASE_URL`, and `PLATFORM_DATABASE_URL` have distinct development roles. Integration requires explicit `TEST_DATABASE_URL` and `INTEGRATION_ADMIN_DATABASE_URL`; there is no fallback to `DATABASE_URL` or generic `PG*` variables.
- Integration setup validates explicit loopback host, port, database, separate credentials, PostgreSQL 18, and an operator-pinned PostgreSQL system identifier before any role/database mutations. `SKIP_INTEGRATION_MIGRATIONS=true` never bypasses target validation.
- `SECURITY_ROLE_PASSWORD`, when configured for integration tests, must match the test application URL password and must not be reused from development.
- The standard integration application pool uses the role and password from `TEST_DATABASE_URL`; tests that explicitly prove the `erp_app` security boundary provision and connect to that role in their isolated fixture. Platform operations use the separately provisioned platform executor boundary.
- Do not invent credentials, switch databases, weaken PostgreSQL authentication, or provision roles/databases. Use `npm run db:diagnose` only for the configured development database; it must not probe the integration target.
- Before reporting authentication failure, verify which documented URL is required and whether its environment file is loaded. Never print passwords or full connection strings.
- CI and production credentials are independent from developer credentials and must never be copied into local configuration or `.ai`.

## PostgreSQL role / RLS testing trust boundary

Database administrative/setup connections and application/RLS connections are separate trust levels:

- `postgres` (or another configured administrative role) is for database creation/reset, schema and migration administration, role configuration, genuinely privileged fixture setup, and privileged cleanup only.
- `erp_app` is the non-privileged application/RLS role. Protected application queries and integration-test operations that prove tenant isolation, RLS/FORCE RLS, tenant-context enforcement, cross-tenant prevention, NULL-context fail-closed behavior, or authorization interacting with RLS MUST execute through `erp_app`.
- `erp_platform_executor` is the restricted platform-administration role with only the exact table, session-column, and lifecycle-function grants defined in `docs/03-database/16-security-architecture.md`.
- `erp_procedure_owner` is the procedure ownership/security-definer boundary where applicable.

`erp_app` MUST remain `rolsuper = false` and `rolbypassrls = false`. A test connected as a PostgreSQL superuser is not evidence that RLS works. Tests must not make RLS tests pass by using an administrative role for application queries, disabling RLS or FORCE RLS, weakening policies or security predicates, granting `BYPASSRLS`, or bypassing tenant context. Administrative fixture creation and application/RLS verification must remain explicitly separated.

Tenant context must be established on the same PostgreSQL session/connection that executes the protected operation. Connection pooling must not leak tenant context between tenants or tests. When an RLS test fails, first verify that the protected operation is running as `erp_app` with the expected tenant context. Do not classify a failure as pre-existing without a controlled baseline/current comparison. Future agents modifying integration tests MUST preserve this role separation.

## AI evidence requirements

For every non-trivial implementation task, the AI should be able to state:

- authoritative documents consulted;
- approved ADRs consulted;
- existing implementation inspected;
- tests inspected;
- unresolved ambiguities;
- validation performed after the change.

## Implementation-progress authority (roadmap)

- The living implementation roadmap `docs/00-overview/03-implementation-roadmap.md` is the authoritative source of project implementation state and the IMMEDIATE NEXT STEP for AI sessions.
- AI must consult the roadmap at session start and obey the IMMEDIATE NEXT STEP unless the user explicitly overrides it.
- Do not mark a roadmap step complete based solely on code presence. A step is complete only when the roadmap marks it COMPLETE and records validation evidence.

## Roadmap update requirement

After every meaningful implementation step the AI MUST update `docs/00-overview/03-implementation-roadmap.md` with status, implementation summary, files changed, tests run, validation results, evidence references, remaining risks, and the IMMEDIATE NEXT STEP.

The AI must not declare a step COMPLETE until the roadmap is updated with validation evidence and the roadmap shows the step as COMPLETE.
