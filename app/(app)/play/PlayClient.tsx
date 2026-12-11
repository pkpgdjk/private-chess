'use client';

import { type FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Chess, type Square } from 'chess.js';
import Link from 'next/link';
import { useRouter } from 'next/navigation';

import { apiJson } from '@/client/api';
import { useGameStore } from '@/client/stores/gameStore';
import { useHistoryStore } from '@/client/stores/historyStore';
import { useSettingsStore } from '@/client/stores/settingsStore';
import {
  ArrowLeftIcon,
  FlipIcon,
  KnightMarkIcon,
  ResetIcon,
  SendIcon,
  SlidersIcon,
  SparklesIcon,
  UndoIcon,
  WarningIcon,
} from '@/components/web/ClubIcons';
import { piecesFromFen } from '@/components/web/board/BoardPieces';
import { ChessBoard } from '@/components/web/board/ChessBoard';
import { getCapturedMaterialFromFen } from '@/components/web/board/StauntonPieces';
import {
  COACH_MODEL_OPTIONS,
  getCompatibleCoachModel,
  getMoveQualityLabel,
  getProviderLabel,
  hasProviderApiKey,
} from '@/constants/coach';
import { getOpeningName } from '@/constants/openings';
import { buildLocalGameReview, coerceGameReview } from '@/utils/gameReview';
import type {
  AIAnalysisResponse,
  GameState,
  GameStoryResponse,
  MoveNode,
  MoveQuality,
  SavedGame,
  Settings,
} from '@/types/chess';

export { buildLocalGameReview, coerceGameReview } from '@/utils/gameReview';

type PlayClientProps = {
  newGameRequested?: boolean;
  username: string;
};

type SaveStatus = 'idle' | 'saving' | 'saved' | 'error';
type CoachLanguage = Settings['coachLanguage'];
type GameReviewState = {
  status: 'idle' | 'loading' | 'ready' | 'error';
  result: GameStoryResponse | null;
};

type CoachInsight = {
  status: 'idle' | 'loading' | 'ready' | 'error';
  quality: MoveQuality | null;
  whatHappened: string;
  fullExplanation: string | null;
  warning: string | null;
  betterMoveExplanation: string | null;
  enemyIdea: string;
  thinkingCue: string;
  focusSquares: string[];
  errorMessage: string | null;
};

type FollowUpReply = {
  fen: string;
  text: string;
};

type FollowUpError = {
  fen: string;
  message: string;
};

type CompletedGameInput = {
  history: MoveNode[];
  playerColor: 'w' | 'b';
  result: NonNullable<GameState['result']>;
  botStrength: number;
};

function colorName(color: 'w' | 'b') {
  return color === 'w' ? 'White' : 'Black';
}

function gamePhase(historyLength: number): 'opening' | 'middlegame' | 'endgame' {
  if (historyLength <= 12) {
    return 'opening';
  }

  if (historyLength <= 50) {
    return 'middlegame';
  }

  return 'endgame';
}

function defaultCoachInsight(language: CoachLanguage = 'en'): CoachInsight {
  if (language === 'th') {
    return {
      status: 'idle',
      quality: null,
      whatHappened: 'เดินตาแรกก่อน แล้วโค้ชจะช่วยอ่านตำแหน่งให้',
      fullExplanation: null,
      warning: null,
      betterMoveExplanation: null,
      enemyIdea: 'หลังบอทตอบ ให้ดูว่าบอทกำลังเล็งอะไรหรือกดดันจุดไหน',
      thinkingCue: 'ก่อนเดิน ลองถามตัวเองว่าอะไรโดนโจมตี ตัวไหนหลวม และตัวไหนควรพัฒนาก่อน',
      focusSquares: [],
      errorMessage: null,
    };
  }

  return {
    status: 'idle',
    quality: null,
    whatHappened: 'Make a move and I will help you read the position.',
    fullExplanation: null,
    warning: null,
    betterMoveExplanation: null,
    enemyIdea: 'Watch what the opponent attacks after each reply.',
    thinkingCue: 'Before moving, ask: what is attacked, what is loose, and what improves my worst piece?',
    focusSquares: [],
    errorMessage: null,
  };
}

export function fallbackCoachInsight(
  playerMove?: MoveNode,
  botMove?: MoveNode,
  language: CoachLanguage = 'en',
): CoachInsight {
  if (!playerMove) {
    return defaultCoachInsight(language);
  }

  if (language === 'th') {
    return {
      status: 'ready',
      quality: null,
      whatHappened: `${playerMove.san} ทำให้รูปเกมเปลี่ยน ลองหยุดดูว่าตานี้คุมช่องไหนเพิ่มขึ้นบ้าง`,
      fullExplanation: null,
      warning: null,
      betterMoveExplanation: null,
      enemyIdea: botMove
        ? `หลัง ${botMove.san} บอทกำลังทดสอบความปลอดภัยของหมากและการคุมกลางของคุณ ดูภัยคุกคามใหม่ก่อนเลือกแผน`
        : 'บอทยังไม่ตอบ ลองเดาก่อนว่าบอทมีเช็ก กิน หรือโจมตีที่แรงที่สุดตรงไหน',
      thinkingCue: 'อย่ารีบหาตาเดินก่อน ให้เทียบแผนว่าเราควรพัฒนาหมาก ป้องกันจุดอ่อน หรือสร้างภัยคุกคาม',
      focusSquares: [],
      errorMessage: null,
    };
  }

  return {
    status: 'ready',
    quality: null,
    whatHappened: `${playerMove.san} changed the shape of the position. Slow down and name what your move controls now.`,
    fullExplanation: null,
    warning: null,
    betterMoveExplanation: null,
    enemyIdea: botMove
      ? `After ${botMove.san}, the opponent is testing your piece safety and central control. Look for the new threat before choosing a plan.`
      : 'The opponent has not replied yet. Predict their most forcing checks, captures, and attacks.',
    thinkingCue: 'Do not hunt for a move first. Compare candidate plans: improve a piece, defend a weakness, or create a threat.',
    focusSquares: [],
    errorMessage: null,
  };
}

function quietCoachInsight(language: CoachLanguage = 'en'): CoachInsight {
  if (language === 'th') {
    return {
      status: 'idle',
      quality: null,
      whatHappened: 'ตำแหน่งนี้ยังไม่ใช่จังหวะสำคัญ',
      fullExplanation: null,
      warning: null,
      betterMoveExplanation: null,
      enemyIdea: 'บอทยังไม่ได้สร้างภัยคุกคามที่ต้องรีบตอบทันที',
      thinkingCue: 'ใช้จังหวะนี้จัดหมากให้ดีขึ้น แล้วรอโค้ชเตือนตอนมีจุดเปลี่ยนจริงๆ',
      focusSquares: [],
      errorMessage: null,
    };
  }

  return {
    status: 'idle',
    quality: null,
    whatHappened: 'This is a quiet position, not a critical moment.',
    fullExplanation: null,
    warning: null,
    betterMoveExplanation: null,
    enemyIdea: 'The opponent has not created a forcing threat that needs urgent coaching.',
    thinkingCue: 'Use this move to improve a piece, then I will step in when the position changes sharply.',
    focusSquares: [],
    errorMessage: null,
  };
}

function moveHasTacticalMarker(move?: MoveNode) {
  return Boolean(move?.san.match(/[+#x=]/));
}

function moveHasLargeEvalSwing(move?: MoveNode) {
  return typeof move?.evalChange === 'number' && Math.abs(move.evalChange) >= 1.5;
}

function moveHasCriticalQuality(move?: MoveNode) {
  return Boolean(
    move?.quality && ['brilliant', 'mistake', 'blunder'].includes(move.quality),
  );
}

export function isCriticalCoachMoment({
  botMove,
  historyLength,
  isGameOver,
  playerMove,
}: {
  botMove?: MoveNode;
  historyLength: number;
  isGameOver: boolean;
  playerMove?: MoveNode;
}) {
  const isPhaseBoundary = [2, 12, 13, 50, 51].includes(historyLength);

  return (
    isGameOver ||
    isPhaseBoundary ||
    moveHasTacticalMarker(playerMove) ||
    moveHasTacticalMarker(botMove) ||
    moveHasLargeEvalSwing(playerMove) ||
    moveHasLargeEvalSwing(botMove) ||
    moveHasCriticalQuality(playerMove) ||
    moveHasCriticalQuality(botMove)
  );
}

export function getThreatenedPlayerSquares(fen: string, playerColor: 'w' | 'b') {
  const chess = new Chess(fen);
  const enemyColor = playerColor === 'w' ? 'b' : 'w';

  return piecesFromFen(fen)
    .filter((piece) => piece.color === playerColor)
    .filter((piece) => chess.isAttacked(piece.square as Square, enemyColor))
    .map((piece) => piece.square);
}

function insightFromAnalysis(
  result: AIAnalysisResponse,
  playerMove: MoveNode,
  botMove?: MoveNode,
  language: CoachLanguage = 'en',
): CoachInsight {
  const shortSummary = result.shortSummary || (
    language === 'th'
      ? `${playerMove.san} ทำให้ตำแหน่งเปลี่ยน`
      : `${playerMove.san} changed the position.`
  );
  const fullExplanation =
    result.fullExplanation && result.fullExplanation.trim() !== shortSummary.trim()
      ? result.fullExplanation.trim()
      : null;

  return {
    status: 'ready',
    quality: result.quality,
    whatHappened: shortSummary,
    fullExplanation,
    warning: result.warning,
    betterMoveExplanation: result.betterMoveExplanation,
    enemyIdea: result.botReplyExplanation || (
      language === 'th'
        ? (
          botMove
            ? `ตา ${botMove.san} บอกว่าบอทอยากกดดันอะไรต่อ`
            : 'คิดถึงคำตอบของบอทก่อนเลือกแผน'
        )
        : (
          botMove
            ? `The reply ${botMove.san} shows what the opponent wants to pressure next.`
            : 'Think about the opponent response before you pick a plan.'
        )
    ),
    thinkingCue: result.coachAdvice || (
      language === 'th'
        ? 'หาแรงคุกคามก่อน แล้วค่อยเลือกแผนที่ทำให้ตำแหน่งดีขึ้น'
        : 'Identify threats first, then choose a plan that improves your position.'
    ),
    focusSquares: result.focusSquares ?? [],
    errorMessage: null,
  };
}

export function coachUiCopy(status: CoachInsight['status'], language: CoachLanguage) {
  if (language === 'th') {
    return {
      title: 'โค้ช AI',
      status: {
        idle: 'รอตาเดิน',
        loading: 'กำลังวิเคราะห์…',
        ready: 'คิดก่อนเดิน',
        error: 'โค้ชในเครื่อง',
      }[status],
      warning: 'จุดต้องระวัง',
      whatHappened: 'เกิดอะไรขึ้น',
      more: 'ดูคำอธิบายละเอียด',
      betterPlan: 'แผนที่น่าจะดีกว่า',
      enemyIdea: 'แผนของบอท',
      thinkingCue: 'วิธีคิด',
      askTitle: 'ถามโค้ชเพิ่ม',
      askPlaceholder: 'ถามโค้ชเกี่ยวกับตำแหน่งนี้…',
      askButton: 'ถาม',
      askingButton: 'กำลังคิด…',
    };
  }

  return {
    title: 'AI Coach',
    status: {
      idle: 'Waiting',
      loading: 'Analyzing…',
      ready: 'Think first',
      error: 'Local guide',
    }[status],
    warning: 'Watch out',
    whatHappened: 'What happened',
    more: 'More detail',
    betterPlan: 'Stronger plan',
    enemyIdea: 'Opponent idea',
    thinkingCue: 'How to think',
    askTitle: 'Ask coach',
    askPlaceholder: 'Ask coach about this position…',
    askButton: 'Ask',
    askingButton: 'Thinking…',
  };
}

function resultTitle(result: NonNullable<GameState['result']>) {
  if (result === 'win') {
    return 'You won';
  }

  if (result === 'loss') {
    return 'Engine won';
  }

  return 'Draw';
}

function formatPgn(history: MoveNode[]) {
  return history
    .map((move, index) => (
      index % 2 === 0 ? `${Math.floor(index / 2) + 1}. ${move.san}` : move.san
    ))
    .join(' ');
}

function completedGameId(history: MoveNode[]) {
  const source = history.map((move) => move.uci).join('|');
  let hash = 0;

  for (let index = 0; index < source.length; index += 1) {
    hash = Math.imul(31, hash) + source.charCodeAt(index);
    hash |= 0;
  }

  return `completed-${history.length}-${Math.abs(hash).toString(36)}`;
}

export function buildCompletedGame({
  history,
  playerColor,
  result,
  botStrength,
}: CompletedGameInput): SavedGame {
  const coachMessages = history
    .flatMap((move) => [move.aiShortCommentary, move.aiCommentary])
    .filter((message): message is string => Boolean(message?.trim()))
    .join('\n\n');

  return {
    id: completedGameId(history),
    date: history.at(-1)?.timestamp ?? Date.now(),
    pgn: formatPgn(history),
    result,
    playerColor,
    botStrength,
    coachMessages,
    moveHistory: history,
  };
}

export function GameResultPanel({
  result,
  moveCount,
  review = { status: 'idle', result: null },
  saveStatus,
  onSave,
}: {
  result: NonNullable<GameState['result']>;
  moveCount: number;
  review?: GameReviewState;
  saveStatus: SaveStatus;
  onSave: () => void;
}) {
  return (
    <section className="play-result" aria-live="polite" aria-label="Game result">
      <h2>{resultTitle(result)}</h2>
      <p>
        {moveCount} {moveCount === 1 ? 'ply' : 'plies'} recorded. Review the full game
        in History or start a fresh match.
      </p>
      <div className="play-result__actions">
        <span data-status={saveStatus}>
          {saveStatus === 'saved' ? 'Saved to history' : null}
          {saveStatus === 'saving' ? 'Saving to history…' : null}
          {saveStatus === 'error' ? 'Save failed' : null}
          {saveStatus === 'idle' ? 'Ready to save' : null}
        </span>
        {saveStatus !== 'saved' ? (
          <button
            className="play-actions__button play-actions__button--primary"
            disabled={saveStatus === 'saving'}
            onClick={onSave}
            type="button"
          >
            Save match
          </button>
        ) : null}
      </div>
      {review.status !== 'idle' ? (
        <section className="play-result__review" aria-label="Game review">
          <span className="play-result__review-label">
            {review.status === 'loading' ? 'Generating review…' : 'Post-match summary'}
          </span>
          {review.result ? (
            <>
              <h3>{review.result.title}</h3>
              <p>{review.result.overallAdvice}</p>
              <div className="play-result__review-grid">
                <div>
                  <strong>Strength</strong>
                  <span>{review.result.playerStrengths[0] ?? 'Review your best phase.'}</span>
                </div>
                <div>
                  <strong>Focus next</strong>
                  <span>{review.result.playerWeaknesses[0] ?? 'Review the turning point.'}</span>
                </div>
              </div>
            </>
          ) : (
            <p>Reviewing moves…</p>
          )}
          {review.status === 'error' ? (
            <span className="play-result__review-note">
              AI review failed; showing local coaching summary.
            </span>
          ) : null}
        </section>
      ) : null}
    </section>
  );
}

function PlayerStrip({
  active,
  advantage,
  capturedSymbols,
  color,
  meta,
  name,
  showCaptured,
}: {
  active: boolean;
  advantage: number;
  capturedSymbols: string[];
  color: 'w' | 'b';
  meta: string;
  name: string;
  showCaptured: boolean;
}) {
  return (
    <div className="play-player-strip" data-active={active}>
      <div className="play-player-strip__identity">
        <span className="play-player-strip__color" data-color={color} aria-hidden="true" />
        <strong>{name}</strong>
        <span className="play-player-strip__meta">{meta}</span>
      </div>
      {showCaptured ? (
        <div className="play-captured" aria-label={`${name} captured material`}>
          {capturedSymbols.length > 0 ? (
            <span className="play-captured__pieces">{capturedSymbols.join('')}</span>
          ) : null}
          {advantage > 0 ? (
            <span className="play-captured__adv">+{advantage}</span>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function useGameStatus() {
  const turn = useGameStore((state) => state.turn);
  const playerColor = useGameStore((state) => state.playerColor);
  const isGameOver = useGameStore((state) => state.isGameOver);
  const result = useGameStore((state) => state.result);
  const history = useGameStore((state) => state.history);

  return useMemo(() => {
    if (isGameOver) {
      if (result === 'draw') {
        return 'Match drawn';
      }

      if (result === 'win') {
        return 'Checkmate — you won';
      }

      return 'Checkmate — engine won';
    }

    if (history.length === 0) {
      return playerColor === 'w' ? 'Your first move' : 'Engine opens';
    }

    return turn === playerColor ? 'Your turn' : 'Engine thinking…';
  }, [history.length, isGameOver, playerColor, result, turn]);
}

export function PlayClient({ newGameRequested = false, username }: PlayClientProps) {
  const router = useRouter();
  const fen = useGameStore((state) => state.fen);
  const selectedSquare = useGameStore((state) => state.selectedSquare);
  const legalMoves = useGameStore((state) => state.legalMoves);
  const playerColor = useGameStore((state) => state.playerColor);
  const turn = useGameStore((state) => state.turn);
  const history = useGameStore((state) => state.history);
  const lastMove = useGameStore((state) => state.lastMove);
  const isGameOver = useGameStore((state) => state.isGameOver);
  const result = useGameStore((state) => state.result);
  const selectSquare = useGameStore((state) => state.selectSquare);
  const makeMove = useGameStore((state) => state.makeMove);
  const makeBotMove = useGameStore((state) => state.makeBotMove);
  const resetGame = useGameStore((state) => state.resetGame);
  const undoMove = useGameStore((state) => state.undoMove);
  const annotateMove = useGameStore((state) => state.annotateMove);
  const resumeActiveGame = useGameStore((state) => state.resumeActiveGame);
  const canUndo = useGameStore((state) => state.canUndo);
  const saveGame = useHistoryStore((state) => state.saveGame);

  const settings = useSettingsStore((state) => state.settings);
  const isSettingsLoading = useSettingsStore((state) => state.isLoading);
  const loadSettings = useSettingsStore((state) => state.loadSettings);
  const updateSettings = useSettingsStore((state) => state.updateSettings);
  const allowUndo = settings.allowUndo && canUndo();
  const status = useGameStatus();
  const latestHistoryMove = history.at(-1);
  const recentEnemyMove =
    latestHistoryMove && latestHistoryMove.player !== playerColor ? lastMove : null;
  const threatenedPlayerSquares = useMemo(() => (
    settings.threatIndicator ? getThreatenedPlayerSquares(fen, playerColor) : []
  ), [fen, playerColor, settings.threatIndicator]);
  const openingName = useMemo(
    () => getOpeningName(history.map((move) => move.san)),
    [history],
  );
  const capturedSummary = useMemo(
    () => getCapturedMaterialFromFen(fen),
    [fen],
  );

  const isBoardFlipped = playerColor === 'b' ? !settings.flipBoard : settings.flipBoard;
  const topColor: 'w' | 'b' = isBoardFlipped ? 'w' : 'b';
  const bottomColor: 'w' | 'b' = isBoardFlipped ? 'b' : 'w';

  const moveRows = useMemo(() => {
    const rows: {
      moveNumber: number;
      white?: string;
      whiteQuality?: MoveQuality | null;
      black?: string;
      blackQuality?: MoveQuality | null;
    }[] = [];

    for (const move of history) {
      const rowIndex = Math.floor((move.moveNumber - 1) / 2);
      const row = rows[rowIndex] ?? { moveNumber: rowIndex + 1 };
      if (move.player === 'w') {
        row.white = move.san;
        row.whiteQuality = move.aiShortCommentary ? move.quality : null;
      } else {
        row.black = move.san;
        row.blackQuality = move.aiShortCommentary ? move.quality : null;
      }
      rows[rowIndex] = row;
    }

    return rows;
  }, [history]);

  const [saveStatus, setSaveStatus] = useState<SaveStatus>('idle');
  const [coachInsight, setCoachInsight] = useState<CoachInsight>(() => defaultCoachInsight());
  const [gameReview, setGameReview] = useState<GameReviewState>({ status: 'idle', result: null });
  const [followUpQuestion, setFollowUpQuestion] = useState('');
  const [followUpReply, setFollowUpReply] = useState<FollowUpReply | null>(null);
  const [followUpError, setFollowUpError] = useState<FollowUpError | null>(null);
  const [isAskingFollowUp, setIsAskingFollowUp] = useState(false);
  const savedGameIdRef = useRef<string | null>(null);
  const analyzedPairRef = useRef<string | null>(null);
  const reviewedGameKeyRef = useRef<string | null>(null);
  const followUpRequestIdRef = useRef(0);

  const completedGame = useMemo(() => (
    result
      ? buildCompletedGame({
        history,
        playerColor,
        result,
        botStrength: settings.botStrength,
      })
      : null
  ), [history, playerColor, result, settings.botStrength]);
  const coachCopy = coachUiCopy(coachInsight.status, settings.coachLanguage);

  const activeModelValue = getCompatibleCoachModel(settings);
  const activeModelLabel =
    COACH_MODEL_OPTIONS[settings.coachProvider].find(
      (option) => option.value === activeModelValue,
    )?.label ?? activeModelValue;

  useEffect(() => {
    let isMounted = true;

    async function hydrateGame() {
      await loadSettings();

      if (!isMounted) {
        return;
      }

      if (newGameRequested) {
        resetGame(useSettingsStore.getState().settings.playerColor);
        router.replace('/play');
        return;
      }

      const hadActiveGame = await resumeActiveGame();

      if (!isMounted || hadActiveGame) {
        return;
      }

      resetGame(useSettingsStore.getState().settings.playerColor);
    }

    void hydrateGame();

    return () => {
      isMounted = false;
    };
  }, [loadSettings, newGameRequested, resetGame, resumeActiveGame, router]);

  useEffect(() => {
    if (turn === playerColor || isGameOver) {
      return;
    }

    const timer = window.setTimeout(() => {
      makeBotMove(settings.botStrength);
    }, 280);

    return () => window.clearTimeout(timer);
  }, [isGameOver, makeBotMove, playerColor, settings.botStrength, turn]);

  useEffect(() => {
    const botMove = history.at(-1);
    const coachLanguage = settings.coachLanguage;

    if (!botMove || botMove.player === playerColor) {
      if (history.length === 0) {
        analyzedPairRef.current = null;
      }
      setCoachInsight(fallbackCoachInsight(history.at(-1), undefined, coachLanguage));
      return;
    }

    let playerMoveIndex = -1;
    for (let i = history.length - 1; i >= 0; i -= 1) {
      if (history[i]?.player === playerColor) {
        playerMoveIndex = i;
        break;
      }
    }

    if (playerMoveIndex === -1) {
      analyzedPairRef.current = null;
      setCoachInsight(fallbackCoachInsight(undefined, botMove, coachLanguage));
      return;
    }

    const playerMove = history[playerMoveIndex];
    const effectiveModel = getCompatibleCoachModel(settings);
    const providerHasKey = hasProviderApiKey(settings);

    const pairKey = [
      history.length,
      playerMove.timestamp,
      playerMove.uci,
      botMove.uci,
      settings.coachProvider,
      effectiveModel,
      settings.coachEffort,
      settings.coachLanguage,
      settings.coachLevel,
      settings.realTimeCoach,
      settings.criticalMomentsOnly,
      providerHasKey,
    ].join(':');

    if (analyzedPairRef.current === pairKey) {
      return;
    }

    analyzedPairRef.current = pairKey;
    setCoachInsight({
      ...fallbackCoachInsight(playerMove, botMove, coachLanguage),
      status: 'loading',
    });

    if (!settings.realTimeCoach || !providerHasKey) {
      setCoachInsight(fallbackCoachInsight(playerMove, botMove, coachLanguage));
      return;
    }

    if (
      settings.criticalMomentsOnly &&
      !isCriticalCoachMoment({
        botMove,
        historyLength: history.length,
        isGameOver,
        playerMove,
      })
    ) {
      setCoachInsight(quietCoachInsight(coachLanguage));
      return;
    }

    let isCancelled = false;

    void apiJson<{ result: AIAnalysisResponse }>('/api/coach/analyze-move', {
      method: 'POST',
      body: JSON.stringify({
        fen: playerMove.fen,
        afterBotFen: botMove.fen,
        moveHistorySan: history.map((move) => move.san),
        lastMoveSan: playerMove.san,
        lastMoveUci: playerMove.uci,
        playerColor,
        evalBefore: playerMove.evalBefore,
        evalAfter: playerMove.evalAfter,
        stockfishBestMove: null,
        stockfishBestLine: null,
        coachLevel: settings.coachLevel,
        coachLanguage: settings.coachLanguage,
        context: gamePhase(history.length),
        openingName,
        botReplySan: botMove.san,
        botReplyUci: botMove.uci,
        provider: settings.coachProvider,
        model: effectiveModel,
        effort: settings.coachEffort,
      }),
    })
      .then(({ result }) => {
        if (!isCancelled) {
          annotateMove(playerMoveIndex, result);
          setCoachInsight(insightFromAnalysis(result, playerMove, botMove, coachLanguage));
        }
      })
      .catch((error) => {
        console.warn('Failed to load AI coach insight', error);
        if (!isCancelled) {
          setCoachInsight({
            ...fallbackCoachInsight(playerMove, botMove, coachLanguage),
            status: 'error',
            errorMessage: error instanceof Error ? error.message : null,
          });
        }
      });

    return () => {
      isCancelled = true;
    };
  }, [annotateMove, history, isGameOver, openingName, playerColor, settings]);

  const persistCompletedGame = useCallback(async (game: SavedGame) => {
    setSaveStatus('saving');
    const savedGame = await saveGame(game);

    if (!savedGame) {
      setSaveStatus('error');
      savedGameIdRef.current = null;
      return;
    }

    setSaveStatus('saved');
  }, [saveGame]);

  useEffect(() => {
    if (!completedGame) {
      savedGameIdRef.current = null;
      setSaveStatus('idle');
      return;
    }

    if (!settings.autoSaveGames || savedGameIdRef.current === completedGame.id) {
      return;
    }

    savedGameIdRef.current = completedGame.id;
    void persistCompletedGame(completedGame);
  }, [completedGame, persistCompletedGame, settings.autoSaveGames]);

  useEffect(() => {
    if (!completedGame) {
      reviewedGameKeyRef.current = null;
      setGameReview({ status: 'idle', result: null });
      return;
    }

    const effectiveModel = getCompatibleCoachModel(settings);
    const providerHasKey = hasProviderApiKey(settings);

    const reviewKey = [
      completedGame.id,
      settings.coachProvider,
      effectiveModel,
      settings.coachEffort,
      settings.coachLanguage,
      settings.realTimeCoach,
      providerHasKey,
    ].join(':');

    if (reviewedGameKeyRef.current === reviewKey) {
      return;
    }

    reviewedGameKeyRef.current = reviewKey;
    setGameReview({ status: 'loading', result: null });

    const localReview = buildLocalGameReview({
      history,
      playerColor,
      result: completedGame.result,
      botStrength: settings.botStrength,
    }, settings.coachLanguage);

    if (!settings.realTimeCoach || !providerHasKey) {
      setGameReview({ status: 'ready', result: localReview });
      return;
    }

    let isCancelled = false;

    void apiJson<{ result: GameStoryResponse }>('/api/coach/game-story', {
      method: 'POST',
      body: JSON.stringify({
        botStrength: completedGame.botStrength,
        moveHistory: completedGame.moveHistory,
        language: settings.coachLanguage,
        playerColor: completedGame.playerColor,
        provider: settings.coachProvider,
        model: effectiveModel,
        result: completedGame.result,
        effort: settings.coachEffort,
      }),
    })
      .then(({ result }) => {
        if (!isCancelled) {
          setGameReview({
            status: 'ready',
            result: coerceGameReview(result, {
              history,
              playerColor,
              result: completedGame.result,
              botStrength: settings.botStrength,
            }, settings.coachLanguage),
          });
        }
      })
      .catch((error) => {
        console.warn('Failed to load AI game review', error);
        if (!isCancelled) {
          setGameReview({ status: 'error', result: localReview });
        }
      });

    return () => {
      isCancelled = true;
    };
  }, [completedGame, history, playerColor, settings]);

  const clearFollowUpState = useCallback(() => {
    followUpRequestIdRef.current += 1;
    setFollowUpQuestion('');
    setFollowUpReply(null);
    setFollowUpError(null);
    setIsAskingFollowUp(false);
  }, []);

  const chooseSide = (nextColor: 'w' | 'b') => {
    clearFollowUpState();
    void updateSettings({ playerColor: nextColor });
    resetGame(nextColor);
  };

  const handleResetGame = () => {
    clearFollowUpState();
    resetGame(playerColor);
  };

  const askCoachFollowUp = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = followUpQuestion.trim();

    if (!trimmed || isAskingFollowUp) {
      return;
    }

    if (!hasProviderApiKey(settings)) {
      setFollowUpError({
        fen,
        message:
          settings.coachLanguage === 'th'
            ? 'กรุณาบันทึก API key ในหน้า Settings ก่อนถามโค้ช'
            : 'Save an API key in Settings before asking the coach.',
      });
      return;
    }

    const targetFen = fen;
    const requestId = ++followUpRequestIdRef.current;
    setIsAskingFollowUp(true);
    setFollowUpError(null);

    try {
      const { result } = await apiJson<{ result: string }>('/api/coach/follow-up', {
        method: 'POST',
        body: JSON.stringify({
          provider: settings.coachProvider,
          model: getCompatibleCoachModel(settings),
          effort: settings.coachEffort,
          question: trimmed,
          context: {
            fen: targetFen,
            moveHistory: history.map((move) => move.san),
            language: settings.coachLanguage,
          },
        }),
      });

      if (followUpRequestIdRef.current !== requestId) {
        return;
      }

      setFollowUpReply({ fen: targetFen, text: result.trim() });
      setFollowUpQuestion('');
    } catch (error) {
      if (followUpRequestIdRef.current !== requestId) {
        return;
      }

      setFollowUpError({
        fen: targetFen,
        message: error instanceof Error ? error.message : 'Coach request failed',
      });
    } finally {
      if (followUpRequestIdRef.current === requestId) {
        setIsAskingFollowUp(false);
      }
    }
  };

  const qualityLabel = coachInsight.quality
    ? getMoveQualityLabel(coachInsight.quality, settings.coachLanguage)
    : null;
  const visibleFollowUpReply = followUpReply?.fen === fen ? followUpReply.text : null;
  const visibleFollowUpError = followUpError?.fen === fen ? followUpError.message : null;
  const hasSelectedKey = hasProviderApiKey(settings);

  const renderStripProps = (color: 'w' | 'b') => {
    const isPlayer = color === playerColor;
    const captured =
      color === 'w' ? capturedSummary.capturedByWhite : capturedSummary.capturedByBlack;
    const advantage =
      color === 'w'
        ? Math.max(0, capturedSummary.whiteAdvantage)
        : Math.max(0, -capturedSummary.whiteAdvantage);

    return {
      active: !isGameOver && turn === color,
      advantage,
      capturedSymbols: captured.map((piece) => piece.symbol),
      color,
      meta: isPlayer ? colorName(playerColor) : `Level ${settings.botStrength}`,
      name: isPlayer ? username : 'Stockfish',
      showCaptured: settings.showCapturedPieces,
    };
  };

  return (
    <section className="play-page" aria-labelledby="play-title">
      <header className="play-page__top">
        <div className="play-brand">
          <Link className="play-back-link" href="/">
            <ArrowLeftIcon height={15} width={15} />
            <span>Club</span>
          </Link>
          <span className="app-brand__crest" aria-hidden="true">
            <KnightMarkIcon height={18} width={18} />
          </span>
          <div>
            <h1 id="play-title" className="play-brand__title">Private Chess</h1>
            <span className="play-brand__sub">Study board</span>
          </div>
        </div>
        <div className="play-top-actions">
          {settings.showOpeningName && openingName ? (
            <span className="play-opening-badge">{openingName}</span>
          ) : null}
          <span className="play-turn-pill">{colorName(turn)} turn</span>
          <Link className="play-settings-link" href="/settings">
            <SlidersIcon height={14} width={14} />
            <span>Settings</span>
          </Link>
        </div>
      </header>

      <aside className="play-history" aria-label="Notation ledger">
        <div className="play-history__head">
          <h2 className="play-section-heading">Notation</h2>
          <span className="play-history__count">{history.length} plies</span>
        </div>
        <ol>
          {moveRows.length > 0 ? moveRows.map((row, index) => (
            <li
              data-latest={index === moveRows.length - 1 ? 'true' : undefined}
              key={row.moveNumber}
            >
              <span>{row.moveNumber}.</span>
              <strong className="play-history__move">
                {row.whiteQuality ? (
                  <span
                    aria-hidden="true"
                    className="play-history__dot"
                    data-quality={row.whiteQuality}
                  />
                ) : null}
                {row.white ?? ''}
              </strong>
              <strong className="play-history__move">
                {row.blackQuality ? (
                  <span
                    aria-hidden="true"
                    className="play-history__dot"
                    data-quality={row.blackQuality}
                  />
                ) : null}
                {row.black ?? ''}
              </strong>
            </li>
          )) : (
            <li>
              <span>1.</span>
              <strong>Start</strong>
              <strong />
            </li>
          )}
        </ol>
      </aside>

      <div className="play-board-stack">
        <PlayerStrip {...renderStripProps(topColor)} />
        <div className="play-page__board">
          <ChessBoard
            boardTheme={settings.boardTheme}
            fen={fen}
            flipped={isBoardFlipped}
            focusSquares={isGameOver ? [] : coachInsight.focusSquares}
            legalMoves={settings.legalMoveOverlay ? legalMoves : []}
            onMove={makeMove}
            onSelectSquare={selectSquare}
            pieceSet={settings.pieceSet}
            recentEnemyMove={recentEnemyMove}
            selectedSquare={selectedSquare}
            showCoordinates={settings.boardCoordinates}
            threatSquares={threatenedPlayerSquares}
          />
        </div>
        <PlayerStrip {...renderStripProps(bottomColor)} />
      </div>

      <div className="play-rail">
        {completedGame ? (
          <GameResultPanel
            moveCount={history.length}
            onSave={() => {
              savedGameIdRef.current = completedGame.id;
              void persistCompletedGame(completedGame);
            }}
            review={gameReview}
            result={completedGame.result}
            saveStatus={settings.autoSaveGames ? saveStatus : 'idle'}
          />
        ) : null}

        <aside className="play-coach" aria-label="AI coach">
          <div className="play-coach__header">
            <span className="play-coach__badge-icon" aria-hidden="true">
              <SparklesIcon height={18} width={18} />
            </span>
            <div className="play-coach__title-group">
              <div className="play-coach__title-row">
                <h2>{coachCopy.title}</h2>
                <span className="play-coach__model-tag">
                  {getProviderLabel(settings.coachProvider)} · {activeModelLabel}
                </span>
              </div>
              <div className="play-coach__meta">
                <span
                  className="play-coach__pill"
                  data-status={coachInsight.status}
                >
                  {coachCopy.status}
                </span>
                {qualityLabel ? (
                  <span
                    className="play-coach__pill play-coach__quality"
                    data-quality={coachInsight.quality ?? undefined}
                  >
                    {qualityLabel}
                  </span>
                ) : null}
              </div>
            </div>
          </div>

          {coachInsight.warning ? (
            <div className="play-coach__card play-coach__warning" role="status">
              <strong>
                <WarningIcon height={15} width={15} />
                <span>{coachCopy.warning}</span>
              </strong>
              <p>{coachInsight.warning}</p>
            </div>
          ) : null}

          <div className="play-coach__card">
            <strong>{coachCopy.whatHappened}</strong>
            <p>{coachInsight.whatHappened}</p>
            {coachInsight.fullExplanation || coachInsight.betterMoveExplanation ? (
              <details className="play-coach__details">
                <summary>{coachCopy.more}</summary>
                {coachInsight.fullExplanation ? <p>{coachInsight.fullExplanation}</p> : null}
                {coachInsight.betterMoveExplanation ? (
                  <p>
                    <strong>{coachCopy.betterPlan}: </strong>
                    {coachInsight.betterMoveExplanation}
                  </p>
                ) : null}
              </details>
            ) : null}
          </div>

          <div className="play-coach__card">
            <strong>{coachCopy.enemyIdea}</strong>
            <p>{coachInsight.enemyIdea}</p>
          </div>

          <div className="play-coach__card">
            <strong>{coachCopy.thinkingCue}</strong>
            <p>{coachInsight.thinkingCue}</p>
          </div>

          {coachInsight.errorMessage ? (
            <p className="play-coach__error" role="alert">
              {coachInsight.errorMessage}
            </p>
          ) : null}

          <form className="play-coach__ask" onSubmit={(event) => void askCoachFollowUp(event)}>
            <label htmlFor="play-coach-follow-up">{coachCopy.askTitle}</label>
            <div className="play-coach__ask-row">
              <input
                disabled={!hasSelectedKey || isAskingFollowUp}
                id="play-coach-follow-up"
                maxLength={400}
                onChange={(event) => setFollowUpQuestion(event.currentTarget.value)}
                placeholder={coachCopy.askPlaceholder}
                type="text"
                value={followUpQuestion}
              />
              <button
                disabled={!hasSelectedKey || isAskingFollowUp || !followUpQuestion.trim()}
                type="submit"
              >
                {isAskingFollowUp ? coachCopy.askingButton : (
                  <>
                    <span>{coachCopy.askButton}</span>
                    <SendIcon height={14} width={14} />
                  </>
                )}
              </button>
            </div>
            {visibleFollowUpError ? (
              <p className="play-coach__error" role="alert">
                {visibleFollowUpError}
              </p>
            ) : null}
            {visibleFollowUpReply ? (
              <div className="play-coach__answer">
                <p>{visibleFollowUpReply}</p>
              </div>
            ) : null}
          </form>
        </aside>
      </div>

      <div className="play-panel" aria-label="Game controls">
        <div className="play-panel__status">
          <span>{isSettingsLoading ? 'Loading board…' : status}</span>
          <strong>{colorName(turn)} to move</strong>
        </div>

        <div className="play-controls-row">
          <div className="play-side" aria-label="Choose your side">
            <button
              aria-pressed={playerColor === 'w'}
              className="play-side__button"
              onClick={() => chooseSide('w')}
              type="button"
            >
              White
            </button>
            <button
              aria-pressed={playerColor === 'b'}
              className="play-side__button"
              onClick={() => chooseSide('b')}
              type="button"
            >
              Black
            </button>
          </div>

          <div className="play-actions">
            <button
              className="play-actions__button"
              disabled={!allowUndo}
              onClick={undoMove}
              type="button"
            >
              <UndoIcon height={15} width={15} />
              <span>Undo</span>
            </button>
            <button
              aria-pressed={settings.flipBoard}
              className="play-actions__button"
              onClick={() => void updateSettings({ flipBoard: !settings.flipBoard })}
              type="button"
            >
              <FlipIcon height={15} width={15} />
              <span>Flip</span>
            </button>
            <button
              className="play-actions__button play-actions__button--primary"
              onClick={handleResetGame}
              type="button"
            >
              <ResetIcon height={15} width={15} />
              <span>New</span>
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
