import { describe, expect, it, vi } from 'vitest';
import type { Pool } from 'pg';

import { SecurityAdministrationService } from '../../src/application/services/security-administration-service.js';

describe('SecurityAdministrationService audit export', () => {
  it('rejects invalid limit and date ranges', async () => {
    const pool = { connect: vi.fn() } as unknown as Pool;
    const service = new SecurityAdministrationService({} as never, pool, 'app.current_tenant_id');

    await expect(
      service.exportAuditLogs('11111111-1111-4111-8111-111111111111', {
        limit: 101,
        order: 'desc',
      }),
    ).rejects.toThrow('limit must be between 1 and 100');

    await expect(
      service.exportAuditLogs('11111111-1111-4111-8111-111111111111', {
        limit: 20,
        order: 'desc',
        from: new Date('2026-12-02T00:00:00.000Z'),
        to: new Date('2026-12-01T00:00:00.000Z'),
      }),
    ).rejects.toThrow('from must be earlier');
  });
});
