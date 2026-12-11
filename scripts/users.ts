import { stdin as input, stdout as output } from 'node:process';
import type { Readable, Writable } from 'node:stream';
import { pathToFileURL } from 'node:url';

import { createWranglerD1Client } from './d1-cli';
import { loadLocalEnv } from './load-env';
import { hashPassword } from '../src/server/auth/password';
import { usersRepository } from '../src/server/repositories/users';

loadLocalEnv();

const DEFAULT_DATABASE_NAME = 'private-chess';

export type Command = 'create' | 'reset-password' | 'disable';

export type ParsedUsersCliArgs =
  | { help: true }
  | {
      help: false;
      command: Command;
      username: string;
      remote: boolean;
      databaseName: string;
      persistTo?: string;
    };

type PasswordPromptInput = Readable & {
  isTTY?: boolean;
  setRawMode?: (mode: boolean) => unknown;
};

type PasswordPromptOptions = {
  input?: PasswordPromptInput;
  output?: Writable;
};

function printHelp() {
  console.log(`Usage:
  npm run user:create -- <username> [--local | --remote] [--db <name>]
  npm run user:reset-password -- <username> [--local | --remote] [--db <name>]
  npm run user:disable -- <username> [--local | --remote] [--db <name>]

Options:
  --local              Target local Wrangler D1 state (default)
  --remote             Target remote Cloudflare D1 database
  --db <name>          D1 database name, defaults to ${DEFAULT_DATABASE_NAME}
  --persist-to <dir>   Custom local Wrangler persistence directory

Authentication for --remote:
  Run \`npx wrangler login\` or set CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID.`);
}

function readCommand(value: string | undefined): Command | null {
  if (
    value === 'create' ||
    value === 'reset-password' ||
    value === 'disable'
  ) {
    return value;
  }

  return null;
}

function readUsername(value: string | undefined): string {
  const username = value?.trim();

  if (!username) {
    throw new Error('Username is required');
  }

  return username;
}

function readFlagValue(
  argv: string[],
  index: number,
  flag: string,
): { value: string; nextIndex: number } {
  const arg = argv[index] ?? '';
  const equalsPrefix = `${flag}=`;

  if (arg.startsWith(equalsPrefix)) {
    const value = arg.slice(equalsPrefix.length).trim();

    if (!value) {
      throw new Error(`Missing value for ${flag}`);
    }

    return { value, nextIndex: index };
  }

  const nextValue = argv[index + 1]?.trim();

  if (!nextValue || nextValue.startsWith('-')) {
    throw new Error(`Missing value for ${flag}`);
  }

  return { value: nextValue, nextIndex: index + 1 };
}

export function parseUsersCliArgs(argv: string[]): ParsedUsersCliArgs {
  if (argv.includes('--help') || argv.includes('-h')) {
    return { help: true };
  }

  let remote: boolean | undefined;
  let databaseName = DEFAULT_DATABASE_NAME;
  let persistTo: string | undefined;
  const positional: string[] = [];

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];

    if (arg === '--remote') {
      if (remote === false) {
        throw new Error('Cannot specify both --local and --remote');
      }
      remote = true;
      continue;
    }

    if (arg === '--local') {
      if (remote === true) {
        throw new Error('Cannot specify both --local and --remote');
      }
      remote = false;
      continue;
    }

    if (arg === '--db' || arg.startsWith('--db=')) {
      const parsed = readFlagValue(argv, index, '--db');
      databaseName = parsed.value;
      index = parsed.nextIndex;
      continue;
    }

    if (arg === '--persist-to' || arg.startsWith('--persist-to=')) {
      const parsed = readFlagValue(argv, index, '--persist-to');
      persistTo = parsed.value;
      index = parsed.nextIndex;
      continue;
    }

    if (arg.startsWith('-')) {
      throw new Error(`Unknown option: ${arg}`);
    }

    positional.push(arg);
  }

  if (positional.length > 2) {
    throw new Error(`Unexpected argument: ${positional[2]}`);
  }

  const command = readCommand(positional[0]);

  if (!command) {
    throw new Error('Unknown command');
  }

  const username = readUsername(positional[1]);

  return {
    help: false,
    command,
    username,
    remote: remote ?? false,
    databaseName,
    ...(persistTo ? { persistTo } : {}),
  };
}

export function promptPassword(
  prompt: string,
  options: PasswordPromptOptions = {},
): Promise<string> {
  const promptInput = options.input ?? input;
  const promptOutput = options.output ?? output;
  const canUseRawMode =
    Boolean(promptInput.isTTY) && typeof promptInput.setRawMode === 'function';

  return new Promise((resolve, reject) => {
    let password = '';
    let settled = false;

    const cleanup = () => {
      promptInput.off('data', onData);

      if (canUseRawMode) {
        promptInput.setRawMode?.(false);
      }

      promptInput.pause();
    };

    const settle = (
      callback: (value: string) => void,
      value: string,
    ) => {
      if (settled) {
        return;
      }

      settled = true;
      cleanup();
      promptOutput.write('\n');
      callback(value);
    };

    const onData = (chunk: Buffer | string) => {
      const value = chunk.toString('utf8');

      for (const character of value) {
        if (character === '\u0003') {
          settle(() => reject(new Error('Password prompt cancelled')), '');
          return;
        }

        if (character === '\r' || character === '\n') {
          settle(resolve, password);
          return;
        }

        if (character === '\u007f' || character === '\b') {
          password = password.slice(0, -1);
          continue;
        }

        password += character;
      }
    };

    promptOutput.write(prompt);

    if (canUseRawMode) {
      promptInput.setRawMode?.(true);
    }

    promptInput.on('data', onData);
    promptInput.resume();
  });
}

async function create(
  users: ReturnType<typeof usersRepository>,
  username: string,
): Promise<void> {
  const existingUser = await users.findByUsername(username);

  if (existingUser) {
    throw new Error(`User "${username}" already exists`);
  }

  const password = await promptPassword('Password: ');
  const passwordHash = await hashPassword(password);
  const user = await users.createUser(username, passwordHash);

  console.log(`created user ${user.username}`);
}

async function resetPassword(
  users: ReturnType<typeof usersRepository>,
  username: string,
): Promise<void> {
  const user = await users.findByUsername(username);

  if (!user) {
    throw new Error(`User "${username}" was not found`);
  }

  const password = await promptPassword('New password: ');
  const passwordHash = await hashPassword(password);
  await users.setPassword(user.id, passwordHash);

  console.log(`reset password for ${user.username}`);
}

async function disable(
  users: ReturnType<typeof usersRepository>,
  username: string,
): Promise<void> {
  const user = await users.findByUsername(username);

  if (!user) {
    throw new Error(`User "${username}" was not found`);
  }

  await users.disable(user.id);

  console.log(`disabled user ${user.username}`);
}

async function main() {
  let parsedArgs: ParsedUsersCliArgs;

  try {
    parsedArgs = parseUsersCliArgs(process.argv.slice(2));
  } catch (error: unknown) {
    printHelp();
    throw error;
  }

  if (parsedArgs.help) {
    printHelp();
    return;
  }

  const db = createWranglerD1Client({
    databaseName: parsedArgs.databaseName,
    remote: parsedArgs.remote,
    persistTo: parsedArgs.persistTo,
  });
  const users = usersRepository(db);

  if (parsedArgs.command === 'create') {
    await create(users, parsedArgs.username);
    return;
  }

  if (parsedArgs.command === 'reset-password') {
    await resetPassword(users, parsedArgs.username);
    return;
  }

  await disable(users, parsedArgs.username);
}

async function run() {
  try {
    await main();
  } catch (error: unknown) {
    if (
      error instanceof Error &&
      error.message === 'Password prompt cancelled'
    ) {
      console.error(error.message);
      process.exitCode = 130;
      return;
    }

    console.error(error);
    process.exitCode = 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  void run();
}
