# Deployment and Environment Audit Workflow

This is the canonical AI workflow for deployment, infrastructure, database-role, and environment changes in ERP.

## 1. Authority
1. Read `.ai/authority.md`.
2. Read `docs/00-overview/03-implementation-roadmap.md`.
3. Read `docs/07-devops/01-deployment-architecture.md`.
4. Read `docs/07-devops/12-current-deployment-topology.md`.
5. Read `docs/03-database/16-security-architecture.md`.
6. Inspect `vercel.json`, `Dockerfile`, local start scripts, environment schema, migration runner, and platform-security bootstrap.
7. Inspect relevant CI workflows.
8. Do not assume a managed backend or database provider.

## 2. Development environment boundaries
- Developer-managed local PostgreSQL.
- Self-hosted Fastify backend on the developer's machine.
- Vercel-hosted Flutter Web frontend.
- Disposable PostgreSQL used by CI.

Never copy secrets between local, CI, or hosted frontend configuration. Vercel receives frontend build configuration only; it must never receive database credentials.

## 3. Runtime credential contract

### Application
`DATABASE_URL` must identify `erp_app`.
`erp_app` must remain LOGIN, NOSUPERUSER, NOCREATEDB, NOCREATEROLE, NOBYPASSRLS and must not have platform lifecycle procedure EXECUTE privilege.

### Platform procedures
`PLATFORM_DATABASE_URL` must identify `erp_platform_executor`.
`erp_platform_executor` must retain the exact platform-administration table,
session-column, and lifecycle-function allowlists in
`docs/03-database/16-security-architecture.md`; it must not receive additional
table or sequence privileges.

### Database provisioning
Read `.ai/contracts/database-provisioning.md` before any database/deployment change.

The explicit provisioning operation is `npm run db:provision`. Local runs
default only to `127.0.0.1:5432/newerp` when `CI` and
`DB_PROVISIONING_PROFILE` are both unset. Browser E2E must explicitly set
`CI=true` and `DB_PROVISIONING_PROFILE=ci-e2e`, which permits only
`127.0.0.1:5432/newerp_test`. All other profile/CI combinations fail before
database operations. The pipeline performs preflight, all journaled migrations,
platform security/RLS bootstrap, platform administrator bootstrap, and final
verification in the existing order.

Credential boundaries:
- `DB_PROVISIONING_DATABASE_URL`: privileged provisioning/security operator used for security/RLS bootstrap, initial platform-administrator seeding, and final verification.
- `DB_MIGRATION_DATABASE_URL`: migration/object-creating role.
- `DATABASE_URL`: runtime application connection only; never use it for privileged platform-administrator seeding.
- `PLATFORM_DATABASE_URL`: dedicated `erp_platform_executor` connection.

All four URLs must use their exact profile target and expected usernames
(`postgres`, `erp`, `erp_app`, and `erp_platform_executor`) with nonempty,
pairwise-distinct passwords. Provisioning credentials must never be inherited
by the normal backend runtime. CI obtains the operator password from the
configured GitHub Actions secret and generates fresh role passwords per run;
it does not load `.env.local`.

## 4. Backend startup
Normal backend startup is runtime-only:

```text
npm run dev
```

For a compiled backend:

```text
node dist/main.js
```

Startup must not create databases, create roles, run migrations, alter grants, or perform privileged security bootstrap. Provisioning is a deliberate operator/developer action before the backend depends on a changed schema.

## 5. Frontend deployment
Vercel builds and serves Flutter Web using `vercel.json` and `scripts/vercel-build.sh`. Configure `API_BASE_URL` as a frontend build value. It must identify a backend endpoint reachable from the browser. It is never tenant authority.

Do not configure `DATABASE_URL`, `PLATFORM_DATABASE_URL`, `DB_PROVISIONING_DATABASE_URL`, or `DB_MIGRATION_DATABASE_URL` in Vercel.

## 6. Database migration safety
Before changing a migration or role policy:
1. Determine which role creates the affected objects.
2. Verify `pg_default_acl` for the actual object-creating role.
3. Verify current table/function ownership.
4. Verify `erp_app` privileges on existing objects.
5. Verify the next migration preserves those privileges.
6. Run clean PostgreSQL integration tests.
7. Do not transfer ownership or change roles without an explicit operator plan.

## 7. Development release sequence

```text
Code change
  ↓
Documentation/ADR impact review
  ↓
CI validation
  ↓
Developer verifies local PostgreSQL
  ↓
npm run db:provision (only when required)
  ↓
Backend starts
  ↓
Vercel builds/deploys Flutter Web
  ↓
API health and authentication smoke tests
  ↓
Targeted business smoke tests
```

Database changes must be applied before the backend version that depends on them. Do not couple privileged provisioning to normal application startup.

## 8. Failure rules
Stop rather than weakening security when:
- `erp_app` becomes SUPERUSER or BYPASSRLS;
- platform executor gains broad table/sequence access;
- application roles gain platform procedure EXECUTE;
- procedure owner becomes LOGIN;
- SECURITY DEFINER search_path changes unexpectedly;
- provisioning credentials appear in normal backend or frontend runtime;
- a migration requires an undocumented database capability;
- object ownership differs from the intended migration-role contract.

## 9. Required audit evidence
For every deployment/infrastructure change, record:
- environment and commit SHA;
- database migration state;
- role attributes and relevant memberships;
- object ownership and grants;
- RLS state;
- backend health and database connectivity;
- authentication and targeted business smoke-test results.

Do not claim a deployment is healthy without actual evidence.

## 10. Migration journal contract
The migration source of truth is:
- `src/infrastructure/database/migrations/*.sql`
- `src/infrastructure/database/migrations/meta/_journal.json`
- `src/infrastructure/database/migrate.ts`

Every SQL migration must be registered in `_journal.json`, and its tag must resolve to an existing SQL file. Run the repository migration runner against the intended database and verify the resulting state.

Local/self-hosted development uses the same canonical migration and provisioning code. Existing databases must be checked for drift; do not infer schema state from source files alone.
