import { getCurrentUser } from '@/server/auth/currentUser';
import { withDb } from '@/server/db/client';
import { gamesRepository } from '@/server/repositories/games';
import type { TacticalPuzzle } from '@/constants/puzzles';
import { extractBlunderDrills } from '@/utils/blunderDrills';

import { TacticsClient } from './TacticsClient';

export const dynamic = 'force-dynamic';

export default async function TacticsPage() {
  let blunderDrills: TacticalPuzzle[] = [];

  try {
    const user = await getCurrentUser();
    if (user) {
      const games = await withDb((db) => gamesRepository(db).list(user.id));
      blunderDrills = extractBlunderDrills(games);
    }
  } catch {
    blunderDrills = [];
  }

  return <TacticsClient blunderDrills={blunderDrills} />;
}
