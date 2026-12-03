import type { FastifyPluginAsync } from 'fastify';
import { ForbiddenError, ValidationError, NotFoundError } from '../../../domain/errors.js';
import { requireAuth, requirePermission } from '../middleware/auth.js';
import { recordSecurityEvent } from '../security-audit.js';

const tenantAdministrationRoutes: FastifyPluginAsync = async (fastify) => {
  fastify.get('/tenants/current', { preHandler: [requireAuth, requirePermission('tenant.read')] }, async (request) => {
    if (!request.tenantId) throw new ValidationError('Tenant context is required.');
    const tenant = await request.server.tenantAdministrationService.get(request.tenantId);
    if (!tenant) throw new NotFoundError('Tenant not found.');
    return { success: true, tenant };
  });
  fastify.patch<{
    Body: { name?: string; displayName?: string | null; timezone?: string; currency?: string; locale?: string };
  }>('/tenants/current', { preHandler: [requireAuth, requirePermission('tenant.update')] }, async (request) => {
    if (!request.tenantId) throw new ValidationError('Tenant context is required.');
    const tenant = await request.server.tenantAdministrationService.update(request.tenantId, request.body);
    if (!tenant) throw new NotFoundError('Tenant not found.');
    await recordSecurityEvent(request, {
      tenantId: request.tenantId,
      actorUserId: request.user?.id,
      action: 'tenant.update',
      resourceType: 'tenant',
      resourceId: request.tenantId,
      outcome: 'success',
      metadata: {},
    });
    return { success: true, tenant };
  });
  for (const [path, permission] of [
    ['suspend', 'tenant.suspend'],
    ['reactivate', 'tenant.reactivate'],
    ['deactivate', 'tenant.deactivate'],
    ['activate', 'tenant.activate'],
  ] as const) {
    fastify.post(
      `/tenants/current/${path}`,
      { preHandler: [requireAuth, requirePermission(permission)] },
      async (request) => {
        if (!request.tenantId) throw new ValidationError('Tenant context is required.');
        const tenant = await request.server.tenantAdministrationService.transition(request.tenantId, path);
        if (!tenant) throw new NotFoundError('Tenant not found.');
        await recordSecurityEvent(request, {
          tenantId: request.tenantId,
          actorUserId: request.user?.id,
          action: permission,
          resourceType: 'tenant',
          resourceId: request.tenantId,
          outcome: 'success',
          metadata: { status: tenant.status },
        });
        return { success: true, tenant };
      },
    );
  }
  fastify.delete(
    '/tenants/current',
    { preHandler: [requireAuth, requirePermission('tenant.delete')] },
    async (request) => {
      if (!request.tenantId) throw new ValidationError('Tenant context is required.');
      const tenant = await request.server.tenantAdministrationService.delete(request.tenantId);
      if (!tenant) throw new NotFoundError('Tenant not found.');
      await recordSecurityEvent(request, {
        tenantId: request.tenantId,
        actorUserId: request.user?.id,
        action: 'tenant.delete',
        resourceType: 'tenant',
        resourceId: request.tenantId,
        outcome: 'success',
        metadata: {},
      });
      return { success: true, deleted: true };
    },
  );
  fastify.get(
    '/tenants/current/members',
    { preHandler: [requireAuth, requirePermission('tenant.member.read')] },
    async (request) => {
      if (!request.tenantId) throw new ValidationError('Tenant context is required.');
      return { success: true, members: await request.server.tenantAdministrationService.listUsers(request.tenantId) };
    },
  );
  fastify.post<{
    Body: {
      username: string;
      email: string;
      password: string;
      defaultBranchId?: string;
      roleCode?: string;
    };
  }>(
    '/tenants/current/members',
    { preHandler: [requireAuth, requirePermission('tenant.member.create')] },
    async (request, reply) => {
      if (!request.tenantId || !request.user) throw new ValidationError('Tenant context is required.');
      const body = request.body;
      const member = await request.server.registrationService.registerUser(request.tenantId, request.user.id, {
        username: body.username,
        email: body.email,
        password: body.password,
        defaultBranchId: body.defaultBranchId ?? request.user.defaultBranchId ?? null,
        roleCode: body.roleCode ?? 'member',
      });
      await recordSecurityEvent(request, {
        tenantId: request.tenantId,
        actorUserId: request.user.id,
        action: 'tenant.member.create',
        resourceType: 'user',
        resourceId: member.id,
        outcome: 'success',
        metadata: { roleCode: body.roleCode ?? 'member' },
      });
      reply.code(201);
      return {
        success: true,
        member: {
          id: member.id,
          tenantId: member.tenantId,
          username: member.username,
          email: member.email,
          status: member.status,
        },
      };
    },
  );
  fastify.patch<{
    Params: { userId: string };
    Body: {
      username?: string;
      email?: string;
      defaultBranchId?: string | null;
      status?: string;
    };
  }>(
    '/tenants/current/members/:userId',
    { preHandler: [requireAuth, requirePermission('tenant.member.update')] },
    async (request) => {
      if (!request.tenantId) throw new ValidationError('Tenant context is required.');
      const member = await request.server.tenantAdministrationService.updateUser(
        request.tenantId,
        request.params.userId,
        request.body as never,
      );
      if (!member) throw new NotFoundError('Tenant member not found.');
      await recordSecurityEvent(request, {
        tenantId: request.tenantId,
        actorUserId: request.user?.id,
        action: 'tenant.member.update',
        resourceType: 'user',
        resourceId: request.params.userId,
        outcome: 'success',
        metadata: {},
      });
      return { success: true, member };
    },
  );
  for (const [path, permission, operation] of [
    ['activate', 'tenant.member.activate', 'activateUser'],
    ['deactivate', 'tenant.member.deactivate', 'deactivateUser'],
    ['delete', 'tenant.member.delete', 'deactivateUser'],
  ] as const) {
    fastify.post<{ Params: { userId: string } }>(
      `/tenants/current/members/:userId/${path}`,
      { preHandler: [requireAuth, requirePermission(permission)] },
      async (request) => {
        if (!request.tenantId) throw new ValidationError('Tenant context is required.');
        if (request.params.userId === request.user?.id)
          throw new ForbiddenError('An administrator cannot remove or deactivate their own membership.');
        const changed = await request.server.tenantAdministrationService[operation](
          request.tenantId,
          request.params.userId,
        );
        if (!changed) throw new NotFoundError('Tenant member not found.');
        await recordSecurityEvent(request, {
          tenantId: request.tenantId,
          actorUserId: request.user?.id,
          action: permission,
          resourceType: 'user',
          resourceId: request.params.userId,
          outcome: 'success',
          metadata: {},
        });
        return { success: true, [path === 'delete' ? 'deleted' : `${path}d`]: true };
      },
    );
  }
  fastify.get<{ Params: { userId: string } }>(
    '/tenants/current/access/:userId',
    { preHandler: [requireAuth, requirePermission('tenant.access.read')] },
    async (request) => {
      if (!request.tenantId) throw new ValidationError('Tenant context is required.');
      return {
        success: true,
        access: await request.server.tenantAdministrationService.getUserAccess(request.tenantId, request.params.userId),
      };
    },
  );
  fastify.post<{
    Params: { employeeId: string };
    Body: { username?: string; email?: string; defaultBranchId?: string | null };
  }>(
    '/tenants/current/employees/:employeeId/access',
    { preHandler: [requireAuth, requirePermission('tenant.member.create')] },
    async (request, reply) => {
      if (!request.tenantId || !request.user) throw new ValidationError('Tenant context is required.');
      const access = await request.server.identityProvisioningService.provisionEmployeeAccess(
        request.tenantId,
        request.params.employeeId,
        request.user.id,
        request.body ?? {},
      );
      await recordSecurityEvent(request, {
        tenantId: request.tenantId,
        actorUserId: request.user.id,
        action: 'tenant.employee.erp_access.grant',
        resourceType: 'employee',
        resourceId: request.params.employeeId,
        outcome: 'success',
        metadata: { userId: access.userId, identityId: access.identityId },
      });
      reply.code(201);
      return { success: true, access };
    },
  );
  fastify.post<{
    Params: { employeeId: string; action: 'suspend' | 'revoke' | 'restore' };
    Body: { reason?: string };
  }>(
    '/tenants/current/employees/:employeeId/access/:action',
    { preHandler: [requireAuth, requirePermission('tenant.member.update')] },
    async (request) => {
      if (!request.tenantId || !request.user) throw new ValidationError('Tenant context is required.');
      const access = await request.server.identityProvisioningService.changeEmployeeAccess(
        request.tenantId,
        request.params.employeeId,
        request.user.id,
        request.params.action.toUpperCase() as 'SUSPEND' | 'REVOKE' | 'RESTORE',
        request.body?.reason,
      );
      await recordSecurityEvent(request, {
        tenantId: request.tenantId,
        actorUserId: request.user.id,
        action: `tenant.employee.erp_access.${request.params.action}`,
        resourceType: 'employee',
        resourceId: request.params.employeeId,
        outcome: 'success',
        metadata: { userId: access.userId },
      });
      return { success: true, access };
    },
  );
  fastify.post<{ Params: { userId: string; branchId: string } }>(
    '/tenants/current/members/:userId/branches/:branchId/access',
    { preHandler: [requireAuth, requirePermission('tenant.member.update')] },
    async (request) => {
      if (!request.tenantId) throw new ValidationError('Tenant context is required.');
      const assigned = await request.server.tenantAdministrationService.assignUserToBranch(
        request.tenantId,
        request.params.userId,
        request.params.branchId,
      );
      if (!assigned) throw new NotFoundError('User or active branch not found.');
      await recordSecurityEvent(request, {
        tenantId: request.tenantId,
        actorUserId: request.user?.id,
        action: 'tenant.member.branch_access.assigned',
        resourceType: 'user_branch_access',
        resourceId: request.params.branchId,
        outcome: 'success',
        metadata: { userId: request.params.userId, branchId: request.params.branchId },
      });
      return { success: true, assigned: true };
    },
  );
  fastify.delete<{ Params: { userId: string; branchId: string } }>(
    '/tenants/current/members/:userId/branches/:branchId/access',
    { preHandler: [requireAuth, requirePermission('tenant.member.update')] },
    async (request) => {
      if (!request.tenantId) throw new ValidationError('Tenant context is required.');
      const revoked = await request.server.tenantAdministrationService.revokeUserBranchAccess(
        request.tenantId,
        request.params.userId,
        request.params.branchId,
      );
      if (!revoked) throw new NotFoundError('User branch access not found.');
      await recordSecurityEvent(request, {
        tenantId: request.tenantId,
        actorUserId: request.user?.id,
        action: 'tenant.member.branch_access.revoked',
        resourceType: 'user_branch_access',
        resourceId: request.params.branchId,
        outcome: 'success',
        metadata: { userId: request.params.userId, branchId: request.params.branchId },
      });
      return { success: true, revoked: true };
    },
  );

  fastify.post<{ Params: { userId: string } }>(
    '/tenants/current/members/:userId/invite',
    { preHandler: [requireAuth, requirePermission('tenant.member.update')] },
    async (request) => {
      if (!request.tenantId) throw new ValidationError('Tenant context is required.');
      const member = (await request.server.tenantAdministrationService.listUsers(request.tenantId)).find(
        (entry) => entry.id === request.params.userId,
      );
      if (!member) throw new NotFoundError('Tenant member not found.');
      await request.server.accountSecurityService.requestPasswordReset(member.email);
      await recordSecurityEvent(request, {
        tenantId: request.tenantId,
        actorUserId: request.user?.id,
        action: 'tenant.member.invite',
        resourceType: 'user',
        resourceId: request.params.userId,
        outcome: 'success',
        metadata: {},
      });
      return { success: true, invited: true };
    },
  );
};
export default tenantAdministrationRoutes;
