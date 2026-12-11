import { withDb } from '@/server/db/client';
import type { D1Database } from '@/server/db/types';

export type UserDocument = {
  id: string;
  username: string;
  passwordHash: string;
  disabled: boolean;
  createdAt: Date;
  updatedAt: Date;
  lastLoginAt?: Date;
};

type UserRow = {
  id: string;
  username: string;
  password_hash: string;
  disabled: number;
  created_at: string;
  updated_at: string;
  last_login_at: string | null;
};

function normalizeUsername(username: string): string {
  return username.trim().toLowerCase();
}

function toUserDocument(row: UserRow): UserDocument {
  return {
    id: row.id,
    username: row.username,
    passwordHash: row.password_hash,
    disabled: row.disabled !== 0,
    createdAt: new Date(row.created_at),
    updatedAt: new Date(row.updated_at),
    ...(row.last_login_at
      ? { lastLoginAt: new Date(row.last_login_at) }
      : {}),
  };
}

export function usersRepository(db: D1Database) {
  async function findByUsername(username: string): Promise<UserDocument | null> {
    const row = await db
      .prepare(
        `SELECT id, username, password_hash, disabled, created_at, updated_at, last_login_at
         FROM users
         WHERE username = ? AND disabled = 0
         LIMIT 1`,
      )
      .bind(normalizeUsername(username))
      .first<UserRow>();

    return row ? toUserDocument(row) : null;
  }

  async function findById(id: string): Promise<UserDocument | null> {
    const row = await db
      .prepare(
        `SELECT id, username, password_hash, disabled, created_at, updated_at, last_login_at
         FROM users
         WHERE id = ? AND disabled = 0
         LIMIT 1`,
      )
      .bind(id)
      .first<UserRow>();

    return row ? toUserDocument(row) : null;
  }

  async function createUser(
    username: string,
    passwordHash: string,
  ): Promise<UserDocument> {
    const now = new Date();
    const nowIso = now.toISOString();
    const normalizedUsername = normalizeUsername(username);
    const id = globalThis.crypto.randomUUID();

    await db
      .prepare(
        `INSERT INTO users (id, username, password_hash, disabled, created_at, updated_at)
         VALUES (?, ?, ?, 0, ?, ?)`,
      )
      .bind(id, normalizedUsername, passwordHash, nowIso, nowIso)
      .run();

    return {
      id,
      username: normalizedUsername,
      passwordHash,
      disabled: false,
      createdAt: now,
      updatedAt: now,
    };
  }

  async function setPassword(id: string, passwordHash: string): Promise<void> {
    await db
      .prepare(
        `UPDATE users
         SET password_hash = ?, updated_at = ?
         WHERE id = ? AND disabled = 0`,
      )
      .bind(passwordHash, new Date().toISOString(), id)
      .run();
  }

  async function disable(id: string): Promise<void> {
    await db
      .prepare(
        `UPDATE users
         SET disabled = 1, updated_at = ?
         WHERE id = ?`,
      )
      .bind(new Date().toISOString(), id)
      .run();
  }

  async function markLogin(id: string): Promise<void> {
    const nowIso = new Date().toISOString();

    await db
      .prepare(
        `UPDATE users
         SET last_login_at = ?, updated_at = ?
         WHERE id = ? AND disabled = 0`,
      )
      .bind(nowIso, nowIso, id)
      .run();
  }

  return {
    findByUsername,
    findById,
    createUser,
    setPassword,
    disable,
    markLogin,
  };
}

export async function findByUsername(
  username: string,
): Promise<UserDocument | null> {
  return withDb((db) => usersRepository(db).findByUsername(username));
}

export async function findById(id: string): Promise<UserDocument | null> {
  return withDb((db) => usersRepository(db).findById(id));
}

export async function createUser(
  username: string,
  passwordHash: string,
): Promise<UserDocument> {
  return withDb((db) => usersRepository(db).createUser(username, passwordHash));
}

export async function setPassword(
  id: string,
  passwordHash: string,
): Promise<void> {
  await withDb((db) => usersRepository(db).setPassword(id, passwordHash));
}

export async function disable(id: string): Promise<void> {
  await withDb((db) => usersRepository(db).disable(id));
}

export async function markLogin(id: string): Promise<void> {
  await withDb((db) => usersRepository(db).markLogin(id));
}
