# CI/CD Pipeline

**Document Purpose:** Define CI/CD validation, artifact, deployment, and recovery principles.

## 1. Introduction

CI/CD automates repeatable validation and delivery activities so that software changes can move through required environments safely.

This document defines principles, not a commitment to a specific CI provider or deployment platform.

## 2. Illustrative Workflow

```text
Change
 ↓
Build / Static Validation
 ↓
Automated Tests
 ↓
Security / Quality Checks
 ↓
Artifact Build
 ↓
Environment Deployment
 ↓
Health Validation
 ↓
Release / Promotion
 ↓
Monitoring
```

The exact stages and blocking rules are determined by repository CI/CD configuration and governance.

## 3. Automated Validation

The pipeline should run applicable checks such as:
- Compilation/build.
- Dependency validation.
- Static analysis.
- Unit tests.
- Integration tests.
- Security checks.
- Build verification.

Not every check is necessarily applicable to every change.

## 4. Quality Gates

Quality gates may include successful tests, required review, security validation, and other repository-defined checks. Documentation shall not claim a specific coverage threshold or approval mechanism unless established by the repository.

## 5. Artifacts

Successful builds may produce versioned application artifacts, containers, frontend builds, documentation, or migration packages as applicable.

Published production artifacts should be immutable.

## 6. Deployment

Deployment strategies may include rolling, blue-green, canary, or controlled maintenance-window releases according to operational requirements.

## 7. Database Migrations

Schema changes shall be version-controlled and reviewed. Production migration execution shall follow the database migration and recovery procedures.

Migrations should be designed for safe deployment and recovery where practical; automatic reversibility is not guaranteed for every schema change.

## 8. Rollback and Recovery

A release plan should identify recovery options for application artifacts, configuration, and database state where relevant. Database recovery is governed by the backup/disaster-recovery architecture.

## 9. Post-Deployment Validation

Where applicable, deployments should validate:
- API health.
- Database connectivity.
- Authentication.
- Background processing.
- Scheduled processing.
- Relevant error indicators.

## 10. Deployment Records

Deployment systems should retain sufficient information to identify the released artifact, environment, time, and status for operational troubleshooting and auditability.

## 11. Summary

CI/CD provides repeatable validation and controlled software delivery while leaving provider-specific implementation to the actual repository and deployment configuration.

## 12. Repository Quality and Supply-Chain Gates

The current backend CI and release workflows provide the repository-controlled evidence for:

- reproducible dependency installation;
- lint/format quality checks;
- generated-configuration drift detection;
- migration-recovery verification;
- typecheck, unit tests, build, and PostgreSQL integration tests using an application-like `NOSUPERUSER NOBYPASSRLS` role;
- production container build and Trivy HIGH/CRITICAL vulnerability scanning;
- npm production-only and full dependency audits, plus separate pnpm
  production and development audits, run at the configured moderate threshold;
- immutable image tags, SBOM generation, and build provenance on release images.

The backend integration and browser E2E jobs each use an isolated PostgreSQL
18 service; they do not repeat the same test suite. The Browser E2E job
provisions its isolated `127.0.0.1:5432/newerp_test` target through the
canonical sequence with both `CI=true` and
`DB_PROVISIONING_PROFILE=ci-e2e`. The four provisioning URLs use the
`postgres`, `erp`, `erp_app`, and `erp_platform_executor` roles. The operator
password comes from a GitHub Actions secret; the three role passwords and
platform bootstrap password are generated uniquely for each run and are not
printed. CI does not load `.env.local`. The API runs with `erp_app` for tenant
traffic and the restricted `erp_platform_executor` for platform
administration. These CI credentials are independent of developer credentials.

These workflow controls document repository capability. Successful execution, registry publication, deployment configuration, provider delivery, production key rotation, backup restoration, and operational monitoring remain environment-specific evidence.

## 13. Current GitHub Actions Workflow Inventory

The following inventory reflects the repository workflow files. Workflow
execution proves only the checks actually run in that workflow; it does not
prove production deployment health or the state of an external Vercel project.

| Workflow | Trigger | Scope and limits |
|---|---|---|
| Backend CI (`.github/workflows/backend-ci.yml`) | Push and pull request for `main`, `feat/**`, `chore/**`, and `ai/**`; manual dispatch | Backend quality/lint, dependency audit, generated configuration drift, migration recovery, typecheck, unit tests, backend build, Docker build/Trivy scan, PostgreSQL integration tests, and browser E2E. It does not deploy the backend. |
| Frontend CI (`.github/workflows/frontend-ci.yml`) | Push to `main` and `chore/**`; pull requests; manual dispatch | Flutter lockfile resolution, formatting, analysis, tests, and the production Flutter Web release build. It does not validate the live Vercel environment or backend reachability. |
| AI Workflow Validation (`.github/workflows/ai-workflow-validation.yml`) | Push to `main`, `ai/**`, `chore/**`; pull requests targeting `main` or `ai/**` | Python validator unit tests, AI workflow contract validation, repository scan, and generated context refresh. Python is pinned to `3.12` for repeatable validation. |
| Backend Release Image (`.github/workflows/backend-release.yml`) | Version tags matching `v*.*.*`; manual dispatch | Re-runs backend quality, typecheck, unit and PostgreSQL integration checks, then builds and publishes the backend image to GHCR with supply-chain metadata. This is a registry publication workflow, not deployment to the developer's machine. |
| Dependency Security Refresh (`.github/workflows/dependency-security-refresh.yml`) | Dependency/workflow-related push to `main`; manual dispatch | Updates packages within declared semver ranges, audits npm and pnpm trees, runs backend verification, and proposes changes on a dedicated automation branch/PR. It does not push dependency changes directly to `main`. |

The former CI Sanity workflow was removed because it performed only checkout
and an echo command, duplicating no meaningful validation beyond the
substantive CI workflows listed above. Historical audit documents may retain
references to successful CI Sanity runs as records of checks performed at
that time.

Pull requests to `main` receive Backend CI, Frontend CI, and AI Workflow
Validation according to each workflow's triggers. Branch protection/ruleset
requirements are configured separately in GitHub repository settings; the
workflow files alone do not enforce merge blocking. Until a ruleset is enabled,
a green PR check is evidence but not a technical barrier to direct pushes.

The dependency refresh workflow requires `contents: write` to push its
automation branch and `pull-requests: write` to create/update its PR. It also
requires `actions: write` because GitHub suppresses ordinary
push/pull-request workflow events caused by `GITHUB_TOKEN`. After pushing
the automation branch, the workflow explicitly dispatches Backend CI,
Frontend CI, and AI Workflow Validation against that branch and verifies the
remote branch still points at the candidate SHA before dispatch. The PR
description records that SHA; merge only when all three runs report that
exact head SHA.

## Cross References

- [DevOps Architecture](./01-devops-architecture.md)
- [Deployment Architecture](./01-deployment-architecture.md)
- [Environment Management](./03-environment-management.md)
- [Containerization](./04-containerization.md)
- [Backup & Disaster Recovery](./09-backup-disaster-recovery.md)
