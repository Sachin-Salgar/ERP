import assert from 'node:assert/strict';
import test from 'node:test';

import { validateApiBaseUrl } from './validate-api-base-url.mjs';

test('rejects missing API_BASE_URL', () => {
  assert.match(validateApiBaseUrl('', 'production'), /must be configured/);
});

test('rejects HTTP origins in Vercel Production and Preview', () => {
  for (const environment of ['production', 'preview']) {
    assert.match(
      validateApiBaseUrl('http://erp-api.salgar.in', environment),
      /must use HTTPS/,
    );
  }
});

test('accepts HTTPS origins in Vercel Production and Preview', () => {
  for (const environment of ['production', 'preview']) {
    assert.equal(
      validateApiBaseUrl('https://erp-api.salgar.in', environment),
      null,
    );
  }
});

test('accepts HTTPS origins for independent deployments', () => {
  for (const environment of ['production', 'preview']) {
    assert.equal(
      validateApiBaseUrl('https://erp.customer.example', environment),
      null,
    );
  }
});

test('rejects invalid URLs and non-origin components', () => {
  for (const value of [
    'not a URL',
    'ftp://erp-api.salgar.in',
    'https://user:password@erp-api.salgar.in',
    'https://erp-api.salgar.in/api/v1',
    'https://erp-api.salgar.in?version=1',
    'https://erp-api.salgar.in#fragment',
  ]) {
    assert.notEqual(validateApiBaseUrl(value, 'production'), null, value);
  }
});
