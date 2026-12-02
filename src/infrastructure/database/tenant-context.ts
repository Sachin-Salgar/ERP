import { validate as isUuid } from 'uuid';
import type { Pool, PoolClient } from 'pg';

import type { TenantContext, TenantContextProvider } from '../../domain/contracts/tenant-context.js';
import { TenantContextError } from '../../domain/errors.js';
import { getTransactionContext, setTransactionTenant } from './transaction-context.js';

export class PostgresTenantContextProvider implements TenantContextProvider {
  constructor(
    private readonly pool: Pool,
    private readonly tenantContextKey: string,
  ) {}

  async getCurrentTenantId(): Promise<string | undefined> {
    const result = await this.pool.query('SELECT current_setting($1, true) AS tenant_id', [this.tenantContextKey]);
    const tenantId = result.rows[0]?.tenant_id as string | undefined;
    return tenantId || undefined;
  }

  async getCurrentTenantContext(): Promise<TenantContext | undefined> {
    const tenantId = await this.getCurrentTenantId();
    if (!tenantId) {
      return undefined;
    }

    return { tenantId };
  }

  async setTenantContext(tenantId: string, context?: Partial<TenantContext>): Promise<void> {
    if (!isUuid(tenantId)) {
      throw new TenantContextError(`The tenant identifier is not a valid UUID: ${tenantId}`);
    }

    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await setTenantSettingsForClient(client, this.tenantContextKey, tenantId, context);
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }

  async withTenantContext<T>(
    tenantId: string,
    callback: (client: PoolClient) => Promise<T>,
    context?: Partial<TenantContext>,
  ): Promise<T> {
    return withTenantContext(this.pool, this.tenantContextKey, tenantId, callback, context);
  }

  async clearTenantContext(): Promise<void> {
    const safeKey = this.tenantContextKey.replace(/"/g, '""');
    await this.pool.query(`RESET "${safeKey}"`);
  }
}

export async function clearTenantContextSettings(pool: Pool, tenantContextKey: string): Promise<void> {
  const transaction = getTransactionContext();
  if (transaction) {
    await clearTenantContextSettingsForClient(transaction.client, tenantContextKey);
    return;
  }

  const client = await pool.connect();
  try {
    await clearTenantContextSettingsForClient(client, tenantContextKey);
  } finally {
    client.release();
  }
}

export async function clearTenantContextSettingsForClient(client: PoolClient, tenantContextKey: string): Promise<void> {
  for (const settingKey of [
    tenantContextKey,
    `${tenantContextKey}_context`,
    `${tenantContextKey}_user_id`,
  ]) {
    const safeSettingKey = settingKey.replace(/"/g, '""');
    await client.query(`RESET "${safeSettingKey}"`).catch(() => undefined);
  }
}

async function setTenantSettingsForClient(
  client: PoolClient,
  tenantContextKey: string,
  tenantId: string,
  context?: Partial<TenantContext>,
): Promise<void> {
  await client.query('SELECT set_config($1, $2, true)', [tenantContextKey, tenantId]);

  if (!context) {
    return;
  }

  await client.query('SELECT set_config($1, $2, true)', [
    `${tenantContextKey}_context`,
    JSON.stringify(context),
  ]);
  const contextEntries: Array<[string, string | null]> = [[`${tenantContextKey}_user_id`, context.userId ?? null]];

  for (const [settingKey, rawValue] of contextEntries) {
    if (rawValue === null || rawValue === undefined || rawValue.trim() === '') {
      await client.query('SELECT set_config($1, NULL, true)', [settingKey]);
      continue;
    }
    await client.query('SELECT set_config($1, $2, true)', [settingKey, rawValue]);
  }
}

export async function withTenantContext<T>(
  pool: Pool,
  tenantContextKey: string,
  tenantId: string,
  callback: (client: PoolClient) => Promise<T>,
  context?: Partial<TenantContext>,
): Promise<T> {
  if (!isUuid(tenantId)) {
    throw new TenantContextError(`The tenant identifier is not a valid UUID: ${tenantId}`);
  }

  const transaction = getTransactionContext();
  if (transaction) {
    setTransactionTenant(tenantId);
    const settingKeys = [
      tenantContextKey,
      `${tenantContextKey}_context`,
      `${tenantContextKey}_user_id`,
    ];
    const previousSettings = await transaction.client.query<{
      settingKey: string;
      settingValue: string | null;
    }>(
      `SELECT setting_key AS "settingKey",
              current_setting(setting_key, true) AS "settingValue"
         FROM unnest($1::text[]) AS settings(setting_key)`,
      [settingKeys],
    );
    const previousValues = new Map(
      previousSettings.rows.map((row) => [row.settingKey, row.settingValue]),
    );

    await setTenantSettingsForClient(transaction.client, tenantContextKey, tenantId, context);
    const restoreSettings = async () => {
      for (const settingKey of settingKeys) {
        const previousValue = previousValues.get(settingKey);
        if (previousValue === null || previousValue === undefined) {
          await transaction.client.query('SELECT set_config($1, NULL, true)', [settingKey]);
        } else {
          await transaction.client.query('SELECT set_config($1, $2, true)', [settingKey, previousValue]);
        }
      }
    };

    let result: T;
    try {
      result = await callback(transaction.client);
    } catch (callbackError) {
      try {
        await restoreSettings();
      } catch (restoreError) {
        throw new AggregateError(
          [callbackError, restoreError],
          'Tenant context callback failed and tenant settings could not be restored.',
        );
      }
      throw callbackError;
    }
    await restoreSettings();
    return result;
  }

  const client = await pool.connect();

  try {
    await client.query('BEGIN');
    await setTenantSettingsForClient(client, tenantContextKey, tenantId, context);
    const result = await callback(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    await clearTenantContextSettingsForClient(client, tenantContextKey).catch(() => undefined);
    client.release();
  }
}
