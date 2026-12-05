# ADR-0045: Installation-Specific API Configuration

**Date**: 2026-12-05
**Status**: Approved
**Approval Date**: 2026-12-05
**Approved By**: Sachin Salgar — Project Owner
**Scope**: Frontend backend-endpoint configuration across Web, Windows, and Android installations

> **Approval record:** This user-directed architecture decision is approved by
> the Project Owner. Approval is final under
> [project governance](../00-overview/02-governance.md).

## Context

The ERP frontend must support independent installations whose API servers and
databases are selected by each installation. The frontend must remain a client
of the ERP backend and must not connect directly to PostgreSQL. API endpoint
configuration identifies a backend deployment only; it does not identify a
tenant, establish a session, or grant authorization.

The current Web deployment is Flutter Web hosted on Vercel and connects to
`https://erp-api.salgar.in`. Flutter Web receives compile-time values, so
changing a hosting environment variable requires a new frontend build. Native
Windows and Android first-launch configuration is not currently implemented.

## Decision

### Shared client boundary

1. Every ERP frontend platform communicates with ERP services exclusively
   through the backend HTTP API. No frontend may connect directly to
   PostgreSQL or receive database credentials, database URLs, or database
   selection details.
2. The backend endpoint is connectivity configuration only. Tenant identity,
   membership, authentication, authorization, and PostgreSQL RLS context
   remain backend-authoritative under ADR-0042.
3. All platforms use one centralized API configuration abstraction, one shared
   API client, the same endpoint definitions, and consistent authentication,
   error handling, and API-version behavior.
4. The supported major API version is represented in request paths as
   `/api/v1`, consistent with ADR-0024. The API origin is origin-only, and the
   version prefix is included exactly once in each endpoint path.

### Web deployment

1. Web deployments receive `API_BASE_URL` through the hosting platform's
   environment configuration at build time. Vercel supplies `API_BASE_URL`,
   which the build passes to Flutter using `--dart-define`.
2. Each independent deployment may provide its own API origin without
   changing frontend source code. The Vercel build validates an origin-only
   URL and requires HTTPS for Production and Preview builds; it does not
   hard-code one production hostname.
3. The current production deployment remains configured with the
   `https://erp-api.salgar.in` origin. Existing production configuration must
   continue to work.
4. Missing or invalid API configuration fails visibly during application
   startup. The Web application must not silently fall back to localhost or
   another backend. Local development may use HTTP localhost only when the
   developer explicitly supplies it.

### Windows and Android first launch

The intended native flow is:

1. Start the application and check whether an API origin has already been
   configured.
2. If not configured, show a server connection/setup screen.
3. Accept an API base URL and validate that it is an origin with no path,
   credentials, query, or fragment.
4. Test connectivity against the candidate backend before saving it.
5. Save the origin only after validation succeeds. A failed test must not
   replace an existing working origin.
6. Continue to the normal ERP login screen; later launches use the saved
   origin automatically.
7. Provide a Change Server option in application settings.
8. When changing servers, attempt to end the session with the previous
   backend, clear all local authentication and pending-context state, and
   never reuse the previous server's tokens with the new backend.

The origin is non-secret configuration and may use platform-appropriate
persistent preferences. Passwords and authentication tokens must not be
stored in ordinary configuration preferences; authentication secrets continue
to use approved secure storage. A server change must clear local access and
refresh tokens, expiry, tenant/branch context, and pending login-selection
state even if the previous server is unreachable.

The native setup screen and persistence adapters are planned architecture;
they are not part of this Web implementation phase.

### Security and transport

- Production API connections require HTTPS. Vercel Production and Preview
  builds also require HTTPS. Invalid origins must fail closed.
- No implicit localhost or unrelated-backend default is permitted.
- A failed native connection test must preserve the previous saved origin.
- Changing backend servers clears the previous local authentication session.
- API endpoint configuration must never be treated as tenant authority.
- Database selection, credentials, and connectivity remain exclusively
  backend concerns.

## Rationale

- Per-deployment configuration supports SaaS, customer-hosted, and other
  independent installations without source-code forks.
- Build-time Web configuration matches Flutter Web's compilation model and
  preserves the currently working Vercel deployment.
- Explicit native setup avoids shipping a native binary coupled to one
  installation's server.
- A shared API boundary preserves authentication, API-version, and
  authorization behavior across clients while keeping database isolation in
  the backend.
- Fail-closed validation prevents a missing configuration from sending
  credentials to an unintended or unreachable server.

## Alternatives Considered

1. **Hard-code the current production hostname** — rejected because each
   independent installation would require a source change or fork.
2. **Use localhost or another default when configuration is absent** — rejected
   because it can silently target the wrong server and hides deployment
   misconfiguration.
3. **Use runtime Web environment variables** — rejected because an already
   compiled Flutter Web application does not receive hosting variables at
   runtime; the value must be injected during the build.
4. **Add a server URL form to every platform immediately** — rejected for this
   phase because Web already has deployment-time configuration and incomplete
   native UI would add risk without improving the current Web MVP.
5. **Connect clients directly to PostgreSQL** — rejected because it exposes
   database credentials and bypasses backend authorization and RLS context.

## Consequences

### Positive

- One frontend source can be built for independent API installations.
- Vercel Production remains compatible with its current
  `https://erp-api.salgar.in` configuration while other deployments may supply
  their own HTTPS origin.
- Missing, malformed, or insecure production configuration is surfaced rather
  than silently redirected to localhost.
- Native clients can add first-launch and settings-based server selection
  behind the same configuration boundary.

### Negative

- Every Web deployment must provide its own build-time API origin.
- Changing a Web API origin requires a rebuild and deployment.
- Native clients will require a setup flow, platform persistence, connectivity
  validation, and session invalidation before installation-specific
  configuration is complete.

## Implementation Notes

- The current Flutter Web implementation resolves `API_BASE_URL` through
  `ApiConfiguration`, validates it as an origin, requires HTTPS in Release
  builds, and displays a configuration error rather than selecting a default.
- `ApiClient` resolves endpoint paths against that origin. Existing
  `/api/v1/...` endpoint paths remain unchanged and must not gain a second
  prefix.
- Vercel Production currently supplies `API_BASE_URL=https://erp-api.salgar.in`.
  This value is deployment configuration, not a source-code constant.
- Windows and Android setup screens, local endpoint persistence, connectivity
  testing, and Change Server UI remain future implementation work.
- Authentication tokens remain in secure storage and are not written into API
  configuration preferences.
- Session restore requires a valid secure-storage state marker and a matching
  canonical API origin. A missing, invalid, or interrupted marker fails closed;
  sessions written by older versions without the marker require a new login.
- Login, context selection, refresh, logout, and origin changes use generation
  checks so stale asynchronous responses cannot recreate a session. Secure
  storage updates are serialized, bounded, and fail closed; an incomplete
  cleanup leaves a durable invalidation marker for the next startup.

## Related Documents

- [ADR-0024: API Versioning Strategy](./0024-api-versioning-strategy.md)
- [ADR-0042: Unified Login and Membership-Based Context Selection](./0042-unified-login-and-membership-based-context-selection.md)
- [API Communication](../05-frontend/09-api-communication.md)
- [Deployment Architecture](../07-devops/01-deployment-architecture.md)
- [Current Development Deployment Topology](../07-devops/12-current-deployment-topology.md)
- [Flutter Frontend README](../../frontend/README.md)
