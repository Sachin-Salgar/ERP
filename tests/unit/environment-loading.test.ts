import { describe, expect, it } from 'vitest';

import { loadLocalEnvironment } from '../../src/config/environment.js';

describe('local environment loading', () => {
  it('loads .env.local for integration without replacing inherited development values', () => {
    const env = {
      NODE_ENV: 'test',
      CI: 'false',
      DATABASE_URL: 'process-development-url',
      DB_MIGRATION_DATABASE_URL: 'process-migration-url',
    } as NodeJS.ProcessEnv;
    const calls: Array<{ path: string; override: false; processEnv: Record<string, string> }> = [];
    const config = (options: {
      path: string;
      override: false;
      processEnv: Record<string, string>;
    }): { error?: Error } => {
      calls.push(options);
      options.processEnv.DATABASE_URL ??= 'file-development-url';
      options.processEnv.DB_MIGRATION_DATABASE_URL ??= 'file-migration-url';
      options.processEnv.TEST_DATABASE_URL ??= 'file-integration-url';
      return {};
    };

    const loaded = loadLocalEnvironment('integration', {
      env,
      cwd: 'C:\\repo',
      exists: (filePath) => filePath.endsWith('.env.local'),
      config,
    });

    expect(loaded).toBe('.env.local');
    expect(env.DATABASE_URL).toBe('process-development-url');
    expect(env.DB_MIGRATION_DATABASE_URL).toBe('process-migration-url');
    expect(env.TEST_DATABASE_URL).toBe('file-integration-url');
    expect(calls[0]?.override).toBe(false);
    expect(calls[0]?.processEnv.DATABASE_URL).toBe('process-development-url');
    expect(calls[0]?.path).toMatch(/\.env\.local$/);
  });

  it('does not load any local environment file in CI', () => {
    const configCalls: unknown[] = [];
    const env = { CI: 'true', NODE_ENV: 'test' } as NodeJS.ProcessEnv;

    const loaded = loadLocalEnvironment('integration', {
      env,
      exists: () => true,
      config: (options) => {
        configCalls.push(options);
        return {};
      },
    });

    expect(loaded).toBeUndefined();
    expect(configCalls).toEqual([]);
  });

  it('does not fall back to another environment file when .env.local is absent for integration', () => {
    const env = { NODE_ENV: 'test' } as NodeJS.ProcessEnv;
    const requestedPaths: string[] = [];
    const loaded = loadLocalEnvironment('integration', {
      env,
      cwd: 'C:\\repo',
      exists: (filePath: string) => {
        requestedPaths.push(filePath);
        return false;
      },
      config: () => ({}),
    });

    expect(loaded).toBeUndefined();
    expect(requestedPaths).toHaveLength(1);
    expect(requestedPaths[0]).toMatch(/\.env\.local$/);
  });

  it('does not load local environment files in production', () => {
    const configCalls: unknown[] = [];
    const env = { CI: 'false', NODE_ENV: 'production' } as NodeJS.ProcessEnv;

    const loaded = loadLocalEnvironment('integration', {
      env,
      exists: () => true,
      config: (options) => {
        configCalls.push(options);
        return {};
      },
    });

    expect(loaded).toBeUndefined();
    expect(configCalls).toEqual([]);
  });

  it('loads .env.local for development and preserves inherited process values', () => {
    const env = {
      DB_PROVISIONING_DATABASE_URL: 'process-provisioning-url',
      NODE_ENV: 'development',
      CI: 'false',
    } as NodeJS.ProcessEnv;
    const config = (options: {
      path: string;
      override: false;
      processEnv: Record<string, string>;
    }): { error?: Error } => {
      options.processEnv.DB_PROVISIONING_DATABASE_URL ??= 'file-provisioning-url';
      options.processEnv.PLATFORM_ADMIN_USERNAME = 'file-admin';
      return {};
    };

    const loaded = loadLocalEnvironment('development', {
      env,
      cwd: 'C:\\repo',
      exists: (filePath) => filePath.endsWith('.env.local'),
      config,
    });

    expect(loaded).toBe('.env.local');
    expect(env.DB_PROVISIONING_DATABASE_URL).toBe('process-provisioning-url');
    expect(env.PLATFORM_ADMIN_USERNAME).toBe('file-admin');
  });

  it('loads .env.local for development even when NODE_ENV is test', () => {
    const env = { NODE_ENV: 'test' } as NodeJS.ProcessEnv;
    const requestedPaths: string[] = [];
    const loaded = loadLocalEnvironment('development', {
      env,
      cwd: 'C:\\repo',
      exists: (filePath) => {
        requestedPaths.push(filePath);
        return filePath.endsWith('.env.local');
      },
      config: () => ({}),
    });

    expect(loaded).toBe('.env.local');
    expect(requestedPaths.every((filePath) => filePath.endsWith('.env.local'))).toBe(true);
  });
});
