import { PassThrough, Writable } from 'node:stream';

import { describe, expect, it, vi } from 'vitest';

import {
  interpolateSql,
  parseWranglerJsonOutput,
  toSqlLiteral,
} from '../../../scripts/d1-cli';
import { parseUsersCliArgs, promptPassword } from '../../../scripts/users';

type RawInput = PassThrough & {
  isTTY: boolean;
  setRawMode: (mode: boolean) => unknown;
};

class CapturingOutput extends Writable {
  chunks: string[] = [];

  _write(
    chunk: Buffer | string,
    _encoding: BufferEncoding,
    callback: (error?: Error | null) => void,
  ) {
    this.chunks.push(chunk.toString());
    callback();
  }

  text() {
    return this.chunks.join('');
  }
}

function createInput(): RawInput {
  const input = new PassThrough() as RawInput;
  input.isTTY = true;
  input.setRawMode = vi.fn((_mode: boolean) => undefined);

  return input;
}

describe('users CLI password prompt', () => {
  it('reads a password without echoing typed characters', async () => {
    const input = createInput();
    const output = new CapturingOutput();

    const passwordPromise = promptPassword('Password: ', { input, output });

    input.write('secret-password\n');

    await expect(passwordPromise).resolves.toBe('secret-password');
    expect(output.text()).toBe('Password: \n');
    expect(output.text()).not.toContain('secret-password');
  });

  it('restores raw mode and rejects when Ctrl+C is pressed', async () => {
    const input = createInput();
    const output = new CapturingOutput();

    const passwordPromise = promptPassword('Password: ', { input, output });

    input.write('\u0003');

    await expect(passwordPromise).rejects.toThrow('Password prompt cancelled');
    expect(input.setRawMode).toHaveBeenNthCalledWith(1, true);
    expect(input.setRawMode).toHaveBeenLastCalledWith(false);
    expect(output.text()).toBe('Password: \n');
  });
});

describe('D1 CLI SQL parameter interpolation', () => {
  it('escapes quotes and does not re-scan substituted question marks', () => {
    const sql = interpolateSql(
      'INSERT INTO users (id, username, password_hash, disabled) VALUES (?, ?, ?, ?)',
      ['id-1', "o'reilly?admin", '$argon2id$v=19$m=19456$??$hash', false],
    );

    expect(sql).toBe(
      "INSERT INTO users (id, username, password_hash, disabled) VALUES ('id-1', 'o''reilly?admin', '$argon2id$v=19$m=19456$??$hash', 0)",
    );
  });

  it('handles null, numbers, and rejects null bytes or mismatched placeholders', () => {
    expect(toSqlLiteral(null)).toBe('NULL');
    expect(toSqlLiteral(42)).toBe('42');
    expect(() => toSqlLiteral('bad\0value')).toThrow(
      'SQL string parameter cannot contain null bytes',
    );
    expect(() => toSqlLiteral(Number.NaN)).toThrow(
      'SQL parameter must be a finite number',
    );
    expect(() => interpolateSql('SELECT ? FROM users', ['a', 'b'])).toThrow(
      'Expected 1 SQL parameters, received 2',
    );
    expect(() => interpolateSql('SELECT ?, ? FROM users', ['a'])).toThrow(
      'SQL placeholder count exceeds provided parameters (1)',
    );
  });
});

describe('parseUsersCliArgs', () => {
  it('defaults to local mode and private-chess database', () => {
    expect(parseUsersCliArgs(['create', 'tokyo'])).toEqual({
      help: false,
      command: 'create',
      username: 'tokyo',
      remote: false,
      databaseName: 'private-chess',
    });
  });

  it('parses --remote, --db, and --persist-to flags in any position', () => {
    expect(
      parseUsersCliArgs([
        'reset-password',
        '--remote',
        'tokyo',
        '--db',
        'custom-db',
      ]),
    ).toEqual({
      help: false,
      command: 'reset-password',
      username: 'tokyo',
      remote: true,
      databaseName: 'custom-db',
    });

    expect(
      parseUsersCliArgs([
        'disable',
        'tokyo',
        '--local',
        '--persist-to=C:\\temp\\wrangler-state',
      ]),
    ).toEqual({
      help: false,
      command: 'disable',
      username: 'tokyo',
      remote: false,
      databaseName: 'private-chess',
      persistTo: 'C:\\temp\\wrangler-state',
    });
  });

  it('rejects conflicting flags or missing values', () => {
    expect(() =>
      parseUsersCliArgs(['create', 'tokyo', '--local', '--remote']),
    ).toThrow('Cannot specify both --local and --remote');
    expect(() => parseUsersCliArgs(['create', 'tokyo', '--db'])).toThrow(
      'Missing value for --db',
    );
    expect(() => parseUsersCliArgs(['create'])).toThrow('Username is required');
    expect(() => parseUsersCliArgs(['unknown', 'tokyo'])).toThrow(
      'Unknown command',
    );
  });
});

describe('parseWranglerJsonOutput', () => {
  it('parses valid Wrangler JSON array output', () => {
    const parsed = parseWranglerJsonOutput<{ ok: number }>(
      JSON.stringify([{ results: [{ ok: 1 }], success: true, meta: {} }]),
    );

    expect(parsed).toEqual([{ results: [{ ok: 1 }], success: true, meta: {} }]);
  });

  it('parses JSON array preceded by Wrangler status lines', () => {
    const stdout = [
      '├ Checking something',
      '│',
      '[{"results":[{"username":"tokyo"}],"success":true,"meta":{}}]',
    ].join('\n');

    expect(parseWranglerJsonOutput<{ username: string }>(stdout)).toEqual([
      { results: [{ username: 'tokyo' }], success: true, meta: {} },
    ]);
  });

  it('rejects query failure entries and invalid JSON', () => {
    expect(() =>
      parseWranglerJsonOutput(
        JSON.stringify([{ results: [], success: false, meta: {} }]),
      ),
    ).toThrow('Wrangler D1 query reported failure');

    expect(() => parseWranglerJsonOutput('not valid json')).toThrow();
    expect(() => parseWranglerJsonOutput('   ')).toThrow(
      'Wrangler D1 returned empty output',
    );
  });
});
