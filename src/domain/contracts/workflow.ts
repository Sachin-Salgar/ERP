import type { ProcurementContext } from './procurement.js';

export const WORKFLOW_CONFIGURATION_PERMISSION = 'workflow.configuration.manage';
export const WORKFLOW_MODULE_CODE = 'workflow';

export const WORKFLOW_DOCUMENT_SOURCE_MODULES = {
  PURCHASE_ORDER: 'purchase',
  'PROCUREMENT.PURCHASE_ORDER': 'purchase',
  HR_LEAVE_REQUEST: 'hr',
  HR_RECRUITMENT_REQUISITION: 'hr',
  HR_JOB_OPENING: 'hr',
  HR_PAYROLL_RUN: 'hr',
  HR_ATTENDANCE_CORRECTION: 'hr',
  HR_EMPLOYEE_REQUEST: 'hr',
  HR_PAYROLL_REIMBURSEMENT: 'hr',
  HR_PAYROLL_LOAN: 'hr',
  HR_PAYSLIP_RELEASE: 'hr',
  SALES_QUOTATION: 'sales',
  SALES_ORDER: 'sales',
  SALES_RETURN: 'sales',
  SALES_INVOICE: 'sales',
  SALES_CREDIT_NOTE: 'sales',
} as const;

export type WorkflowSourceModule =
  (typeof WORKFLOW_DOCUMENT_SOURCE_MODULES)[keyof typeof WORKFLOW_DOCUMENT_SOURCE_MODULES];

export function workflowSourceModuleForDocumentType(documentType: string): WorkflowSourceModule | null {
  if (!Object.prototype.hasOwnProperty.call(WORKFLOW_DOCUMENT_SOURCE_MODULES, documentType)) return null;
  return WORKFLOW_DOCUMENT_SOURCE_MODULES[documentType as keyof typeof WORKFLOW_DOCUMENT_SOURCE_MODULES] ?? null;
}

export type WorkflowDefinitionStatus = 'DRAFT' | 'VALIDATED' | 'ACTIVE' | 'SUPERSEDED' | 'RETIRED';
export type WorkflowInstanceStatus = 'RUNNING' | 'COMPLETED' | 'REJECTED' | 'CORRECTION_REQUESTED' | 'CANCELLED';
export type WorkflowLevelPolicy = 'ALL' | 'ANY';

export interface WorkflowLevelInput {
  levelNumber: number;
  completionPolicy: WorkflowLevelPolicy;
  approverUserIds: string[];
  restartOnCorrection?: boolean;
}

export interface WorkflowDefinitionInput {
  tenantId: string;
  branchId: string;
  sourceModule: WorkflowSourceModule;
  documentType: string;
  name: string;
  approvalRequired: boolean;
  allowCorrection: boolean;
  allowDelegation: boolean;
  escalationAfterMinutes?: number | null;
  levels: WorkflowLevelInput[];
}

export interface WorkflowDefinition extends WorkflowDefinitionInput {
  id: string;
  versionId: string;
  version: number;
  status: WorkflowDefinitionStatus;
  effectiveFrom: string | null;
  effectiveTo: string | null;
}

export interface WorkflowRuntimeDocument {
  sourceModule: WorkflowSourceModule;
  documentType: string;
  documentId: string;
  documentVersion: number;
}

export interface WorkflowDelegation {
  id: string;
  taskId: string;
  delegateUserId: string;
  validFrom: Date;
  validTo: Date;
}

export interface WorkflowModuleAccessPort {
  isModuleEnabled(tenantId: string, moduleCode: string): Promise<boolean>;
}

export interface WorkflowRepository {
  createDefinition(input: WorkflowDefinitionInput & { createdBy: string }): Promise<WorkflowDefinition>;
  validateDefinition(
    tenantId: string,
    branchId: string,
    versionId: string,
    actorUserId: string,
  ): Promise<WorkflowDefinition | null>;
  activateDefinition(
    tenantId: string,
    branchId: string,
    versionId: string,
    actorUserId: string,
  ): Promise<WorkflowDefinition | null>;
  listDefinitions(
    tenantId: string,
    branchId: string,
    page: number,
    pageSize: number,
  ): Promise<{ items: WorkflowDefinition[]; total: number }>;
  getActiveDefinition(
    tenantId: string,
    branchId: string,
    sourceModule: WorkflowSourceModule,
    documentType: string,
  ): Promise<WorkflowDefinition | null>;
  createInstance(
    context: ProcurementContext,
    definition: WorkflowDefinition,
    documentType: string,
    documentId: string,
    documentVersion: number,
    operationKey: string,
  ): Promise<{
    id: string;
    status: WorkflowInstanceStatus;
    version: number;
    documentType: string;
    documentId: string;
    documentVersion: number;
    created: boolean;
  }>;
  getInstance(context: ProcurementContext, instanceId: string): Promise<unknown | null>;
  listInstances(context: ProcurementContext, documentType?: string, documentId?: string): Promise<unknown[]>;
  listTasks(context: ProcurementContext): Promise<unknown[]>;
  decide(
    context: ProcurementContext,
    instanceId: string,
    taskId: string,
    decision: 'APPROVE' | 'REJECT' | 'CORRECTION',
    expectedVersion: number,
    operationKey: string,
  ): Promise<{
    status: WorkflowInstanceStatus;
    sourceModule?: WorkflowSourceModule;
    documentType?: string;
    documentId?: string;
    documentVersion?: number;
    documentStatus?: string;
    alreadyApplied?: boolean;
  }>;
  createDelegation(
    context: ProcurementContext,
    input: { taskId: string; delegateUserId: string; validFrom: string; validTo: string },
  ): Promise<WorkflowDelegation>;
  revokeDelegation(context: ProcurementContext, delegationId: string): Promise<boolean>;
  triggerEscalation(context: ProcurementContext, instanceId: string): Promise<boolean>;
}

export interface ProcurementWorkflowPort {
  onDocumentSubmitted(
    context: ProcurementContext,
    documentType: string,
    documentId: string,
    expectedVersion: number,
    operationKey: string,
    options?: { requireActiveDefinition?: boolean },
  ): Promise<{ status: string }>;
  onPurchaseOrderSubmitted(
    context: ProcurementContext,
    purchaseOrderId: string,
    expectedVersion: number,
    operationKey: string,
  ): Promise<{ status: string }>;
  transitionPurchaseOrder(
    context: ProcurementContext,
    purchaseOrderId: string,
    status: 'APPROVED' | 'REJECTED' | 'DRAFT',
    expectedVersion: number,
  ): Promise<unknown>;
}
