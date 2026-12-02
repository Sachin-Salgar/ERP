import { afterAll, describe, expect, it } from 'vitest';
import { v7 as uuidV7 } from 'uuid';
import {
  closeFixture,
  enableTenantModulesForFixture,
  fixture,
  headers,
  login,
} from './authorization-proof-fixtures.js';

describe('Workflow source-module entitlement isolation', () => {
  let value: Awaited<ReturnType<typeof fixture>>;

  afterAll(async () => {
    if (value) await closeFixture(value);
  });

  it('suspends HR workflow reads and actions while disabled and resumes retained state after re-enablement', async () => {
    value = await fixture();
    const tenant = value.tenantA;
    const token = await login(value.app, value.tenantASeed, tenant.tenantId);
    const authHeaders = headers(token, tenant.tenantId);
    const financialYearId = (
      await value.adminPool.query<{ id: string }>(
        `SELECT id FROM financial_years
          WHERE tenant_id=$1 AND is_active=true AND is_deleted=false LIMIT 1`,
        [tenant.tenantId],
      )
    ).rows[0].id;
    const context = {
      tenantId: tenant.tenantId,
      branchId: tenant.branchId,
      financialYearId,
      userId: tenant.userId,
    };
    const workflow = value.app.workflowService;
    const documentId = uuidV7();

    await enableTenantModulesForFixture(value.pool, tenant.tenantId, ['hr']);
    const definition = await workflow.createDefinition(context, {
      documentType: 'HR_LEAVE_REQUEST',
      name: `HR entitlement ${uuidV7()}`,
      approvalRequired: true,
      allowCorrection: true,
      allowDelegation: true,
      escalationAfterMinutes: 1,
      levels: [
        {
          levelNumber: 1,
          completionPolicy: 'ALL',
          approverUserIds: [tenant.userId],
        },
      ],
    });
    await workflow.validateDefinition(context, definition.versionId);
    await workflow.activateDefinition(context, definition.versionId);

    const submission = await workflow.onDocumentSubmitted(
      context,
      'HR_LEAVE_REQUEST',
      documentId,
      1,
      `hr-entitlement-${uuidV7()}`,
    );
    expect(submission.status).toBe('RUNNING');
    const instance = (await workflow.listInstances(context, 'HR_LEAVE_REQUEST', documentId))[0] as {
      id: string;
      sourceModule: string;
    };
    expect(instance.sourceModule).toBe('hr');

    const task = (
      await value.adminPool.query<{ id: string }>(
        `SELECT id FROM workflow_tasks
          WHERE tenant_id=$1 AND workflow_instance_id=$2`,
        [tenant.tenantId, instance.id],
      )
    ).rows[0];
    const delegation = await workflow.createDelegation(context, {
      taskId: task.id,
      delegateUserId: uuidV7(),
      validFrom: new Date(Date.now() - 60_000).toISOString(),
      validTo: new Date(Date.now() + 3_600_000).toISOString(),
    });
    await value.adminPool.query(
      `UPDATE workflow_escalations SET due_at=now()-interval '1 second'
        WHERE tenant_id=$1 AND workflow_instance_id=$2`,
      [tenant.tenantId, instance.id],
    );

    const ownedRows = await value.adminPool.query(
      `SELECT d.source_module AS definition_source,
              v.source_module AS version_source,
              i.source_module AS instance_source
         FROM workflow_definitions d
         JOIN workflow_definition_versions v ON v.workflow_definition_id=d.id
         JOIN workflow_instances i ON i.definition_version_id=v.id
        WHERE i.id=$1 AND i.tenant_id=$2`,
      [instance.id, tenant.tenantId],
    );
    expect(ownedRows.rows[0]).toEqual({
      definition_source: 'hr',
      version_source: 'hr',
      instance_source: 'hr',
    });

    await value.app.moduleAccessService.setTenantModule(tenant.tenantId, 'hr', false, tenant.userId);

    expect(await workflow.listDefinitions(context, 1, 50)).toMatchObject({ items: [], total: 0 });
    expect(await workflow.listInstances(context, 'HR_LEAVE_REQUEST', documentId)).toEqual([]);
    await expect(workflow.getInstance(context, instance.id)).rejects.toThrow('Workflow instance not found.');
    await expect(
      workflow.createDefinition(context, {
        documentType: 'HR_LEAVE_REQUEST',
        name: `Disabled HR workflow ${uuidV7()}`,
        approvalRequired: false,
        allowCorrection: false,
        allowDelegation: false,
        levels: [],
      }),
    ).rejects.toThrow('The source module is not enabled for this tenant.');
    expect(await workflow.revokeDelegation(context, delegation.id)).toBe(false);
    expect(await workflow.triggerEscalation(context, instance.id)).toBe(false);

    const hiddenList = await value.app.inject({
      method: 'GET',
      url: `/api/v1/workflow/instances?documentType=HR_LEAVE_REQUEST&documentId=${documentId}`,
      headers: authHeaders,
    });
    expect(hiddenList.statusCode).toBe(200);
    expect(hiddenList.json().workflowInstances).toEqual([]);
    const hiddenDetail = await value.app.inject({
      method: 'GET',
      url: `/api/v1/workflow/instances/${instance.id}`,
      headers: authHeaders,
    });
    expect(hiddenDetail.statusCode).toBe(404);
    const deniedDecision = await value.app.inject({
      method: 'POST',
      url: `/api/v1/workflow/instances/${instance.id}/tasks/${task.id}/decision`,
      headers: authHeaders,
      payload: {
        decision: 'APPROVE',
        expectedVersion: 1,
        operationKey: `disabled-hr-decision-${uuidV7()}`,
      },
    });
    expect(deniedDecision.statusCode).toBe(404);
    expect(
      (
        await value.adminPool.query<{ status: string }>(
          `SELECT status FROM workflow_instances WHERE id=$1 AND tenant_id=$2`,
          [instance.id, tenant.tenantId],
        )
      ).rows[0].status,
    ).toBe('RUNNING');
    expect(
      (
        await value.adminPool.query<{ status: string }>(
          `SELECT status FROM workflow_escalations WHERE workflow_instance_id=$1 AND tenant_id=$2`,
          [instance.id, tenant.tenantId],
        )
      ).rows[0].status,
    ).toBe('PENDING');

    await value.app.moduleAccessService.setTenantModule(tenant.tenantId, 'hr', true, tenant.userId);

    expect(await workflow.listInstances(context, 'HR_LEAVE_REQUEST', documentId)).toHaveLength(1);
    expect(await workflow.revokeDelegation(context, delegation.id)).toBe(true);
    expect(await workflow.triggerEscalation(context, instance.id)).toBe(true);
    expect(await workflow.getInstance(context, instance.id)).toMatchObject({ status: 'RUNNING' });
  });
});
