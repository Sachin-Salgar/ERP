# 16. Security Architecture

## 23.3 Defense in Depth
Security is enforced at multiple layers: Network -> IAM -> App Logic -> Database RLS.

The tenant model is a single shared PostgreSQL database with tenant isolation enforced by PostgreSQL RLS. Branch is the only business subdivision below Tenant; inventory warehouses and other domain-specific physical locations are modeled only where the business domain requires them.

### Tenant Resolution and Transaction Ordering
```text
Authenticated identity
  ↓
Tenant-scoped session / authenticated user context
  ↓
Tenant membership and branch authorization where required
  ↓
Resolved tenant context with domain-specific branch authorization
  ↓
TenantContext
  ↓
Transaction
  ↓
SET LOCAL app.current_tenant_id
  ↓
PostgreSQL RLS
```

This ordering is mandatory. Tenant authority comes from the authenticated session and backend-validated user membership. Client-supplied tenant or branch identifiers do not become the security boundary. The backend validates branch authorization only for operations whose domain requires it and fails closed when authorization is invalid.

## 23.7 Encryption
- **In Transit**: Mandatory TLS 1.3 for all database connections.
- **At Rest**: Storage-level encryption (TDE or Cloud Provider encryption).
- **Sensitive Fields**: Application-level encryption for PII, API Keys, or Credentials.

## 23.9 Password Policy
Passwords must **never** be stored in the database. Use `argon2id` or `bcrypt` hashes.

## 23.10 SQL Injection
- Mandatory use of Parameterized Queries (via Drizzle ORM).
- Direct string concatenation in SQL is strictly prohibited.

## 23.13 Administrative Access
- Production DB access requires **Break-glass** protocols.
- No shared accounts.
- Audit logging enabled for all `SUPERUSER` actions.

## 23.14 Tenant and Branch Context
The project architecture requires the following domain boundaries:

- **Tenant**: primary security and data-isolation boundary.
- **Branch**: operational/statutory subdivision directly under the tenant.
- **Membership**: user-to-tenant authorization relationship.
- **Branch access**: application/domain authorization for operations that require a branch.

Branch is not a tenant or RLS boundary. A branch-aware operation remains within the authenticated tenant, and backend authorization is authoritative.

No default tenant, fallback tenant, or hardcoded tenant identifier is permitted for standard business operations. Recovery from a missing or invalid tenant context must fail closed.

## 23.15 Platform procedure ownership

Platform lifecycle procedures are `SECURITY DEFINER` and are owned by the
non-login `erp_procedure_owner` role. The dedicated `erp_platform_executor`
role is login-capable and remains `NOSUPERUSER`, `NOBYPASSRLS`,
`NOCREATEDB`, `NOCREATEROLE`, and `NOREPLICATION`. In addition to schema
`USAGE`, it receives only the direct table privileges required by the
platform-administration boundary established in ADR-0042:

- `SELECT`, `INSERT`, `UPDATE`, and `DELETE` on `audit_events`, `identities`,
  `modules`, `platform_membership_roles`, `platform_memberships`,
  `platform_permissions`, `platform_role_permissions`, `platform_roles`,
  `platform_security_policy`, `tenant_modules`, and `tenants`;
- `SELECT` on `auth_login_identifiers` and `user_sessions`;
- `SELECT` and `INSERT` on `platform_refresh_token_history`;
- `INSERT` on `user_sessions` columns `id`, `context_type`, `identity_id`,
  `platform_membership_id`, `refresh_token_hash`, `is_active`, `expires_at`,
  `login_at`, `last_activity_at`, `updated_at`, `version`, and
  `security_version`;
- `UPDATE` on `user_sessions` columns `is_active`, `last_activity_at`,
  `refresh_token_hash`, `revoked_at`, `termination_reason`, `updated_at`, and
  `version`; and
- `EXECUTE` on `platform_update_tenant_status(uuid,text)` and
  `platform_delete_tenant(uuid)`.

The executor receives no sequence privileges, ownership, schema `CREATE`,
tenant business-table access, superuser status, or `BYPASSRLS`. Tenant-root
and module-entitlement operations use the explicit target-tenant RLS scope
required by ADR-0042. The bootstrap verifier checks the exact table and
session-column allowlists and rejects any additional grants.

The non-login `erp_procedure_owner` receives schema `CREATE` only temporarily
inside the transactional bootstrap so it can create or replace the
`SECURITY DEFINER` lifecycle procedures as their owner. The bootstrap revokes
that privilege before verification and commit. The verifier rejects retained
schema `CREATE`; subsequent bootstrap runs repeat the temporary grant and
revocation.

Database role normalization, lifecycle-function ownership, RLS policy
installation, grants, and invariant verification are part of the canonical
database provisioning pipeline defined by `.ai/contracts/database-provisioning.md`.
The repository entry point is `npm run db:provision`; the compiled deployment
entry point is `npm run db:provision:compiled`.

The provisioning pipeline uses four credential boundaries:
- `DB_PROVISIONING_DATABASE_URL`: privileged operator used for security/RLS
  bootstrap, restricted-role credential setup, initial platform-administrator
  seeding, and final verification.
- `DB_MIGRATION_DATABASE_URL`: the object-creating migration role, normally
  `erp`.
- `DATABASE_URL`: runtime application connection, normally `erp_app`; it
  must not be used for privileged platform-administrator seeding.
- `PLATFORM_DATABASE_URL`: runtime platform executor connection, normally
  `erp_platform_executor`; provisioning uses its configured password when
  establishing the restricted role. Every application runtime requires this
  dedicated URL; startup fails rather than falling back to `DATABASE_URL`.

The provisioning pipeline must never expose the privileged operator credential
to the application runtime. `PLATFORM_SECURITY_DATABASE_URL` is legacy
configuration and is not part of the canonical architecture.

The target database must already exist and be empty for a clean installation;
the canonical script does not create PostgreSQL databases. All four connection
URLs must use distinct credentials. A read-only PostgreSQL 18 endpoint check
runs through the configured operator connection before provisioning changes
role state.

The provisioner validates its target profile and all four URLs before creating
any database client. Local runs select the development profile only when
`CI` and `DB_PROVISIONING_PROFILE` are unset, and accept only
`127.0.0.1:5432/newerp`. Browser E2E requires both `CI=true` and
`DB_PROVISIONING_PROFILE=ci-e2e`, and accepts only
`127.0.0.1:5432/newerp_test`. Every other combination or endpoint is rejected.
Both profiles require the usernames `postgres`, `erp`, `erp_app`, and
`erp_platform_executor` for the provisioning, migration, runtime, and platform
URLs respectively, with nonempty, pairwise-distinct passwords. The CI E2E
profile does not load local environment files.

The canonical sequence is:

```text
load local configuration without overriding process values (CI supplies its URLs through the workflow)
  → validate the explicit local or CI Browser E2E target profile and all four URLs before creating a database client
  → read-only operator endpoint preflight (configured database and PostgreSQL 18)
  → restricted migration/runtime/platform roles and credentials
  → verify each configured connection and the same PostgreSQL 18 endpoint
  → migrations
  → platform security/RLS bootstrap
  → verify runtime and platform executor connections
  → platform administrator bootstrap
  → final verification
  → database ready
```

The role contract remains explicit: `erp` is the migration/object-creating
role (`LOGIN`, `NOSUPERUSER`, `NOCREATEDB`, `CREATEROLE`,
`NOREPLICATION`, `NOBYPASSRLS}); `erp_app` is the non-privileged runtime
role; `erp_procedure_owner` is NOLOGIN and owns the lifecycle procedures; and
`erp_platform_executor` is the separate LOGIN identity restricted to the
documented platform-administration table and lifecycle-function grants.

The provisioning verifier must fail closed when role attributes, memberships,
function ownership/security, grants, or RLS state violate this contract.

Integration tests use a separate PostgreSQL 18 instance/cluster because the
suite changes cluster-level role passwords and creates or drops roles and
databases. They require explicit `TEST_DATABASE_URL` and
`INTEGRATION_ADMIN_DATABASE_URL`, validate a pinned PostgreSQL system
identifier before any setup mutation, and never fall back to development
URLs or generic `PG*` variables.
