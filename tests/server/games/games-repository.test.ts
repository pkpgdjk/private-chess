import { afterEach, describe, expect, it } from 'vitest';

import { gamesRepository } from '@/server/repositories/games';
import { usersRepository } from '@/server/repositories/users';
import type { SavedGameInput } from '@/server/validation/games';

import { createTestD1Database, type TestD1Database } from '../helpers/sqliteD1';

describe('gamesRepository', () => {
  let db: TestD1Database | null = null;

  afterEach(() => {
    db?.close();
    db = null;
  });

  it('inserts once and updates existing user game when legacyLocalId is retried', async () => {
    db = createTestD1Database();
    const user = await usersRepository(db).createUser('capablanca', 'hash-123');
    const repo = gamesRepository(db);

    const firstSave = await repo.save(user.id, completedGame());
    expect(firstSave.created).toBe(true);
    expect(firstSave.game).toEqual(
      expect.objectContaining({
        pgn: '1. e4 e5',
        result: 'win',
      }),
    );

    const retrySave = await repo.save(user.id, {
      ...completedGame(),
      pgn: '1. e4 e5 2. Nf3 Nc6',
      coachMessages: 'Updated review',
    });

    expect(retrySave.created).toBe(false);
    expect(retrySave.game.id).toBe(firstSave.game.id);
    expect(retrySave.game.pgn).toBe('1. e4 e5 2. Nf3 Nc6');
    expect(retrySave.game.coachMessages).toBe('Updated review');

    const games = await repo.list(user.id);
    expect(games).toHaveLength(1);
  });

  it('inserts games without legacyLocalId as new rows and supports get, patch, and delete', async () => {
    db = createTestD1Database();
    const user = await usersRepository(db).createUser('alekhine', 'hash-123');
    const repo = gamesRepository(db);
    const { id: _legacyId, ...gameWithoutLegacyId } = completedGame();

    const first = await repo.save(user.id, {
      ...gameWithoutLegacyId,
      date: 1779480000000,
    });
    const second = await repo.save(user.id, {
      ...gameWithoutLegacyId,
      date: 1779480001000,
      result: 'loss',
    });

    expect(first.created).toBe(true);
    expect(second.created).toBe(true);
    expect(second.game.id).not.toBe(first.game.id);

    const listed = await repo.list(user.id);
    expect(listed.map((game) => game.id)).toEqual([
      second.game.id,
      first.game.id,
    ]);

    const fetched = await repo.get(user.id, first.game.id);
    expect(fetched?.result).toBe('win');

    const patched = await repo.patch(user.id, first.game.id, {
      coachMessages: 'Patched commentary',
      botStrength: 12,
    });
    expect(patched?.coachMessages).toBe('Patched commentary');
    expect(patched?.botStrength).toBe(12);

    await expect(repo.delete(user.id, first.game.id)).resolves.toBe(true);
    await expect(repo.delete(user.id, first.game.id)).resolves.toBe(false);
    await expect(repo.get(user.id, first.game.id)).resolves.toBeNull();
  });
});

function completedGame(): SavedGameInput {
  return {
    id: 'local-1',
    date: 1779480000000,
    pgn: '1. e4 e5',
    result: 'win',
    playerColor: 'w',
    botStrength: 7,
    coachMessages: 'Good game',
    moveHistory: [],
  };
}
