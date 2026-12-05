# Deployment Architecture

**Document Purpose:** Define the deployment architecture and release principles for the Enterprise ERP Platform.

## 1. Development topology

The current development target is intentionally simple:

```text
Browser
  |
  | HTTPS — Vercel-hosted Flutter Web
  v
Vercel — frontend only
  |
  | HTTP(S) API calls to configured API_BASE_URL
  v
Self-hosted Fastify backend
  |
  | PostgreSQL connection using DATABASE_URL
  v
Developer-managed PostgreSQL on the same machine
```

- Vercel builds and serves the Flutter Web frontend only.
- The Fastify backend runs on the developer's machine.
- PostgreSQL is self-hosted and developer-managed on that same machine.
- The backend connects to PostgreSQL; the browser and Vercel frontend never connect directly to the database.
- `API_BASE_URL` is connectivity configuration only. It is never tenant authority.
- The backend endpoint must be reachable from every browser/device that uses the hosted frontend. A localhost URL works only for a browser running on the same machine as the backend.
- CORS must explicitly allow the frontend origin. Do not use wildcard origins with credentials.

This is the development topology, not a production availability commitment. A production hosting topology will be decided separately when required.

## 2. Local development

The developer owns the local PostgreSQL installation, database, roles, credentials, backups, and availability. The repository must not create or replace local database infrastructure automatically.

Local configuration belongs in the uncommitted `.env.local`. Use the existing configuration loader and `npm run db:diagnose` to verify connectivity. Do not put secrets in source control.

The normal development flow is:

1. Start the developer-managed PostgreSQL service.
2. Verify `.env.local` and run `npm run db:diagnose`.
3. When schema/security setup is required, deliberately run `npm run db:provision`.
4. Start the backend with `npm run dev`.
5. Run or build the Flutter frontend with `API_BASE_URL` pointing to the reachable backend.
6. Deploy only the Flutter Web build to Vercel.

Database provisioning is an explicit developer operation. It is not part of normal backend startup.

## 3. Vercel frontend

The repository's `vercel.json` configures the Flutter Web build output and SPA rewrite. Each Vercel deployment must supply its backend origin as `API_BASE_URL`; the build validates the origin and injects it into Flutter with `--dart-define`. Production and Preview builds require HTTPS but do not hard-code one hostname. The current production deployment uses `https://erp-api.salgar.in`.

The Vercel build recreates the Flutter 3.47.1 SDK installation from the pinned
official Linux archive on each build. It verifies the archive's SHA-256 digest
before extraction and does not execute a cached SDK.

The API origin must not include `/api/v1`, which is already present in endpoint paths. Missing or invalid configuration fails visibly; no localhost or unrelated-backend fallback is permitted. Updating a Vercel environment variable requires a new build and deployment.

Vercel does not host or proxy PostgreSQL connections. Do not put database URLs, database credentials, provisioning credentials, or platform executor credentials in frontend build variables.

## 4. Backend and database

The Fastify backend is a normal Node.js application and can be run directly from the repository:

```text
npm run dev
```

The production build command is:

```text
npm run build
node dist/main.js
```

The backend uses the configured `DATABASE_URL` runtime role and `PLATFORM_DATABASE_URL` platform executor role. Privileged provisioning and migration connections are used only by the explicit provisioning operation and must not be exposed to the running application.

The Dockerfile remains an optional generic backend image build. It is not tied to a hosting provider and does not provision the database during container startup.

## 5. Canonical database provisioning

The repository uses one provisioning sequence with explicit local and Browser
E2E target profiles:

```text
npm run db:provision
```

Local runs use the development profile only when `CI` and
`DB_PROVISIONING_PROFILE` are unset, and permit only
`127.0.0.1:5432/newerp`. The Browser E2E workflow must set `CI=true` and
`DB_PROVISIONING_PROFILE=ci-e2e`, which permits only
`127.0.0.1:5432/newerp_test`. Other profile/CI combinations and all other
endpoints fail before a database client is created.

The pipeline performs, in order:

```text
preflight
  → all journaled migrations
  → platform security/RLS bootstrap
  → platform administrator bootstrap
  → final verification
  → database ready
```

It uses four separate credential boundaries:
- `DB_PROVISIONING_DATABASE_URL`: privileged provisioning/security operator. The provisioner uses it for security/RLS bootstrap, initial platform-administrator seeding, and final verification.
- `DB_MIGRATION_DATABASE_URL`: migration/object-creating role.
- `DATABASE_URL`: runtime application role (`erp_app`) only; it is not used for privileged platform-administrator seeding.
- `PLATFORM_DATABASE_URL`: dedicated platform executor role (`erp_platform_executor`).

All four connections must use the profile's exact endpoint, the expected
usernames, and nonempty, pairwise-distinct passwords. Never place the
privileged provisioning connection in normal backend runtime configuration.
The CI workflow receives the operator credential through GitHub Actions
secrets and creates fresh role and platform-bootstrap credentials for each
Browser E2E run; it does not load `.env.local`.

## 6. CI/CD and validation

CI validates source, tests, migrations, database security, and build artifacts. Vercel deploys the frontend. Backend and database operations remain self-hosted and developer-controlled for the current development stage.

A successful frontend deployment does not prove backend availability or database readiness. Validate API health, database connectivity, authentication, and targeted business flows independently.

## 7. Security and operational rules

- PostgreSQL RLS/FORCE RLS and the role boundaries remain mandatory.
- Do not weaken RLS or use a privileged role as the application runtime.
- Do not expose PostgreSQL directly to browser clients.
- Do not expose database credentials in Vercel or frontend assets.
- Do not run privileged provisioning as an implicit side effect of normal backend startup.
- Keep database backups and restore procedures under developer/operator control.
- Do not claim production readiness from local development or frontend deployment evidence.

## 8. Future production decision

The development choice does not select a future production backend/database provider. Before public production use, explicitly decide backend hosting, database hosting, network exposure, TLS, backups, monitoring, recovery, and deployment automation.
