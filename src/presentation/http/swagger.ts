import { z } from 'zod';
import { FastifyInstance } from 'fastify';
import fastifySwagger from '@fastify/swagger';
import fastifySwaggerUi from '@fastify/swagger-ui';
export function toJsonSchema(schema: z.ZodType) {
  return z.toJSONSchema(schema, {
    target: 'openapi-3.0',
    reused: 'inline',
    unrepresentable: 'any',
  });
}

function toFastifyJsonSchema(schema: z.ZodType) {
  return z.toJSONSchema(schema, {
    target: 'draft-7',
    reused: 'inline',
    unrepresentable: 'any',
  });
}

const idParams = (names: string[]) =>
  z.object(
    Object.fromEntries(
      names.map((name) => [
        name,
        name === 'code' || name === 'resource'
          ? z.string().min(1)
          : name === 'documentVersion'
            ? z.string().regex(/^\d+$/)
            : z.string().uuid(),
      ]),
    ),
  );

export function schemaForRoute(method: string, url: string) {
  const normalizedUrl = url.replace(/^\/(?:api\/v\d+\/)?/, '/');
  const params = [...normalizedUrl.matchAll(/:([A-Za-z0-9_]+)/g)].map((match) => match[1]);
  const schema: { params?: object; body?: object; querystring?: object; response?: Record<number, object> } = {};
  if (params.length > 0) schema.params = toFastifyJsonSchema(idParams(params));

  if (method === 'POST' && normalizedUrl === '/auth/register')
    schema.body = toFastifyJsonSchema(authSchemas.registerRequest);
  else if (method === 'POST' && normalizedUrl === '/auth/login')
    schema.body = toFastifyJsonSchema(authSchemas.loginRequest);
  else if (method === 'POST' && normalizedUrl === '/auth/refresh')
    schema.body = toFastifyJsonSchema(authSchemas.refreshRequest);
  else if (method === 'POST' && normalizedUrl.endsWith('/branches'))
    schema.body = toFastifyJsonSchema(enterpriseSchemas.createBranchRequest);
  else if (method === 'PATCH' && normalizedUrl === '/branches/:id')
    schema.body = toFastifyJsonSchema(enterpriseSchemas.createBranchRequest.partial());
  else if (method === 'POST' && normalizedUrl === '/rbac/roles')
    schema.body = toFastifyJsonSchema(rbacSchemas.createRoleRequest);
  else if (method === 'PATCH' && normalizedUrl === '/rbac/roles/:roleId')
    schema.body = toFastifyJsonSchema(rbacSchemas.updateRoleRequest);
  else if (method === 'POST' && normalizedUrl.endsWith('/permissions'))
    schema.body = toFastifyJsonSchema(rbacSchemas.assignPermissionsRequest);
  else if (method === 'PUT' && normalizedUrl.endsWith('/permissions'))
    schema.body = toFastifyJsonSchema(rbacSchemas.assignPermissionsRequest);
  else if (method === 'POST' && normalizedUrl.endsWith('/roles'))
    schema.body = toFastifyJsonSchema(rbacSchemas.assignRoleRequest);
  else if (method === 'DELETE' && normalizedUrl.endsWith('/permissions'))
    schema.body = toFastifyJsonSchema(rbacSchemas.assignPermissionsRequest);
  else if (method === 'PATCH' && normalizedUrl === '/users/:id')
    schema.body = toFastifyJsonSchema(
      z.object({
        username: z.string().min(1).optional(),
        email: z.string().email().optional(),
        defaultBranchId: z.string().nullable().optional(),
        status: z.enum(['active', 'inactive', 'locked', 'pending_verification']).optional(),
      }),
    );
  else if (method === 'POST' && normalizedUrl === '/customers')
    schema.body = toFastifyJsonSchema(customerSchemas.createRequest);
  else if (method === 'PATCH' && normalizedUrl === '/customers/:id')
    schema.body = toFastifyJsonSchema(customerSchemas.updateRequest);
  else if (method === 'POST' && normalizedUrl === '/sales/quotations')
    schema.body = toFastifyJsonSchema(salesQuotationSchemas.createRequest);
  else if (method === 'PATCH' && normalizedUrl === '/sales/quotations/:id')
    schema.body = toFastifyJsonSchema(salesQuotationSchemas.updateRequest);
  else if (method === 'POST' && normalizedUrl === '/sales/orders')
    schema.body = toFastifyJsonSchema(z.object({ quotationId: z.string().uuid(), warehouseId: z.string().uuid() }));
  else if (method === 'PATCH' && normalizedUrl === '/sales/orders/:id')
    schema.body = toFastifyJsonSchema(
      z.object({ notes: z.string().nullable().optional(), expectedVersion: z.number().int().positive() }),
    );
  else if (method === 'POST' && normalizedUrl.match(/^\/sales\/orders\/:id\/(confirm|cancel|close)$/))
    schema.body = toFastifyJsonSchema(z.object({ expectedVersion: z.number().int().positive() }));
  else if (normalizedUrl.startsWith('/purchase/')) {
    schema.querystring = toFastifyJsonSchema(
      z.object({
        page: z.coerce.number().int().positive().optional(),
        page_size: z.coerce.number().int().positive().max(100).optional(),
        order: z.enum(['asc', 'desc']).optional(),
        sort: z.string().trim().min(1).optional(),
        search: z.string().trim().optional(),
      }),
    );
    const line = z.object({
      itemId: z.string().uuid(),
      description: z.string().trim().min(1).max(500),
      quantity: z.number().finite().positive(),
      unitPrice: z.number().finite().nonnegative().optional(),
      unitOfMeasure: z.string().trim().min(1).max(50),
    });
    const receiptLine = z.object({ itemId: z.string().uuid(), quantity: z.number().finite().positive() });
    const expectedVersion = z.object({ expectedVersion: z.number().int().positive() });
    const workflow = expectedVersion.extend({ status: z.enum(['SUBMITTED', 'APPROVED', 'REJECTED', 'CANCELLED']) });
    if (method === 'POST' && normalizedUrl === '/purchase/suppliers')
      schema.body = toFastifyJsonSchema(
        z.object({
          name: z.string().trim().min(1).max(255),
          code: z.string().trim().max(50).optional(),
          email: z.string().email().max(255).optional(),
        }),
      );
    else if (method === 'PATCH' && normalizedUrl === '/purchase/suppliers/:id')
      schema.body = toFastifyJsonSchema(
        z.object({
          name: z.string().trim().min(1).max(255),
          email: z.string().email().max(255).optional(),
          expectedVersion: z.number().int().positive(),
        }),
      );
    else if (method === 'DELETE' && normalizedUrl === '/purchase/suppliers/:id')
      schema.body = toFastifyJsonSchema(expectedVersion);
    else if (method === 'POST' && normalizedUrl === '/purchase/requisitions')
      schema.body = toFastifyJsonSchema(
        z.object({
          requiredDate: z.string().min(1),
          justification: z.string().trim().max(500).optional(),
          lines: z.array(line).min(1),
        }),
      );
    else if (method === 'PATCH' && normalizedUrl === '/purchase/requisitions/:id')
      schema.body = toFastifyJsonSchema(
        z.object({
          requiredDate: z.string().min(1),
          justification: z.string().trim().max(500).optional(),
          expectedVersion: z.number().int().positive(),
        }),
      );
    else if (
      method === 'POST' &&
      normalizedUrl.match(/^\/purchase\/requisitions\/:id\/(submit|approve|reject|cancel)$/)
    )
      schema.body = toFastifyJsonSchema(expectedVersion);
    else if (method === 'POST' && normalizedUrl === '/purchase/requisitions/:id/workflow')
      schema.body = toFastifyJsonSchema(workflow);
    else if (method === 'POST' && normalizedUrl === '/purchase/purchase-orders')
      schema.body = toFastifyJsonSchema(
        z.object({
          supplierId: z.string().uuid(),
          requisitionId: z.string().uuid().optional(),
          orderDate: z.string().min(1),
          lines: z.array(line).min(1),
        }),
      );
    else if (method === 'PATCH' && normalizedUrl === '/purchase/purchase-orders/:id')
      schema.body = toFastifyJsonSchema(
        z.object({ orderDate: z.string().min(1), expectedVersion: z.number().int().positive() }),
      );
    else if (
      method === 'POST' &&
      normalizedUrl.match(/^\/purchase\/purchase-orders\/:id\/(submit|approve|reject|cancel)$/)
    )
      schema.body = toFastifyJsonSchema(expectedVersion);
    else if (method === 'POST' && normalizedUrl === '/purchase/purchase-orders/:id/workflow')
      schema.body = toFastifyJsonSchema(workflow);
    else if (method === 'POST' && normalizedUrl === '/purchase/receipts')
      schema.body = toFastifyJsonSchema(
        z.object({
          purchaseOrderId: z.string().uuid(),
          warehouseId: z.string().uuid(),
          receiptDate: z.string().min(1),
          lines: z.array(receiptLine).min(1),
          operationKey: z.string().trim().min(1).max(128),
        }),
      );
    else if (method === 'PATCH' && normalizedUrl === '/purchase/receipts/:id')
      schema.body = toFastifyJsonSchema(
        z.object({
          warehouseId: z.string().uuid(),
          receiptDate: z.string().min(1),
          lines: z.array(receiptLine).min(1),
          expectedVersion: z.number().int().positive(),
        }),
      );
    else if (method === 'POST' && normalizedUrl.match(/^\/purchase\/receipts\/:id\/(complete|cancel)$/))
      schema.body = toFastifyJsonSchema(expectedVersion);
    else if (method === 'POST' && normalizedUrl === '/purchase/receipts/:id/workflow')
      schema.body = toFastifyJsonSchema(expectedVersion.extend({ status: z.literal('CANCELLED') }));
    const resource = normalizedUrl.startsWith('/purchase/suppliers')
      ? 'supplier'
      : normalizedUrl.startsWith('/purchase/requisitions')
        ? 'requisition'
        : normalizedUrl.startsWith('/purchase/purchase-orders')
          ? 'purchaseOrder'
          : normalizedUrl.startsWith('/purchase/receipts')
            ? 'receipt'
            : undefined;
    const listResource =
      resource === 'supplier'
        ? 'suppliers'
        : resource === 'requisition'
          ? 'requisitions'
          : resource === 'purchaseOrder'
            ? 'purchaseOrders'
            : resource === 'receipt'
              ? 'receipts'
              : undefined;
    const isList = method === 'GET' && !normalizedUrl.match(/\/:id$/);
    const responseProperties: Record<string, object> = { success: { const: true } };
    if (resource && isList && listResource) {
      responseProperties[listResource] = { type: 'array', items: { type: 'object', additionalProperties: true } };
      responseProperties.metadata = {
        type: 'object',
        required: ['page', 'page_size', 'total', 'total_pages'],
        properties: {
          page: { type: 'integer', minimum: 1 },
          page_size: { type: 'integer', minimum: 1, maximum: 100 },
          total: { type: 'integer', minimum: 0 },
          total_pages: { type: 'integer', minimum: 0 },
        },
        additionalProperties: false,
      };
    } else if (resource) {
      responseProperties[resource] = { type: 'object', additionalProperties: true };
    }
    schema.response = {
      200: {
        type: 'object',
        required: ['success', ...(resource ? (isList ? [listResource!] : [resource]) : [])],
        properties: responseProperties,
        additionalProperties: false,
      },
      201: {
        type: 'object',
        required: ['success', ...(resource ? [resource] : [])],
        properties: responseProperties,
        additionalProperties: false,
      },
    };
  }
  return schema;
}

export const securityScheme = {
  bearerAuth: {
    type: 'http' as const,
    scheme: 'bearer',
    bearerFormat: 'JWT',
  },
};

export const errorResponseSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    requestId: z.string(),
    timestamp: z.string(),
    details: z.unknown().optional(),
  }),
});

export const paginationQuerySchema = z.object({
  page: z.coerce.number().int().positive().default(1).describe('Page number (1-based)'),
  limit: z.coerce.number().int().positive().max(100).default(20).describe('Items per page (max 100)'),
  cursor: z.string().optional().describe('Opaque cursor for keyset pagination'),
});

export const paginationMetaSchema = z.object({
  page: z.number().int().positive(),
  limit: z.number().int().positive(),
  total: z.number().int().nonnegative().optional(),
  nextCursor: z.string().optional(),
});

export const paginatedResponseSchema = <T extends z.ZodTypeAny>(dataSchema: T) =>
  z.object({
    data: z.array(dataSchema),
    meta: paginationMetaSchema,
  });

export const authSchemas = {
  loginRequest: z.object({
    identifier: z.string().min(1).describe('Username or email'),
    password: z.string().min(1).describe('Password'),
  }),
  loginResponse: z.object({
    success: z.boolean().describe('Always true'),
    user: z.object({
      id: z.string().uuid(),
      tenantId: z.string().uuid(),
      defaultBranchId: z.string().uuid().nullable(),
      username: z.string(),
      email: z.string().email(),
      status: z.string(),
    }),
    session: z.object({
      id: z.string().uuid(),
      tenantId: z.string().uuid(),
      userId: z.string().uuid(),
      branchId: z.string().uuid().nullable(),
      isActive: z.boolean(),
      expiresAt: z.string().datetime(),
      loginAt: z.string().datetime(),
    }),
    accessToken: z.string().describe('JWT access token (1 hour expiry)'),
    refreshToken: z.string().describe('Refresh token (14 days expiry)'),
    expiresAt: z.string().datetime(),
    tokenType: z.string().describe('Always "bearer"'),
    contextType: z.enum(['tenant', 'platform']).optional(),
    tenant: z.object({ id: z.string().uuid() }),
  }),
  registerRequest: z.object({
    username: z.string().min(3).max(150),
    email: z.string().email(),
    password: z.string().min(8).max(128),
    defaultBranchId: z.string().uuid().optional(),
    roleCode: z.string().min(1).max(50).optional(),
  }),
  refreshRequest: z.object({
    refreshToken: z.string().min(1),
  }),
  refreshResponse: z.object({
    success: z.boolean().describe('Always true'),
    accessToken: z.string(),
    refreshToken: z.string(),
    expiresAt: z.string().datetime(),
    tokenType: z.string().describe('Always "bearer"'),
    user: z.object({
      id: z.string().uuid(),
      tenantId: z.string().uuid().nullable(),
      defaultBranchId: z.string().uuid().nullable(),
      username: z.string(),
      email: z.string().email(),
      status: z.string(),
    }),
  }),
  meResponse: z.object({
    success: z.boolean().describe('Always true'),
    user: z.object({
      id: z.string().uuid(),
      tenantId: z.string().uuid().nullable(),
      defaultBranchId: z.string().uuid().nullable(),
      username: z.string(),
      email: z.string().email(),
      status: z.string(),
    }),
  }),
  modulesResponse: z.object({
    success: z.boolean().describe('Always true'),
    tenantId: z.string().uuid(),
    modules: z.array(
      z.object({
        id: z.string().uuid(),
        code: z.string(),
        name: z.string(),
        moduleGroup: z.string(),
        description: z.string().nullable(),
        icon: z.string().nullable(),
        route: z.string().nullable(),
        isCore: z.boolean(),
        sortOrder: z.number(),
        enabled: z.boolean(),
      }),
    ),
  }),
  moduleToggleResponse: z.object({
    success: z.boolean().describe('Always true'),
    enabled: z.boolean(),
    module: z
      .object({
        id: z.string().uuid(),
        code: z.string(),
        name: z.string(),
        moduleGroup: z.string(),
        description: z.string().nullable(),
        icon: z.string().nullable(),
        route: z.string().nullable(),
        isCore: z.boolean(),
        sortOrder: z.number(),
        enabled: z.boolean(),
      })
      .optional(),
    moduleCode: z.string().optional(),
  }),
  logoutResponse: z.object({
    success: z.boolean().describe('Always true'),
    message: z.string(),
  }),
  bootstrapResponse: z.object({
    success: z.boolean().describe('Always true'),
    deployment: z.object({
      apiVersion: z.string(),
      environment: z.string(),
    }),
    login: z.object({ enabled: z.boolean() }),
    capabilities: z.object({
      apiVersion: z.string(),
      tenantSelection: z.boolean(),
      platformAdministration: z.boolean(),
      branchAccess: z.boolean(),
    }),
  }),
};

export const healthSchemas = {
  healthResponse: z.object({
    status: z.string().describe('Always "ok"'),
    timestamp: z.string().datetime(),
    uptime: z.number().describe('Process uptime in seconds'),
    memory: z.object({
      rss: z.number(),
      heapUsed: z.number(),
      heapTotal: z.number(),
      external: z.number(),
    }),
    database: z.object({
      connected: z.boolean(),
      latencyMs: z.number().optional(),
      pool: z
        .object({
          total: z.number(),
          idle: z.number(),
          waiting: z.number(),
        })
        .optional(),
    }),
    migrations: z
      .object({
        applied: z.array(z.string()),
        pending: z.array(z.string()),
      })
      .optional(),
  }),
};

export const rbacSchemas = {
  role: z.object({
    id: z.string().uuid(),
    tenantId: z.string().uuid(),
    code: z.string(),
    name: z.string(),
    description: z.string().nullable(),
    isSystem: z.boolean(),
    sortOrder: z.number(),
    createdAt: z.string().datetime().nullable(),
    updatedAt: z.string().datetime().nullable(),
  }),
  createRoleRequest: z.object({
    code: z.string().min(1).max(50),
    name: z.string().min(1).max(100),
    description: z.string().nullable().optional(),
    isSystem: z.boolean().optional(),
    sortOrder: z.number().int().optional(),
  }),
  updateRoleRequest: z.object({
    code: z.string().min(1).max(50).optional(),
    name: z.string().min(1).max(100).optional(),
    description: z.string().nullable().optional(),
    isSystem: z.boolean().optional(),
    sortOrder: z.number().int().optional(),
  }),
  permission: z.object({
    id: z.string().uuid(),
    moduleCode: z.string(),
    resource: z.string(),
    action: z.string(),
    scope: z.enum(['own', 'branch', 'tenant', 'global']),
    permissionKey: z.string(),
    displayName: z.string(),
    description: z.string().nullable(),
    isSystem: z.boolean(),
  }),
  assignPermissionsRequest: z.object({
    permissionKeys: z.array(z.string().min(1)).min(1),
  }),
  rolePermissionsResponse: z.object({
    success: z.boolean().describe('Always true'),
    permissions: z.array(
      z.object({
        id: z.string().uuid(),
        moduleCode: z.string(),
        resource: z.string(),
        action: z.string(),
        scope: z.enum(['own', 'branch', 'tenant', 'global']),
        permissionKey: z.string(),
        displayName: z.string(),
        description: z.string().nullable(),
        isSystem: z.boolean(),
      }),
    ),
  }),
  userRolesResponse: z.object({
    success: z.boolean().describe('Always true'),
    roles: z.array(
      z.object({
        id: z.string().uuid(),
        tenantId: z.string().uuid(),
        code: z.string(),
        name: z.string(),
        description: z.string().nullable(),
        isSystem: z.boolean(),
        sortOrder: z.number(),
        createdAt: z.string().datetime().nullable(),
        updatedAt: z.string().datetime().nullable(),
      }),
    ),
  }),
  userEffectivePermissionsResponse: z.object({
    success: z.boolean().describe('Always true'),
    permissions: z.array(
      z.object({
        id: z.string().uuid(),
        moduleCode: z.string(),
        resource: z.string(),
        action: z.string(),
        scope: z.enum(['own', 'branch', 'tenant', 'global']),
        permissionKey: z.string(),
        displayName: z.string(),
        description: z.string().nullable(),
        isSystem: z.boolean(),
      }),
    ),
  }),
  assignRoleRequest: z.object({
    roleId: z.string().uuid(),
  }),
};

export const enterpriseSchemas = {
  branch: z.object({
    id: z.string().uuid(),
    tenantId: z.string().uuid(),
    code: z.string(),
    name: z.string(),
    status: z.enum(['active', 'inactive', 'archived']),
    isHeadOffice: z.boolean(),
    isDefault: z.boolean(),
    addressLine1: z.string().nullable(),
    addressLine2: z.string().nullable(),
    city: z.string().nullable(),
    district: z.string().nullable(),
    state: z.string().nullable(),
    country: z.string().nullable(),
    postalCode: z.string().nullable(),
    timezone: z.string(),
    remarks: z.string().nullable(),
    createdAt: z.string().datetime().nullable(),
    updatedAt: z.string().datetime().nullable(),
  }),
  createBranchRequest: z.object({
    code: z.string().min(1).max(50).optional(),
    name: z.string().min(1).max(255),
    status: z.enum(['active', 'inactive', 'archived']).optional(),
    isHeadOffice: z.boolean().optional(),
    isDefault: z.boolean().optional(),
    addressLine1: z.string().nullable().optional(),
    addressLine2: z.string().nullable().optional(),
    city: z.string().max(100).nullable().optional(),
    district: z.string().max(100).nullable().optional(),
    state: z.string().max(100).nullable().optional(),
    country: z.string().max(100).nullable().optional(),
    postalCode: z.string().max(20).nullable().optional(),
    timezone: z.string().optional(),
    remarks: z.string().nullable().optional(),
  }),
};

const customerCreateRequest = z.object({
  name: z.string().trim().min(1).max(255),
  code: z.string().trim().max(50).optional(),
  shortName: z.string().max(100).optional(),
  customerType: z.string().max(50).optional(),
  customerCategory: z.string().max(50).optional(),
  zone: z.string().max(100).optional(),
  domesticExport: z.enum(['DOMESTIC', 'EXPORT']).optional(),
  inUse: z.boolean().optional(),
  merchantExporter: z.boolean().optional(),
  insurance: z.boolean().optional(),
  nda: z.boolean().optional(),
  startDate: z.string().date().optional(),
  expiryDate: z.string().date().optional(),
  address: z.string().optional(),
  address1: z.string().optional(),
  city: z.string().max(100).optional(),
  pincode: z.string().max(20).optional(),
  country: z.string().max(100).optional(),
  state: z.string().max(100).optional(),
  district: z.string().max(100).optional(),
  panNo: z.string().max(50).optional(),
  gstNo: z.string().max(50).optional(),
  vatNo: z.string().max(50).optional(),
  cstNo: z.string().max(50).optional(),
  serviceTaxNo: z.string().max(50).optional(),
  eccCode: z.string().max(50).optional(),
  fax: z.string().max(50).optional(),
  phone: z.string().max(50).optional(),
  mobile: z.string().max(50).optional(),
  email: z.string().email().optional(),
  interestPercent: z.number().finite().optional(),
  outstandingLimit: z.number().finite().nonnegative().optional(),
  agingLimit: z.number().finite().nonnegative().optional(),
  cashDiscountPercent: z.number().finite().nonnegative().optional(),
  supplierCode: z.string().max(50).optional(),
  contactPerson: z.string().max(255).optional(),
  designation: z.string().max(255).optional(),
  website: z.string().max(255).optional(),
  industryType: z.string().max(100).optional(),
  bankName: z.string().max(255).optional(),
  bankAddress: z.string().optional(),
  bankAddress1: z.string().optional(),
  bankAccountNo: z.string().max(100).optional(),
  discountApplicable: z.boolean().optional(),
  contacts: z
    .array(
      z.object({
        contactPerson: z.string().min(1).max(255),
        designation: z.string().max(255).optional(),
        mobile: z.string().max(50).optional(),
        email: z.string().email().optional(),
      }),
    )
    .max(4)
    .optional(),
  officeDetails: z
    .object({
      name: z.string().max(255).optional(),
      address: z.string().optional(),
      address1: z.string().optional(),
      city: z.string().max(100).optional(),
      pincode: z.string().max(20).optional(),
      state: z.string().max(100).optional(),
      faxNo: z.string().max(50).optional(),
      phone: z.string().max(50).optional(),
      email: z.string().email().optional(),
      mobile: z.string().max(50).optional(),
      contact: z.string().max(255).optional(),
      designation: z.string().max(255).optional(),
      website: z.string().max(255).optional(),
      weeklyOff: z.string().max(50).optional(),
      panNo: z.string().max(50).optional(),
      gstNo: z.string().max(50).optional(),
    })
    .nullable()
    .optional(),
  taxPaymentTerms: z
    .object({
      taxCategory: z.string().max(100).optional(),
      paymentTerms: z.string().max(255).optional(),
      creditDays: z.number().int().nonnegative().optional(),
      taxRegistrationType: z.string().max(100).optional(),
    })
    .nullable()
    .optional(),
  otherDetails: z
    .object({
      notes: z.string().optional(),
      reference: z.string().max(255).optional(),
      remarks: z.string().optional(),
    })
    .nullable()
    .optional(),
  range: z.string().max(100).optional(),
  commissionerate: z.string().max(100).optional(),
  division: z.string().max(100).optional(),
  referenceCustomer: z.string().max(255).optional(),
  documentThrough: z.string().max(255).optional(),
  dealerName: z.string().max(255).optional(),
  dealerAddress: z.string().optional(),
  dealerAddress1: z.string().optional(),
  weeklyOff: z.string().max(50).optional(),
  groupCustomer: z.string().max(255).optional(),
  distanceInKm: z.number().finite().nonnegative().optional(),
  marketingBy: z.string().max(255).optional(),
  salesmanName: z.string().max(255).optional(),
});

export const customerSchemas = {
  customer: z
    .object({
      id: z.string().uuid(),
      tenantId: z.string().uuid(),
      name: z.string().min(1).max(255),
      createdAt: z.string().datetime(),
      createdBy: z.string().uuid().nullable(),
      updatedAt: z.string().datetime().nullable(),
      updatedBy: z.string().uuid().nullable(),
      deletedAt: z.string().datetime().nullable(),
      deletedBy: z.string().uuid().nullable(),
      isDeleted: z.boolean(),
      version: z.number().int().positive(),
    })
    .passthrough(),
  createRequest: customerCreateRequest,
  updateRequest: customerCreateRequest.partial().extend({
    expectedVersion: z.number().int().positive().optional(),
  }),
};

export const salesQuotationSchemas = {
  item: z.object({
    lineNumber: z.number().int().positive().optional(),
    itemCode: z.string().trim().min(1).max(100).nullable().optional(),
    description: z.string().trim().min(1).max(500),
    quantity: z.number().positive(),
    unitPrice: z.number().nonnegative(),
    unitOfMeasure: z.string().trim().min(1).max(50),
  }),
  quotation: z.object({
    id: z.string().uuid(),
    tenantId: z.string().uuid(),
    quotationNumber: z.string(),
    customerId: z.string().uuid(),
    quotationDate: z.string().date(),
    validUntil: z.string().date(),
    status: z.enum(['DRAFT', 'SENT', 'ACCEPTED', 'REJECTED', 'EXPIRED', 'CANCELLED']),
    notes: z.string().nullable(),
    subtotal: z.number(),
    discountTotal: z.number(),
    total: z.number(),
    items: z.array(
      z.object({
        id: z.string().uuid(),
        lineNumber: z.number().int().positive(),
        description: z.string(),
        quantity: z.number(),
        unitPrice: z.number(),
        unitOfMeasure: z.string(),
      }),
    ),
  }),
  createRequest: z.object({
    customerId: z.string().uuid(),
    quotationDate: z.string().date(),
    validUntil: z.string().date(),
    notes: z.string().nullable().optional(),
    items: z
      .array(
        z.object({
          lineNumber: z.number().int().positive().optional(),
          itemId: z.string().uuid().nullable().optional(),
          itemCode: z.string().trim().min(1).max(100).nullable().optional(),
          description: z.string().trim().min(1).max(500),
          quantity: z.number().positive(),
          unitPrice: z.number().nonnegative(),
          unitOfMeasure: z.string().trim().min(1).max(50),
        }),
      )
      .min(1),
  }),
  updateRequest: z.object({
    customerId: z.string().uuid(),
    quotationDate: z.string().date(),
    validUntil: z.string().date(),
    notes: z.string().nullable().optional(),
    expectedVersion: z.number().int().positive(),
    items: z
      .array(
        z.object({
          lineNumber: z.number().int().positive().optional(),
          itemId: z.string().uuid().nullable().optional(),
          itemCode: z.string().trim().min(1).max(100).nullable().optional(),
          description: z.string().trim().min(1).max(500),
          quantity: z.number().positive(),
          unitPrice: z.number().nonnegative(),
          unitOfMeasure: z.string().trim().min(1).max(50),
        }),
      )
      .min(1),
  }),
};

export async function setupSwagger(app: FastifyInstance) {
  // @ts-expect-error - Fastify v5 types don't properly support callback-based plugins, but runtime works
  await app.register(fastifySwagger, {
    openapi: {
      info: {
        title: 'NEW ERP Final API',
        description: 'Enterprise ERP System REST API v1',
        version: '1.0.0',
        contact: {
          name: 'Architecture Team',
          email: 'architecture@example.com',
        },
        license: {
          name: 'Proprietary',
        },
      },
      servers: [{ url: 'http://localhost:3000/api/v1', description: 'Development server' }],
      components: {
        securitySchemes: securityScheme,
        schemas: {
          ErrorResponse: toJsonSchema(errorResponseSchema),
          PaginationQuery: toJsonSchema(paginationQuerySchema),
          PaginationMeta: toJsonSchema(paginationMetaSchema),
          ...Object.fromEntries(Object.entries(authSchemas).map(([k, v]) => [k, toJsonSchema(v)])),
          ...Object.fromEntries(Object.entries(healthSchemas).map(([k, v]) => [k, toJsonSchema(v)])),
          ...Object.fromEntries(Object.entries(rbacSchemas).map(([k, v]) => [k, toJsonSchema(v)])),
          ...Object.fromEntries(Object.entries(enterpriseSchemas).map(([k, v]) => [k, toJsonSchema(v)])),
          ...Object.fromEntries(Object.entries(customerSchemas).map(([k, v]) => [k, toJsonSchema(v)])),
          ...Object.fromEntries(Object.entries(salesQuotationSchemas).map(([k, v]) => [k, toJsonSchema(v)])),
        },
      },
      security: [{ bearerAuth: [] }],
      tags: [
        { name: 'Bootstrap', description: 'Deployment bootstrap information' },
        { name: 'Authentication', description: 'Authentication and session management' },
        { name: 'Health', description: 'System health and readiness checks' },
        { name: 'RBAC', description: 'Role-based access control' },
        { name: 'Branches', description: 'Tenant-scoped branch management' },
        { name: 'Customers', description: 'Customer management' },
        { name: 'Sales Quotations', description: 'Sales quotation management' },
      ],
    },
  });

  await app.register(fastifySwaggerUi, {
    routePrefix: '/docs',
    uiConfig: {
      docExpansion: 'list',
      deepLinking: true,
      displayRequestDuration: true,
      filter: true,
    },
    staticCSP: true,
    transformStaticCSP: (header: string) => header.replace("script-src 'self'", "script-src 'self' 'unsafe-inline'"),
  });

  app.log.info('Swagger UI available at /docs');
}
