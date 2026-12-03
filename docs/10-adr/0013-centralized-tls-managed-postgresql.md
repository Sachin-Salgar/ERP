# ADR-0013: Centralized PostgreSQL Connection Policy for Managed Endpoints

**Date**: 2026-09-03  
**Status**: Approved  
**Approval Date**: 2026-09-03  
**Approved By**: Project Owner  
**Scope**: Centralized PostgreSQL connection configuration, endpoint selection, and transport security for application runtime and operational tooling

## Approved Baseline Amendment — 2026-12-03

The original approval identified PostgreSQL 17 in its local-development
implementation note. This approved amendment establishes PostgreSQL 18 as the
single tested major-version baseline for project-controlled development,
integration/browser testing, and CI environments. No broader major-version
range is supported by this decision. The amendment changes the version
baseline only; it does not select a managed provider or change the centralized
endpoint and TLS policy below.

## Context

The ERP connects to PostgreSQL in local development, automated test environments, and managed or otherwise non-local deployments. These environments require consistent connection behavior without embedding deployment-specific credentials or provider assumptions in application code.

The application runtime and the controlled operational seed tooling must use one connection-configuration policy so that managed PostgreSQL requirements are not implemented independently in each consumer.

Managed PostgreSQL providers may expose separate private and external
endpoints, with provider-specific transport requirements. Endpoint selection
is therefore an environment and deployment concern, not an application-code
concern.

## Decision

PostgreSQL connection creation remains centralized in `src/infrastructure/database/connection.ts`. Application code must not create ad-hoc connection policies or detect provider hostnames.

The configured `DATABASE_URL` determines the endpoint consumed by the application without requiring the application to distinguish Internal from External URLs:

* Project-controlled local development and automated test environments use PostgreSQL 18, hosted on the developer machine or an equivalent local test service. Local connections may use `disable` because they remain on the local development boundary.
* Future managed deployments select their provider endpoint and TLS mode through environment configuration. The application must not require a specific provider or endpoint class.
* Project-managed PostgreSQL deployments use the PostgreSQL 18 baseline. Provider and endpoint selection remain deployment concerns.
* The configured environment selects the connection behavior; the application does not infer it from a hostname or provider.

For any connection where TLS is configured, certificate validation remains mandatory with `rejectUnauthorized: true`. Certificate verification must never be disabled for a TLS connection. The centralized factory applies the configured transport policy without inferring policy from a hostname.

The current repository security requirement for TLS on all database connections is refined by this decision to distinguish the connection/security boundary and the provider-documented endpoint model rather than treating every non-loopback hostname identically. This refinement does not authorize disabling certificate validation where TLS is used.

The application runtime and operational seed tooling use the same centralized connection configuration. Database credentials, URLs, certificates, and other secrets remain environment-provided and must never be hard-coded or emitted to logs.

This decision changes connection configuration only. It does not alter database schemas, migrations, or RLS policies.

## Rationale

- Centralization prevents application and operational tooling from drifting into incompatible connection behavior.
- Environment-specific endpoint selection keeps provider and network-boundary knowledge out of application code.
- TLS and certificate validation protect connections where TLS is used and prevent silently accepting an untrusted database endpoint.
- Environment-provided configuration preserves deployment portability and secret-management boundaries.
- A managed service can use its provider-recommended private-network endpoint without requiring a provider-specific hostname branch in application code.

## Alternatives Considered

1. **Configure TLS independently in each consumer** — rejected because duplicated connection policy can diverge.
2. **Disable certificate validation for TLS connections** — rejected because it weakens endpoint authentication.
3. **Treat every non-loopback hostname as requiring identical transport settings** — rejected because endpoint security characteristics depend on the deployment and network boundary.
4. **Detect provider hostnames in application code** — rejected because endpoint selection and provider configuration belong in deployment configuration.
5. **Infer endpoint behavior from provider hostnames** — rejected because endpoint selection and transport policy belong in deployment configuration.

## Consequences

### Positive

- Connections that use TLS consistently use certificate validation.
- Runtime and seed tooling share one connection policy.
- Endpoint selection and provider changes do not require source-code credential changes.

### Negative

- A TLS-enabled endpoint must provide a certificate chain trusted by the runtime or an approved environment-provided CA configuration.
- A misconfigured TLS-enabled endpoint fails connection validation rather than silently downgrading transport.
- Local development and future managed deployments intentionally select their own endpoint and transport settings.

## Implementation Notes

- Keep PostgreSQL pool construction in the centralized database connection module.
- Operational scripts that connect to PostgreSQL must use that centralized factory rather than constructing an independent pool.
- Application code must not detect provider hostnames or branch between private and external URLs based on hostname.
- Commit `1a62d12` is implementation evidence for the overly broad `non-localhost hostname -> force validated TLS` behavior, not part of the architectural rule.
- `src/infrastructure/database/migrate.ts` uses the shared connection-policy helper for its `pg.Client` options. The migration path remains a separate client lifecycle, but it no longer defines an independent TLS policy.

## Validation Evidence

- PostgreSQL 18 is the project-controlled baseline; the centralized connection factory and managed endpoint validation remain deployment-specific.
- The application runtime and `scripts/seed-custom-tenant.ts` use the centralized connection factory.
- The application runtime, migrations, and operational seed tooling use the shared database transport policy.
- Local Compose and the PostgreSQL CI services use PostgreSQL 18. Existing extensions and migrations are retained without introducing PostgreSQL 18-only SQL.
- Provider documentation remains relevant only when a future managed deployment is selected.
- No migration or schema change is required by this decision.

## Decision History

- 2026-09-03: the original approved connection-policy decision recorded PostgreSQL 17 for local development.
- 2026-12-03: the approved baseline amendment above supersedes that version note with PostgreSQL 18; the original connection and TLS decisions remain in force.

## Related Documents

- [Database Security Architecture](../03-database/16-security-architecture.md)
- [Configuration Management](../04-backend/18-configuration-management.md)
- [Environment Management](../07-devops/03-environment-management.md)
