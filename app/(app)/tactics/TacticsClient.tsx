'use client';

import { Chess, type Square } from 'chess.js';
import Link from 'next/link';
import type { Route } from 'next';
import { useEffect, useMemo, useRef, useState } from 'react';

import { playFeedback } from '@/client/feedback';
import { useSettingsStore } from '@/client/stores/settingsStore';
import { AppCard } from '@/components/web/cards/AppCard';
import { type BoardArrow, ChessBoard } from '@/components/web/board/ChessBoard';
import { openingMap } from '@/constants/openings';
import { type PuzzleTheme, TACTICAL_PUZZLES, type TacticalPuzzle } from '@/constants/puzzles';

import styles from './page.module.css';

type TacticsClientProps = {
  blunderDrills: TacticalPuzzle[];
};

type ActiveTab = 'puzzles' | 'blunders' | 'openings';
type PuzzleFilter = 'all' | 'mate' | 'tactics';

const THEME_LABELS: Record<PuzzleTheme, { en: string; th: string }> = {
  mate: { en: 'Checkmate', th: 'รุกจน' },
  fork: { en: 'Fork', th: 'ควบ' },
  pin: { en: 'Pin', th: 'ปักหมุด' },
  skewer: { en: 'Skewer', th: 'แทงทะลุ' },
  tactic: { en: 'Tactic', th: 'แทคติก' },
  blunder: { en: 'My Blunder', th: 'แก้มือเกมจริง' },
};

const DIFFICULTY_LABELS: Record<TacticalPuzzle['difficulty'], { en: string; th: string }> = {
  easy: { en: 'Easy', th: 'ง่าย' },
  medium: { en: 'Medium', th: 'กลาง' },
  hard: { en: 'Hard', th: 'ยาก' },
};

const openingPrompts = [
  'Name the pawn break this setup invites.',
  'Choose the piece that should improve first.',
  'Find the square your opponent wants next.',
  'Mark the safest castling plan.',
  'Look for the first tactical contact.',
  'Pick the move that completes development.',
] as const;

const openingCards = Object.entries(openingMap).map(([moves, name], index) => ({
  moves,
  name,
  prompt: openingPrompts[index % openingPrompts.length],
}));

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

export function TacticsClient({ blunderDrills }: TacticsClientProps) {
  const settings = useSettingsStore((state) => state.settings);
  const loadSettings = useSettingsStore((state) => state.loadSettings);
  const lang = settings.coachLanguage;
  const isTh = lang === 'th';

  useEffect(() => {
    void loadSettings();
  }, [loadSettings]);

  const [activeTab, setActiveTab] = useState<ActiveTab>('puzzles');
  const [puzzleFilter, setPuzzleFilter] = useState<PuzzleFilter>('all');
  const [openingQuery, setOpeningQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [selectedBlunderIndex, setSelectedBlunderIndex] = useState(0);

  const filteredPuzzles = useMemo(() => {
    if (puzzleFilter === 'mate') {
      return TACTICAL_PUZZLES.filter((puzzle) => puzzle.theme === 'mate');
    }
    if (puzzleFilter === 'tactics') {
      return TACTICAL_PUZZLES.filter((puzzle) => puzzle.theme !== 'mate');
    }
    return TACTICAL_PUZZLES;
  }, [puzzleFilter]);

  const activeDeck = activeTab === 'blunders' ? blunderDrills : filteredPuzzles;
  const currentIdx =
    activeTab === 'blunders'
      ? Math.min(selectedBlunderIndex, Math.max(0, activeDeck.length - 1))
      : Math.min(selectedIndex, Math.max(0, activeDeck.length - 1));
  const currentPuzzle = activeDeck[currentIdx] ?? null;

  const [fen, setFen] = useState(() => currentPuzzle?.fen ?? new Chess().fen());
  const [step, setStep] = useState(0);
  const [status, setStatus] = useState<'playing' | 'wrong' | 'solved'>('playing');
  const [showHint, setShowHint] = useState(false);
  const [selectedSquare, setSelectedSquare] = useState<string | null>(null);
  const [legalMoves, setLegalMoves] = useState<string[]>([]);
  const [lastMove, setLastMove] = useState<{ from: string; to: string } | null>(null);
  const [streak, setStreak] = useState(0);
  const [solvedIds, setSolvedIds] = useState<Record<string, true>>({});

  const replyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (replyTimerRef.current !== null) {
        window.clearTimeout(replyTimerRef.current);
      }
    };
  }, []);

  const resetPuzzleState = (puzzle: TacticalPuzzle | null) => {
    if (replyTimerRef.current !== null) {
      window.clearTimeout(replyTimerRef.current);
      replyTimerRef.current = null;
    }
    setFen(puzzle?.fen ?? new Chess().fen());
    setStep(0);
    setStatus('playing');
    setShowHint(false);
    setSelectedSquare(null);
    setLegalMoves([]);
    setLastMove(null);
  };

  useEffect(() => {
    resetPuzzleState(currentPuzzle);
  }, [currentPuzzle]);

  const puzzleSide = useMemo(() => {
    if (!currentPuzzle) {
      return 'w' as const;
    }
    return currentPuzzle.fen.split(' ')[1] === 'b' ? ('b' as const) : ('w' as const);
  }, [currentPuzzle]);

  const checkSquare = useMemo(() => getCheckKingSquare(fen), [fen]);

  const arrows: BoardArrow[] = useMemo(() => {
    if (!currentPuzzle || (!showHint && status !== 'solved')) {
      return [];
    }
    const targetUci = currentPuzzle.solution[step];
    if (!targetUci || targetUci.length < 4) {
      return [];
    }
    return [
      {
        from: targetUci.slice(0, 2),
        to: targetUci.slice(2, 4),
        tone: 'hint',
      },
    ];
  }, [currentPuzzle, showHint, status, step]);

  const filteredOpenings = useMemo(() => {
    const q = openingQuery.trim().toLowerCase();
    if (!q) {
      return openingCards;
    }
    return openingCards.filter(
      (card) => card.name.toLowerCase().includes(q) || card.moves.toLowerCase().includes(q),
    );
  }, [openingQuery]);

  const handleSelectSquare = (square: string) => {
    if (!currentPuzzle || status === 'solved') {
      return;
    }

    if (selectedSquare && selectedSquare !== square && legalMoves.includes(square)) {
      handleBoardMove(selectedSquare, square);
      return;
    }

    if (selectedSquare === square) {
      setSelectedSquare(null);
      setLegalMoves([]);
      return;
    }

    try {
      const chess = new Chess(fen);
      if (chess.turn() !== puzzleSide) {
        return;
      }
      const piece = chess.get(square as Square);
      if (!piece || piece.color !== puzzleSide) {
        setSelectedSquare(null);
        setLegalMoves([]);
        return;
      }
      const moves = chess.moves({ verbose: true, square: square as Square }).map((m) => m.to);
      setSelectedSquare(square);
      setLegalMoves(moves);
      playFeedback('select', {
        sound: settings.soundEffects,
        haptic: settings.hapticFeedback,
      });
    } catch {
      setSelectedSquare(null);
      setLegalMoves([]);
    }
  };

  const handleBoardMove = (from: string, to: string) => {
    if (!currentPuzzle || status === 'solved') {
      return;
    }

    const expectedUci = currentPuzzle.solution[step];
    if (!expectedUci) {
      return;
    }

    const promoChar = expectedUci[4] as 'q' | 'r' | 'b' | 'n' | undefined;
    let chess: Chess;
    try {
      chess = new Chess(fen);
      if (chess.turn() !== puzzleSide) {
        return;
      }
      const testMove = chess.move({ from, to, promotion: promoChar ?? 'q' });
      if (!testMove) {
        playFeedback('illegal', {
          sound: settings.soundEffects,
          haptic: settings.hapticFeedback,
        });
        return;
      }

      const playedUci = `${testMove.from}${testMove.to}${testMove.promotion ?? ''}`;
      if (playedUci !== expectedUci) {
        setSelectedSquare(null);
        setLegalMoves([]);
        setStatus('wrong');
        setStreak(0);
        playFeedback('illegal', {
          sound: settings.soundEffects,
          haptic: settings.hapticFeedback,
        });
        return;
      }

      const nextFen = chess.fen();
      setFen(nextFen);
      setSelectedSquare(null);
      setLegalMoves([]);
      setLastMove({ from: testMove.from, to: testMove.to });
      playFeedback(chess.isCheck() ? 'check' : testMove.captured ? 'capture' : 'move', {
        sound: settings.soundEffects,
        haptic: settings.hapticFeedback,
      });

      const nextStep = step + 1;
      const opponentReplyUci = currentPuzzle.solution[nextStep];
      if (!opponentReplyUci) {
        setStep(nextStep);
        setStatus('solved');
        setStreak((s) => s + 1);
        setSolvedIds((prev) => ({ ...prev, [currentPuzzle.id]: true }));
        playFeedback('win', {
          sound: settings.soundEffects,
          haptic: settings.hapticFeedback,
        });
        return;
      }

      setStatus('playing');
      setStep(nextStep);

      replyTimerRef.current = window.setTimeout(() => {
        try {
          const replyChess = new Chess(nextFen);
          const replyMove = replyChess.move({
            from: opponentReplyUci.slice(0, 2),
            to: opponentReplyUci.slice(2, 4),
            promotion: opponentReplyUci[4] as 'q' | 'r' | 'b' | 'n' | undefined,
          });
          if (replyMove) {
            setFen(replyChess.fen());
            setLastMove({ from: replyMove.from, to: replyMove.to });
            setStep(nextStep + 1);
            playFeedback(replyMove.captured ? 'capture' : 'move', {
              sound: settings.soundEffects,
              haptic: settings.hapticFeedback,
            });
          }
        } catch {
          // Ignore malformed reply step
        }
      }, 320);
    } catch {
      // Ignore invalid position
    }
  };

  const revealSolution = () => {
    if (!currentPuzzle || status === 'solved') {
      return;
    }
    try {
      const chess = new Chess(currentPuzzle.fen);
      let finalLastMove: { from: string; to: string } | null = null;
      for (const uci of currentPuzzle.solution) {
        const move = chess.move({
          from: uci.slice(0, 2),
          to: uci.slice(2, 4),
          promotion: uci[4] as 'q' | 'r' | 'b' | 'n' | undefined,
        });
        if (move) {
          finalLastMove = { from: move.from, to: move.to };
        }
      }
      setFen(chess.fen());
      setStep(currentPuzzle.solution.length);
      setLastMove(finalLastMove);
      setSelectedSquare(null);
      setLegalMoves([]);
      setStatus('solved');
      setStreak(0);
    } catch {
      // Ignore
    }
  };

  const goNextPuzzle = () => {
    if (activeDeck.length === 0) {
      return;
    }
    if (activeTab === 'blunders') {
      setSelectedBlunderIndex((idx) => (idx + 1) % activeDeck.length);
    } else {
      setSelectedIndex((idx) => (idx + 1) % activeDeck.length);
    }
  };

  return (
    <section className={styles.tactics} aria-labelledby="tactics-title">
      <header className={styles.header}>
        <div>
          <p className="eyebrow">Training</p>
          <h1 id="tactics-title">{isTh ? 'ฝึกแทคติกและแก้มือ' : 'Tactics & Blunder Lab'}</h1>
          <p className={styles.summary}>
            {isTh
              ? 'ฝึกคอมโบจริงบนกระดาน พร้อมดึงจุดพลาดจากเกมที่คุณเล่นมาซ้อมแก้ตาต่อตา'
              : 'Interactive puzzles plus drills built from your own missed moments.'}
          </p>
        </div>

        <div className={styles.tabRow} role="tablist" aria-label="Training mode">
          <button
            aria-selected={activeTab === 'puzzles'}
            className={styles.tabButton}
            onClick={() => setActiveTab('puzzles')}
            role="tab"
            type="button"
          >
            {isTh ? `โจทย์แทคติก (${TACTICAL_PUZZLES.length})` : `Puzzles (${TACTICAL_PUZZLES.length})`}
          </button>
          <button
            aria-selected={activeTab === 'blunders'}
            className={styles.tabButton}
            onClick={() => setActiveTab('blunders')}
            role="tab"
            type="button"
          >
            {isTh ? `จุดพลาดของฉัน (${blunderDrills.length})` : `My Blunders (${blunderDrills.length})`}
          </button>
          <button
            aria-selected={activeTab === 'openings'}
            className={styles.tabButton}
            onClick={() => setActiveTab('openings')}
            role="tab"
            type="button"
          >
            {isTh ? `เปิดหมาก (${openingCards.length})` : `Openings (${openingCards.length})`}
          </button>
        </div>
      </header>

      {activeTab !== 'openings' ? (
        <div className={styles.trainerLayout}>
          <div className={styles.boardPanel}>
            {currentPuzzle ? (
              <>
                <div className={styles.puzzleHeader}>
                  <div>
                    <span className={styles.badge}>
                      {isTh ? THEME_LABELS[currentPuzzle.theme].th : THEME_LABELS[currentPuzzle.theme].en}
                      {' · '}
                      {isTh ? DIFFICULTY_LABELS[currentPuzzle.difficulty].th : DIFFICULTY_LABELS[currentPuzzle.difficulty].en}
                    </span>
                    <h2>{isTh ? currentPuzzle.titleTh : currentPuzzle.title}</h2>
                  </div>
                  <div className={styles.streakPill}>
                    <span>{isTh ? 'ต่อเนื่อง' : 'Streak'}</span>
                    <strong>🔥 {streak}</strong>
                  </div>
                </div>

                <div className={styles.turnBanner} data-status={status}>
                  {status === 'solved'
                    ? (isTh ? currentPuzzle.explanationTh : currentPuzzle.explanation)
                    : status === 'wrong'
                      ? (isTh ? 'ยังไม่แม่น ลองคิดใหม่อีกครั้งนะ!' : 'Not quite — try another candidate move!')
                      : isTh
                        ? `ตา${puzzleSide === 'w' ? 'ขาว' : 'ดำ'}เดิน — หาตาที่ดีที่สุด`
                        : `${puzzleSide === 'w' ? 'White' : 'Black'} to move — find the best tactical strike`}
                </div>

                <ChessBoard
                  arrows={arrows}
                  boardTheme={settings.boardTheme}
                  checkSquare={checkSquare}
                  fen={fen}
                  flipped={puzzleSide === 'b'}
                  inputMode={settings.pieceDragOrTap}
                  interactive={status !== 'solved'}
                  lastMove={lastMove}
                  legalMoves={settings.legalMoveOverlay ? legalMoves : []}
                  onMove={handleBoardMove}
                  onSelectSquare={handleSelectSquare}
                  pieceSet={settings.pieceSet}
                  selectedSquare={selectedSquare}
                  showCoordinates={settings.boardCoordinates}
                />

                {showHint && status !== 'solved' ? (
                  <p className={styles.hintBox}>
                    <strong>{isTh ? 'คำใบ้: ' : 'Hint: '}</strong>
                    {isTh ? currentPuzzle.hintTh : currentPuzzle.hint}
                  </p>
                ) : null}

                <div className={styles.puzzleControls}>
                  <button
                    onClick={() => setShowHint((prev) => !prev)}
                    type="button"
                  >
                    {isTh ? 'คำใบ้' : 'Hint'}
                  </button>
                  <button
                    onClick={() => resetPuzzleState(currentPuzzle)}
                    type="button"
                  >
                    {isTh ? 'เริ่มใหม่' : 'Retry'}
                  </button>
                  <button
                    disabled={status === 'solved'}
                    onClick={revealSolution}
                    type="button"
                  >
                    {isTh ? 'ดูเฉลย' : 'Solution'}
                  </button>
                  <button
                    className={styles.primaryBtn}
                    onClick={goNextPuzzle}
                    type="button"
                  >
                    {isTh ? 'ข้อถัดไป ▶' : 'Next ▶'}
                  </button>
                </div>

                {currentPuzzle.sourceGameId ? (
                  <Link
                    className={styles.sourceLink}
                    href={`/analysis/${currentPuzzle.sourceGameId}` as Route}
                  >
                    {isTh ? 'ดูเกมเต็มในหน้า Analysis →' : 'Open full game in Analysis →'}
                  </Link>
                ) : null}
              </>
            ) : (
              <div className={styles.emptyDrills}>
                <h2>{isTh ? 'ยังไม่มีจุดพลาดจากเกมที่บันทึกไว้' : 'No personal blunder drills yet'}</h2>
                <p>
                  {isTh
                    ? 'เล่นและบันทึกเกมอย่างน้อย 1 เกม (หรือกด Analyze with Stockfish ในหน้า Analysis) ระบบจะดึงตาที่พลาดมาให้ฝึกที่นี่อัตโนมัติ'
                    : 'Finish a match with auto-save enabled (or run Stockfish review in Analysis) to unlock drills from your own games.'}
                </p>
                <Link className={styles.primaryLink} href="/play">
                  {isTh ? 'ไปเล่นเกมใหม่' : 'Play a match'}
                </Link>
              </div>
            )}
          </div>

          <aside className={styles.deckPanel} aria-label="Puzzle queue">
            {activeTab === 'puzzles' ? (
              <div className={styles.filterRow}>
                {(['all', 'mate', 'tactics'] as const).map((filterKey) => (
                  <button
                    aria-pressed={puzzleFilter === filterKey}
                    key={filterKey}
                    onClick={() => {
                      setPuzzleFilter(filterKey);
                      setSelectedIndex(0);
                    }}
                    type="button"
                  >
                    {filterKey === 'all'
                      ? (isTh ? 'ทั้งหมด' : 'All')
                      : filterKey === 'mate'
                        ? (isTh ? 'รุกจน' : 'Mate')
                        : (isTh ? 'แทคติก' : 'Tactics')}
                  </button>
                ))}
              </div>
            ) : null}

            <div className={styles.puzzleList}>
              {activeDeck.map((puzzle, index) => {
                const isActive = index === currentIdx;
                const isSolved = Boolean(solvedIds[puzzle.id]);
                return (
                  <button
                    className={styles.puzzleItem}
                    data-active={isActive ? 'true' : undefined}
                    data-solved={isSolved ? 'true' : undefined}
                    key={puzzle.id}
                    onClick={() => {
                      if (activeTab === 'blunders') {
                        setSelectedBlunderIndex(index);
                      } else {
                        setSelectedIndex(index);
                      }
                    }}
                    type="button"
                  >
                    <div>
                      <strong>{isTh ? puzzle.titleTh : puzzle.title}</strong>
                      <span>
                        {isTh ? THEME_LABELS[puzzle.theme].th : THEME_LABELS[puzzle.theme].en}
                        {' · '}
                        {isTh ? DIFFICULTY_LABELS[puzzle.difficulty].th : DIFFICULTY_LABELS[puzzle.difficulty].en}
                      </span>
                    </div>
                    <span>{isSolved ? '✓' : `#${index + 1}`}</span>
                  </button>
                );
              })}
            </div>
          </aside>
        </div>
      ) : (
        <>
          <div className={styles.sectionHeader}>
            <h2>{isTh ? 'คลังเปิดหมากยอดนิยม' : 'Opening repertoire'}</h2>
            <input
              aria-label="Filter openings"
              className={styles.searchInput}
              onChange={(event) => setOpeningQuery(event.currentTarget.value)}
              placeholder={isTh ? 'ค้นหาชื่อเปิดหมากหรือตาเดิน…' : 'Search opening or moves…'}
              type="search"
              value={openingQuery}
            />
          </div>
          <div className={styles.openingGrid} aria-label="Opening practice cards">
            {filteredOpenings.map((opening) => (
              <AppCard className={styles.openingCard} key={opening.moves}>
                <div className={styles.cardTop}>
                  <h3>{opening.name}</h3>
                  <span className={styles.badge}>Open</span>
                </div>
                <p className={styles.moves}>{opening.moves}</p>
                <p className={styles.prompt}>{opening.prompt}</p>
              </AppCard>
            ))}
          </div>
        </>
      )}
    </section>
  );
}
