import { readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

const repositoryRoot = process.cwd();
const postgresConfigurations = [
  'docker-compose.yml',
  'docker-compose.integration.yml',
  '.github/workflows/backend-ci.yml',
  '.github/workflows/backend-release.yml',
  '.github/workflows/dependency-security-refresh.yml',
];

describe('PostgreSQL project baseline', () => {
  it('uses PostgreSQL 18 consistently in local Compose and PostgreSQL CI services', () => {
    for (const file of postgresConfigurations) {
      const contents = readFileSync(path.join(repositoryRoot, file), 'utf8');
      expect(contents, file).toMatch(/image:\s*postgres:18\b/);
      expect(contents, file).not.toMatch(/image:\s*postgres:17\b/);
    }

    const adr = readFileSync(
      path.join(repositoryRoot, 'docs/10-adr/0013-centralized-tls-managed-postgresql.md'),
      'utf8',
    );
    expect(adr).toContain('PostgreSQL 18');
    expect(adr).not.toMatch(/Local development uses PostgreSQL 17/);
  });
});
