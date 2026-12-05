import { describe, expect, it } from 'vitest';

import {
  isCorsOriginAllowed,
  parseAppConfig,
  resolveMigrationDatabaseUrl,
  resolvePlatformDatabaseUrl,
  resolveDatabaseSslMode,
  resolveDatabaseUrl,
} from '../../src/config/schema.js';

describe('parseAppConfig', () => {
  it('loads valid development defaults', () => {
    const config = parseAppConfig({
      NODE_ENV: 'development',
      APP_NAME: 'new-erp-final',
      HOST: '0.0.0.0',
      PORT: '3000',
      DATABASE_URL: 'postgresql://postgres:password@localhost:5432/newerp',
      JWT_SECRET: 'development-jwt-secret-change-me',
    });

    expect(config.PORT).toBe(3000);
    expect(config.NODE_ENV).toBe('development');
    expect(config.isDevelopment).toBe(true);
    expect(config.API_PREFIX).toBe('/api/v1');
    expect(config.DATABASE_SSL_MODE).toBe('require');
  });

  it('requires an explicit supported database SSL mode', () => {
    expect(resolveDatabaseSslMode({ DATABASE_SSL_MODE: 'disable' })).toBe('disable');
    expect(resolveDatabaseSslMode({ DATABASE_SSL_MODE: 'require' })).toBe('require');
    expect(() => resolveDatabaseSslMode({ DATABASE_SSL_MODE: 'plaintext' })).toThrow('Invalid DATABASE_SSL_MODE');
  });

  it('normalizes escaped newlines in an environment-provided database CA', () => {
    const config = parseAppConfig({
      NODE_ENV: 'test',
      DATABASE_URL: 'postgresql://db.example/app',
      DATABASE_SSL_CA: 'BEGIN\\nEND',
    });

    expect(config.DATABASE_SSL_CA).toBe('BEGIN\nEND');
  });

  it('requires DATABASE_URL from the configured local environment', () => {
    expect(() =>
      parseAppConfig({
        NODE_ENV: 'development',
        APP_NAME: 'new-erp-final',
        HOST: '0.0.0.0',
        PORT: '3000',
        JWT_SECRET: 'development-jwt-secret-change-me',
      }),
    ).toThrow('DATABASE_URL is not configured. Set it in .env.local or the process environment.');
  });

  it('requires TEST_DATABASE_URL for integration tests and never falls back to another database', () => {
    expect(() =>
      resolveDatabaseUrl(
        {
          NODE_ENV: 'test',
          DATABASE_URL: 'postgresql://postgres:development-secret@127.0.0.1:5432/newerp',
        },
        { forTest: true },
      ),
    ).toThrow('TEST_DATABASE_URL is required for integration tests. Set it in .env.local');
  });

  it('requires an explicit migration URL and never falls back to DATABASE_URL', () => {
    expect(() =>
      resolveMigrationDatabaseUrl({
        DATABASE_URL: 'postgresql://erp_app:runtime-secret@127.0.0.1:5432/newerp',
      }),
    ).toThrow('DB_MIGRATION_DATABASE_URL is required');

    expect(
      resolveMigrationDatabaseUrl({
        DATABASE_URL: 'postgresql://erp_app:runtime-secret@127.0.0.1:5432/newerp',
        DB_MIGRATION_DATABASE_URL: 'postgresql://erp:migration-secret@127.0.0.1:5432/newerp',
      }),
    ).toBe('postgresql://erp:migration-secret@127.0.0.1:5432/newerp');
  });

  it('allows ephemeral localhost origins in development', () => {
    const config = parseAppConfig({
      NODE_ENV: 'development',
      APP_NAME: 'new-erp-final',
      HOST: '0.0.0.0',
      PORT: '3000',
      DATABASE_URL: 'postgresql://postgres:password@localhost:5432/newerp',
      JWT_SECRET: 'development-jwt-secret-change-me',
    });

    expect(isCorsOriginAllowed(config, 'http://localhost:50990')).toBe(true);
    expect(isCorsOriginAllowed(config, 'http://127.0.0.1:49152')).toBe(true);
    expect(isCorsOriginAllowed(config, 'https://localhost:50990')).toBe(false);
    expect(isCorsOriginAllowed(config, 'https://evil.example')).toBe(false);
  });

  it('keeps production origins restricted to the explicit allowlist', () => {
    const config = parseAppConfig({
      NODE_ENV: 'production',
      APP_NAME: 'new-erp-final',
      HOST: '0.0.0.0',
      PORT: '3000',
      DATABASE_URL: 'postgresql://postgres:password@localhost:5432/newerp',
      PLATFORM_DATABASE_URL: 'postgresql://erp_platform_executor:password@localhost:5432/newerp',
      JWT_SECRET: 'a'.repeat(32),
      MFA_ENCRYPTION_KEY: 'b'.repeat(32),
      CORS_ALLOWED_ORIGINS: 'https://erp.example.com,https://admin.example.com',
    });

    expect(isCorsOriginAllowed(config, 'https://erp.example.com')).toBe(true);
    expect(isCorsOriginAllowed(config, 'http://localhost:50990')).toBe(false);
    expect(isCorsOriginAllowed(config, 'https://evil.example')).toBe(false);
  });

  it('rejects production configuration without a dedicated platform database URL', () => {
    expect(() =>
      parseAppConfig({
        NODE_ENV: 'production',
        APP_NAME: 'new-erp-final',
        HOST: '0.0.0.0',
        PORT: '3000',
        DATABASE_URL: 'postgresql://postgres:password@localhost:5432/newerp',
        JWT_SECRET: 'a'.repeat(32),
        MFA_ENCRYPTION_KEY: 'b'.repeat(32),
      }),
    ).toThrow('PLATFORM_DATABASE_URL must be configured for platform administration.');
  });

  it('requires a separate platform executor URL for development runtime configuration', () => {
    expect(() =>
      resolvePlatformDatabaseUrl(
        {
          NODE_ENV: 'development',
          DATABASE_URL: 'postgresql://erp_app:runtime-secret@127.0.0.1:5432/newerp',
        },
        { required: true },
      ),
    ).toThrow('PLATFORM_DATABASE_URL must be configured for platform administration.');
  });

  it('rejects production configuration when JWT secret is not configured', () => {
    expect(() =>
      parseAppConfig({
        NODE_ENV: 'production',
        APP_NAME: 'new-erp-final',
        HOST: '0.0.0.0',
        PORT: '3000',
        DATABASE_URL: 'postgresql://postgres:password@localhost:5432/newerp',
        PLATFORM_DATABASE_URL: 'postgresql://erp_platform_executor:password@localhost:5432/newerp',
        JWT_SECRET: 'development-jwt-secret-change-me',
      }),
    ).toThrow('JWT_SECRET must be configured for production HS256 compatibility deployments.');
  });
});
