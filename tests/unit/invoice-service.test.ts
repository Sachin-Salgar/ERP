import { randomUUID } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { InvoiceService, type InvoiceContext } from '../../src/application/services/invoice-service.js';
import type { AuditLogger } from '../../src/application/contracts/audit.js';
import type { InvoiceRecord, InvoiceRepository } from '../../src/domain/contracts/repositories.js';
import { ConflictError, ValidationError } from '../../src/domain/errors.js';


const context: InvoiceContext = {
  tenantId: randomUUID(),
  branchId: randomUUID(),
  financialYearId: randomUUID(),
  userId: randomUUID(),
};
function record(status: InvoiceRecord['status'] = 'DRAFT'): InvoiceRecord {
  return {
    id: randomUUID(),
    ...context,
    invoiceNumber: 'INV-000001',
    salesOrderId: randomUUID(),
    deliveryId: randomUUID(),
    customerId: randomUUID(),
    status,
    idempotencyKey: 'key',
    financeStatus: 'NOT_CONNECTED',
    taxStatus: 'NOT_CONNECTED',
    financeReference: null,
    taxReference: null,
    invoiceDate: null,
    paymentTerms: null,
    dueDate: null,
    notes: null,
    items: [],
    createdAt: new Date(),
    createdBy: context.userId,
    updatedAt: null,
    updatedBy: null,
    versionNumber: 1,
  };
}
class FakeRepository implements InvoiceRepository {
  value = record();
  transitionCalls = 0;
  async create() {
    return this.value;
  }
  async getById() {
    return this.value;
  }
  async list() {
    return { items: [this.value], total: 1 };
  }
  async update() {
    return this.value;
  }
  async updateIssuanceSnapshot(input: {
    taxReference: string;
    taxRate: number;
    taxableAmount: number;
    taxAmount: number;
    invoiceDate: string;
    paymentTerms: string;
    dueDate: string;
  }) {
    this.value = {
      ...this.value,
      taxStatus: 'CALCULATED',
      taxReference: input.taxReference,
      taxRate: input.taxRate,
      taxableAmount: input.taxableAmount,
      taxAmount: input.taxAmount,
      invoiceDate: input.invoiceDate,
      paymentTerms: input.paymentTerms,
      dueDate: input.dueDate,
      versionNumber: this.value.versionNumber + 1,
    };
    return this.value;
  }
  async updateFinanceStatus(input: { financeReference: string }) {
    this.value = {
      ...this.value,
      financeStatus: 'POSTED',
      financeReference: input.financeReference,
      versionNumber: this.value.versionNumber + 1,
    };
    return this.value;
  }
  async transition(input: { status: InvoiceRecord['status']; expectedVersion: number }) {
    this.transitionCalls += 1;
    this.value = { ...this.value, status: input.status, versionNumber: input.expectedVersion + 1 };
    return this.value;
  }
}
class Audit implements AuditLogger {
  actions: string[] = [];
  async record(event: { action: string }) {
    this.actions.push(event.action);
  }
}
function createService(options: { creditDays?: number | null; customerTermsAvailable?: boolean } = {}) {
  const repository = new FakeRepository();
  const audit = new Audit();
  const creditDays = options.creditDays === undefined ? null : options.creditDays;
  const taxDates: string[] = [];
  return {
    repository,
    audit,
    taxDates,
    service: new InvoiceService(
      repository,
      { hasPermission: async () => true },
      { isModuleEnabled: async () => true },
      audit,
      { runInTransaction: async <T>(callback: () => Promise<T>) => callback() },
      {
        calculate: async (_context, _documentType, _documentId, _taxableAmount, asOf) => {
          if (asOf) taxDates.push(asOf);
          return {
            status: 'CALCULATED' as const,
            reference: 'tax-reference',
            rate: 10,
            taxableAmount: 100,
            taxAmount: 10,
          };
        },
      },
      { submitSalesDocument: async () => ({ status: 'POSTED' as const, reference: 'finance-reference' }) },
      undefined,
      options.customerTermsAvailable === false
        ? undefined
        : { getCreditDays: async () => creditDays },
    ),
  };
}

describe('InvoiceService', () => {
  it.each([
    ['APPROVED', 'ISSUED'],
    ['REJECTED', 'CANCELLED'],
  ] as const)('does not reapply a replayed %s workflow decision', async (decision, persistedStatus) => {
    const { service, repository } = createService();
    repository.value = record(persistedStatus);

    await expect(service.applyWorkflowDecision(context, repository.value.id, decision)).resolves.toMatchObject({
      status: persistedStatus,
    });
    expect(repository.transitionCalls).toBe(0);
  });

  it('creates an invoice and records the Finance/Tax boundary state', async () => {
    const { service, audit } = createService();
    await expect(
      service.create(context, { deliveryId: randomUUID(), idempotencyKey: 'request-1' }),
    ).resolves.toMatchObject({ financeStatus: 'NOT_CONNECTED', taxStatus: 'NOT_CONNECTED' });
    expect(audit.actions).toEqual(['invoice.created']);
  });
  it('rejects transitions from an issued invoice', async () => {
    const { service, repository } = createService();
    repository.value = record('ISSUED');
    await expect(service.transition(context, repository.value.id, 'CANCELLED', 1)).rejects.toBeInstanceOf(
      ValidationError,
    );
  });

  it.each([
    { creditDays: 0, invoiceDate: '2026-03-01', dueDate: '2026-03-01' },
    { creditDays: 365, invoiceDate: '2026-03-01', dueDate: '2027-03-01' },
  ])('snapshots Net $creditDays terms when issuing an invoice', async ({ creditDays, invoiceDate, dueDate }) => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(`${invoiceDate}T23:59:00.000Z`));
    try {
      const { service, repository, taxDates } = createService({ creditDays });
      await service.transition(context, repository.value.id, 'ISSUED', 1);
      expect(repository.value).toMatchObject({
        status: 'ISSUED',
        invoiceDate,
        paymentTerms: `Net ${creditDays}`,
        dueDate,
      });
      expect(taxDates).toEqual([invoiceDate]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('defaults missing customer credit days to Net 30', async () => {
    const { service, repository } = createService();
    await service.transition(context, repository.value.id, 'ISSUED', 1);
    expect(repository.value.paymentTerms).toBe('Net 30');
    expect(repository.value.dueDate).not.toBe(repository.value.invoiceDate);
  });

  it('fails closed when the Customer terms provider is missing or returns invalid data', async () => {
    const missingProvider = createService({ customerTermsAvailable: false });
    await expect(
      missingProvider.service.transition(context, missingProvider.repository.value.id, 'ISSUED', 1),
    ).rejects.toBeInstanceOf(ValidationError);

    const invalidDays = createService({ creditDays: 366 });
    await expect(
      invalidDays.service.transition(context, invalidDays.repository.value.id, 'ISSUED', 1),
    ).rejects.toBeInstanceOf(ValidationError);
  });
  it('rejects stale workflow decisions before changing an invoice', async () => {
    const { service, repository } = createService();
    repository.value = { ...record('DRAFT'), versionNumber: 2 };

    await expect(
      service.applyWorkflowDecision(context, repository.value.id, 'APPROVED', 1),
    ).rejects.toBeInstanceOf(ConflictError);
    expect(repository.transitionCalls).toBe(0);
  });


});

