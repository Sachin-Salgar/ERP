// @ts-nocheck
import type { Pool } from 'pg';
import { randomUUID } from 'node:crypto';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../../../domain/errors.js';
import type { ProcurementContext } from '../../../domain/contracts/procurement.js';
import { workflowSourceModuleForDocumentType } from '../../../domain/contracts/workflow.js';
import type {
  WorkflowDefinition,
  WorkflowDefinitionInput,
  WorkflowRepository,
  WorkflowSourceModule,
} from '../../../domain/contracts/workflow.js';
import { withTenantContext } from '../tenant-context.js';

export class PostgresWorkflowRepository implements WorkflowRepository {
  constructor(
    private readonly pool: Pool,
    private readonly tenantContextKey = 'app.current_tenant_id',
  ) {}

  private run<T>(context: ProcurementContext, fn: (db: any) => Promise<T>) {
    return withTenantContext(this.pool, this.tenantContextKey, context.tenantId, fn, { userId: context.userId });
  }

  async createDefinition(input: WorkflowDefinitionInput & { createdBy: string }): Promise<WorkflowDefinition> {
    if (workflowSourceModuleForDocumentType(input.documentType) !== input.sourceModule)
      throw new ValidationError(`Workflow source module does not match ${input.documentType}.`);
    return this.run({ ...input, financialYearId: randomUUID() }, async (db) => {
      const definition = (
        await db.query(
          `INSERT INTO workflow_definitions(tenant_id,branch_id,source_module,document_type,name,created_by)
         SELECT $1,$2,$3::text,$4,$5,$6
          WHERE EXISTS (
            SELECT 1 FROM modules m JOIN tenant_modules tm ON tm.module_id=m.id
             WHERE m.code=$3::text AND tm.tenant_id=$1 AND tm.enabled=true
          )
         RETURNING id`,
          [input.tenantId, input.branchId, input.sourceModule, input.documentType, input.name, input.createdBy],
        )
      ).rows[0];
      if (!definition) throw new ForbiddenError('The source module is not enabled for this tenant.');
      const versionNumber = Number(
        (
          await db.query(
            `SELECT COALESCE(MAX(version),0)+1 AS next_version FROM workflow_definition_versions WHERE workflow_definition_id=$1`,
            [definition.id],
          )
        ).rows[0].next_version,
      );
      const version = (
        await db.query(
          `INSERT INTO workflow_definition_versions
          (tenant_id,workflow_definition_id,source_module,version,status,approval_required,allow_correction,allow_delegation,escalation_after_minutes,definition_json,created_by)
         VALUES($1,$2,$3,$4,'DRAFT',$5,$6,$7,$8,$9::jsonb,$10)
         RETURNING id,version,status,approval_required,allow_correction,allow_delegation,escalation_after_minutes`,
          [
            input.tenantId,
            definition.id,
            input.sourceModule,
            versionNumber,
            input.approvalRequired,
            input.allowCorrection,
            input.allowDelegation,
            input.escalationAfterMinutes ?? null,
            JSON.stringify(input.levels),
            input.createdBy,
          ],
        )
      ).rows[0];
      return this.map({
        ...definition,
        ...version,
        tenant_id: input.tenantId,
        branch_id: input.branchId,
        source_module: input.sourceModule,
        document_type: input.documentType,
        name: input.name,
      });
    });
  }

  async validateDefinition(tenantId: string, branchId: string, versionId: string, actorUserId: string) {
    return this.changeStatus(tenantId, branchId, versionId, actorUserId, 'VALIDATED');
  }

  async activateDefinition(tenantId: string, branchId: string, versionId: string, actorUserId: string) {
    return withTenantContext(this.pool, this.tenantContextKey, tenantId, async (db) => {
      const version = (
        await db.query(
          `SELECT v.*, d.branch_id, d.document_type, d.name
           FROM workflow_definition_versions v JOIN workflow_definitions d ON d.id=v.workflow_definition_id
           JOIN modules m ON m.code=v.source_module
           JOIN tenant_modules tm ON tm.module_id=m.id AND tm.tenant_id=v.tenant_id AND tm.enabled=true
          WHERE v.id=$1 AND v.tenant_id=$2 AND d.branch_id=$3 AND v.status='VALIDATED' FOR UPDATE OF v`,
          [versionId, tenantId, branchId],
        )
      ).rows[0];
      if (!version) return null;
      await db.query(
        `UPDATE workflow_definition_versions SET status='SUPERSEDED',effective_to=now(),updated_at=now()
          WHERE tenant_id=$1 AND status='ACTIVE' AND workflow_definition_id IN
            (SELECT id FROM workflow_definitions WHERE tenant_id=$1 AND branch_id=$2 AND source_module=$3 AND document_type=$4)`,
        [tenantId, version.branch_id, version.source_module, version.document_type],
      );
      await db.query(
        `UPDATE workflow_definition_versions SET status='ACTIVE',effective_from=COALESCE(effective_from,now()),updated_by=$3,updated_at=now()
          WHERE id=$1 AND tenant_id=$2`,
        [versionId, tenantId, actorUserId],
      );
      return this.map({ ...version, status: 'ACTIVE' });
    });
  }

  async listDefinitions(tenantId: string, branchId: string, page: number, pageSize: number) {
    return withTenantContext(this.pool, this.tenantContextKey, tenantId, async (db) => {
      const offset = (page - 1) * pageSize;
      const rows = (
        await db.query(
          `SELECT d.id,d.tenant_id,d.branch_id,d.source_module,d.document_type,d.name,v.id AS version_id,v.version,v.status,
                v.approval_required,v.allow_correction,v.allow_delegation,v.escalation_after_minutes,
                v.effective_from,v.effective_to,v.definition_json
           FROM workflow_definitions d JOIN workflow_definition_versions v ON v.workflow_definition_id=d.id
           JOIN modules m ON m.code=d.source_module
           JOIN tenant_modules tm ON tm.module_id=m.id AND tm.tenant_id=d.tenant_id AND tm.enabled=true
          WHERE d.tenant_id=$1 AND d.branch_id=$2 ORDER BY d.created_at DESC,v.version DESC LIMIT $3 OFFSET $4`,
          [tenantId, branchId, pageSize, offset],
        )
      ).rows;
      const total = Number(
        (
          await db.query(
            `SELECT count(*) FROM workflow_definitions d
          JOIN modules m ON m.code=d.source_module
          JOIN tenant_modules tm ON tm.module_id=m.id AND tm.tenant_id=d.tenant_id AND tm.enabled=true
         WHERE d.tenant_id=$1 AND d.branch_id=$2`,
            [tenantId, branchId],
          )
        ).rows[0].count,
      );
      return { items: rows.map((row) => this.map(row)), total };
    });
  }

  async getActiveDefinition(
    tenantId: string,
    branchId: string,
    sourceModule: WorkflowSourceModule,
    documentType: string,
  ) {
    return withTenantContext(this.pool, this.tenantContextKey, tenantId, async (db) => {
      const row = (
        await db.query(
          `SELECT d.id,d.tenant_id,d.branch_id,d.document_type,d.name,v.id AS version_id,v.version,v.status,
                d.source_module,v.approval_required,v.allow_correction,v.allow_delegation,v.escalation_after_minutes,
                v.effective_from,v.effective_to,v.definition_json
           FROM workflow_definitions d JOIN workflow_definition_versions v ON v.workflow_definition_id=d.id
           JOIN modules m ON m.code=d.source_module
           JOIN tenant_modules tm ON tm.module_id=m.id AND tm.tenant_id=d.tenant_id AND tm.enabled=true
          WHERE d.tenant_id=$1 AND d.branch_id=$2 AND d.source_module=$3 AND d.document_type=$4 AND v.status='ACTIVE'
            AND (v.effective_from IS NULL OR v.effective_from <= now())
            AND (v.effective_to IS NULL OR v.effective_to > now()) LIMIT 1`,
          [tenantId, branchId, sourceModule, documentType],
        )
      ).rows[0];
      return row ? this.map(row) : null;
    });
  }

  async createInstance(
    context: ProcurementContext,
    definition: WorkflowDefinition,
    documentType: string,
    documentId: string,
    documentVersion: number,
    operationKey: string,
  ) {
    if (workflowSourceModuleForDocumentType(documentType) !== definition.sourceModule)
      throw new ValidationError(`Workflow source module does not match ${documentType}.`);
    return this.run(context, async (db) => {
      const instance = (
        await db.query(
          `INSERT INTO workflow_instances(tenant_id,branch_id,source_module,document_type,document_id,definition_version_id,operation_key,status,document_version,version,created_by)
         SELECT $1,$2,$3::text,$4,$5,$6,$7,'RUNNING',$8,$9,$10
          WHERE EXISTS (
            SELECT 1 FROM modules m JOIN tenant_modules tm ON tm.module_id=m.id
             WHERE m.code=$3::text AND tm.tenant_id=$1 AND tm.enabled=true
          )
         ON CONFLICT (tenant_id,operation_key) DO NOTHING
         RETURNING id,status,version,source_module AS "sourceModule",document_type AS "documentType",document_id AS "documentId",
                   document_version AS "documentVersion",branch_id AS "branchId",
                   definition_version_id AS "definitionVersionId"`,
          [
            context.tenantId,
            context.branchId,
            definition.sourceModule,
            documentType,
            documentId,
            definition.versionId,
            operationKey,
            documentVersion,
            1,
            context.userId,
          ],
        )
      ).rows[0];
      if (!instance) {
        const existing = (
          await db.query(
            `SELECT i.id,i.status,i.version,i.source_module AS "sourceModule",i.document_type AS "documentType",i.document_id AS "documentId",
                  i.document_version AS "documentVersion",i.branch_id AS "branchId",
                  i.definition_version_id AS "definitionVersionId"
             FROM workflow_instances i
             JOIN modules m ON m.code=i.source_module
             JOIN tenant_modules tm ON tm.module_id=m.id AND tm.tenant_id=i.tenant_id AND tm.enabled=true
            WHERE i.tenant_id=$1 AND i.operation_key=$2 FOR UPDATE OF i`,
            [context.tenantId, operationKey],
          )
        ).rows[0];
        if (!existing) {
          const enabled = await db.query(
            `SELECT 1 FROM modules m JOIN tenant_modules tm ON tm.module_id=m.id
              WHERE m.code=$1 AND tm.tenant_id=$2 AND tm.enabled=true`,
            [definition.sourceModule, context.tenantId],
          );
          if (!enabled.rowCount) throw new ForbiddenError('The source module is not enabled for this tenant.');
          throw new ConflictError('Workflow submission idempotency key could not be resolved.');
        }
        if (
          existing.branchId !== context.branchId ||
          existing.sourceModule !== definition.sourceModule ||
          existing.documentType !== documentType ||
          existing.documentId !== documentId ||
          Number(existing.documentVersion) !== documentVersion ||
          existing.definitionVersionId !== definition.versionId
        ) {
          throw new ConflictError(
            'Workflow submission idempotency key is already associated with a different submission payload.',
          );
        }
        return { ...existing, created: false };
      }
      const levels = definition.levels ?? [];
      for (const level of levels) {
        const levelRow = (
          await db.query(
            `INSERT INTO workflow_levels(tenant_id,workflow_instance_id,level_number,completion_policy,status,restart_on_correction)
           VALUES($1,$2,$3,$4,'PENDING',$5) RETURNING id`,
            [
              context.tenantId,
              instance.id,
              level.levelNumber,
              level.completionPolicy,
              level.restartOnCorrection ?? false,
            ],
          )
        ).rows[0];
        for (const approverUserId of level.approverUserIds) {
          await db.query(
            `INSERT INTO workflow_tasks(tenant_id,workflow_instance_id,workflow_level_id,assigned_user_id,status)
             VALUES($1,$2,$3,$4,'PENDING') ON CONFLICT(tenant_id,workflow_level_id,assigned_user_id) DO NOTHING`,
            [context.tenantId, instance.id, levelRow.id, approverUserId],
          );
        }
      }
      if (definition.escalationAfterMinutes) {
        await db.query(
          `INSERT INTO workflow_escalations(tenant_id,workflow_instance_id,due_at)
           VALUES($1,$2,now()+($3 || ' minutes')::interval)
           ON CONFLICT(tenant_id,workflow_instance_id) DO NOTHING`,
          [context.tenantId, instance.id, definition.escalationAfterMinutes],
        );
      }
      return { ...instance, created: true };
    });
  }

  async getInstance(context: ProcurementContext, instanceId: string) {
    return this.run(
      context,
      async (db) =>
        (
          await db.query(
            `SELECT i.*,v.version AS definition_version,d.name,
              COALESCE(json_agg(DISTINCT l) FILTER (WHERE l.id IS NOT NULL),'[]') AS levels
         FROM workflow_instances i
         JOIN workflow_definition_versions v ON v.id=i.definition_version_id
         JOIN workflow_definitions d ON d.id=v.workflow_definition_id
         JOIN modules m ON m.code=i.source_module
         JOIN tenant_modules tm ON tm.module_id=m.id AND tm.tenant_id=i.tenant_id AND tm.enabled=true
         LEFT JOIN workflow_levels l ON l.workflow_instance_id=i.id
        WHERE i.id=$1 AND i.tenant_id=$2 AND i.branch_id=$3 GROUP BY i.id,v.version,d.name`,
            [instanceId, context.tenantId, context.branchId],
          )
        ).rows[0] ?? null,
    );
  }

  async listInstances(context: ProcurementContext, documentType?: string, documentId?: string) {
    return this.run(
      context,
      async (db) =>
        (
          await db.query(
            `SELECT i.id,i.source_module AS "sourceModule",i.document_type AS "documentType",
              i.document_id AS "documentId",i.document_version AS "documentVersion",
              i.status,i.version,i.created_at AS "createdAt"
         FROM workflow_instances i
         JOIN modules m ON m.code=i.source_module
         JOIN tenant_modules tm ON tm.module_id=m.id AND tm.tenant_id=i.tenant_id AND tm.enabled=true
        WHERE i.tenant_id=$1 AND i.branch_id=$2
          AND ($3::text IS NULL OR i.document_type=$3) AND ($4::uuid IS NULL OR i.document_id=$4)
        ORDER BY i.created_at DESC`,
            [context.tenantId, context.branchId, documentType ?? null, documentId ?? null],
          )
        ).rows,
    );
  }

  async listTasks(context: ProcurementContext) {
    return this.run(
      context,
      async (db) =>
        (
          await db.query(
            `SELECT t.id AS "taskId",t.status AS "taskStatus",t.assigned_user_id AS "assignedUserId",
                    i.id AS "instanceId",i.document_type AS "documentType",i.document_id AS "documentId",
                    i.document_version AS "documentVersion",i.status AS "instanceStatus",
                    l.level_number AS "levelNumber",l.completion_policy AS "completionPolicy"
               FROM workflow_tasks t
               JOIN workflow_instances i ON i.id=t.workflow_instance_id AND i.tenant_id=t.tenant_id
               JOIN workflow_levels l ON l.id=t.workflow_level_id AND l.tenant_id=t.tenant_id
               JOIN modules m ON m.code=i.source_module
               JOIN tenant_modules tm ON tm.module_id=m.id AND tm.tenant_id=i.tenant_id AND tm.enabled=true
              WHERE t.tenant_id=$1 AND i.branch_id=$2 AND t.status='PENDING'
                AND (
                  t.assigned_user_id=$3
                  OR EXISTS (
                    SELECT 1 FROM workflow_delegations d
                     WHERE d.task_id=t.id AND d.delegate_user_id=$3
                       AND d.revoked_at IS NULL
                       AND now() BETWEEN d.valid_from AND d.valid_to
                  )
                )
              ORDER BY i.created_at DESC,l.level_number,t.id`,
            [context.tenantId, context.branchId, context.userId],
          )
        ).rows,
    );
  }

  async decide(
    context: ProcurementContext,
    instanceId: string,
    taskId: string,
    decision: 'APPROVE' | 'REJECT' | 'CORRECTION',
    expectedVersion: number,
    operationKey: string,
  ) {
    return this.run(context, async (db) => {
      const instance = (
        await db.query(
          `SELECT i.* FROM workflow_instances i
          JOIN modules m ON m.code=i.source_module
          JOIN tenant_modules tm ON tm.module_id=m.id AND tm.tenant_id=i.tenant_id AND tm.enabled=true
         WHERE i.id=$1 AND i.tenant_id=$2 AND i.branch_id=$3
          FOR UPDATE OF i`,
          [instanceId, context.tenantId, context.branchId],
        )
      ).rows[0];
      if (!instance) throw new NotFoundError('Workflow instance not found.');
      const existing = (
        await db.query(
          `SELECT workflow_instance_id,result_json FROM workflow_decisions
          WHERE tenant_id=$1 AND operation_key=$2`,
          [context.tenantId, operationKey],
        )
      ).rows[0];
      if (existing) {
        if (existing.workflow_instance_id !== instanceId)
          throw new ConflictError('Workflow decision idempotency key is associated with a different instance.');
        const previousResult =
          typeof existing.result_json === 'string' ? JSON.parse(existing.result_json) : existing.result_json;
        return { ...previousResult, sourceModule: instance.source_module, alreadyApplied: true };
      }
      if (instance.version !== expectedVersion) throw new ConflictError('Workflow instance was modified concurrently.');
      const task = (
        await db.query(
          `SELECT t.*,l.completion_policy, l.id AS level_id
           FROM workflow_tasks t JOIN workflow_levels l ON l.id=t.workflow_level_id
          WHERE t.id=$1 AND t.workflow_instance_id=$2
            AND (t.assigned_user_id=$3 OR EXISTS (
              SELECT 1 FROM workflow_delegations d
               WHERE d.task_id=t.id AND d.delegate_user_id=$3
                 AND d.revoked_at IS NULL AND now() BETWEEN d.valid_from AND d.valid_to
            )) FOR UPDATE`,
          [taskId, instanceId, context.userId],
        )
      ).rows[0];
      if (!task) throw new ValidationError('Approval task is not assigned to the authenticated user.');
      if (decision === 'APPROVE' && (!instance.created_by || instance.created_by === context.userId))
        throw new ForbiddenError('Workflow approvals require a recorded requester different from the approver.');
      if (task.status !== 'PENDING') throw new ConflictError('Approval task has already been decided.');
      const nextStatus = decision === 'REJECT' ? 'REJECTED' : decision === 'CORRECTION' ? 'CORRECTION_REQUESTED' : null;
      if (nextStatus) {
        await db.query(
          `UPDATE workflow_tasks SET status=$3,decided_at=now(),decided_by=$4 WHERE id=$1 AND tenant_id=$2`,
          [taskId, context.tenantId, decision === 'REJECT' ? 'REJECTED' : 'CORRECTION_REQUESTED', context.userId],
        );
        await db.query(
          `UPDATE workflow_instances SET status=$3,version=version+1,updated_at=now(),updated_by=$4 WHERE id=$1 AND tenant_id=$2`,
          [instanceId, context.tenantId, nextStatus, context.userId],
        );
        const result = {
          status: nextStatus,
          sourceModule: instance.source_module as WorkflowSourceModule,
          documentType: instance.document_type,
          documentId: instance.document_id,
          documentVersion: instance.document_version,
          documentStatus: decision === 'REJECT' ? 'REJECTED' : 'DRAFT',
        };
        await db.query(
          `INSERT INTO workflow_decisions(tenant_id,workflow_instance_id,task_id,operation_key,decision,result_json,created_by) VALUES($1,$2,$3,$4,$5,$6::jsonb,$7)`,
          [context.tenantId, instanceId, taskId, operationKey, decision, JSON.stringify(result), context.userId],
        );
        return result;
      }
      await db.query(
        `UPDATE workflow_tasks SET status='APPROVED',decided_at=now(),decided_by=$3 WHERE id=$1 AND tenant_id=$2`,
        [taskId, context.tenantId, context.userId],
      );
      const pendingLevel =
        (
          await db.query(`SELECT 1 FROM workflow_tasks WHERE workflow_level_id=$1 AND status='PENDING'`, [
            task.level_id,
          ])
        ).rowCount > 0;
      if (task.completion_policy === 'ANY' || !pendingLevel)
        await db.query(`UPDATE workflow_levels SET status='COMPLETED',completed_at=now() WHERE id=$1`, [task.level_id]);
      const incomplete =
        (
          await db.query(`SELECT 1 FROM workflow_levels WHERE workflow_instance_id=$1 AND status <> 'COMPLETED'`, [
            instanceId,
          ])
        ).rowCount > 0;
      const result = incomplete
        ? { status: 'RUNNING', sourceModule: instance.source_module as WorkflowSourceModule }
        : {
            status: 'COMPLETED',
            sourceModule: instance.source_module as WorkflowSourceModule,
            documentType: instance.document_type,
            documentId: instance.document_id,
            documentVersion: instance.document_version,
            documentStatus: 'APPROVED',
          };
      await db.query(
        `UPDATE workflow_instances SET status=$3,version=version+1,updated_at=now(),updated_by=$4 WHERE id=$1 AND tenant_id=$2`,
        [instanceId, context.tenantId, result.status, context.userId],
      );
      await db.query(
        `INSERT INTO workflow_decisions(tenant_id,workflow_instance_id,task_id,operation_key,decision,result_json,created_by) VALUES($1,$2,$3,$4,$5,$6::jsonb,$7)`,
        [context.tenantId, instanceId, taskId, operationKey, decision, JSON.stringify(result), context.userId],
      );
      return result;
    });
  }

  async createDelegation(
    context: ProcurementContext,
    input: { taskId: string; delegateUserId: string; validFrom: string; validTo: string },
  ) {
    if (input.delegateUserId === context.userId) throw new ValidationError('A user cannot delegate to themselves.');
    return this.run(
      context,
      async (db) =>
        (
          await db.query(
            `INSERT INTO workflow_delegations(tenant_id,delegator_user_id,delegate_user_id,task_id,valid_from,valid_to)
       SELECT $1,t.assigned_user_id,$3,$2,$4,$5 FROM workflow_tasks t
        JOIN workflow_instances i ON i.id=t.workflow_instance_id AND i.tenant_id=t.tenant_id
        JOIN modules m ON m.code=i.source_module
        JOIN tenant_modules tm ON tm.module_id=m.id AND tm.tenant_id=i.tenant_id AND tm.enabled=true
        WHERE t.id=$2 AND t.tenant_id=$1 AND t.assigned_user_id=$6 AND i.branch_id=$7
          AND NOT EXISTS (SELECT 1 FROM workflow_delegations d WHERE d.task_id=t.id AND d.revoked_at IS NULL)
          AND NOT EXISTS (SELECT 1 FROM workflow_delegations d WHERE d.delegator_user_id=$6 AND d.revoked_at IS NULL)
       RETURNING id,task_id AS "taskId",delegate_user_id AS "delegateUserId",valid_from AS "validFrom",valid_to AS "validTo"`,
            [
              context.tenantId,
              input.taskId,
              input.delegateUserId,
              input.validFrom,
              input.validTo,
              context.userId,
              context.branchId,
            ],
          )
        ).rows[0] ??
        (() => {
          throw new ValidationError('Delegation is not authorized or already exists.');
        })(),
    );
  }

  async revokeDelegation(context: ProcurementContext, delegationId: string) {
    return this.run(
      context,
      async (db) =>
        (
          await db.query(
            `UPDATE workflow_delegations d SET revoked_at=now()
        WHERE d.id=$1 AND d.tenant_id=$2 AND d.revoked_at IS NULL
          AND EXISTS (
            SELECT 1 FROM workflow_tasks t
            JOIN workflow_instances i ON i.id=t.workflow_instance_id AND i.tenant_id=t.tenant_id
            JOIN modules m ON m.code=i.source_module
            JOIN tenant_modules tm ON tm.module_id=m.id AND tm.tenant_id=i.tenant_id AND tm.enabled=true
            WHERE t.id=d.task_id AND i.branch_id=$3
          )`,
            [delegationId, context.tenantId, context.branchId],
          )
        ).rowCount === 1,
    );
  }

  async triggerEscalation(context: ProcurementContext, instanceId: string) {
    return this.run(
      context,
      async (db) =>
        (
          await db.query(
            `UPDATE workflow_escalations SET status='TRIGGERED',triggered_at=now(),attempt_count=attempt_count+1
        WHERE tenant_id=$1 AND workflow_instance_id=$2 AND status='PENDING' AND due_at <= now()
          AND EXISTS (
            SELECT 1 FROM workflow_instances i
            JOIN modules m ON m.code=i.source_module
            JOIN tenant_modules tm ON tm.module_id=m.id AND tm.tenant_id=i.tenant_id AND tm.enabled=true
            WHERE i.id=workflow_escalations.workflow_instance_id
              AND i.tenant_id=workflow_escalations.tenant_id AND i.branch_id=$3
          )`,
            [context.tenantId, instanceId, context.branchId],
          )
        ).rowCount === 1,
    );
  }

  private async changeStatus(
    tenantId: string,
    branchId: string,
    versionId: string,
    actorUserId: string,
    status: 'VALIDATED',
  ) {
    return withTenantContext(this.pool, this.tenantContextKey, tenantId, async (db) => {
      const row = (
        await db.query(
          `UPDATE workflow_definition_versions v SET status=$4,updated_by=$5,updated_at=now()
          FROM workflow_definitions d
          JOIN modules m ON m.code=d.source_module
          JOIN tenant_modules tm ON tm.module_id=m.id AND tm.tenant_id=d.tenant_id AND tm.enabled=true
         WHERE d.id=v.workflow_definition_id AND v.id=$1 AND v.tenant_id=$2
           AND d.branch_id=$3 AND v.status='DRAFT'
         RETURNING v.*,d.branch_id,d.document_type,d.name`,
          [versionId, tenantId, branchId, status, actorUserId],
        )
      ).rows[0];
      return row ? this.map(row) : null;
    });
  }

  private map(row: any): WorkflowDefinition {
    return {
      id: row.id,
      tenantId: row.tenant_id,
      branchId: row.branch_id,
      sourceModule: row.source_module,
      documentType: row.document_type,
      name: row.name,
      versionId: row.version_id ?? row.id,
      version: Number(row.version ?? 1),
      status: row.status,
      approvalRequired: row.approval_required ?? true,
      allowCorrection: row.allow_correction ?? false,
      allowDelegation: row.allow_delegation ?? false,
      escalationAfterMinutes: row.escalation_after_minutes === null ? null : Number(row.escalation_after_minutes),
      levels: row.definition_json ?? [],
      effectiveFrom: row.effective_from ?? null,
      effectiveTo: row.effective_to ?? null,
    };
  }
}
