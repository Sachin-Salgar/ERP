# Backend Configuration Reference

> Generated from `src/config/schema.ts` by `npm run docs:config`. Do not edit the generated table manually.

## Application configuration

| Variable | Type | Required | Default | Purpose |
|---|---|---:|---|---|
| `NODE_ENV` | `development` \| `test` \| `production` | No | `development` | Application runtime environment. |
| `APP_NAME` | string | No | `new-erp-final` | Application/service name used by runtime integrations and logging. |
| `HOST` | string | No | `0.0.0.0` | HTTP bind host. |
| `PORT` | number | No | `3000` | HTTP listen port. |
| `API_PREFIX` | string | No | `/api/v1` | Base prefix for REST API routes. |
| `LOG_LEVEL` | `fatal` \| `error` \| `warn` \| `info` \| `debug` \| `trace` | No | `info` | Minimum application log level. |
| `DATABASE_URL` | string | Yes | — | Primary PostgreSQL connection URL. Required. |
| `DATABASE_SSL_MODE` | `disable` \| `require` | No | `require` | PostgreSQL TLS mode used by the application connection pool. |
| `DATABASE_SSL_CA` | string | No | — | Optional PEM certificate chain for managed PostgreSQL TLS validation. |
| `DATABASE_POOL_MIN` | number | No | `1` | Minimum desired PostgreSQL pool size. |
| `DATABASE_POOL_MAX` | number | No | `25` | Maximum PostgreSQL pool size. |
| `JWT_SECRET` | string | No | `development-jwt-secret-change-me` | HS256 signing secret and temporary legacy verification secret during an explicitly enabled RS256 migration window. |
| `JWT_ISSUER` | string | No | `new-erp-final` | Issuer claim used for JWT creation and validation. |
| `JWT_SIGNING_ALGORITHM` | `HS256` \| `RS256` | No | `HS256` | JWT issuance mode. RS256 is the approved production migration target; HS256 remains the compatibility default until deployment key material is configured. |
| `JWT_RS256_KEYS_JSON` | string | No | `[]` | JSON-encoded RS256 key ring. Entries contain kid, lifecycle state, public key PEM, and private PEM only for the active signing key. Store private material in deployment secret storage. |
| `JWT_ACCEPT_LEGACY_HS256` | boolean | No | `false` | Allows already-issued HS256 tokens to verify during a bounded RS256 migration window. Do not leave enabled indefinitely. |
| `MFA_ENCRYPTION_KEY` | string | No | `development-mfa-encryption-key-change-me-32` | Secret used to encrypt persisted TOTP secrets with AES-256-GCM. The development placeholder is rejected in production. |
| `TENANT_CONTEXT_KEY` | string | No | `app.current_tenant_id` | PostgreSQL session setting used to propagate tenant context for RLS. |
| `AUTH_LOGIN_RATE_LIMIT` | number | No | `5` | Maximum login requests allowed within the configured auth rate-limit window. |
| `AUTH_REGISTER_RATE_LIMIT` | number | No | `5` | Maximum registration requests allowed within the configured auth rate-limit window. |
| `AUTH_REFRESH_RATE_LIMIT` | number | No | `10` | Maximum refresh-token requests allowed within the configured auth rate-limit window. |
| `AUTH_RATE_LIMIT_WINDOW_MS` | number | No | `60000` | Authentication rate-limit window in milliseconds. |
| `AUTH_MAX_FAILED_ATTEMPTS` | number | No | `5` | Failed login attempts allowed before account lockout. |
| `AUTH_LOCKOUT_MINUTES` | number | No | `15` | Account lockout duration in minutes. |
| `AUTH_PASSWORD_MIN_LENGTH` | number | No | `12` | Minimum accepted password length. |
| `AUTH_PASSWORD_REQUIRE_UPPERCASE` | boolean | No | `true` | Whether passwords must contain an uppercase character. |
| `AUTH_PASSWORD_REQUIRE_LOWERCASE` | boolean | No | `true` | Whether passwords must contain a lowercase character. |
| `AUTH_PASSWORD_REQUIRE_NUMBER` | boolean | No | `true` | Whether passwords must contain a number. |
| `AUTH_PASSWORD_REQUIRE_SYMBOL` | boolean | No | `true` | Whether passwords must contain a symbol. |
| `CORS_ALLOWED_ORIGINS` | string[] | No | empty string | Comma-separated exact browser origins allowed in production. Development/test also permit loopback HTTP origins. |

## Supporting environment variables

These variables are used by development, testing, or PostgreSQL tooling but are not members of `appConfigSchema`.

| Variable | Purpose |
|---|---|
| `PLATFORM_DATABASE_URL` | Dedicated `erp_platform_executor` connection required for platform execution in every runtime environment and by `db:provision` to configure the executor password. |
| `DB_PROVISIONING_DATABASE_URL` | Privileged operator connection used to establish restricted role credentials, run security bootstrap, seed the initial platform administrator, and verify state. Also required by standalone platform-administrator seed/bootstrap/recovery commands. |
| `DB_MIGRATION_DATABASE_URL` | Dedicated `erp` connection used by `db:provision`, `db:migrate`, and Drizzle database operations; never falls back to `DATABASE_URL`. |
| `TEST_DATABASE_URL` | Required integration application URL using `erp_app`. It never falls back to `DATABASE_URL`. |
| `INTEGRATION_ADMIN_DATABASE_URL` | Required administrative URL for integration setup and cluster-level test mutations; it must target the same dedicated instance/database as `TEST_DATABASE_URL`. |
| `INTEGRATION_MODE` | Required integration target mode: `local` enforces `127.0.0.1:5433/newerp_test`; `ci` requires `CI=true` and an explicitly configured CI PostgreSQL service endpoint. |
| `INTEGRATION_SERVICE_HOST`, `INTEGRATION_SERVICE_PORT`, `INTEGRATION_SERVICE_DATABASE` | Explicit CI PostgreSQL service host, port, and database; required in CI mode. |
| `INTEGRATION_EXPECTED_HOST`, `INTEGRATION_EXPECTED_PORT`, `INTEGRATION_EXPECTED_DATABASE` | Explicit integration endpoint and database identity; must match the fixed local target or configured CI service. |
| `INTEGRATION_EXPECTED_SYSTEM_IDENTIFIER` | Operator-pinned PostgreSQL cluster system identifier, verified before integration setup can mutate roles or databases. |
| `INTEGRATION_POSTGRES_DB`, `INTEGRATION_POSTGRES_USER`, `INTEGRATION_POSTGRES_PASSWORD` | Dedicated instance initialization values consumed only by `docker-compose.integration.yml`. |
| `INTEGRATION_MIGRATION_DATABASE_URL` | Required integration migration URL using the dedicated `erp` role. |
| `INTEGRATION_PLATFORM_DATABASE_URL` | Required integration platform URL using the dedicated `erp_platform_executor` role. |
| `SECURITY_ROLE_PASSWORD` | Optional integration-only application-role password; if set, it must match `TEST_DATABASE_URL`. |
| `SKIP_INTEGRATION_MIGRATIONS` | Skips migrations only when the dedicated integration database has the complete repository migration history and HR module catalog; readiness is checked before role changes, then security bootstrap and application/platform role connection checks run. |
| `INTEGRATION_APPLICATION_DATABASE_URL` | Internal URL derived by integration setup for the application pool. Do not configure manually. |
| `DATABASE_DOCKER_URL`, `PLATFORM_DATABASE_DOCKER_URL` | Runtime connection URLs for the Compose backend, using the PostgreSQL service hostname. |
| `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD` | Development PostgreSQL container initialization values consumed by `docker-compose.yml`; integration role credentials must not reuse development credentials. |

## Security notes

- ADR-0021 and `docs/06-security/06-jwt-key-management-baseline.md` select RS256 as the target asymmetric signing mode. Current deployments may remain on HS256 until stable RS256 key material is configured and validated.
- Production HS256 compatibility deployments must provide a strong `JWT_SECRET`; the development default is rejected.
- When `JWT_SIGNING_ALGORITHM=RS256`, `JWT_RS256_KEYS_JSON` must contain exactly one active signing key plus any verification-only overlap keys. Retired keys are not published in JWKS or accepted for verification.
- `JWT_ACCEPT_LEGACY_HS256=true` is only for the controlled migration window and requires a real legacy secret in production.
- `DATABASE_SSL_MODE` defaults to `require`. Local PostgreSQL development may use `disable`; managed deployments must select the mode appropriate to their provider/network boundary.
- When `DATABASE_SSL_MODE=require` and the managed provider's CA is not in the runtime trust store, provide `DATABASE_SSL_CA`; certificate validation remains enabled.
- Platform administration uses `PLATFORM_DATABASE_URL` with the separately provisioned restricted `erp_platform_executor` credential in every runtime environment. The normal application pool must never receive that credential.
- Tenant identity is not configured through an environment variable. Tenant context is derived by the application and propagated to PostgreSQL using `TENANT_CONTEXT_KEY`; do not bypass the established RLS flow.
- Keep secrets in deployment/environment secret stores. Do not commit real credentials or private signing keys to repository files.

## Local setup

Copy `.env.example` to `.env.local` and replace its placeholders. Development tools and local integration tests load this same file without overriding inherited process values; its integration database URLs and credentials must remain separate from development settings. Local integration Compose scripts also use it. CI and production do not load local environment files. Integration tests require explicit URLs for the pinned test target and never fall back to development `DATABASE_URL` or generic `PG*` variables.
