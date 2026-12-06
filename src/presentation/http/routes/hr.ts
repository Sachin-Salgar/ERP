import type { FastifyPluginAsync, FastifyRequest } from 'fastify';

import { AppError, ForbiddenError, ValidationError } from '../../../domain/errors.js';
import { UnitOfWork } from '../../../infrastructure/database/unit-of-work.js';
import { requireAuth, requirePermission } from '../middleware/auth.js';
import { parsePaginationQuery } from '../pagination.js';
import { requestParam } from '../request-input.js';

const context = (request: FastifyRequest) => {
  if (!request.user?.tenantId || !request.tenantId) {
    throw new ValidationError('Authenticated tenant context is required.');
  }
  return {
    tenantId: request.tenantId,
    userId: request.user.id,
    branchId: request.user.branchId ?? null,
  };
};

const hrRoutes: FastifyPluginAsync = async (fastify) => {
  fastify.get('/hr/:resource', { preHandler: [requireAuth] }, async (request) => {
    const query = request.query as { search?: string; employeeId?: string; payrollRunId?: string; batchId?: string };
    const pagination = parsePaginationQuery(request.query);
    const result = await fastify.hrService.list(
      context(request),
      requestParam(request.params, 'resource') ?? '',
      pagination.page,
      pagination.pageSize,
      query.search,
      {
        employeeId: query.employeeId,
        payrollRunId: query.payrollRunId,
        batchId: query.batchId,
      },
    );
    return {
      success: true,
      items: result.items,
      total: result.total,
    };
  });

  fastify.get('/hr/:resource/:id', { preHandler: [requireAuth] }, async (request) => ({
    success: true,
    record: await fastify.hrService.get(
      context(request),
      requestParam(request.params, 'resource') ?? '',
      requestParam(request.params, 'id') ?? '',
    ),
  }));

  fastify.get('/hr/manager/employees', { preHandler: [requireAuth] }, async (request) => {
    const pagination = parsePaginationQuery(request.query);
    const query = request.query as { search?: string };
    const result = await fastify.hrService.listManagerEmployees(
      context(request),
      pagination.page,
      pagination.pageSize,
      query.search,
    );
    return { success: true, ...result };
  });

  fastify.get('/hr/manager/employees/:id', { preHandler: [requireAuth] }, async (request) => ({
    success: true,
    employee: await fastify.hrService.getManagerEmployee(context(request), requestParam(request.params, 'id') ?? ''),
  }));

  fastify.get('/ess/me', { preHandler: [requireAuth] }, async (request) => ({
    success: true,
    ...(await fastify.hrService.ess(context(request))),
  }));

  fastify.get('/ess/me/requests', { preHandler: [requireAuth] }, async (request) => ({
    success: true,
    items: await fastify.hrService.listEssEmployeeRequests(context(request)),
  }));

  fastify.post('/ess/me/requests', { preHandler: [requireAuth] }, async (request) => {
    const body = request.body as { requestType?: unknown; payload?: unknown };
    if (
      typeof body?.requestType !== 'string' ||
      !body.payload ||
      typeof body.payload !== 'object' ||
      Array.isArray(body.payload)
    ) {
      throw new ValidationError('A requestType and object payload are required.');
    }
    return {
      success: true,
      request: await fastify.hrService.createEssEmployeeRequest(context(request), {
        requestType: body.requestType,
        payload: body.payload as Record<string, unknown>,
      }),
    };
  });

  fastify.post('/ess/me/requests/:id/submit', { preHandler: [requireAuth] }, async (request) => ({
    success: true,
    workflow: await fastify.hrService.submitOwnEmployeeRequest(
      context(request),
      requestParam(request.params, 'id') ?? '',
    ),
  }));

  fastify.post('/hr/:resource', { preHandler: [requireAuth] }, async (request) => ({
    success: true,
    record: await fastify.hrService.create(
      context(request),
      requestParam(request.params, 'resource') ?? '',
      request.body as Record<string, unknown>,
    ),
  }));

  fastify.patch('/hr/:resource/:id', { preHandler: [requireAuth] }, async (request) => ({
    success: true,
    record: await fastify.hrService.update(
      context(request),
      requestParam(request.params, 'resource') ?? '',
      requestParam(request.params, 'id') ?? '',
      request.body as Record<string, unknown>,
    ),
  }));

  fastify.delete('/hr/:resource/:id', { preHandler: [requireAuth] }, async (request) => ({
    success: true,
    record: await fastify.hrService.remove(
      context(request),
      requestParam(request.params, 'resource') ?? '',
      requestParam(request.params, 'id') ?? '',
    ),
  }));

  fastify.get('/hr/cases/:caseType/:id/assignments', { preHandler: [requireAuth] }, async (request) => ({
    success: true,
    items: await fastify.hrService.listHrCaseAssignments(
      context(request),
      requestParam(request.params, 'caseType') ?? '',
      requestParam(request.params, 'id') ?? '',
    ),
  }));

  fastify.post('/hr/cases/:caseType/:id/assignments', { preHandler: [requireAuth] }, async (request) => {
    const body = request.body as {
      userId?: unknown;
      participantRole?: unknown;
      reason?: unknown;
      expiresAt?: unknown;
    };
    if (
      typeof body?.userId !== 'string' ||
      typeof body.participantRole !== 'string' ||
      typeof body.reason !== 'string' ||
      (body.expiresAt !== undefined && body.expiresAt !== null && typeof body.expiresAt !== 'string')
    ) {
      throw new ValidationError('Participant, role, reason and optional expiry are required.');
    }
    return {
      success: true,
      assignment: await fastify.hrService.assignHrCaseParticipant(
        context(request),
        requestParam(request.params, 'caseType') ?? '',
        requestParam(request.params, 'id') ?? '',
        {
          userId: body.userId,
          participantRole: body.participantRole,
          reason: body.reason,
          expiresAt: body.expiresAt,
        },
      ),
    };
  });

  fastify.patch('/hr/cases/:caseType/:id/assignments/:assignmentId', { preHandler: [requireAuth] }, async (request) => {
    const body = request.body as {
      userId?: unknown;
      participantRole?: unknown;
      reason?: unknown;
      expiresAt?: unknown;
    };
    if (
      typeof body?.userId !== 'string' ||
      typeof body.participantRole !== 'string' ||
      typeof body.reason !== 'string' ||
      (body.expiresAt !== undefined && body.expiresAt !== null && typeof body.expiresAt !== 'string')
    ) {
      throw new ValidationError('Participant, role, reason and optional expiry are required.');
    }
    return {
      success: true,
      assignment: await fastify.hrService.assignHrCaseParticipant(
        context(request),
        requestParam(request.params, 'caseType') ?? '',
        requestParam(request.params, 'id') ?? '',
        {
          userId: body.userId,
          participantRole: body.participantRole,
          reason: body.reason,
          expiresAt: body.expiresAt,
          replaceAssignmentId: requestParam(request.params, 'assignmentId') ?? '',
        },
      ),
    };
  });

  fastify.post(
    '/hr/cases/:caseType/:id/assignments/:assignmentId/revoke',
    { preHandler: [requireAuth] },
    async (request) => {
      const body = request.body as { reason?: unknown };
      if (typeof body?.reason !== 'string') throw new ValidationError('A revocation reason is required.');
      return {
        success: true,
        result: await fastify.hrService.revokeHrCaseParticipant(
          context(request),
          requestParam(request.params, 'caseType') ?? '',
          requestParam(request.params, 'id') ?? '',
          requestParam(request.params, 'assignmentId') ?? '',
          body.reason,
        ),
      };
    },
  );

  fastify.post(
    '/hr/employees/:id/grant-access',
    {
      preHandler: [requireAuth, requirePermission('hr.employee.grant_access'), requirePermission('user.create')],
    },
    async (request) => {
      const body = request.body as Record<string, unknown>;
      const hrContext = context(request);
      const employeeId = requestParam(request.params, 'id') ?? '';
      if (!hrContext.branchId) {
        throw new ForbiddenError('Branch context is required for granting employee ERP access.');
      }
      const requestedBranchId =
        typeof body.defaultBranchId === 'string' && body.defaultBranchId.trim()
          ? body.defaultBranchId.trim()
          : hrContext.branchId;
      if (requestedBranchId !== hrContext.branchId) {
        throw new ForbiddenError('Cannot grant employee ERP access under a different branch context.');
      }
      const runInTransaction = Boolean(fastify.dbPool && typeof fastify.dbPool.connect === 'function');
      if (!runInTransaction) {
        if (fastify.appConfig && !fastify.appConfig.isTest) {
          throw new AppError(
            'Transactional database infrastructure is required for granting employee ERP access.',
            'TRANSACTION_INFRASTRUCTURE_UNAVAILABLE',
            503,
            true,
          );
        }
        if (!fastify.tenantAdministrationService) {
          throw new AppError(
            'Neither transactional database infrastructure nor user deactivation compensation is available.',
            'TRANSACTION_INFRASTRUCTURE_UNAVAILABLE',
            503,
            true,
          );
        }
      }
      const execute = async () => {
        await fastify.hrService.assertCanGrantAccess(hrContext, employeeId);
        const registration = await fastify.registrationService.registerUser(request.tenantId!, request.user!.id, {
          username: typeof body.username === 'string' ? body.username : '',
          email: typeof body.email === 'string' ? body.email : '',
          password: typeof body.password === 'string' ? body.password : '',
          defaultBranchId: requestedBranchId,
          roleCode: typeof body.roleCode === 'string' ? body.roleCode : 'member',
        });
        try {
          const employee = await fastify.hrService.linkUser(hrContext, employeeId, registration.id);
          return { success: true, user: registration, employee };
        } catch (error) {
          if (!runInTransaction) {
            try {
              const deactivated = await fastify.tenantAdministrationService.deactivateUser(
                request.tenantId!,
                registration.id,
              );
              if (!deactivated) {
                throw new Error('Compensating deactivation did not match an active user.');
              }
            } catch (compensationError) {
              request.log.error(
                {
                  err: compensationError,
                  linkError: error,
                  tenantId: request.tenantId,
                  employeeId,
                  orphanedUserId: registration.id,
                  requestId: request.id,
                },
                'Failed to compensate newly registered ERP user after employee linking failure; manual investigation required',
              );
              throw new AppError(
                'Employee linking failed and automatic deactivation of the newly created ERP user failed; manual investigation is required.',
                'ORPHANED_USER_COMPENSATION_FAILED',
                500,
                true,
                { employeeId, orphanedUserId: registration.id },
              );
            }
          }
          throw error;
        }
      };
      return runInTransaction ? new UnitOfWork(fastify.dbPool).runInTransaction(execute) : execute();
    },
  );

  fastify.post('/hr/attendance/:employeeId/check-in', { preHandler: [requireAuth] }, async (request) => ({
    success: true,
    attendance: await fastify.hrService.punch(
      context(request),
      requestParam(request.params, 'employeeId') ?? '',
      'IN',
      (request.body as { at?: string })?.at,
    ),
  }));

  fastify.post('/hr/attendance/:employeeId/check-out', { preHandler: [requireAuth] }, async (request) => ({
    success: true,
    attendance: await fastify.hrService.punch(
      context(request),
      requestParam(request.params, 'employeeId') ?? '',
      'OUT',
      (request.body as { at?: string })?.at,
    ),
  }));

  fastify.post('/hr/:resource/:id/submit', { preHandler: [requireAuth] }, async (request) => {
    const body = (request.body ?? {}) as { expectedVersion?: number };
    return {
      success: true,
      workflow: await fastify.hrService.submitForApproval(
        context(request),
        requestParam(request.params, 'resource') ?? '',
        requestParam(request.params, 'id') ?? '',
        typeof body.expectedVersion === 'number' ? body.expectedVersion : 1,
      ),
    };
  });

  fastify.post('/hr/employees/:id/leave-balances/initialize', { preHandler: [requireAuth] }, async (request) => {
    const body = (request.body ?? {}) as { year?: number };
    const year = typeof body.year === 'number' ? body.year : new Date().getUTCFullYear();
    return {
      success: true,
      balances: await fastify.hrService.initializeLeaveBalances(
        context(request),
        requestParam(request.params, 'id') ?? '',
        year,
      ),
    };
  });

  fastify.post('/hr/payroll-runs/:id/calculate', { preHandler: [requireAuth] }, async (request) => ({
    success: true,
    payrollRun: await fastify.hrService.calculatePayroll(context(request), requestParam(request.params, 'id') ?? ''),
  }));
  fastify.get('/hr/payroll/payslip-release-policy', { preHandler: [requireAuth] }, async (request) => ({
    success: true,
    policy: await fastify.hrService.getPayslipReleasePolicy(context(request)),
  }));
  fastify.put('/hr/payroll/payslip-release-policy', { preHandler: [requireAuth] }, async (request) => {
    const body = request.body as { separationOfDutiesEnabled?: unknown };
    if (typeof body?.separationOfDutiesEnabled !== 'boolean') {
      throw new ValidationError('separationOfDutiesEnabled must be a boolean.');
    }
    return {
      success: true,
      policy: await fastify.hrService.updatePayslipReleasePolicy(context(request), body.separationOfDutiesEnabled),
    };
  });
  fastify.post('/hr/payroll-runs/:id/payslips/release', { preHandler: [requireAuth] }, async (request) => {
    const body = (request.body ?? {}) as { payslipIds?: unknown };
    if (
      body.payslipIds !== undefined &&
      (!Array.isArray(body.payslipIds) || body.payslipIds.some((id) => typeof id !== 'string'))
    ) {
      throw new ValidationError('payslipIds must be an array of identifiers.');
    }
    return {
      success: true,
      payslips: await fastify.hrService.releasePayrollRunPayslips(
        context(request),
        requestParam(request.params, 'id') ?? '',
        body.payslipIds as string[] | undefined,
      ),
    };
  });
  fastify.post('/hr/payroll-runs/:id/payslips/withdraw', { preHandler: [requireAuth] }, async (request) => {
    const body = (request.body ?? {}) as { payslipIds?: unknown };
    if (
      body.payslipIds !== undefined &&
      (!Array.isArray(body.payslipIds) || body.payslipIds.some((id) => typeof id !== 'string'))
    ) {
      throw new ValidationError('payslipIds must be an array of identifiers.');
    }
    return {
      success: true,
      payslips: await fastify.hrService.withdrawPayrollRunPayslips(
        context(request),
        requestParam(request.params, 'id') ?? '',
        body.payslipIds as string[] | undefined,
      ),
    };
  });
  fastify.post('/hr/payslips/:id/release', { preHandler: [requireAuth] }, async (request) => ({
    success: true,
    payslip: (await fastify.hrService.releasePayslip(context(request), requestParam(request.params, 'id') ?? ''))[0],
  }));
  fastify.post('/hr/payslips/:id/corrections', { preHandler: [requireAuth] }, async (request) => {
    const body = (request.body ?? {}) as {
      expectedDocumentVersion?: unknown;
      idempotencyKey?: unknown;
      reason?: unknown;
      changes?: unknown;
    };
    if (
      typeof body.expectedDocumentVersion !== 'number' ||
      typeof body.idempotencyKey !== 'string' ||
      typeof body.reason !== 'string'
    ) {
      throw new ValidationError('expectedDocumentVersion, idempotencyKey, and reason are required.');
    }
    return {
      success: true,
      correction: await fastify.hrService.createPayslipCorrection(
        context(request),
        requestParam(request.params, 'id') ?? '',
        {
          expectedDocumentVersion: body.expectedDocumentVersion,
          idempotencyKey: body.idempotencyKey,
          reason: body.reason,
          changes: body.changes,
        },
      ),
    };
  });
  fastify.get('/hr/payslips/:id/versions', { preHandler: [requireAuth] }, async (request) => ({
    success: true,
    ...(await fastify.hrService.listPayslipVersions(context(request), requestParam(request.params, 'id') ?? '')),
  }));
  fastify.post('/hr/payslips/:id/versions/:documentVersion/release', { preHandler: [requireAuth] }, async (request) => {
    const documentVersion = Number(requestParam(request.params, 'documentVersion'));
    if (!Number.isInteger(documentVersion)) throw new ValidationError('Invalid payslip document version.');
    return {
      success: true,
      payslip: await fastify.hrService.releasePayslipCorrection(
        context(request),
        requestParam(request.params, 'id') ?? '',
        documentVersion,
      ),
    };
  });
  fastify.post('/hr/payslips/:id/withdraw', { preHandler: [requireAuth] }, async (request) => ({
    success: true,
    payslip: (await fastify.hrService.withdrawPayslip(context(request), requestParam(request.params, 'id') ?? ''))[0],
  }));
  fastify.post('/hr/payroll-runs/:id/close', { preHandler: [requireAuth] }, async (request) => ({
    success: true,
    payrollRun: await fastify.hrService.closePayroll(context(request), requestParam(request.params, 'id') ?? ''),
  }));
  fastify.post('/hr/attendance/:id/finalize', { preHandler: [requireAuth] }, async (request) => ({
    success: true,
    attendance: await fastify.hrService.finalizeAttendance(context(request), requestParam(request.params, 'id') ?? ''),
  }));
  fastify.post('/hr/employees/:id/exit', { preHandler: [requireAuth] }, async (request) => {
    const body = request.body as Record<string, unknown>;
    return {
      success: true,
      employee: await fastify.hrService.employeeExit(
        context(request),
        requestParam(request.params, 'id') ?? '',
        String(body.exitDate ?? ''),
        typeof body.reason === 'string' ? body.reason : undefined,
        typeof body.exitType === 'string' ? body.exitType : 'EXIT',
      ),
    };
  });
  fastify.post('/hr/employees/:id/status', { preHandler: [requireAuth] }, async (request) => {
    const body = request.body as Record<string, unknown>;
    return {
      success: true,
      employee: await fastify.hrService.transitionEmployeeStatus(
        context(request),
        requestParam(request.params, 'id') ?? '',
        String(body.status ?? '') as any,
        String(body.effectiveDate ?? ''),
        typeof body.reason === 'string' ? body.reason : undefined,
      ),
    };
  });
  fastify.post('/hr/employees/:id/transfer', { preHandler: [requireAuth] }, async (request) => {
    const body = request.body as Record<string, unknown>;
    return {
      success: true,
      employee: await fastify.hrService.transferEmployee(context(request), requestParam(request.params, 'id') ?? '', {
        branchId: typeof body.branchId === 'string' ? body.branchId : undefined,
        departmentId:
          body.departmentId === null ? null : typeof body.departmentId === 'string' ? body.departmentId : undefined,
        positionId: body.positionId === null ? null : typeof body.positionId === 'string' ? body.positionId : undefined,
        managerEmployeeId:
          body.managerEmployeeId === null
            ? null
            : typeof body.managerEmployeeId === 'string'
              ? body.managerEmployeeId
              : undefined,
        grade: body.grade === null ? null : typeof body.grade === 'string' ? body.grade : undefined,
        effectiveDate: String(body.effectiveDate ?? ''),
        reason: typeof body.reason === 'string' ? body.reason : undefined,
      }),
    };
  });
  fastify.post('/hr/employees/:id/rejoin', { preHandler: [requireAuth] }, async (request) => {
    const body = request.body as Record<string, unknown>;
    return {
      success: true,
      employee: await fastify.hrService.rejoinEmployee(
        context(request),
        requestParam(request.params, 'id') ?? '',
        String(body.joiningDate ?? ''),
        typeof body.reason === 'string' ? body.reason : undefined,
      ),
    };
  });
  fastify.post('/hr/payroll-runs/:id/approve', { preHandler: [requireAuth] }, async (request) => {
    const body = (request.body ?? {}) as { expectedVersion?: number };
    return {
      success: true,
      workflow: await fastify.hrService.submitForApproval(
        context(request),
        'payrollRuns',
        requestParam(request.params, 'id') ?? '',
        typeof body.expectedVersion === 'number' ? body.expectedVersion : 1,
      ),
    };
  });
  fastify.post('/hr/payroll-runs/:id/post-finance', { preHandler: [requireAuth] }, async (request) => ({
    success: true,
    posting: await fastify.hrService.postPayrollToFinance(context(request), requestParam(request.params, 'id') ?? ''),
  }));
  fastify.get(
    '/hr/leave/standard-catalog',
    { preHandler: [requireAuth, requirePermission('hr.leave_type.read')] },
    async (request) => ({
      success: true,
      items: await fastify.hrService.listLeaveStandardCatalog(context(request)),
    }),
  );
  fastify.post(
    '/hr/leave/entitlements',
    { preHandler: [requireAuth, requirePermission('hr.leave_balance.create')] },
    async (request) => {
      const body = request.body as Record<string, unknown>;
      return {
        success: true,
        entitlement: await fastify.hrService.setLeaveEntitlementOverride(
          context(request),
          String(body.employeeId ?? ''),
          String(body.leaveTypeId ?? ''),
          Number(body.entitlementDays),
          String(body.effectiveFrom ?? ''),
          typeof body.effectiveTo === 'string' ? body.effectiveTo : undefined,
          typeof body.reason === 'string' ? body.reason : '',
        ),
      };
    },
  );
  fastify.post('/hr/leave/accrual', { preHandler: [requireAuth] }, async (request) => {
    const body = request.body as { year?: number };
    return { success: true, run: await fastify.hrService.runLeaveAccrual(context(request), Number(body.year)) };
  });
  fastify.post('/hr/leave/encash', { preHandler: [requireAuth] }, async (request) => {
    const b = request.body as Record<string, unknown>;
    return {
      success: true,
      encashment: await fastify.hrService.encashLeave(
        context(request),
        String(b.employeeId),
        String(b.leaveTypeId),
        Number(b.year),
        Number(b.days),
        Number(b.amount),
      ),
    };
  });
  fastify.post('/hr/leave-encashments/:id/approve', { preHandler: [requireAuth] }, async (request) => ({
    success: true,
    encashment: await fastify.hrService.approveLeaveEncashment(
      context(request),
      requestParam(request.params, 'id') ?? '',
    ),
  }));
  fastify.post('/hr/leave-encashments/:id/reject', { preHandler: [requireAuth] }, async (request) => {
    const b = request.body as Record<string, unknown>;
    return {
      success: true,
      encashment: await fastify.hrService.rejectLeaveEncashment(
        context(request),
        requestParam(request.params, 'id') ?? '',
        typeof b.reason === 'string' ? b.reason : '',
      ),
    };
  });
  fastify.post('/hr/attendance-regularizations/:id/approve', { preHandler: [requireAuth] }, async (request) => {
    const body = (request.body ?? {}) as { expectedVersion?: number };
    return {
      success: true,
      workflow: await fastify.hrService.submitForApproval(
        context(request),
        'attendanceRegularizations',
        requestParam(request.params, 'id') ?? '',
        typeof body.expectedVersion === 'number' ? body.expectedVersion : 1,
      ),
    };
  });
  fastify.post('/hr/overtime', { preHandler: [requireAuth] }, async (request) => {
    const b = request.body as Record<string, unknown>;
    return {
      success: true,
      overtime: await fastify.hrService.calculateOvertime(
        context(request),
        String(b.employeeId),
        String(b.attendanceId),
      ),
    };
  });
  fastify.post('/hr/job-offers/:id/accept', { preHandler: [requireAuth] }, async (request) => ({
    success: true,
    offer: await fastify.hrService.acceptOffer(context(request), requestParam(request.params, 'id') ?? ''),
  }));
  fastify.post('/hr/job-offers/:id/reject', { preHandler: [requireAuth] }, async (request) => {
    const body = (request.body ?? {}) as { reason?: string };
    return {
      success: true,
      offer: await fastify.hrService.rejectOffer(
        context(request),
        requestParam(request.params, 'id') ?? '',
        typeof body.reason === 'string' ? body.reason : undefined,
      ),
    };
  });
  fastify.post('/hr/training-enrollments/:id/complete', { preHandler: [requireAuth] }, async (request) => {
    const b = request.body as { score?: number };
    return {
      success: true,
      enrollment: await fastify.hrService.completeTraining(
        context(request),
        requestParam(request.params, 'id') ?? '',
        typeof b.score === 'number' ? b.score : undefined,
      ),
    };
  });
  fastify.post('/hr/employees/:id/final-settlement', { preHandler: [requireAuth] }, async (request) => {
    const b = request.body as { exitRecordId?: string };
    return {
      success: true,
      settlement: await fastify.hrService.createExitSettlement(
        context(request),
        requestParam(request.params, 'id') ?? '',
        b.exitRecordId,
      ),
    };
  });

  fastify.get('/hr/analytics/workforce', { preHandler: [requireAuth] }, async (request) => ({
    success: true,
    ...(await fastify.hrService.workforceSummary(context(request))),
  }));

  fastify.post('/hr/attendance/:id/evaluate', { preHandler: [requireAuth] }, async (request) => ({
    success: true,
    attendance: await fastify.hrService.evaluateAttendance(context(request), requestParam(request.params, 'id') ?? ''),
  }));
  fastify.post('/hr/missing-punch/:id/resolve', { preHandler: [requireAuth] }, async (request) => {
    const b = request.body as Record<string, unknown>;
    return {
      success: true,
      case: await fastify.hrService.resolveMissingPunch(
        context(request),
        requestParam(request.params, 'id') ?? '',
        String(b.resolutionType) as any,
        typeof b.reason === 'string' ? b.reason : undefined,
      ),
    };
  });
  fastify.post('/hr/attendance/import', { preHandler: [requireAuth] }, async (request) => {
    const b = request.body as any;
    return {
      success: true,
      batch: await fastify.hrService.importAttendance(
        context(request),
        String(b.source ?? 'IMPORT'),
        Array.isArray(b.rows) ? b.rows : [],
      ),
    };
  });
  fastify.post('/hr/attendance/import/preview', { preHandler: [requireAuth] }, async (request) => {
    const b = request.body as any;
    return {
      success: true,
      batch: await fastify.hrService.previewAttendanceImport(
        context(request),
        String(b.source ?? 'IMPORT'),
        Array.isArray(b.rows) ? b.rows : [],
      ),
    };
  });
  fastify.post('/hr/attendance/import/:batchId/commit', { preHandler: [requireAuth] }, async (request) => ({
    success: true,
    batch: await fastify.hrService.commitAttendanceImport(
      context(request),
      requestParam(request.params, 'batchId') ?? '',
    ),
  }));
  fastify.post('/hr/leave/policy-run', { preHandler: [requireAuth] }, async (request) => {
    const b = request.body as any;
    return { success: true, run: await fastify.hrService.runLeavePolicy(context(request), Number(b.year)) };
  });
  fastify.post('/hr/payroll-runs/:id/validate', { preHandler: [requireAuth] }, async (request) => ({
    success: true,
    validation: await fastify.hrService.validatePayroll(context(request), requestParam(request.params, 'id') ?? ''),
  }));
  fastify.post('/hr/payroll-runs/:id/statutory-calculate', { preHandler: [requireAuth] }, async (request) => ({
    success: true,
    calculations: await fastify.hrService.calculateStatutory(
      context(request),
      requestParam(request.params, 'id') ?? '',
    ),
  }));
  fastify.post('/hr/payroll-runs/:id/reverse', { preHandler: [requireAuth] }, async (request) => {
    const b = request.body as any;
    return {
      success: true,
      reversal: await fastify.hrService.reversePayroll(
        context(request),
        requestParam(request.params, 'id') ?? '',
        String(b.reason ?? ''),
      ),
    };
  });
  fastify.post(
    '/hr/leave/working-days',
    { preHandler: [requireAuth, requirePermission('hr.leave_request.create')] },
    async (request) => {
      const body = request.body as Record<string, unknown>;
      return {
        success: true,
        ...(await fastify.hrService.calculateLeaveWorkingDays(
          context(request),
          String(body.employeeId ?? ''),
          String(body.startDate ?? ''),
          String(body.endDate ?? ''),
        )),
      };
    },
  );
  fastify.get('/hr/leave/calendar', { preHandler: [requireAuth] }, async (request) => {
    const q = request.query as any;
    return {
      success: true,
      items: await fastify.hrService.leaveCalendar(
        context(request),
        String(q.startDate ?? ''),
        String(q.endDate ?? ''),
      ),
    };
  });
  fastify.get('/hr/analytics/:report', { preHandler: [requireAuth] }, async (request) => {
    const q = request.query as any;
    return {
      success: true,
      items: await fastify.hrService.analyticsReport(
        context(request),
        String((request.params as any).report),
        typeof q.startDate === 'string' ? q.startDate : undefined,
        typeof q.endDate === 'string' ? q.endDate : undefined,
      ),
    };
  });
  fastify.post('/hr/attendance/finalize-period', { preHandler: [requireAuth] }, async (request) => {
    const b = request.body as any;
    return {
      success: true,
      result: await fastify.hrService.finalizeAttendancePeriod(
        context(request),
        String(b.startDate),
        String(b.endDate),
      ),
    };
  });

  fastify.post('/hr/employees/:id/access', { preHandler: [requireAuth] }, async (request) => {
    const b = request.body as any;
    return {
      success: true,
      result: await fastify.hrService.updateAccess(
        context(request),
        requestParam(request.params, 'id') ?? '',
        String(b.action) as any,
        typeof b.reason === 'string' ? b.reason : undefined,
      ),
    };
  });
  fastify.post('/hr/job-offers/:id/onboard', { preHandler: [requireAuth] }, async (request) => ({
    success: true,
    result: await fastify.hrService.onboardingFromOffer(context(request), requestParam(request.params, 'id') ?? ''),
  }));
  fastify.post('/hr/compliance/sweep', { preHandler: [requireAuth] }, async (request) => {
    const b = request.body as any;
    return { success: true, result: await fastify.hrService.complianceSweep(context(request), Number(b.days ?? 30)) };
  });
  fastify.post(
    '/hr/leave-requests/:id/modifications',
    { preHandler: [requireAuth, requirePermission('hr.leave_request.update')] },
    async (request) => {
      const body = request.body as Record<string, unknown>;
      return {
        success: true,
        modification: await fastify.hrService.createLeaveModification(
          context(request),
          requestParam(request.params, 'id') ?? '',
          String(body.leaveTypeId ?? ''),
          String(body.startDate ?? ''),
          String(body.endDate ?? ''),
          typeof body.reason === 'string' ? body.reason : '',
          Array.isArray(body.segments) ? body.segments : undefined,
        ),
      };
    },
  );
  fastify.post(
    '/hr/leave-modifications/:id/approve',
    { preHandler: [requireAuth, requirePermission('hr.leave_request_modification.update')] },
    async (request) => ({
      success: true,
      modification: await fastify.hrService.approveLeaveModification(
        context(request),
        requestParam(request.params, 'id') ?? '',
      ),
    }),
  );
  fastify.post(
    '/hr/leave-modifications/:id/reject',
    { preHandler: [requireAuth, requirePermission('hr.leave_request.update')] },
    async (request) => {
      const body = request.body as Record<string, unknown>;
      return {
        success: true,
        modification: await fastify.hrService.rejectLeaveModification(
          context(request),
          requestParam(request.params, 'id') ?? '',
          typeof body.reason === 'string' ? body.reason : '',
        ),
      };
    },
  );
  fastify.post('/hr/leave-requests/:id/cancel', { preHandler: [requireAuth] }, async (request) => {
    const b = request.body as any;
    return {
      success: true,
      cancellation: await fastify.hrService.cancelLeave(
        context(request),
        requestParam(request.params, 'id') ?? '',
        String(b.reason ?? ''),
      ),
    };
  });
};

export default hrRoutes;
