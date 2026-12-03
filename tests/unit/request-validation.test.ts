import Fastify from 'fastify';
import { describe, expect, it } from 'vitest';

import { schemaForRoute } from '../../src/presentation/http/swagger.js';

async function validationApp(method: 'POST' | 'PATCH' | 'PUT' | 'DELETE', url: string) {
  const app = Fastify({ logger: false });
  let handlerCalled = false;
  app.route({
    method,
    url,
    schema: { ...schemaForRoute(method, url) },
    handler: async () => {
      handlerCalled = true;
      return { success: true };
    },
  });
  await app.ready();
  return { app, wasHandlerCalled: () => handlerCalled };
}

describe('route request validation', () => {
  it.each([['/rbac/roles', {}]] as const)(
    'rejects invalid create body for %s before the handler',
    async (url, payload) => {
      const { app, wasHandlerCalled } = await validationApp('POST', url);
      try {
        const response = await app.inject({
          method: 'POST',
          url,
          headers: { 'content-type': 'application/json' },
          payload: JSON.stringify(payload),
        });
        expect(response.statusCode).toBe(400);
        expect(wasHandlerCalled()).toBe(false);
      } finally {
        await app.close();
      }
    },
  );

  it.each([['/rbac/roles/invalid']] as const)(
    'rejects malformed identifiers for %s before the handler',
    async (url) => {
      const routeUrl = url.replace(/\/[^/]+$/, '/:id');
      const { app, wasHandlerCalled } = await validationApp('PATCH', routeUrl);
      try {
        const response = await app.inject({
          method: 'PATCH',
          url,
          headers: { 'content-type': 'application/json' },
          payload: '{}',
        });
        expect(response.statusCode).toBe(400);
        expect(wasHandlerCalled()).toBe(false);
      } finally {
        await app.close();
      }
    },
  );

  it('rejects invalid permission assignment bodies', async () => {
    const url = '/rbac/roles/00000000-0000-0000-0000-000000000001/permissions';
    const { app, wasHandlerCalled } = await validationApp('POST', url);
    try {
      const response = await app.inject({
        method: 'POST',
        url,
        headers: { 'content-type': 'application/json' },
        payload: JSON.stringify({ permissionKeys: [] }),
      });
      expect(response.statusCode).toBe(400);
      expect(wasHandlerCalled()).toBe(false);
    } finally {
      await app.close();
    }
  });

  it('accepts a numeric payslip document version and rejects non-numeric versions', async () => {
    const routeUrl = '/hr/payslips/:id/versions/:documentVersion/release';
    const valid = await validationApp('POST', routeUrl);
    try {
      const response = await valid.app.inject({
        method: 'POST',
        url: '/hr/payslips/550e8400-e29b-41d4-a716-446655440000/versions/2/release',
      });
      expect(response.statusCode).toBe(200);
      expect(valid.wasHandlerCalled()).toBe(true);
    } finally {
      await valid.app.close();
    }

    const invalid = await validationApp('POST', routeUrl);
    try {
      const response = await invalid.app.inject({
        method: 'POST',
        url: '/hr/payslips/550e8400-e29b-41d4-a716-446655440000/versions/current/release',
      });
      expect(response.statusCode).toBe(400);
      expect(invalid.wasHandlerCalled()).toBe(false);
    } finally {
      await invalid.app.close();
    }
  });
});
