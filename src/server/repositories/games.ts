import type { D1Database } from '@/server/db/types';
import type {
  SavedGameInput,
  SavedGamePatch,
} from '@/server/validation/games';
import type { MoveNode, SavedGame } from '@/types/chess';

export interface SavedGameResult {
  game: SavedGame;
  created: boolean;
}

type GameRow = {
  id: string;
  date: number;
  pgn: string;
  result: SavedGame['result'];
  player_color: SavedGame['playerColor'];
  bot_strength: number;
  coach_messages: string;
  move_history_json: string;
};

function toSavedGame(row: GameRow): SavedGame {
  return {
    id: row.id,
    date: row.date,
    pgn: row.pgn,
    result: row.result,
    playerColor: row.player_color,
    botStrength: row.bot_strength,
    coachMessages: row.coach_messages,
    moveHistory: JSON.parse(row.move_history_json) as MoveNode[],
  };
}

export function gamesRepository(db: D1Database) {
  async function list(userId: string): Promise<SavedGame[]> {
    const { results } = await db
      .prepare(
        `SELECT id, date, pgn, result, player_color, bot_strength, coach_messages, move_history_json
         FROM games
         WHERE user_id = ?
         ORDER BY date DESC
         LIMIT 100`,
      )
      .bind(userId)
      .all<GameRow>();

    return results.map(toSavedGame);
  }

  async function get(
    userId: string,
    gameId: string,
  ): Promise<SavedGame | null> {
    const row = await db
      .prepare(
        `SELECT id, date, pgn, result, player_color, bot_strength, coach_messages, move_history_json
         FROM games
         WHERE id = ? AND user_id = ?
         LIMIT 1`,
      )
      .bind(gameId, userId)
      .first<GameRow>();

    return row ? toSavedGame(row) : null;
  }

  async function save(
    userId: string,
    game: SavedGameInput,
  ): Promise<SavedGameResult> {
    const nowIso = new Date().toISOString();
    const moveHistoryJson = JSON.stringify(game.moveHistory);
    const candidateId = globalThis.crypto.randomUUID();

    if (game.id) {
      const row = await db
        .prepare(
          `INSERT INTO games (
             id,
             user_id,
             legacy_local_id,
             date,
             pgn,
             result,
             player_color,
             bot_strength,
             coach_messages,
             move_history_json,
             created_at,
             updated_at
           )
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(user_id, legacy_local_id) WHERE legacy_local_id IS NOT NULL DO UPDATE SET
             date = excluded.date,
             pgn = excluded.pgn,
             result = excluded.result,
             player_color = excluded.player_color,
             bot_strength = excluded.bot_strength,
             coach_messages = excluded.coach_messages,
             move_history_json = excluded.move_history_json,
             updated_at = excluded.updated_at
           RETURNING id, date, pgn, result, player_color, bot_strength, coach_messages, move_history_json`,
        )
        .bind(
          candidateId,
          userId,
          game.id,
          game.date,
          game.pgn,
          game.result,
          game.playerColor,
          game.botStrength,
          game.coachMessages,
          moveHistoryJson,
          nowIso,
          nowIso,
        )
        .first<GameRow>();

      if (!row) {
        throw new Error('Failed to save game');
      }

      return {
        game: toSavedGame(row),
        created: row.id === candidateId,
      };
    }

    await db
      .prepare(
        `INSERT INTO games (
           id,
           user_id,
           legacy_local_id,
           date,
           pgn,
           result,
           player_color,
           bot_strength,
           coach_messages,
           move_history_json,
           created_at,
           updated_at
         )
         VALUES (?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        candidateId,
        userId,
        game.date,
        game.pgn,
        game.result,
        game.playerColor,
        game.botStrength,
        game.coachMessages,
        moveHistoryJson,
        nowIso,
        nowIso,
      )
      .run();

    return {
      game: {
        id: candidateId,
        date: game.date,
        pgn: game.pgn,
        result: game.result,
        playerColor: game.playerColor,
        botStrength: game.botStrength,
        coachMessages: game.coachMessages,
        moveHistory: game.moveHistory,
      },
      created: true,
    };
  }

  async function patch(
    userId: string,
    gameId: string,
    patchData: SavedGamePatch,
  ): Promise<SavedGame | null> {
    const assignments: string[] = [];
    const values: unknown[] = [];

    if (patchData.date !== undefined) {
      assignments.push('date = ?');
      values.push(patchData.date);
    }

    if (patchData.pgn !== undefined) {
      assignments.push('pgn = ?');
      values.push(patchData.pgn);
    }

    if (patchData.result !== undefined) {
      assignments.push('result = ?');
      values.push(patchData.result);
    }

    if (patchData.playerColor !== undefined) {
      assignments.push('player_color = ?');
      values.push(patchData.playerColor);
    }

    if (patchData.botStrength !== undefined) {
      assignments.push('bot_strength = ?');
      values.push(patchData.botStrength);
    }

    if (patchData.coachMessages !== undefined) {
      assignments.push('coach_messages = ?');
      values.push(patchData.coachMessages);
    }

    if (patchData.moveHistory !== undefined) {
      assignments.push('move_history_json = ?');
      values.push(JSON.stringify(patchData.moveHistory));
    }

    assignments.push('updated_at = ?');
    values.push(new Date().toISOString());

    const row = await db
      .prepare(
        `UPDATE games
         SET ${assignments.join(', ')}
         WHERE id = ? AND user_id = ?
         RETURNING id, date, pgn, result, player_color, bot_strength, coach_messages, move_history_json`,
      )
      .bind(...values, gameId, userId)
      .first<GameRow>();

    return row ? toSavedGame(row) : null;
  }

  async function deleteGame(userId: string, gameId: string): Promise<boolean> {
    const result = await db
      .prepare('DELETE FROM games WHERE id = ? AND user_id = ?')
      .bind(gameId, userId)
      .run();

    return (result.meta?.changes ?? 0) > 0;
  }

  return {
    list,
    get,
    save,
    patch,
    delete: deleteGame,
  };
}
