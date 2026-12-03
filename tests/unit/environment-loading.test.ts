import { describe, expect, it } from 'vitest';

import { loadLocalEnvironment } from '../../src/config/environment.js';

describe('local environment loading', () => {
  it('uses the integration-only file and preserves process-provided values', () => {
    const env = {
      NODE_ENV: 'test',
      CI: 'false',
      DATABASE_URL: 'process-value',
    } as NodeJS.ProcessEnv;
    const calls: Array<{ path: string; override: false; processEnv: Record<string, string> }> = [];
    const config = (options: {
      path: string;
      override: false;
      processEnv: Record<string, string>;
    }): { error?: Error } => {
      calls.push(options);
      if (!options.processEnv.DATABASE_URL) options.processEnv.DATABASE_URL = 'file-value';
      return {};
    };

    const loaded = loadLocalEnvironment('integration', {
      env,
      cwd: 'C:\\repo',
      exists: (filePath) => filePath.endsWith('.env.integration.local'),
      config,
    });

    expect(loaded).toBe('.env.integration.local');
    expect(env.DATABASE_URL).toBe('process-value');
    expect(calls[0]?.override).toBe(false);
    expect(calls[0]?.processEnv.DATABASE_URL).toBe('process-value');
    expect(calls[0]?.path).toMatch(/\.env\.integration\.local$/);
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

  it('keeps integration configuration separate from development files', () => {
    const env = { NODE_ENV: 'test' } as NodeJS.ProcessEnv;
    const requestedPaths: string[] = [];
    const loaded = loadLocalEnvironment('integration', {
      env,
      cwd: 'C:\\repo',
      exists: (filePath: string) => {
        requestedPaths.push(filePath);
        return filePath.endsWith('.env.integration.local');
      },
      config: () => ({}),
    });

    expect(loaded).toBe('.env.integration.local');
    expect(requestedPaths.every((filePath) => !filePath.endsWith('.env.local'))).toBe(true);
  });

  it('loads other local settings when only the provisioning URL is inherited', () => {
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

  it('keeps the integration file isolated when development commands request development settings', () => {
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
    expect(requestedPaths.every((filePath) => !filePath.endsWith('.env.integration.local'))).toBe(true);
  });
});
