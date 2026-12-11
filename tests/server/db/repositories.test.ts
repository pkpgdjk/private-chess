import { afterEach, describe, expect, it, vi } from 'vitest';

import { activeGamesRepository } from '@/server/repositories/activeGames';
import { coachMemoryRepository } from '@/server/repositories/coachMemory';
import { sessionsRepository } from '@/server/repositories/sessions';
import { usersRepository } from '@/server/repositories/users';
import type { MoveNode } from '@/types/chess';

import { createTestD1Database, type TestD1Database } from '../helpers/sqliteD1';

describe('D1 repositories and currentUser integration', () => {
  let db: TestD1Database | null = null;

  afterEach(() => {
    vi.restoreAllMocks();
    vi.resetModules();
    db?.close();
    db = null;
  });

  it('creates, updates password, marks login, and disables users', async () => {
    db = createTestD1Database();
    const users = usersRepository(db);

    const created = await users.createUser('  Kasparov ', 'hash-1');
    expect(created.username).toBe('kasparov');

    await users.setPassword(created.id, 'hash-2');
    await users.markLogin(created.id);

    const updated = await users.findByUsername('KASPAROV');
    expect(updated?.passwordHash).toBe('hash-2');
    expect(updated?.lastLoginAt).toBeInstanceOf(Date);

    await users.disable(created.id);
    await expect(users.findByUsername('kasparov')).resolves.toBeNull();
    await expect(users.findById(created.id)).resolves.toBeNull();
  });

  it('rejects expired sessions, prunes expired rows on create, and resolves active user via getCurrentUser', async () => {
    const testDb = createTestD1Database();
    db = testDb;
    const users = usersRepository(testDb);
    const sessions = sessionsRepository(testDb);

    const user = await users.createUser('karpov', 'hash-1');
    const expiredSession = await sessions.createSession(user.id, 'expired-hash');
    testDb.sqlite
      .prepare('UPDATE sessions SET expires_at = ? WHERE id = ?')
      .run(Date.now() - 1000, expiredSession.id);

    await expect(
      sessions.findValidByTokenHash('expired-hash'),
    ).resolves.toBeNull();

    const validSession = await sessions.createSession(user.id, 'valid-hash');
    expect(
      await sessions.findValidByTokenHash('valid-hash'),
    ).toMatchObject({ id: validSession.id, userId: user.id });

    const remainingExpired = testDb.sqlite
      .prepare('SELECT id FROM sessions WHERE token_hash = ?')
      .get('expired-hash');
    expect(remainingExpired).toBeUndefined();

    vi.doMock('@/server/auth/session', async () => {
      const actual = await vi.importActual<
        typeof import('@/server/auth/session')
      >('@/server/auth/session');
      return {
        ...actual,
        readSessionCookie: vi.fn().mockResolvedValue('raw-token'),
        hashSessionToken: vi.fn().mockResolvedValue('valid-hash'),
      };
    });
    vi.doMock('@/server/db/client', () => ({
      withDb: async <T>(operation: (database: typeof testDb) => Promise<T>) =>
        operation(testDb),
    }));

    const { getCurrentUser } = await import('@/server/auth/currentUser');
    await expect(getCurrentUser()).resolves.toEqual({
      id: user.id,
      username: 'karpov',
    });

    await users.disable(user.id);
    await expect(getCurrentUser()).resolves.toBeNull();
  });

  it('stores active game state and increments coach memory across games', async () => {
    db = createTestD1Database();
    const user = await usersRepository(db).createUser('polgar', 'hash-1');
    const activeGames = activeGamesRepository(db);
    const coachMemory = coachMemoryRepository(db);

    const move: MoveNode = {
      moveNumber: 1,
      san: 'e4',
      uci: 'e2e4',
      fen: 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1',
      player: 'w',
      evalBefore: 0.2,
      evalAfter: -1.8,
      evalChange: -2.0,
      quality: 'blunder',
      aiCommentary: null,
      aiShortCommentary: null,
      stockfishBestMove: 'd4',
      stockfishBestLine: ['d4'],
      variations: [],
      timestamp: 1779480000000,
      tags: ['king_safety'],
    };

    await activeGames.put(user.id, {
      history: [move],
      playerColor: 'w',
      currentMoveIndex: 0,
      updatedAt: 1779480000000,
    });
    await expect(activeGames.get(user.id)).resolves.toEqual({
      history: [move],
      playerColor: 'w',
      currentMoveIndex: 0,
      updatedAt: 1779480000000,
    });
    await expect(activeGames.delete(user.id)).resolves.toBe(true);
    await expect(activeGames.get(user.id)).resolves.toBeNull();

    await coachMemory.recordGame(user.id, [move], 'w');
    const afterSecondGame = await coachMemory.recordGame(user.id, [move], 'w');

    expect(afterSecondGame).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: 'tactical-safety', count: 2 }),
        expect.objectContaining({ id: 'move-selection', count: 2 }),
        expect.objectContaining({ id: 'king-safety', count: 2 }),
      ]),
    );

    await expect(coachMemory.clear(user.id)).resolves.toBe(3);
    await expect(coachMemory.list(user.id)).resolves.toEqual([]);
  });
});
