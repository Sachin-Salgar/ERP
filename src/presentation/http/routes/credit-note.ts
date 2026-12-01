import type { FastifyPluginAsync } from 'fastify';
import { requireAuth, requirePermission } from '../middleware/auth.js';
import { parsePaginationQuery } from '../pagination.js';
import { requestParam } from '../request-input.js';
import type { CreditNoteRecord } from '../../../domain/contracts/repositories.js';
function ctx(r: any) {
  return {
    tenantId: r.tenantId,
    branchId: r.user.branchId ?? r.user.defaultBranchId,
    financialYearId: r.user.financialYearId,
    userId: r.user.id,
  };
}
function out(x: CreditNoteRecord) {
  const { tenantId: _t, ...v } = x;
  return v;
}
const routes: FastifyPluginAsync = async (f) => {
  f.post(
    '/sales/credit-notes/:id/submit',
    { preHandler: [requireAuth, requirePermission('sales.credit_note.issue')] },
    async (r: any) => {
      const body = (r.body ?? {}) as { expectedVersion?: number };
      return {
        success: true,
        workflow: await f.creditNoteService.submitForApproval(
          ctx(r),
          requestParam(r.params, 'id') ?? '',
          typeof body.expectedVersion === 'number' ? body.expectedVersion : 1,
        ),
      };
    },
  );
  f.post(
    '/sales/credit-notes',
    { preHandler: [requireAuth, requirePermission('sales.credit_note.create')] },
    async (r: any, h) => {
      const x = await f.creditNoteService.create(ctx(r), r.body);
      h.code(201);
      return { success: true, creditNote: out(x) };
    },
  );
  f.get(
    '/sales/credit-notes',
    { preHandler: [requireAuth, requirePermission('sales.credit_note.read')] },
    async (r: any) => {
      const p = parsePaginationQuery(r.query);
      const x = await f.creditNoteService.list(ctx(r), p);
      return {
        success: true,
        creditNotes: x.items.map(out),
        metadata: {
          page: p.page,
          page_size: p.pageSize,
          total: x.total,
          total_pages: Math.ceil(x.total / p.pageSize),
          order: p.order,
        },
      };
    },
  );
  f.get(
    '/sales/credit-notes/:id',
    { preHandler: [requireAuth, requirePermission('sales.credit_note.read')] },
    async (r: any) => ({
      success: true,
      creditNote: out(await f.creditNoteService.get(ctx(r), requestParam(r.params, 'id') ?? '')),
    }),
  );
  f.patch(
    '/sales/credit-notes/:id',
    { preHandler: [requireAuth, requirePermission('sales.credit_note.update')] },
    async (r: any) => ({
      success: true,
      creditNote: out(await f.creditNoteService.update(ctx(r), requestParam(r.params, 'id') ?? '', r.body)),
    }),
  );
  f.post(
    '/sales/credit-notes/:id/issue',
    { preHandler: [requireAuth, requirePermission('sales.credit_note.issue')] },
    async (r: any) => {
      const body = (r.body ?? {}) as { expectedVersion?: number };
      const id = requestParam(r.params, 'id') ?? '';
      const workflow = await f.creditNoteService.submitForApproval(
        ctx(r),
        id,
        typeof body.expectedVersion === 'number' ? body.expectedVersion : 1,
      );
      const creditNote = await f.creditNoteService.get(ctx(r), id);
      return { success: true, creditNote: out(creditNote), workflow };
    },
  );
  for (const s of ['cancel'] as const)
    f.post(
      `/sales/credit-notes/:id/${s}`,
      { preHandler: [requireAuth, requirePermission(`sales.credit_note.${s}`)] },
      async (r: any) => ({
        success: true,
        creditNote: out(
          await f.creditNoteService.transition(
            ctx(r),
            requestParam(r.params, 'id') ?? '',
            'CANCELLED',
            r.body.expectedVersion,
          ),
        ),
      }),
    );
};
export default routes;
