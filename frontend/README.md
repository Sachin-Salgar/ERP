# ERP Flutter Web Frontend

This directory contains the Flutter Web client for the ERP platform. It is a modular, feature-oriented application, not a starter scaffold.

## Application structure

- `lib/core`: application setup, dependency injection, API client, authentication/session handling, secure storage, routing, theme, and shared UI infrastructure.
- `lib/modules`: authentication, branch, customer, dashboard, HR, inventory, item master, manufacturing, permissions, platform administration, purchase, role, sales, security, tax, tenant, and user modules.
- `test`: unit, widget, and routing tests.

## Requirements

- Flutter SDK 3.47.1, aligned with frontend metadata, Vercel build script, and CI.

## Local development

From this directory:

```bash
flutter pub get --enforce-lockfile
flutter run -d chrome --dart-define=API_BASE_URL=http://localhost:3000
```

Set `API_BASE_URL` to the reachable backend API origin. It identifies the API endpoint only; it is not a tenant selector or tenant authority. Tenant context is established after authentication from the backend-issued session. The frontend must not send a client-authoritative tenant header.

## Validation

```bash
dart format --output=none --set-exit-if-changed lib test
flutter analyze --no-fatal-infos
flutter test
flutter build web --release --dart-define=API_BASE_URL=https://api.example.invalid --base-href=/
```

The release-build command uses a placeholder URL only to validate compilation. Configure the real `API_BASE_URL` as a Vercel environment variable for deployment. The repository build script is `scripts/vercel-build.sh` and requires a non-empty deployment value.

## CI

`.github/workflows/frontend-ci.yml` runs lockfile-enforced dependency resolution, formatting checks, static analysis, Flutter tests, and a production-mode Flutter Web release build. It does not prove that a deployed Vercel environment has the correct API URL, that the backend is reachable from a browser, or that production secrets are configured.
