import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

import type {
  D1Database,
  D1PreparedStatement,
  D1Result,
} from '../src/server/db/types';

export type WranglerD1ClientOptions = {
  databaseName: string;
  remote: boolean;
  persistTo?: string;
};

type BoundQuery = {
  sql: string;
  params: unknown[];
};

const statementQueries = new WeakMap<D1PreparedStatement, BoundQuery>();

export function toSqlLiteral(value: unknown): string {
  if (value === null || value === undefined) {
    return 'NULL';
  }

  if (typeof value === 'boolean') {
    return value ? '1' : '0';
  }

  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      throw new RangeError('SQL parameter must be a finite number');
    }

    return String(value);
  }

  if (typeof value === 'string') {
    if (value.includes('\0')) {
      throw new Error('SQL string parameter cannot contain null bytes');
    }

    return `'${value.replaceAll("'", "''")}'`;
  }

  throw new TypeError(`Unsupported SQL parameter type: ${typeof value}`);
}

export function interpolateSql(sql: string, params: unknown[]): string {
  let result = '';
  let paramIndex = 0;
  let inSingleQuote = false;

  for (let index = 0; index < sql.length; index += 1) {
    const char = sql[index];

    if (char === "'") {
      result += char;
      if (inSingleQuote && sql[index + 1] === "'") {
        result += "'";
        index += 1;
      } else {
        inSingleQuote = !inSingleQuote;
      }
      continue;
    }

    if (char === '?' && !inSingleQuote) {
      if (paramIndex >= params.length) {
        throw new Error(
          `SQL placeholder count exceeds provided parameters (${params.length})`,
        );
      }

      result += toSqlLiteral(params[paramIndex]);
      paramIndex += 1;
      continue;
    }

    result += char;
  }

  if (paramIndex !== params.length) {
    throw new Error(
      `Expected ${paramIndex} SQL parameters, received ${params.length}`,
    );
  }

  return result;
}

function resolveWranglerEntrypoint(): string {
  const entrypoint = resolve(
    process.cwd(),
    'node_modules/wrangler/bin/wrangler.js',
  );

  if (!existsSync(entrypoint)) {
    throw new Error(
      `Wrangler CLI was not found at ${entrypoint}. Run npm install first.`,
    );
  }

  return entrypoint;
}

function formatExecError(error: unknown): Error {
  if (error && typeof error === 'object') {
    const execError = error as {
      stderr?: Buffer | string;
      stdout?: Buffer | string;
      message?: string;
    };
    const stderr = execError.stderr?.toString().trim();
    const stdout = execError.stdout?.toString().trim();
    const details = stderr || stdout || execError.message || 'Unknown error';
    return new Error(`Wrangler D1 command failed: ${details}`);
  }

  return new Error('Wrangler D1 command failed');
}

function parseJsonArrayText(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch (error) {
    const jsonStart = text.search(/^\s*\[/m);
    if (jsonStart > 0) {
      return JSON.parse(text.slice(jsonStart));
    }
    throw error;
  }
}

export function parseWranglerJsonOutput<T = Record<string, unknown>>(
  stdout: string,
): D1Result<T>[] {
  const trimmed = stdout.trim();
  if (!trimmed) {
    throw new Error('Wrangler D1 returned empty output');
  }

  const parsed = parseJsonArrayText(trimmed);

  if (!Array.isArray(parsed)) {
    throw new Error('Unexpected Wrangler D1 JSON output');
  }

  const results = parsed as D1Result<T>[];

  for (const entry of results) {
    if (!entry || entry.success !== true) {
      throw new Error('Wrangler D1 query reported failure');
    }
  }

  return results;
}

function executeWranglerStatements<T>(
  options: WranglerD1ClientOptions,
  statements: BoundQuery[],
): D1Result<T>[] {
  const wranglerEntrypoint = resolveWranglerEntrypoint();
  const script = statements
    .map(({ sql, params }) => `${interpolateSql(sql, params).trim().replace(/;+$/, '')};`)
    .join('\n');

  const args = [
    wranglerEntrypoint,
    'd1',
    'execute',
    options.databaseName,
    options.remote ? '--remote' : '--local',
    ...(options.persistTo ? ['--persist-to', options.persistTo] : []),
    '--command',
    script,
    '--json',
    '--yes',
  ];

  let stdout: string;
  try {
    stdout = execFileSync(process.execPath, args, {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  } catch (error: unknown) {
    throw formatExecError(error);
  }

  return parseWranglerJsonOutput<T>(stdout);
}

export function createWranglerD1Client(
  options: WranglerD1ClientOptions,
): D1Database {
  function makeStatement(sql: string, params: unknown[]): D1PreparedStatement {
    const query: BoundQuery = { sql, params };
    const statement: D1PreparedStatement = {
      bind(...values: unknown[]) {
        return makeStatement(sql, values);
      },
      async first<T = Record<string, unknown>>(): Promise<T | null> {
        const [result] = executeWranglerStatements<T>(options, [query]);
        return result?.results[0] ?? null;
      },
      async all<T = Record<string, unknown>>(): Promise<D1Result<T>> {
        const [result] = executeWranglerStatements<T>(options, [query]);
        if (!result) {
          throw new Error('Wrangler D1 query returned no result');
        }
        return result;
      },
      async run<T = Record<string, unknown>>(): Promise<D1Result<T>> {
        const [result] = executeWranglerStatements<T>(options, [query]);
        if (!result) {
          throw new Error('Wrangler D1 query returned no result');
        }
        return result;
      },
    };

    statementQueries.set(statement, query);
    return statement;
  }

  return {
    prepare(query: string) {
      return makeStatement(query, []);
    },
    async batch<T = Record<string, unknown>>(
      statements: D1PreparedStatement[],
    ): Promise<D1Result<T>[]> {
      if (statements.length === 0) {
        return [];
      }

      const queries = statements.map((statement) => {
        const query = statementQueries.get(statement);
        if (!query) {
          throw new Error(
            'Cannot batch statement created outside this D1 client',
          );
        }
        return query;
      });

      return executeWranglerStatements<T>(options, queries);
    },
  };
}
