import console from 'node:console';
import { resolve } from 'node:path';
import process from 'node:process';
import { fileURLToPath, URL } from 'node:url';

const httpsRequiredEnvironments = new Set(['production', 'preview']);

export function validateApiBaseUrl(value, vercelEnvironment = '') {
  if (typeof value !== 'string' || value.length === 0) {
    return 'ERROR: API_BASE_URL must be configured as a Vercel Environment Variable.';
  }

  let url;
  try {
    url = new URL(value);
  } catch {
    return 'ERROR: API_BASE_URL must be a valid HTTP(S) origin.';
  }

  const valid =
    value === value.trim() &&
    ['http:', 'https:'].includes(url.protocol) &&
    url.hostname.length > 0 &&
    !url.username &&
    !url.password &&
    url.pathname === '/' &&
    !url.search &&
    !url.hash;
  if (!valid) {
    return 'ERROR: API_BASE_URL must be an HTTP(S) origin without credentials, path, query, or fragment.';
  }

  if (
    httpsRequiredEnvironments.has(vercelEnvironment) &&
    url.protocol !== 'https:'
  ) {
    return 'ERROR: Vercel Production and Preview API_BASE_URL values must use HTTPS.';
  }

  return null;
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const error = validateApiBaseUrl(
    process.argv[2] ?? '',
    process.argv[3] ?? process.env.VERCEL_ENV ?? '',
  );
  if (error) {
    console.error(error);
    process.exitCode = 1;
  }
}
