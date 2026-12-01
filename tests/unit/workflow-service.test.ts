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

function service(repository: WorkflowRepository, transition = vi.fn()) {
  return {
    service: new WorkflowService(
      repository,
      { record: vi.fn() },
      { runInTransaction: async <T>(callback: () => Promise<T>) => callback() },
      { transitionPurchaseOrder: transition },
    ),
    transition,
  };
}

describe('WorkflowService generic document integration', () => {
  it('completes an unconfigured branch submission without approval', async () => {
    const transition = vi.fn().mockResolvedValue({ id: 'po', status: 'APPROVED' });
    const { service: workflow } = service({
      getActiveDefinition: vi.fn().mockResolvedValue(null),
    } as unknown as WorkflowRepository, transition);

    await expect(workflow.onDocumentSubmitted(context, 'PROCUREMENT.PURCHASE_ORDER', 'po', 2, 'submit-key')).resolves.toEqual({ status: 'APPROVED' });
    expect(transition).toHaveBeenCalledWith(context, { id: 'po', status: 'APPROVED', expectedVersion: 2 });
  });

  it('fails closed when an unconfigured document has no active workflow definition', async () => {
    const transition = vi.fn();
    const { service: workflow } = service({
      getActiveDefinition: vi.fn().mockResolvedValue(null),
    } as unknown as WorkflowRepository, transition);

    await expect(workflow.onDocumentSubmitted(context, 'SALES_ORDER', 'order', 2, 'submit-key'))
      .rejects.toThrow('Workflow integration is not configured for SALES_ORDER.');
    expect(transition).not.toHaveBeenCalled();
  });

  it('creates a new workflow instance for an approval-required document submission', async () => {
    const definition = {
      id: randomUUID(),
      versionId: randomUUID(),
      tenantId: context.tenantId,
      branchId: context.branchId,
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
    const createInstance = vi.fn().mockResolvedValue({ id: randomUUID(), status: 'RUNNING', version: 1, documentType: 'PROCUREMENT.PURCHASE_ORDER', documentId: 'po', documentVersion: 2 });
    const { service: workflow } = service({
      getActiveDefinition: vi.fn().mockResolvedValue(definition),
      createInstance,
    } as unknown as WorkflowRepository);

    await expect(workflow.onDocumentSubmitted(context, 'PROCUREMENT.PURCHASE_ORDER', 'po', 2, 'submit-key')).resolves.toEqual({ status: 'RUNNING' });
    expect(createInstance).toHaveBeenCalledWith(context, definition, 'PROCUREMENT.PURCHASE_ORDER', 'po', 2, 'submit-key');
  });

  it('rejects approval-required submissions without a registered document integration', async () => {
    const createInstance = vi.fn();
    const { service: workflow } = service({
      getActiveDefinition: vi.fn().mockResolvedValue({ approvalRequired: true }),
      createInstance,
    } as unknown as WorkflowRepository);

    await expect(workflow.onDocumentSubmitted(context, 'UNSUPPORTED_DOCUMENT', 'document', 1, 'submit-key'))
      .rejects.toThrow('Workflow integration is not configured for UNSUPPORTED_DOCUMENT.');
    expect(createInstance).not.toHaveBeenCalled();
  });

  it('fails closed when an unregistered document has approval disabled', async () => {
    const transition = vi.fn();
    const { service: workflow } = service({
      getActiveDefinition: vi.fn().mockResolvedValue({ approvalRequired: false }),
    } as unknown as WorkflowRepository, transition);

    await expect(workflow.onDocumentSubmitted(context, 'SALES_ORDER', 'order', 2, 'submit-key'))
      .rejects.toThrow('Workflow integration is not configured for SALES_ORDER.');
    expect(transition).not.toHaveBeenCalled();
  });

  it('approves a submitted document when the active branch policy disables approval', async () => {
    const transition = vi.fn().mockResolvedValue({ id: 'po', status: 'APPROVED' });
    const { service: workflow } = service({
      getActiveDefinition: vi.fn().mockResolvedValue({
        tenantId: context.tenantId,
        branchId: context.branchId,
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
    } as unknown as WorkflowRepository, transition);

    await expect(workflow.onDocumentSubmitted(context, 'PROCUREMENT.PURCHASE_ORDER', 'po', 2, 'submit-key')).resolves.toEqual({ status: 'APPROVED' });
    expect(transition).toHaveBeenCalledWith(context, { id: 'po', status: 'APPROVED', expectedVersion: 2 });
  });

  it('delegates rejection and approval transitions to Procurement using generic document metadata', async () => {
    const transition = vi.fn().mockResolvedValue({ id: 'po', status: 'REJECTED' });
    const { service: workflow } = service({
      decide: vi.fn().mockResolvedValue({
        status: 'REJECTED',
        documentType: 'PROCUREMENT.PURCHASE_ORDER',
        documentId: 'po',
        documentVersion: 3,
        documentStatus: 'REJECTED',
      }),
    } as unknown as WorkflowRepository, transition);

    await workflow.decideDocument(context, 'instance', 'task', 'REJECT', 1, 'decision-key');
    expect(transition).toHaveBeenCalledWith(context, { id: 'po', status: 'REJECTED', expectedVersion: 3 });
  });

  it('rejects decisions for documents without a registered integration instead of mutating a Purchase Order', async () => {
    const transition = vi.fn();
    const { service: workflow } = service({
      decide: vi.fn().mockResolvedValue({
        status: 'REJECTED',
        documentType: 'UNSUPPORTED_DOCUMENT',
        documentId: 'document',
        documentVersion: 3,
        documentStatus: 'REJECTED',
      }),
    } as unknown as WorkflowRepository, transition);

    await expect(workflow.decideDocument(context, 'instance', 'task', 'REJECT', 1, 'decision-key'))
      .rejects.toThrow('Workflow integration is not configured for UNSUPPORTED_DOCUMENT.');
    expect(transition).not.toHaveBeenCalled();
  });
});
