import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';

import type {
  D1Database,
  D1PreparedStatement,
  D1Result,
} from '@/server/db/types';

export type TestD1Database = D1Database & {
  sqlite: DatabaseSync;
  close: () => void;
};

function normalizeParam(value: unknown): SQLInputValue {
  if (value === null || value === undefined) {
    return null;
  }

  if (typeof value === 'boolean') {
    return value ? 1 : 0;
  }

  if (
    typeof value === 'string' ||
    typeof value === 'number' ||
    typeof value === 'bigint' ||
    value instanceof Uint8Array
  ) {
    return value;
  }

  throw new TypeError(`Unsupported SQLite parameter type: ${typeof value}`);
}

function toPlainObject<T>(row: unknown): T {
  return { ...(row as Record<string, unknown>) } as T;
}

export function createTestD1Database(): TestD1Database {
  const sqlite = new DatabaseSync(':memory:');
  const migrationsDir = resolve(process.cwd(), 'migrations');
  const migrationFiles = readdirSync(migrationsDir)
    .filter((file) => file.endsWith('.sql'))
    .sort();

  sqlite.exec('PRAGMA foreign_keys = ON;');
  for (const file of migrationFiles) {
    const migrationSql = readFileSync(join(migrationsDir, file), 'utf8');
    sqlite.exec(migrationSql);
  }

  const statementRunners = new WeakMap<
    D1PreparedStatement,
    () => D1Result<unknown>
  >();

  function makeStatement(query: string, params: unknown[]): D1PreparedStatement {
    const bound = params.map(normalizeParam);

    const runAllSync = <T>(): D1Result<T> => {
      const statement = sqlite.prepare(query);
      const rows = statement.all(...bound).map((row) => toPlainObject<T>(row));
      return {
        results: rows,
        success: true,
        meta: {},
      };
    };

    const runWriteSync = <T>(): D1Result<T> => {
      const statement = sqlite.prepare(query);
      const info = statement.run(...bound);
      return {
        results: [],
        success: true,
        meta: {
          changes: Number(info.changes),
          last_row_id: Number(info.lastInsertRowid),
        },
      };
    };

    const prepared: D1PreparedStatement = {
      bind(...values: unknown[]) {
        return makeStatement(query, values);
      },
      async first<T = Record<string, unknown>>(): Promise<T | null> {
        const statement = sqlite.prepare(query);
        const row = statement.get(...bound);
        return row ? toPlainObject<T>(row) : null;
      },
      async all<T = Record<string, unknown>>(): Promise<D1Result<T>> {
        return runAllSync<T>();
      },
      async run<T = Record<string, unknown>>(): Promise<D1Result<T>> {
        return runWriteSync<T>();
      },
    };

    statementRunners.set(prepared, () => {
      const statement = sqlite.prepare(query);
      if (statement.columns().length > 0) {
        const rows = statement
          .all(...bound)
          .map((row) => toPlainObject<unknown>(row));
        return {
          results: rows,
          success: true,
          meta: {},
        };
      }

      const info = statement.run(...bound);
      return {
        results: [],
        success: true,
        meta: {
          changes: Number(info.changes),
          last_row_id: Number(info.lastInsertRowid),
        },
      };
    });

    return prepared;
  }

  return {
    sqlite,
    close() {
      sqlite.close();
    },
    prepare(query: string) {
      return makeStatement(query, []);
    },
    async batch<T = Record<string, unknown>>(
      statements: D1PreparedStatement[],
    ): Promise<D1Result<T>[]> {
      sqlite.exec('BEGIN;');
      try {
        const results = statements.map((statement) => {
          const runner = statementRunners.get(statement);
          if (!runner) {
            throw new Error(
              'Cannot batch statement created outside test D1 database',
            );
          }
          return runner() as D1Result<T>;
        });
        sqlite.exec('COMMIT;');
        return results;
      } catch (error) {
        sqlite.exec('ROLLBACK;');
        throw error;
      }
    },
  };
}
