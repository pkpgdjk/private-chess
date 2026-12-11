import { afterEach, describe, expect, it } from 'vitest';

import { createTestD1Database, type TestD1Database } from '../helpers/sqliteD1';

describe('D1 migrations', () => {
  let db: TestD1Database | null = null;

  afterEach(() => {
    db?.close();
    db = null;
  });

  it('creates all required tables, columns, and indexes', () => {
    db = createTestD1Database();

    const tables = db.sqlite
      .prepare(
        `SELECT name FROM sqlite_master
         WHERE type = 'table' AND name NOT LIKE 'sqlite_%'
         ORDER BY name`,
      )
      .all() as Array<{ name: string }>;

    expect(tables.map((table) => table.name)).toEqual([
      'active_games',
      'coach_memory',
      'games',
      'sessions',
      'user_settings',
      'users',
    ]);

    const userSettingsColumns = db.sqlite
      .prepare('PRAGMA table_info(user_settings)')
      .all() as Array<{ name: string }>;

    expect(userSettingsColumns.map((col) => col.name)).toEqual(
      expect.arrayContaining([
        'settings_json',
        'encrypted_gemini_key',
        'encrypted_anthropic_key',
        'encrypted_openai_key',
      ]),
    );

    const indexes = db.sqlite
      .prepare(
        `SELECT name FROM sqlite_master
         WHERE type = 'index' AND name NOT LIKE 'sqlite_%'
         ORDER BY name`,
      )
      .all() as Array<{ name: string }>;

    expect(indexes.map((index) => index.name)).toEqual([
      'active_games_user_unique',
      'coach_memory_user_key_unique',
      'coach_memory_user_rank',
      'games_user_date_desc',
      'games_user_legacy_local_id_unique',
      'sessions_expires_at',
      'sessions_token_hash_unique',
      'sessions_user',
      'user_settings_user_unique',
      'users_disabled',
      'users_username_unique',
    ]);
  });
});
