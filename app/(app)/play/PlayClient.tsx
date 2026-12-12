'use client';

import { Chess, type Square } from 'chess.js';
import Image from 'next/image';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { type FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { apiJson, apiSse } from '@/client/api';
import { playFeedback } from '@/client/feedback';
import { speakCoachText, stopCoachSpeech } from '@/client/speech';
import { useGameStore } from '@/client/stores/gameStore';
import { useHistoryStore } from '@/client/stores/historyStore';
import { useSettingsStore } from '@/client/stores/settingsStore';
import { piecesFromFen } from '@/components/web/board/BoardPieces';
import { type BoardArrow, ChessBoard } from '@/components/web/board/ChessBoard';
import { EvalBar } from '@/components/web/board/EvalBar';
import { getCapturedMaterialFromFen } from '@/components/web/board/StauntonPieces';
import {
  type CoachInsight,
  type CoachLanguage,
  coachUiCopy,
  PlayCoachPanel,
  type RoutedTier,
} from '@/components/web/play/PlayCoachPanel';
import {
  formatClockMs,
  PlayControlBar,
  TIME_CONTROL_OPTIONS,
  type TimeControlId,
} from '@/components/web/play/PlayControlBar';
import { PlayMoveTimeline, type PlayMoveRow } from '@/components/web/play/PlayMoveTimeline';
import {
  COACH_MODEL_OPTIONS,
  getCompatibleCoachModel,
  getMoveQualityLabel,
  getProviderLabel,
  hasProviderApiKey,
} from '@/constants/coach';
import { getOpeningName } from '@/constants/openings';
import { detectObviousBlunder } from '@/engine/chessLogic';
import {
  EMPTY_POSITION_EVAL,
  evaluatePosition,
  getBotBestMove,
  type PositionEvalResult,
} from '@/engine/stockfishAnalyzer';
import type {
  AIAnalysisResponse,
  CoachModel,
  GameState,
  GameStoryResponse,
  MoveNode,
  SavedGame,
  Settings,
} from '@/types/chess';
import { buildLocalGameReview, coerceGameReview } from '@/utils/gameReview';

export { buildLocalGameReview, coerceGameReview } from '@/utils/gameReview';

type PlayClientProps = {
  newGameRequested?: boolean;
  initialFen?: string;
  initialColor?: 'w' | 'b';
  username: string;
};

type SaveStatus = 'idle' | 'saving' | 'saved' | 'error';

type MoveStreamDelta = {
  type: 'delta';
  partial: Partial<AIAnalysisResponse>;
  routedTier: RoutedTier;
  routedModel: CoachModel;
};

type MoveStreamDone = {
  type: 'done';
  result: AIAnalysisResponse;
  routedTier: RoutedTier;
  routedModel: CoachModel;
};

type FollowUpStreamDelta = { type: 'delta'; text: string };
type FollowUpStreamDone = { type: 'done'; result: string };

type GameReviewState = {
  status: 'idle' | 'loading' | 'ready' | 'error';
  result: GameStoryResponse | null;
};

type MoveAnalyzeContext = {
  playerMoveIndex: number;
  playerMove: MoveNode;
  botMove: MoveNode;
  language: CoachLanguage;
  body: Record<string, unknown>;
};

type MoveGuardState = {
  from: string;
  to: string;
  san: string;
  mode: 'confirm' | 'blunder';
  reason?: 'hung-moved-piece' | 'mate-in-one' | null;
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

const INITIAL_FEN = new Chess().fen();
const MAX_EVAL_CACHE_ENTRIES = 40;
const noopBoardFn = () => undefined;

function colorName(color: 'w' | 'b') {
  return color === 'w' ? 'White' : 'Black';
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

function getPremoveTargets(fen: string, fromSquare: string, playerColor: 'w' | 'b'): string[] {
  try {
    const chess = new Chess(fen);
    const piece = chess.get(fromSquare as Square);
    if (!piece || piece.color !== playerColor) {
      return [];
    }

    const fileIdx = fromSquare.charCodeAt(0) - 97;
    const rankIdx = Number(fromSquare[1]) - 1;
    const targets: string[] = [];

    const addSquare = (f: number, r: number) => {
      if (f < 0 || f > 7 || r < 0 || r > 7) {
        return false;
      }
      const sq = `${String.fromCharCode(97 + f)}${r + 1}`;
      const occ = chess.get(sq as Square);
      if (occ && occ.color === playerColor) {
        return false;
      }
      targets.push(sq);
      return !occ;
    };

    const castRays = (dirs: Array<[number, number]>) => {
      for (const [df, dr] of dirs) {
        let f = fileIdx + df;
        let r = rankIdx + dr;
        while (f >= 0 && f <= 7 && r >= 0 && r <= 7) {
          const cont = addSquare(f, r);
          if (!cont) {
            break;
          }
          f += df;
          r += dr;
        }
      }
    };

    if (piece.type === 'p') {
      const dir = playerColor === 'w' ? 1 : -1;
      addSquare(fileIdx, rankIdx + dir);
      if ((playerColor === 'w' && rankIdx === 1) || (playerColor === 'b' && rankIdx === 6)) {
        addSquare(fileIdx, rankIdx + dir * 2);
      }
      addSquare(fileIdx - 1, rankIdx + dir);
      addSquare(fileIdx + 1, rankIdx + dir);
      return targets;
    }

    if (piece.type === 'n') {
      for (const [df, dr] of [[1, 2], [2, 1], [-1, 2], [-2, 1], [1, -2], [2, -1], [-1, -2], [-2, -1]]) {
        addSquare(fileIdx + df, rankIdx + dr);
      }
      return targets;
    }

    if (piece.type === 'b' || piece.type === 'q') {
      castRays([[1, 1], [1, -1], [-1, 1], [-1, -1]]);
    }
    if (piece.type === 'r' || piece.type === 'q') {
      castRays([[1, 0], [-1, 0], [0, 1], [0, -1]]);
    }

    if (piece.type === 'k') {
      for (const [df, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
        addSquare(fileIdx + df, rankIdx + dr);
      }
      if (playerColor === 'w' && fromSquare === 'e1') {
        addSquare(6, 0);
        addSquare(2, 0);
      } else if (playerColor === 'b' && fromSquare === 'e8') {
        addSquare(6, 7);
        addSquare(2, 7);
      }
    }

    return targets;
  } catch {
    return [];
  }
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
      routedTier: null,
      routedModel: null,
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
    routedTier: null,
    routedModel: null,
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
      quality: playerMove.quality,
      routedTier: null,
      routedModel: null,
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
    quality: playerMove.quality,
    routedTier: null,
    routedModel: null,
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
      routedTier: null,
      routedModel: null,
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
    routedTier: null,
    routedModel: null,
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
  return typeof move?.evalChange === 'number' && Math.abs(move.evalChange) >= 150;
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
  botMove: MoveNode | undefined,
  language: CoachLanguage = 'en',
  routedTier: RoutedTier | null = null,
  routedModel: CoachModel | null = null,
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
    routedTier,
    routedModel,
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

function mergeStreamDelta(
  prev: CoachInsight,
  delta: MoveStreamDelta,
  mode: 'fast' | 'deep',
): CoachInsight {
  const { partial, routedTier, routedModel } = delta;

  if (mode === 'deep') {
    return {
      ...prev,
      status: 'streaming',
      routedTier,
      routedModel,
      fullExplanation: partial.fullExplanation ?? prev.fullExplanation,
      betterMoveExplanation: partial.betterMoveExplanation ?? prev.betterMoveExplanation,
      warning: partial.warning ?? prev.warning,
      thinkingCue: partial.coachAdvice ?? prev.thinkingCue,
      focusSquares: partial.focusSquares ?? prev.focusSquares,
    };
  }

  return {
    ...prev,
    status: 'streaming',
    routedTier,
    routedModel,
    quality: partial.quality ?? prev.quality,
    whatHappened: partial.shortSummary ?? prev.whatHappened,
    warning: partial.warning ?? prev.warning,
    enemyIdea: partial.botReplyExplanation ?? prev.enemyIdea,
    thinkingCue: partial.coachAdvice ?? prev.thinkingCue,
    focusSquares: partial.focusSquares ?? prev.focusSquares,
  };
}

function shortModelLabel(model: CoachModel): string {
  for (const list of Object.values(COACH_MODEL_OPTIONS)) {
    const match = list.find((opt) => opt.value === model);
    if (match) {
      return match.label.replace(/\s*\(.*\)$/, '');
    }
  }
  return model;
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
          <span className="eyebrow">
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
        return 'You won the match';
      }

      return 'Engine won the match';
    }

    if (history.length === 0) {
      return playerColor === 'w' ? 'Your first move' : 'Engine opens';
    }

    return turn === playerColor ? 'Your turn' : 'Engine thinking…';
  }, [history.length, isGameOver, playerColor, result, turn]);
}

export function PlayClient({
  newGameRequested = false,
  initialFen,
  initialColor,
  username,
}: PlayClientProps) {
  const router = useRouter();
  const fen = useGameStore((state) => state.fen);
  const selectedSquare = useGameStore((state) => state.selectedSquare);
  const legalMoves = useGameStore((state) => state.legalMoves);
  const playerColor = useGameStore((state) => state.playerColor);
  const turn = useGameStore((state) => state.turn);
  const history = useGameStore((state) => state.history);
  const lastMove = useGameStore((state) => state.lastMove);
  const lastMoveDetails = useGameStore((state) => state.lastMoveDetails);
  const pendingPromotion = useGameStore((state) => state.pendingPromotion);
  const hintMove = useGameStore((state) => state.hintMove);
  const isGameOver = useGameStore((state) => state.isGameOver);
  const result = useGameStore((state) => state.result);
  const selectSquare = useGameStore((state) => state.selectSquare);
  const makeMove = useGameStore((state) => state.makeMove);
  const completePromotion = useGameStore((state) => state.completePromotion);
  const cancelPromotion = useGameStore((state) => state.cancelPromotion);
  const makeBotMove = useGameStore((state) => state.makeBotMove);
  const applyBotUciMove = useGameStore((state) => state.applyBotUciMove);
  const resetGame = useGameStore((state) => state.resetGame);
  const startFromFen = useGameStore((state) => state.startFromFen);
  const endGame = useGameStore((state) => state.endGame);
  const undoMove = useGameStore((state) => state.undoMove);
  const setMoveEval = useGameStore((state) => state.setMoveEval);
  const annotateMove = useGameStore((state) => state.annotateMove);
  const resumeActiveGame = useGameStore((state) => state.resumeActiveGame);
  const setHintMove = useGameStore((state) => state.setHintMove);
  const canUndo = useGameStore((state) => state.canUndo);
  const saveGame = useHistoryStore((state) => state.saveGame);

  const settings = useSettingsStore((state) => state.settings);
  const isSettingsLoading = useSettingsStore((state) => state.isLoading);
  const loadSettings = useSettingsStore((state) => state.loadSettings);
  const updateSettings = useSettingsStore((state) => state.updateSettings);

  const allowUndo = settings.allowUndo && canUndo();
  const status = useGameStatus();

  const [saveStatus, setSaveStatus] = useState<SaveStatus>('idle');
  const [liveEvalCp, setLiveEvalCp] = useState<number | null>(null);
  const [coachInsight, setCoachInsight] = useState<CoachInsight>(() => defaultCoachInsight());
  const [isLoadingDeep, setIsLoadingDeep] = useState(false);
  const [canRequestDeep, setCanRequestDeep] = useState(false);
  const [mobileCoachExpanded, setMobileCoachExpanded] = useState(false);
  const [inspectPly, setInspectPly] = useState<number | null>(null);
  const [moveGuard, setMoveGuard] = useState<MoveGuardState | null>(null);
  const [isHintPending, setIsHintPending] = useState(false);
  const [gameReview, setGameReview] = useState<GameReviewState>({ status: 'idle', result: null });
  const [followUpQuestion, setFollowUpQuestion] = useState('');
  const [followUpReply, setFollowUpReply] = useState<FollowUpReply | null>(null);
  const [followUpError, setFollowUpError] = useState<FollowUpError | null>(null);
  const [isAskingFollowUp, setIsAskingFollowUp] = useState(false);
  const [premoveSource, setPremoveSource] = useState<string | null>(null);
  const [queuedPremove, setQueuedPremove] = useState<{ from: string; to: string } | null>(null);
  const [confirmResign, setConfirmResign] = useState(false);
  const [timeControl, setTimeControl] = useState<TimeControlId>('none');
  const [clockMs, setClockMs] = useState<{ w: number; b: number }>({ w: 0, b: 0 });

  const savedGameIdRef = useRef<string | null>(null);
  const analyzedPairRef = useRef<string | null>(null);
  const reviewedGameKeyRef = useRef<string | null>(null);
  const followUpRequestIdRef = useRef(0);
  const followUpAbortRef = useRef<AbortController | null>(null);
  const deepAbortRef = useRef<AbortController | null>(null);
  const lastMoveContextRef = useRef<MoveAnalyzeContext | null>(null);
  const lastFeedbackKeyRef = useRef<string | null>(null);
  const latestStripChipRef = useRef<HTMLButtonElement | null>(null);
  const evalCacheRef = useRef<Map<string, Promise<PositionEvalResult>>>(new Map());
  const spokenCoachKeyRef = useRef<string | null>(null);
  const prevClockHistoryLenRef = useRef<number>(history.length);
  const resignTimerRef = useRef<number | null>(null);
  const handledUrlActionRef = useRef(false);
  const clockFlaggedRef = useRef(false);

  const inspectedMove = inspectPly !== null && inspectPly > 0 ? history[inspectPly - 1] ?? null : null;
  const displayedFen = inspectedMove?.fen ?? fen;
  const displayedLastMove = inspectedMove && inspectedMove.uci.length >= 4
    ? { from: inspectedMove.uci.slice(0, 2), to: inspectedMove.uci.slice(2, 4) }
    : lastMove;
  const latestHistoryMove = inspectedMove ?? history.at(-1);
  const recentEnemyMove =
    latestHistoryMove && latestHistoryMove.player !== playerColor ? displayedLastMove : null;
  const checkSquare = useMemo(() => getCheckKingSquare(displayedFen), [displayedFen]);
  const threatenedPlayerSquares = useMemo(() => (
    settings.threatIndicator ? getThreatenedPlayerSquares(displayedFen, playerColor) : []
  ), [displayedFen, playerColor, settings.threatIndicator]);
  const openingName = useMemo(
    () => getOpeningName(history.map((move) => move.san)),
    [history],
  );
  const capturedSummary = useMemo(
    () => getCapturedMaterialFromFen(displayedFen),
    [displayedFen],
  );

  const premoveTargetSquares = useMemo(() => {
    if (
      turn === playerColor ||
      isGameOver ||
      inspectPly !== null ||
      settings.moveConfirmation ||
      !premoveSource
    ) {
      return [];
    }
    return getPremoveTargets(fen, premoveSource, playerColor);
  }, [fen, inspectPly, isGameOver, playerColor, premoveSource, settings.moveConfirmation, turn]);

  const isBoardFlipped = playerColor === 'b' ? !settings.flipBoard : settings.flipBoard;

  const moveRows = useMemo<PlayMoveRow[]>(() => {
    const rows: PlayMoveRow[] = [];

    for (const move of history) {
      const ply = rows.reduce((total, row) => total + Number(Boolean(row.white)) + Number(Boolean(row.black)), 0) + 1;
      const moveNumber = Math.ceil(ply / 2);
      const currentRow = rows[rows.length - 1];

      if (!currentRow || currentRow.moveNumber !== moveNumber) {
        rows.push({
          moveNumber,
          ...(move.player === 'w'
            ? { white: move.san, whitePly: ply, whiteQuality: move.quality }
            : { black: move.san, blackPly: ply, blackQuality: move.quality }),
        });
      } else if (move.player === 'w') {
        currentRow.white = move.san;
        currentRow.whitePly = ply;
        currentRow.whiteQuality = move.quality;
      } else {
        currentRow.black = move.san;
        currentRow.blackPly = ply;
        currentRow.blackQuality = move.quality;
      }
    }

    return rows;
  }, [history]);

  const boardArrows: BoardArrow[] = useMemo(() => {
    if (inspectPly !== null) {
      return [];
    }

    const items: BoardArrow[] = [];
    if (hintMove) {
      items.push({ from: hintMove.from, to: hintMove.to, tone: 'hint' });
    }

    if (settings.showArrows && coachInsight.status === 'ready') {
      if (moveGuard?.mode === 'blunder') {
        items.push({ from: moveGuard.from, to: moveGuard.to, tone: 'threat' });
      } else if (coachInsight.focusSquares.length >= 2) {
        items.push({
          from: coachInsight.focusSquares[0],
          to: coachInsight.focusSquares[1],
          tone: 'coach',
        });
      }
    }

    return items;
  }, [coachInsight.focusSquares, coachInsight.status, hintMove, inspectPly, moveGuard, settings.showArrows]);

  const getCachedEval = useCallback((targetFen: string): Promise<PositionEvalResult> => {
    const cached = evalCacheRef.current.get(targetFen);
    if (cached) {
      return cached;
    }

    if (evalCacheRef.current.size >= MAX_EVAL_CACHE_ENTRIES) {
      const oldestKey = evalCacheRef.current.keys().next().value;
      if (oldestKey) {
        evalCacheRef.current.delete(oldestKey);
      }
    }

    const promise = evaluatePosition(targetFen).catch(() => EMPTY_POSITION_EVAL);
    evalCacheRef.current.set(targetFen, promise);
    return promise;
  }, []);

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

  const effectiveModel = getCompatibleCoachModel(settings);
  const providerHasKey = hasProviderApiKey(settings);
  const coachCopy = coachUiCopy(coachInsight.status, settings.coachLanguage);

  const latestPairInfo = useMemo(() => {
    const botMove = history.at(-1);
    if (!botMove || botMove.player === playerColor) {
      return null;
    }

    let playerMoveIndex = -1;
    for (let i = history.length - 1; i >= 0; i -= 1) {
      if (history[i]?.player === playerColor) {
        playerMoveIndex = i;
        break;
      }
    }

    if (playerMoveIndex === -1) {
      return null;
    }

    const playerMove = history[playerMoveIndex];
    const key = [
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

    return {
      key,
      playerMoveIndex,
      playerMove,
      botMove,
      beforeFen: playerMoveIndex > 0 ? history[playerMoveIndex - 1].fen : INITIAL_FEN,
    };
  }, [
    effectiveModel,
    history,
    playerColor,
    providerHasKey,
    settings.coachEffort,
    settings.coachLanguage,
    settings.coachLevel,
    settings.coachProvider,
    settings.criticalMomentsOnly,
    settings.realTimeCoach,
  ]);

  useEffect(() => {
    let isMounted = true;

    async function hydrateGame() {
      await loadSettings();

      if (!isMounted) {
        return;
      }

      const targetColor = initialColor ?? useSettingsStore.getState().settings.playerColor;

      if (initialFen) {
        handledUrlActionRef.current = true;
        const started = startFromFen(initialFen, targetColor);
        if (started) {
          router.replace('/play');
          return;
        }
      }

      if (newGameRequested) {
        handledUrlActionRef.current = true;
        resetGame(targetColor);
        router.replace('/play');
        return;
      }

      if (handledUrlActionRef.current) {
        return;
      }

      const hadActiveGame = await resumeActiveGame();

      if (!isMounted || hadActiveGame) {
        return;
      }

      resetGame(targetColor);
    }

    void hydrateGame();

    return () => {
      isMounted = false;
    };
  }, [initialColor, initialFen, loadSettings, newGameRequested, resetGame, resumeActiveGame, router, startFromFen]);

  useEffect(() => {
    setMoveGuard(null);
  }, [fen]);

  useEffect(() => {
    if (isGameOver) {
      setPremoveSource(null);
      setQueuedPremove(null);
      setConfirmResign(false);
    }
  }, [isGameOver]);

  // Execute queued premove as soon as turn returns to the player.
  useEffect(() => {
    if (
      turn !== playerColor ||
      isGameOver ||
      inspectPly !== null ||
      !queuedPremove
    ) {
      return;
    }

    const pending = queuedPremove;
    setQueuedPremove(null);
    setPremoveSource(null);

    if (settings.moveConfirmation) {
      return;
    }

    makeMove(pending.from, pending.to, {
      autoQueen: settings.autoQueenPromotion,
    });
  }, [fen, inspectPly, isGameOver, makeMove, playerColor, queuedPremove, settings.autoQueenPromotion, settings.moveConfirmation, turn]);

  // Add Fischer increment after a move finishes.
  useEffect(() => {
    const prevLen = prevClockHistoryLenRef.current;
    prevClockHistoryLenRef.current = history.length;

    if (timeControl === 'none' || history.length <= prevLen) {
      return;
    }

    const preset = TIME_CONTROL_OPTIONS.find((item) => item.id === timeControl);
    const movedPlayer = history.at(-1)?.player;
    if (!preset || preset.incrementMs <= 0 || !movedPlayer) {
      return;
    }

    setClockMs((prev) => ({
      ...prev,
      [movedPlayer]: prev[movedPlayer] + preset.incrementMs,
    }));
  }, [history, timeControl]);

  // Tick active chess clock cleanly using monotonic Date.now deltas.
  useEffect(() => {
    if (timeControl === 'none' || history.length === 0 || isGameOver) {
      return;
    }

    let lastTick = Date.now();
    const timer = window.setInterval(() => {
      const now = Date.now();
      const delta = now - lastTick;
      lastTick = now;

      setClockMs((prev) => {
        const current = prev[turn];
        if (current <= 0) {
          return prev;
        }
        const nextVal = Math.max(0, current - delta);
        if (nextVal === 0 && !clockFlaggedRef.current) {
          clockFlaggedRef.current = true;
          const flaggedResult = turn === playerColor ? 'loss' : 'win';
          window.setTimeout(() => {
            endGame(flaggedResult);
            playFeedback(flaggedResult === 'win' ? 'win' : 'loss', {
              sound: settings.soundEffects,
              haptic: settings.hapticFeedback,
            });
          }, 0);
        }
        return {
          ...prev,
          [turn]: nextVal,
        };
      });
    }, 250);

    return () => {
      window.clearInterval(timer);
    };
  }, [endGame, history.length, isGameOver, playerColor, settings.hapticFeedback, settings.soundEffects, timeControl, turn]);

  useEffect(() => {
    if (!lastMoveDetails || lastFeedbackKeyRef.current === lastMoveDetails.key) {
      return;
    }
    lastFeedbackKeyRef.current = lastMoveDetails.key;

    const feedbackType = lastMoveDetails.isGameOver
      ? (lastMoveDetails.result === 'win' ? 'win' : lastMoveDetails.result === 'draw' ? 'draw' : 'loss')
      : lastMoveDetails.isCheck
        ? 'check'
        : lastMoveDetails.captured
          ? 'capture'
          : lastMoveDetails.isCastle
            ? 'castle'
            : 'move';

    playFeedback(feedbackType, {
      sound: settings.soundEffects,
      haptic: settings.hapticFeedback,
    });
  }, [lastMoveDetails, settings.hapticFeedback, settings.soundEffects]);

  useEffect(() => {
    latestStripChipRef.current?.scrollIntoView({
      behavior: 'smooth',
      inline: 'end',
      block: 'nearest',
    });
  }, [history.length]);

  useEffect(() => {
    if (isGameOver || turn !== playerColor) {
      return;
    }

    let isCancelled = false;
    void getCachedEval(fen).then((res) => {
      if (!isCancelled && res.evalCp !== null) {
        setLiveEvalCp(res.evalCp);
      }
    });

    return () => {
      isCancelled = true;
    };
  }, [fen, getCachedEval, isGameOver, playerColor, turn]);

  // Real Stockfish bot move search with Alpha-Beta fallback if WASM engine is unavailable.
  useEffect(() => {
    if (turn === playerColor || isGameOver) {
      return;
    }

    let cancelled = false;
    const delayMs = Math.min(420, Math.max(140, Math.round(settings.botTimeMs * 0.2)));

    const timer = window.setTimeout(() => {
      void getBotBestMove(fen, settings.botStrength, settings.botTimeMs)
        .then((botMove) => {
          if (cancelled) {
            return;
          }
          const applied = botMove ? applyBotUciMove(botMove.uci) : false;
          if (!applied) {
            makeBotMove(settings.botStrength);
          }
        })
        .catch(() => {
          if (!cancelled) {
            makeBotMove(settings.botStrength);
          }
        });
    }, delayMs);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [applyBotUciMove, fen, isGameOver, makeBotMove, playerColor, settings.botStrength, settings.botTimeMs, turn]);

  const historySansSnapshot = useMemo(
    () => history.map((move) => move.san),
    [history],
  );

  useEffect(() => {
    const coachLanguage = settings.coachLanguage;

    if (!latestPairInfo) {
      if (history.length === 0) {
        analyzedPairRef.current = null;
        setLiveEvalCp(null);
      }
      setCanRequestDeep(false);
      setIsLoadingDeep(false);
      lastMoveContextRef.current = null;
      setCoachInsight(fallbackCoachInsight(history.at(-1), undefined, coachLanguage));
      return;
    }

    if (analyzedPairRef.current === latestPairInfo.key) {
      return;
    }

    analyzedPairRef.current = latestPairInfo.key;
    deepAbortRef.current?.abort();
    deepAbortRef.current = null;
    setIsLoadingDeep(false);
    setCanRequestDeep(false);
    lastMoveContextRef.current = null;

    const { playerMove, playerMoveIndex, botMove, beforeFen } = latestPairInfo;
    setCoachInsight({
      ...fallbackCoachInsight(playerMove, botMove, coachLanguage),
      status: settings.realTimeCoach && providerHasKey ? 'loading' : 'ready',
    });

    const controller = new AbortController();
    let isCancelled = false;

    async function runEvalAndCoach() {
      const [beforeEval, afterEval] = await Promise.all([
        getCachedEval(beforeFen),
        getCachedEval(playerMove.fen),
      ]);

      void getCachedEval(botMove.fen).then((botEval) => {
        if (!isCancelled && botEval.evalCp !== null) {
          setLiveEvalCp(botEval.evalCp);
        }
      });

      if (isCancelled) {
        return;
      }

      const evalBefore = beforeEval.evalCp ?? playerMove.evalBefore;
      const evalAfter = afterEval.evalCp ?? playerMove.evalAfter;

      if (beforeEval.evalCp !== null || afterEval.evalCp !== null || beforeEval.bestMoveSan) {
        setMoveEval(playerMoveIndex, {
          evalBefore,
          evalAfter,
          stockfishBestMove: beforeEval.bestMoveSan,
          stockfishBestLine: beforeEval.bestLineSan,
        });
      }

      if (!settings.realTimeCoach || !providerHasKey) {
        setCoachInsight(fallbackCoachInsight({
          ...playerMove,
          evalBefore,
          evalAfter,
          evalChange: evalBefore !== null && evalAfter !== null ? evalAfter - evalBefore : null,
        }, botMove, coachLanguage));
        return;
      }

      const enrichedPlayerMove: MoveNode = {
        ...playerMove,
        evalBefore,
        evalAfter,
        evalChange: evalBefore !== null && evalAfter !== null ? evalAfter - evalBefore : playerMove.evalChange,
      };

      if (
        settings.criticalMomentsOnly &&
        !isCriticalCoachMoment({
          botMove,
          historyLength: playerMoveIndex + 2,
          isGameOver,
          playerMove: enrichedPlayerMove,
        })
      ) {
        setCoachInsight(quietCoachInsight(coachLanguage));
        return;
      }

      const requestBody = {
        fen: playerMove.fen,
        afterBotFen: botMove.fen,
        moveHistorySan: historySansSnapshot,
        lastMoveSan: playerMove.san,
        lastMoveUci: playerMove.uci,
        playerColor,
        evalBefore,
        evalAfter,
        stockfishBestMove: beforeEval.bestMoveSan,
        stockfishBestLine: beforeEval.bestLineSan,
        candidates: beforeEval.candidates,
        coachLevel: settings.coachLevel,
        coachLanguage: settings.coachLanguage,
        context: gamePhase(historySansSnapshot.length),
        openingName,
        botReplySan: botMove.san,
        botReplyUci: botMove.uci,
        provider: settings.coachProvider,
        model: effectiveModel,
        effort: settings.coachEffort,
        analysisMode: 'fast' as const,
      };

      lastMoveContextRef.current = {
        playerMoveIndex,
        playerMove: enrichedPlayerMove,
        botMove,
        language: coachLanguage,
        body: requestBody,
      };

      try {
        const done = await apiSse<MoveStreamDelta, MoveStreamDone>(
          '/api/coach/analyze-move',
          {
            method: 'POST',
            body: JSON.stringify(requestBody),
          },
          {
            signal: controller.signal,
            onDelta: (delta) => {
              if (!isCancelled) {
                setCoachInsight((prev) => mergeStreamDelta(prev, delta, 'fast'));
              }
            },
          },
        );

        if (isCancelled) {
          return;
        }

        annotateMove(playerMoveIndex, done.result);
        const nextInsight = insightFromAnalysis(
          done.result,
          enrichedPlayerMove,
          botMove,
          coachLanguage,
          done.routedTier ?? null,
          done.routedModel ?? null,
        );
        setCoachInsight(nextInsight);
        setCanRequestDeep(!nextInsight.fullExplanation);
      } catch (error) {
        if (isCancelled || (error instanceof DOMException && error.name === 'AbortError')) {
          return;
        }
        console.warn('Failed to load AI coach insight', error);
        setCoachInsight({
          ...fallbackCoachInsight(enrichedPlayerMove, botMove, coachLanguage),
          status: 'error',
          errorMessage: error instanceof Error ? error.message : null,
        });
      }
    }

    void runEvalAndCoach();

    return () => {
      isCancelled = true;
      controller.abort();
    };
    // Intentionally keyed on latestPairInfo?.key and coach settings so store eval updates don't abort SSE.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [latestPairInfo?.key, settings.coachProvider, settings.coachEffort, settings.coachLanguage, settings.coachLevel, settings.realTimeCoach, settings.criticalMomentsOnly, providerHasKey]);

  // Speak coach insight aloud when aiVoice setting is active.
  useEffect(() => {
    if (!settings.aiVoice) {
      stopCoachSpeech();
      return;
    }

    if (coachInsight.status !== 'ready' || !latestPairInfo) {
      return;
    }

    const speechKey = `${latestPairInfo.key}:${coachInsight.whatHappened}`;
    if (spokenCoachKeyRef.current === speechKey) {
      return;
    }
    spokenCoachKeyRef.current = speechKey;

    const spokenText = [coachInsight.whatHappened, coachInsight.enemyIdea]
      .filter(Boolean)
      .join('. ');
    speakCoachText(spokenText, settings.coachLanguage);
  }, [
    coachInsight.enemyIdea,
    coachInsight.status,
    coachInsight.whatHappened,
    latestPairInfo,
    settings.aiVoice,
    settings.coachLanguage,
  ]);

  const requestDeepExplanation = async () => {
    const context = lastMoveContextRef.current;
    if (!context || isLoadingDeep || !hasProviderApiKey(settings)) {
      return;
    }

    deepAbortRef.current?.abort();
    const controller = new AbortController();
    deepAbortRef.current = controller;
    setIsLoadingDeep(true);

    try {
      const done = await apiSse<MoveStreamDelta, MoveStreamDone>(
        '/api/coach/analyze-move',
        {
          method: 'POST',
          body: JSON.stringify({
            ...context.body,
            analysisMode: 'deep',
          }),
        },
        {
          signal: controller.signal,
          onDelta: (delta) => {
            setCoachInsight((prev) => mergeStreamDelta(prev, delta, 'deep'));
          },
        },
      );

      annotateMove(context.playerMoveIndex, done.result);
      setCoachInsight(
        insightFromAnalysis(
          done.result,
          context.playerMove,
          context.botMove,
          context.language,
          done.routedTier ?? 'deep',
          done.routedModel ?? effectiveModel,
        ),
      );
      setCanRequestDeep(false);
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'AbortError')) {
        setCoachInsight((prev) => ({
          ...prev,
          status: 'ready',
          errorMessage: error instanceof Error ? error.message : 'Deep explanation failed',
        }));
      }
    } finally {
      if (deepAbortRef.current === controller) {
        deepAbortRef.current = null;
        setIsLoadingDeep(false);
      }
    }
  };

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
  }, [completedGame, effectiveModel, history, playerColor, providerHasKey, settings]);

  useEffect(() => {
    return () => {
      followUpAbortRef.current?.abort();
      deepAbortRef.current?.abort();
      stopCoachSpeech();
      if (resignTimerRef.current !== null) {
        window.clearTimeout(resignTimerRef.current);
      }
    };
  }, []);

  const clearFollowUpState = useCallback(() => {
    followUpRequestIdRef.current += 1;
    followUpAbortRef.current?.abort();
    followUpAbortRef.current = null;
    setFollowUpQuestion('');
    setFollowUpReply(null);
    setFollowUpError(null);
    setIsAskingFollowUp(false);
  }, []);

  const resetClocksForPreset = useCallback((id: TimeControlId) => {
    const preset = TIME_CONTROL_OPTIONS.find((item) => item.id === id);
    const baseMs = preset?.baseMs ?? 0;
    clockFlaggedRef.current = false;
    setClockMs({ w: baseMs, b: baseMs });
  }, []);

  const handleSelectTimeControl = (id: TimeControlId) => {
    setTimeControl(id);
    resetClocksForPreset(id);
  };

  const chooseSide = (nextColor: 'w' | 'b') => {
    clearFollowUpState();
    deepAbortRef.current?.abort();
    stopCoachSpeech();
    setInspectPly(null);
    setMoveGuard(null);
    setPremoveSource(null);
    setQueuedPremove(null);
    setConfirmResign(false);
    resetClocksForPreset(timeControl);
    void updateSettings({ playerColor: nextColor });
    resetGame(nextColor);
  };

  const handleResetGame = () => {
    clearFollowUpState();
    deepAbortRef.current?.abort();
    stopCoachSpeech();
    setInspectPly(null);
    setMoveGuard(null);
    setPremoveSource(null);
    setQueuedPremove(null);
    setConfirmResign(false);
    resetClocksForPreset(timeControl);
    resetGame(playerColor);
  };

  const handleUndoMove = () => {
    stopCoachSpeech();
    setInspectPly(null);
    setMoveGuard(null);
    setPremoveSource(null);
    setQueuedPremove(null);
    setConfirmResign(false);
    undoMove();
  };

  const handleResignClick = () => {
    if (isGameOver || history.length < 2) {
      return;
    }

    if (!confirmResign) {
      setConfirmResign(true);
      if (resignTimerRef.current !== null) {
        window.clearTimeout(resignTimerRef.current);
      }
      resignTimerRef.current = window.setTimeout(() => {
        setConfirmResign(false);
      }, 3500);
      return;
    }

    if (resignTimerRef.current !== null) {
      window.clearTimeout(resignTimerRef.current);
      resignTimerRef.current = null;
    }
    setConfirmResign(false);
    setPremoveSource(null);
    setQueuedPremove(null);
    endGame('loss');
    playFeedback('loss', {
      sound: settings.soundEffects,
      haptic: settings.hapticFeedback,
    });
  };

  const handleSelectSquare = (square: string) => {
    if (inspectPly !== null || isGameOver) {
      return;
    }

    // Allow queueing/cancelling premoves during the bot's turn when move confirmation is off.
    if (turn !== playerColor) {
      if (settings.moveConfirmation) {
        return;
      }

      try {
        const chess = new Chess(fen);
        const piece = chess.get(square as Square);

        if (premoveSource) {
          if (premoveSource === square) {
            setPremoveSource(null);
            return;
          }
          if (piece && piece.color === playerColor) {
            setPremoveSource(square);
            playFeedback('select', {
              sound: settings.soundEffects,
              haptic: settings.hapticFeedback,
            });
            return;
          }
          setQueuedPremove({ from: premoveSource, to: square });
          setPremoveSource(null);
          playFeedback('select', {
            sound: settings.soundEffects,
            haptic: settings.hapticFeedback,
          });
          return;
        }

        if (piece && piece.color === playerColor) {
          setQueuedPremove(null);
          setPremoveSource(square);
          playFeedback('select', {
            sound: settings.soundEffects,
            haptic: settings.hapticFeedback,
          });
        } else {
          setQueuedPremove(null);
        }
      } catch {
        setPremoveSource(null);
        setQueuedPremove(null);
      }
      return;
    }

    if (selectedSquare && selectedSquare !== square && legalMoves.includes(square)) {
      handleBoardMove(selectedSquare, square);
      return;
    }

    if (selectedSquare !== square) {
      const piece = new Chess(fen).get(square as Square);
      if (piece && piece.color === playerColor) {
        playFeedback('select', {
          sound: settings.soundEffects,
          haptic: settings.hapticFeedback,
        });
      }
    }

    selectSquare(square);
  };

  const commitMove = (from: string, to: string) => {
    setMoveGuard(null);
    const moved = makeMove(from, to, {
      autoQueen: settings.autoQueenPromotion,
    });
    if (!moved && !pendingPromotion) {
      playFeedback('illegal', {
        sound: settings.soundEffects,
        haptic: settings.hapticFeedback,
      });
    }
  };

  const handleBoardMove = (from: string, to: string) => {
    if (inspectPly !== null) {
      setInspectPly(null);
      return;
    }

    // Handle drag-and-drop premove while bot is thinking.
    if (turn !== playerColor && !isGameOver) {
      if (settings.moveConfirmation || from === to) {
        return;
      }
      try {
        const piece = new Chess(fen).get(from as Square);
        if (piece && piece.color === playerColor) {
          setQueuedPremove({ from, to });
          setPremoveSource(null);
          playFeedback('select', {
            sound: settings.soundEffects,
            haptic: settings.hapticFeedback,
          });
        }
      } catch {
        // Ignore invalid FEN
      }
      return;
    }

    let sanPreview = '';
    try {
      const testChess = new Chess(fen);
      if (testChess.turn() !== playerColor) {
        return;
      }
      const legalMove = testChess.move({ from, to, promotion: 'q' });
      if (!legalMove) {
        playFeedback('illegal', {
          sound: settings.soundEffects,
          haptic: settings.hapticFeedback,
        });
        return;
      }
      sanPreview = legalMove.san;
    } catch {
      return;
    }

    if (settings.moveConfirmation) {
      setMoveGuard({ from, to, san: sanPreview, mode: 'confirm' });
      playFeedback('select', {
        sound: settings.soundEffects,
        haptic: settings.hapticFeedback,
      });
      return;
    }

    if (settings.blunderShield) {
      const blunder = detectObviousBlunder(fen, from, to);
      if (blunder.isBlunder) {
        setMoveGuard({
          from,
          to,
          san: sanPreview,
          mode: 'blunder',
          reason: blunder.reason,
        });
        playFeedback('illegal', {
          sound: settings.soundEffects,
          haptic: settings.hapticFeedback,
        });
        return;
      }
    }

    commitMove(from, to);
  };

  const handleHint = async () => {
    if (isGameOver || turn !== playerColor || isHintPending || inspectPly !== null) {
      return;
    }

    setIsHintPending(true);
    try {
      const evalRes = await getCachedEval(fen);
      const topCandidate = evalRes.candidates[0];
      if (topCandidate && topCandidate.uci.length >= 4) {
        setHintMove({
          from: topCandidate.uci.slice(0, 2),
          to: topCandidate.uci.slice(2, 4),
        });
        playFeedback('select', {
          sound: settings.soundEffects,
          haptic: settings.hapticFeedback,
        });
      }
    } finally {
      setIsHintPending(false);
    }
  };

  const selectPlyPreview = (ply: number) => {
    if (ply >= history.length) {
      setInspectPly(null);
      return;
    }
    setInspectPly((current) => (current === ply ? null : ply));
  };

  const submitFollowUpQuestion = async (rawQuestion: string, clearInput: boolean) => {
    const trimmed = rawQuestion.trim();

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
    followUpAbortRef.current?.abort();
    const controller = new AbortController();
    followUpAbortRef.current = controller;

    setIsAskingFollowUp(true);
    setFollowUpError(null);
    setFollowUpReply({ fen: targetFen, text: '' });
    if (!clearInput) {
      setMobileCoachExpanded(true);
    }

    try {
      const done = await apiSse<FollowUpStreamDelta, FollowUpStreamDone>(
        '/api/coach/follow-up',
        {
          method: 'POST',
          body: JSON.stringify({
            provider: settings.coachProvider,
            model: effectiveModel,
            effort: settings.coachEffort,
            question: trimmed,
            context: {
              fen: targetFen,
              moveHistory: history.map((move) => move.san),
              language: settings.coachLanguage,
            },
          }),
        },
        {
          signal: controller.signal,
          onDelta: (delta) => {
            if (followUpRequestIdRef.current === requestId) {
              setFollowUpReply({ fen: targetFen, text: delta.text });
            }
          },
        },
      );

      if (followUpRequestIdRef.current !== requestId) {
        return;
      }

      setFollowUpReply({ fen: targetFen, text: done.result.trim() });
      if (clearInput) {
        setFollowUpQuestion('');
      }
    } catch (error) {
      if (
        followUpRequestIdRef.current !== requestId ||
        (error instanceof DOMException && error.name === 'AbortError')
      ) {
        return;
      }

      setFollowUpReply(null);
      setFollowUpError({
        fen: targetFen,
        message: error instanceof Error ? error.message : 'Coach request failed',
      });
    } finally {
      if (followUpRequestIdRef.current === requestId) {
        followUpAbortRef.current = null;
        setIsAskingFollowUp(false);
      }
    }
  };

  const handleFollowUpSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void submitFollowUpQuestion(followUpQuestion, true);
  };

  const handleQuickAsk = (question: string) => {
    void submitFollowUpQuestion(question, false);
  };

  const qualityLabel = coachInsight.quality
    ? getMoveQualityLabel(coachInsight.quality, settings.coachLanguage)
    : null;
  const visibleFollowUpReply =
    followUpReply?.fen === fen && followUpReply.text.length > 0 ? followUpReply.text : null;
  const visibleFollowUpError = followUpError?.fen === fen ? followUpError.message : null;
  const shownEvalCp =
    inspectedMove?.evalAfter ??
    liveEvalCp ??
    history.at(-1)?.evalAfter ??
    null;
  const isCoachLive =
    coachInsight.status === 'loading' || coachInsight.status === 'streaming' || isLoadingDeep;

  const renderPlayerCard = (color: 'w' | 'b') => {
    const isPlayer = color === playerColor;
    const captured =
      color === 'w' ? capturedSummary.capturedByWhite : capturedSummary.capturedByBlack;
    const advantage =
      color === 'w'
        ? Math.max(0, capturedSummary.whiteAdvantage)
        : Math.max(0, -capturedSummary.whiteAdvantage);
    const remainingMs = clockMs[color];
    const showClock = timeControl !== 'none';

    return (
      <div className="play-player-card" data-active={!isGameOver && turn === color}>
        <Image
          alt=""
          aria-hidden="true"
          height={isPlayer ? 600 : 483}
          src={isPlayer ? '/assets/logo-v3.webp' : '/assets/opponent-icon-v3.webp'}
          unoptimized
          width={isPlayer ? 360 : 280}
        />
        <div className="play-player-card__info">
          <div className="play-player-card__head">
            <strong>{isPlayer ? 'You' : 'Midnight Meow'}</strong>
            {showClock ? (
              <span
                className="play-clock-badge"
                data-active={!isGameOver && turn === color && history.length > 0 ? 'true' : undefined}
                data-low-time={remainingMs > 0 && remainingMs <= 20_000 ? 'true' : undefined}
              >
                {formatClockMs(remainingMs)}
              </span>
            ) : null}
          </div>
          <span>
            {isPlayer
              ? `${username} · ${colorName(playerColor)}`
              : `Level ${settings.botStrength}`}
          </span>
          {settings.showCapturedPieces && (captured.length > 0 || advantage > 0) ? (
            <div className="play-captured">
              {captured.length > 0 ? (
                <span className="play-captured__pieces">
                  {captured.map((piece) => piece.symbol).join('')}
                </span>
              ) : null}
              {advantage > 0 ? (
                <span className="play-captured__adv">+{advantage}</span>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>
    );
  };

  const activeTierLabel = coachInsight.routedModel
    ? `${coachInsight.routedTier === 'fast' ? '⚡' : '✦'} ${shortModelLabel(coachInsight.routedModel)}`
    : `${getProviderLabel(settings.coachProvider)} · ${shortModelLabel(effectiveModel)}`;

  const guardTitle = moveGuard
    ? moveGuard.mode === 'blunder'
      ? (settings.coachLanguage === 'th' ? `Blunder Shield เตือนตา ${moveGuard.san}` : `Blunder Shield: ${moveGuard.san}`)
      : (settings.coachLanguage === 'th' ? `ยืนยันตาเดิน ${moveGuard.san}?` : `Confirm ${moveGuard.san}?`)
    : null;
  const guardDescription = moveGuard
    ? moveGuard.mode === 'blunder'
      ? moveGuard.reason === 'mate-in-one'
        ? (settings.coachLanguage === 'th' ? 'ตานี้อาจเปิดช่องให้บอทรุกจนใน 1 ตา' : 'This allows checkmate in 1 move.')
        : (settings.coachLanguage === 'th' ? 'หมากที่เพิ่งขยับอาจถูกกินฟรีได้ ลองเช็กอีกทีก่อนไหม' : 'The moved piece may hang material.')
      : (settings.coachLanguage === 'th' ? 'แตะยืนยันเพื่อเดินตานี้' : 'Tap Confirm to commit this move.')
    : null;

  const displayedSelectedSquare =
    inspectPly !== null ? null : (turn === playerColor ? selectedSquare : premoveSource);
  const displayedLegalMoves =
    inspectPly !== null || !settings.legalMoveOverlay
      ? []
      : turn === playerColor
        ? legalMoves
        : premoveTargetSquares;

  return (
    <section
      aria-labelledby="play-title"
      className="play-page"
      data-zen={settings.zenMode ? 'true' : undefined}
    >
      <div className="play-page__top">
        <div className="play-brand">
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
            <h1 id="play-title">Purrmate</h1>
            <span>Chess for everyone</span>
          </div>
        </div>
        <div className="play-top-actions">
          {settings.showOpeningName && openingName ? (
            <span className="play-opening-badge">{openingName}</span>
          ) : null}
          <span className="play-turn-pill">{colorName(turn)} turn</span>
          <Link className="play-settings-link" href="/settings">
            Settings
          </Link>
        </div>
      </div>

      <PlayMoveTimeline
        history={history}
        inspectPly={inspectPly}
        latestStripChipRef={latestStripChipRef}
        moveRows={moveRows}
        onSelectPly={selectPlyPreview}
      />

      <div className="play-matchup" aria-label="Players">
        {renderPlayerCard(playerColor)}
        <span className="play-versus">VS</span>
        {renderPlayerCard(playerColor === 'w' ? 'b' : 'w')}
      </div>

      <div className="play-page__board">
        {settings.showEvalBar ? <EvalBar evalCp={shownEvalCp} /> : null}

        {inspectPly !== null ? (
          <div className="play-guard-banner" role="status">
            <div className="play-guard-banner__copy">
              <strong>
                {settings.coachLanguage === 'th'
                  ? `กำลังดูตาที่ ${inspectPly} (${inspectedMove?.san ?? ''})`
                  : `Viewing ply ${inspectPly} (${inspectedMove?.san ?? ''})`}
              </strong>
              <span>
                {inspectedMove?.aiShortCommentary ??
                  (settings.coachLanguage === 'th'
                    ? 'แตะเพื่อกลับมาเดินเกมต่อ'
                    : 'Return to live position to move')}
              </span>
            </div>
            <div className="play-guard-banner__actions">
              <button
                data-primary="true"
                onClick={() => setInspectPly(null)}
                type="button"
              >
                {settings.coachLanguage === 'th' ? 'กลับตาล่าสุด' : 'Back to live'}
              </button>
            </div>
          </div>
        ) : null}

        {moveGuard ? (
          <div
            className="play-guard-banner"
            data-tone={moveGuard.mode}
            role="alert"
          >
            <div className="play-guard-banner__copy">
              <strong>{guardTitle}</strong>
              <span>{guardDescription}</span>
            </div>
            <div className="play-guard-banner__actions">
              <button onClick={() => setMoveGuard(null)} type="button">
                {settings.coachLanguage === 'th' ? 'เลือกใหม่' : 'Cancel'}
              </button>
              <button
                data-primary="true"
                onClick={() => commitMove(moveGuard.from, moveGuard.to)}
                type="button"
              >
                {moveGuard.mode === 'blunder'
                  ? (settings.coachLanguage === 'th' ? 'เดินต่อเลย' : 'Play anyway')
                  : (settings.coachLanguage === 'th' ? 'ยืนยัน' : 'Confirm')}
              </button>
            </div>
          </div>
        ) : null}

        <ChessBoard
          arrows={boardArrows}
          boardTheme={settings.boardTheme}
          checkSquare={checkSquare}
          fen={displayedFen}
          flipped={isBoardFlipped}
          focusSquares={isGameOver ? [] : (inspectedMove?.focusSquares ?? coachInsight.focusSquares)}
          inputMode={settings.pieceDragOrTap}
          interactive={inspectPly === null}
          lastMove={displayedLastMove}
          legalMoves={displayedLegalMoves}
          onCancelPromotion={cancelPromotion}
          onMove={handleBoardMove}
          onSelectPromotion={completePromotion}
          onSelectSquare={inspectPly === null ? handleSelectSquare : noopBoardFn}
          pendingPromotion={
            pendingPromotion && inspectPly === null
              ? { ...pendingPromotion, color: playerColor }
              : null
          }
          pieceSet={settings.pieceSet}
          premove={inspectPly === null ? queuedPremove : null}
          recentEnemyMove={recentEnemyMove}
          selectedSquare={displayedSelectedSquare}
          showCoordinates={settings.boardCoordinates}
          threatSquares={threatenedPlayerSquares}
        />
      </div>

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

      <PlayCoachPanel
        activeTierLabel={activeTierLabel}
        canRequestDeep={canRequestDeep}
        coachCopy={coachCopy}
        coachInsight={coachInsight}
        followUpQuestion={followUpQuestion}
        isAskingFollowUp={isAskingFollowUp}
        isCoachLive={isCoachLive}
        isLoadingDeep={isLoadingDeep}
        language={settings.coachLanguage}
        mobileCoachExpanded={mobileCoachExpanded}
        onChangeFollowUpQuestion={setFollowUpQuestion}
        onQuickAsk={handleQuickAsk}
        onRequestDeep={() => void requestDeepExplanation()}
        onSubmitFollowUp={handleFollowUpSubmit}
        onToggleMobileExpand={() => setMobileCoachExpanded((open) => !open)}
        providerHasKey={providerHasKey}
        qualityLabel={qualityLabel}
        visibleFollowUpError={visibleFollowUpError}
        visibleFollowUpReply={visibleFollowUpReply}
      />

      <PlayControlBar
        allowUndo={allowUndo}
        canChangeClock={history.length === 0 || isGameOver}
        canHint={!isGameOver && turn === playerColor && !isHintPending && inspectPly === null}
        canResign={!isGameOver && history.length >= 2}
        confirmResign={confirmResign}
        isFlipped={settings.flipBoard}
        isHintPending={isHintPending}
        isSettingsLoading={isSettingsLoading}
        onChooseSide={chooseSide}
        onFlip={() => void updateSettings({ flipBoard: !settings.flipBoard })}
        onHint={() => void handleHint()}
        onNewGame={handleResetGame}
        onResignClick={handleResignClick}
        onSelectTimeControl={handleSelectTimeControl}
        onUndo={handleUndoMove}
        playerColor={playerColor}
        showHint={settings.hintButton}
        status={status}
        timeControl={timeControl}
        turnLabel={`${colorName(turn)} to move`}
      />
    </section>
  );
}
