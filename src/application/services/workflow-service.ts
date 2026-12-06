import { ForbiddenError, NotFoundError, ValidationError } from '../../domain/errors.js';
import {
  type WorkflowModuleAccessPort,
  type ProcurementWorkflowPort,
  type WorkflowSourceModule,
  type WorkflowDefinitionInput,
  type WorkflowRepository,
  workflowSourceModuleForDocumentType,
} from '../../domain/contracts/workflow.js';
import type { AuditLogger } from '../contracts/audit.js';
import type { NotificationServicePort, SchedulerServicePort } from '../contracts/operational-services.js';
import type { ProcurementContext } from '../../domain/contracts/procurement.js';

export class WorkflowService implements ProcurementWorkflowPort {
  constructor(
    private readonly repository: WorkflowRepository,
    private readonly audit: AuditLogger,
    private readonly tx: { runInTransaction<T>(callback: () => Promise<T>): Promise<T> },
    private readonly procurement: {
      transitionPurchaseOrder: (
        context: ProcurementContext,
        input: { id: string; status: string; expectedVersion: number },
      ) => Promise<unknown>;
      transitionPurchaseOrderFromWorkflow?: (
        context: ProcurementContext,
        input: { id: string; status: 'APPROVED' | 'REJECTED' | 'DRAFT'; expectedVersion: number },
      ) => Promise<unknown>;
    },
    private readonly moduleAccess: WorkflowModuleAccessPort,
    private readonly notifications?: NotificationServicePort,
    private readonly scheduler?: SchedulerServicePort,
  ) {
    this.documentHandlers = new Map();
  }

  private readonly documentHandlers: Map<
    string,
    {
      sourceModule: WorkflowSourceModule;
      handler: (
        context: ProcurementContext,
        documentId: string,
        status: 'APPROVED' | 'REJECTED' | 'CORRECTION',
        expectedVersion: number,
      ) => Promise<unknown>;
    }
  >;

  registerDocumentHandler(
    documentType: string,
    handler: (
      context: ProcurementContext,
      documentId: string,
      status: 'APPROVED' | 'REJECTED' | 'CORRECTION',
      expectedVersion: number,
    ) => Promise<unknown>,
  ) {
    const sourceModule = workflowSourceModuleForDocumentType(documentType);
    if (!sourceModule) throw new ValidationError(`Workflow integration is not configured for ${documentType}.`);
    this.documentHandlers.set(documentType, { sourceModule, handler });
  }

  async createDefinition(
    context: ProcurementContext,
    input: Omit<WorkflowDefinitionInput, 'tenantId' | 'branchId' | 'sourceModule'>,
  ) {
    if (input.approvalRequired && input.levels.length === 0)
      throw new ValidationError('Approval-required workflows need at least one approval level.');
    const sourceModule = this.sourceModule(input.documentType);
    await this.assertModuleEnabled(context.tenantId, sourceModule);
    const definition = await this.repository.createDefinition({
      ...input,
      tenantId: context.tenantId,
      branchId: context.branchId,
      sourceModule,
      createdBy: context.userId,
    });
    await this.audit.record({
      tenantId: context.tenantId,
      actorUserId: context.userId,
      action: 'workflow.definition.created',
      resourceType: 'workflow_definition',
      resourceId: definition.id,
      outcome: 'success',
    });
    return definition;
  }

  async validateDefinition(context: ProcurementContext, versionId: string) {
    const definition = await this.repository.validateDefinition(
      context.tenantId,
      context.branchId,
      versionId,
      context.userId,
    );
    if (!definition) throw new NotFoundError('Workflow definition version not found.');
    await this.audit.record({
      tenantId: context.tenantId,
      actorUserId: context.userId,
      action: 'workflow.configuration.validated',
      resourceType: 'workflow_definition_version',
      resourceId: versionId,
      outcome: 'success',
    });
    return definition;
  }

  async activateDefinition(context: ProcurementContext, versionId: string) {
    const definition = await this.repository.activateDefinition(
      context.tenantId,
      context.branchId,
      versionId,
      context.userId,
    );
    if (!definition) throw new ValidationError('Only a validated workflow definition can be activated.');
    await this.audit.record({
      tenantId: context.tenantId,
      actorUserId: context.userId,
      action: 'workflow.configuration.activated',
      resourceType: 'workflow_definition_version',
      resourceId: versionId,
      outcome: 'success',
    });
    return definition;
  }

  async listDefinitions(context: ProcurementContext, page: number, pageSize: number) {
    return this.repository.listDefinitions(context.tenantId, context.branchId, page, pageSize);
  }

  async onDocumentSubmitted(
    context: ProcurementContext,
    documentType: string,
    documentId: string,
    expectedVersion: number,
    operationKey: string,
    options: { requireActiveDefinition?: boolean } = {},
  ) {
    const sourceModule = this.sourceModule(documentType);
    await this.assertModuleEnabled(context.tenantId, sourceModule);
    const definition = await this.repository.getActiveDefinition(
      context.tenantId,
      context.branchId,
      sourceModule,
      documentType,
    );
    if (!definition) {
      if (options.requireActiveDefinition) {
        throw new ValidationError('An active branch-specific Workflow configuration is required for this document.');
      }
      await this.applyDocumentStatus(context, sourceModule, documentType, documentId, 'APPROVED', expectedVersion);
      return { status: 'APPROVED' };
    }
    if (!definition.approvalRequired) {
      await this.applyDocumentStatus(context, sourceModule, documentType, documentId, 'APPROVED', expectedVersion);
      return { status: 'APPROVED' };
    }
    if (definition.sourceModule !== sourceModule)
      throw new ValidationError(`Workflow source module does not match ${documentType}.`);
    if (!this.documentHandlers.has(documentType) && !this.isPurchaseOrderDocument(documentType))
      throw new ValidationError(`Workflow integration is not configured for ${documentType}.`);
    const instance = await this.repository.createInstance(
      context,
      definition,
      documentType,
      documentId,
      expectedVersion,
      operationKey,
    );
    if (instance.created) {
      if (this.scheduler && definition.escalationAfterMinutes) {
        await this.scheduler.schedule({
          tenantId: context.tenantId,
          jobType: 'workflow.escalation',
          payload: {
            workflowInstanceId: instance.id,
            branchId: context.branchId,
            sourceModule,
            documentType,
            documentId,
          },
          scheduleKind: 'once',
          nextRunAt: new Date(Date.now() + definition.escalationAfterMinutes * 60_000),
          maxAttempts: 5,
        });
      }
      await this.audit.record({
        tenantId: context.tenantId,
        actorUserId: context.userId,
        action: 'workflow.submitted',
        resourceType: 'workflow_instance',
        resourceId: instance.id,
        outcome: 'success',
      });
    }
    return { status: instance.status };
  }

  async onPurchaseOrderSubmitted(
    context: ProcurementContext,
    purchaseOrderId: string,
    expectedVersion: number,
    operationKey: string,
  ) {
    return this.onDocumentSubmitted(context, 'PURCHASE_ORDER', purchaseOrderId, expectedVersion, operationKey);
  }

  async transitionPurchaseOrder(
    context: ProcurementContext,
    purchaseOrderId: string,
    status: 'APPROVED' | 'REJECTED' | 'DRAFT',
    expectedVersion: number,
  ) {
    return this.procurement.transitionPurchaseOrder(context, { id: purchaseOrderId, status, expectedVersion });
  }

  async getInstance(context: ProcurementContext, id: string) {
    const value = await this.repository.getInstance(context, id);
    if (!value) throw new NotFoundError('Workflow instance not found.');
    return value;
  }

  async listInstances(context: ProcurementContext, documentType?: string, documentId?: string) {
    return this.repository.listInstances(context, documentType, documentId);
  }

  async listTasks(context: ProcurementContext) {
    return this.repository.listTasks(context);
  }

  async decideDocument(
    context: ProcurementContext,
    instanceId: string,
    taskId: string,
    decision: 'APPROVE' | 'REJECT' | 'CORRECTION',
    expectedVersion: number,
    operationKey: string,
  ) {
    const result = await this.tx.runInTransaction(async () => {
      const decisionResult = await this.repository.decide(
        context,
        instanceId,
        taskId,
        decision,
        expectedVersion,
        operationKey,
      );
      if (
        !decisionResult.alreadyApplied &&
        decisionResult.documentStatus &&
        decisionResult.documentId &&
        decisionResult.documentVersion
      ) {
        const sourceModule = decisionResult.sourceModule;
        if (!sourceModule || sourceModule !== this.sourceModule(decisionResult.documentType ?? ''))
          throw new ValidationError('Workflow source module does not match its document type.');
        await this.applyDocumentStatus(
          context,
          sourceModule,
          decisionResult.documentType ?? '',
          decisionResult.documentId,
          decisionResult.documentStatus as 'APPROVED' | 'REJECTED' | 'CORRECTION',
          decisionResult.documentVersion,
        );
      }

      await this.audit.record(
        {
          tenantId: context.tenantId,
          actorUserId: context.userId,
          action: `workflow.${decision.toLowerCase()}`,
          resourceType: 'workflow_instance',
          resourceId: instanceId,
          outcome: 'success',
        },
        { requireTransaction: true },
      );
      return decisionResult;
    });
    if (this.notifications && result.documentStatus && !result.alreadyApplied) {
      await this.notifications.enqueue({
        tenantId: context.tenantId,
        channel: 'in_app',
        templateKey: `workflow.${decision.toLowerCase()}`,
        payload: {
          workflowInstanceId: instanceId,
          ...(result.documentType ? { documentType: result.documentType } : {}),
          ...(result.documentStatus ? { status: result.documentStatus } : {}),
        },
      });
    }
    return result;
  }

  private transitionPurchaseOrderFromWorkflow(
    context: ProcurementContext,
    input: { id: string; status: 'APPROVED' | 'REJECTED' | 'DRAFT'; expectedVersion: number },
  ) {
    return this.procurement.transitionPurchaseOrderFromWorkflow
      ? this.procurement.transitionPurchaseOrderFromWorkflow(context, input)
      : this.procurement.transitionPurchaseOrder
        ? this.procurement.transitionPurchaseOrder(context, input)
        : Promise.reject(new ValidationError('Workflow procurement transition is not configured.'));
  }

  private sourceModule(documentType: string): WorkflowSourceModule {
    const sourceModule = workflowSourceModuleForDocumentType(documentType);
    if (!sourceModule) throw new ValidationError(`Workflow integration is not configured for ${documentType}.`);
    return sourceModule;
  }

  private async assertModuleEnabled(tenantId: string, sourceModule: WorkflowSourceModule) {
    if (!(await this.moduleAccess.isModuleEnabled(tenantId, sourceModule)))
      throw new ForbiddenError('The source module is not enabled for this tenant.');
  }

  private isPurchaseOrderDocument(documentType: string) {
    return this.sourceModule(documentType) === 'purchase';
  }

  private async applyDocumentStatus(
    context: ProcurementContext,
    sourceModule: WorkflowSourceModule,
    documentType: string,
    documentId: string,
    status: 'APPROVED' | 'REJECTED' | 'CORRECTION',
    expectedVersion: number,
  ) {
    if (this.sourceModule(documentType) !== sourceModule)
      throw new ValidationError(`Workflow source module does not match ${documentType}.`);
    const integration = this.documentHandlers.get(documentType);
    if (integration) {
      if (integration.sourceModule !== sourceModule)
        throw new ValidationError(`Workflow integration is not configured for ${documentType}.`);
      await integration.handler(context, documentId, status, expectedVersion);
      return;
    }
    if (!this.isPurchaseOrderDocument(documentType)) {
      throw new ValidationError(`Workflow integration is not configured for ${documentType}.`);
    }
    await this.transitionPurchaseOrderFromWorkflow(context, {
      id: documentId,
      status: status === 'CORRECTION' ? 'DRAFT' : status,
      expectedVersion,
    });
  }

  async decide(
    context: ProcurementContext,
    instanceId: string,
    taskId: string,
    decision: 'APPROVE' | 'REJECT' | 'CORRECTION',
    expectedVersion: number,
    operationKey: string,
  ) {
    return this.decideDocument(context, instanceId, taskId, decision, expectedVersion, operationKey);
  }

  async createDelegation(
    context: ProcurementContext,
    input: { taskId: string; delegateUserId: string; validFrom: string; validTo: string },
  ) {
    const validFrom = Date.parse(input.validFrom);
    const validTo = Date.parse(input.validTo);
    if (!Number.isFinite(validFrom) || !Number.isFinite(validTo) || validTo <= validFrom)
      throw new ValidationError('Delegation validity period is invalid.');
    return this.repository.createDelegation(context, input);
  }

  async revokeDelegation(context: ProcurementContext, delegationId: string) {
    return this.repository.revokeDelegation(context, delegationId);
  }

  async triggerEscalation(context: ProcurementContext, instanceId: string) {
    return this.repository.triggerEscalation(context, instanceId);
  }
}
