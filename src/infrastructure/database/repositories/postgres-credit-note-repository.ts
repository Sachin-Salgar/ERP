// @ts-nocheck
import type { Pool } from 'pg';
import type { CreditNoteRecord, CreditNoteRepository } from '../../../domain/contracts/repositories.js';
import { withTenantContext } from '../tenant-context.js';
import { ValidationError } from '../../../domain/errors.js';
const C = `id,tenant_id AS "tenantId",branch_id AS "branchId",financial_year_id AS "financialYearId",credit_note_number AS "creditNoteNumber",return_id AS "returnId",invoice_id AS "invoiceId",customer_id AS "customerId",status,idempotency_key AS "idempotencyKey",finance_status AS "financeStatus",tax_status AS "taxStatus",finance_reference AS "financeReference",notes,created_at AS "createdAt",created_by AS "createdBy",updated_at AS "updatedAt",updated_by AS "updatedBy",version_number AS "versionNumber"`;
export class PostgresCreditNoteRepository implements CreditNoteRepository {
  constructor(
    private readonly pool: Pool,
    private readonly key = 'app.current_tenant_id',
  ) {}
  async create(i: any): Promise<CreditNoteRecord> {
    return withTenantContext(
      this.pool,
      this.key,
      i.tenantId,
      async (c) => {
        const e = await c.query(
          `SELECT ${C} FROM sales_credit_notes WHERE tenant_id=$1 AND branch_id=$2 AND financial_year_id=$3 AND (idempotency_key=$4 OR return_id=$5)`,
          [i.tenantId, i.branchId, i.financialYearId, i.idempotencyKey, i.returnId],
        );
        if (e.rows[0]) {
          if (!i.allowReplay) throw new ValidationError('Unable to create a Credit Note with the supplied request.');
          return this.map(c, e.rows[0]);
        }
        const ret = await c.query(
          `SELECT id,invoice_id AS "invoiceId",customer_id AS "customerId",status FROM sales_returns WHERE id=$1 AND tenant_id=$2 AND branch_id=$3 AND financial_year_id=$4`,
          [i.returnId, i.tenantId, i.branchId, i.financialYearId],
        );
        if (!ret.rows[0] || ret.rows[0].status !== 'PROCESSED')
          throw new ValidationError('Only a processed Sales Return in the active context can create a Credit Note.');
        const n = await c.query(
          `INSERT INTO code_counters(tenant_id,entity_type,scope_key,last_value) VALUES($1,'sales_credit_note',$2,1) ON CONFLICT(tenant_id,entity_type,scope_key) DO UPDATE SET last_value=code_counters.last_value+1 RETURNING last_value`,
          [i.tenantId, i.branchId],
        );
        const r = await c.query(
          `INSERT INTO sales_credit_notes(tenant_id,branch_id,financial_year_id,credit_note_number,return_id,invoice_id,customer_id,idempotency_key,notes,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING ${C}`,
          [
            i.tenantId,
            i.branchId,
            i.financialYearId,
            `CN-${String(n.rows[0].last_value).padStart(6, '0')}`,
            i.returnId,
            ret.rows[0].invoiceId,
            ret.rows[0].customerId,
            i.idempotencyKey,
            i.notes,
            i.actorUserId,
          ],
        );
        await c.query(
          `INSERT INTO sales_credit_note_items(tenant_id,branch_id,financial_year_id,credit_note_id,return_item_id,line_number,description,quantity,unit_price,unit_of_measure,line_total,created_by) SELECT tenant_id,branch_id,financial_year_id,$1,id,line_number,description,quantity,unit_price,unit_of_measure,quantity*unit_price,$2 FROM sales_return_items WHERE return_id=$3 AND tenant_id=$4`,
          [r.rows[0].id, i.actorUserId, i.returnId, i.tenantId],
        );
        return this.map(c, r.rows[0]);
      },
      { userId: i.actorUserId },
    ) as Promise<CreditNoteRecord>;
  }
  async getById(t: string, b: string, fy: string, id: string) {
    return withTenantContext(this.pool, this.key, t, (c) => this.getOn(c, t, b, fy, id), {});
  }
  async list(t: string, q: any) {
    return withTenantContext(
      this.pool,
      this.key,
      t,
      async (c) => {
        const v: any[] = [t, q.branchId, q.financialYearId],
          f = ['tenant_id=$1', 'branch_id=$2', 'financial_year_id=$3'];
        if (q.search) {
          v.push(`%${q.search}%`);
          f.push(`(credit_note_number ILIKE $${v.length} OR status::text ILIKE $${v.length})`);
        }
        const count = await c.query(`SELECT count(*)::int count FROM sales_credit_notes WHERE ${f.join(' AND ')}`, v);
        v.push((q.page - 1) * q.pageSize, q.pageSize);
        const d = q.order === 'desc' ? 'DESC' : 'ASC';
        const rows = await c.query(
          `SELECT ${C} FROM sales_credit_notes WHERE ${f.join(' AND ')} ORDER BY credit_note_number ${d},id ${d} OFFSET $${v.length - 1} LIMIT $${v.length}`,
          v,
        );
        return {
          items: await Promise.all(rows.rows.map((r: any) => this.map(c, r))),
          total: Number(count.rows[0].count),
        };
      },
      {},
    );
  }
  async update(i: any) {
    return this.mutate(
      i,
      `UPDATE sales_credit_notes SET notes=$1,updated_at=now(),updated_by=$2,version_number=version_number+1 WHERE tenant_id=$3 AND branch_id=$4 AND financial_year_id=$5 AND id=$6 AND status='DRAFT' AND version_number=$7 RETURNING ${C}`,
      [i.notes, i.actorUserId, i.tenantId, i.branchId, i.financialYearId, i.creditNoteId, i.expectedVersion],
    );
  }
  async transition(i: any) {
    return this.mutate(
      i,
      `UPDATE sales_credit_notes SET status=$1,updated_at=now(),updated_by=$2,version_number=version_number+1 WHERE tenant_id=$3 AND branch_id=$4 AND financial_year_id=$5 AND id=$6 AND version_number=$7 RETURNING ${C}`,
      [i.status, i.actorUserId, i.tenantId, i.branchId, i.financialYearId, i.creditNoteId, i.expectedVersion],
    );
  }
  async updateFinanceStatus(i: any) {
    return this.mutate(
      i,
      `UPDATE sales_credit_notes SET finance_status='POSTED',finance_reference=$1,updated_at=now(),updated_by=$2,version_number=version_number+1 WHERE tenant_id=$3 AND branch_id=$4 AND financial_year_id=$5 AND id=$6 AND status='DRAFT' RETURNING ${C}`,
      [i.financeReference, i.actorUserId, i.tenantId, i.branchId, i.financialYearId, i.creditNoteId],
    );
  }
  private async mutate(i: any, s: string, v: any[]) {
    return withTenantContext(
      this.pool,
      this.key,
      i.tenantId,
      async (c) => {
        const r = await c.query(s, v);
        return r.rows[0] ? this.map(c, r.rows[0]) : null;
      },
      { userId: i.actorUserId },
    );
  }
  private async getOn(c: any, t: string, b: string, fy: string, id: string) {
    const r = await c.query(
      `SELECT ${C} FROM sales_credit_notes WHERE tenant_id=$1 AND branch_id=$2 AND financial_year_id=$3 AND id=$4`,
      [t, b, fy, id],
    );
    return r.rows[0] ? this.map(c, r.rows[0]) : null;
  }
  private async map(c: any, r: any): Promise<CreditNoteRecord> {
    const x = await c.query(
      `SELECT id,line_number AS "lineNumber",return_item_id AS "returnItemId",description,quantity,unit_price AS "unitPrice",unit_of_measure AS "unitOfMeasure",line_total AS "lineTotal" FROM sales_credit_note_items WHERE credit_note_id=$1 AND tenant_id=$2 ORDER BY line_number`,
      [r.id, r.tenantId],
    );
    return {
      ...r,
      items: x.rows.map((a: any) => ({
        ...a,
        quantity: Number(a.quantity),
        unitPrice: Number(a.unitPrice),
        lineTotal: Number(a.lineTotal),
      })),
      createdAt: new Date(r.createdAt),
      updatedAt: r.updatedAt ? new Date(r.updatedAt) : null,
    };
  }
}
