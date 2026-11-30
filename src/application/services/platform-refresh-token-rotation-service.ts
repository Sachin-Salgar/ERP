import type { Pool } from 'pg';

import { UnauthorizedError } from '../../domain/errors.js';
import type { TokenService } from '../contracts/security.js';

export interface PlatformRefreshRotationResult {
  accessToken: string;
  refreshToken: string;
  accessTokenExpiresAt: Date;
  user: {
    id: string;
    tenantId: null;
    defaultBranchId: null;
    username: string;
    email: string;
    status: string;
  };
}

type RotationOutcome =
  | { kind: 'rotated'; result: PlatformRefreshRotationResult }
  | { kind: 'reused' }
  | { kind: 'invalid' };

export class PlatformRefreshTokenRotationService {
  constructor(
    private readonly pool: Pool,
    private readonly tokenService: TokenService,
  ) {}

  async rotate(refreshToken: string): Promise<PlatformRefreshRotationResult> {
    const claims = this.tokenService.verifyRefreshToken(refreshToken);
    if (
      claims.contextType !== 'platform' ||
      claims.tenantId !== null ||
      !claims.membershipId
    ) {
      throw new UnauthorizedError('Platform refresh token is invalid or expired.');
    }

    const oldHash = this.tokenService.hashTokenValue(refreshToken);
    const client = await this.pool.connect();
    let outcome: RotationOutcome = { kind: 'invalid' };

    try {
      await client.query('BEGIN');
      await client.query("SELECT set_config('app.platform_session_enabled', 'true', true)");

      const sessionResult = await client.query<{
        id: string;
        identity_id: string;
        platform_membership_id: string;
        refresh_token_hash: string;
        is_active: boolean;
        expires_at: Date;
      }>(
        `SELECT id, identity_id, platform_membership_id, refresh_token_hash, is_active, expires_at
           FROM user_sessions
          WHERE id = $1
            AND context_type = 'platform'
            AND identity_id = $2
            AND platform_membership_id = $3
          FOR UPDATE`,
        [claims.sessionId, claims.sub, claims.membershipId],
      );
      const session = sessionResult.rows[0];

      if (!session) {
        outcome = { kind: 'invalid' };
      } else if (session.refresh_token_hash !== oldHash) {
        const replay = await client.query(
          `SELECT 1
             FROM platform_refresh_token_history
            WHERE session_id = $1 AND token_hash = $2
            LIMIT 1`,
          [session.id, oldHash],
        );

        if ((replay.rowCount ?? 0) > 0) {
          if (session.is_active) {
            await client.query(
              `UPDATE user_sessions
                  SET is_active = false,
                      revoked_at = COALESCE(revoked_at, NOW()),
                      termination_reason = 'refresh_token_reuse',
                      updated_at = NOW(),
                      version = version + 1
                WHERE id = $1 AND context_type = 'platform'`,
              [session.id],
            );
          }
          outcome = { kind: 'reused' };
        }
      } else if (!session.is_active || new Date(session.expires_at).getTime() <= Date.now()) {
        outcome = { kind: 'invalid' };
      } else {
        const membershipResult = await client.query<{
          id: string;
          identity_id: string;
          status: string;
          identity_status: string;
        }>(
          `SELECT pm.id,
                  pm.identity_id,
                  pm.status,
                  i.status AS identity_status
             FROM platform_memberships pm
             JOIN identities i ON i.id = pm.identity_id
            WHERE pm.id = $1
              AND pm.identity_id = $2
              AND pm.status = 'active'
              AND i.status = 'active'
            FOR SHARE OF pm, i`,
          [session.platform_membership_id, session.identity_id],
        );

        if (membershipResult.rowCount !== 1) {
          await client.query(
            `UPDATE user_sessions
                SET is_active = false,
                    revoked_at = COALESCE(revoked_at, NOW()),
                    termination_reason = 'platform_membership_inactive',
                    updated_at = NOW(),
                    version = version + 1
              WHERE id = $1 AND context_type = 'platform'`,
            [session.id],
          );
          outcome = { kind: 'invalid' };
        } else {
          const newRefreshToken = this.tokenService.createRefreshToken({
            userId: session.identity_id,
            identityId: session.identity_id,
            tenantId: null,
            sessionId: session.id,
            contextType: 'platform',
            membershipId: session.platform_membership_id,
            expiresInSeconds: 60 * 60 * 24 * 14,
          });
          const newHash = this.tokenService.hashTokenValue(newRefreshToken);
          const consumedAt = new Date();

          const historyInsert = await client.query(
            `INSERT INTO platform_refresh_token_history
              (session_id, identity_id, token_hash, replaced_by_hash, consumed_at)
             VALUES ($1, $2, $3, $4, $5)
             ON CONFLICT (session_id, token_hash) DO NOTHING`,
            [session.id, session.identity_id, oldHash, newHash, consumedAt],
          );

          if ((historyInsert.rowCount ?? 0) !== 1) {
            await client.query(
              `UPDATE user_sessions
                  SET is_active = false,
                      revoked_at = COALESCE(revoked_at, NOW()),
                      termination_reason = 'refresh_token_reuse',
                      updated_at = NOW(),
                      version = version + 1
                WHERE id = $1 AND context_type = 'platform'`,
              [session.id],
            );
            outcome = { kind: 'reused' };
          } else {
            const update = await client.query(
              `UPDATE user_sessions
                  SET refresh_token_hash = $1,
                      last_activity_at = $2,
                      updated_at = $2,
                      version = version + 1
                WHERE id = $3
                  AND context_type = 'platform'
                  AND refresh_token_hash = $4
                  AND is_active = true`,
              [newHash, consumedAt, session.id, oldHash],
            );

            if ((update.rowCount ?? 0) !== 1) {
              throw new Error('Platform refresh rotation lost its session lock invariant');
            }

            const identityResult = await client.query<{
              id: string;
              username: string | null;
              email: string | null;
              status: string;
            }>(
              `SELECT x.id,
                      MAX(CASE WHEN li.identifier_type = 'username' THEN li.identifier::text END) AS username,
                      MAX(CASE WHEN li.identifier_type = 'email' THEN li.identifier::text END) AS email,
                      x.status
                 FROM identities x
                 LEFT JOIN auth_login_identifiers li
                   ON li.identity_id = x.id AND li.is_active = true
                WHERE x.id = $1 AND x.status = 'active'
                GROUP BY x.id, x.status`,
              [session.identity_id],
            );

            if (identityResult.rowCount !== 1) {
              outcome = { kind: 'invalid' };
            } else {
              const accessTokenExpiresAt = new Date(Date.now() + 60 * 60 * 1000);
              const accessToken = this.tokenService.createAccessToken({
                userId: session.identity_id,
                identityId: session.identity_id,
                tenantId: null,
                sessionId: session.id,
                contextType: 'platform',
                membershipId: session.platform_membership_id,
                expiresInSeconds: 60 * 60,
              });
              outcome = {
                kind: 'rotated',
                result: {
                  accessToken,
                  refreshToken: newRefreshToken,
                  accessTokenExpiresAt,
                  user: {
                    id: identityResult.rows[0].id,
                    tenantId: null,
                    defaultBranchId: null,
                    username: identityResult.rows[0].username ?? '',
                    email: identityResult.rows[0].email ?? '',
                    status: identityResult.rows[0].status,
                  },
                },
              };
            }
          }
        }
      }

      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }

    if (outcome.kind === 'rotated') return outcome.result;
    if (outcome.kind === 'reused') {
      throw new UnauthorizedError('Platform refresh token reuse detected. The session has been revoked.');
    }
    throw new UnauthorizedError('Platform session is invalid, expired, or revoked.');
  }
}
