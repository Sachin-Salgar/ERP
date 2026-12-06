import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Pool, PoolClient } from 'pg';
import { v7 as uuidV7 } from 'uuid';

import { appConfigSchema } from '../src/config/schema.js';
import { loadLocalEnvironment } from '../src/config/environment.js';
import { provisioningConfigFromEnv } from '../src/infrastructure/database/provision.js';
import { createDatabasePoolFromUrl } from '../src/infrastructure/database/connection.js';
import { withTenantContext } from '../src/infrastructure/database/tenant-context.js';
import { BcryptPasswordHasher } from '../src/infrastructure/security/bcrypt-password-hasher.js';
import { validatePassword, type PasswordPolicy } from '../src/infrastructure/security/password-policy.js';

const tenantSpecification = {
  legalName: 'Magod Fusion Technologies Pvt. Ltd.',
  slug: 'magod-fusion',
  subdomain: 'magod',
} as const;

const branchSpecifications = [
  {
    code: 'Pune',
    name: 'Pune',
    address: 'Plot 22, Sector 10, PCNTDA, MIDC, Bhosari, Pune 411026',
  },
  {
    code: 'CSN',
    name: 'CSN',
    address: 'Village Waluj, MIDC Waluj',
  },
] as const;

const accountSpecifications = [
  {
    roleCode: 'tenant_admin',
    roleName: 'Tenant Administrator',
    username: 'administrator',
    email: 'administrator@salgar.in',
    passwordVariable: 'MAGOD_ADMINISTRATOR_INITIAL_PASSWORD',
  },
  {
    roleCode: 'admin',
    roleName: 'Admin',
    username: 'admin',
    email: 'admin@salgar.in',
    passwordVariable: 'MAGOD_ADMIN_INITIAL_PASSWORD',
  },
  {
    roleCode: 'manager',
    roleName: 'Manager',
    username: 'manager',
    email: 'manager@salgar.in',
    passwordVariable: 'MAGOD_MANAGER_INITIAL_PASSWORD',
  },
  {
    roleCode: 'user',
    roleName: 'User',
    username: 'user',
    email: 'user@salgar.in',
    passwordVariable: 'MAGOD_USER_INITIAL_PASSWORD',
  },
] as const;

const platformTenantAdministrationPermissionKeys = [
  'tenant.create',
  'tenant.delete',
  'tenant.activate',
  'tenant.deactivate',
  'tenant.suspend',
  'tenant.reactivate',
] as const;
const platformTenantAdministrationPermissionKeySet = new Set<string>(platformTenantAdministrationPermissionKeys);

const roleSpecifications = [
  { roleCode: 'tenant_admin', roleName: 'Tenant Administrator' },
  { roleCode: 'admin', roleName: 'Admin' },
  { roleCode: 'manager', roleName: 'Manager' },
  { roleCode: 'user', roleName: 'User' },
] as const;

type SeedMode = 'dry-run' | 'apply';
type PlanAction = 'create' | 'existing';
type BranchPlanAction = PlanAction | 'complete-address';

type TenantRow = {
  id: string;
  name: string;
  displayName: string | null;
  slug: string;
  subdomain: string;
  status: string;
  isDeleted: boolean;
  timezone: string;
};

type BranchRow = {
  id: string;
  code: string;
  name: string;
  status: string;
  isDeleted: boolean;
  isDefault: boolean;
  isHeadOffice: boolean;
  addressLine1: string | null;
  addressLine2: string | null;
  city: string | null;
  district: string | null;
  state: string | null;
  country: string | null;
  postalCode: string | null;
};

type RoleRow = {
  id: string;
  code: string;
  name: string;
  isDeleted: boolean;
};

type UserRow = {
  id: string;
  identityId: string | null;
  username: string;
  email: string;
  status: string;
  isDeleted: boolean;
  passwordHash: string;
};

type PlannedBranch = {
  specification: (typeof branchSpecifications)[number];
  action: BranchPlanAction;
  id?: string;
  code?: string;
  status?: string;
};

type PlannedRole = {
  specification: (typeof roleSpecifications)[number];
  action: PlanAction;
  id?: string;
};

type PlannedAccount = {
  specification: (typeof accountSpecifications)[number];
  action: PlanAction;
  userId?: string;
  identityId?: string;
  status?: string;
  assignedRole?: string;
  branchAccess: string[];
  passwordConfigured: boolean;
  directPermissionCount: number;
  platformMembershipCount: number;
};

type SeedPlan = {
  tenant: TenantRow | null;
  branches: PlannedBranch[];
  roles: PlannedRole[];
  accounts: PlannedAccount[];
  permissionCatalogCount: number;
  tenantAdministratorAssignedCount: number;
  tenantAdministratorMissingPermissions: string[];
  tenantAdministratorGlobalPermissions: string[];
  roleManagementPermissionKeys: string[];
  otherRolePermissionCount: number;
  blockers: string[];
};

const passwordVariables = accountSpecifications.map(({ passwordVariable }) => passwordVariable);

export function resolveSeedMode(args: string[]): SeedMode {
  if (args.length === 0 || (args.length === 1 && args[0] === '--dry-run')) return 'dry-run';
  if (args.length === 1 && args[0] === '--apply') return 'apply';
  throw new Error('Use `--dry-run` or `--apply`; dry-run is the default.');
}

export function assertSeedExecutionEnvironment(env: NodeJS.ProcessEnv, cwd = process.cwd()): void {
  if (env.CI?.toLowerCase() === 'true' || env.DB_PROVISIONING_PROFILE !== undefined) {
    throw new Error('Magod tenant seeding is available only for the local development database profile.');
  }
  if (env.NODE_ENV && env.NODE_ENV !== 'development') {
    throw new Error('Magod tenant seeding requires NODE_ENV=development or an unset NODE_ENV.');
  }
  if (!existsSync(path.resolve(cwd, '.env.local'))) {
    throw new Error('The root .env.local is required; the seed does not fall back to another environment file.');
  }
}

export function planInitialPassword(
  accountExists: boolean,
  password: string | undefined,
  policy: PasswordPolicy,
): { action: 'preserve' | 'set' | 'missing' | 'invalid'; issues: string[] } {
  if (accountExists) return { action: 'preserve', issues: [] };
  if (password === undefined || password.length === 0) return { action: 'missing', issues: [] };
  const issues = validatePassword(password, policy);
  return issues.length > 0 ? { action: 'invalid', issues } : { action: 'set', issues: [] };
}

function passwordPolicyFromEnvironment(env: NodeJS.ProcessEnv): PasswordPolicy {
  const config = appConfigSchema
    .pick({
      AUTH_PASSWORD_MIN_LENGTH: true,
      AUTH_PASSWORD_REQUIRE_UPPERCASE: true,
      AUTH_PASSWORD_REQUIRE_LOWERCASE: true,
      AUTH_PASSWORD_REQUIRE_NUMBER: true,
      AUTH_PASSWORD_REQUIRE_SYMBOL: true,
    })
    .parse(env);

  return {
    minLength: config.AUTH_PASSWORD_MIN_LENGTH,
    requireUppercase: config.AUTH_PASSWORD_REQUIRE_UPPERCASE,
    requireLowercase: config.AUTH_PASSWORD_REQUIRE_LOWERCASE,
    requireNumber: config.AUTH_PASSWORD_REQUIRE_NUMBER,
    requireSymbol: config.AUTH_PASSWORD_REQUIRE_SYMBOL,
  };
}

function normalize(value: string | null | undefined): string {
  return (value ?? '').trim().toLowerCase();
}

export function isPlatformBootstrapBranch(
  branch: Pick<BranchRow, 'code' | 'name' | 'isDefault' | 'isHeadOffice'>,
  expectedName: string,
): boolean {
  return (
    normalize(branch.name) === expectedName.toLowerCase() &&
    /^br-[0-9a-f]{8}$/i.test(branch.code) &&
    branch.isDefault &&
    branch.isHeadOffice
  );
}

export function isMagodTenantPermission(permissionKey: string, scope: string): boolean {
  return scope !== 'global' && !platformTenantAdministrationPermissionKeySet.has(permissionKey);
}

function hasNoBranchAddress(branch: BranchRow): boolean {
  return [
    branch.addressLine1,
    branch.addressLine2,
    branch.city,
    branch.district,
    branch.state,
    branch.country,
    branch.postalCode,
  ].every((value) => !value?.trim());
}

export function canCompletePlatformBootstrapBranchAddress(branch: BranchRow, expectedName: string): boolean {
  return isPlatformBootstrapBranch(branch, expectedName) && hasNoBranchAddress(branch);
}

function normalizeAddress(value: string): string[] {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
}

function addressContainsExpectedParts(expected: string, actualParts: Array<string | null>): boolean {
  const expectedWords = normalizeAddress(expected);
  const actualWords = normalizeAddress(actualParts.filter(Boolean).join(' '));
  let expectedIndex = 0;
  for (const word of actualWords) {
    if (word === expectedWords[expectedIndex]) expectedIndex += 1;
    if (expectedIndex === expectedWords.length) return true;
  }
  return expectedWords.length > 0 && expectedIndex === expectedWords.length;
}

function findMatchingRows<T>(rows: T[], isMatch: (row: T) => boolean): T[] {
  return rows.filter(isMatch);
}

async function findProvisionedTenant(platformPool: Pool): Promise<TenantRow> {
  const result = await platformPool.query<TenantRow>(
    `SELECT id, name, display_name AS "displayName", slug, subdomain, status::text AS status,
            is_deleted AS "isDeleted", timezone
       FROM tenants
      WHERE slug = $1
         OR subdomain = $2
         OR lower(btrim(name)) = lower(btrim($3))`,
    [tenantSpecification.slug, tenantSpecification.subdomain, tenantSpecification.legalName],
  );
  if (result.rows.length !== 1) {
    throw new Error(
      `Expected one provisioned tenant matching legal name "${tenantSpecification.legalName}", slug "${tenantSpecification.slug}", and subdomain "${tenantSpecification.subdomain}"; found ${result.rows.length}.`,
    );
  }
  const tenant = result.rows[0];
  if (
    tenant.slug !== tenantSpecification.slug ||
    tenant.subdomain !== tenantSpecification.subdomain ||
    tenant.name !== tenantSpecification.legalName ||
    tenant.isDeleted ||
    !['active', 'trial'].includes(tenant.status)
  ) {
    throw new Error('The provisioned Magod tenant identity or lifecycle state does not match the requested seed.');
  }
  return tenant;
}

async function inspectSeedPlan(
  client: PoolClient,
  platformPool: Pool,
  tenantId: string,
  passwords: Record<string, string | undefined>,
  policy: PasswordPolicy,
): Promise<SeedPlan> {
  const blockers: string[] = [];
  const tenantResult = await client.query<TenantRow>(
    `SELECT id, name, display_name AS "displayName", slug, subdomain, status::text AS status,
            is_deleted AS "isDeleted", timezone
       FROM tenants
      WHERE id = $1`,
    [tenantId],
  );
  const tenant = tenantResult.rows[0] ?? null;
  if (
    !tenant ||
    tenant.name !== tenantSpecification.legalName ||
    tenant.slug !== tenantSpecification.slug ||
    tenant.subdomain !== tenantSpecification.subdomain ||
    tenant.isDeleted ||
    !['active', 'trial'].includes(tenant.status)
  ) {
    blockers.push('The tenant is missing, changed, deleted, or not usable; no tenant data will be modified.');
  }

  const branchesResult = await client.query<BranchRow>(
    `SELECT id, code, name, status::text AS status, is_deleted AS "isDeleted",
            is_default AS "isDefault", is_head_office AS "isHeadOffice",
            address_line1 AS "addressLine1", address_line2 AS "addressLine2",
            city, district, state, country, postal_code AS "postalCode"
       FROM branches
      WHERE tenant_id = $1
        AND (lower(code) = ANY($2::text[]) OR lower(name) = ANY($3::text[]))`,
    [
      tenantId,
      branchSpecifications.map(({ code }) => code.toLowerCase()),
      branchSpecifications.map(({ name }) => name.toLowerCase()),
    ],
  );
  const branches: PlannedBranch[] = branchSpecifications.map((specification) => {
    const matches = findMatchingRows(
      branchesResult.rows,
      (row) =>
        normalize(row.code) === specification.code.toLowerCase() ||
        normalize(row.name) === specification.name.toLowerCase(),
    );
    if (matches.length === 0) return { specification, action: 'create' };
    if (matches.length !== 1) {
      blockers.push(`Multiple branch records match "${specification.name}"; manual reconciliation is required.`);
      return { specification, action: 'existing' };
    }
    const branch = matches[0];
    const isExpectedCode = normalize(branch.code) === specification.code.toLowerCase();
    const isPlatformBootstrapDefault = isPlatformBootstrapBranch(branch, specification.name);
    const canCompleteBootstrapAddress = canCompletePlatformBootstrapBranchAddress(branch, specification.name);
    const hasExpectedAddress = addressContainsExpectedParts(specification.address, [
      branch.addressLine1,
      branch.addressLine2,
      branch.city,
      branch.district,
      branch.state,
      branch.country,
      branch.postalCode,
    ]);
    if (
      normalize(branch.name) !== specification.name.toLowerCase() ||
      (!isExpectedCode && !isPlatformBootstrapDefault) ||
      branch.isDeleted ||
      branch.status !== 'active' ||
      (!hasExpectedAddress && !canCompleteBootstrapAddress)
    ) {
      blockers.push(
        `Branch "${specification.name}" exists with conflicting identity, lifecycle, or address data; it will not be overwritten or duplicated.`,
      );
    }
    return {
      specification,
      action: hasExpectedAddress ? 'existing' : canCompleteBootstrapAddress ? 'complete-address' : 'existing',
      id: branch.id,
      code: branch.code,
      status: branch.status,
    };
  });

  const rolesResult = await client.query<RoleRow>(
    `SELECT id, code, name, is_deleted AS "isDeleted"
       FROM roles
      WHERE tenant_id = $1
        AND (lower(code) = ANY($2::text[]) OR lower(name) = ANY($3::text[]))`,
    [
      tenantId,
      roleSpecifications.map(({ roleCode }) => roleCode.toLowerCase()),
      roleSpecifications.map(({ roleName }) => roleName.toLowerCase()),
    ],
  );
  const roles: PlannedRole[] = roleSpecifications.map((specification) => {
    const matches = findMatchingRows(
      rolesResult.rows,
      (row) =>
        normalize(row.code) === specification.roleCode.toLowerCase() ||
        normalize(row.name) === specification.roleName.toLowerCase(),
    );
    if (matches.length === 0) return { specification, action: 'create' };
    if (matches.length !== 1) {
      blockers.push(`Multiple role records match "${specification.roleName}"; manual reconciliation is required.`);
      return { specification, action: 'existing' };
    }
    const role = matches[0];
    if (
      normalize(role.code) !== specification.roleCode.toLowerCase() ||
      normalize(role.name) !== specification.roleName.toLowerCase() ||
      role.isDeleted
    ) {
      blockers.push(
        `Role "${specification.roleName}" exists with conflicting identity or deletion state; it will not be overwritten or duplicated.`,
      );
    }
    return {
      specification,
      action: 'existing',
      id: role.id,
    };
  });
  const roleIdByCode = new Map(
    roles.filter(({ id }) => id).map(({ specification, id }) => [specification.roleCode, id!]),
  );
  const roleIds = [...roleIdByCode.values()];

  const userNames = accountSpecifications.map(({ username }) => username.toLowerCase());
  const userEmails = accountSpecifications.map(({ email }) => email.toLowerCase());
  const usersResult = await client.query<UserRow>(
    `SELECT id, identity_id AS "identityId", username, email, status::text AS status,
            is_deleted AS "isDeleted", password_hash AS "passwordHash"
       FROM users
      WHERE tenant_id = $1
        AND (lower(username) = ANY($2::text[]) OR lower(email) = ANY($3::text[]))`,
    [tenantId, userNames, userEmails],
  );

  const accounts: PlannedAccount[] = [];
  const assignedUserIds = new Set<string>();
  for (const specification of accountSpecifications) {
    const matches = findMatchingRows(
      usersResult.rows,
      (row) => normalize(row.username) === specification.username || normalize(row.email) === specification.email,
    );
    if (matches.length === 0) {
      accounts.push({
        specification,
        action: 'create',
        branchAccess: [],
        passwordConfigured: Boolean(passwords[specification.passwordVariable]),
        directPermissionCount: 0,
        platformMembershipCount: 0,
      });
      continue;
    }
    if (matches.length !== 1) {
      blockers.push(
        `More than one user matches "${specification.username}" or "${specification.email}"; no existing user will be changed.`,
      );
      accounts.push({
        specification,
        action: 'existing',
        branchAccess: [],
        passwordConfigured: Boolean(passwords[specification.passwordVariable]),
        directPermissionCount: 0,
        platformMembershipCount: 0,
      });
      continue;
    }
    const user = matches[0];
    if (assignedUserIds.has(user.id)) {
      blockers.push(`The configured identities resolve to the same user record for "${specification.username}".`);
    }
    assignedUserIds.add(user.id);
    if (
      normalize(user.username) !== specification.username ||
      normalize(user.email) !== specification.email ||
      user.isDeleted ||
      user.status !== 'active' ||
      !user.identityId
    ) {
      blockers.push(
        `Existing account "${specification.username}" has conflicting identity, lifecycle, or tenant data; it will not be overwritten.`,
      );
    }
    accounts.push({
      specification,
      action: 'existing',
      userId: user.id,
      identityId: user.identityId ?? undefined,
      status: user.status,
      branchAccess: [],
      passwordConfigured: Boolean(passwords[specification.passwordVariable]),
      directPermissionCount: 0,
      platformMembershipCount: 0,
    });
  }

  const existingAccounts = accounts.filter(({ identityId, userId }) => identityId && userId);
  const identityIds = existingAccounts.map(({ identityId }) => identityId!);
  if (new Set(identityIds).size !== identityIds.length) {
    blockers.push('Two or more configured accounts share one identity; separate tenant accounts are required.');
  }

  const identifiers = accountSpecifications.flatMap(({ username, email }) => [
    username.toLowerCase(),
    email.toLowerCase(),
  ]);
  const loginIdentifiersResult = await client.query<{
    identifierType: string;
    identifier: string;
    tenantId: string | null;
    userId: string | null;
    identityId: string | null;
    isActive: boolean;
  }>(
    `SELECT identifier_type AS "identifierType", identifier::text AS identifier,
            tenant_id AS "tenantId", user_id AS "userId", identity_id AS "identityId",
            is_active AS "isActive"
       FROM auth_login_identifiers
      WHERE lower(identifier::text) = ANY($1::text[])`,
    [identifiers],
  );
  const loginIdentifierByValue = new Map(
    loginIdentifiersResult.rows.map((row) => [`${row.identifierType}:${normalize(row.identifier)}`, row]),
  );

  const tenantMembershipResult =
    identityIds.length > 0
      ? await client.query<{ identityId: string; tenantId: string; status: string; revokedAt: Date | null }>(
          `SELECT identity_id AS "identityId", tenant_id AS "tenantId", status::text AS status, revoked_at AS "revokedAt"
             FROM tenant_memberships
            WHERE identity_id = ANY($1::uuid[])`,
          [identityIds],
        )
      : { rows: [] };
  const platformMembershipResult =
    identityIds.length > 0
      ? await platformPool.query<{ identityId: string; status: string; revokedAt: Date | null }>(
          `SELECT identity_id AS "identityId", status::text AS status, revoked_at AS "revokedAt"
             FROM platform_memberships
            WHERE identity_id = ANY($1::uuid[])`,
          [identityIds],
        )
      : { rows: [] };
  const identityResult =
    identityIds.length > 0
      ? await client.query<{ id: string; status: string }>(
          `SELECT id, status::text AS status FROM identities WHERE id = ANY($1::uuid[])`,
          [identityIds],
        )
      : { rows: [] };
  const credentialResult =
    identityIds.length > 0
      ? await client.query<{ identityId: string; status: string; secretHash: string }>(
          `SELECT identity_id AS "identityId", status::text AS status, secret_hash AS "secretHash"
             FROM identity_credentials
            WHERE identity_id = ANY($1::uuid[])
              AND provider = 'local' AND credential_type = 'password'`,
          [identityIds],
        )
      : { rows: [] };

  const membershipByIdentity = new Map<string, typeof tenantMembershipResult.rows>();
  for (const row of tenantMembershipResult.rows) {
    const memberships = membershipByIdentity.get(row.identityId) ?? [];
    memberships.push(row);
    membershipByIdentity.set(row.identityId, memberships);
  }
  const platformMembershipsByIdentity = new Map<string, typeof platformMembershipResult.rows>();
  for (const row of platformMembershipResult.rows) {
    const memberships = platformMembershipsByIdentity.get(row.identityId) ?? [];
    memberships.push(row);
    platformMembershipsByIdentity.set(row.identityId, memberships);
  }
  const identityStatusById = new Map(identityResult.rows.map(({ id, status }) => [id, status]));
  const credentialByIdentity = new Map(credentialResult.rows.map((row) => [row.identityId, row]));

  const directPermissionsResult =
    assignedUserIds.size > 0
      ? await client.query<{ userId: string; count: string }>(
          `SELECT user_id AS "userId", COUNT(*)::text AS count
             FROM user_permissions
            WHERE tenant_id = $1 AND user_id = ANY($2::uuid[])
            GROUP BY user_id`,
          [tenantId, [...assignedUserIds]],
        )
      : { rows: [] };
  const directPermissionCounts = new Map(
    directPermissionsResult.rows.map(({ userId, count }) => [userId, Number(count)]),
  );

  const branchAccessResult =
    assignedUserIds.size > 0
      ? await client.query<{ userId: string; code: string; name: string }>(
          `SELECT uba.user_id AS "userId", b.code, b.name
             FROM user_branch_access uba
             JOIN branches b ON b.id = uba.branch_id AND b.tenant_id = uba.tenant_id
            WHERE uba.tenant_id = $1 AND uba.user_id = ANY($2::uuid[])
            ORDER BY b.name`,
          [tenantId, [...assignedUserIds]],
        )
      : { rows: [] };
  const branchAccessByUser = new Map<string, string[]>();
  for (const row of branchAccessResult.rows) {
    const access = branchAccessByUser.get(row.userId) ?? [];
    access.push(`${row.name} (${row.code})`);
    branchAccessByUser.set(row.userId, access);
  }

  for (const account of accounts) {
    const userId = account.userId;
    const identityId = account.identityId;
    if (!userId || !identityId) continue;

    account.directPermissionCount = directPermissionCounts.get(userId) ?? 0;
    account.branchAccess = branchAccessByUser.get(userId) ?? [];
    account.platformMembershipCount = platformMembershipsByIdentity.get(identityId)?.length ?? 0;

    const identityMemberships = membershipByIdentity.get(identityId) ?? [];
    if (
      identityMemberships.length !== 1 ||
      identityMemberships[0]?.tenantId !== tenantId ||
      identityMemberships[0]?.status !== 'active' ||
      identityMemberships[0]?.revokedAt
    ) {
      blockers.push(
        `Existing account "${account.specification.username}" does not have exactly one active membership in Magod, or has another tenant membership.`,
      );
    }
    if (account.platformMembershipCount > 0) {
      blockers.push(
        `Existing account "${account.specification.username}" has a platform membership and is not tenant-exclusive.`,
      );
    }
    if (identityStatusById.get(identityId) !== 'active') {
      blockers.push(`Existing account "${account.specification.username}" has no active identity.`);
    }

    const credential = credentialByIdentity.get(identityId);
    const user = usersResult.rows.find((row) => row.id === userId);
    if (
      !credential ||
      credential.status !== 'active' ||
      !/^\$2[aby]\$\d\d\$/.test(credential.secretHash) ||
      !user ||
      credential.secretHash !== user.passwordHash
    ) {
      blockers.push(
        `Existing account "${account.specification.username}" has missing, inactive, or inconsistent password-hash state.`,
      );
    }
    if (account.directPermissionCount > 0) {
      blockers.push(
        `Existing account "${account.specification.username}" has direct permission assignments; the seed will not rewrite them.`,
      );
    }

    const usernameIdentifier = loginIdentifierByValue.get(`username:${account.specification.username}`);
    const emailIdentifier = loginIdentifierByValue.get(`email:${account.specification.email}`);
    for (const identifier of [usernameIdentifier, emailIdentifier]) {
      if (
        !identifier ||
        !identifier.isActive ||
        identifier.tenantId !== tenantId ||
        identifier.userId !== userId ||
        identifier.identityId !== identityId
      ) {
        blockers.push(
          `Existing account "${account.specification.username}" has conflicting login-identifier ownership.`,
        );
        break;
      }
    }
  }

  for (const account of accounts.filter(({ action }) => action === 'create')) {
    for (const identifier of [
      loginIdentifierByValue.get(`username:${account.specification.username}`),
      loginIdentifierByValue.get(`email:${account.specification.email}`),
    ]) {
      if (identifier) {
        blockers.push(
          `The username or email for "${account.specification.username}" is already registered to another identity.`,
        );
        break;
      }
    }
  }

  const identityLoginIdentifiersResult =
    identityIds.length > 0
      ? await client.query<{ identityId: string; tenantId: string | null }>(
          `SELECT identity_id AS "identityId", tenant_id AS "tenantId"
             FROM auth_login_identifiers
            WHERE identity_id = ANY($1::uuid[])`,
          [identityIds],
        )
      : { rows: [] };
  for (const row of identityLoginIdentifiersResult.rows) {
    if (row.tenantId !== tenantId) {
      blockers.push('An existing account identity has a login identifier associated with another tenant.');
      break;
    }
  }

  const userRoleResult =
    assignedUserIds.size > 0
      ? await client.query<{ userId: string; roleId: string; code: string; name: string }>(
          `SELECT ur.user_id AS "userId", ur.role_id AS "roleId", r.code, r.name
             FROM user_roles ur
             JOIN roles r ON r.id = ur.role_id AND r.tenant_id = ur.tenant_id
            WHERE ur.tenant_id = $1 AND ur.user_id = ANY($2::uuid[])`,
          [tenantId, [...assignedUserIds]],
        )
      : { rows: [] };
  const roleUsersResult =
    roleIds.length > 0
      ? await client.query<{ roleId: string; userId: string; username: string }>(
          `SELECT ur.role_id AS "roleId", ur.user_id AS "userId", u.username
             FROM user_roles ur
             JOIN users u ON u.id = ur.user_id AND u.tenant_id = ur.tenant_id
            WHERE ur.tenant_id = $1 AND ur.role_id = ANY($2::uuid[])`,
          [tenantId, roleIds],
        )
      : { rows: [] };

  const permissionCatalogResult = await client.query<{
    id: string;
    permissionKey: string;
    scope: string;
    resource: string;
  }>(
    `SELECT id, permission_key AS "permissionKey", scope::text AS scope, resource
       FROM permissions
      WHERE scope <> 'global'
      ORDER BY permission_key`,
  );
  const permissionCatalog = permissionCatalogResult.rows.filter(({ permissionKey, scope }) =>
    isMagodTenantPermission(permissionKey, scope),
  );
  if (permissionCatalog.length === 0) {
    blockers.push(
      'The existing permission catalog has no tenant-scoped permissions; no catalog entries will be invented.',
    );
  }

  const rolePermissionsResult =
    roleIds.length > 0
      ? await client.query<{ roleId: string; permissionKey: string; scope: string }>(
          `SELECT rp.role_id AS "roleId", p.permission_key AS "permissionKey", p.scope::text AS scope
             FROM role_permissions rp
             JOIN permissions p ON p.id = rp.permission_id
            WHERE rp.tenant_id = $1 AND rp.role_id = ANY($2::uuid[])`,
          [tenantId, roleIds],
        )
      : { rows: [] };
  const tenantAdministratorRole = roles.find(({ specification }) => specification.roleCode === 'tenant_admin');
  const tenantAdministratorPermissions = tenantAdministratorRole?.id
    ? rolePermissionsResult.rows.filter(({ roleId }) => roleId === tenantAdministratorRole.id)
    : [];
  const expectedPermissionKeys = new Set(permissionCatalog.map(({ permissionKey }) => permissionKey));
  const tenantAdministratorGlobalPermissions = tenantAdministratorPermissions
    .filter(({ scope }) => scope === 'global')
    .map(({ permissionKey }) => permissionKey);
  const tenantAdministratorExtraPermissions = tenantAdministratorPermissions
    .filter(({ permissionKey }) => !expectedPermissionKeys.has(permissionKey))
    .map(({ permissionKey }) => permissionKey);
  if (tenantAdministratorGlobalPermissions.length > 0 || tenantAdministratorExtraPermissions.length > 0) {
    blockers.push('Tenant Administrator has permissions outside the tenant-scoped catalog; manual review is required.');
  }
  const tenantAdministratorAssignedKeys = new Set(
    tenantAdministratorPermissions.map(({ permissionKey }) => permissionKey),
  );
  const tenantAdministratorMissingPermissions = permissionCatalog
    .filter(({ permissionKey }) => !tenantAdministratorAssignedKeys.has(permissionKey))
    .map(({ permissionKey }) => permissionKey);
  const otherRolePermissionCount = roles
    .filter(({ specification }) => specification.roleCode !== 'tenant_admin')
    .reduce(
      (count, role) =>
        count + (role.id ? rolePermissionsResult.rows.filter(({ roleId }) => roleId === role.id).length : 0),
      0,
    );
  const tenantAdministratorAssignments = tenantAdministratorRole?.id
    ? roleUsersResult.rows.filter(({ roleId }) => roleId === tenantAdministratorRole.id)
    : [];
  const tenantAdministratorUserId = accounts.find(
    ({ specification }) => specification.roleCode === 'tenant_admin',
  )?.userId;
  if (
    tenantAdministratorMissingPermissions.length > 0 &&
    tenantAdministratorAssignments.some(({ userId }) => userId !== tenantAdministratorUserId)
  ) {
    blockers.push(
      'Tenant Administrator role is shared with other users and is missing permissions; granting them would elevate unrelated accounts.',
    );
  }

  for (const role of roles.filter(({ specification }) => specification.roleCode !== 'tenant_admin')) {
    const assigned = role.id ? rolePermissionsResult.rows.filter(({ roleId }) => roleId === role.id) : [];
    if (assigned.length > 0) {
      blockers.push(
        `Role "${role.specification.roleName}" already has permission assignments; the seed will not remove or change them.`,
      );
    }
  }
  const roleAssignmentByUser = new Map<string, typeof userRoleResult.rows>();
  for (const row of userRoleResult.rows) {
    const assignments = roleAssignmentByUser.get(row.userId) ?? [];
    assignments.push(row);
    roleAssignmentByUser.set(row.userId, assignments);
  }
  for (const account of accounts) {
    if (!account.userId) continue;
    const expectedRoleId = roleIdByCode.get(account.specification.roleCode);
    const assignments = roleAssignmentByUser.get(account.userId) ?? [];
    if (assignments.length > 1 || (assignments.length === 1 && assignments[0]?.roleId !== expectedRoleId)) {
      blockers.push(
        `Existing account "${account.specification.username}" has an unexpected role assignment; it will not be overwritten.`,
      );
    }
    account.assignedRole =
      assignments.length === 1 && assignments[0]?.roleId === expectedRoleId
        ? account.specification.roleName
        : assignments.length === 0
          ? 'will assign'
          : assignments.map(({ name }) => name).join(', ');
  }

  const rolePermissionIndex = await client.query<{ isUnique: boolean }>(
    `SELECT i.indisunique AS "isUnique"
       FROM pg_index i
      WHERE i.indexrelid = to_regclass('public.idx_role_permissions_tenant_role')`,
  );
  if (rolePermissionIndex.rows[0]?.isUnique) {
    blockers.push(
      'The database has a unique tenant/role permission index that prevents assigning multiple permissions to one role.',
    );
  }

  for (const account of accounts) {
    if (account.action !== 'create') continue;
    const passwordPlan = planInitialPassword(false, passwords[account.specification.passwordVariable], policy);
    if (passwordPlan.action === 'missing') {
      blockers.push(
        `${account.specification.passwordVariable} is required to create "${account.specification.username}".`,
      );
    } else if (passwordPlan.action === 'invalid') {
      blockers.push(
        `${account.specification.passwordVariable} does not meet the configured password policy: ${passwordPlan.issues.join(' ')}`,
      );
    }
  }

  return {
    tenant,
    branches,
    roles,
    accounts,
    permissionCatalogCount: permissionCatalog.length,
    tenantAdministratorAssignedCount: tenantAdministratorPermissions.length,
    tenantAdministratorMissingPermissions,
    tenantAdministratorGlobalPermissions,
    roleManagementPermissionKeys: permissionCatalog
      .filter(({ resource }) => ['user', 'role', 'role_permission', 'permission'].includes(resource))
      .map(({ permissionKey }) => permissionKey),
    otherRolePermissionCount,
    blockers,
  };
}

function buildReport(plan: SeedPlan, passwords: Record<string, string | undefined>, mode: SeedMode) {
  return {
    mode,
    databaseTarget: {
      database: 'newerp',
      host: '127.0.0.1',
      port: 5432,
      runtimeRole: 'erp_app',
      platformRole: 'erp_platform_executor',
      verified: true,
    },
    tenant: plan.tenant
      ? {
          id: plan.tenant.id,
          legalName: plan.tenant.name,
          displayName: plan.tenant.displayName,
          slug: plan.tenant.slug,
          subdomain: plan.tenant.subdomain,
          status: plan.tenant.status,
        }
      : null,
    branches: plan.branches.map(({ specification, action, id, code, status }) => ({
      name: specification.name,
      code: code ?? specification.code,
      address: specification.address,
      state:
        action === 'create'
          ? 'will-create'
          : action === 'complete-address'
            ? 'will-complete-bootstrap-address'
            : 'existing',
      id,
      status,
    })),
    accounts: plan.accounts.map(
      ({ specification, action, userId, status, assignedRole, branchAccess, passwordConfigured }) => ({
        role: specification.roleName,
        username: specification.username,
        email: specification.email,
        state: action === 'create' ? 'will-create' : 'existing',
        userId,
        status,
        assignedRole: assignedRole ?? 'will assign',
        branchAccess,
        passwordConfigured,
        passwordBehavior: action === 'create' ? 'set only when creating' : 'existing password is preserved',
      }),
    ),
    permissions: {
      tenantScopedCatalogCount: plan.permissionCatalogCount,
      tenantAdministratorAssignedCount: plan.tenantAdministratorAssignedCount,
      tenantAdministratorMissingCount: plan.tenantAdministratorMissingPermissions.length,
      tenantAdministratorMissingKeys: plan.tenantAdministratorMissingPermissions,
      tenantAdministratorGlobalKeys: plan.tenantAdministratorGlobalPermissions,
      roleAndUserAdministrationKeys: plan.roleManagementPermissionKeys,
      otherRolesHaveNoPermissions: plan.otherRolePermissionCount === 0,
    },
    readyToApply: plan.blockers.length === 0,
    blockers: plan.blockers,
    branchAccessPolicy: 'The seed adds no branch grants; existing access from official tenant bootstrap is preserved.',
  };
}

async function inspectDatabaseTarget(runtimePool: Pool, platformPool: Pool): Promise<void> {
  const inspect = async (pool: Pool) => {
    const result = await pool.query<{
      database: string;
      role: string;
      versionNumber: string;
      serverAddress: string | null;
      serverPort: number | null;
    }>(
      `SELECT current_database() AS database, current_user AS role,
              current_setting('server_version_num') AS "versionNumber",
              inet_server_addr()::text AS "serverAddress", inet_server_port() AS "serverPort"`,
    );
    const row = result.rows[0];
    if (!row) throw new Error('Unable to verify the connected PostgreSQL target.');
    return row;
  };

  const [runtime, platform] = await Promise.all([inspect(runtimePool), inspect(platformPool)]);
  if (
    runtime.database !== 'newerp' ||
    platform.database !== 'newerp' ||
    runtime.role !== 'erp_app' ||
    platform.role !== 'erp_platform_executor' ||
    Number(runtime.versionNumber) < 180000 ||
    Number(runtime.versionNumber) >= 190000 ||
    Number(platform.versionNumber) < 180000 ||
    Number(platform.versionNumber) >= 190000 ||
    !runtime.serverAddress ||
    !platform.serverAddress ||
    !runtime.serverPort ||
    !platform.serverPort ||
    runtime.serverAddress !== platform.serverAddress ||
    runtime.serverPort !== platform.serverPort
  ) {
    throw new Error('Runtime and platform connections did not verify as the same PostgreSQL 18 newerp target.');
  }
}

async function applySeedPlan(
  client: PoolClient,
  plan: SeedPlan,
  passwords: Record<string, string | undefined>,
  policy: PasswordPolicy,
): Promise<void> {
  if (plan.blockers.length > 0) {
    throw new Error(`Magod seed is blocked: ${plan.blockers.join(' ')}`);
  }

  const hashes = new Map<string, string>();
  const passwordHasher = new BcryptPasswordHasher();
  for (const account of plan.accounts.filter(({ action }) => action === 'create')) {
    const password = passwords[account.specification.passwordVariable];
    const passwordPlan = planInitialPassword(false, password, policy);
    if (passwordPlan.action !== 'set' || password === undefined) {
      throw new Error(
        `A valid ${account.specification.passwordVariable} is required before any records can be created.`,
      );
    }
    hashes.set(account.specification.username, await passwordHasher.hash(password));
  }

  const tenantId = plan.tenant?.id;
  if (!tenantId) throw new Error('The provisioned tenant could not be verified.');

  for (const branch of plan.branches.filter(({ action }) => action === 'create')) {
    await client.query(
      `INSERT INTO branches (id, tenant_id, code, name, status, address_line1, timezone)
       VALUES ($1, $2, $3, $4, 'active', $5, $6)`,
      [
        uuidV7(),
        tenantId,
        branch.specification.code,
        branch.specification.name,
        branch.specification.address,
        plan.tenant?.timezone ?? 'UTC',
      ],
    );
  }

  for (const branch of plan.branches.filter(({ action }) => action === 'complete-address')) {
    if (!branch.id || !branch.code) {
      throw new Error(`The default bootstrap branch "${branch.specification.name}" could not be identified.`);
    }
    const result = await client.query(
      `UPDATE branches
          SET address_line1 = $1
        WHERE id = $2
          AND tenant_id = $3
          AND code = $4
          AND name = $5
          AND status = 'active'
          AND is_deleted = false
          AND is_default = true
          AND is_head_office = true
          AND NULLIF(BTRIM(address_line1), '') IS NULL
          AND NULLIF(BTRIM(address_line2), '') IS NULL
          AND NULLIF(BTRIM(city), '') IS NULL
          AND NULLIF(BTRIM(district), '') IS NULL
          AND NULLIF(BTRIM(state), '') IS NULL
          AND NULLIF(BTRIM(country), '') IS NULL
          AND NULLIF(BTRIM(postal_code), '') IS NULL
        RETURNING id`,
      [branch.specification.address, branch.id, tenantId, branch.code, branch.specification.name],
    );
    if (result.rowCount !== 1) {
      throw new Error(
        `The default bootstrap branch "${branch.specification.name}" changed before its address could be completed.`,
      );
    }
  }

  const roleIdByCode = new Map<string, string>();
  for (const role of plan.roles) {
    const id = role.id ?? uuidV7();
    roleIdByCode.set(role.specification.roleCode, id);
    if (role.action === 'create') {
      await client.query(
        `INSERT INTO roles (id, tenant_id, code, name, is_system)
         VALUES ($1, $2, $3, $4, false)`,
        [id, tenantId, role.specification.roleCode, role.specification.roleName],
      );
    }
  }

  const userIdByUsername = new Map<string, string>();
  for (const account of plan.accounts) {
    if (account.action === 'existing' && account.userId) {
      userIdByUsername.set(account.specification.username, account.userId);
      continue;
    }
    const passwordHash = hashes.get(account.specification.username);
    if (!passwordHash)
      throw new Error(`No initial password hash was prepared for "${account.specification.username}".`);
    const userId = uuidV7();
    const userResult = await client.query<{ identityId: string }>(
      `INSERT INTO users (id, tenant_id, username, email, password_hash, status)
       VALUES ($1, $2, $3, $4, $5, 'active')
       RETURNING identity_id AS "identityId"`,
      [userId, tenantId, account.specification.username, account.specification.email, passwordHash],
    );
    const identityId = userResult.rows[0]?.identityId;
    if (!identityId)
      throw new Error(`The database did not create an identity for "${account.specification.username}".`);
    await client.query(
      `INSERT INTO tenant_memberships (identity_id, tenant_id, status, activated_at)
       VALUES ($1, $2, 'active', NOW())`,
      [identityId, tenantId],
    );
    userIdByUsername.set(account.specification.username, userId);
  }

  for (const account of plan.accounts) {
    const userId = userIdByUsername.get(account.specification.username);
    const roleId = roleIdByCode.get(account.specification.roleCode);
    if (!userId || !roleId)
      throw new Error(`Unable to resolve the requested role assignment for "${account.specification.username}".`);
    const alreadyAssigned = account.assignedRole === account.specification.roleName && account.action === 'existing';
    if (!alreadyAssigned) {
      await client.query(
        `INSERT INTO user_roles (tenant_id, user_id, role_id)
         VALUES ($1, $2, $3)`,
        [tenantId, userId, roleId],
      );
    }
  }

  const tenantAdministratorRoleId = roleIdByCode.get('tenant_admin');
  if (!tenantAdministratorRoleId) throw new Error('The Tenant Administrator role could not be resolved.');
  await client.query(
    `INSERT INTO role_permissions (tenant_id, role_id, permission_id)
     SELECT $1, $2, p.id
       FROM permissions p
      WHERE p.scope <> 'global'
        AND p.permission_key <> ALL($3::text[])
     ON CONFLICT (role_id, permission_id, tenant_id) DO NOTHING`,
    [tenantId, tenantAdministratorRoleId, platformTenantAdministrationPermissionKeys],
  );
}

function assertFullySeeded(plan: SeedPlan): void {
  const incompleteBranches = plan.branches.filter(({ action }) => action !== 'existing');
  const incompleteRoles = plan.roles.filter(({ action }) => action !== 'existing');
  const incompleteAccounts = plan.accounts.filter(({ action }) => action !== 'existing');
  const accountsWithoutRoles = plan.accounts.filter(
    ({ assignedRole, specification }) => assignedRole !== specification.roleName,
  );
  if (
    incompleteBranches.length > 0 ||
    incompleteRoles.length > 0 ||
    incompleteAccounts.length > 0 ||
    accountsWithoutRoles.length > 0 ||
    plan.tenantAdministratorMissingPermissions.length > 0 ||
    plan.blockers.length > 0
  ) {
    throw new Error('Post-seed verification did not match the requested Magod tenant state.');
  }
}

function safeErrorMessage(error: unknown, env: NodeJS.ProcessEnv): string {
  let message = error instanceof Error ? error.message : 'Unexpected Magod seed failure.';
  for (const [name, value] of Object.entries(env)) {
    if (!value || (!name.includes('PASSWORD') && !name.includes('SECRET') && !name.endsWith('_URL'))) continue;
    message = message.replaceAll(value, '[redacted]');
    if (name.endsWith('_URL')) {
      try {
        const url = new URL(value);
        if (url.password) {
          message = message.replaceAll(url.password, '[redacted]');
          const decodedPassword = decodeURIComponent(url.password);
          if (decodedPassword) message = message.replaceAll(decodedPassword, '[redacted]');
        }
      } catch {
        message = message.replaceAll(value, '[redacted]');
      }
    }
  }
  return message.replace(/postgres(?:ql)?:\/\/[^\s'")]+/gi, '[redacted PostgreSQL URL]');
}

async function main(): Promise<void> {
  const mode = resolveSeedMode(process.argv.slice(2));
  assertSeedExecutionEnvironment(process.env);
  loadLocalEnvironment('development');
  assertSeedExecutionEnvironment(process.env);

  const config = provisioningConfigFromEnv(process.env);
  const passwordPolicy = passwordPolicyFromEnvironment(process.env);
  const passwords = Object.fromEntries(passwordVariables.map((name) => [name, process.env[name]])) as Record<
    string,
    string | undefined
  >;

  const runtimePool = createDatabasePoolFromUrl(config.runtimeUrl, {
    sslMode: config.sslMode,
    certificateAuthority: config.sslCa,
    applicationName: 'magod-custom-tenant-seed',
  });
  const platformPool = createDatabasePoolFromUrl(config.platformUrl, {
    sslMode: config.sslMode,
    certificateAuthority: config.sslCa,
    applicationName: 'magod-custom-tenant-seed-platform',
  });

  try {
    await inspectDatabaseTarget(runtimePool, platformPool);
    const provisionedTenant = await findProvisionedTenant(platformPool);
    if (mode === 'dry-run') {
      const plan = await withTenantContext(runtimePool, 'app.current_tenant_id', provisionedTenant.id, (client) =>
        inspectSeedPlan(client, platformPool, provisionedTenant.id, passwords, passwordPolicy),
      );
      console.log(JSON.stringify(buildReport(plan, passwords, mode), null, 2));
      if (plan.blockers.length > 0) process.exitCode = 1;
      return;
    }

    const verifiedPlan = await withTenantContext(
      runtimePool,
      'app.current_tenant_id',
      provisionedTenant.id,
      async (client) => {
        const plan = await inspectSeedPlan(client, platformPool, provisionedTenant.id, passwords, passwordPolicy);
        await applySeedPlan(client, plan, passwords, passwordPolicy);
        const after = await inspectSeedPlan(client, platformPool, provisionedTenant.id, passwords, passwordPolicy);
        assertFullySeeded(after);
        return after;
      },
    );
    console.log(JSON.stringify(buildReport(verifiedPlan, passwords, mode), null, 2));
  } finally {
    await Promise.all([runtimePool.end(), platformPool.end()]);
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  main().catch((error: unknown) => {
    console.error('Magod custom tenant seed failed:', safeErrorMessage(error, process.env));
    process.exitCode = 1;
  });
}
