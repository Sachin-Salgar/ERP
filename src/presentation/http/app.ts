import { type Pool } from 'pg';
import Fastify, { type FastifyInstance } from 'fastify';
import cors from '@fastify/cors';
import rateLimit from '@fastify/rate-limit';

import { isCorsOriginAllowed, type AppConfig } from '../../config/schema.js';
import { AuthenticationService } from '../../application/services/authentication-service.js';
import { UnifiedAuthenticationService } from '../../application/services/unified-authentication-service.js';
import { AuthorizationService } from '../../application/services/authorization-service.js';
import { BranchService } from '../../application/services/branch-service.js';
import { ModuleAccessService } from '../../application/services/module-access-service.js';
import { RefreshTokenRotationService } from '../../application/services/refresh-token-rotation-service.js';
import { PlatformRefreshTokenRotationService } from '../../application/services/platform-refresh-token-rotation-service.js';
import { UserRegistrationService } from '../../application/services/user-registration-service.js';
import { AccountSecurityService } from '../../application/services/account-security-service.js';
import { MfaService } from '../../application/services/mfa-service.js';
import { CustomerService } from '../../application/services/customer-service.js';
import { QuotationService } from '../../application/services/quotation-service.js';
import { OrderService } from '../../application/services/order-service.js';
import { DeliveryService } from '../../application/services/delivery-service.js';
import { InvoiceService } from '../../application/services/invoice-service.js';
import { SalesReturnService } from '../../application/services/sales-return-service.js';
import { CreditNoteService } from '../../application/services/credit-note-service.js';
import { PricingService } from '../../application/services/pricing-service.js';
import { DiscountService } from '../../application/services/discount-service.js';
import { SalesReportingService } from '../../application/services/sales-reporting-service.js';
import { ItemMasterService } from '../../application/services/item-master-service.js';
import { InventoryService } from '../../application/services/inventory-service.js';
import { ManufacturingMachineService } from '../../application/services/manufacturing-machine-service.js';
import { ManufacturingExecutionService } from '../../application/services/manufacturing-execution-service.js';
import { HrService } from '../../application/services/hr-service.js';
import { ProcurementService } from '../../application/services/procurement-service.js';
import { TaxService } from '../../application/services/tax-service.js';
import { SecurityAdministrationService } from '../../application/services/security-administration-service.js';
import { AuditQueryService } from '../../application/services/audit-query-service.js';
import { TenantAdministrationService } from '../../application/services/tenant-administration-service.js';
import { TenantBootstrapService } from '../../application/services/tenant-bootstrap-service.js';
import { IdentityProvisioningService } from '../../application/services/identity-provisioning-service.js';
import { PlatformAuthorizationService } from '../../application/services/platform-authorization-service.js';
import { PostgresTaxRepository } from '../../infrastructure/database/repositories/postgres-tax-repository.js';
import { PostgresFinanceRepository } from '../../infrastructure/database/repositories/postgres-finance-repository.js';
import { PostgresSalesReportingRepository } from '../../infrastructure/database/repositories/postgres-sales-reporting-repository.js';
import { createDatabasePool } from '../../infrastructure/database/connection.js';
import { PostgresQueryPerformanceMonitor } from '../../infrastructure/database/query-performance-monitor.js';
import { IdentityAwarePostgresPlatformRepository } from '../../infrastructure/database/repositories/identity-aware-postgres-platform-repository.js';
import { PostgresPlatformAuthorizationRepository } from '../../infrastructure/database/repositories/postgres-platform-authorization-repository.js';
import { PostgresAccountSecurityRepository } from '../../infrastructure/database/repositories/postgres-account-security-repository.js';
import { PostgresMfaRepository } from '../../infrastructure/database/repositories/postgres-mfa-repository.js';
import { PostgresCustomerRepository } from '../../infrastructure/database/repositories/postgres-customer-repository.js';
import { PostgresQuotationRepository } from '../../infrastructure/database/repositories/postgres-quotation-repository.js';
import { PostgresOrderRepository } from '../../infrastructure/database/repositories/postgres-order-repository.js';
import { PostgresDeliveryRepository } from '../../infrastructure/database/repositories/postgres-delivery-repository.js';
import { PostgresInvoiceRepository } from '../../infrastructure/database/repositories/postgres-invoice-repository.js';
import { PostgresSalesReturnRepository } from '../../infrastructure/database/repositories/postgres-sales-return-repository.js';
import { PostgresCreditNoteRepository } from '../../infrastructure/database/repositories/postgres-credit-note-repository.js';
import { PostgresPricingRepository } from '../../infrastructure/database/repositories/postgres-pricing-repository.js';
import { PostgresDiscountRepository } from '../../infrastructure/database/repositories/postgres-discount-repository.js';
import { PostgresItemMasterRepository } from '../../infrastructure/database/repositories/postgres-item-master-repository.js';
import { PostgresInventoryRepository } from '../../infrastructure/database/repositories/postgres-inventory-repository.js';
import { PostgresManufacturingMachineRepository } from '../../infrastructure/database/repositories/postgres-manufacturing-machine-repository.js';
import { PostgresManufacturingExecutionRepository } from '../../infrastructure/database/repositories/postgres-manufacturing-execution-repository.js';
import { PostgresProcurementRepository } from '../../infrastructure/database/repositories/postgres-procurement-repository.js';
import { PostgresNotificationService } from '../../infrastructure/database/repositories/postgres-operational-services.js';
import { PostgresSchedulerService } from '../../infrastructure/database/repositories/postgres-operational-services.js';
import { PostgresWorkflowRepository } from '../../infrastructure/database/repositories/postgres-workflow-repository.js';
import { WorkflowService } from '../../application/services/workflow-service.js';
import workflowRoutes from './routes/workflow.js';
import manufacturingMachineRoutes from './routes/manufacturing-machines.js';
import manufacturingExecutionRoutes from './routes/manufacturing-execution.js';
import hrRoutes from './routes/hr.js';
import { AccountSecurityNotificationAdapter } from '../../application/adapters/account-security-notifications.js';
import { buildErrorHandler } from '../../infrastructure/http/error-handler.js';
import { applyCorrelationIdHooks } from '../../infrastructure/http/correlation-id.js';
import { BcryptPasswordHasher } from '../../infrastructure/security/bcrypt-password-hasher.js';
import { AesGcmSecretProtector } from '../../infrastructure/security/aes-secret-protector.js';
import { Rfc6238TotpProvider } from '../../infrastructure/security/totp.js';
import { JwtTokenService } from '../../infrastructure/security/jwt-token-service.js';
import { UnitOfWork } from '../../infrastructure/database/unit-of-work.js';
import { createLogger } from '../../infrastructure/logging/logger.js';
import { PostgresAuditLogger } from '../../infrastructure/audit/postgres-audit-logger.js';
import { PostgresAuditRepository } from '../../infrastructure/database/repositories/postgres-audit-repository.js';
import healthRoutes from './routes/health.js';
import authRoutes from './routes/auth.js';
import accountSecurityRoutes from './routes/account-security.js';
import mfaRoutes from './routes/mfa.js';
import branchRoutes from './routes/branch.js';
import jwksRoutes from './routes/jwks.js';
import customerRoutes from './routes/customer.js';
import quotationRoutes from './routes/quotation.js';
import orderRoutes from './routes/order.js';
import deliveryRoutes from './routes/delivery.js';
import invoiceRoutes from './routes/invoice.js';
import salesReturnRoutes from './routes/sales-return.js';
import creditNoteRoutes from './routes/credit-note.js';
import pricingRoutes from './routes/pricing.js';
import discountRoutes from './routes/discount.js';
import salesReportingRoutes from './routes/sales-reporting.js';
import itemMasterRoutes from './routes/item-master.js';
import inventoryRoutes from './routes/inventory.js';
import procurementRoutes from './routes/procurement.js';
import taxRoutes from './routes/tax.js';
import rbacRoutes from './routes/rbac.js';
import securityAdministrationRoutes from './routes/security-administration.js';
import tenantAdministrationRoutes from './routes/tenant-administration.js';
import platformTenantRoutes from './routes/platform-tenants.js';
import platformAdministrationRoutes from './routes/platform-administration.js';
import { paginateListResponse } from './pagination.js';
import { requestObject } from './request-input.js';
import { schemaForRoute, setupSwagger } from './swagger.js';
import { recordSecurityEvent } from './security-audit.js';

const rotatedRefreshResponseSchema = {
  type: 'object',
  required: ['success', 'accessToken', 'refreshToken', 'expiresAt', 'tokenType', 'user'],
  properties: {
    success: { type: 'boolean', const: true },
    accessToken: { type: 'string' },
    refreshToken: { type: 'string' },
    expiresAt: { type: 'string', format: 'date-time' },
    tokenType: { type: 'string', const: 'bearer' },
    contextType: { type: 'string', enum: ['tenant', 'platform'] },
    user: {
      type: 'object',
      required: ['id', 'tenantId', 'defaultBranchId', 'username', 'email', 'status'],
      properties: {
        id: { type: 'string', format: 'uuid' },
        tenantId: { type: ['string', 'null'], format: 'uuid' },
        defaultBranchId: { type: ['string', 'null'], format: 'uuid' },
        username: { type: 'string' },
        email: { type: 'string', format: 'email' },
        status: { type: 'string' },
      },
    },
  },
} as const;

function resolveApiVersion(apiPrefix: string): string {
  const match = apiPrefix.match(/\/(v\d+)\/?$/i);
  return match?.[1]?.toLowerCase() ?? 'v1';
}

export async function createApplication(
  config: AppConfig,
  providedPool?: Pool,
  providedPlatformPool?: Pool,
): Promise<FastifyInstance> {
  const app = Fastify({
    logger: createLogger(config),
    requestIdHeader: 'x-request-id',
    requestIdLogLabel: 'requestId',
    ignoreTrailingSlash: true,
    bodyLimit: 1024 * 1024,
    ajv: { customOptions: { allErrors: true, coerceTypes: true, removeAdditional: false } },
  });
  const apiVersion = resolveApiVersion(config.API_PREFIX);

  app.addHook('onRoute', (routeOptions) => {
    routeOptions.schema = {
      ...routeOptions.schema,
      ...schemaForRoute(routeOptions.method as string, routeOptions.url),
    };
    if (String(routeOptions.method).includes('POST') && routeOptions.url.replace(/\/$/, '').endsWith('/auth/refresh')) {
      const existingResponse = (routeOptions.schema?.response ?? {}) as Record<string | number, unknown>;
      routeOptions.schema = {
        ...routeOptions.schema,
        response: { ...existingResponse, 200: rotatedRefreshResponseSchema },
      };
    }
  });

  app.addHook('onSend', async (request, reply, payload) => {
    reply.header('x-api-version', apiVersion);
    if (request.url.startsWith(config.API_PREFIX)) {
      reply.header('x-api-version-policy', 'path');
    }

    if (request.method !== 'GET' || request.url.includes('/rbac/roles') || request.url.includes('/rbac/permissions'))
      return payload;
    if (typeof payload !== 'string' && !Buffer.isBuffer(payload)) return payload;
    const raw = Buffer.isBuffer(payload) ? payload.toString('utf8') : payload;
    if (!raw.trim().startsWith('{')) return payload;
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    return JSON.stringify(paginateListResponse(request.url, parsed, request.query));
  });

  applyCorrelationIdHooks(app);
  const pool = providedPool ?? createDatabasePool(config);
  // Platform authorization must use the dedicated platform executor connection.
  // The runtime application role is intentionally not the platform authorization boundary.
  const platformAuthorizationPool = providedPlatformPool ?? pool;
  const queryPerformanceMonitor = new PostgresQueryPerformanceMonitor(pool);
  const auditLogger = new PostgresAuditLogger(pool, {
    tenantContextKey: config.TENANT_CONTEXT_KEY,
    allowedMetadataKeys: [
      'reason',
      'identifierType',
      'failureCount',
      'retryAfterSeconds',
      'sessionId',
      'provider',
      'tokenPurpose',
      'operation',
      'fieldCategories',
      'employeeId',
      'payrollRunId',
      'periodId',
      'releaseVersion',
      'documentVersion',
      'originalDocumentVersion',
      'replacementDocumentVersion',
      'fromStatus',
      'toStatus',
      'changedFields',
      'policyVersion',
      'authorizationContext',
      'separationOfDutiesEnabled',
      'permissionKeys',
      'permissionCount',
      'roleId',
      'userId',
      'branchId',
    ],
  });
  const repository = new IdentityAwarePostgresPlatformRepository(
    pool,
    config.TENANT_CONTEXT_KEY,
    platformAuthorizationPool,
  );
  const platformAuthorizationService = new PlatformAuthorizationService(
    new PostgresPlatformAuthorizationRepository(platformAuthorizationPool),
  );
  const passwordHasher = new BcryptPasswordHasher();
  const jwtTokenService = new JwtTokenService(config);
  const authService = new AuthenticationService(repository, passwordHasher, jwtTokenService, {
    maxFailedAttempts: config.AUTH_MAX_FAILED_ATTEMPTS,
    lockoutMinutes: config.AUTH_LOCKOUT_MINUTES,
  });
  const unifiedAuthenticationService = new UnifiedAuthenticationService(
    repository,
    passwordHasher,
    jwtTokenService,
    authService,
    {
      maxFailedAttempts: config.AUTH_MAX_FAILED_ATTEMPTS,
      lockoutMinutes: config.AUTH_LOCKOUT_MINUTES,
    },
  );
  const authorizationService = new AuthorizationService(repository as any);
  const branchService = new BranchService(repository as any);
  const moduleAccessService = new ModuleAccessService(pool, config.TENANT_CONTEXT_KEY, platformAuthorizationPool);
  const transactionRunner = new UnitOfWork(pool);
  const customerService = new CustomerService(
    new PostgresCustomerRepository(pool, config.TENANT_CONTEXT_KEY),
    authorizationService,
    moduleAccessService,
    auditLogger,
    transactionRunner,
  );
  const salesReportingService = new SalesReportingService(
    new PostgresSalesReportingRepository(pool, config.TENANT_CONTEXT_KEY),
    authorizationService,
    moduleAccessService,
  );
  const pricingService = new PricingService(
    new PostgresPricingRepository(pool, config.TENANT_CONTEXT_KEY) as any,
    authorizationService,
    moduleAccessService,
    auditLogger,
  );
  const discountService = new DiscountService(
    new PostgresDiscountRepository(pool, config.TENANT_CONTEXT_KEY) as any,
    authorizationService,
    moduleAccessService,
    auditLogger,
  );
  const quotationWorkflowRef: { current?: any } = {};
  const quotationService = new QuotationService(
    new PostgresQuotationRepository(pool, config.TENANT_CONTEXT_KEY) as any,
    authorizationService,
    moduleAccessService,
    auditLogger,
    transactionRunner,
    pricingService,
    discountService,
    quotationWorkflowRef,
  );
  const inventoryService = new InventoryService(
    new PostgresInventoryRepository(pool, config.TENANT_CONTEXT_KEY) as any,
    authorizationService,
    moduleAccessService,
    auditLogger,
    transactionRunner,
  );
  const manufacturingMachineService = new ManufacturingMachineService(
    new PostgresManufacturingMachineRepository(pool, config.TENANT_CONTEXT_KEY),
    authorizationService,
    moduleAccessService,
    auditLogger,
    transactionRunner,
  );
  const workflowServiceRef: { current?: WorkflowService } = {};
  const procurementServiceRef: { current?: ProcurementService } = {};
  const procurementService = new ProcurementService(
    new PostgresProcurementRepository(pool, config.TENANT_CONTEXT_KEY),
    authorizationService,
    moduleAccessService,
    auditLogger,
    transactionRunner,
    {
      receiveStock: (context, request) => inventoryService.receive(context, request),
      listReservationsBySource: (context, sourceType, sourceId) =>
        inventoryService.listReservationsBySource(context, sourceType, sourceId),
      fulfillReservationsBySource: (context, sourceType, sourceId, operationKey) =>
        inventoryService.fulfillReservationsBySource(context, sourceType, sourceId, operationKey),
      reserveStock: (context, request) => inventoryService.reserve(context, request),
      releaseReservation: (context, reservationId, idempotencyKey) =>
        inventoryService.release(context, reservationId, idempotencyKey),
      fulfillReservation: (context, reservationId, idempotencyKey) =>
        inventoryService.fulfill(context, reservationId, idempotencyKey),
      returnStock: (context, request) => inventoryService.returnStock(context, request),
    },
    {
      onDocumentSubmitted: (...args) => workflowServiceRef.current!.onDocumentSubmitted(...args),
      onPurchaseOrderSubmitted: (...args) => workflowServiceRef.current!.onPurchaseOrderSubmitted(...args),
      transitionPurchaseOrder: (context, purchaseOrderId, status, expectedVersion): Promise<unknown> =>
        procurementServiceRef.current!.transitionPurchaseOrder(context, {
          id: purchaseOrderId,
          status,
          expectedVersion,
        }),
    },
  );
  procurementServiceRef.current = procurementService;
  const orderWorkflowRef: { current?: any } = {};
  const orderService = new OrderService(
    new PostgresOrderRepository(pool, config.TENANT_CONTEXT_KEY) as any,
    authorizationService,
    moduleAccessService,
    auditLogger,
    transactionRunner,
    {
      reserveStock: (context, request) => inventoryService.reserve(context, request),
      releaseReservation: (context, reservationId, idempotencyKey) =>
        inventoryService.release(context, reservationId, idempotencyKey),
      fulfillReservation: (context, reservationId, idempotencyKey) =>
        inventoryService.fulfill(context, reservationId, idempotencyKey),
      returnStock: (context, request) => inventoryService.returnStock(context, request),
      listReservationsBySource: (context, sourceType, sourceId) =>
        inventoryService.listReservationsBySource(context, sourceType, sourceId),
      fulfillReservationsBySource: (context, sourceType, sourceId, operationKey) =>
        inventoryService.fulfillReservationsBySource(context, sourceType, sourceId, operationKey),
    },
    orderWorkflowRef,
  );
  const deliveryService = new DeliveryService(
    new PostgresDeliveryRepository(pool, config.TENANT_CONTEXT_KEY) as any,
    authorizationService,
    moduleAccessService,
    auditLogger,
    transactionRunner,
    {
      listReservationsBySource: (context, sourceType, sourceId) =>
        inventoryService.listReservationsBySource(context, sourceType, sourceId),
      fulfillReservationsBySource: (context, sourceType, sourceId, operationKey) =>
        inventoryService.fulfillReservationsBySource(context, sourceType, sourceId, operationKey),
      reserveStock: (context, request) => inventoryService.reserve(context, request),
      releaseReservation: (context, reservationId, idempotencyKey) =>
        inventoryService.release(context, reservationId, idempotencyKey),
      fulfillReservation: (context, reservationId, idempotencyKey) =>
        inventoryService.fulfill(context, reservationId, idempotencyKey),
      returnStock: (context, request) => inventoryService.returnStock(context, request),
    },
  );
  const taxService = new TaxService(
    new PostgresTaxRepository(pool, config.TENANT_CONTEXT_KEY) as any,
    authorizationService,
    moduleAccessService,
    auditLogger,
  );
  const financePosting = new PostgresFinanceRepository(pool, config.TENANT_CONTEXT_KEY);
  const invoiceWorkflowRef: { current?: any } = {};
  const invoiceService = new InvoiceService(
    new PostgresInvoiceRepository(pool, config.TENANT_CONTEXT_KEY) as any,
    authorizationService,
    moduleAccessService,
    auditLogger,
    transactionRunner,
    {
      calculate: async (context, _documentType, _documentId, taxableAmount = 0, asOf) => {
        const result = await taxService.calculate(
          { tenantId: context.tenantId, userId: context.actorUserId },
          { amount: taxableAmount, asOf: asOf ?? new Date().toISOString().slice(0, 10) },
        );
        return {
          status: 'CALCULATED',
          reference: result.ruleId,
          rate: result.rate,
          taxableAmount,
          taxAmount: result.taxAmount,
        };
      },
    },
    {
      submitSalesDocument: async (context, documentType, documentId, amount = 0) =>
        financePosting.postSalesDocument(
          {
            tenantId: context.tenantId,
            branchId: context.branchId,
            financialYearId: context.financialYearId,
            userId: context.actorUserId,
          },
          documentType,
          documentId,
          amount,
          context.idempotencyKey,
        ),
    },
    invoiceWorkflowRef,
    {
      getCreditDays: (context, customerId) =>
        customerService.getCreditDaysForSalesInvoice(
          { tenantId: context.tenantId, userId: context.actorUserId },
          customerId,
        ),
    },
  );
  const salesReturnWorkflowRef: { current?: any } = {};
  const salesReturnService = new SalesReturnService(
    new PostgresSalesReturnRepository(pool, config.TENANT_CONTEXT_KEY) as any,
    authorizationService,
    moduleAccessService,
    auditLogger,
    transactionRunner,
    {
      reserveStock: (context, request) => inventoryService.reserve(context, request),
      releaseReservation: (context, reservationId, idempotencyKey) =>
        inventoryService.release(context, reservationId, idempotencyKey),
      fulfillReservation: (context, reservationId, idempotencyKey) =>
        inventoryService.fulfill(context, reservationId, idempotencyKey),
      returnStock: (context, request) => inventoryService.returnStock(context, request),
      listReservationsBySource: (context, sourceType, sourceId) =>
        inventoryService.listReservationsBySource(context, sourceType, sourceId),
      fulfillReservationsBySource: (context, sourceType, sourceId, operationKey) =>
        inventoryService.fulfillReservationsBySource(context, sourceType, sourceId, operationKey),
    },
    salesReturnWorkflowRef,
  );
  const creditNoteWorkflowRef: { current?: any } = {};
  const creditNoteService = new CreditNoteService(
    new PostgresCreditNoteRepository(pool, config.TENANT_CONTEXT_KEY) as any,
    authorizationService,
    moduleAccessService,
    auditLogger,
    transactionRunner,
    {
      submitSalesDocument: async (context, documentType, documentId, amount = 0) =>
        financePosting.postSalesDocument(
          {
            tenantId: context.tenantId,
            branchId: context.branchId,
            financialYearId: context.financialYearId,
            userId: context.actorUserId,
          },
          documentType,
          documentId,
          amount,
          context.idempotencyKey,
        ),
    },
    creditNoteWorkflowRef,
  );
  const itemMasterService = new ItemMasterService(
    new PostgresItemMasterRepository(pool, config.TENANT_CONTEXT_KEY) as any,
    authorizationService,
    moduleAccessService,
    auditLogger,
    transactionRunner,
  );
  const refreshTokenRotationService = new RefreshTokenRotationService(pool, config.TENANT_CONTEXT_KEY, jwtTokenService);
  const platformRefreshTokenRotationService = new PlatformRefreshTokenRotationService(
    platformAuthorizationPool,
    jwtTokenService,
  );
  const registrationService = new UserRegistrationService(
    repository,
    passwordHasher,
    {
      minLength: config.AUTH_PASSWORD_MIN_LENGTH,
      requireUppercase: config.AUTH_PASSWORD_REQUIRE_UPPERCASE,
      requireLowercase: config.AUTH_PASSWORD_REQUIRE_LOWERCASE,
      requireNumber: config.AUTH_PASSWORD_REQUIRE_NUMBER,
      requireSymbol: config.AUTH_PASSWORD_REQUIRE_SYMBOL,
    },
    transactionRunner,
  );
  const securityAdministrationService = new SecurityAdministrationService(repository, pool, config.TENANT_CONTEXT_KEY);
  const auditQueryService = new AuditQueryService(
    new PostgresAuditRepository(pool, config.TENANT_CONTEXT_KEY),
    authorizationService,
    moduleAccessService,
  );
  const tenantAdministrationService = new TenantAdministrationService(pool, config.TENANT_CONTEXT_KEY, repository);
  const identityProvisioningService = new IdentityProvisioningService(pool, config.TENANT_CONTEXT_KEY, passwordHasher);
  // TenantBootstrapService coordinates a platform transaction and a separate RLS-scoped tenant transaction.
  // Do not wrap it in the tenant UnitOfWork; that would expose activation before tenant data commits.
  const tenantBootstrapService = new TenantBootstrapService(repository, passwordHasher);

  const accountSecurityRepository = new PostgresAccountSecurityRepository(pool, config.TENANT_CONTEXT_KEY);
  const notificationService = new PostgresNotificationService(pool, config.TENANT_CONTEXT_KEY);
  const schedulerService = new PostgresSchedulerService(pool, config.TENANT_CONTEXT_KEY);
  const workflowService = new WorkflowService(
    new PostgresWorkflowRepository(pool, config.TENANT_CONTEXT_KEY),
    auditLogger,
    transactionRunner,
    {
      transitionPurchaseOrder: (context, input) => procurementService.transitionPurchaseOrder(context, input),
      transitionPurchaseOrderFromWorkflow: (context, input) =>
        procurementService.transitionPurchaseOrderFromWorkflow(context, input),
    },
    moduleAccessService,
    notificationService,
    schedulerService,
  );
  const hrService = new HrService(
    pool,
    config.TENANT_CONTEXT_KEY,
    authorizationService,
    moduleAccessService,
    transactionRunner,
    auditLogger,
    workflowService,
  );
  for (const documentType of [
    'HR_LEAVE_REQUEST',
    'HR_RECRUITMENT_REQUISITION',
    'HR_JOB_OPENING',
    'HR_PAYROLL_RUN',
    'HR_ATTENDANCE_CORRECTION',
    'HR_EMPLOYEE_REQUEST',
    'HR_PAYROLL_REIMBURSEMENT',
    'HR_PAYROLL_LOAN',
    'HR_PAYSLIP_RELEASE',
  ]) {
    workflowService.registerDocumentHandler(documentType, (context, documentId, status, expectedVersion) =>
      hrService.applyWorkflowDecision(context, documentType, documentId, status, expectedVersion),
    );
  }
  salesReturnWorkflowRef.current = workflowService;
  quotationWorkflowRef.current = workflowService;
  orderWorkflowRef.current = workflowService;
  workflowService.registerDocumentHandler('SALES_RETURN', (context, documentId, status, expectedVersion) =>
    salesReturnService.applyWorkflowDecision(context as any, documentId, status, expectedVersion),
  );
  workflowService.registerDocumentHandler('SALES_QUOTATION', (context, documentId, status, expectedVersion) =>
    quotationService.applyWorkflowDecision(context as any, documentId, status, expectedVersion),
  );
  workflowService.registerDocumentHandler('SALES_ORDER', (context, documentId, status, expectedVersion) =>
    orderService.applyWorkflowDecision(context as any, documentId, status, expectedVersion),
  );
  invoiceWorkflowRef.current = workflowService;
  workflowService.registerDocumentHandler('SALES_INVOICE', (context, documentId, status, expectedVersion) =>
    invoiceService.applyWorkflowDecision(context as any, documentId, status, expectedVersion),
  );
  creditNoteWorkflowRef.current = workflowService;
  workflowService.registerDocumentHandler('SALES_CREDIT_NOTE', (context, documentId, status, expectedVersion) =>
    creditNoteService.applyWorkflowDecision(context as any, documentId, status, expectedVersion),
  );
  const manufacturingExecutionService = new ManufacturingExecutionService(
    new PostgresManufacturingExecutionRepository(pool, config.TENANT_CONTEXT_KEY),
    authorizationService,
    moduleAccessService,
    auditLogger,
    transactionRunner,
  );
  workflowServiceRef.current = workflowService;
  const accountSecurityService = new AccountSecurityService(
    accountSecurityRepository,
    passwordHasher,
    new AccountSecurityNotificationAdapter(notificationService),
  );
  const mfaRepository = new PostgresMfaRepository(pool, config.TENANT_CONTEXT_KEY);
  const mfaService = new MfaService(
    mfaRepository,
    new Rfc6238TotpProvider(),
    new AesGcmSecretProtector(config.MFA_ENCRYPTION_KEY),
    { issuer: config.APP_NAME },
  );

  app.decorate('appConfig', config);
  app.decorate('dbPool', pool);
  app.decorate('platformDbPool', platformAuthorizationPool);
  app.decorate('authService', authService);
  app.decorate('unifiedAuthenticationService', unifiedAuthenticationService);
  app.decorate('authorizationService', authorizationService);
  app.decorate('branchService', branchService);
  app.decorate('moduleAccessService', moduleAccessService);
  app.decorate('registrationService', registrationService);
  app.decorate('jwtTokenService', jwtTokenService);
  app.decorate('platformRefreshTokenRotationService', platformRefreshTokenRotationService);
  app.decorate('accountSecurityService', accountSecurityService);
  app.decorate('mfaService', mfaService);
  app.decorate('auditLogger', auditLogger);
  app.decorate('securityAdministrationService', securityAdministrationService);
  app.decorate('auditQueryService', auditQueryService);
  app.decorate('tenantAdministrationService', tenantAdministrationService);
  app.decorate('identityProvisioningService', identityProvisioningService);
  app.decorate('tenantBootstrapService', tenantBootstrapService);
  app.decorate('platformAuthorizationService', platformAuthorizationService);
  app.decorate('customerService', customerService);
  app.decorate('quotationService', quotationService);
  app.decorate('orderService', orderService);
  app.decorate('deliveryService', deliveryService);
  app.decorate('invoiceService', invoiceService);
  app.decorate('salesReturnService', salesReturnService);
  app.decorate('creditNoteService', creditNoteService);
  app.decorate('pricingService', pricingService);
  app.decorate('discountService', discountService);
  app.decorate('salesReportingService', salesReportingService);
  app.decorate('itemMasterService', itemMasterService);
  app.decorate('inventoryService', inventoryService);
  app.decorate('manufacturingMachineService', manufacturingMachineService);
  app.decorate('manufacturingExecutionService', manufacturingExecutionService);
  app.decorate('hrService', hrService);
  app.decorate('procurementService', procurementService);
  app.decorate('workflowService', workflowService);
  app.decorate('taxService', taxService);

  app.addHook('onReady', async () => {
    const snapshot = await queryPerformanceMonitor.snapshot({ minimumMeanExecMs: 100, limit: 25 });
    app.log.info(
      {
        queryPerformance: {
          available: snapshot.available,
          unavailableReason: snapshot.unavailableReason,
          slowStatementCount: snapshot.samples.length,
          maxMeanExecMs: snapshot.samples.reduce((max, sample) => Math.max(max, sample.meanExecMs), 0),
        },
      },
      'Query performance monitor initialized',
    );
  });

  app.addHook('preHandler', async (request, reply) => {
    if (request.method !== 'POST' || !request.routeOptions.url?.replace(/\/$/, '').endsWith('/auth/refresh')) return;
    const body = requestObject(request.body);
    const refreshToken = body.refreshToken;
    if (typeof refreshToken !== 'string' || refreshToken.length === 0) return;

    // Platform refresh has its own session validation path in /auth/refresh.
    // The rotation service below is tenant-only and must not intercept it.
    const refreshClaims = jwtTokenService.verifyRefreshToken(refreshToken);
    if (refreshClaims.contextType === 'platform') return;

    let rotated;
    try {
      rotated = await refreshTokenRotationService.rotate(refreshToken);
    } catch (error) {
      if (error instanceof Error && error.message.includes('reuse detected')) {
        const claims = jwtTokenService.verifyRefreshToken(refreshToken);
        if (claims.tenantId)
          await recordSecurityEvent(request, {
            tenantId: claims.tenantId,
            actorUserId: undefined,
            action: 'auth.refresh.replay',
            resourceType: 'session',
            resourceId: claims.sessionId,
            outcome: 'failure',
            metadata: { reason: 'refresh_token_reuse', sessionId: claims.sessionId },
          });
      }
      throw error;
    }
    await recordSecurityEvent(request, {
      tenantId: rotated.tenantId,
      actorUserId: rotated.userId,
      action: 'auth.session.refresh',
      resourceType: 'session',
      resourceId: rotated.sessionId,
      outcome: 'success',
      metadata: { sessionId: rotated.sessionId },
    });
    return reply.code(200).send({
      success: true,
      accessToken: rotated.accessToken,
      refreshToken: rotated.refreshToken,
      expiresAt: rotated.accessTokenExpiresAt,
      tokenType: 'bearer',
      user: {
        id: rotated.user.id,
        tenantId: rotated.user.tenantId,
        defaultBranchId: rotated.user.defaultBranchId ?? null,
        username: rotated.user.username,
        email: rotated.user.email,
        status: rotated.user.status,
      },
    });
  });

  await app.register(cors, {
    origin: (origin, callback) => callback(null, isCorsOriginAllowed(config, origin)),
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'x-tenant-id'],
    exposedHeaders: ['x-api-version', 'x-api-version-policy', 'x-request-id'],
    credentials: true,
    optionsSuccessStatus: 204,
  });
  await app.register(rateLimit, {
    global: false,
    keyGenerator: (request) => request.ip,
    errorResponseBuilder: (_request, context) =>
      Object.assign(new Error(`Too many requests. Try again in ${Math.ceil(context.ttl / 1000)} seconds.`), {
        code: 'RATE_LIMIT_EXCEEDED',
        statusCode: context.statusCode,
      }),
  });
  await setupSwagger(app);
  app.setErrorHandler(buildErrorHandler(config));
  await app.register(jwksRoutes);
  await app.register(healthRoutes, { prefix: config.API_PREFIX });
  await app.register(authRoutes, { prefix: config.API_PREFIX });
  await app.register(accountSecurityRoutes, { prefix: config.API_PREFIX });
  await app.register(mfaRoutes, { prefix: config.API_PREFIX });
  await app.register(rbacRoutes, { prefix: config.API_PREFIX });
  await app.register(securityAdministrationRoutes, { prefix: config.API_PREFIX });
  await app.register(tenantAdministrationRoutes, { prefix: config.API_PREFIX });
  await app.register(platformTenantRoutes, { prefix: config.API_PREFIX });
  await app.register(platformAdministrationRoutes, { prefix: config.API_PREFIX });
  await app.register(branchRoutes, { prefix: config.API_PREFIX });
  await app.register(customerRoutes, { prefix: config.API_PREFIX });
  await app.register(quotationRoutes, { prefix: config.API_PREFIX });
  await app.register(orderRoutes, { prefix: config.API_PREFIX });
  await app.register(deliveryRoutes, { prefix: config.API_PREFIX });
  await app.register(invoiceRoutes, { prefix: config.API_PREFIX });
  await app.register(salesReturnRoutes, { prefix: config.API_PREFIX });
  await app.register(creditNoteRoutes, { prefix: config.API_PREFIX });
  await app.register(pricingRoutes, { prefix: config.API_PREFIX });
  await app.register(discountRoutes, { prefix: config.API_PREFIX });
  await app.register(salesReportingRoutes, { prefix: config.API_PREFIX });
  await app.register(itemMasterRoutes, { prefix: config.API_PREFIX });
  await app.register(inventoryRoutes, { prefix: config.API_PREFIX });
  await app.register(manufacturingMachineRoutes, { prefix: config.API_PREFIX });
  await app.register(manufacturingExecutionRoutes, { prefix: config.API_PREFIX });
  await app.register(hrRoutes, { prefix: config.API_PREFIX });
  await app.register(procurementRoutes, { prefix: config.API_PREFIX });
  await app.register(workflowRoutes, { prefix: config.API_PREFIX });
  await app.register(taxRoutes, { prefix: config.API_PREFIX });
  return app;
}
