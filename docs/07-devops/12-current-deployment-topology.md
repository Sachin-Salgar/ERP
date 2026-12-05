# Current Development Deployment Topology

**Status:** Current development target  
**Authority:** Records the selected development topology; it does not establish production hosting commitments.  
**Scope:** Vercel Flutter Web, self-hosted Fastify backend, developer-managed PostgreSQL, and CI PostgreSQL.

## 1. Development topology

```text
Browser
  |
  | HTTPS
  v
Vercel — Flutter Web frontend
  |
  | API_BASE_URL (browser-reachable backend URL)
  v
Developer's machine — Fastify backend
  |
  | DATABASE_URL / PLATFORM_DATABASE_URL
  v
Developer's machine — PostgreSQL
```

The backend and PostgreSQL are self-hosted on the developer's machine. Vercel
hosts only the Flutter Web frontend. The frontend never connects directly to
PostgreSQL.

The backend endpoint must be reachable from browsers/devices that use the
hosted frontend. A localhost API URL is valid only when the browser is running
on the same machine as the backend. Network exposure, TLS, reverse proxy, and
remote-access method must be configured deliberately; they are not silently
assumed by this repository.

## 2. Vercel frontend

Repository configuration:
- Build command: `bash scripts/vercel-build.sh`
- Output directory: `frontend/build/web`
- SPA rewrite: all browser routes to `/index.html`
- Flutter Web build receives `API_BASE_URL` through `--dart-define`.
- `API_BASE_URL` must be an HTTP(S) origin only; do not include `/api/v1`,
  because frontend request paths already include the API prefix.
- Vercel Production and Preview builds require an HTTPS API origin. The
  current production value is `API_BASE_URL=https://erp-api.salgar.in`;
  independent deployments may provide a different HTTPS origin without
  source changes.
- The value is embedded in the Flutter Web artifact at build time. Updating
  the Vercel environment variable alone does not update an existing deployment;
  a new build and deployment are required.
- Missing or invalid configuration fails visibly at application startup;
  there is no implicit localhost or unrelated-backend fallback.
- `API_BASE_URL` is connectivity configuration only, never tenant authority.

Only frontend-safe build configuration belongs in Vercel. Do not add
`DATABASE_URL`, `PLATFORM_DATABASE_URL`, or any privileged provisioning
connection to Vercel environment variables.

## 3. Self-hosted backend

Run the backend from the repository on the developer's machine:

```text
npm run dev
```

For a compiled build:

```text
npm run build
node dist/main.js
```

The backend uses:
- `DATABASE_URL`: `erp_app`, normal application/RLS access.
- `PLATFORM_DATABASE_URL`: restricted `erp_platform_executor` for platform
  administration using the explicit grants in the database security architecture.

Normal startup performs runtime initialization and health checks only. It
does not create databases or roles, run migrations, or perform privileged
security bootstrap.

## 4. Developer-managed PostgreSQL

The developer owns the PostgreSQL installation, database, roles, passwords,
availability, backup, and restore. Local connection values belong in the
uncommitted `.env.local`.

Use `npm run db:diagnose` to verify the configured application and test
connections. Do not invent credentials or silently create/replace a database.

## 5. Database provisioning

When a clean database or schema/security update requires provisioning, run
the canonical operation deliberately:

```text
npm run db:provision
```

Local invocations select the development profile only when `CI` and
`DB_PROVISIONING_PROFILE` are unset, and accept only
`127.0.0.1:5432/newerp`. Browser E2E must explicitly use `CI=true` and
`DB_PROVISIONING_PROFILE=ci-e2e`, which accepts only
`127.0.0.1:5432/newerp_test`. All other combinations and endpoints fail before
database operations.

The operation uses four URLs:
- `DB_PROVISIONING_DATABASE_URL`: privileged operator connection.
- `DB_MIGRATION_DATABASE_URL`: migration/object-creating role.
- `DATABASE_URL`: runtime application connection.
- `PLATFORM_DATABASE_URL`: dedicated platform executor connection.

All four must use the exact profile endpoint and expected usernames, with
nonempty, pairwise-distinct passwords. Provisioning is not part of normal
backend startup and privileged credentials must not be exposed to the running
backend.

## 6. CI

Backend CI defines separate disposable PostgreSQL 18 jobs for backend
integration tests and browser E2E. Each job has isolated database state, and
the integration suite is not repeated in the E2E job. The E2E job provisions
its database through the canonical sequence with the explicit CI E2E profile;
migration and bootstrap/fixture access are separate from API runtime access.
The workflow supplies the operator password through GitHub Actions secrets and
generates fresh distinct role passwords for the job. Tenant API traffic uses
`erp_app`, while platform API traffic uses `erp_platform_executor`. CI
credentials are independent from developer credentials.

## 7. Production status

No production backend or database hosting provider is selected by this
development topology. Before public production use, decide hosting, secure
network exposure, TLS, backups, monitoring, recovery, and release automation.
Do not infer production readiness from Vercel frontend deployment or a local
backend/database.
