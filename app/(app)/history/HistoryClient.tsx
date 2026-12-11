'use client';

import Link from 'next/link';
import type { Route } from 'next';
import { useEffect } from 'react';

import { useHistoryStore } from '@/client/stores/historyStore';
import { ArrowRightIcon } from '@/components/web/ClubIcons';
import { getOpeningName } from '@/constants/openings';
import type { SavedGame } from '@/types/chess';

import styles from './history.module.css';

const resultCopy: Record<SavedGame['result'], string> = {
  win: 'Win',
  loss: 'Loss',
  draw: 'Draw',
};

function formatDate(timestamp: number) {
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(timestamp));
}

function formatMoveCount(game: SavedGame) {
  const count = game.moveHistory.length;
  return `${count} ${count === 1 ? 'ply' : 'plies'}`;
}

function gameLabel(game: SavedGame) {
  const opening = getOpeningName(game.moveHistory.map((move) => move.san));
  if (opening) {
    return opening;
  }
  return game.playerColor === 'w' ? 'White match' : 'Black match';
}

function analysisHref(gameId: string) {
  return `/analysis/${gameId}` as Route;
}

function GameRow({ game }: { game: SavedGame }) {
  return (
    <Link className={styles.gameRow} href={analysisHref(game.id)}>
      <div className={styles.gameMain}>
        <span className={styles.result} data-result={game.result}>
          {resultCopy[game.result]}
        </span>
        <div className={styles.gameText}>
          <strong>{gameLabel(game)}</strong>
          <span>
            Level {game.botStrength} · {formatMoveCount(game)} · {formatDate(game.date)}
          </span>
        </div>
      </div>
      <span className={styles.chevron} aria-hidden="true">
        <ArrowRightIcon height={16} width={16} />
      </span>
    </Link>
  );
}

export function HistoryClient() {
  const games = useHistoryStore((state) => state.games);
  const isLoading = useHistoryStore((state) => state.isLoading);
  const error = useHistoryStore((state) => state.error);
  const loadGames = useHistoryStore((state) => state.loadGames);

  useEffect(() => {
    void loadGames();
  }, [loadGames]);

  return (
    <section className={styles.page} aria-labelledby="history-title">
      <header className={styles.header}>
        <div>
          <h1 id="history-title">Match history</h1>
          <p className={styles.subtitle}>
            Open any completed match to inspect accuracy graphs, move quality, and Gemini game reviews.
          </p>
        </div>
        <span className={styles.count}>{games.length} saved</span>
      </header>

      {error ? (
        <div className={styles.errorNotice} role="alert">
          {error}
        </div>
      ) : null}

      {isLoading && games.length === 0 ? (
        <div className={styles.notice}>Loading saved matches…</div>
      ) : null}

      {!isLoading && games.length === 0 && !error ? (
        <div className={styles.empty}>
          <div>
            <h2>No saved matches yet.</h2>
            <p>Complete a game on the study board to unlock move review and coach memory.</p>
          </div>
          <Link className={styles.primaryAction} href="/play">
            Start a match
          </Link>
        </div>
      ) : null}

      {games.length > 0 ? (
        <div className={styles.list} aria-label="Saved games">
          {games.map((game) => (
            <GameRow game={game} key={game.id} />
          ))}
        </div>
      ) : null}
    </section>
  );
}
