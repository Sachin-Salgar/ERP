# Database Provisioning Contract

**Status:** Canonical  
**Scope:** Developer-managed PostgreSQL and disposable CI PostgreSQL.

## Principle

A PostgreSQL database is not considered ERP-ready until the canonical provisioning pipeline completes successfully.

The single supported orchestration entry point is:

```text
npm run db:provision
```

For compiled deployment images:

```text
npm run build
npm run db:provision:compiled
```

The provisioner is environment-independent. Developer-managed PostgreSQL and CI PostgreSQL use the same repository provisioning flow with separate environment-specific credentials.


## Migration journal contract

Every SQL file directly under `src/infrastructure/database/migrations/` is a canonical migration and **must** have a matching entry in `migrations/meta/_journal.json`. The provisioner now validates this invariant before applying migrations and fails closed if an SQL migration is orphaned from the journal. Adding a new migration therefore requires updating both the SQL file and the journal in the same change.

## Credential boundaries

The provisioner receives three explicitly separated connections:

- `DB_PROVISIONING_DATABASE_URL`: privileged operator connection. Used only to apply the database security/RLS bootstrap and verify database state.
- `DB_MIGRATION_DATABASE_URL`: object-creating migration role, normally `erp`. Migrations must execute as the intended migration/object-creating role.
- `DATABASE_URL`: runtime application connection. Used only by the running application as `erp_app`; it is not used for privileged bootstrap operations.

The initial platform administrator seed is a privileged provisioning operation. The implementation deliberately invokes `seedPlatformAdmin` with `DB_PROVISIONING_DATABASE_URL`, after migrations and the platform security/RLS bootstrap. The seed requires the privileged operator connection because it may create or explicitly recover the platform-level identity; it must not run under the restricted runtime role. The runtime URL is inspected during preflight to verify that it targets the same database, but is not used to seed the administrator.

The privileged provisioning connection must never be supplied to the running web application.

`PLATFORM_SECURITY_DATABASE_URL` is legacy configuration and must not be used by the canonical provisioning pipeline.

## Canonical sequence

```text
Preflight
  ↓
Verify all three endpoints target the same PostgreSQL database
  ↓
Run all journaled migrations
  ↓
Run platform security/RLS bootstrap
  ↓
Bootstrap/verify the initial platform administrator using the privileged provisioning connection
  ↓
Verify migration state, roles, platform membership, and RLS
  ↓
DATABASE READY
```

A failed step stops provisioning. The backend must not be promoted as ready after a failed provisioning step.

## Platform administrator password contract

`PLATFORM_ADMIN_PASSWORD` is authoritative only when the platform administrator is being created, or when the operator explicitly sets:

```text
PLATFORM_ADMIN_RESET_PASSWORD=true
```

Normal idempotent provisioning must **not** silently replace an existing administrator password merely because `PLATFORM_ADMIN_PASSWORD` is present in the environment.

The reset flag is a deliberate recovery/development control. It must be returned to `false`/unset after the one-shot reset and must not be enabled as a permanent production behavior.

A password reset is performed transactionally and is recorded in the platform audit event metadata without recording the password itself.

The seed must never silently promote an existing tenant identity to platform administrator. Such a promotion requires both `PLATFORM_ADMIN_PROMOTE_EXISTING_IDENTITY=true` and `PLATFORM_ADMIN_RESET_PASSWORD=true`, and the seed must refuse to create a second default platform administrator.

## Idempotency

Provisioning must be safe to run repeatedly:

- Applied migrations are skipped by the migration journal.
- Platform security bootstrap converges on the declared role/grant/RLS contract.
- Platform administrator seed is idempotent and must not overwrite an existing administrator password unless the explicit reset control is enabled.
- Verification is repeatable.
- Provisioning must never delete ERP business data as part of normal execution.

## Fresh database guarantee

A clean PostgreSQL database must be able to reach the same final schema/security state by running the canonical pipeline. Required database roles, permissions, RLS, lifecycle functions, platform configuration, and initial platform administrator must all be represented by repository-controlled provisioning code.

## Backend startup and provisioning boundary

Normal backend startup is runtime-only:

```text
npm run dev
```

A compiled backend starts with:

```text
node dist/main.js
```

Neither command runs migrations, creates roles, alters grants, or performs
privileged security bootstrap. Run `npm run db:provision` deliberately when
the developer intends to initialize a clean database or apply required
database/security changes. The provisioning credentials must not be inherited
by the running backend process.

The current development topology uses Vercel for Flutter Web and
developer-managed PostgreSQL plus a self-hosted Fastify backend on the
developer's machine. Vercel receives frontend build configuration only; it
never receives database credentials.

## AI implementation rules

AI agents must:

1. Read this contract before database/deployment changes.
2. Inspect the actual migration journal and provisioning code before adding a new SQL file.
3. Never invent a missing migration, role, permission, or provider capability.
4. Never use `drizzle-kit push` as a production deployment mechanism.
5. Never grant DDL privileges to `erp_app` to make provisioning pass.
6. Use the privileged provisioning URL for the initial platform administrator bootstrap; never use the runtime URL for privileged bootstrap operations.
7. Never place the privileged provisioning URL in application runtime configuration.
8. Never move privileged provisioning into normal application startup.
9. Keep normal backend startup runtime-only; run provisioning explicitly through the canonical provisioning command.
10. Treat `PLATFORM_ADMIN_PASSWORD` as initial-bootstrap input, not an implicit password-reset command.
11. Use `PLATFORM_ADMIN_RESET_PASSWORD=true` only for an intentional one-shot recovery/reset, then return it to false/unset.
12. Test the clean-database path in CI before declaring database architecture green.
13. Test the existing-database/idempotent path.
14. Update this contract and the authoritative DevOps/security documents when the provisioning architecture changes.

## Source of truth

Implementation:

- `src/infrastructure/database/provision.ts`
- `src/infrastructure/database/migrate.ts`
- `src/infrastructure/database/platform-security-bootstrap.ts`
- `src/infrastructure/database/platform-security.ts`
- `src/infrastructure/database/platform-admin-seed.ts`
- `scripts/platform-security.sql`

Authoritative architecture:

- `docs/07-devops/01-deployment-architecture.md`
- `docs/07-devops/12-current-deployment-topology.md`
- `docs/03-database/16-security-architecture.md`
