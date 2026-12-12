'use client';

import { Chess } from 'chess.js';
import Link from 'next/link';
import type { Route } from 'next';
import { useEffect, useMemo, useRef, useState } from 'react';

import { apiJson } from '@/client/api';
import { ChessBoard } from '@/components/web/board/ChessBoard';
import { EvalBar } from '@/components/web/board/EvalBar';
import { useSettingsStore } from '@/client/stores/settingsStore';
import { getCompatibleCoachModel, hasProviderApiKey } from '@/constants/coach';
import { getOpeningName } from '@/constants/openings';
import { getMoveQuality } from '@/engine/chessLogic';
import { evaluatePosition } from '@/engine/stockfishAnalyzer';
import { StockfishWorkerClient } from '@/engine/stockfishWorkerClient';
import type { GameStoryResponse, MoveNode, MoveQuality, SavedGame, Settings } from '@/types/chess';
import {
  buildLocalGameReview,
  coerceGameReview,
  isUnavailableGameReview,
} from '@/utils/gameReview';
import {
  buildAccuracyPoints,
  deriveCoachMemoryUpdates,
} from '@/utils/learning';

import styles from './analysis.module.css';

type GameResponse = {
  game: SavedGame;
};

type AiReviewState = {
  status: 'idle' | 'loading' | 'ready' | 'error';
  result: GameStoryResponse | null;
  error: string | null;
};

type AnalysisClientProps = {
  gameId: string;
};

const START_FEN = new Chess().fen();
const noopSquareHandler = () => undefined;

const resultCopy: Record<SavedGame['result'], string> = {
  win: 'Win',
  loss: 'Loss',
  draw: 'Draw',
};

const qualityCopy: Record<MoveQuality, string> = {
  brilliant: 'Brilliant',
  excellent: 'Excellent',
  good: 'Good',
  inaccuracy: 'Inaccuracy',
  mistake: 'Mistake',
  blunder: 'Blunder',
};

function formatDate(timestamp: number) {
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(timestamp));
}

function formatColor(color: SavedGame['playerColor']) {
  return color === 'w' ? 'White' : 'Black';
}

function formatEval(value: number | null) {
  if (value === null) {
    return 'n/a';
  }

  const pawns = value / 100;
  return `${pawns > 0 ? '+' : ''}${pawns.toFixed(1)}`;
}

function getAverageAccuracy(game: SavedGame) {
  const points = buildAccuracyPoints(game.moveHistory, game.playerColor);

  if (points.length === 0) {
    return null;
  }

  return Math.round(
    points.reduce((sum, point) => sum + point.score, 0) / points.length,
  );
}

function getMoveLabel(move: MoveNode) {
  return `${move.moveNumber}${move.player === 'w' ? '.' : '...'} ${move.san}`;
}

function getCheckKingSquare(fen: string): string | null {
  try {
    const chess = new Chess(fen);
    if (!chess.isCheck()) {
      return null;
    }
    const turn = chess.turn();
    for (const row of chess.board()) {
      for (const cell of row) {
        if (cell && cell.type === 'k' && cell.color === turn) {
          return cell.square;
        }
      }
    }
  } catch {
    return null;
  }
  return null;
}

function getLearningNotes(game: SavedGame) {
  return game.moveHistory
    .filter((move) => move.player === game.playerColor)
    .flatMap((move) => {
      const notes = [
        move.aiShortCommentary,
        move.aiCommentary,
        move.botReplyExplanation,
      ].filter((note): note is string => Boolean(note?.trim()));

      return notes.map((note) => ({
        id: `${move.moveNumber}-${move.player}-${move.san}-${note}`,
        moveLabel: getMoveLabel(move),
        note,
      }));
    })
    .slice(0, 8);
}

function Summary({ game }: { game: SavedGame }) {
  const accuracy = getAverageAccuracy(game);

  return (
    <div className={styles.summaryGrid}>
      <div className={styles.stat}>
        <span>Result</span>
        <strong>{resultCopy[game.result]}</strong>
      </div>
      <div className={styles.stat}>
        <span>Accuracy</span>
        <strong>{accuracy === null ? 'n/a' : `${accuracy}%`}</strong>
      </div>
      <div className={styles.stat}>
        <span>Bot</span>
        <strong>Level {game.botStrength}</strong>
      </div>
      <div className={styles.stat}>
        <span>Moves</span>
        <strong>{game.moveHistory.length}</strong>
      </div>
    </div>
  );
}

function AccuracyGraph({ game }: { game: SavedGame }) {
  const points = buildAccuracyPoints(game.moveHistory, game.playerColor);

  if (points.length === 0) {
    return (
      <div className={styles.emptyPanel}>
        Accuracy appears after analyzed player moves.
      </div>
    );
  }

  return (
    <div className={styles.graph} aria-label="Accuracy by player move">
      {points.map((point) => (
        <div className={styles.barWrap} key={point.moveIndex}>
          <div
            className={styles.bar}
            data-quality={point.quality ?? 'unknown'}
            style={{ height: `${Math.max(point.score, 8)}%` }}
            title={`${point.moveNumber}. ${point.san}: ${point.score}%`}
          />
        </div>
      ))}
    </div>
  );
}

function EvalChart({
  moves,
  activePly,
  onSelectPly,
}: {
  moves: MoveNode[];
  activePly: number;
  onSelectPly: (ply: number) => void;
}) {
  const hasAnyEval = moves.some((move) => typeof move.evalAfter === 'number');
  if (!hasAnyEval || moves.length === 0) {
    return (
      <div className={styles.emptyPanel}>
        Run Stockfish analysis or play with live engine eval to plot the advantage curve.
      </div>
    );
  }

  const width = 640;
  const height = 140;
  const clampCp = (cp: number) => Math.max(-600, Math.min(600, cp));
  const toY = (cp: number) => height / 2 - (clampCp(cp) / 600) * (height / 2 - 10);

  const points = moves.reduce<Array<{
    ply: number;
    label: string;
    cp: number;
    x: number;
    y: number;
    quality: MoveQuality | null;
  }>>((acc, move, idx) => {
    const prevCp = acc.length > 0 ? acc[acc.length - 1].cp : 20;
    const cp =
      typeof move.evalAfter === 'number'
        ? move.evalAfter
        : typeof move.evalBefore === 'number'
          ? move.evalBefore
          : prevCp;
    const x = moves.length === 1 ? width / 2 : (idx / (moves.length - 1)) * width;
    acc.push({
      ply: idx + 1,
      label: getMoveLabel(move),
      cp,
      x,
      y: toY(cp),
      quality: move.quality,
    });
    return acc;
  }, []);

  const linePath = points.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
  const areaPath = `${linePath} L${points.at(-1)!.x.toFixed(1)},${(height / 2).toFixed(1)} L${points[0].x.toFixed(1)},${(height / 2).toFixed(1)} Z`;
  const activePoint = activePly > 0 ? points[activePly - 1] ?? null : null;

  return (
    <div className={styles.evalChartWrap}>
      <svg
        aria-label="Evaluation advantage chart"
        className={styles.evalChart}
        viewBox={`0 0 ${width} ${height}`}
      >
        <defs>
          <linearGradient id="purrEvalArea" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor="rgba(245, 224, 220, 0.36)" />
            <stop offset="50%" stopColor="rgba(203, 166, 247, 0.12)" />
            <stop offset="100%" stopColor="rgba(137, 180, 250, 0.28)" />
          </linearGradient>
        </defs>
        <line
          stroke="rgba(205, 214, 244, 0.2)"
          strokeDasharray="4 4"
          strokeWidth="1"
          x1="0"
          x2={width}
          y1={height / 2}
          y2={height / 2}
        />
        <path d={areaPath} fill="url(#purrEvalArea)" />
        <path
          d={linePath}
          fill="none"
          stroke="#cba6f7"
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth="2.5"
        />
        {points.map((pt) => {
          const isBlunder = pt.quality === 'blunder' || pt.quality === 'mistake';
          return (
            <circle
              className={styles.evalPointHit}
              cx={pt.x}
              cy={pt.y}
              fill={isBlunder ? '#f38ba8' : 'transparent'}
              key={pt.ply}
              onClick={() => onSelectPly(pt.ply)}
              r={isBlunder ? 4.5 : 8}
              stroke={isBlunder ? '#1e1e2e' : 'none'}
              strokeWidth="1.5"
            >
              <title>{`${pt.label}: ${formatEval(pt.cp)}`}</title>
            </circle>
          );
        })}
        {activePoint ? (
          <circle
            cx={activePoint.x}
            cy={activePoint.y}
            fill="#f5c2e7"
            r="5.5"
            stroke="#1e1e2e"
            strokeWidth="2"
          />
        ) : null}
      </svg>
    </div>
  );
}

function MoveList({
  moves,
  activePly,
  onSelectPly,
}: {
  moves: MoveNode[];
  activePly: number;
  onSelectPly: (ply: number) => void;
}) {
  if (moves.length === 0) {
    return <div className={styles.emptyPanel}>No moves were saved.</div>;
  }

  return (
    <ol className={styles.moveList}>
      {moves.map((move, index) => (
        <li
          className={styles.moveItem}
          data-active={activePly === index + 1 ? 'true' : undefined}
          key={`${move.moveNumber}-${move.player}-${index}`}
        >
          <button
            className={styles.moveButton}
            onClick={() => onSelectPly(index + 1)}
            type="button"
          >
            <div>
              <strong>{getMoveLabel(move)}</strong>
              <span>Eval {formatEval(move.evalAfter)}</span>
            </div>
            {move.quality ? (
              <span className={styles.quality} data-quality={move.quality}>
                {qualityCopy[move.quality]}
              </span>
            ) : null}
          </button>
        </li>
      ))}
    </ol>
  );
}

function LearningNotes({ game }: { game: SavedGame }) {
  const updates = deriveCoachMemoryUpdates(game.moveHistory, game.playerColor);
  const notes = getLearningNotes(game);

  if (updates.length === 0 && notes.length === 0 && !game.coachMessages.trim()) {
    return (
      <div className={styles.emptyPanel}>
        Coach notes will appear here after analyzed moves.
      </div>
    );
  }

  return (
    <div className={styles.notes}>
      {updates.map((update) => (
        <article className={styles.memoryCard} data-severity={update.severity} key={update.id}>
          <div>
            <strong>{update.label}</strong>
            <span>{update.count} signal{update.count === 1 ? '' : 's'}</span>
          </div>
          <p>{update.detail}</p>
        </article>
      ))}

      {game.coachMessages.trim() ? (
        <article className={styles.coachMessage}>
          <strong>Coach summary</strong>
          <p>{game.coachMessages}</p>
        </article>
      ) : null}

      {notes.map((note) => (
        <article className={styles.coachMessage} key={note.id}>
          <strong>{note.moveLabel}</strong>
          <p>{note.note}</p>
        </article>
      ))}
    </div>
  );
}

export function canRunAiGameReview(settings: Settings) {
  return hasProviderApiKey(settings);
}

export function AiGameReviewPanel({
  game,
  hasProviderKey,
  isSettingsLoading,
  onAnalyze,
  review,
}: {
  game: SavedGame;
  hasProviderKey: boolean;
  isSettingsLoading: boolean;
  onAnalyze: () => void;
  review: AiReviewState;
}) {
  const isBusy = review.status === 'loading';

  return (
    <section className={styles.panel} aria-labelledby="ai-review-title">
      <div className={styles.sectionTitle}>
        <p className="eyebrow">AI Coach</p>
        <h2 id="ai-review-title">Move-by-move review</h2>
      </div>
      <p className={styles.aiReviewIntro}>
        Ask the coach to read all {game.moveHistory.length} moves, explain the
        turning points, and give you one clear training focus.
      </p>
      <button
        className={styles.aiReviewButton}
        disabled={isBusy || isSettingsLoading}
        onClick={onAnalyze}
        type="button"
      >
        {isBusy ? 'Thinking…' : review.result ? 'Refresh AI analysis' : 'AI analyze game'}
      </button>
      {!hasProviderKey ? (
        <p className={styles.aiReviewHint}>
          Save an API key for the selected provider in Settings to use AI review.
        </p>
      ) : null}
      {review.error ? (
        <p className={styles.aiReviewError} role="alert">
          {review.error}
        </p>
      ) : null}
      {review.status === 'idle' && !review.result ? (
        <div className={styles.emptyPanel}>
          No AI review yet. Run analysis when you want deeper coaching for this game.
        </div>
      ) : null}
      {review.result ? (
        <article className={styles.aiReview}>
          <h3>{review.result.title}</h3>
          <p>{review.result.overallAdvice}</p>
          <div className={styles.aiReviewColumns}>
            <div>
              <strong>Strengths</strong>
              <ul>
                {review.result.playerStrengths.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </div>
            <div>
              <strong>Training focus</strong>
              <ul>
                {review.result.playerWeaknesses.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </div>
          </div>
          <div className={styles.aiReviewPhases}>
            {review.result.phases.map((phase) => (
              <section key={phase.phase}>
                <strong>{phase.phase}</strong>
                <p>{phase.summary}</p>
                {phase.keyMoves.length > 0 ? (
                  <ol>
                    {phase.keyMoves.map((move) => (
                      <li key={`${phase.phase}-${move.moveNumber}-${move.san}`}>
                        <span>{move.moveNumber}. {move.san}</span>
                        {move.explanation}
                      </li>
                    ))}
                  </ol>
                ) : null}
              </section>
            ))}
          </div>
        </article>
      ) : null}
    </section>
  );
}

export function AnalysisClient({ gameId }: AnalysisClientProps) {
  const [game, setGame] = useState<SavedGame | null>(null);
  const [plyIndex, setPlyIndex] = useState(0);
  const [replayFlipped, setReplayFlipped] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [stockfishSupported, setStockfishSupported] = useState(false);
  const [backfillProgress, setBackfillProgress] = useState<{ done: number; total: number } | null>(null);
  const [backfillError, setBackfillError] = useState<string | null>(null);
  const [aiReview, setAiReview] = useState<AiReviewState>({
    status: 'idle',
    result: null,
    error: null,
  });
  const settings = useSettingsStore((state) => state.settings);
  const isSettingsLoading = useSettingsStore((state) => state.isLoading);
  const loadSettings = useSettingsStore((state) => state.loadSettings);
  const backfillRunRef = useRef(0);

  useEffect(() => {
    void loadSettings();
    setStockfishSupported(StockfishWorkerClient.isSupported());
    const currentRun = backfillRunRef;
    return () => {
      currentRun.current += 1;
    };
  }, [loadSettings]);

  useEffect(() => {
    let isMounted = true;

    async function loadGame() {
      setIsLoading(true);
      setError(null);
      setGame(null);
      setAiReview({ status: 'idle', result: null, error: null });

      try {
        const { game: loadedGame } = await apiJson<GameResponse>(
          `/api/games/${gameId}`,
        );

        if (isMounted) {
          setGame(loadedGame);
          setPlyIndex(loadedGame.moveHistory.length);
          setReplayFlipped(loadedGame.playerColor === 'b');
        }
      } catch (loadError) {
        if (isMounted) {
          setError(
            loadError instanceof Error
              ? loadError.message
              : 'Failed to load game',
          );
        }
      } finally {
        if (isMounted) {
          setIsLoading(false);
        }
      }
    }

    void loadGame();

    return () => {
      isMounted = false;
    };
  }, [gameId]);

  useEffect(() => {
    if (!game) {
      return;
    }

    const totalPlies = game.moveHistory.length;
    const onKeyDown = (event: KeyboardEvent) => {
      const tag = (event.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
        return;
      }

      if (event.key === 'ArrowLeft') {
        event.preventDefault();
        setPlyIndex((current) => Math.max(0, current - 1));
      } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        setPlyIndex((current) => Math.min(totalPlies, current + 1));
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [game]);

  const openingName = useMemo(
    () => (game ? getOpeningName(game.moveHistory.map((move) => move.san)) : null),
    [game],
  );
  const openingMoves = useMemo(
    () => game?.moveHistory.slice(0, 6).map((move) => move.san).join(' ') ?? '',
    [game],
  );
  const hasProviderKey = canRunAiGameReview(settings);

  const currentMove = game && plyIndex > 0 ? game.moveHistory[plyIndex - 1] ?? null : null;
  const replayFen = currentMove?.fen ?? START_FEN;
  const replayLastMove = currentMove && currentMove.uci.length >= 4
    ? { from: currentMove.uci.slice(0, 2), to: currentMove.uci.slice(2, 4) }
    : null;
  const replayCheckSquare = useMemo(() => getCheckKingSquare(replayFen), [replayFen]);
  const isReplayPlayable = useMemo(() => {
    try {
      return !new Chess(replayFen).isGameOver();
    } catch {
      return false;
    }
  }, [replayFen]);
  const hasMissingEvals = useMemo(
    () => Boolean(game?.moveHistory.some((move) => move.evalAfter === null)),
    [game],
  );
  const totalPlies = game?.moveHistory.length ?? 0;

  const runStockfishBackfill = async () => {
    if (!game || backfillProgress || !StockfishWorkerClient.isSupported()) {
      return;
    }

    const runId = ++backfillRunRef.current;
    const moves = [...game.moveHistory];
    const total = moves.length;
    setBackfillError(null);
    setBackfillProgress({ done: 0, total });

    try {
      let prevFen = START_FEN;
      let prevEval = await evaluatePosition(prevFen, { movetimeMs: 120, timeoutMs: 500 });
      const updatedMoves: MoveNode[] = [];

      for (let i = 0; i < moves.length; i += 1) {
        if (backfillRunRef.current !== runId) {
          return;
        }

        const move = moves[i];
        const afterEval = await evaluatePosition(move.fen, { movetimeMs: 140, timeoutMs: 500 });

        if (backfillRunRef.current !== runId) {
          return;
        }

        const evalBefore = move.evalBefore ?? prevEval.evalCp;
        const evalAfter = move.evalAfter ?? afterEval.evalCp;
        const evalChange =
          evalBefore !== null && evalAfter !== null
            ? evalAfter - evalBefore
            : move.evalChange;
        const quality =
          evalBefore !== null && evalAfter !== null
            ? getMoveQuality(evalBefore, evalAfter, move.player)
            : move.quality;

        updatedMoves.push({
          ...move,
          evalBefore,
          evalAfter,
          evalChange,
          quality,
          stockfishBestMove: move.stockfishBestMove ?? prevEval.bestMoveSan,
          stockfishBestLine: move.stockfishBestLine ?? prevEval.bestLineSan,
        });

        prevFen = move.fen;
        prevEval = afterEval;
        setBackfillProgress({ done: i + 1, total });
      }

      if (backfillRunRef.current !== runId) {
        return;
      }

      const { game: patchedGame } = await apiJson<GameResponse>(`/api/games/${game.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ moveHistory: updatedMoves }),
      });

      if (backfillRunRef.current === runId) {
        setGame(patchedGame);
      }
    } catch (err) {
      if (backfillRunRef.current === runId) {
        setBackfillError(err instanceof Error ? err.message : 'Stockfish analysis failed');
      }
    } finally {
      if (backfillRunRef.current === runId) {
        setBackfillProgress(null);
      }
    }
  };

  const runAiReview = async () => {
    if (!game) {
      return;
    }

    const localReview = buildLocalGameReview({
      history: game.moveHistory,
      playerColor: game.playerColor,
      result: game.result,
      botStrength: game.botStrength,
    }, settings.coachLanguage);

    if (!hasProviderKey) {
      setAiReview({
        status: 'error',
        result: localReview,
        error: 'AI review needs a saved API key for the selected provider.',
      });
      return;
    }

    setAiReview({ status: 'loading', result: null, error: null });

    try {
      const { result } = await apiJson<{ result: GameStoryResponse }>('/api/coach/game-story', {
        method: 'POST',
        body: JSON.stringify({
          botStrength: game.botStrength,
          moveHistory: game.moveHistory,
          language: settings.coachLanguage,
          playerColor: game.playerColor,
          provider: settings.coachProvider,
          model: getCompatibleCoachModel(settings),
          result: game.result,
          effort: settings.coachEffort,
        }),
      });
      const usedLocalFallback = isUnavailableGameReview(result);

      setAiReview({
        status: usedLocalFallback ? 'error' : 'ready',
        result: coerceGameReview(result, {
          history: game.moveHistory,
          playerColor: game.playerColor,
          result: game.result,
          botStrength: game.botStrength,
        }, settings.coachLanguage),
        error: usedLocalFallback
          ? 'AI returned an unusable review, so this is local coaching from your saved moves.'
          : null,
      });
    } catch (reviewError) {
      setAiReview({
        status: 'error',
        result: localReview,
        error: reviewError instanceof Error
          ? reviewError.message
          : 'AI review failed. Showing local coaching instead.',
      });
    }
  };

  return (
    <section className={styles.page} aria-labelledby="analysis-title">
      <header className={styles.header}>
        <div>
          <p className="eyebrow">Analysis</p>
          <h1 id="analysis-title">{openingName ?? 'Game review'}</h1>
          {game ? (
            <p>
              {formatDate(game.date)} · Played {formatColor(game.playerColor)}
            </p>
          ) : null}
        </div>
        <Link className={styles.backLink} href="/history">
          History
        </Link>
      </header>

      {isLoading ? <div className={styles.panel}>Loading game...</div> : null}

      {error ? (
        <div className={styles.panel} role="alert">
          <strong>Could not load this game.</strong>
          <p>{error}</p>
        </div>
      ) : null}

      {game ? (
        <div className={styles.layout}>
          <section className={styles.panel} aria-label="Game summary">
            <Summary game={game} />
            {openingMoves ? <p className={styles.pgnPreview}>{openingMoves}</p> : null}
          </section>

          <section className={styles.panel} aria-labelledby="replay-title">
            <div className={styles.sectionTitle}>
              <p className="eyebrow">Board Replay</p>
              <h2 id="replay-title">
                {currentMove
                  ? `${getMoveLabel(currentMove)} (${plyIndex}/${totalPlies})`
                  : `Starting position (0/${totalPlies})`}
              </h2>
            </div>

            <div className={styles.replayWrap}>
              <EvalBar evalCp={currentMove?.evalAfter ?? null} />
              <ChessBoard
                boardTheme={settings.boardTheme}
                checkSquare={replayCheckSquare}
                fen={replayFen}
                flipped={replayFlipped}
                focusSquares={currentMove?.focusSquares ?? []}
                interactive={false}
                lastMove={replayLastMove}
                legalMoves={[]}
                onMove={noopSquareHandler}
                onSelectSquare={noopSquareHandler}
                pieceSet={settings.pieceSet}
                selectedSquare={null}
                showCoordinates={settings.boardCoordinates}
              />

              <div className={styles.replayControls} aria-label="Replay controls">
                <button
                  disabled={plyIndex <= 0}
                  onClick={() => setPlyIndex(0)}
                  type="button"
                >
                  ⏮ Start
                </button>
                <button
                  disabled={plyIndex <= 0}
                  onClick={() => setPlyIndex((current) => Math.max(0, current - 1))}
                  type="button"
                >
                  ◀ Prev
                </button>
                <button
                  disabled={plyIndex >= totalPlies}
                  onClick={() => setPlyIndex((current) => Math.min(totalPlies, current + 1))}
                  type="button"
                >
                  Next ▶
                </button>
                <button
                  disabled={plyIndex >= totalPlies}
                  onClick={() => setPlyIndex(totalPlies)}
                  type="button"
                >
                  End ⏭
                </button>
                <button
                  aria-pressed={replayFlipped}
                  onClick={() => setReplayFlipped((flipped) => !flipped)}
                  type="button"
                >
                  Flip
                </button>
              </div>

              <div className={styles.replayUtilityRow}>
                {isReplayPlayable ? (
                  <Link
                    className={styles.practiceLink}
                    href={`/play?fen=${encodeURIComponent(replayFen)}&color=${game.playerColor}` as Route}
                  >
                    Practice from here ↗
                  </Link>
                ) : null}
                {hasMissingEvals && stockfishSupported ? (
                  <button
                    className={styles.stockfishBtn}
                    disabled={Boolean(backfillProgress)}
                    onClick={() => void runStockfishBackfill()}
                    type="button"
                  >
                    {backfillProgress
                      ? `Analyzing ${backfillProgress.done}/${backfillProgress.total}…`
                      : 'Analyze with Stockfish'}
                  </button>
                ) : null}
              </div>

              {backfillError ? (
                <p className={styles.aiReviewError} role="alert">
                  {backfillError}
                </p>
              ) : null}

              {currentMove && (currentMove.aiShortCommentary || currentMove.aiCommentary) ? (
                <div className={styles.replayNote}>
                  <strong>Coach note for {getMoveLabel(currentMove)}</strong>
                  <p>{currentMove.aiCommentary || currentMove.aiShortCommentary}</p>
                </div>
              ) : null}
            </div>
          </section>

          <section className={styles.panel} aria-labelledby="accuracy-title">
            <div className={styles.sectionTitle}>
              <p className="eyebrow">Quality</p>
              <h2 id="accuracy-title">Advantage &amp; Accuracy</h2>
            </div>
            <EvalChart
              activePly={plyIndex}
              moves={game.moveHistory}
              onSelectPly={setPlyIndex}
            />
            <AccuracyGraph game={game} />
          </section>

          <section className={styles.panel} aria-labelledby="moves-title">
            <div className={styles.sectionTitle}>
              <p className="eyebrow">Moves</p>
              <h2 id="moves-title">Move list</h2>
            </div>
            <MoveList
              activePly={plyIndex}
              moves={game.moveHistory}
              onSelectPly={setPlyIndex}
            />
          </section>

          <AiGameReviewPanel
            game={game}
            hasProviderKey={hasProviderKey}
            isSettingsLoading={isSettingsLoading}
            onAnalyze={() => {
              void runAiReview();
            }}
            review={aiReview}
          />

          <section className={styles.panel} aria-labelledby="memory-title">
            <div className={styles.sectionTitle}>
              <p className="eyebrow">Coach</p>
              <h2 id="memory-title">Memory notes</h2>
            </div>
            <LearningNotes game={game} />
          </section>
        </div>
      ) : null}
    </section>
  );
}
