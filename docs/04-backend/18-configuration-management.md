# Configuration Management

**Document Purpose:** Define configuration management standards for the Enterprise ERP Platform.

---

## 18.1 Introduction

Enterprise applications operate across multiple environments including Development, Testing, Staging, and Production. Each environment requires different configuration values such as database connections, API endpoints, authentication secrets, logging levels, storage providers, and external service credentials.

The Enterprise ERP Platform adopts centralized configuration management practices to ensure secure, consistent, and maintainable application configuration.

Configuration shall be external to application code and shall not require source-code modification between environments.

## 18.2 Objectives

The configuration management strategy aims to:
- Separate configuration from application code.
- Improve security.
- Support multiple deployment environments.
- Simplify application deployment.
- Provide a consistent configuration interface.
- Reduce operational errors.

## 18.3 Configuration Categories

The backend shall manage configuration in the following categories:
- Application Configuration.
- Database Configuration.
- Authentication Configuration.
- Logging Configuration.
- Storage Configuration.
- Notification Configuration.
- Queue Configuration.
- Cache Configuration.
- External Service Configuration.
- Security Configuration.

Each category shall be logically separated and documented.

## 18.4 Environment Separation

Supported deployment environments may include:

Development

↓

Testing

↓

Staging

↓

Production

The exact environments used by a deployment are an operational concern, but production configuration shall never be used during development or testing.

## 18.5 Configuration Sources

Configuration values may originate from:
- Environment Variables.
- Secure Secret Management Systems.
- Configuration Files where appropriate.
- Deployment Infrastructure.

The backend shall expose a single typed configuration interface regardless of the underlying source.

## 18.6 Sensitive Information

Sensitive configuration includes:
- Database Passwords.
- Token/signing secrets.
- Encryption Keys.
- API Keys.
- SMTP Credentials.
- Cloud Storage Credentials.

Sensitive information shall never be committed to version control or included in application logs.

## 18.7 Configuration Validation

Application startup shall validate all mandatory configuration values.
Examples include:
- Required values exist.
- Numeric ranges are valid.
- URLs are correctly formatted.
- Credentials are complete where required.

Invalid configuration shall prevent application startup when the missing or invalid value is required for safe operation.

## 18.8 Runtime Configuration

Certain configuration values may change during application execution.
Examples include:
- Feature Flags.
- Maintenance Mode.
- Notification Settings.
- Business Rules where explicitly designed as runtime configuration.

Runtime configuration changes shall be controlled, audited where security or business impact requires it, and validated.

## 18.9 Configuration Documentation

Every configuration option shall include:
- Name.
- Purpose.
- Default Value or indication that no default exists.
- Required Status.
- Example where safe.
- Security Classification.

Documentation shall remain synchronized with implementation.

The database connection policy uses the environment-provided `DATABASE_SSL_MODE`:

- Local development, integration testing, browser E2E, and CI use the PostgreSQL 18 project baseline, normally with `disable` for loopback connections.
- Future managed deployments select their endpoint and TLS mode through environment configuration; the application does not infer either from a provider hostname.

The setting must not be inferred from the database hostname or provider.

Local development tools and integration tests load the single uncommitted
`.env.local` without overriding inherited process values. Local integration
Compose scripts also use this file. CI and production do not load local
environment files. Integration tests require explicit, integration-specific
URLs and a pinned local target; they never fall back to development
`DATABASE_URL` or generic `PG*` variables.

The backend requires an explicit `PLATFORM_DATABASE_URL` in every runtime
environment and never reuses `DATABASE_URL` for platform administration.
Provisioning uses `DB_PROVISIONING_DATABASE_URL`, migrations use
`DB_MIGRATION_DATABASE_URL`, and standalone platform-administrator seeding
uses the provisioning URL. `db:provision`, `db:migrate`, and Drizzle database
operations do not fall back to the application runtime URL.

## 18.10 Summary

Configuration management enables secure, predictable, and maintainable deployments while reducing operational complexity and preventing environment-specific values from being embedded in application code.

---

## Cross References

- [Backend Overview](./01-backend-overview.md)
- [Deployment Architecture](../07-devops/01-deployment-architecture.md)
