import Link from 'next/link';
import type { Route } from 'next';

import {
  ArrowRightIcon,
  SlidersIcon,
  TacticsIcon,
} from '@/components/web/ClubIcons';
import { getOpeningName } from '@/constants/openings';
import { getCurrentUser } from '@/server/auth/currentUser';
import { withDb } from '@/server/db/client';
import { gamesRepository } from '@/server/repositories/games';
import type { SavedGame } from '@/types/chess';

import { HomeClient } from './HomeClient';
import styles from './page.module.css';

export const dynamic = 'force-dynamic';

const resultLabels: Record<SavedGame['result'], string> = {
  win: 'Win',
  loss: 'Loss',
  draw: 'Draw',
};

function formatDate(timestamp: number) {
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
  }).format(new Date(timestamp));
}

function getWinStreak(games: SavedGame[]): number {
  let streak = 0;
  for (const game of games) {
    if (game.result !== 'win') {
      break;
    }
    streak += 1;
  }
  return streak;
}

function getGameTitle(game: SavedGame): string {
  const opening = getOpeningName(game.moveHistory.map((move) => move.san));
  if (opening) {
    return opening;
  }
  return game.playerColor === 'w' ? 'White match' : 'Black match';
}

export default async function Page() {
  let games: SavedGame[] = [];

  try {
    const user = await getCurrentUser();
    if (user) {
      games = await withDb((db) => gamesRepository(db).list(user.id));
    }
  } catch {
    games = [];
  }

  const totalGames = games.length;
  const wins = games.filter((game) => game.result === 'win').length;
  const winRate = totalGames > 0 ? `${Math.round((wins / totalGames) * 100)}%` : '—';
  const winStreak = totalGames > 0 ? String(getWinStreak(games)) : '0';
  const recentGames = games.slice(0, 5);

  return (
    <section className={styles.club} aria-labelledby="home-title">
      <div className={styles.grid}>
        <div className={styles.leadColumn}>
          <header className={styles.hero}>
            <h1 id="home-title">Quiet focus for every move.</h1>
            <p>
              Play against Stockfish with real-time board grounding and Gemini AI
              coaching tailored to your level.
            </p>
          </header>

          <HomeClient />

          <div className={styles.shortcuts}>
            <Link className={styles.shortcutLink} href="/tactics">
              <TacticsIcon height={16} width={16} />
              <div>
                <strong>Tactics &amp; Openings</strong>
                <span>Review candidate habits &amp; opening shapes</span>
              </div>
              <ArrowRightIcon height={15} width={15} />
            </Link>
            <Link className={styles.shortcutLink} href="/settings">
              <SlidersIcon height={16} width={16} />
              <div>
                <strong>Coach &amp; Board</strong>
                <span>Configure Gemini model, effort &amp; board theme</span>
              </div>
              <ArrowRightIcon height={15} width={15} />
            </Link>
          </div>
        </div>

        <aside className={styles.archiveColumn} aria-label="Club record and recent games">
          <div className={styles.recordCard}>
            <div className={styles.cardHeader}>
              <h2>Your record</h2>
              <Link href="/history">All history</Link>
            </div>
            <dl className={styles.stats}>
              <div>
                <dt>Matches</dt>
                <dd>{totalGames}</dd>
              </div>
              <div>
                <dt>Win rate</dt>
                <dd>{winRate}</dd>
              </div>
              <div>
                <dt>Win streak</dt>
                <dd>{winStreak}</dd>
              </div>
            </dl>
          </div>

          <div className={styles.recentCard}>
            <div className={styles.cardHeader}>
              <h2>Recent matches</h2>
              <span>{recentGames.length} shown</span>
            </div>

            {recentGames.length > 0 ? (
              <div className={styles.gameList}>
                {recentGames.map((game) => (
                  <Link
                    className={styles.gameRow}
                    href={`/analysis/${game.id}` as Route}
                    key={game.id}
                  >
                    <div className={styles.gameInfo}>
                      <strong>{getGameTitle(game)}</strong>
                      <span>
                        Level {game.botStrength} · {game.moveHistory.length}{' '}
                        {game.moveHistory.length === 1 ? 'move' : 'moves'} ·{' '}
                        {formatDate(game.date)}
                      </span>
                    </div>
                    <span className={styles.resultBadge} data-result={game.result}>
                      {resultLabels[game.result]}
                    </span>
                  </Link>
                ))}
              </div>
            ) : (
              <div className={styles.emptyArchive}>
                <p>No matches recorded yet.</p>
                <span>Finish a game on the study board to unlock accuracy tracking and AI review.</span>
              </div>
            )}
          </div>
        </aside>
      </div>
    </section>
  );
}
