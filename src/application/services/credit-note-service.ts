import { validate as isUuid } from 'uuid';
import type { AuditLogger } from '../contracts/audit.js';
import type { AuthorizationService } from './authorization-service.js';
import type { ModuleAccessService } from './module-access-service.js';
import type { CreditNoteRecord, CreditNoteRepository } from '../../domain/contracts/repositories.js';
import {
  CREDIT_NOTE_PERMISSIONS,
  type CreditNotePermission,
  type CreditNoteStatus,
} from '../../domain/contracts/credit-note.js';
import { ConflictError, ForbiddenError, NotFoundError, UnauthorizedError, ValidationError } from '../../domain/errors.js';
import type { FinancePostingPort } from '../../domain/contracts/sales-dependencies.js';
import type { WorkflowService } from './workflow-service.js';
export interface CreditNoteContext {
  tenantId: string;
  branchId: string;
  financialYearId: string;
  userId: string;
}
export interface CreditNoteTransactionRunner {
  runInTransaction<T>(callback: () => Promise<T>): Promise<T>;
}
const transitions: Record<CreditNoteStatus, CreditNoteStatus[]> = {
  DRAFT: ['ISSUED', 'CANCELLED'],
  ISSUED: [],
  CANCELLED: [],
};
export class CreditNoteService {
  constructor(
    private readonly repository: CreditNoteRepository,
    private readonly auth: Pick<AuthorizationService, 'hasPermission'> &
      Partial<Pick<AuthorizationService, 'hasBranchAccess' | 'hasFinancialYearAccess'>>,
    private readonly modules: Pick<ModuleAccessService, 'isModuleEnabled'>,
    private readonly audit: AuditLogger,
    private readonly tx: CreditNoteTransactionRunner,
    private readonly finance?: FinancePostingPort,
    private readonly workflowRef?: { current?: Pick<WorkflowService, 'onDocumentSubmitted'> },
  ) {}
  async submitForApproval(c: CreditNoteContext, id: string, expectedVersion: number) {
    await this.authorize(c, CREDIT_NOTE_PERMISSIONS.issue);
    this.id(id, 'Credit Note ID');
    this.version(expectedVersion);
    if (!this.workflowRef?.current)
      throw new ValidationError('Workflow service is not configured.');
    return this.tx.runInTransaction(async () => {
      const current = await this.repository.getById(
        c.tenantId,
        c.branchId,
        c.financialYearId,
        id,
      );
      if (!current) throw new NotFoundError('Credit Note not found.');
      if (current.versionNumber !== expectedVersion)
        throw new ConflictError('Document changed after it was loaded. Refresh and retry submission.');
      if (current.status !== 'DRAFT')
        throw new ValidationError('Only draft credit notes can be submitted.');
      return this.workflowRef!.current!.onDocumentSubmitted(
        c as any,
        'SALES_CREDIT_NOTE',
        id,
        expectedVersion,
        `sales-credit-note:${id}:v${expectedVersion}`,
      );
    });
  }
  async applyWorkflowDecision(
    c: CreditNoteContext,
    id: string,
    status: 'APPROVED' | 'REJECTED' | 'CORRECTION',
    expectedVersion?: number,
  ) {
    const current = await this.get(c, id);
    if (status === 'APPROVED') {
      if (current.status === 'ISSUED') return current;
      if (expectedVersion !== undefined && current.versionNumber !== expectedVersion)
        throw new ConflictError('Document changed after workflow submission; approval was not applied.');
      return this.transition(c, id, 'ISSUED', current.versionNumber);
    }
    if (status === 'REJECTED') {
      if (current.status === 'CANCELLED') return current;
      if (expectedVersion !== undefined && current.versionNumber !== expectedVersion)
        throw new ConflictError('Document changed after workflow submission; approval was not applied.');
      return this.transition(c, id, 'CANCELLED', current.versionNumber);
    }
    return current;
  }
  async create(
    c: CreditNoteContext,
    input: { returnId: string; idempotencyKey: string; notes?: string | null },
  ): Promise<CreditNoteRecord> {
    await this.authorize(c, CREDIT_NOTE_PERMISSIONS.create);
    this.id(input.returnId, 'Return ID');
    const k = input.idempotencyKey?.trim();
    if (!k || k.length > 128)
      throw new ValidationError('Idempotency key is required and must be at most 128 characters.');
    const allowReplay = await this.auth.hasPermission(c.tenantId, c.userId, CREDIT_NOTE_PERMISSIONS.read);
    return this.tx.runInTransaction(async () => {
      const v = await this.repository.create({
        ...c,
        returnId: input.returnId,
        idempotencyKey: k,
        notes: input.notes ?? null,
        actorUserId: c.userId,
        allowReplay,
      });
      await this.audit.record(
        {
          tenantId: c.tenantId,
          actorUserId: c.userId,
          action: 'credit_note.created',
          resourceType: 'sales_credit_note',
          resourceId: v.id,
          outcome: 'success',
        },
        { requireTransaction: true },
      );
      return v;
    });
  }
  async get(c: CreditNoteContext, id: string) {
    await this.authorize(c, CREDIT_NOTE_PERMISSIONS.read);
    this.id(id, 'Credit Note ID');
    const v = await this.repository.getById(c.tenantId, c.branchId, c.financialYearId, id);
    if (!v) throw new NotFoundError('Credit Note not found.');
    return v;
  }
  async list(c: CreditNoteContext, input: { page: number; pageSize: number; order: 'asc' | 'desc'; search?: string }) {
    await this.authorize(c, CREDIT_NOTE_PERMISSIONS.read);
    return this.repository.list(c.tenantId, {
      ...input,
      branchId: c.branchId,
      financialYearId: c.financialYearId,
    });
  }
  async update(c: CreditNoteContext, id: string, input: { notes?: string | null; expectedVersion: number }) {
    await this.authorize(c, CREDIT_NOTE_PERMISSIONS.update);
    this.id(id, 'Credit Note ID');
    this.version(input.expectedVersion);
    const v = await this.repository.update({
      ...c,
      creditNoteId: id,
      notes: input.notes ?? null,
      expectedVersion: input.expectedVersion,
      actorUserId: c.userId,
    });
    if (!v) throw new ValidationError('Draft credit note not found or version conflict.');
    return v;
  }
  async transition(c: CreditNoteContext, id: string, status: CreditNoteStatus, expectedVersion: number) {
    await this.authorize(c, status === 'ISSUED' ? CREDIT_NOTE_PERMISSIONS.issue : CREDIT_NOTE_PERMISSIONS.cancel);
    this.id(id, 'Credit Note ID');
    this.version(expectedVersion);
    return this.tx.runInTransaction(async () => {
      const current = await this.get(c, id);
      if (!transitions[current.status].includes(status))
        throw new ValidationError(`Credit Note cannot transition from ${current.status} to ${status}.`);
      let transitionVersion = expectedVersion;
      if (status === 'ISSUED') {
        if (!this.finance || !this.repository.updateFinanceStatus)
          throw new ValidationError('Finance provider is not configured.');
        const amount = current.items.reduce((total, item) => total + item.lineTotal, 0);
        const posting = await this.finance.submitSalesDocument(
          { ...c, actorUserId: c.userId, correlationId: id, idempotencyKey: `credit-note-finance:${id}` },
          'CREDIT_NOTE',
          id,
          amount,
        );
        if (posting.status !== 'POSTED' || !posting.reference)
          throw new ValidationError('Finance credit adjustment failed.');
        const posted = await this.repository.updateFinanceStatus({
          ...c,
          creditNoteId: id,
          financeReference: posting.reference,
          actorUserId: c.userId,
        });
        if (!posted) throw new ValidationError('Credit Note finance status could not be persisted.');
        transitionVersion++;
      }
      const v = await this.repository.transition({
        ...c,
        creditNoteId: id,
        status,
        expectedVersion: transitionVersion,
        actorUserId: c.userId,
      });
      if (!v) throw new ValidationError('Credit Note not found or version conflict.');
      await this.audit.record(
        {
          tenantId: c.tenantId,
          actorUserId: c.userId,
          action: `credit_note.${status.toLowerCase()}`,
          resourceType: 'sales_credit_note',
          resourceId: id,
          outcome: 'success',
        },
        { requireTransaction: true },
      );
      return v;
    });
  }
  private async authorize(c: CreditNoteContext, p: CreditNotePermission) {
    if (!c.userId?.trim()) throw new UnauthorizedError();
    for (const [v, l] of [
      [c.tenantId, 'Tenant ID'],
      [c.branchId, 'Branch ID'],
      [c.financialYearId, 'Financial Year ID'],
      [c.userId, 'User ID'],
    ] as const)
      this.id(v, l);
    if (!(await this.modules.isModuleEnabled(c.tenantId, 'sales')))
      throw new ForbiddenError('Sales module is not enabled.');
    if (this.auth.hasBranchAccess && !(await this.auth.hasBranchAccess(c.tenantId, c.userId, c.branchId)))
      throw new ForbiddenError('User is not authorized for this branch.');
    if (this.auth.hasFinancialYearAccess && !(await this.auth.hasFinancialYearAccess(c.tenantId, c.financialYearId, c.branchId)))
      throw new ForbiddenError('Financial Year is not valid for this branch.');
    if (!(await this.auth.hasPermission(c.tenantId, c.userId, p)))
      throw new ForbiddenError('Insufficient Credit Note permission.');
  }
  private id(v: string, l: string) {
    if (!v || !isUuid(v)) throw new ValidationError(`${l} must be a valid UUID.`);
  }
  private version(v: number) {
    if (!Number.isInteger(v) || v < 1) throw new ValidationError('Expected version must be a positive integer.');
  }
}
