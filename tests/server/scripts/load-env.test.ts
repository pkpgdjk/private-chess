import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { loadLocalEnv } from '../../../scripts/load-env';

const envKeys = [
  'AUTH_SESSION_SECRET',
  'CLOUDFLARE_ACCOUNT_ID',
  'CLOUDFLARE_API_TOKEN',
];
const originalCwd = process.cwd();
const originalEnv = new Map(
  envKeys.map((key) => [key, process.env[key]] as const),
);

afterEach(() => {
  process.chdir(originalCwd);

  for (const key of envKeys) {
    const value = originalEnv.get(key);

    if (value === undefined) {
      delete process.env[key];
      continue;
    }

    process.env[key] = value;
  }
});

describe('loadLocalEnv', () => {
  it('loads .env.local values for local scripts', () => {
    const directory = mkdtempSync(join(tmpdir(), 'private-chess-env-'));

    try {
      for (const key of envKeys) {
        delete process.env[key];
      }

      writeFileSync(
        join(directory, '.env.local'),
        [
          'CLOUDFLARE_ACCOUNT_ID="account-123"',
          "CLOUDFLARE_API_TOKEN='token-456'",
          'AUTH_SESSION_SECRET=replace-with-at-least-32-characters',
        ].join('\n'),
      );
      process.chdir(directory);

      loadLocalEnv();

      expect(process.env.CLOUDFLARE_ACCOUNT_ID).toBe('account-123');
      expect(process.env.CLOUDFLARE_API_TOKEN).toBe('token-456');
      expect(process.env.AUTH_SESSION_SECRET).toBe(
        'replace-with-at-least-32-characters',
      );
    } finally {
      process.chdir(originalCwd);
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it('does not override already exported environment values', () => {
    const directory = mkdtempSync(join(tmpdir(), 'private-chess-env-'));

    try {
      process.env.AUTH_SESSION_SECRET = 'exported-secret-at-least-32-chars';
      writeFileSync(
        join(directory, '.env.local'),
        'AUTH_SESSION_SECRET=from-file-secret-at-least-32-chars',
      );
      process.chdir(directory);

      loadLocalEnv();

      expect(process.env.AUTH_SESSION_SECRET).toBe(
        'exported-secret-at-least-32-chars',
      );
    } finally {
      process.chdir(originalCwd);
      rmSync(directory, { recursive: true, force: true });
    }
  });
});
