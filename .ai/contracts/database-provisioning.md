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

The provisioning sequence is shared, but target selection is fail-closed and profile-specific:

- Local development is the default only when both `CI` and
  `DB_PROVISIONING_PROFILE` are unset. It permits only
  `127.0.0.1:5432/newerp`.
- Browser E2E provisioning requires both `CI=true` and
  `DB_PROVISIONING_PROFILE=ci-e2e`. It permits only
  `127.0.0.1:5432/newerp_test`.
- Every other combination is rejected before a database client is created.
  The local command cannot be redirected to the integration database by URL
  configuration alone.

The CI profile is for the isolated Browser E2E workflow only. It does not
change the separate integration-test setup and its independent target
validation.


## Migration journal contract

Every SQL file directly under `src/infrastructure/database/migrations/` is a canonical migration and **must** have a matching entry in `migrations/meta/_journal.json`. The provisioner now validates this invariant before applying migrations and fails closed if an SQL migration is orphaned from the journal. Adding a new migration therefore requires updating both the SQL file and the journal in the same change.

## Credential boundaries

The provisioner receives four explicitly separated connections:

- `DB_PROVISIONING_DATABASE_URL`: privileged operator connection. Used to establish restricted role credentials, apply the database security/RLS bootstrap, seed the initial platform administrator, and verify database state.
- `DB_MIGRATION_DATABASE_URL`: object-creating migration role, normally `erp`. Migrations must execute as the intended migration/object-creating role.
- `DATABASE_URL`: runtime application connection. Used by the running application as `erp_app`; it is not used for privileged platform administrator seeding.
- `PLATFORM_DATABASE_URL`: dedicated `erp_platform_executor` credential. Provisioning configures its password before verifying the executor connection; the URL is not the application runtime credential.

The privileged provisioning connection must never be supplied to the running web application.
All four configured database URLs must use distinct passwords.

`PLATFORM_SECURITY_DATABASE_URL` is legacy configuration and must not be used by the canonical provisioning pipeline.

## Canonical sequence

```text
Load `.env.local` for local commands without overriding inherited process values; CI supplies URLs through the workflow environment
  ↓
Resolve the explicit local or CI Browser E2E target profile and validate all four URLs before creating a database client
  ↓
Run a read-only PostgreSQL 18 check through the configured operator connection
  ↓
Establish restricted `erp`, `erp_app`, and `erp_platform_executor` roles/passwords
  ↓
Verify all four connections target the same PostgreSQL 18 database endpoint
  ↓
Run all journaled migrations
  ↓
Run platform security/RLS bootstrap
  ↓
Verify the `erp_app` and `erp_platform_executor` connections after role setup
  ↓
Bootstrap/verify the initial platform administrator using the privileged
provisioning connection (the seed operation requires platform-level privileges)
  ↓
Verify migration state, roles, platform membership, and RLS
  ↓
DATABASE READY
```

A failed step stops provisioning. The backend must not be promoted as ready after a failed provisioning step.

The target PostgreSQL database must already exist. The provisioner does not
create a database; the owner/operator creates an empty target through the
approved database-management process. `erp_app` remains
`NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS`, and the
migration role remains a non-superuser with only its documented migration
privileges.

Both profiles require all four URLs to match the profile's exact host, port,
and database, and to use `postgres`, `erp`, `erp_app`, and
`erp_platform_executor` respectively. All four passwords must be nonempty and
pairwise distinct. CI obtains the operator password from the configured
GitHub Actions secret and generates fresh, unique role and platform-bootstrap
passwords for each Browser E2E run; it does not read `.env.local`.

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
6. Never place the privileged provisioning URL in application runtime configuration.
7. Never move privileged provisioning into normal application startup.
8. Keep normal backend startup runtime-only; run provisioning explicitly through the canonical provisioning command.
9. Treat `PLATFORM_ADMIN_PASSWORD` as initial-bootstrap input, not an implicit password-reset command.
10. Use `PLATFORM_ADMIN_RESET_PASSWORD=true` only for an intentional one-shot recovery/reset, then return it to false/unset.
11. Test the clean-database path in CI before declaring database architecture green.
12. Test the existing-database/idempotent path.
13. Update this contract and the authoritative DevOps/security documents when the provisioning architecture changes.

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
