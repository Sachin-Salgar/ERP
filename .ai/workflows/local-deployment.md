# Local Deployment and Startup Runbook

This runbook is the canonical local deployment procedure for ERP. Follow it before starting local backend or frontend work.

## Required local authority

- Read `.ai/authority.md` before any local deployment attempt.
- Load `.env.local` through the repository tools; do not print or copy its values.
- Run `npm run db:diagnose` only when intentionally checking the development database.
- Do not invent database credentials, roles, or database names.
- Do not print or commit secrets.
- Preserve all pre-existing user changes.
- Leave the ERP stack running for local developer use once it passes validation.

## PostgreSQL 18 local database layout

The project-controlled baseline is PostgreSQL 18. The two local environments
must use separate PostgreSQL instances, clusters, containers, and persistent
volumes:

| Environment | Host / port | Database | Storage |
|---|---|---|---|
| Development | `127.0.0.1:5432` | `newerp` | `newerp_postgres_data` |
| Integration tests | `127.0.0.1:5433` | `newerp_test` | `newerp_integration_postgres_data` |

These are planned repository settings; the runbook does not assert that either
container, database, or volume currently exists.

Development connections:
- `DB_PROVISIONING_DATABASE_URL`: privileged operator credential, used by the explicit provisioning command.
- `DB_MIGRATION_DATABASE_URL`: non-superuser `erp` migration role.
- `DATABASE_URL`: restricted `erp_app` runtime role; it must not receive superuser, createdb, createrole, replication, or bypass-RLS attributes.
- `PLATFORM_DATABASE_URL`: separate `erp_platform_executor` runtime role and the configured source for its password during provisioning.

Local `npm run db:provision` uses the development profile only when `CI` and
`DB_PROVISIONING_PROFILE` are both unset. All four URLs must use their
documented usernames and target exactly `127.0.0.1:5432/newerp`; any other
target or profile combination fails before a database client is created.
The Browser E2E workflow uses the separate `ci-e2e` profile, which requires
`CI=true` and `DB_PROVISIONING_PROFILE=ci-e2e` and permits only
`127.0.0.1:5432/newerp_test`. Never set that profile for local provisioning.

Integration settings use separate integration-specific variables in the same
uncommitted `.env.local`. The committed `.env.example` provides safe
placeholders for these settings:
- `INTEGRATION_MODE=local`: required mode selector. Local mode independently
  enforces `127.0.0.1:5433/newerp_test`, regardless of the pinned identifier.
- `TEST_DATABASE_URL`: required `erp_app` URL to `127.0.0.1:5433/newerp_test`.
- `INTEGRATION_ADMIN_DATABASE_URL`: required administrative URL to that same endpoint and database, with a different credential.
- `INTEGRATION_MIGRATION_DATABASE_URL`: required `erp` migration-role URL.
- `INTEGRATION_PLATFORM_DATABASE_URL`: required `erp_platform_executor` URL.
- `INTEGRATION_EXPECTED_HOST`, `INTEGRATION_EXPECTED_PORT`, and `INTEGRATION_EXPECTED_DATABASE`: pinned as `127.0.0.1`, `5433`, and `newerp_test`.
- `INTEGRATION_EXPECTED_SYSTEM_IDENTIFIER`: operator-pinned identifier read from the isolated instance.
- `INTEGRATION_POSTGRES_DB`, `INTEGRATION_POSTGRES_USER`, and `INTEGRATION_POSTGRES_PASSWORD`: initialization values used only by the integration Compose file.
- `SECURITY_ROLE_PASSWORD`, if set, must match the test URL password. All integration role passwords must be distinct from each other and from development credentials.

Local integration setup loads `.env.local` through
`loadLocalEnvironment('integration')`; CI and production do not load local
environment files. Integration never falls back to `DATABASE_URL` or generic
`PG*` variables, rewrites the administrative URL database, or accepts URL
connection options. It checks all configured URLs, the expected endpoint,
PostgreSQL 18, and the pinned cluster system identifier before any test setup
mutations, then verifies both runtime-role connections against the same
cluster before tests run. `SKIP_INTEGRATION_MIGRATIONS=true` skips only
migrations when the complete repository migration history and HR module
catalog are already present; setup checks this before changing role state.
Target validation, security bootstrap, and runtime-role checks still run.
The existing administrative role is already required for test-only role and
database mutations; the identity check uses its existing
`pg_control_system()` access and does not add privileges. If that access is
unavailable, setup fails closed rather than granting `pg_monitor`.
The system identifier is an operator-pinned cluster identity, not proof by
itself that a cluster is separate. Local mode's fixed host, port, and database
policy independently rejects the development endpoint. CI mode requires
explicit CI service host, port, and database settings and checks all configured
URLs against that service; the workflow obtains the identifier from the
dedicated disposable service with its administrative connection.

The Browser E2E provisioning step is not the integration-test setup path. It
explicitly supplies the `ci-e2e` provisioning profile and all four provisioning
URLs through the workflow environment. `CI=true` prevents local environment
file loading; the workflow uses its operator secret and per-run generated,
distinct role credentials.

Integration tests change cluster-level role passwords and create/drop
temporary roles and databases. A second database on the development cluster
is therefore insufficient isolation.

## Clean local provisioning order

1. The database owner creates an empty `newerp` database on the development
   PostgreSQL 18 instance through the approved administrative process.
   `db:provision` does not create databases.
2. Copy `.env.example` to `.env.local` and set distinct operator, migration,
   runtime, and platform credentials. Local tools load it without overriding
   inherited process or CI variables.
3. Start only the development instance with `npm run docker:up` if Compose is
   the selected host. This mutates local container/volume state.
4. Run `npm run db:provision` deliberately. It establishes or normalizes
   restricted roles/passwords, verifies all four configured connections,
   applies migrations as `erp`, runs security/RLS bootstrap, verifies the
   runtime and platform executor connections, seeds/verifies the platform
   administrator, and performs final checks. This command mutates database
   roles, grants, schema, and platform seed state.
5. Start the development backend with `npm run dev`.

The standalone `npm run db:migrate` command uses only
`DB_MIGRATION_DATABASE_URL` and mutates schema state; it never falls back to
the application `DATABASE_URL`. `npm run db:seed-platform` and
`scripts/platform-admin.ts` use only `DB_PROVISIONING_DATABASE_URL` and mutate
platform administrator state.
`npm run db:diagnose` is a read-only development-URL connectivity check.
`npm run db:generate` writes migration files but does not connect to a
database; `npm run db:push` directly mutates schema and is not the canonical
provisioning path.

For local integration testing, set the integration placeholders from
`.env.example` in the existing `.env.local`. Configure the separate
integration cluster's administrative, migration, application, and platform
credentials, then create/initialize only that instance with
`npm run docker:integration:up` and pin the instance identifier before running
tests:

```text
psql -h 127.0.0.1 -p 5433 -U postgres -d newerp_test -Atc "SELECT system_identifier FROM pg_control_system();"
```

Enter the result in `INTEGRATION_EXPECTED_SYSTEM_IDENTIFIER`. This pin helps
detect accidental endpoint changes but is not independent evidence of cluster
separation. The fixed local target policy is the separate safeguard; the test
suite itself mutates its dedicated cluster and must never target development.
`npm run docker:integration:up` starts the isolated service;
`npm run test:integration` mutates its schema, role passwords, roles, and
temporary databases. E2E seed execution uses the same explicit integration
target and system-identity validation. Use the same isolated environment file
for `npm run docker:integration:down`; do not remove its volume as routine
cleanup.

## Canonical startup command

Use the repository-controlled startup script instead of ad-hoc commands:

```powershell
./scripts/start-local-dev.ps1
```

This script:
- verifies PostgreSQL with `npm run db:diagnose`
- aborts immediately if DB connectivity fails
- detects stale listeners on ports 3000 and 3001 without blindly killing unrelated processes
- starts the backend from the repository root
- waits for `http://localhost:3000/api/v1/health` to return HTTP 200 with `database.connected === true`
- starts the Flutter web app from `frontend/` with `--web-port 3001 --dart-define=API_BASE_URL=http://localhost:3000`
- waits for `http://localhost:3001` to return HTTP 200
- checks whether the local tenant user state is present; if it is missing, bootstraps the local development tenant using `npx tsx --env-file .env.local bootstrap-dev-user.ts`
- verifies a real login request and one authenticated API request before reporting readiness
- leaves both processes running for local developer usage

Do not start backend/frontend with random one-off commands when this script exists.

## Canonical startup order

1. Confirm PostgreSQL 18 is running on `127.0.0.1:5432`.
2. Run the repository diagnostic:
   - `npm run db:diagnose`
3. If the runtime role fails to authenticate, do not guess credentials or print `.env.local`. Confirm the configured role/database pair through sanitized diagnostics and use the approved operator connection only after authorization.
4. Run the canonical startup command:
   - `./scripts/start-local-dev.ps1`
5. Verify the backend is listening on `http://localhost:3000`.
6. Verify backend health:
   - `http://localhost:3000/api/v1/health`
   - `http://localhost:3000/api/v1/health/ready`
7. Verify the frontend is serving on `http://localhost:3001`.
8. Verify a real login against `POST http://localhost:3000/api/v1/auth/login` and then one authenticated request against `GET http://localhost:3000/api/v1/auth/me`.

## Canonical validation

Runtime database connectivity:
- `npm run db:diagnose`
- expected result: `DATABASE_URL` connects as `erp_app` to `newerp`
- this diagnostic checks only the configured development `DATABASE_URL`; integration targets are validated by the integration setup
- use `npm run test:integration` only with the separately pinned PostgreSQL 18 instance and explicit integration variables in `.env.local`

Local tenant bootstrap check:
- if the runtime database has no local tenant user state, the canonical startup script runs `npx tsx --env-file .env.local bootstrap-dev-user.ts`
- expected result: a valid local tenant user and login credentials are created without changing the app’s runtime credentials or auth architecture

Backend health:
- `GET http://localhost:3000/api/v1/health`
- expected: HTTP 200 and `database.connected` is `true`

Frontend health:
- `GET http://localhost:3001`
- expected: the Flutter web app responds successfully on the configured port

Login verification:
- `POST http://localhost:3000/api/v1/auth/login`
- expected: HTTP success and a valid session/token response
- authenticated follow-up: `GET http://localhost:3000/api/v1/auth/me` with `Authorization: Bearer <token>`

## Failure handling and stale processes

If ports 3000 or 3001 are already occupied:

1. Check whether the listener is the ERP backend/frontend process or an unrelated process.
2. Do not blindly kill unknown processes.
3. If the port is occupied by an unrelated process, stop and report the conflict.
4. If the port is occupied by the same repository's dev process, validate the service before starting a duplicate.
5. If the process is stale or not healthy, use the canonical script to restart the stack only after confirming the port conflict is actually from the ERP dev stack.

## Troubleshooting

If PostgreSQL rejects the runtime role with `password authentication failed for user erp_app`:

1. Do not guess credentials or display environment-file values.
2. Verify through sanitized diagnostics that the configured app role is `erp_app` and the database is `newerp`.
3. Run `npm run db:diagnose`.
4. If authorized, use the configured `DB_PROVISIONING_DATABASE_URL` to verify the local role configuration; generic `PG*` variables are not provisioning or integration fallbacks.
5. Reset only the application role if the local admin connection confirms that the app role is the intended runtime login.
6. Re-run `npm run db:diagnose` before starting the backend.

If the frontend port responds with a raw placeholder HTML page, do not call it a successful ERP app startup. That often indicates a stale or unrelated Flutter shell rather than the actual ERP frontend. The canonical startup script waits for the actual HTTP response and then performs login verification before declaring the stack ready.

## Optional Docker Compose backend + PostgreSQL

The Compose stack uses a separate container-network connection URL because
`localhost` inside the backend container refers to the backend container,
not the PostgreSQL service.

Configure both URL sets in `.env.local`:
- Host-side `DATABASE_URL`, `DB_PROVISIONING_DATABASE_URL`,
  `DB_MIGRATION_DATABASE_URL`, and `PLATFORM_DATABASE_URL` use
  `127.0.0.1:5432`.
- `DATABASE_DOCKER_URL` uses `postgres:5432` and the `erp_app` role.
- `PLATFORM_DATABASE_DOCKER_URL` uses `postgres:5432` and the
  `erp_platform_executor` role.
- `PLATFORM_DATABASE_URL` and `PLATFORM_DATABASE_DOCKER_URL` are both required
  for local provisioning and Compose backend platform execution.
- `POSTGRES_PASSWORD` is the development PostgreSQL container bootstrap password.
- The Compose backend receives only runtime URLs; the privileged database
  provisioning and migration URLs remain host-side.

The development and integration PostgreSQL containers are defined separately.
Do not add the integration service to the development Compose project or reuse
its volume for `newerp`.

Use the supported scripts, which explicitly select the environment file:

```bash
npm run docker:up
npm run db:provision
npm run docker:integration:up
npm run test:integration
```

`docker:up`, `db:provision`, `docker:integration:up`, and
`test:integration` mutate local infrastructure or database state. They must
only be run when the owner has authorized those operations and the relevant
environment is configured.

Create a separate runtime-only environment file from
`.env.runtime.example`:

```bash
cp .env.runtime.example .env.runtime
```

Replace its development placeholders. `.env.runtime` may contain only
application runtime configuration and runtime secrets. Never copy
`.env.local` into `.env.runtime`: the latter must not contain database
provisioning/migration URLs, PostgreSQL administrator credentials, or
platform-admin bootstrap secrets. The Compose PostgreSQL service receives
only its three `POSTGRES_*` initialization variables.

```bash
docker compose --env-file .env.local up -d postgres
npm run db:provision
docker compose --env-file .env.local up -d --build backend
```

The Compose backend reads `.env.runtime` and overrides only its runtime
`DATABASE_URL`, `PLATFORM_DATABASE_URL`, and database SSL mode. The PostgreSQL
container receives only `POSTGRES_DB`, `POSTGRES_USER`, and
`POSTGRES_PASSWORD`. Privileged provisioning/migration URLs, PostgreSQL
administrator credentials, and platform-admin bootstrap secrets remain
host-side operator configuration and are not passed to either container.
Do not use `docker compose up` without `--env-file .env.local`; Compose needs
that file to resolve its service initialization and container connection URLs.

## Stop and logs

To stop the optional Compose stack without deleting PostgreSQL data, run:

```bash
npm run docker:down
```

This runs `docker compose down` and preserves the named database volume. Do
not add `-v` / `--volumes` during routine shutdown; removing the database
volume is destructive and must be an explicit data-reset decision.


To stop the local stack cleanly, stop the backend and frontend processes started by the repo script. Their logs are written to:

- `.local-dev-logs/backend.log`
- `.local-dev-logs/frontend.log`

## Copilot rule

Before every local deployment attempt, read this runbook, use repository
environment loading, and run `npm run db:diagnose` only when authorized to
check development connectivity. Never display `.env.local`; do not invent
credentials, substitute test credentials for runtime credentials, or
print/commit secrets.

Do not repeatedly start backend/frontend with random ad-hoc commands. The canonical startup path is `./scripts/start-local-dev.ps1`.
