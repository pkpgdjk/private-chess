import Image from 'next/image';
import Link from 'next/link';
import type { Route } from 'next';

import { LogoutButton } from '@/components/web/LogoutButton';
import { getOpeningName } from '@/constants/openings';
import { getCurrentUser } from '@/server/auth/currentUser';
import { withDb } from '@/server/db/client';
import { gamesRepository } from '@/server/repositories/games';
import type { SavedGame } from '@/types/chess';

import { HomeClient } from './HomeClient';
import styles from './page.module.css';

export const dynamic = 'force-dynamic';

const menuLinks = [
  { href: '/play', label: 'Continue', icon: '↗' },
  { href: '/tactics', label: 'Tactics', icon: '♞' },
  { href: '/settings', label: 'Settings', icon: '⚙' },
  { href: '/history', label: 'History', icon: '↺' },
] as const;

const resultLabels: Record<SavedGame['result'], string> = {
  win: 'Win',
  loss: 'Loss',
  draw: 'Draw',
};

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
  return getOpeningName(game.moveHistory.map((move) => move.san)) ?? 'Midnight Meow';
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
  const recentGames = games.slice(0, 3);

  return (
    <section className={styles.home} aria-labelledby="home-title">
      <div className={styles.brandRow}>
        <Image
          alt=""
          aria-hidden="true"
          height={600}
          loading="eager"
          priority
          src="/assets/logo-v3.webp"
          unoptimized
          width={360}
        />
        <div>
          <strong>Purrmate</strong>
          <span>Chess for everyone</span>
        </div>
        <div className={styles.homeActions}>
          <LogoutButton />
        </div>
      </div>

      <div className={styles.hero}>
        <div className={styles.copy}>
          <h1 id="home-title">
            <span>Cute</span> moves.
            <br />
            <span>Clever</span> victories.
          </h1>
          <p>A cozy chess experience with Stockfish and Gemini coaching tailored to your level.</p>
        </div>

        <Image
          alt=""
          aria-hidden="true"
          className={styles.heroPiece}
          height={600}
          loading="eager"
          priority
          src="/assets/logo-v3.webp"
          unoptimized
          width={360}
        />

        <div className={styles.startPanel}>
          <HomeClient />
        </div>

        <nav className={styles.menu} aria-label="Home shortcuts">
          {menuLinks.map((item) => (
            <Link className={styles.menuLink} href={item.href} key={item.href}>
              <span>{item.icon}</span>
              {item.label}
            </Link>
          ))}
        </nav>
      </div>

      <section className={styles.recent} aria-label="Recent games and stats">
        <div className={styles.recentList}>
          <div className={styles.sectionTitle}>
            <p className="eyebrow">Recent Games</p>
            <Link href="/history">View all</Link>
          </div>
          {recentGames.length > 0 ? (
            recentGames.map((game) => (
              <Link
                className={styles.gameRow}
                href={`/analysis/${game.id}` as Route}
                key={game.id}
              >
                <span>{getGameTitle(game)}</span>
                <small>
                  {game.moveHistory.length} {game.moveHistory.length === 1 ? 'ply' : 'plies'} · Level {game.botStrength}
                </small>
                <strong
                  data-draw={game.result === 'draw' ? 'true' : undefined}
                  data-loss={game.result === 'loss' ? 'true' : undefined}
                >
                  {resultLabels[game.result]}
                </strong>
              </Link>
            ))
          ) : (
            <Link className={styles.gameRow} href="/play">
              <span>Ready when you are</span>
              <small>Finish a match vs Midnight Meow to see game history &amp; AI review</small>
              <strong>Play</strong>
            </Link>
          )}
        </div>
        <div className={styles.stats}>
          <div>
            <strong>{totalGames}</strong>
            <span>Matches</span>
          </div>
          <div>
            <strong>{winStreak}</strong>
            <span>Win Streak</span>
          </div>
          <div>
            <strong>{winRate}</strong>
            <span>Win Rate</span>
          </div>
        </div>
      </section>
    </section>
  );
}
