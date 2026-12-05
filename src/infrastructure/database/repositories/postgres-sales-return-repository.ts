// @ts-nocheck
import type { Pool } from 'pg';
import type { SalesReturnRecord, SalesReturnRepository } from '../../../domain/contracts/repositories.js';
import { withTenantContext } from '../tenant-context.js';
import { ValidationError } from '../../../domain/errors.js';
const C = `id,tenant_id AS "tenantId",branch_id AS "branchId",financial_year_id AS "financialYearId",return_number AS "returnNumber",invoice_id AS "invoiceId",delivery_id AS "deliveryId",warehouse_id AS "warehouseId",customer_id AS "customerId",status,idempotency_key AS "idempotencyKey",inventory_status AS "inventoryStatus",finance_status AS "financeStatus",notes,created_at AS "createdAt",created_by AS "createdBy",updated_at AS "updatedAt",updated_by AS "updatedBy",version_number AS "versionNumber"`;
export class PostgresSalesReturnRepository implements SalesReturnRepository {
  constructor(
    private readonly pool: Pool,
    private readonly key = 'app.current_tenant_id',
  ) {}
  async create(i: any): Promise<SalesReturnRecord> {
    return withTenantContext(
      this.pool,
      this.key,
      i.tenantId,
      async (c) => {
        const e = await c.query(
          `SELECT ${C} FROM sales_returns WHERE tenant_id=$1 AND branch_id=$2 AND financial_year_id=$3 AND (idempotency_key=$4 OR invoice_id=$5)`,
          [i.tenantId, i.branchId, i.financialYearId, i.idempotencyKey, i.invoiceId],
        );
        if (e.rows[0]) {
          if (!i.allowReplay) throw new ValidationError('Unable to create a Sales Return with the supplied request.');
          return this.map(c, e.rows[0]);
        }
        const inv = await c.query(
          `SELECT i.id,i.delivery_id AS "deliveryId",i.customer_id AS "customerId",i.status,d.warehouse_id AS "warehouseId" FROM sales_invoices i JOIN sales_deliveries d ON d.id=i.delivery_id AND d.tenant_id=i.tenant_id WHERE i.id=$1 AND i.tenant_id=$2 AND i.branch_id =$3 AND i.financial_year_id=$4`,
          [i.invoiceId, i.tenantId, i.branchId, i.financialYearId],
        );
        if (!inv.rows[0] || inv.rows[0].status !== 'ISSUED')
          throw new ValidationError('Only an issued invoice in the active context can create a Sales Return.');
        if (!inv.rows[0].warehouseId)
          throw new ValidationError('The source delivery has no Inventory warehouse context.');
        const source = await c.query(
          `SELECT i.id,i.line_number AS "lineNumber",d.item_id AS "itemId",description,i.quantity,i.unit_price AS "unitPrice",i.unit_of_measure AS "unitOfMeasure" FROM sales_invoice_items i JOIN sales_delivery_items d ON d.id=i.delivery_item_id AND d.tenant_id=i.tenant_id WHERE i.invoice_id=$1 AND i.tenant_id=$2 AND i.branch_id =$3 AND i.financial_year_id=$4 ORDER BY i.line_number`,
          [i.invoiceId, i.tenantId, i.branchId, i.financialYearId],
        );
        const requested = new Map(
          (i.items ?? source.rows.map((x: any) => ({ invoiceItemId: x.id, quantity: Number(x.quantity) }))).map(
            (x: any) => [x.invoiceItemId, x.quantity],
          ),
        );
        if (requested.size === 0) throw new ValidationError('At least one return line is required.');
        for (const item of source.rows) {
          if (!requested.has(item.id)) continue;
          const quantity = Number(requested.get(item.id));
          if (!Number.isFinite(quantity) || quantity <= 0 || quantity > Number(item.quantity))
            throw new ValidationError('Return quantity must be positive and no greater than the invoiced quantity.');
          if (!item.itemId)
            throw new ValidationError('Every new Inventory-backed return line requires an Item Master item.');
        }
        if ([...requested.keys()].some((id) => !source.rows.some((x: any) => x.id === id)))
          throw new ValidationError('Return line does not belong to the source invoice.');
        const n = await c.query(
          `INSERT INTO code_counters(tenant_id,entity_type,scope_key,last_value) VALUES($1,'sales_return',$2,1) ON CONFLICT(tenant_id,entity_type,scope_key) DO UPDATE SET last_value=code_counters.last_value+1 RETURNING last_value`,
          [i.tenantId, i.branchId],
        );
        const r = await c.query(
          `INSERT INTO sales_returns(tenant_id,branch_id,financial_year_id,return_number,invoice_id,delivery_id,warehouse_id,customer_id,idempotency_key,notes,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING ${C}`,
          [
            i.tenantId,
            i.branchId,
            i.financialYearId,
            `RET-${String(n.rows[0].last_value).padStart(6, '0')}`,
            i.invoiceId,
            inv.rows[0].deliveryId,
            inv.rows[0].warehouseId,
            inv.rows[0].customerId,
            i.idempotencyKey,
            i.notes,
            i.actorUserId,
          ],
        );
        for (const item of source.rows) {
          if (!requested.has(item.id)) continue;
          await c.query(
            `INSERT INTO sales_return_items(tenant_id,branch_id,financial_year_id,return_id,invoice_item_id,item_id,line_number,description,quantity,unit_price,unit_of_measure,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
            [
              i.tenantId,
              i.branchId,
              i.financialYearId,
              r.rows[0].id,
              item.id,
              item.itemId,
              item.lineNumber,
              item.description,
              requested.get(item.id),
              item.unitPrice,
              item.unitOfMeasure,
              i.actorUserId,
            ],
          );
        }
        return this.map(c, r.rows[0]);
      },
      { userId: i.actorUserId },
    ) as Promise<SalesReturnRecord>;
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
          f.push(`(return_number ILIKE $${v.length} OR status::text ILIKE $${v.length})`);
        }
        const count = await c.query(`SELECT count(*)::int count FROM sales_returns WHERE ${f.join(' AND ')}`, v);
        v.push((q.page - 1) * q.pageSize, q.pageSize);
        const d = q.order === 'desc' ? 'DESC' : 'ASC';
        const rows = await c.query(
          `SELECT ${C} FROM sales_returns WHERE ${f.join(' AND ')} ORDER BY return_number ${d},id ${d} OFFSET $${v.length - 1} LIMIT $${v.length}`,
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
      `UPDATE sales_returns SET notes=$1,updated_at=now(),updated_by=$2,version_number=version_number+1 WHERE tenant_id=$3 AND branch_id=$4 AND financial_year_id=$5 AND id=$6 AND status='REQUESTED' AND version_number=$7 RETURNING ${C}`,
      [i.notes, i.actorUserId, i.tenantId, i.branchId, i.financialYearId, i.returnId, i.expectedVersion],
    );
  }
  async transition(i: any) {
    return this.mutate(
      i,
      `UPDATE sales_returns SET status=$1,updated_at=now(),updated_by=$2,version_number=version_number+1 WHERE tenant_id=$3 AND branch_id=$4 AND financial_year_id=$5 AND id=$6 AND version_number=$7 RETURNING ${C}`,
      [i.status, i.actorUserId, i.tenantId, i.branchId, i.financialYearId, i.returnId, i.expectedVersion],
    );
  }
  async process(i: any) {
    return this.mutate(
      i,
      `UPDATE sales_returns SET status='PROCESSED',inventory_status='COMPLETED',updated_at=now(),updated_by=$1,version_number=version_number+1 WHERE tenant_id=$2 AND branch_id=$3 AND financial_year_id=$4 AND id=$5 AND status='APPROVED' AND inventory_status='NOT_CONNECTED' AND version_number=$6 RETURNING ${C}`,
      [i.actorUserId, i.tenantId, i.branchId, i.financialYearId, i.returnId, i.expectedVersion],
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
      `SELECT ${C} FROM sales_returns WHERE tenant_id=$1 AND branch_id=$2 AND financial_year_id=$3 AND id=$4`,
      [t, b, fy, id],
    );
    return r.rows[0] ? this.map(c, r.rows[0]) : null;
  }
  private async map(c: any, r: any): Promise<SalesReturnRecord> {
    const x = await c.query(
      `SELECT id,line_number AS "lineNumber",invoice_item_id AS "invoiceItemId",item_id AS "itemId",description,quantity,unit_price AS "unitPrice",unit_of_measure AS "unitOfMeasure" FROM sales_return_items WHERE return_id=$1 AND tenant_id=$2 ORDER BY line_number`,
      [r.id, r.tenantId],
    );
    return {
      ...r,
      items: x.rows.map((a: any) => ({
        ...a,
        quantity: Number(a.quantity),
        unitPrice: Number(a.unitPrice),
        warehouseId: r.warehouseId,
      })),
      createdAt: new Date(r.createdAt),
      updatedAt: r.updatedAt ? new Date(r.updatedAt) : null,
    };
  }
}
