import type { D1Database } from '@/server/db/types';
import type { ActiveGameInput } from '@/server/validation/games';
import type { MoveNode } from '@/types/chess';

type ActiveGameRow = {
  history_json: string;
  player_color: 'w' | 'b';
  current_move_index: number;
  updated_at: number;
};

export function activeGamesRepository(db: D1Database) {
  async function get(userId: string): Promise<ActiveGameInput | null> {
    const row = await db
      .prepare(
        `SELECT history_json, player_color, current_move_index, updated_at
         FROM active_games
         WHERE user_id = ?
         LIMIT 1`,
      )
      .bind(userId)
      .first<ActiveGameRow>();

    if (!row) {
      return null;
    }

    return {
      history: JSON.parse(row.history_json) as MoveNode[],
      playerColor: row.player_color,
      currentMoveIndex: row.current_move_index,
      updatedAt: row.updated_at,
    };
  }

  async function put(
    userId: string,
    record: ActiveGameInput,
  ): Promise<ActiveGameInput> {
    await db
      .prepare(
        `INSERT INTO active_games (
           id,
           user_id,
           history_json,
           player_color,
           current_move_index,
           updated_at
         )
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(user_id) DO UPDATE SET
           history_json = excluded.history_json,
           player_color = excluded.player_color,
           current_move_index = excluded.current_move_index,
           updated_at = excluded.updated_at`,
      )
      .bind(
        globalThis.crypto.randomUUID(),
        userId,
        JSON.stringify(record.history),
        record.playerColor,
        record.currentMoveIndex,
        record.updatedAt,
      )
      .run();

    return record;
  }

  async function deleteActiveGame(userId: string): Promise<boolean> {
    const result = await db
      .prepare('DELETE FROM active_games WHERE user_id = ?')
      .bind(userId)
      .run();

    return (result.meta?.changes ?? 0) > 0;
  }

  return {
    get,
    put,
    delete: deleteActiveGame,
  };
}
