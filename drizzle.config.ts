import type { Config } from 'drizzle-kit';
import { resolveMigrationDatabaseUrl } from './src/config/schema.js';

export default {
  schema: './src/infrastructure/database/schema.ts',
  out: './src/infrastructure/database/migrations',
  dialect: 'postgresql',
  dbCredentials: {
    url: resolveMigrationDatabaseUrl(),
  },
} satisfies Config;
