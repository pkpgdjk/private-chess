import { getCloudflareContext } from '@opennextjs/cloudflare';

import type { D1Database } from './types';

export async function getDb(): Promise<D1Database> {
  const { env } = await getCloudflareContext({ async: true });
  const db = (env as { DB?: D1Database }).DB;

  if (!db) {
    throw new Error('Cloudflare D1 binding "DB" is not configured');
  }

  return db;
}

export async function withDb<T>(
  operation: (db: D1Database) => Promise<T>,
): Promise<T> {
  const db = await getDb();
  return operation(db);
}
