import { validate as isUuid } from 'uuid';
import type { AuditLogger } from '../contracts/audit.js';
import type { AuthorizationService } from './authorization-service.js';
import type { ModuleAccessService } from './module-access-service.js';
import type { InvoiceRecord, InvoiceRepository } from '../../domain/contracts/repositories.js';
import { INVOICE_PERMISSIONS, type InvoicePermission, type InvoiceStatus } from '../../domain/contracts/invoice.js';
import { ConflictError, ForbiddenError, NotFoundError, UnauthorizedError, ValidationError } from '../../domain/errors.js';
import type {
  CustomerInvoicePaymentTermsPort,
  TaxCalculationPort,
} from '../../domain/contracts/sales-dependencies.js';
import type { FinancePostingPort } from '../../domain/contracts/sales-dependencies.js';
import type { WorkflowService } from './workflow-service.js';

export interface InvoiceContext {
  tenantId: string;
  branchId: string;
  financialYearId: string;
  userId: string;
}
export interface InvoiceTransactionRunner {
  runInTransaction<T>(callback: () => Promise<T>): Promise<T>;
}
const transitions: Record<InvoiceStatus, InvoiceStatus[]> = {
  DRAFT: ['ISSUED', 'CANCELLED'],
  ISSUED: [],
  CANCELLED: [],
};

export class InvoiceService {
  constructor(
    private readonly repository: InvoiceRepository,
    private readonly authorizationService: Pick<AuthorizationService, 'hasPermission'> &
      Partial<Pick<AuthorizationService, 'hasBranchAccess' | 'hasFinancialYearAccess'>>,
    private readonly moduleAccessService: Pick<ModuleAccessService, 'isModuleEnabled'>,
    private readonly auditLogger: AuditLogger,
    private readonly transactionRunner: InvoiceTransactionRunner,
    private readonly tax?: TaxCalculationPort,
    private readonly finance?: FinancePostingPort,
    private readonly workflowRef?: { current?: Pick<WorkflowService, 'onDocumentSubmitted'> },
    private readonly customerInvoicePaymentTerms?: CustomerInvoicePaymentTermsPort,
  ) {}
  async submitForApproval(context: InvoiceContext, id: string, expectedVersion: number) {
    await this.authorize(context, INVOICE_PERMISSIONS.issue);
    this.validateId(id, 'Invoice ID');
    this.validateVersion(expectedVersion);
    if (!this.workflowRef?.current)
      throw new ValidationError('Workflow service is not configured.');
    return this.transactionRunner.runInTransaction(async () => {
      const current = await this.repository.getById(
        context.tenantId,
        context.branchId,
        context.financialYearId,
        id,
      );
      if (!current) throw new NotFoundError('Invoice not found.');
      if (current.versionNumber !== expectedVersion)
        throw new ConflictError('Document changed after it was loaded. Refresh and retry submission.');
      if (current.status !== 'DRAFT')
        throw new ValidationError('Only draft invoices can be submitted.');
      return this.workflowRef!.current!.onDocumentSubmitted(
        context as any,
        'SALES_INVOICE',
        id,
        expectedVersion,
        `sales-invoice:${id}:v${expectedVersion}`,
      );
    });
  }
  async applyWorkflowDecision(
    context: InvoiceContext,
    id: string,
    status: 'APPROVED' | 'REJECTED' | 'CORRECTION',
    expectedVersion?: number,
  ) {
    const current = await this.get(context, id);
    if (status === 'APPROVED') {
      if (current.status === 'ISSUED') return current;
      if (expectedVersion !== undefined && current.versionNumber !== expectedVersion)
        throw new ConflictError('Document changed after workflow submission; approval was not applied.');
      return this.transition(context, id, 'ISSUED', current.versionNumber);
    }
    const target: InvoiceStatus = status === 'REJECTED' ? 'CANCELLED' : 'DRAFT';
    if (current.status === target) return current;
      if (expectedVersion !== undefined && current.versionNumber !== expectedVersion)
        throw new ConflictError('Document changed after workflow submission; approval was not applied.');
    if (target === 'DRAFT') return this.get(context, id);
    return this.transition(context, id, target, current.versionNumber);
  }
  async create(
    context: InvoiceContext,
    input: { deliveryId: string; idempotencyKey: string; notes?: string | null },
  ): Promise<InvoiceRecord> {
    await this.authorize(context, INVOICE_PERMISSIONS.create);
    this.validateId(input.deliveryId, 'Delivery ID');
    const key = input.idempotencyKey?.trim();
    if (!key || key.length > 128)
      throw new ValidationError('Idempotency key is required and must be at most 128 characters.');
    const allowReplay = await this.authorizationService.hasPermission(
      context.tenantId,
      context.userId,
      INVOICE_PERMISSIONS.read,
    );
    return this.transactionRunner.runInTransaction(async () => {
      const invoice = await this.repository.create({
        ...context,
        deliveryId: input.deliveryId,
        idempotencyKey: key,
        notes: input.notes ?? null,
        actorUserId: context.userId,
        allowReplay,
      });
      await this.auditLogger.record(
        {
          tenantId: context.tenantId,
          actorUserId: context.userId,
          action: 'invoice.created',
          resourceType: 'sales_invoice',
          resourceId: invoice.id,
          outcome: 'success',
        },
        { requireTransaction: true },
      );
      return invoice;
    });
  }
  async get(context: InvoiceContext, id: string) {
    await this.authorize(context, INVOICE_PERMISSIONS.read);
    this.validateId(id, 'Invoice ID');
    const invoice = await this.repository.getById(
      context.tenantId,
      context.branchId,
      context.financialYearId,
      id,
    );
    if (!invoice) throw new NotFoundError('Invoice not found.');
    return invoice;
  }
  async list(
    context: InvoiceContext,
    input: { page: number; pageSize: number; order: 'asc' | 'desc'; search?: string },
  ) {
    await this.authorize(context, INVOICE_PERMISSIONS.read);
    return this.repository.list(context.tenantId, {
      ...input,
      branchId: context.branchId,
      financialYearId: context.financialYearId,
    });
  }
  async update(context: InvoiceContext, id: string, input: { notes?: string | null; expectedVersion: number }) {
    await this.authorize(context, INVOICE_PERMISSIONS.update);
    this.validateId(id, 'Invoice ID');
    this.validateVersion(input.expectedVersion);
    const invoice = await this.repository.update({
      ...context,
      invoiceId: id,
      notes: input.notes ?? null,
      expectedVersion: input.expectedVersion,
      actorUserId: context.userId,
    });
    if (!invoice) throw new ValidationError('Draft invoice not found or version conflict.');
    return invoice;
  }
  async transition(context: InvoiceContext, id: string, status: InvoiceStatus, expectedVersion: number) {
    await this.authorize(context, status === 'ISSUED' ? INVOICE_PERMISSIONS.issue : INVOICE_PERMISSIONS.cancel);
    this.validateId(id, 'Invoice ID');
    this.validateVersion(expectedVersion);
    return this.transactionRunner.runInTransaction(async () => {
      const current = await this.get(context, id);
      if (!transitions[current.status].includes(status))
        throw new ValidationError(`Invoice cannot transition from ${current.status} to ${status}.`);
      if (status === 'ISSUED') {
        if (!this.customerInvoicePaymentTerms)
          throw new ValidationError('Customer payment-terms provider is not configured.');
        if (!this.tax || !this.repository.updateIssuanceSnapshot)
          throw new ValidationError('Tax provider is not configured.');
        const creditDays = await this.customerInvoicePaymentTerms.getCreditDays(
          {
            tenantId: context.tenantId,
            branchId: context.branchId,
            financialYearId: context.financialYearId,
            actorUserId: context.userId,
            correlationId: id,
            idempotencyKey: `invoice-payment-terms:${id}`,
          },
          current.customerId,
        );
        const effectiveCreditDays = creditDays ?? 30;
        if (!Number.isInteger(effectiveCreditDays) || effectiveCreditDays < 0 || effectiveCreditDays > 365)
          throw new ValidationError('Customer creditDays must be an integer from 0 through 365.');
        const invoiceDate = new Date().toISOString().slice(0, 10);
        const dueDate = addCalendarDays(invoiceDate, effectiveCreditDays);
        const taxableAmount = current.items.reduce((total, item) => total + item.lineTotal, 0);
        const result = await this.tax.calculate(
          { ...context, actorUserId: context.userId, correlationId: id, idempotencyKey: `invoice-tax:${id}` },
          'INVOICE',
          id,
          taxableAmount,
          invoiceDate,
        );
        if (
          result.status !== 'CALCULATED' ||
          !result.reference ||
          result.rate === undefined ||
          result.taxableAmount === undefined ||
          result.taxAmount === undefined
        )
          throw new ValidationError('Authoritative tax calculation failed.');
        const snapshotted = await this.repository.updateIssuanceSnapshot({
          ...context,
          invoiceId: id,
          taxReference: result.reference,
          taxRate: result.rate,
          taxableAmount: result.taxableAmount,
          taxAmount: result.taxAmount,
          invoiceDate,
          paymentTerms: `Net ${effectiveCreditDays}`,
          dueDate,
          actorUserId: context.userId,
        });
        if (!snapshotted) throw new ValidationError('Invoice tax snapshot could not be persisted.');
        if (!this.finance || !this.repository.updateFinanceStatus)
          throw new ValidationError('Finance provider is not configured.');
        const posting = await this.finance.submitSalesDocument(
          { ...context, actorUserId: context.userId, correlationId: id, idempotencyKey: `invoice-finance:${id}` },
          'INVOICE',
          id,
          result.taxableAmount + result.taxAmount,
        );
        if (posting.status !== 'POSTED' || !posting.reference) throw new ValidationError('Finance posting failed.');
        const posted = await this.repository.updateFinanceStatus({
          ...context,
          invoiceId: id,
          financeReference: posting.reference,
          actorUserId: context.userId,
        });
        if (!posted) throw new ValidationError('Invoice finance status could not be persisted.');
      }
      const invoice = await this.repository.transition({
        ...context,
        invoiceId: id,
        status,
        expectedVersion: status === 'ISSUED' ? expectedVersion + 2 : expectedVersion,
        actorUserId: context.userId,
      });
      if (!invoice) throw new ValidationError('Invoice not found or version conflict.');
      await this.auditLogger.record(
        {
          tenantId: context.tenantId,
          actorUserId: context.userId,
          action: `invoice.${status.toLowerCase()}`,
          resourceType: 'sales_invoice',
          resourceId: id,
          outcome: 'success',
        },
        { requireTransaction: true },
      );
      return invoice;
    });
  }
  private async authorize(context: InvoiceContext, permission: InvoicePermission) {
    if (!context.userId?.trim()) throw new UnauthorizedError();
    for (const [value, label] of [
      [context.tenantId, 'Tenant ID'],
      [context.branchId, 'Branch ID'],
      [context.financialYearId, 'Financial Year ID'],
      [context.userId, 'User ID'],
    ] as const)
      this.validateId(value, label);
    if (!(await this.moduleAccessService.isModuleEnabled(context.tenantId, 'sales')))
      throw new ForbiddenError('Sales module is not enabled.');
    if (this.authorizationService.hasBranchAccess && !(await this.authorizationService.hasBranchAccess(context.tenantId, context.userId, context.branchId)))
      throw new ForbiddenError('User is not authorized for this branch.');
    if (this.authorizationService.hasFinancialYearAccess && !(await this.authorizationService.hasFinancialYearAccess(context.tenantId, context.financialYearId, context.branchId)))
      throw new ForbiddenError('Financial Year is not valid for this branch.');
    if (!(await this.authorizationService.hasPermission(context.tenantId, context.userId, permission)))
      throw new ForbiddenError('Insufficient invoice permission.');
  }
  private validateId(value: string, label: string) {
    if (!value || !isUuid(value)) throw new ValidationError(`${label} must be a valid UUID.`);
  }
  private validateVersion(value: number) {
    if (!Number.isInteger(value) || value < 1)
      throw new ValidationError('Expected version must be a positive integer.');
  }
}

function addCalendarDays(isoDate: string, days: number): string {
  const date = new Date(`${isoDate}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}
