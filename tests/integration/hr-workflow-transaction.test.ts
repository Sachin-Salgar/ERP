import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { v7 as uuidV7 } from 'uuid';

import { HrService, HR_PERMISSION_INVENTORY } from '../../src/application/services/hr-service.js';
import { TenantBootstrapService } from '../../src/application/services/tenant-bootstrap-service.js';
import { BcryptPasswordHasher } from '../../src/infrastructure/security/bcrypt-password-hasher.js';
import { PostgresPlatformRepository } from '../../src/infrastructure/database/repositories/postgres-platform-repository.js';
import { UnitOfWork } from '../../src/infrastructure/database/unit-of-work.js';
import { withTenantContext } from '../../src/infrastructure/database/tenant-context.js';
import {
  closeFixture,
  enableTenantModulesForFixture,
  fixture,
  headers,
  login,
  seed,
} from './authorization-proof-fixtures.js';

const hrPermissions = [
  ...HR_PERMISSION_INVENTORY.flatMap((entry) =>
    entry.split('.').length === 3 ? [entry] : [`${entry}.create`, `${entry}.read`, `${entry}.update`, `${entry}.delete`],
  ),
  'branch.read',
  'user.create',
  'tenant.update',
  'workflow.definition.read',
  'workflow.definition.create',
  'workflow.definition.publish',
  'workflow.task.read',
  'workflow.task.decide',
];

type IntegrationFixture = Awaited<ReturnType<typeof fixture>>;
type BootstrappedTenant = Awaited<ReturnType<TenantBootstrapService['bootstrapTenant']>>;
type WorkflowContext = { tenantId: string; branchId: string; financialYearId: string; userId: string };

interface TestSetup {
  value: IntegrationFixture;
  tenant: BootstrappedTenant;
  otherTenant: BootstrappedTenant;
  context: WorkflowContext;
  otherContext: WorkflowContext;
  reviewerContext: WorkflowContext;
  definitionVersionId: string;
}

let setup: TestSetup | undefined;

function current(): TestSetup {
  if (!setup) throw new Error('HR Workflow transaction fixture is not initialized.');
  return setup;
}

async function createLeaveRequest(): Promise<string> {
  const state = current();
  const suffix = uuidV7().replace(/-/g, '').slice(0, 12).toUpperCase();
  const employee = await state.value.app.hrService.create(state.context, 'employees', {
    employee_no: `WF-${suffix}`,
    first_name: 'Workflow',
    last_name: 'Atomicity',
    joining_date: '2026-01-01',
    employment_status: 'ACTIVE',
    employment_type: 'PERMANENT',
    branch_id: state.context.branchId,
  });
  const leaveType = await state.value.app.hrService.create(state.context, 'leaveTypes', {
    code: `AN-${suffix}`,
    name: `Annual ${suffix}`,
    accrual_method: 'ANNUAL',
    annual_entitlement: 10,
  });
  await state.value.app.hrService.initializeLeaveBalances(state.context, employee.id, 2026);
  const request = await state.value.app.hrService.create(state.context, 'leaveRequests', {
    employee_id: employee.id,
    leave_type_id: leaveType.id,
    start_date: '2026-08-03',
    end_date: '2026-08-05',
    days: 3,
    reason: 'Workflow transaction integration proof',
  });
  return request.id;
}

async function workflowInstances(documentId: string) {
  const state = current();
  const result = await state.value.adminPool.query<{
    id: string;
    status: string;
    branch_id: string;
    definition_version_id: string;
    operation_key: string;
    document_version: number;
  }>(
    `SELECT id,status,branch_id,definition_version_id,operation_key,document_version
       FROM workflow_instances
      WHERE tenant_id=$1 AND document_type='HR_LEAVE_REQUEST' AND document_id=$2
      ORDER BY created_at`,
    [state.context.tenantId, documentId],
  );
  return result.rows;
}

async function workflowTaskAssignees(instanceId: string): Promise<string[]> {
  const state = current();
  const result = await state.value.adminPool.query<{ assigned_user_id: string }>(
    `SELECT assigned_user_id
       FROM workflow_tasks
      WHERE tenant_id=$1 AND workflow_instance_id=$2
      ORDER BY assigned_user_id`,
    [state.context.tenantId, instanceId],
  );
  return result.rows.map((row) => row.assigned_user_id);
}

async function auditCount(instanceId: string): Promise<number> {
  const state = current();
  const result = await state.value.adminPool.query<{ count: string }>(
    `SELECT count(*)::text AS count
       FROM audit_events
      WHERE tenant_id=$1 AND action='workflow.submitted'
        AND resource_type='workflow_instance' AND resource_id=$2`,
    [state.context.tenantId, instanceId],
  );
  return Number(result.rows[0]?.count ?? 0);
}

async function escalationJobCount(instanceId: string): Promise<number> {
  const state = current();
  const result = await state.value.adminPool.query<{ count: string }>(
    `SELECT count(*)::text AS count
       FROM scheduled_jobs
      WHERE tenant_id=$1 AND job_type='workflow.escalation'
        AND payload->>'workflowInstanceId'=$2`,
    [state.context.tenantId, instanceId],
  );
  return Number(result.rows[0]?.count ?? 0);
}

describe('HR and Workflow submission transaction contract', () => {
  beforeAll(async () => {
    const value = await fixture();
    const repository = new PostgresPlatformRepository(value.pool);
    const bootstrap = new TenantBootstrapService(repository, new BcryptPasswordHasher());
    const tenantSeed = seed('HR Workflow Atomic', hrPermissions);
    const otherTenantSeed = seed('HR Workflow Other', hrPermissions);
    const tenant = await bootstrap.bootstrapTenant(tenantSeed);
    const otherTenant = await bootstrap.bootstrapTenant(otherTenantSeed);
    await enableTenantModulesForFixture(value.pool, tenant.tenantId, ['hr', 'workflow']);
    await enableTenantModulesForFixture(value.pool, otherTenant.tenantId, ['hr', 'workflow']);

    const token = await login(value.app, tenantSeed, tenant.tenantId);
    const reviewerName = `hr-workflow-reviewer-${uuidV7()}`;
    const reviewerRegistration = await value.app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      headers: headers(token, tenant.tenantId),
      payload: {
        username: reviewerName.slice(0, 48),
        email: `${reviewerName}@example.com`,
        password: 'WorkflowReviewerPassword123!',
      },
    });
    expect(reviewerRegistration.statusCode).toBe(201);
    const reviewerId = reviewerRegistration.json().user.id as string;

    const financialYearId = async (tenantId: string) => {
      const result = await value.adminPool.query<{ id: string }>(
        `SELECT id FROM financial_years
          WHERE tenant_id=$1 AND is_active=true AND is_deleted=false LIMIT 1`,
        [tenantId],
      );
      const id = result.rows[0]?.id;
      if (!id) throw new Error('HR Workflow transaction test requires an active financial year.');
      return id;
    };
    const context: WorkflowContext = {
      tenantId: tenant.tenantId,
      branchId: tenant.branchId,
      financialYearId: await financialYearId(tenant.tenantId),
      userId: tenant.userId,
    };
    const otherContext: WorkflowContext = {
      tenantId: otherTenant.tenantId,
      branchId: otherTenant.branchId,
      financialYearId: await financialYearId(otherTenant.tenantId),
      userId: otherTenant.userId,
    };
    const reviewerContext = { ...context, userId: reviewerId };
    const definition = await value.app.workflowService.createDefinition(context, {
      documentType: 'HR_LEAVE_REQUEST',
      name: `HR atomic approval ${uuidV7()}`,
      approvalRequired: true,
      allowCorrection: true,
      allowDelegation: false,
      escalationAfterMinutes: 1,
      levels: [
        {
          levelNumber: 1,
          completionPolicy: 'ANY',
          approverUserIds: [reviewerId],
        },
      ],
    });
    await value.app.workflowService.validateDefinition(context, definition.versionId);
    await value.app.workflowService.activateDefinition(context, definition.versionId);

    setup = {
      value,
      tenant,
      otherTenant,
      context,
      otherContext,
      reviewerContext,
      definitionVersionId: definition.versionId,
    };
  });

  afterAll(async () => {
    if (setup) await closeFixture(setup.value);
    setup = undefined;
  });

  it('commits one instance, audit entry, and escalation job for concurrent duplicate submissions and replay', async () => {
    const state = current();
    const documentId = await createLeaveRequest();
    const [first, duplicate] = await Promise.all([
      state.value.app.hrService.submitForApproval(state.context, 'leaveRequests', documentId),
      state.value.app.hrService.submitForApproval(state.context, 'leaveRequests', documentId),
    ]);

    expect(first.result.status).toBe('RUNNING');
    expect(duplicate.result.status).toBe('RUNNING');
    expect(await state.value.app.hrService.get(state.context, 'leaveRequests', documentId)).toMatchObject({
      status: 'SUBMITTED',
    });
    const [instance] = await workflowInstances(documentId);
    expect(await workflowInstances(documentId)).toHaveLength(1);
    expect(instance).toMatchObject({
      status: 'RUNNING',
      branch_id: state.context.branchId,
      definition_version_id: state.definitionVersionId,
      document_version: 1,
    });
    expect(await workflowTaskAssignees(instance.id)).toEqual([state.reviewerContext.userId]);
    expect(await auditCount(instance.id)).toBe(1);
    expect(await escalationJobCount(instance.id)).toBe(1);

    await state.value.app.hrService.submitForApproval(state.context, 'leaveRequests', documentId);

    expect(await workflowInstances(documentId)).toHaveLength(1);
    expect(await auditCount(instance.id)).toBe(1);
    expect(await escalationJobCount(instance.id)).toBe(1);
  });

  it('leaves the HR record unsubmitted when Workflow creation fails, then recovers on retry', async () => {
    const state = current();
    const documentId = await createLeaveRequest();
    const workflow = state.value.app.workflowService;
    const failedAttempt = vi
      .spyOn(workflow, 'onDocumentSubmitted')
      .mockRejectedValueOnce(new Error('Simulated transient Workflow creation failure.'));

    try {
      await expect(
        state.value.app.hrService.submitForApproval(state.context, 'leaveRequests', documentId),
      ).rejects.toThrow('Simulated transient Workflow creation failure.');
    } finally {
      failedAttempt.mockRestore();
    }

    expect(await state.value.app.hrService.get(state.context, 'leaveRequests', documentId)).toMatchObject({
      status: 'PENDING',
    });
    expect(await workflowInstances(documentId)).toHaveLength(0);

    await state.value.app.hrService.submitForApproval(state.context, 'leaveRequests', documentId);

    const [instance] = await workflowInstances(documentId);
    expect(await workflowInstances(documentId)).toHaveLength(1);
    expect(await state.value.app.hrService.get(state.context, 'leaveRequests', documentId)).toMatchObject({
      status: 'SUBMITTED',
    });
    expect(instance.definition_version_id).toBe(state.definitionVersionId);
  });

  it('rolls back Workflow, audit, and scheduled work when interrupted after instance creation', async () => {
    const state = current();
    const documentId = await createLeaveRequest();
    const workflow = state.value.app.workflowService;
    const originalSubmission = workflow.onDocumentSubmitted.bind(workflow);
    let createdInstanceId: string | undefined;
    const interruptedAttempt = vi.spyOn(workflow, 'onDocumentSubmitted').mockImplementationOnce(async (...args) => {
      const result = await originalSubmission(...args);
      const instances = (await workflow.listInstances(state.context, 'HR_LEAVE_REQUEST', documentId)) as Array<{
        id: string;
      }>;
      createdInstanceId = instances[0]?.id;
      throw new Error('Simulated process interruption before transaction commit.');
    });

    try {
      await expect(
        state.value.app.hrService.submitForApproval(state.context, 'leaveRequests', documentId),
      ).rejects.toThrow('Simulated process interruption before transaction commit.');
    } finally {
      interruptedAttempt.mockRestore();
    }

    if (!createdInstanceId) throw new Error('The interrupted transaction did not create its expected Workflow instance.');
    expect(await workflowInstances(documentId)).toHaveLength(0);
    expect(await auditCount(createdInstanceId)).toBe(0);
    expect(await escalationJobCount(createdInstanceId)).toBe(0);
    expect(await state.value.app.hrService.get(state.context, 'leaveRequests', documentId)).toMatchObject({
      status: 'PENDING',
    });

    await state.value.app.hrService.submitForApproval(state.context, 'leaveRequests', documentId);

    const [instance] = await workflowInstances(documentId);
    expect(instance).toMatchObject({
      status: 'RUNNING',
      definition_version_id: state.definitionVersionId,
    });
    expect(await workflowTaskAssignees(instance.id)).toEqual([state.reviewerContext.userId]);
    expect(await workflowInstances(documentId)).toHaveLength(1);
    expect(await auditCount(instance.id)).toBe(1);
    expect(await escalationJobCount(instance.id)).toBe(1);
  });

  it('recovers a committed Workflow instance if the process stopped before HR reconciliation', async () => {
    const state = current();
    const documentId = await createLeaveRequest();
    const workflow = state.value.app.workflowService;
    await workflow.onDocumentSubmitted(
      state.context,
      'HR_LEAVE_REQUEST',
      documentId,
      1,
      `hr:HR_LEAVE_REQUEST:${documentId}:submission:1`,
    );

    expect(await state.value.app.hrService.get(state.context, 'leaveRequests', documentId)).toMatchObject({
      status: 'PENDING',
    });
    const [instance] = await workflowInstances(documentId);
    const task = await state.value.adminPool.query<{ id: string }>(
      `SELECT id FROM workflow_tasks
        WHERE tenant_id=$1 AND workflow_instance_id=$2
          AND assigned_user_id=$3`,
      [state.context.tenantId, instance.id, state.reviewerContext.userId],
    );
    const taskId = task.rows[0]?.id;
    if (!taskId) throw new Error('The pending Workflow instance has no task for its configured approver.');

    const callbackKey = `hr-recovery-callback-${uuidV7()}`;
    const decision = await workflow.decideDocument(
      state.reviewerContext,
      instance.id,
      taskId,
      'APPROVE',
      1,
      callbackKey,
    );
    expect(decision).toMatchObject({ documentStatus: 'APPROVED' });

    const replay = await workflow.decideDocument(
      state.reviewerContext,
      instance.id,
      taskId,
      'APPROVE',
      1,
      callbackKey,
    );
    expect(replay).toMatchObject({ documentStatus: 'APPROVED', alreadyApplied: true });

    const recovered = await state.value.app.hrService.submitForApproval(
      state.context,
      'leaveRequests',
      documentId,
    );
    expect(recovered.result.status).toBe('APPROVED');
    expect(await state.value.app.hrService.get(state.context, 'leaveRequests', documentId)).toMatchObject({
      status: 'APPROVED',
    });
    const [completedInstance] = await workflowInstances(documentId);
    expect(await workflowInstances(documentId)).toHaveLength(1);
    expect(completedInstance).toMatchObject({
      status: 'COMPLETED',
      branch_id: state.context.branchId,
      definition_version_id: state.definitionVersionId,
      document_version: 1,
    });
    expect(await workflowTaskAssignees(instance.id)).toEqual([state.reviewerContext.userId]);
    expect(await auditCount(instance.id)).toBe(1);
    expect(await escalationJobCount(instance.id)).toBe(1);
    const usage = await state.value.adminPool.query<{ count: string }>(
      `SELECT count(*)::text AS count
         FROM hr_leave_transactions
        WHERE tenant_id=$1 AND reference_id=$2 AND transaction_type='USAGE'`,
      [state.context.tenantId, documentId],
    );
    expect(Number(usage.rows[0]?.count)).toBe(1);
  });

  it('reconciles an ambiguous committed submission after simulated process restart without changing its route', async () => {
    const state = current();
    const documentId = await createLeaveRequest();
    const transactionRunner = new UnitOfWork(state.value.pool);
    let interruptAfterCommit = true;
    const interruptedRunner = {
      async runInTransaction<T>(callback: () => Promise<T>): Promise<T> {
        const result = await transactionRunner.runInTransaction(callback);
        if (interruptAfterCommit) {
          interruptAfterCommit = false;
          throw new Error('Simulated process termination after commit.');
        }
        return result;
      },
    };
    const interruptedService = new HrService(
      state.value.pool,
      'app.current_tenant_id',
      state.value.app.authorizationService,
      state.value.app.moduleAccessService,
      interruptedRunner,
      { record: async () => undefined },
      state.value.app.workflowService,
    );

    await expect(
      interruptedService.submitForApproval(state.context, 'leaveRequests', documentId),
    ).rejects.toThrow('Simulated process termination after commit.');
    expect(await state.value.app.hrService.get(state.context, 'leaveRequests', documentId)).toMatchObject({
      status: 'SUBMITTED',
    });

    const restartedService = new HrService(
      state.value.pool,
      'app.current_tenant_id',
      state.value.app.authorizationService,
      state.value.app.moduleAccessService,
      new UnitOfWork(state.value.pool),
      { record: async () => undefined },
      state.value.app.workflowService,
    );
    await restartedService.submitForApproval(state.context, 'leaveRequests', documentId);

    const [instance] = await workflowInstances(documentId);
    expect(await workflowInstances(documentId)).toHaveLength(1);
    expect(instance).toMatchObject({
      status: 'RUNNING',
      branch_id: state.context.branchId,
      definition_version_id: state.definitionVersionId,
      document_version: 1,
    });
    expect(await workflowTaskAssignees(instance.id)).toEqual([state.reviewerContext.userId]);
    expect(await auditCount(instance.id)).toBe(1);
    expect(await escalationJobCount(instance.id)).toBe(1);
  });

  it('rejects a Workflow callback before submission commit, then accepts and replays it after recovery', async () => {
    const state = current();
    const documentId = await createLeaveRequest();
    const workflow = state.value.app.workflowService;
    const originalSubmission = workflow.onDocumentSubmitted.bind(workflow);
    let announceInstance!: (value: { instanceId: string; taskId: string }) => void;
    const instanceReady = new Promise<{ instanceId: string; taskId: string }>((resolve) => {
      announceInstance = resolve;
    });
    let releaseSubmission!: () => void;
    const submissionGate = new Promise<void>((resolve) => {
      releaseSubmission = resolve;
    });
    const pausedSubmission = vi.spyOn(workflow, 'onDocumentSubmitted').mockImplementationOnce(async (...args) => {
      const result = await originalSubmission(...args);
      const rows = await withTenantContext(
        state.value.pool,
        'app.current_tenant_id',
        state.context.tenantId,
        async (client) =>
          (
            await client.query<{ instanceId: string; taskId: string }>(
              `SELECT i.id AS "instanceId",t.id AS "taskId"
                 FROM workflow_instances i
                 JOIN workflow_tasks t ON t.tenant_id=i.tenant_id AND t.workflow_instance_id=i.id
                WHERE i.tenant_id=$1 AND i.document_type='HR_LEAVE_REQUEST'
                  AND i.document_id=$2 AND t.assigned_user_id=$3
                LIMIT 1`,
              [state.context.tenantId, documentId, state.reviewerContext.userId],
            )
          ).rows[0],
        { userId: state.context.userId },
      );
      if (!rows) throw new Error('The uncommitted Workflow task was not created.');
      announceInstance(rows);
      await submissionGate;
      return result;
    });
    const submission = state.value.app.hrService.submitForApproval(state.context, 'leaveRequests', documentId);

    try {
      const { instanceId, taskId } = await instanceReady;
      const callbackKey = `hr-callback-recovery-${uuidV7()}`;
      await expect(
        workflow.decideDocument(
          state.reviewerContext,
          instanceId,
          taskId,
          'APPROVE',
          1,
          callbackKey,
        ),
      ).rejects.toThrow('Workflow instance not found.');
      expect(await state.value.app.hrService.get(state.context, 'leaveRequests', documentId)).toMatchObject({
        status: 'PENDING',
      });

      releaseSubmission();
      await submission;

      const decision = await workflow.decideDocument(
        state.reviewerContext,
        instanceId,
        taskId,
        'APPROVE',
        1,
        callbackKey,
      );
      expect(decision).toMatchObject({ documentStatus: 'APPROVED' });
      const replay = await workflow.decideDocument(
        state.reviewerContext,
        instanceId,
        taskId,
        'APPROVE',
        1,
        callbackKey,
      );
      expect(replay).toMatchObject({ documentStatus: 'APPROVED', alreadyApplied: true });
      expect(await state.value.app.hrService.get(state.context, 'leaveRequests', documentId)).toMatchObject({
        status: 'APPROVED',
      });
      const usage = await state.value.adminPool.query<{ count: string }>(
        `SELECT count(*)::text AS count
           FROM hr_leave_transactions
          WHERE tenant_id=$1 AND reference_id=$2 AND transaction_type='USAGE'`,
        [state.context.tenantId, documentId],
      );
      const approvalAudit = await state.value.adminPool.query<{ count: string }>(
        `SELECT count(*)::text AS count
           FROM audit_events
          WHERE tenant_id=$1 AND action='workflow.approve'
            AND resource_type='workflow_instance' AND resource_id=$2`,
        [state.context.tenantId, instanceId],
      );
      expect(Number(usage.rows[0]?.count)).toBe(1);
      expect(Number(approvalAudit.rows[0]?.count)).toBe(2);
    } finally {
      releaseSubmission();
      await submission.catch(() => undefined);
      pausedSubmission.mockRestore();
    }
  });

  it('enforces tenant and branch boundaries when submitting an HR request', async () => {
    const state = current();
    const documentId = await createLeaveRequest();

    await expect(
      state.value.app.hrService.submitForApproval(state.otherContext, 'leaveRequests', documentId),
    ).rejects.toThrow('HR record not found.');
    await expect(
      state.value.app.hrService.submitForApproval(
        { ...state.context, branchId: uuidV7() },
        'leaveRequests',
        documentId,
      ),
    ).rejects.toThrow('not authorized for this branch');

    expect(await workflowInstances(documentId)).toHaveLength(0);
    expect(
      await state.value.app.workflowService.listInstances(
        state.otherContext,
        'HR_LEAVE_REQUEST',
        documentId,
      ),
    ).toHaveLength(0);
    expect(await state.value.app.hrService.get(state.context, 'leaveRequests', documentId)).toMatchObject({
      status: 'PENDING',
    });
  });

  it('does not create Workflow state while the HR source-module entitlement is disabled', async () => {
    const state = current();
    const documentId = await createLeaveRequest();
    await state.value.app.moduleAccessService.setTenantModule(
      state.context.tenantId,
      'hr',
      false,
      state.context.userId,
    );

    try {
      await expect(
        state.value.app.hrService.submitForApproval(state.context, 'leaveRequests', documentId),
      ).rejects.toThrow('HR module is not enabled.');
    } finally {
      await state.value.app.moduleAccessService.setTenantModule(
        state.context.tenantId,
        'hr',
        true,
        state.context.userId,
      );
    }

    expect(await workflowInstances(documentId)).toHaveLength(0);
    expect(await state.value.app.hrService.get(state.context, 'leaveRequests', documentId)).toMatchObject({
      status: 'PENDING',
    });
  });
});
