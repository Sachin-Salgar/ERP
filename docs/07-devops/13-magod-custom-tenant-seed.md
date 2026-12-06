# Magod Custom Tenant Seed Runbook

## Scope

This runbook covers the repeatable local seed for the already-provisioned
Magod Fusion Technologies tenant. It does not create or update the tenant root,
change module entitlements, provision database roles, run migrations, or modify
other tenants.

Create the tenant first through the authenticated Platform Administration
workflow. Use the exact legal name, slug, subdomain, `Pune` as the default
branch, and the `administrator` / `administrator@salgar.in` identity. Set its
initial password using the value already configured in
`MAGOD_ADMINISTRATOR_INITIAL_PASSWORD`; do not include that value in commands or
chat. The platform workflow creates a `tenant_admin` role and a generated-code
default/head-office branch. The seed reuses those records.

The seed requires the existing tenant to match:

- Legal name: Magod Fusion Technologies Pvt. Ltd.
- Slug: `magod-fusion`
- Subdomain: `magod`

It creates CSN if absent. For Pune, it accepts either an exact existing branch
with the requested address or the exact active, generated-code default/head-
office branch created by platform provisioning; only when every address field
on that bootstrap branch is empty will the seed populate its requested address.
Conflicting or soft-deleted records stop the operation rather than being
overwritten or duplicated. Other branch records are left unchanged.

## Accounts and roles

| Role                 | Username        | Email                     |
| -------------------- | --------------- | ------------------------- |
| Tenant Administrator | `administrator` | `administrator@salgar.in` |
| Admin                | `admin`         | `admin@salgar.in`         |
| Manager              | `manager`       | `manager@salgar.in`       |
| User                 | `user`          | `user@salgar.in`          |

Tenant Administrator receives the current database permission catalog entries
whose scope is not `global`, excluding the tenant lifecycle permissions reserved
by the platform tenant-management API. This matches the official platform
provisioning workflow and prevents tenant-local role grants from including
platform tenant administration. The seed does not invent or insert permission
catalog keys. The official provisioner creates the Tenant Administrator role
with code `tenant_admin`; the seed reuses it. Admin, Manager, and User roles are
created without role permissions; existing unexpected grants cause the seed to
stop instead of removing them. No direct user permissions are added.

Custom tenant roles and role-permission assignment are implemented by the
existing RBAC API. The seed uses the existing tenant role and permission
records. Platform memberships and platform privileges remain separate; the
seed rejects an existing account identity with any platform membership.

Branch authorization is separate from role permissions under ADR-0041. The
official platform provisioner creates Pune as the default head-office branch
and grants that branch to the initial Tenant Administrator. The seed completes
Pune's address only when that exact generated bootstrap branch is active and
all address fields are blank. It creates CSN if absent and adds no branch grants
to the other three accounts. Assign any additional branch access through the
authorized tenant administration workflow when that mapping is approved.

## Initial passwords

Set these four variables in the repository-root `.env.local` using an approved
local secret manager or secure editor:

- `MAGOD_ADMINISTRATOR_INITIAL_PASSWORD`
- `MAGOD_ADMIN_INITIAL_PASSWORD`
- `MAGOD_MANAGER_INITIAL_PASSWORD`
- `MAGOD_USER_INITIAL_PASSWORD`

Use distinct, policy-compliant values. Do not put password values in source,
fixtures, SQL, documentation, command-line arguments, logs, or GitHub Actions.
Do not create another environment file. `.env.local` is untracked and must
remain uncommitted.

The seed applies the same configured password policy as normal account
registration and hashes initial passwords with the existing bcrypt hasher.
It reads a password only when creating that account. Existing passwords are
never reset by a rerun, even if an initial-password variable is present. If an
account already exists, its corresponding variable may be absent; the preview
reports only whether a value is configured, never the value or hash.

Password rotation is not a seed operation. Use the supported account
password-change workflow or an explicitly authorized administrator recovery
procedure. The current backend queues password-reset notifications through an
abstraction, but no email delivery worker/provider is wired into runtime; do
not assume email delivery is configured for this deployment.

## Target and execution

The seed requires the single root `.env.local`, an unset `CI` and
`DB_PROVISIONING_PROFILE`, and a development environment. Before connecting,
it runs the canonical provisioning target validation for all four configured
database URLs. They must use the dedicated roles and target
`127.0.0.1:5432/newerp`. It then verifies the actual runtime and platform
connections both use PostgreSQL 18, the expected roles, and the same database
server. It never uses the integration URL or `newerp_test`.

Run the read-only preview first:

```text
pnpm run seed:custom-tenant -- --dry-run
```

No arguments also defaults to a read-only preview. Review the tenant, branch,
account, role, permission, password-configured, and database-target report.
The preview identifies conflicts and whether the operation is ready to apply.
It does not print passwords, hashes, or database URLs.

Only after the preview confirms the intended Magod tenant and `newerp` target,
run the explicit apply command:

```text
pnpm run seed:custom-tenant -- --apply
```

Apply rechecks the state inside the tenant-scoped transaction before writing
and verifies the resulting records before commit. The seed creates only
missing requested branches, roles, users, tenant memberships, role
assignments, and Tenant Administrator role permissions. It never resets an
existing password, overwrites existing user details, rewrites an unexpected
role assignment, deletes records, changes module entitlements, or provisions
the database. The only existing-record update is the narrowly guarded completion
of an empty Pune address on the official generated default/head-office branch;
any partial or conflicting address blocks the operation.

Do not run `db:provision` as part of this seed. Do not run this seed against
`newerp_test`, another database, CI, or production. The seed refuses CI and
non-development profiles; the established integration test now checks this
guard and does not invoke the seed.
