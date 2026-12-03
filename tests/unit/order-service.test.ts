import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';

import { OrderService, type OrderContext } from '../../src/application/services/order-service.js';
import type { AuditLogger } from '../../src/application/contracts/audit.js';
import type { OrderRecord, OrderRepository } from '../../src/domain/contracts/repositories.js';
import { ConflictError, ForbiddenError, ValidationError } from '../../src/domain/errors.js';

const context: OrderContext = {
  tenantId: randomUUID(),
  branchId: randomUUID(),
  financialYearId: randomUUID(),
  userId: randomUUID(),
};

function record(status: OrderRecord['status'] = 'DRAFT'): OrderRecord {
  return {
    id: randomUUID(),
    ...context,
    orderNumber: 'SO-000001',
    customerId: randomUUID(),
    quotationId: randomUUID(),
    status,
    notes: null,
    items: [],
    createdAt: new Date(),
    createdBy: context.userId,
    updatedAt: null,
    updatedBy: null,
    deletedAt: null,
    deletedBy: null,
    isDeleted: false,
    versionNumber: 1,
  };
}

class FakeRepository implements OrderRepository {
  value = record();
  lastTransition?: { status: OrderRecord['status']; expectedVersion: number };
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
  async update(input: { notes?: string | null; expectedVersion: number }) {
    if (input.expectedVersion !== this.value.versionNumber) return null;
    this.value = { ...this.value, notes: input.notes ?? null, versionNumber: this.value.versionNumber + 1 };
    return this.value;
  }
  async transition(input: { status: OrderRecord['status']; expectedVersion: number }) {
    this.transitionCalls += 1;
    this.lastTransition = input;
    this.value = { ...this.value, status: input.status, versionNumber: input.expectedVersion + 1 };
    return this.value;
  }
  async softDelete() {
    this.value = { ...this.value, isDeleted: true, deletedAt: new Date() };
    return this.value;
  }
}

class Audit implements AuditLogger {
  actions: string[] = [];
  async record(event: { action: string }) {
    this.actions.push(event.action);
  }
}

function createService(options: { permission?: boolean; module?: boolean } = {}) {
  const repository = new FakeRepository();
  const audit = new Audit();
  return {
    repository,
    audit,
    service: new OrderService(
      repository,
      { hasPermission: async () => options.permission ?? true },
      { isModuleEnabled: async () => options.module ?? true },
      audit,
      { runInTransaction: async <T>(callback: () => Promise<T>) => callback() },
    ),
  };
}

describe('OrderService', () => {
  it.each([
    ['APPROVED', 'CONFIRMED'],
    ['REJECTED', 'CANCELLED'],
  ] as const)('does not reapply a replayed %s workflow decision', async (decision, persistedStatus) => {
    const { service, repository } = createService();
    repository.value = record(persistedStatus);

    await expect(service.applyWorkflowDecision(context, repository.value.id, decision)).resolves.toMatchObject({
      status: persistedStatus,
    });
    expect(repository.transitionCalls).toBe(0);
  });

  it('creates orders only from a quotation reference and audits the mutation', async () => {
    const { service, audit } = createService();
    await expect(service.create(context, { quotationId: randomUUID() })).resolves.toBeTruthy();
    expect(audit.actions).toEqual(['order.created']);
  });

  it('enforces lifecycle transitions, audits draft updates, and maps stale versions to conflicts', async () => {
    const { service, repository, audit } = createService();
    await expect(service.transition(context, repository.value.id, 'CONFIRMED', 1)).resolves.toMatchObject({
      status: 'CONFIRMED',
      versionNumber: 2,
    });
    expect(repository.lastTransition).toMatchObject({ status: 'CONFIRMED', expectedVersion: 1 });
    expect(audit.actions).toEqual(['order.confirmed']);

    repository.value = record('DRAFT');
    await expect(
      service.update(context, repository.value.id, { notes: 'Updated', expectedVersion: 1 }),
    ).resolves.toMatchObject({
      notes: 'Updated',
      versionNumber: 2,
    });
    expect(audit.actions).toContain('order.updated');

    const staleRepository = new FakeRepository();
    staleRepository.value = record('DRAFT');
    staleRepository.update = async () => null;
    const staleService = new OrderService(
      staleRepository,
      { hasPermission: async () => true },
      { isModuleEnabled: async () => true },
      new Audit(),
      { runInTransaction: async <T>(callback: () => Promise<T>) => callback() },
    );
    await expect(
      staleService.update(context, staleRepository.value.id, { notes: 'Stale', expectedVersion: 1 }),
    ).rejects.toBeInstanceOf(ConflictError);

    repository.value = record('CONFIRMED');
    await expect(service.transition(context, repository.value.id, 'CONFIRMED', 1)).rejects.toBeInstanceOf(
      ValidationError,
    );
  });

  it('soft-deletes draft orders with transactional audit', async () => {
    const { service, repository, audit } = createService();
    repository.value = record('DRAFT');
    await expect(service.delete(context, repository.value.id)).resolves.toMatchObject({ isDeleted: true });
    expect(audit.actions).toContain('order.deleted');
  });

  it('rejects invalid transition versions and forbidden access', async () => {
    const { service, repository } = createService();
    await expect(service.transition(context, repository.value.id, 'CONFIRMED', 0)).rejects.toBeInstanceOf(
      ValidationError,
    );
    await expect(
      createService({ permission: false }).service.list(context, { page: 1, pageSize: 20, order: 'asc' }),
    ).rejects.toBeInstanceOf(ForbiddenError);
    await expect(
      createService({ module: false }).service.list(context, { page: 1, pageSize: 20, order: 'asc' }),
    ).rejects.toBeInstanceOf(ForbiddenError);
  });
  it('rejects stale workflow decisions before changing an order', async () => {
    const { service, repository } = createService();
    repository.value = { ...record('DRAFT'), versionNumber: 2 };

    await expect(service.applyWorkflowDecision(context, repository.value.id, 'APPROVED', 1)).rejects.toBeInstanceOf(
      ConflictError,
    );
    expect(repository.transitionCalls).toBe(0);
  });
});
