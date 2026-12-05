import { randomUUID } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { WorkflowService } from '../../src/application/services/workflow-service.js';
import type { WorkflowRepository } from '../../src/domain/contracts/workflow.js';

const context = {
  tenantId: randomUUID(),
  branchId: randomUUID(),
  financialYearId: randomUUID(),
  userId: randomUUID(),
};

function service(repository: WorkflowRepository, transition = vi.fn(), moduleEnabled = true) {
  const moduleAccess = { isModuleEnabled: vi.fn().mockResolvedValue(moduleEnabled) };
  return {
    service: new WorkflowService(
      repository,
      { record: vi.fn() },
      { runInTransaction: async <T>(callback: () => Promise<T>) => callback() },
      { transitionPurchaseOrder: transition },
      moduleAccess,
    ),
    transition,
    moduleAccess,
  };
}

describe('WorkflowService generic document integration', () => {
  it('does not repeat workflow-start side effects for an existing idempotent instance', async () => {
    const definition = {
      id: randomUUID(),
      versionId: randomUUID(),
      tenantId: context.tenantId,
      branchId: context.branchId,
      sourceModule: 'purchase' as const,
      documentType: 'PROCUREMENT.PURCHASE_ORDER' as const,
      name: 'PO approval',
      version: 1,
      status: 'ACTIVE' as const,
      approvalRequired: true,
      allowCorrection: true,
      allowDelegation: true,
      escalationAfterMinutes: 5,
      levels: [],
      effectiveFrom: null,
      effectiveTo: null,
    };
    const audit = { record: vi.fn() };
    const scheduler = { schedule: vi.fn(async () => 'job-id'), cancel: vi.fn() };
    const repository = {
      getActiveDefinition: vi.fn().mockResolvedValue(definition),
      createInstance: vi.fn().mockResolvedValue({
        id: randomUUID(),
        status: 'RUNNING',
        version: 1,
        documentType: 'PROCUREMENT.PURCHASE_ORDER',
        documentId: 'po',
        documentVersion: 2,
        created: false,
      }),
    } as unknown as WorkflowRepository;
    const workflow = new WorkflowService(
      repository,
      audit,
      { runInTransaction: async <T>(callback: () => Promise<T>) => callback() },
      { transitionPurchaseOrder: vi.fn() },
      { isModuleEnabled: vi.fn(async () => true) },
      undefined,
      scheduler,
    );

    await expect(
      workflow.onDocumentSubmitted(context, 'PROCUREMENT.PURCHASE_ORDER', 'po', 2, 'submit-key'),
    ).resolves.toEqual({ status: 'RUNNING' });
    expect(scheduler.schedule).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('does not replay the domain callback or notification for an idempotent decision replay', async () => {
    let inTransaction = false;
    const audit = {
      record: vi.fn(async (_event: unknown, options?: { requireTransaction?: boolean }) => {
        expect(inTransaction).toBe(true);
        expect(options).toEqual({ requireTransaction: true });
      }),
    };
    const notifications = { enqueue: vi.fn(async () => 'notification-id') };
    const repository = {
      decide: vi.fn().mockResolvedValue({
        status: 'COMPLETED',
        sourceModule: 'hr',
        documentType: 'HR_LEAVE_REQUEST',
        documentId: randomUUID(),
        documentVersion: 1,
        documentStatus: 'APPROVED',
        alreadyApplied: true,
      }),
    } as unknown as WorkflowRepository;
    const workflow = new WorkflowService(
      repository,
      audit,
      {
        async runInTransaction<T>(callback: () => Promise<T>) {
          inTransaction = true;
          try {
            return await callback();
          } finally {
            inTransaction = false;
          }
        },
      },
      { transitionPurchaseOrder: vi.fn() },
      { isModuleEnabled: vi.fn(async () => true) },
      notifications,
    );
    const handler = vi.fn();
    workflow.registerDocumentHandler('HR_LEAVE_REQUEST', handler);

    const result = await workflow.decideDocument(context, 'instance', 'task', 'APPROVE', 2, 'decision-key');

    expect(handler).not.toHaveBeenCalled();
    expect(notifications.enqueue).not.toHaveBeenCalled();
    expect(audit.record).toHaveBeenCalledTimes(1);
    expect(result.alreadyApplied).toBe(true);
  });

  it('completes an unconfigured branch submission without approval', async () => {
    const transition = vi.fn().mockResolvedValue({ id: 'po', status: 'APPROVED' });
    const { service: workflow } = service(
      {
        getActiveDefinition: vi.fn().mockResolvedValue(null),
      } as unknown as WorkflowRepository,
      transition,
    );

    await expect(
      workflow.onDocumentSubmitted(context, 'PROCUREMENT.PURCHASE_ORDER', 'po', 2, 'submit-key'),
    ).resolves.toEqual({ status: 'APPROVED' });
    expect(transition).toHaveBeenCalledWith(context, { id: 'po', status: 'APPROVED', expectedVersion: 2 });
  });

  it('requires an active Workflow definition when requested by the document owner', async () => {
    const handler = vi.fn();
    const { service: workflow } = service({
      getActiveDefinition: vi.fn().mockResolvedValue(null),
    } as unknown as WorkflowRepository);
    workflow.registerDocumentHandler('HR_RECRUITMENT_REQUISITION', handler);

    await expect(
      workflow.onDocumentSubmitted(context, 'HR_RECRUITMENT_REQUISITION', 'requisition', 1, 'submit-key', {
        requireActiveDefinition: true,
      }),
    ).rejects.toThrow('active branch-specific Workflow configuration is required for this document');
    expect(handler).not.toHaveBeenCalled();
  });

  it('fails closed when an unconfigured non-Procurement document has no active workflow', async () => {
    const transition = vi.fn();
    const { service: workflow } = service(
      {
        getActiveDefinition: vi.fn().mockResolvedValue(null),
      } as unknown as WorkflowRepository,
      transition,
    );

    await expect(workflow.onDocumentSubmitted(context, 'SALES_ORDER', 'order', 2, 'submit-key')).rejects.toThrow(
      'Workflow integration is not configured for SALES_ORDER.',
    );
    expect(transition).not.toHaveBeenCalled();
  });

  it('fails closed when an unsupported document has an active policy that disables approval', async () => {
    const { service: workflow } = service({
      getActiveDefinition: vi.fn().mockResolvedValue({ approvalRequired: false }),
    } as unknown as WorkflowRepository);

    await expect(workflow.onDocumentSubmitted(context, 'SALES_ORDER', 'order', 2, 'submit-key')).rejects.toThrow(
      'Workflow integration is not configured for SALES_ORDER.',
    );
  });

  it('passes the submitted document version to registered decision handlers', async () => {
    const { service: workflow } = service({
      decide: vi.fn().mockResolvedValue({
        status: 'APPROVED',
        sourceModule: 'sales',
        documentType: 'SALES_ORDER',
        documentId: 'order',
        documentVersion: 7,
        documentStatus: 'APPROVED',
      }),
    } as unknown as WorkflowRepository);
    const handler = vi.fn().mockResolvedValue({ status: 'APPROVED' });
    workflow.registerDocumentHandler('SALES_ORDER', handler);

    await workflow.decideDocument(context, 'instance', 'task', 'APPROVE', 1, 'decision-key');

    expect(handler).toHaveBeenCalledWith(context, 'order', 'APPROVED', 7);
  });

  it('creates a new workflow instance for an approval-required document submission', async () => {
    const definition = {
      id: randomUUID(),
      versionId: randomUUID(),
      tenantId: context.tenantId,
      branchId: context.branchId,
      sourceModule: 'purchase' as const,
      documentType: 'PROCUREMENT.PURCHASE_ORDER' as const,
      name: 'PO approval',
      version: 1,
      status: 'ACTIVE' as const,
      approvalRequired: true,
      allowCorrection: true,
      allowDelegation: true,
      escalationAfterMinutes: null,
      levels: [],
      effectiveFrom: null,
      effectiveTo: null,
    };
    const createInstance = vi.fn().mockResolvedValue({
      id: randomUUID(),
      status: 'RUNNING',
      version: 1,
      documentType: 'PROCUREMENT.PURCHASE_ORDER',
      documentId: 'po',
      documentVersion: 2,
      created: true,
    });
    const { service: workflow } = service({
      getActiveDefinition: vi.fn().mockResolvedValue(definition),
      createInstance,
    } as unknown as WorkflowRepository);

    await expect(
      workflow.onDocumentSubmitted(context, 'PROCUREMENT.PURCHASE_ORDER', 'po', 2, 'submit-key'),
    ).resolves.toEqual({ status: 'RUNNING' });
    expect(createInstance).toHaveBeenCalledWith(
      context,
      definition,
      'PROCUREMENT.PURCHASE_ORDER',
      'po',
      2,
      'submit-key',
    );
  });

  it('rejects approval-required submissions without a registered document integration', async () => {
    const createInstance = vi.fn();
    const { service: workflow } = service({
      getActiveDefinition: vi.fn().mockResolvedValue({ approvalRequired: true }),
      createInstance,
    } as unknown as WorkflowRepository);

    await expect(
      workflow.onDocumentSubmitted(context, 'UNSUPPORTED_DOCUMENT', 'document', 1, 'submit-key'),
    ).rejects.toThrow('Workflow integration is not configured for UNSUPPORTED_DOCUMENT.');
    expect(createInstance).not.toHaveBeenCalled();
  });

  it('approves a submitted document when the active branch policy disables approval', async () => {
    const transition = vi.fn().mockResolvedValue({ id: 'po', status: 'APPROVED' });
    const { service: workflow } = service(
      {
        getActiveDefinition: vi.fn().mockResolvedValue({
          tenantId: context.tenantId,
          branchId: context.branchId,
          sourceModule: 'purchase' as const,
          documentType: 'PROCUREMENT.PURCHASE_ORDER',
          name: 'No approval',
          id: randomUUID(),
          versionId: randomUUID(),
          version: 1,
          status: 'ACTIVE',
          approvalRequired: false,
          allowCorrection: false,
          allowDelegation: false,
          escalationAfterMinutes: null,
          levels: [],
          effectiveFrom: null,
          effectiveTo: null,
        }),
      } as unknown as WorkflowRepository,
      transition,
    );

    await expect(
      workflow.onDocumentSubmitted(context, 'PROCUREMENT.PURCHASE_ORDER', 'po', 2, 'submit-key'),
    ).resolves.toEqual({ status: 'APPROVED' });
    expect(transition).toHaveBeenCalledWith(context, { id: 'po', status: 'APPROVED', expectedVersion: 2 });
  });

  it('delegates rejection and approval transitions to Procurement using generic document metadata', async () => {
    const transition = vi.fn().mockResolvedValue({ id: 'po', status: 'REJECTED' });
    const { service: workflow } = service(
      {
        decide: vi.fn().mockResolvedValue({
          status: 'REJECTED',
          sourceModule: 'purchase',
          documentType: 'PROCUREMENT.PURCHASE_ORDER',
          documentId: 'po',
          documentVersion: 3,
          documentStatus: 'REJECTED',
        }),
      } as unknown as WorkflowRepository,
      transition,
    );

    await workflow.decideDocument(context, 'instance', 'task', 'REJECT', 1, 'decision-key');
    expect(transition).toHaveBeenCalledWith(context, { id: 'po', status: 'REJECTED', expectedVersion: 3 });
  });

  it('rejects decisions for documents without a registered integration instead of mutating a Purchase Order', async () => {
    const transition = vi.fn();
    const { service: workflow } = service(
      {
        decide: vi.fn().mockResolvedValue({
          status: 'REJECTED',
          sourceModule: 'sales',
          documentType: 'UNSUPPORTED_DOCUMENT',
          documentId: 'document',
          documentVersion: 3,
          documentStatus: 'REJECTED',
        }),
      } as unknown as WorkflowRepository,
      transition,
    );

    await expect(workflow.decideDocument(context, 'instance', 'task', 'REJECT', 1, 'decision-key')).rejects.toThrow(
      'Workflow integration is not configured for UNSUPPORTED_DOCUMENT.',
    );
    expect(transition).not.toHaveBeenCalled();
  });

  it('rejects submissions when the document-owning module is not entitled', async () => {
    const repository = {
      getActiveDefinition: vi.fn(),
    } as unknown as WorkflowRepository;
    const { service: workflow, moduleAccess } = service(repository, vi.fn(), false);

    await expect(workflow.onDocumentSubmitted(context, 'HR_LEAVE_REQUEST', 'leave', 1, 'submit-key')).rejects.toThrow(
      'The source module is not enabled for this tenant.',
    );
    expect(moduleAccess.isModuleEnabled).toHaveBeenCalledWith(context.tenantId, 'hr');
    expect(repository.getActiveDefinition).not.toHaveBeenCalled();
  });

  it('rejects unsupported document types before persistence', async () => {
    const repository = {
      getActiveDefinition: vi.fn(),
    } as unknown as WorkflowRepository;
    const { service: workflow } = service(repository);

    await expect(
      workflow.onDocumentSubmitted(context, 'UNSUPPORTED_DOCUMENT', 'document', 1, 'submit-key'),
    ).rejects.toThrow('Workflow integration is not configured for UNSUPPORTED_DOCUMENT.');
    await expect(workflow.onDocumentSubmitted(context, 'toString', 'document', 1, 'submit-key')).rejects.toThrow(
      'Workflow integration is not configured for toString.',
    );
    expect(repository.getActiveDefinition).not.toHaveBeenCalled();
  });
});
