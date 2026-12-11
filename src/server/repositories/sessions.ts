import { sessionDurationMs } from '@/server/auth/session';
import { withDb } from '@/server/db/client';
import type { D1Database } from '@/server/db/types';

export type SessionDocument = {
  id: string;
  userId: string;
  tokenHash: string;
  createdAt: Date;
  updatedAt: Date;
  expiresAt: Date;
};

type SessionRow = {
  id: string;
  user_id: string;
  token_hash: string;
  created_at: string;
  updated_at: string;
  expires_at: number;
};

function toSessionDocument(row: SessionRow): SessionDocument {
  return {
    id: row.id,
    userId: row.user_id,
    tokenHash: row.token_hash,
    createdAt: new Date(row.created_at),
    updatedAt: new Date(row.updated_at),
    expiresAt: new Date(row.expires_at),
  };
}

export function sessionsRepository(db: D1Database) {
  async function createSession(
    userId: string,
    tokenHash: string,
  ): Promise<SessionDocument> {
    const now = new Date();
    const nowMs = now.getTime();
    const nowIso = now.toISOString();
    const expiresAtMs = nowMs + sessionDurationMs;
    const id = globalThis.crypto.randomUUID();

    await db.batch([
      db.prepare('DELETE FROM sessions WHERE expires_at <= ?').bind(nowMs),
      db
        .prepare(
          `INSERT INTO sessions (id, user_id, token_hash, created_at, updated_at, expires_at)
           VALUES (?, ?, ?, ?, ?, ?)`,
        )
        .bind(id, userId, tokenHash, nowIso, nowIso, expiresAtMs),
    ]);

    return {
      id,
      userId,
      tokenHash,
      createdAt: now,
      updatedAt: now,
      expiresAt: new Date(expiresAtMs),
    };
  }

  async function findValidByTokenHash(
    tokenHash: string,
  ): Promise<SessionDocument | null> {
    const row = await db
      .prepare(
        `SELECT id, user_id, token_hash, created_at, updated_at, expires_at
         FROM sessions
         WHERE token_hash = ? AND expires_at > ?
         LIMIT 1`,
      )
      .bind(tokenHash, Date.now())
      .first<SessionRow>();

    return row ? toSessionDocument(row) : null;
  }

  async function touch(id: string): Promise<void> {
    await db
      .prepare('UPDATE sessions SET updated_at = ? WHERE id = ?')
      .bind(new Date().toISOString(), id)
      .run();
  }

  async function deleteByTokenHash(tokenHash: string): Promise<void> {
    await db
      .prepare('DELETE FROM sessions WHERE token_hash = ?')
      .bind(tokenHash)
      .run();
  }

  return {
    createSession,
    findValidByTokenHash,
    touch,
    deleteByTokenHash,
  };
}

export async function createSession(
  userId: string,
  tokenHash: string,
): Promise<SessionDocument> {
  return withDb((db) =>
    sessionsRepository(db).createSession(userId, tokenHash),
  );
}

export async function findValidByTokenHash(
  tokenHash: string,
): Promise<SessionDocument | null> {
  return withDb((db) =>
    sessionsRepository(db).findValidByTokenHash(tokenHash),
  );
}

export async function touch(id: string): Promise<void> {
  await withDb((db) => sessionsRepository(db).touch(id));
}

export async function deleteByTokenHash(tokenHash: string): Promise<void> {
  await withDb((db) => sessionsRepository(db).deleteByTokenHash(tokenHash));
}
