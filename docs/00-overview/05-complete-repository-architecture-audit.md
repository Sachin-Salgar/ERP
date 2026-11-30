# Historical Repository Architecture Audit

**Status:** Historical audit record; not current architecture authority.

This document records an earlier repository audit that preceded the approved
unified-login implementation. Its conclusions about automatic single-tenant
login, deferred identity-wide context selection, and implementation residue
are superseded by the current repository state and ADR-0042.

The current identity, tenancy, platform, session, authorization, branch, audit,
and PostgreSQL RLS authority is:

- [ADR-0042 — Unified Login, Platform/Tenant Identity, and Context Architecture](../10-adr/0042-unified-login-and-membership-based-context-selection.md)
- [ADR-0041 — Branch Working Context and Authorization](../10-adr/0041-branch-working-context-and-authorization.md)

The repository roadmap records implementation status and validation evidence.
Use current source code and tests as implementation evidence; do not use this
historical audit to infer current behavior or architecture.

The current model supports zero/direct/multiple-context resolution at login.
Multiple usable contexts require a server-authorized, short-lived pending
selection flow. This is not post-login tenant switching. Tenant remains the
security and RLS boundary; Branch remains tenant-internal.

No source, database, or deployment changes are authorized by this historical
record.
