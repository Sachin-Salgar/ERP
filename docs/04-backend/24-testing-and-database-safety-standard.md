# Testing and Database Safety Standard

**Status:** Current

**Scope:** Backend unit tests, PostgreSQL integration tests, Browser E2E tests, and their local/CI database targets.

This standard defines mandatory test execution, authoring, database-target, cleanup, and reporting practices. It records current implementation behavior where stated; source code remains evidence of implementation, while this document governs safe test use. It supplements the [Testing Strategy](./19-testing-strategy.md) and [Configuration Management](./18-configuration-management.md).

## 1. Testing architecture

| Test category       | Responsibility                                                                                                         | Database target                                                                                                      | Repository command / configuration                                                                                                                                                                 |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Backend unit        | Test isolated backend behavior; external dependencies are mocked or substituted as appropriate.                        | No PostgreSQL target is required.                                                                                    | `pnpm run test:unit`; `vitest.unit.config.ts` includes `tests/unit/**/*.test.ts`.                                                                                                                  |
| Backend integration | Verify the backend against PostgreSQL, including migrations, RLS, authorization, roles, transactions, and persistence. | Local: the dedicated integration PostgreSQL service, not development PostgreSQL. CI: a job-local PostgreSQL service. | `pnpm run test:integration`; `vitest.integration.config.ts` includes `tests/integration/**/*.test.ts`, loads `tests/integration/setup.ts`, and serializes files with `fileParallelism: false`.     |
| Browser E2E         | Verify complete browser-to-API workflows.                                                                              | Backend CI runs Browser E2E against its own PostgreSQL service, separate from the backend integration job.           | The backend workflow uses `flutter drive` with `test_driver/integration_test.dart` and individual files under `frontend/integration_test/`. There is no root package-script alias for Browser E2E. |
| Frontend tests      | Verify Flutter client behavior, analysis, and web build.                                                               | No PostgreSQL service is configured for Frontend CI.                                                                 | `flutter test` and the other Flutter checks in `frontend-ci.yml`.                                                                                                                                  |

`pnpm run test` runs unit tests and then the complete integration suite. It is not a unit-only command. The root `vitest.config.ts` defaults ad-hoc Vitest invocations to unit tests; database-backed tests require the explicit integration configuration.

The backend quality scripts are `pnpm run lint`, `pnpm run typecheck`, `pnpm run format:check`, and `pnpm run build`. The Browser E2E command shape used by Backend CI is:

```text
flutter drive --driver=test_driver/integration_test.dart --target=integration_test/<test>.dart -d web-server --browser-name=chrome --driver-port=4444 --web-port=<port> --dart-define=API_BASE_URL=http://localhost:3000
```

Use the exact targets and ports in [`backend-ci.yml`](../../.github/workflows/backend-ci.yml); the template above is not a standalone local E2E setup.

### Local database isolation

- Development PostgreSQL is the `postgres` service in [`docker-compose.yml`](../../docker-compose.yml), bound to loopback port `5432`, with database default `newerp` and named volume `newerp_postgres_data`.
- Integration PostgreSQL is the separate `integration-postgres` service in [`docker-compose.integration.yml`](../../docker-compose.integration.yml), bound to loopback port `5433`, with a separately configured database (the validated local target is `newerp_test`) and named volume `newerp_integration_postgres_data`.
- The host ports, database names, and volumes distinguish the intended local instances. They are not, by themselves, proof of cluster identity.
- The integration target resolver rejects the development endpoint and rejects development credentials reused for local integration.

### GitHub Actions isolation

The workflows define PostgreSQL services on the workflow runner, not connections to a developer's local instance:

- Backend CI has separate PostgreSQL 18 services for integration tests and Browser E2E. The integration service uses the CI-configured `newerp_test` target; the E2E job provisions its own isolated target.
- Backend Release and Dependency Security Refresh also define their own PostgreSQL 18 services for integration validation. Backend Release uses its separately named release test database.
- Frontend CI runs Flutter tests, analysis, and the web build without a PostgreSQL service.
- CI uses workflow-provided or per-run generated configuration; it does not load a developer's `.env.local`. CI and local credentials/targets are not interchangeable.
- Database-backed CI jobs read the system identifier from their own PostgreSQL service and provide it to integration-target validation; the expected identifier is not copied from a developer's local configuration.

See the actual workflow files for job boundaries and command details: [`backend-ci.yml`](../../.github/workflows/backend-ci.yml), [`backend-release.yml`](../../.github/workflows/backend-release.yml), [`dependency-security-refresh.yml`](../../.github/workflows/dependency-security-refresh.yml), and [`frontend-ci.yml`](../../.github/workflows/frontend-ci.yml). CI success proves only the checks actually executed in that run; it does not prove a developer's local database or configuration is healthy.

## 2. Environment configuration

### Local configuration policy

1. The single permitted local application/test environment file is the uncommitted `.env.local` at the repository root.
2. [`.env.example`](../../.env.example) is a tracked template, not a source of valid credentials. Copy no populated values into reports, logs, commits, or other files. Replace placeholders with developer-provided values and validate each value for its intended role and target.
3. Do not create additional local environment files such as `.env`, `.env.runtime`, or per-test variants. Do not print, copy, commit, or share secrets, complete connection strings, or environment-variable values.
4. Process environment values take precedence over file values. A variable's presence does not prove that it is current, valid, uses the intended role, or targets the intended database.
5. Local integration configuration uses separately named integration variables. Do not substitute `DATABASE_URL`, generic `PG*` variables, or development credentials for integration settings.

Relevant variable _names_ include:

- Development/runtime and provisioning: `DATABASE_URL`, `PLATFORM_DATABASE_URL`, `DB_PROVISIONING_DATABASE_URL`, `DB_MIGRATION_DATABASE_URL`, and `DATABASE_SSL_MODE`.
- Integration target and connections: `INTEGRATION_MODE`, `INTEGRATION_EXPECTED_HOST`, `INTEGRATION_EXPECTED_PORT`, `INTEGRATION_EXPECTED_DATABASE`, `INTEGRATION_EXPECTED_SYSTEM_IDENTIFIER`, `TEST_DATABASE_URL`, `INTEGRATION_ADMIN_DATABASE_URL`, `INTEGRATION_MIGRATION_DATABASE_URL`, and `INTEGRATION_PLATFORM_DATABASE_URL`.
- Local integration service initialization: `INTEGRATION_POSTGRES_DB`, `INTEGRATION_POSTGRES_USER`, and `INTEGRATION_POSTGRES_PASSWORD`.
- CI service matching: `INTEGRATION_SERVICE_HOST`, `INTEGRATION_SERVICE_PORT`, and `INTEGRATION_SERVICE_DATABASE`.

The exact required settings are determined by the loaders and validators, not by this list alone. Do not include their values in documentation or diagnostics shared outside the trusted local environment.

### Loading and validation behavior

[`loadLocalEnvironment`](../../src/config/environment.ts) skips local-file loading when `CI=true` or `NODE_ENV=production`; otherwise inherited process values win over file values. Integration scope considers only `.env.local`. Development scope prefers `.env.local` but currently falls back to `.env` if `.env.local` is absent; this conflicts with the single-file policy and is recorded under [Known gaps / follow-up actions](#known-gaps--follow-up-actions).

Application configuration is parsed by the Zod schema in [`src/config/schema.ts`](../../src/config/schema.ts). It validates required configuration fields and constraints, but successful parsing does not prove that PostgreSQL is reachable or that its credentials authenticate. Integration URL and target checks are performed separately by [`integration-target.ts`](../../tests/helpers/integration-target.ts).

[`npm run db:diagnose`](../../scripts/diagnose-database.ts) probes the configured application `DATABASE_URL`; it is not an integration-target validator and does not verify the PostgreSQL system identifier. Its output includes connection metadata and SSL mode. Review and sanitize output before sharing; never dump environment variables or full URLs.

## 3. Integration target verification

Each integration test file loads [`tests/integration/setup.ts`](../../tests/integration/setup.ts); its shared `beforeAll` performs this sequence before that file's tests run:

1. Load integration-scope local configuration and call `resolveIntegrationTarget()`.
2. Require an explicit `INTEGRATION_MODE` of `local` or `ci`. Local mode is rejected when `CI=true`; CI mode requires `CI=true`. Generic `PG*` configuration is rejected.
3. Require explicit expected host, port, database, and nonzero numeric expected PostgreSQL system identifier. Each configured integration URL must be a PostgreSQL TCP URL with explicit host, port, database, username, and password and no connection options.
4. In local mode, require the dedicated loopback integration target (`127.0.0.1:5433/newerp_test`). In CI mode, require the expected target to match the explicitly configured CI service host, port, and database.
5. Validate the dedicated application (`erp_app`), administrative, migration (`erp`), and platform executor (`erp_platform_executor`) URLs against that target. The administrative URL must not use the application role; the four integration passwords must be distinct. Local integration credentials must also be separate from configured development database credentials.
6. Connect using `connectVerifiedIntegrationAdmin()`. On that same administrative client, query the current database, role, PostgreSQL version, server address/port, and `pg_control_system()` system identifier. Require the expected database and administrative role, PostgreSQL 18, a TCP server address/port, and the configured system identifier.
7. Use the verified administrative client for integration setup operations. In local mode, verify that the configured migration, application, and platform roles already authenticate against the verified target; do not provision roles or change their credentials. In CI mode, the isolated job may establish its ephemeral integration roles to match its generated URLs. Apply migrations and bootstrap security in either mode. Runtime application and platform roles are then checked through separate connections for database, role, server address, and port against the verified administrative identity.

The test pool factories in [`tests/integration/database.ts`](../../tests/integration/database.ts) use only URLs initialized from the resolved target. However, the system identifier is not re-queried on every application/platform pool connection; see the known-gap entry below. Do not claim that every connection is individually system-identifier-verified.

If target parsing, connection, or identity verification fails, setup aborts before that file's role/migration/bootstrap sequence. Do not switch to a different database, socket, container, or credential to get a green result.

### Why superficial connection checks are insufficient

- A local `psql` connection that omits an explicit TCP host may use a Unix-domain socket and a different PostgreSQL authentication rule. Socket success does not prove TCP password authentication works.
- A healthy container or successful `pg_isready` health check proves the server is responding; it does not prove the application's configured username/password or URL authenticates.
- Database names and ports can be reused by different clusters. The PostgreSQL system identifier is an additional cluster identity check; it must match the explicitly configured target.
- Stale process environment values can override `.env.local`. Do not assume the file is the active source merely because it contains the expected variable name.

## 4. Destructive cleanup safety

[`tests/helpers/integration-cleanup.ts`](../../tests/helpers/integration-cleanup.ts) provides `withVerifiedIntegrationAdminCleanup()` for destructive integration-test cleanup. It resolves the configured integration target, connects as the configured integration administrator, verifies the expected system identifier on that same client, and invokes the cleanup callback only after verification. The callback receives the verified client and target; the client is closed in `finally`. Connection and identity failures abort cleanup with sanitized errors.

The helper also provides:

- `assertDisposableIntegrationDatabaseName()` and `assertDisposableIntegrationRoleName()` to reject protected development/integration database names and shared PostgreSQL roles.
- `quotePostgresIdentifier()` to reject empty or NUL-containing identifiers and escape embedded double quotes.

These are explicit call-site safeguards, not automatic ownership tracking. The wrapper does not parse or constrain arbitrary SQL in the callback, and it does not prove that the test created a named resource. Callers must record resource ownership, invoke the protected-name checks before database/role drops, bind data values as SQL parameters, and quote dynamic identifiers with the helper. Unit tests in [`integration-cleanup.test.ts`](../../tests/unit/integration-cleanup.test.ts) exercise identity-before-cleanup, fail-closed behavior, identifier quoting, and protected names.

### Teardown and partial setup

Vitest teardown hooks can run when setup or a test has failed. An `afterAll`/`finally` invocation does not prove that setup completed, a resource was created, or that the current test owns it. Every cleanup operation must be conditional on a setup-completion/ownership flag set only after successful creation. Close opened clients and pools independently in `finally`, but do not use teardown invocation itself as authorization to delete database resources.

If a create operation fails with an ambiguous result (for example, the connection is lost before its outcome is known), do not assume the object is absent and do not guess at cleanup. Stop destructive cleanup, preserve sanitized evidence, and have the database owner verify the target and object state before deciding what to do.

Examples from the current suite include temporary database/role cleanup in [`migration-role-fidelity.test.ts`](../../tests/integration/migration-role-fidelity.test.ts), [`postgres-role-security.test.ts`](../../tests/integration/postgres-role-security.test.ts), and [`zero-state-platform-acceptance.test.ts`](../../tests/integration/zero-state-platform-acceptance.test.ts); guarded table cleanup in [`tenant-rls.test.ts`](../../tests/integration/tenant-rls.test.ts); guarded tenant-fixture cleanup in [`platform-tenant-delete-lifecycle.test.ts`](../../tests/integration/platform-tenant-delete-lifecycle.test.ts); and temporary trigger/function cleanup in [`hr-ess-authorization.test.ts`](../../tests/integration/hr-ess-authorization.test.ts).

Safe pattern:

```ts
if (fixtureDatabaseCreated) {
  await withVerifiedIntegrationAdminCleanup(async (admin, target) => {
    assertDisposableIntegrationDatabaseName(fixtureDatabaseName, target);
    await admin.query(`DROP DATABASE ${quotePostgresIdentifier(fixtureDatabaseName)}`);
    fixtureDatabaseCreated = false;
  });
}
```

Unsafe pattern: issuing an unconditional `DROP`, `TRUNCATE`, broad `DELETE`, or role/database cleanup directly from `afterAll` or `finally`, without verifying the integration target, system identifier, protected name, and current-test ownership.

## 5. Integration test authoring rules

Every database-backed integration test must follow these rules:

1. Obtain every integration connection from the canonical integration target/URL validation path. Do not create a connection from an unvalidated environment URL.
2. Never hardcode a development database connection or fall back from `TEST_DATABASE_URL` to `DATABASE_URL`.
3. Never bypass expected-target or PostgreSQL system-identifier verification. Use the canonical admin and cleanup helpers.
4. Never perform destructive cleanup outside `withVerifiedIntegrationAdminCleanup()`.
5. Clean only resources successfully created and owned by the current test; keep explicit ownership flags or sets.
6. Guard cleanup that depends on successful setup. Set guards only after the corresponding operation succeeds.
7. Never delete shared application data, protected databases, or shared PostgreSQL roles.
8. Never weaken RLS, authorization, security assertions, or test coverage to make tests pass.
9. Never skip or silently disable a failing test to obtain a green result.
10. Keep fixtures isolated and repeatable. Prefer test-unique identifiers and parameterized data values; do not rely on shared mutable fixture state.
11. Make partial failures fail closed. Ambiguous resource state requires owner review, not speculative cleanup.
12. Preserve the application, administrator, migration, and platform credential boundaries. Never pass an administrative pool to the application runtime or substitute the tenant application role for the platform executor.

Current authorization-proof fixtures use unique tenant/branch/user data and separate fixture, application, and platform connections; see [`authorization-proof-fixtures.ts`](../../tests/integration/authorization-proof-fixtures.ts) and [`database.ts`](../../tests/integration/database.ts). Parameterized row-level deletes used to revoke fixture access or alter a fixture-owned HR record during an authorization/business scenario, such as [`hr-domain-lifecycle.test.ts`](../../tests/integration/hr-domain-lifecycle.test.ts), are test behavior, not blanket teardown permission. The repository also contains application-level deletes in [`hr-service.ts`](../../src/application/services/hr-service.ts) and [`postgres-customer-repository.ts`](../../src/infrastructure/database/repositories/postgres-customer-repository.ts), migration data changes in [`0014_remove_legacy_workflow_permissions.sql`](../../src/infrastructure/database/migrations/0014_remove_legacy_workflow_permissions.sql), and seed cleanup in [`seed-custom-tenant.ts`](../../scripts/seed-custom-tenant.ts); these are not substitutes for integration-test cleanup safeguards.

## 6. Safe test execution procedure

For any test task:

1. Inspect `git status --short --branch`; preserve staged, unstaged, and untracked work.
2. Read this standard, the existing [Testing Strategy](./19-testing-strategy.md), relevant repository test instructions, and the roadmap before testing.
3. Inspect the target test's connections, fixture ownership, `beforeAll`/`afterAll`, `beforeEach`/`afterEach`, and `finally` paths before execution.
4. Confirm that the intended target is the dedicated integration service, not development PostgreSQL. Do not print environment values while checking configuration.
5. Confirm that the configured cluster identity is the expected system identifier. The shared integration setup performs this check before role setup, migrations, bootstrap, or test bodies.
6. Local database-backed integration tests require explicit user authorization. When authorized, diagnose failures one file at a time with the repository's integration config, for example: `pnpm exec vitest run --config vitest.integration.config.ts tests/integration/<file>.test.ts`. The integration config still runs the shared setup file.
7. Investigate setup failures as well as test-body failures. Use sanitized errors and logs; do not print `.env.local`, environment values, passwords, full connection strings, or raw credential-bearing exceptions.
8. Fix the underlying code, test, or configuration defect within the established safety boundary. Do not bypass identity checks, redirect to development PostgreSQL, or weaken assertions.
9. Run focused unit tests and relevant typecheck/lint/format checks for changes that do not require database operations.
10. Within the scope of the explicit authorization, rerun the affected integration file and confirm the actual result before diagnosing another file.
11. Proceed to the next integration file only after the previous file passes and the same isolated target remains verified.
12. Run the complete required suite only when the explicit authorization covers it, through the approved CI job or authorized local test harness, then review the result for failures and skips.
13. Recheck Git status and preserve unrelated modifications.

### AI-agent test authorization and operation boundaries

- **Permitted with explicit user authorization:** AI agents may execute local database-backed integration tests through the established integration test configuration and harness. Authorization must explicitly cover local database-backed testing; a request to implement HR functionality does not imply it.
- **Required harness safeguards:** use the canonical target resolver, shared setup, system-identity verification, and cleanup/ownership helpers. The harness must reject a mismatched or uncertain target before setup proceeds. Do not replace its target, skip migrations/security bootstrap, or manually imitate harness operations.
- **Requires separate user approval:** any database operation outside the established test harness requires explicit user approval before proceeding. This includes direct SQL, manual cleanup, standalone migrations/seeds, and other ad-hoc database commands. Approval to run tests does not authorize these operations.
- **Requires explicit database-owner direction:** agents must never independently provision, reset, recreate, or delete developer-owned databases or modify/delete shared PostgreSQL roles or their credentials. These infrastructure operations must be directed and performed by the responsible database owner/operator, not improvised as a test workaround. The test harness's test-owned fixtures do not authorize actions against shared development resources.
- **Autonomous defect correction:** agents may diagnose and correct ordinary application, test, fixture, and setup defects from source and sanitized output. Do not weaken assertions, skip tests, bypass security, or change expected behavior merely to obtain a pass.

Stop immediately when database identity is uncertain, development targeting is possible, or database state becomes uncertain. Also request human/database-owner direction when an unexpected destructive operation appears, credentials or shared role state may need changing, or a proposed change affects database architecture or security boundaries. Do not stop merely because an ordinary test failure is safely diagnosable from source and sanitized output.

## 7. Troubleshooting lessons

### Confirmed repository behavior

- The integration resolver requires explicit TCP target configuration and checks the expected PostgreSQL system identifier before suite setup proceeds.
- Development and integration Compose services use different loopback ports and named volumes; CI defines separate PostgreSQL services for integration and Browser E2E.
- Application and platform runtime roles are checked separately from the administrative connection.
- Cleanup revalidates the integration system identifier on the same connection used for its protected cleanup callback.
- Process environment values override `.env.local`; a stale process value can therefore be active even when the file looks correct.
- Test setup can fail before the test body because target validation, role setup, migrations, bootstrap, or runtime-role verification occurs in shared setup.

### Preventative guidance (not claims of specific incidents)

- Container health is not proof of application authentication.
- Unix-socket authentication is not proof of TCP authentication.
- A database name and port are not sufficient cluster identity.
- Vitest teardown may execute after setup/test failures; cleanup needs its own identity and ownership guards.
- A failure before a test body does not by itself establish that the test body is defective.
- CI database configuration must remain independent of developer-local configuration.
- Prefer sanitized diagnostics; do not expose environment variables, credentials, or full URLs when troubleshooting.

These are operational lessons, not assertions that each condition caused a recorded project incident. Attribute an incident only when a separate repository record establishes it.

## 8. Validation and completion reporting

For every testing task, report:

- Exact tests/commands actually executed, with passed, failed, and skipped counts where available.
- Whether each result came from a local run or CI.
- The database target category and non-secret identity (for example, local integration service or CI job service); never report credentials or full URLs.
- Whether integration target and system-identifier verification passed, failed, or was not run.
- Relevant typecheck, lint, formatting, and build results.
- Tests/checks not executed and why; never claim an unexecuted check is green.
- Remaining worktree modifications and whether unrelated changes were preserved.
- Whether a commit or push was performed.

## Known gaps / follow-up actions

These are implementation/documentation gaps, not permission to bypass the standard. Their remediation requires separate review and implementation changes; the entries below describe the audited source and are not claims of remediation.

1. **Development `.env` fallback:** `loadLocalEnvironment('development')` falls back to `.env` when `.env.local` is absent. This conflicts with the single-local-file policy and with current configuration/roadmap wording that describes `.env.local` as the single file. Follow up by aligning implementation and documentation under the repository's configuration change process.
2. **Compose `.env.runtime` reference:** the backend service in `docker-compose.yml` declares `.env.runtime` as a service `env_file`; Backend CI creates an empty file for Compose configuration validation. No local generation path was established in this audit. This conflicts with the one-file local policy; do not create or populate a second file as a workaround. Resolve the configuration contract before using that backend Compose service.
3. **Per-connection cluster identity:** shared setup verifies the system identifier on its administrative client and checks runtime role database/role/server address/port on separate clients. Ordinary integration pools and some direct clients created from target-derived URLs do not query the system identifier on every connection; for example, temporary-database setup in `migration-role-fidelity.test.ts` relies on the shared setup's earlier verification. Cleanup via `withVerifiedIntegrationAdminCleanup()` does recheck identity on the same connection it uses. Do not describe all integration connections or operations as individually system-identifier-verified. A code-level follow-up would be needed to strengthen that guarantee.
4. **Cleanup ownership is caller-enforced:** the cleanup wrapper verifies target and cluster identity, but it does not track object ownership or enforce the callback's SQL. Callers must use ownership flags/sets and protected-name checks. A future API-level enforcement change would be implementation work, outside this documentation task.
5. **No standalone read-only integration-target preflight command was found:** target and cluster validation run as the first part of integration setup, which then proceeds to role setup/migrations/bootstrap. `db:diagnose` is not a substitute. A separate non-mutating preflight would require a separately reviewed implementation change.
