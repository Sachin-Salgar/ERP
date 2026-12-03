import { writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

import { z } from 'zod';

import { appConfigSchema } from '../src/config/schema.js';

const OUTPUT_PATH = resolve(process.cwd(), 'docs/04-backend/configuration-reference.md');

const descriptions: Record<string, string> = {
  NODE_ENV: 'Application runtime environment.',
  APP_NAME: 'Application/service name used by runtime integrations and logging.',
  HOST: 'HTTP bind host.',
  PORT: 'HTTP listen port.',
  API_PREFIX: 'Base prefix for REST API routes.',
  LOG_LEVEL: 'Minimum application log level.',
  DATABASE_URL: 'Primary PostgreSQL connection URL. Required.',
  DATABASE_SSL_MODE: 'PostgreSQL TLS mode used by the application connection pool.',
  DATABASE_SSL_CA: 'Optional PEM certificate chain for managed PostgreSQL TLS validation.',
  DATABASE_POOL_MIN: 'Minimum desired PostgreSQL pool size.',
  DATABASE_POOL_MAX: 'Maximum PostgreSQL pool size.',
  JWT_SECRET:
    'HS256 signing secret and temporary legacy verification secret during an explicitly enabled RS256 migration window.',
  JWT_ISSUER: 'Issuer claim used for JWT creation and validation.',
  JWT_SIGNING_ALGORITHM:
    'JWT issuance mode. RS256 is the approved production migration target; HS256 remains the compatibility default until deployment key material is configured.',
  JWT_RS256_KEYS_JSON:
    'JSON-encoded RS256 key ring. Entries contain kid, lifecycle state, public key PEM, and private PEM only for the active signing key. Store private material in deployment secret storage.',
  JWT_ACCEPT_LEGACY_HS256:
    'Allows already-issued HS256 tokens to verify during a bounded RS256 migration window. Do not leave enabled indefinitely.',
  MFA_ENCRYPTION_KEY:
    'Secret used to encrypt persisted TOTP secrets with AES-256-GCM. The development placeholder is rejected in production.',
  TENANT_CONTEXT_KEY: 'PostgreSQL session setting used to propagate tenant context for RLS.',
  AUTH_LOGIN_RATE_LIMIT: 'Maximum login requests allowed within the configured auth rate-limit window.',
  AUTH_REGISTER_RATE_LIMIT: 'Maximum registration requests allowed within the configured auth rate-limit window.',
  AUTH_REFRESH_RATE_LIMIT: 'Maximum refresh-token requests allowed within the configured auth rate-limit window.',
  AUTH_RATE_LIMIT_WINDOW_MS: 'Authentication rate-limit window in milliseconds.',
  AUTH_MAX_FAILED_ATTEMPTS: 'Failed login attempts allowed before account lockout.',
  AUTH_LOCKOUT_MINUTES: 'Account lockout duration in minutes.',
  AUTH_PASSWORD_MIN_LENGTH: 'Minimum accepted password length.',
  AUTH_PASSWORD_REQUIRE_UPPERCASE: 'Whether passwords must contain an uppercase character.',
  AUTH_PASSWORD_REQUIRE_LOWERCASE: 'Whether passwords must contain a lowercase character.',
  AUTH_PASSWORD_REQUIRE_NUMBER: 'Whether passwords must contain a number.',
  AUTH_PASSWORD_REQUIRE_SYMBOL: 'Whether passwords must contain a symbol.',
  CORS_ALLOWED_ORIGINS:
    'Comma-separated exact browser origins allowed in production. Development/test also permit loopback HTTP origins.',
};

function getDefaultValue(schema: z.ZodType, name: string): unknown {
  if (name === 'CORS_ALLOWED_ORIGINS') return '';

  const parsed = schema.safeParse(undefined);
  return parsed.success ? parsed.data : undefined;
}

function toJsonSchema(schema: z.ZodType): Record<string, unknown> {
  return z.toJSONSchema(schema, {
    io: 'output',
    unrepresentable: 'any',
  }) as Record<string, unknown>;
}

function typeName(schema: z.ZodType, name: string): string {
  if (name === 'DATABASE_SSL_CA') return 'string';

  const jsonSchema = toJsonSchema(schema);
  const enumValues = jsonSchema.enum;

  if (Array.isArray(enumValues)) {
    return enumValues.map((value) => '`' + String(value) + '`').join(' | ');
  }

  if (jsonSchema.type === 'array') {
    const items = jsonSchema.items;
    if (items && typeof items === 'object') {
      const itemType = (items as Record<string, unknown>).type;
      return `${typeof itemType === 'string' ? itemType : 'unknown'}[]`;
    }
    return 'unknown[]';
  }

  if (jsonSchema.type === 'integer') return 'number';
  if (typeof jsonSchema.type === 'string') return jsonSchema.type;
  if (Array.isArray(jsonSchema.type)) return jsonSchema.type.join(' | ');
  return 'unknown';
}

function formatDefault(value: unknown): string {
  if (value === undefined) return '—';
  if (Array.isArray(value)) return value.length === 0 ? '`[]`' : `\`${JSON.stringify(value)}\``;
  if (typeof value === 'string') return value.length === 0 ? 'empty string' : `\`${value}\``;
  return `\`${String(value)}\``;
}

function escapeCell(value: string): string {
  return value.replaceAll('|', '\\|').replaceAll('\n', ' ');
}

function buildDocument(): string {
  const rows = Object.entries(appConfigSchema.shape).map(([name, schema]) => {
    const defaultValue = getDefaultValue(schema, name);
    const required = schema.safeParse(undefined).success ? 'No' : 'Yes';

    return `| \`${name}\` | ${escapeCell(typeName(schema, name))} | ${required} | ${escapeCell(formatDefault(defaultValue))} | ${escapeCell(descriptions[name] ?? '')} |`;
  });

  return `# Backend Configuration Reference

> Generated from \`src/config/schema.ts\` by \`npm run docs:config\`. Do not edit the generated table manually.

## Application configuration

| Variable | Type | Required | Default | Purpose |
|---|---|---:|---|---|
${rows.join('\n')}

## Supporting environment variables

These variables are used by development, testing, or PostgreSQL tooling but are not members of \`appConfigSchema\`.

| Variable | Purpose |
|---|---|
| \`PLATFORM_DATABASE_URL\` | Dedicated \`erp_platform_executor\` connection required for platform execution in every runtime environment and by \`db:provision\` to configure the executor password. |
| \`DB_PROVISIONING_DATABASE_URL\` | Privileged operator connection used to establish restricted role credentials, run security bootstrap, seed the initial platform administrator, and verify state. Also required by standalone platform-administrator seed/bootstrap/recovery commands. |
| \`DB_MIGRATION_DATABASE_URL\` | Dedicated \`erp\` connection used by \`db:provision\`, \`db:migrate\`, and Drizzle database operations; never falls back to \`DATABASE_URL\`. |
| \`TEST_DATABASE_URL\` | Required integration application URL using \`erp_app\`. It never falls back to \`DATABASE_URL\`. |
| \`INTEGRATION_ADMIN_DATABASE_URL\` | Required administrative URL for integration setup and cluster-level test mutations; it must target the same dedicated instance/database as \`TEST_DATABASE_URL\`. |
| \`INTEGRATION_MODE\` | Required integration target mode: \`local\` enforces \`127.0.0.1:5433/newerp_test\`; \`ci\` requires \`CI=true\` and an explicitly configured CI PostgreSQL service endpoint. |
| \`INTEGRATION_SERVICE_HOST\`, \`INTEGRATION_SERVICE_PORT\`, \`INTEGRATION_SERVICE_DATABASE\` | Explicit CI PostgreSQL service host, port, and database; required in CI mode. |
| \`INTEGRATION_EXPECTED_HOST\`, \`INTEGRATION_EXPECTED_PORT\`, \`INTEGRATION_EXPECTED_DATABASE\` | Explicit integration endpoint and database identity; must match the fixed local target or configured CI service. |
| \`INTEGRATION_EXPECTED_SYSTEM_IDENTIFIER\` | Operator-pinned PostgreSQL cluster system identifier, verified before integration setup can mutate roles or databases. |
| \`INTEGRATION_POSTGRES_DB\`, \`INTEGRATION_POSTGRES_USER\`, \`INTEGRATION_POSTGRES_PASSWORD\` | Dedicated instance initialization values consumed only by \`docker-compose.integration.yml\`. |
| \`INTEGRATION_MIGRATION_DATABASE_URL\` | Required integration migration URL using the dedicated \`erp\` role. |
| \`INTEGRATION_PLATFORM_DATABASE_URL\` | Required integration platform URL using the dedicated \`erp_platform_executor\` role. |
| \`SECURITY_ROLE_PASSWORD\` | Optional integration-only application-role password; if set, it must match \`TEST_DATABASE_URL\`. |
| \`SKIP_INTEGRATION_MIGRATIONS\` | Skips migrations only when the dedicated integration database has the complete repository migration history and HR module catalog; readiness is checked before role changes, then security bootstrap and application/platform role connection checks run. |
| \`INTEGRATION_APPLICATION_DATABASE_URL\` | Internal URL derived by integration setup for the application pool. Do not configure manually. |
| \`DATABASE_DOCKER_URL\`, \`PLATFORM_DATABASE_DOCKER_URL\` | Runtime connection URLs for the Compose backend, using the PostgreSQL service hostname. |
| \`POSTGRES_DB\`, \`POSTGRES_USER\`, \`POSTGRES_PASSWORD\` | Development PostgreSQL container initialization values consumed by \`docker-compose.yml\`; integration role credentials must not reuse development credentials. |

## Security notes

- ADR-0021 and \`docs/06-security/06-jwt-key-management-baseline.md\` select RS256 as the target asymmetric signing mode. Current deployments may remain on HS256 until stable RS256 key material is configured and validated.
- Production HS256 compatibility deployments must provide a strong \`JWT_SECRET\`; the development default is rejected.
- When \`JWT_SIGNING_ALGORITHM=RS256\`, \`JWT_RS256_KEYS_JSON\` must contain exactly one active signing key plus any verification-only overlap keys. Retired keys are not published in JWKS or accepted for verification.
- \`JWT_ACCEPT_LEGACY_HS256=true\` is only for the controlled migration window and requires a real legacy secret in production.
- \`DATABASE_SSL_MODE\` defaults to \`require\`. Local PostgreSQL development may use \`disable\`; managed deployments must select the mode appropriate to their provider/network boundary.
- When \`DATABASE_SSL_MODE=require\` and the managed provider's CA is not in the runtime trust store, provide \`DATABASE_SSL_CA\`; certificate validation remains enabled.
- Platform administration uses \`PLATFORM_DATABASE_URL\` with the separately provisioned restricted \`erp_platform_executor\` credential in every runtime environment. The normal application pool must never receive that credential.
- Tenant identity is not configured through an environment variable. Tenant context is derived by the application and propagated to PostgreSQL using \`TENANT_CONTEXT_KEY\`; do not bypass the established RLS flow.
- Keep secrets in deployment/environment secret stores. Do not commit real credentials or private signing keys to repository files.

## Local setup

Copy \`.env.example\` to \`.env.local\` and replace its placeholders. Development tools and local integration tests load this same file without overriding inherited process values; its integration database URLs and credentials must remain separate from development settings. Local integration Compose scripts also use it. CI and production do not load local environment files. Integration tests require explicit URLs for the pinned test target and never fall back to development \`DATABASE_URL\` or generic \`PG*\` variables.
`;
}

await writeFile(OUTPUT_PATH, buildDocument(), 'utf8');
console.log(`Wrote ${OUTPUT_PATH}`);
