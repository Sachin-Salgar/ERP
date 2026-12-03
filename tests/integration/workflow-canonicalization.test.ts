import { afterAll, describe, expect, it } from 'vitest';
import { v7 as uuidV7 } from 'uuid';
import { PostgresWorkflowRepository } from '../../src/infrastructure/database/repositories/postgres-workflow-repository.js';
import {
  closeFixture,
  enableTenantModulesForFixture,
  fixture,
  headers,
  login,
} from './authorization-proof-fixtures.js';

describe('Canonical Workflow/BPM enforcement', () => {
  let value: Awaited<ReturnType<typeof fixture>>;

  afterAll(async () => {
    if (value) await closeFixture(value);
  });

  it('does not expose legacy module-local approval endpoints or permissions', async () => {
    value = await fixture();
    const token = await login(value.app, value.tenantASeed, value.tenantA.tenantId);
    const h = headers(token, value.tenantA.tenantId);
    const id = '00000000-0000-7000-8000-000000000001';

    for (const url of [
      `/api/v1/purchase/requisitions/${id}/approve`,
      `/api/v1/purchase/requisitions/${id}/reject`,
      `/api/v1/purchase/purchase-orders/${id}/approve`,
      `/api/v1/purchase/purchase-orders/${id}/reject`,
      `/api/v1/purchase/receipts/${id}/workflow`,
      `/api/v1/sales/returns/${id}/approve`,
      `/api/v1/sales/returns/${id}/reject`,
    ]) {
      expect([400, 403, 404]).toContain(
        (await value.app.inject({ method: 'POST', url, headers: h, payload: {} })).statusCode,
      );
    }

    const keys = (
      await value.adminPool.query(
        `SELECT permission_key FROM permissions
       WHERE permission_key = ANY($1::text[])
       ORDER BY permission_key`,
        [
          [
            'purchase.requisition.approve',
            'purchase.requisition.reject',
            'purchase.requisition.workflow',
            'purchase.order.approve',
            'purchase.order.reject',
            'purchase.order.workflow',
            'purchase.receipt.workflow',
            'sales.return.approve',
            'sales.return.reject',
          ],
        ],
      )
    ).rows;

    expect(keys).toEqual([]);
  });

  it('creates one workflow instance when concurrent submissions reuse an idempotency key', async () => {
    value = value ?? (await fixture());
    await enableTenantModulesForFixture(value.pool, value.tenantA.tenantId, ['hr']);
    const repository = new PostgresWorkflowRepository(value.applicationPool);
    const context = {
      tenantId: value.tenantA.tenantId,
      branchId: value.tenantA.branchId,
      financialYearId: uuidV7(),
      userId: value.tenantA.userId,
    };
    const draft = await repository.createDefinition({
      tenantId: context.tenantId,
      branchId: context.branchId,
      sourceModule: 'hr',
      documentType: 'HR_LEAVE_REQUEST',
      name: 'Concurrent HR submission proof',
      approvalRequired: true,
      allowCorrection: true,
      allowDelegation: false,
      levels: [
        {
          levelNumber: 1,
          completionPolicy: 'ALL',
          approverUserIds: [context.userId],
        },
      ],
      createdBy: context.userId,
    });
    const validated = await repository.validateDefinition(
      context.tenantId,
      context.branchId,
      draft.versionId,
      context.userId,
    );
    expect(validated).not.toBeNull();
    if (!validated) throw new Error('Workflow test definition was not validated.');
    const active = await repository.activateDefinition(
      context.tenantId,
      context.branchId,
      validated.versionId,
      context.userId,
    );
    expect(active).not.toBeNull();
    if (!active) throw new Error('Workflow test definition was not activated.');
    expect(active.sourceModule).toBe('hr');

    const documentId = uuidV7();
    const operationKey = `hr-concurrency-${uuidV7()}`;
    const [first, second] = await Promise.all([
      repository.createInstance(context, active, 'HR_LEAVE_REQUEST', documentId, 1, operationKey),
      repository.createInstance(context, active, 'HR_LEAVE_REQUEST', documentId, 1, operationKey),
    ]);

    expect(first.id).toBe(second.id);
    await expect(
      repository.createInstance(context, active, 'HR_LEAVE_REQUEST', uuidV7(), 1, operationKey),
    ).rejects.toThrow('already associated with a different submission payload');

    const counts = await value.adminPool.query<{
      instances: string;
      levels: string;
      tasks: string;
      sourceModule: string | null;
    }>(
      `SELECT count(DISTINCT i.id)::text AS instances,
              count(DISTINCT l.id)::text AS levels,
              count(DISTINCT t.id)::text AS tasks,
              min(i.source_module) AS "sourceModule"
         FROM workflow_instances i
         LEFT JOIN workflow_levels l ON l.workflow_instance_id=i.id
         LEFT JOIN workflow_tasks t ON t.workflow_instance_id=i.id
        WHERE i.tenant_id=$1 AND i.operation_key=$2`,
      [context.tenantId, operationKey],
    );
    expect(counts.rows[0]).toEqual({ instances: '1', levels: '1', tasks: '1', sourceModule: 'hr' });
  });
});
