import type { D1Database } from '@/server/db/types';
import type { MoveNode } from '@/types/chess';
import { deriveCoachMemoryUpdates } from '@/utils/learning';

export interface CoachMemoryEntry {
  id: string;
  label: string;
  detail: string;
  severity: 'low' | 'medium' | 'high';
  count: number;
  lastSeen: number;
}

type CoachMemoryRow = {
  memory_key: string;
  label: string;
  detail: string;
  severity: CoachMemoryEntry['severity'];
  count: number;
  last_seen: number;
};

function toCoachMemoryEntry(row: CoachMemoryRow): CoachMemoryEntry {
  return {
    id: row.memory_key,
    label: row.label,
    detail: row.detail,
    severity: row.severity,
    count: row.count,
    lastSeen: row.last_seen,
  };
}

export function coachMemoryRepository(db: D1Database) {
  async function list(userId: string): Promise<CoachMemoryEntry[]> {
    const { results } = await db
      .prepare(
        `SELECT memory_key, label, detail, severity, count, last_seen
         FROM coach_memory
         WHERE user_id = ?
         ORDER BY count DESC, last_seen DESC
         LIMIT 100`,
      )
      .bind(userId)
      .all<CoachMemoryRow>();

    return results.map(toCoachMemoryEntry);
  }

  async function recordGame(
    userId: string,
    history: MoveNode[],
    playerColor: 'w' | 'b',
  ): Promise<CoachMemoryEntry[]> {
    const updates = deriveCoachMemoryUpdates(history, playerColor);

    if (updates.length > 0) {
      const nowIso = new Date().toISOString();
      const lastSeen = Date.now();
      const statement = db.prepare(
        `INSERT INTO coach_memory (
           id,
           user_id,
           memory_key,
           label,
           detail,
           severity,
           count,
           last_seen,
           created_at,
           updated_at
         )
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(user_id, memory_key) DO UPDATE SET
           label = excluded.label,
           detail = excluded.detail,
           severity = excluded.severity,
           count = coach_memory.count + excluded.count,
           last_seen = excluded.last_seen,
           updated_at = excluded.updated_at`,
      );

      await db.batch(
        updates.map((update) =>
          statement.bind(
            globalThis.crypto.randomUUID(),
            userId,
            update.id,
            update.label,
            update.detail,
            update.severity,
            update.count,
            lastSeen,
            nowIso,
            nowIso,
          ),
        ),
      );
    }

    return list(userId);
  }

  async function clear(userId: string): Promise<number> {
    const result = await db
      .prepare('DELETE FROM coach_memory WHERE user_id = ?')
      .bind(userId)
      .run();

    return result.meta?.changes ?? 0;
  }

  return {
    list,
    recordGame,
    clear,
  };
}
