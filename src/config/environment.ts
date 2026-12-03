import { existsSync } from 'node:fs';
import path from 'node:path';

import dotenv from 'dotenv';

export type LocalEnvironmentScope = 'development' | 'integration';

type EnvironmentLoaderDependencies = {
  env?: NodeJS.ProcessEnv;
  cwd?: string;
  exists?: (filePath: string) => boolean;
  config?: (options: { path: string; override: false; processEnv: Record<string, string> }) => { error?: Error };
};

export function loadLocalEnvironment(
  scope?: LocalEnvironmentScope,
  dependencies: EnvironmentLoaderDependencies = {},
): string | undefined {
  const env = dependencies.env ?? process.env;
  if (env.CI?.toLowerCase() === 'true' || env.NODE_ENV === 'production') return undefined;

  const environmentScope = scope ?? (env.NODE_ENV === 'test' ? 'integration' : 'development');
  const cwd = dependencies.cwd ?? process.cwd();
  const exists = dependencies.exists ?? existsSync;
  const localEnvironmentFile = '.env.local';
  const candidates =
    environmentScope === 'integration'
      ? [localEnvironmentFile]
      : exists(path.resolve(cwd, localEnvironmentFile))
        ? [localEnvironmentFile]
        : ['.env'];
  const file = candidates.find((candidate) => exists(path.resolve(cwd, candidate)));
  if (!file) return undefined;

  const config = dependencies.config ?? dotenv.config;
  const processEnv: Record<string, string> = {};
  for (const [key, value] of Object.entries(env)) {
    if (value !== undefined) processEnv[key] = value;
  }
  const result = config({ path: path.resolve(cwd, file), override: false, processEnv });
  if (result.error) {
    throw new Error(`Unable to load local environment file ${file}.`);
  }
  for (const [key, value] of Object.entries(processEnv)) {
    if (env[key] === undefined) env[key] = value;
  }
  return file;
}
