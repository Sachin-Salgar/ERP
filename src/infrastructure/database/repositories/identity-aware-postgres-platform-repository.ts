import type { Pool } from 'pg';

import type { LoginCandidate } from '../../../domain/contracts/repositories.js';
import { PostgresPlatformRepository } from './postgres-platform-repository.js';

/**
 * Adds the deployment-independent login lookup used to resolve a single tenant account.
 *
 * This lookup returns only candidate user/tenant identities. Password verification and all
 * tenant-owned user reads continue through PostgresPlatformRepository under RLS tenant context.
 */
export class IdentityAwarePostgresPlatformRepository extends PostgresPlatformRepository {
  constructor(pool: Pool, tenantContextKey = 'app.current_tenant_id', platformPool: Pool = pool) {
    super(pool, tenantContextKey, platformPool);
    this.poolForIdentityLookup = pool;
  }

  private readonly poolForIdentityLookup: Pool;

  async findLoginCandidates(identifier: string): Promise<LoginCandidate[]> {
    const normalized = identifier.trim();
    if (!normalized) {
      return [];
    }

    const client = await this.poolForIdentityLookup.connect();

    try {
      const result = await client.query<LoginCandidate>(
        `SELECT i.user_id as "userId", i.tenant_id as "tenantId", i.identity_id as "identityId"
          FROM auth_login_identifiers i
          WHERE i.is_active = true
            AND i.identity_id IS NOT NULL
            AND i.identifier = $1::citext
          ORDER BY i.tenant_id, i.user_id`,
        [normalized],
      );

      return result.rows;
    } finally {
      client.release();
    }
  }
}
