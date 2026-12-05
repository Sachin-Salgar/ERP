# ERP Flutter Web Frontend

This directory contains the Flutter Web client for the ERP modular monolith.
It is an implemented application with authentication, tenant/platform context
selection, a persistent responsive application shell, permission-aware routing,
and module workspaces. Module code is organized under
`lib/modules/` and currently includes:

- Authentication and dashboard
- Platform, tenant, branch, user, role, and permission administration
- Customer and Sales (quotations, orders, invoices, returns, credit notes)
- Purchase and Inventory
- Item Master and Manufacturing
- HR
- Tax and Security

The backend remains the authorization and tenant-isolation authority. The
frontend's route guards and visibility rules are usability controls, not a
security boundary.

## Requirements

- Flutter SDK matching the CI version: `3.47.1`
- A reachable ERP backend for interactive use

## Install and run

From this directory:

```sh
flutter pub get --enforce-lockfile
flutter run -d chrome --dart-define=API_BASE_URL=http://localhost:3000
```

Replace the API URL with the address reachable from the browser/device. A
hosted Vercel frontend cannot reach a backend through the browser's
`localhost`; configure a reachable backend endpoint, TLS, and CORS before
using it from another device.

## Configuration

- `API_BASE_URL` is supplied at build/run time using
  `--dart-define=API_BASE_URL=...`.
- It must be an HTTP(S) origin only, such as `https://erp-api.salgar.in`.
  Do not include `/api/v1`; frontend API paths already contain that prefix.
- Release builds require HTTPS. Vercel Production and Preview validation both
  reject HTTP origins; the current production origin is
  `https://erp-api.salgar.in`.
- Missing or invalid configuration produces a startup error. The application
  does not silently fall back to localhost or another backend.
- It identifies the backend API endpoint; it is not tenant configuration.
- Flutter Web embeds this value at build time. Changing the Vercel environment
  variable does not change an already-built deployment; build and deploy a new
  frontend artifact to apply it.
- Windows and Android first-launch server setup and persistent configuration
  are planned, not implemented in this phase; see
  [ADR-0045](../docs/10-adr/0045-installation-specific-api-configuration.md).
- Tenant/platform context is established from the backend-issued session.
- The frontend must not treat a client-supplied tenant ID as authoritative.

## Validation

Run the same checks used by Frontend CI:

```sh
flutter pub get --enforce-lockfile
dart format --output=none --set-exit-if-changed lib test
flutter analyze --no-fatal-infos
flutter test
flutter build web --release --dart-define=API_BASE_URL=https://api.example.invalid
```

GitHub Actions runs these checks in `.github/workflows/frontend-ci.yml`.
The release build uses a non-routable placeholder API URL so the build does
not depend on a developer's or production backend being available.
