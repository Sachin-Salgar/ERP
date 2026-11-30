import { FastifyPluginAsync } from 'fastify';

const getPoolSnapshot = (pool?: { totalCount?: number; idleCount?: number; waitingCount?: number }) => ({
  total: pool?.totalCount ?? 0,
  idle: pool?.idleCount ?? 0,
  waiting: pool?.waitingCount ?? 0,
});

const checkPool = async (pool?: {
  query: (sql: string) => Promise<{ rows: Array<{ ok?: number }> }>;
  totalCount?: number;
  idleCount?: number;
  waitingCount?: number;
}) => {
  if (!pool) {
    return {
      connected: false,
      latencyMs: 0,
      error: 'Database pool is not configured.',
      pool: getPoolSnapshot(),
    };
  }

  const startedAt = Date.now();
  try {
    const result = await pool.query('SELECT 1 AS ok');
    return {
      connected: result.rows.length === 1 && result.rows[0]?.ok === 1,
      latencyMs: Date.now() - startedAt,
      pool: getPoolSnapshot(pool),
    };
  } catch {
    return {
      connected: false,
      latencyMs: Date.now() - startedAt,
      error: 'Database connection failed.',
      pool: getPoolSnapshot(pool),
    };
  }
};

const getHealthReport = async (fastify: Parameters<FastifyPluginAsync>[0]) => {
  const database = await checkPool(fastify.dbPool);
  const platformPool = fastify.platformDbPool ?? fastify.dbPool;
  const platformDatabase = platformPool === fastify.dbPool
    ? { ...database, shared: true }
    : await checkPool(platformPool);
  const ready = database.connected && platformDatabase.connected;

  return {
    status: ready ? 'ok' : 'degraded',
    database,
    platformDatabase,
    uptime: Math.floor(process.uptime()),
    memory: process.memoryUsage(),
  };
};

const healthRoutes: FastifyPluginAsync = async (fastify) => {
  fastify.get('/health', async (_request, reply) => {
    const report = await getHealthReport(fastify);
    reply.code(report.status === 'ok' ? 200 : 503);

    return {
      status: report.status,
      service: 'new-erp-final',
      timestamp: new Date().toISOString(),
      uptime: report.uptime,
      memory: {
        rss: report.memory.rss,
        heapUsed: report.memory.heapUsed,
        heapTotal: report.memory.heapTotal,
        external: report.memory.external,
      },
      database: report.database,
      platformDatabase: report.platformDatabase,
    };
  });

  fastify.get('/health/live', async () => ({
    status: 'alive',
    service: 'new-erp-final',
    uptime: Math.floor(process.uptime()),
    timestamp: new Date().toISOString(),
  }));

  fastify.get('/health/ready', async (_request, reply) => {
    const report = await getHealthReport(fastify);
    reply.code(report.status === 'ok' ? 200 : 503);

    return {
      status: report.status === 'ok' ? 'ready' : 'not-ready',
      service: 'new-erp-final',
      timestamp: new Date().toISOString(),
      uptime: report.uptime,
      database: report.database,
      platformDatabase: report.platformDatabase,
    };
  });

  fastify.get('/ready', async (_request, reply) => {
    const report = await getHealthReport(fastify);
    reply.code(report.status === 'ok' ? 200 : 503);

    return {
      status: report.status === 'ok' ? 'ready' : 'not-ready',
      service: 'new-erp-final',
      timestamp: new Date().toISOString(),
      uptime: report.uptime,
      database: report.database,
      platformDatabase: report.platformDatabase,
    };
  });
};

export default healthRoutes;
