'use client';

import { Chess, type Move, type Square } from 'chess.js';
import { create } from 'zustand';

import { apiJson } from '@/client/api';
import {
  createGame,
  createMoveNode,
  getGameState,
  getLegalMoves,
  getMoveQuality,
  isPromotionMove,
  makeMove as makeChessMove,
} from '@/engine/chessLogic';
import { chooseFallbackBotMove } from '@/engine/fallbackBot';
import type { AIAnalysisResponse, GameState, MoveNode } from '@/types/chess';

export type MoveFeedbackDetails = {
  from: string;
  to: string;
  san: string;
  captured: boolean;
  isCheck: boolean;
  isCastle: boolean;
  isGameOver: boolean;
  result: GameState['result'];
  key: string;
};

type ActiveGameRecord = {
  history: MoveNode[];
  playerColor: 'w' | 'b';
  currentMoveIndex: number;
  updatedAt: number;
};

type GameStore = GameState & {
  turn: 'w' | 'b';
  startFen: string;
  lastMoveDetails: MoveFeedbackDetails | null;
  canUndo: () => boolean;
  resetGame: (playerColor?: 'w' | 'b') => void;
  startFromFen: (fen: string, playerColor?: 'w' | 'b') => boolean;
  endGame: (result: NonNullable<GameState['result']>) => void;
  selectSquare: (square: string) => void;
  makeMove: (
    from: string,
    to: string,
    options?: { autoQueen?: boolean; promotion?: 'q' | 'r' | 'b' | 'n' },
  ) => boolean;
  completePromotion: (piece: 'q' | 'r' | 'b' | 'n') => boolean;
  cancelPromotion: () => void;
  makeBotMove: (botStrength?: number) => boolean;
  applyBotUciMove: (uci: string) => boolean;
  undoMove: () => void;
  setMoveEval: (
    moveIndex: number,
    payload: {
      evalBefore: number | null;
      evalAfter: number | null;
      stockfishBestMove: string | null;
      stockfishBestLine: string[] | null;
    },
  ) => void;
  annotateMove: (moveIndex: number, analysis: AIAnalysisResponse) => void;
  resumeActiveGame: () => Promise<boolean>;
  setHintMove: (move: { from: string; to: string } | null) => void;
  clearHint: () => void;
};

const ACTIVE_GAME_SAVE_DELAY_MS = 500;
const ACTIVE_GAME_STORAGE_KEY = 'private-chess.active-game';
const INITIAL_FEN = new Chess().fen();

let saveTimer: ReturnType<typeof setTimeout> | null = null;

function makeInitialState(
  playerColor: 'w' | 'b' = 'w',
  startFen = INITIAL_FEN,
): GameState & {
  turn: 'w' | 'b';
  startFen: string;
  lastMoveDetails: MoveFeedbackDetails | null;
} {
  const chess = createGame(startFen);
  const state = getGameState(chess);

  return {
    fen: state.fen,
    turn: state.turn,
    startFen,
    isGameOver: state.isCheckmate || state.isDraw,
    result: null,
    history: [],
    currentMoveIndex: 0,
    selectedSquare: null,
    legalMoves: [],
    lastMove: null,
    lastMoveDetails: null,
    currentEval: 0,
    currentBestLine: [],
    isAnalyzing: false,
    coachMessage: null,
    coachMessageType: null,
    isSimulationMode: false,
    simulationParentIndex: null,
    simulationHistory: [],
    pendingMove: null,
    pendingPromotion: null,
    playerColor,
    hintMove: null,
  };
}

function resultForPosition(chess: Chess, playerColor: 'w' | 'b'): GameState['result'] {
  if (chess.isDraw()) {
    return 'draw';
  }

  if (!chess.isCheckmate()) {
    return null;
  }

  return chess.turn() === playerColor ? 'loss' : 'win';
}

function detailsForMove(
  chess: Chess,
  move: Move,
  playerColor: 'w' | 'b',
  ply: number,
): MoveFeedbackDetails {
  return {
    from: move.from,
    to: move.to,
    san: move.san,
    captured: Boolean(move.captured) || move.flags.includes('e'),
    isCheck: chess.isCheck(),
    isCastle: move.flags.includes('k') || move.flags.includes('q'),
    isGameOver: chess.isGameOver(),
    result: resultForPosition(chess, playerColor),
    key: `${ply}:${move.from}${move.to}:${move.san}`,
  };
}

function stateFromChess(
  chess: Chess,
  patch: Partial<GameState> & Pick<GameState, 'history' | 'playerColor'> & {
    lastMoveDetails?: MoveFeedbackDetails | null;
    startFen?: string;
  },
): GameState & { turn: 'w' | 'b'; startFen: string; lastMoveDetails: MoveFeedbackDetails | null } {
  const gameState = getGameState(chess);
  const startFen = patch.startFen ?? INITIAL_FEN;

  return {
    ...makeInitialState(patch.playerColor, startFen),
    ...patch,
    startFen,
    fen: gameState.fen,
    turn: gameState.turn,
    isGameOver: gameState.isCheckmate || gameState.isDraw,
    result: resultForPosition(chess, patch.playerColor),
    currentMoveIndex: patch.history.length,
    selectedSquare: null,
    legalMoves: [],
    hintMove: patch.hintMove ?? null,
    lastMoveDetails: patch.lastMoveDetails ?? null,
  };
}

function chessFromHistory(
  history: MoveNode[],
  currentMoveIndex = history.length,
  fallbackFen = INITIAL_FEN,
) {
  const visibleHistory = history.slice(0, currentMoveIndex);
  const fen = visibleHistory.at(-1)?.fen ?? fallbackFen;

  return createGame(fen);
}

function lastMoveFromMove(move: Move | null): GameState['lastMove'] {
  return move ? { from: move.from, to: move.to } : null;
}

function sanitizeMoveNode(node: MoveNode, depth = 0): MoveNode {
  const nextVariations =
    depth < 2 && Array.isArray(node.variations)
      ? node.variations
          .slice(0, 3)
          .map((line) => line.slice(0, 5).map((item) => sanitizeMoveNode(item, depth + 1)))
      : [];

  return {
    moveNumber: node.moveNumber,
    san: node.san.slice(0, 32),
    uci: node.uci.slice(0, 16),
    fen: node.fen.slice(0, 200),
    player: node.player,
    evalBefore: node.evalBefore,
    evalAfter: node.evalAfter,
    evalChange: node.evalChange,
    quality: node.quality,
    aiCommentary: node.aiCommentary ? node.aiCommentary.slice(0, 5000) : null,
    aiShortCommentary: node.aiShortCommentary ? node.aiShortCommentary.slice(0, 120) : null,
    stockfishBestMove: node.stockfishBestMove ? node.stockfishBestMove.slice(0, 32) : null,
    stockfishBestLine: node.stockfishBestLine
      ? node.stockfishBestLine.slice(0, 20).map((move) => move.slice(0, 32))
      : null,
    variations: nextVariations,
    timestamp: node.timestamp,
    ...(node.focusSquares ? { focusSquares: node.focusSquares.slice(0, 4) } : {}),
    ...(node.tags ? { tags: node.tags.slice(0, 4).map((t) => t.slice(0, 32)) } : {}),
    ...(node.botReplySan !== undefined
      ? { botReplySan: node.botReplySan ? node.botReplySan.slice(0, 32) : null }
      : {}),
    ...(node.botReplyExplanation !== undefined
      ? { botReplyExplanation: node.botReplyExplanation ? node.botReplyExplanation.slice(0, 5000) : null }
      : {}),
  };
}

function sanitizeHistoryForSync(history: MoveNode[]): MoveNode[] {
  return history.slice(-240).map((node) => sanitizeMoveNode(node));
}

function saveActiveGameLocally(record: ActiveGameRecord) {
  if (typeof window === 'undefined') {
    return;
  }

  window.localStorage.setItem(ACTIVE_GAME_STORAGE_KEY, JSON.stringify(record));
}

function clearActiveGameLocally() {
  if (typeof window === 'undefined') {
    return;
  }

  window.localStorage.removeItem(ACTIVE_GAME_STORAGE_KEY);
}

function pushActiveGameRemote(record: ActiveGameRecord) {
  if (typeof window === 'undefined') {
    return;
  }

  void apiJson('/api/active-game', {
    method: 'PUT',
    body: JSON.stringify({
      history: sanitizeHistoryForSync(record.history),
      playerColor: record.playerColor,
      currentMoveIndex: Math.min(record.currentMoveIndex, 240),
      updatedAt: record.updatedAt,
    }),
  }).catch(() => undefined);
}

function clearActiveGameRemote() {
  if (typeof window === 'undefined') {
    return;
  }

  void apiJson('/api/active-game', { method: 'DELETE' }).catch(() => undefined);
}

function clearActiveGameAll() {
  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = null;
  }
  clearActiveGameLocally();
  clearActiveGameRemote();
}

function loadActiveGameLocally(): ActiveGameRecord | null {
  if (typeof window === 'undefined') {
    return null;
  }

  try {
    const rawRecord = window.localStorage.getItem(ACTIVE_GAME_STORAGE_KEY);

    if (!rawRecord) {
      return null;
    }

    const record = JSON.parse(rawRecord) as Partial<ActiveGameRecord>;

    if (
      !Array.isArray(record.history) ||
      (record.playerColor !== 'w' && record.playerColor !== 'b') ||
      typeof record.currentMoveIndex !== 'number'
    ) {
      clearActiveGameLocally();
      return null;
    }

    return {
      history: record.history,
      playerColor: record.playerColor,
      currentMoveIndex: record.currentMoveIndex,
      updatedAt: typeof record.updatedAt === 'number' ? record.updatedAt : 0,
    };
  } catch {
    clearActiveGameLocally();
    return null;
  }
}

function scheduleActiveGameSave(get: () => GameStore) {
  if (saveTimer) {
    clearTimeout(saveTimer);
  }

  saveTimer = setTimeout(() => {
    saveTimer = null;
    const { history, playerColor, currentMoveIndex, isGameOver } = get();

    if (isGameOver || history.length === 0) {
      clearActiveGameLocally();
      clearActiveGameRemote();
      return;
    }

    const record: ActiveGameRecord = {
      history,
      playerColor,
      currentMoveIndex,
      updatedAt: Date.now(),
    };

    saveActiveGameLocally(record);
    pushActiveGameRemote(record);
  }, ACTIVE_GAME_SAVE_DELAY_MS);
}

function appendMove(
  chess: Chess,
  move: Move,
  history: MoveNode[],
) {
  return [
    ...history,
    createMoveNode(chess, move, history.length + 1, null, null, null),
  ];
}

function applyBotFallback(chess: Chess, botStrength = 10) {
  const preferredMove = chooseFallbackBotMove(chess.fen(), botStrength);

  if (!preferredMove) {
    return null;
  }

  return chess.move({
    from: preferredMove.from,
    to: preferredMove.to,
    promotion: preferredMove.promotion ?? 'q',
  });
}

function getMinimumHistoryLength(playerColor: 'w' | 'b') {
  return playerColor === 'b' ? 1 : 0;
}

export const useGameStore = create<GameStore>((set, get) => ({
  ...makeInitialState(),

  canUndo: () => {
    const { currentMoveIndex, history, playerColor, startFen } = get();
    const minLen = startFen !== INITIAL_FEN ? 0 : getMinimumHistoryLength(playerColor);

    return history.length > 0 && currentMoveIndex > minLen;
  },

  resetGame: (playerColor) => {
    const nextPlayerColor = playerColor ?? get().playerColor;
    const chess = createGame();
    clearActiveGameAll();

    set({
      ...stateFromChess(chess, {
        history: [],
        playerColor: nextPlayerColor,
        startFen: INITIAL_FEN,
        lastMoveDetails: null,
      }),
      lastMove: null,
    });
  },

  startFromFen: (fen, playerColor) => {
    let chess: Chess;
    try {
      chess = createGame(fen);
    } catch {
      return false;
    }

    if (chess.isGameOver()) {
      return false;
    }

    const nextPlayerColor = playerColor ?? get().playerColor;
    clearActiveGameAll();

    set({
      ...stateFromChess(chess, {
        history: [],
        playerColor: nextPlayerColor,
        startFen: chess.fen(),
        lastMoveDetails: null,
      }),
      lastMove: null,
    });
    return true;
  },

  endGame: (result) => {
    clearActiveGameAll();
    set({
      isGameOver: true,
      result,
      selectedSquare: null,
      legalMoves: [],
      pendingMove: null,
      pendingPromotion: null,
    });
  },

  selectSquare: (square) => {
    const { history, currentMoveIndex, selectedSquare, playerColor, isGameOver, startFen } = get();

    if (isGameOver) {
      return;
    }

    const chess = chessFromHistory(history, currentMoveIndex, startFen);
    const turn = chess.turn();

    if (turn !== playerColor) {
      return;
    }

    const piece = chess.get(square as Square);

    if (selectedSquare === square) {
      set({ selectedSquare: null, legalMoves: [] });
      return;
    }

    if (selectedSquare && get().legalMoves.includes(square)) {
      get().makeMove(selectedSquare, square);
      return;
    }

    if (!piece || piece.color !== turn) {
      set({ selectedSquare: null, legalMoves: [] });
      return;
    }

    const legalMoves = getLegalMoves(chess, square).map((move) => move.to);
    set({ selectedSquare: square, legalMoves });
  },

  makeMove: (from, to, options = {}) => {
    const { history, currentMoveIndex, playerColor, isGameOver, startFen } = get();

    if (isGameOver) {
      return false;
    }

    const chess = chessFromHistory(history, currentMoveIndex, startFen);

    if (chess.turn() !== playerColor) {
      return false;
    }

    const autoQueen = options.autoQueen ?? true;
    const isPromotion = isPromotionMove(chess, from, to);
    if (isPromotion && !options.promotion && !autoQueen) {
      set({
        pendingPromotion: { from, to },
        selectedSquare: null,
        legalMoves: [],
      });
      return false;
    }

    const promotion = isPromotion ? (options.promotion ?? 'q') : undefined;
    const result = makeChessMove(chess, from, to, promotion);

    if (!result) {
      return false;
    }

    const nextHistory = appendMove(chess, result.move, history.slice(0, currentMoveIndex));
    set({
      ...stateFromChess(chess, {
        history: nextHistory,
        playerColor,
        startFen,
        lastMoveDetails: detailsForMove(chess, result.move, playerColor, nextHistory.length),
      }),
      lastMove: lastMoveFromMove(result.move),
    });
    scheduleActiveGameSave(get);
    return true;
  },

  completePromotion: (piece) => {
    const { pendingPromotion } = get();
    if (!pendingPromotion) {
      return false;
    }

    return get().makeMove(pendingPromotion.from, pendingPromotion.to, {
      promotion: piece,
      autoQueen: true,
    });
  },

  cancelPromotion: () => {
    set({ pendingPromotion: null });
  },

  makeBotMove: (botStrength = 10) => {
    const { history, currentMoveIndex, playerColor, startFen } = get();
    const chess = chessFromHistory(history, currentMoveIndex, startFen);

    if (chess.turn() === playerColor || chess.isGameOver()) {
      return false;
    }

    const move = applyBotFallback(chess, botStrength);

    if (!move) {
      return false;
    }

    const nextHistory = appendMove(chess, move, history.slice(0, currentMoveIndex));
    set({
      ...stateFromChess(chess, {
        history: nextHistory,
        playerColor,
        startFen,
        lastMoveDetails: detailsForMove(chess, move, playerColor, nextHistory.length),
      }),
      lastMove: lastMoveFromMove(move),
    });
    scheduleActiveGameSave(get);
    return true;
  },

  applyBotUciMove: (uci) => {
    const { history, currentMoveIndex, playerColor, startFen } = get();
    const chess = chessFromHistory(history, currentMoveIndex, startFen);

    if (chess.turn() === playerColor || chess.isGameOver()) {
      return false;
    }

    const trimmed = uci.trim();
    if (!/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(trimmed)) {
      return false;
    }

    const from = trimmed.slice(0, 2);
    const to = trimmed.slice(2, 4);
    const promotion = trimmed[4] as 'q' | 'r' | 'b' | 'n' | undefined;
    const result = makeChessMove(chess, from, to, promotion);

    if (!result) {
      return false;
    }

    const nextHistory = appendMove(chess, result.move, history.slice(0, currentMoveIndex));
    set({
      ...stateFromChess(chess, {
        history: nextHistory,
        playerColor,
        startFen,
        lastMoveDetails: detailsForMove(chess, result.move, playerColor, nextHistory.length),
      }),
      lastMove: lastMoveFromMove(result.move),
    });
    scheduleActiveGameSave(get);
    return true;
  },

  undoMove: () => {
    const { history, currentMoveIndex, playerColor, startFen } = get();
    const minimumHistoryLength = startFen !== INITIAL_FEN ? 0 : getMinimumHistoryLength(playerColor);

    if (currentMoveIndex <= minimumHistoryLength) {
      return;
    }

    const nextMoveIndex = Math.max(minimumHistoryLength, currentMoveIndex - 2);
    const nextHistory = history.slice(0, nextMoveIndex);
    const chess = chessFromHistory(nextHistory, nextHistory.length, startFen);

    set({
      ...stateFromChess(chess, {
        history: nextHistory,
        playerColor,
        startFen,
        lastMoveDetails: null,
      }),
      lastMove: nextHistory.at(-1)
        ? {
            from: nextHistory.at(-1)!.uci.slice(0, 2),
            to: nextHistory.at(-1)!.uci.slice(2, 4),
          }
        : null,
    });
    scheduleActiveGameSave(get);
  },

  setMoveEval: (moveIndex, payload) => {
    const { history } = get();

    if (moveIndex < 0 || moveIndex >= history.length) {
      return;
    }

    const target = history[moveIndex];
    const evalBefore = payload.evalBefore ?? target.evalBefore;
    const evalAfter = payload.evalAfter ?? target.evalAfter;
    const evalChange =
      evalBefore !== null && evalAfter !== null
        ? evalAfter - evalBefore
        : target.evalChange;
    const quality =
      evalBefore !== null && evalAfter !== null
        ? getMoveQuality(evalBefore, evalAfter, target.player)
        : target.quality;

    const updated: MoveNode = {
      ...target,
      evalBefore,
      evalAfter,
      evalChange,
      quality,
      stockfishBestMove: payload.stockfishBestMove ?? target.stockfishBestMove,
      stockfishBestLine: payload.stockfishBestLine ?? target.stockfishBestLine,
    };

    const nextHistory = history.map((move, index) => (index === moveIndex ? updated : move));
    set({ history: nextHistory });
    scheduleActiveGameSave(get);
  },

  annotateMove: (moveIndex, analysis) => {
    const { history } = get();

    if (moveIndex < 0 || moveIndex >= history.length) {
      return;
    }

    const target = history[moveIndex];
    const updated: MoveNode = {
      ...target,
      aiCommentary: analysis.fullExplanation,
      aiShortCommentary: analysis.shortSummary,
      quality: analysis.quality ?? target.quality,
      focusSquares: analysis.focusSquares,
      tags: analysis.tags,
      botReplySan: analysis.botReplySan ?? target.botReplySan,
      botReplyExplanation: analysis.botReplyExplanation ?? target.botReplyExplanation,
    };

    const nextHistory = history.map((move, index) => (index === moveIndex ? updated : move));
    set({ history: nextHistory });
    scheduleActiveGameSave(get);
  },

  resumeActiveGame: async () => {
    const [local, remote] = await Promise.all([
      Promise.resolve(loadActiveGameLocally()),
      apiJson<{ activeGame: ActiveGameRecord | null }>('/api/active-game')
        .then((res) => res.activeGame)
        .catch(() => null),
    ]);

    const localValid = local && local.history.length > 0 ? local : null;
    const remoteValid = remote && remote.history.length > 0 ? remote : null;

    if (!localValid && !remoteValid) {
      return false;
    }

    let chosen: ActiveGameRecord;
    let source: 'local' | 'remote';
    if (localValid && remoteValid) {
      if (remoteValid.updatedAt >= localValid.updatedAt) {
        chosen = remoteValid;
        source = 'remote';
      } else {
        chosen = localValid;
        source = 'local';
      }
    } else if (remoteValid) {
      chosen = remoteValid;
      source = 'remote';
    } else {
      chosen = localValid!;
      source = 'local';
    }

    const currentMoveIndex = Math.min(chosen.currentMoveIndex, chosen.history.length);
    const history = chosen.history.slice(0, currentMoveIndex);
    let chess: Chess;
    try {
      chess = chessFromHistory(history, history.length);
    } catch {
      clearActiveGameLocally();
      return false;
    }

    if (source === 'remote') {
      saveActiveGameLocally(chosen);
    } else if (!remoteValid || localValid!.updatedAt > remoteValid.updatedAt) {
      pushActiveGameRemote(chosen);
    }

    set({
      ...stateFromChess(chess, {
        history,
        playerColor: chosen.playerColor,
        startFen: INITIAL_FEN,
        lastMoveDetails: null,
      }),
      currentMoveIndex,
      lastMove: history.at(-1)
        ? {
            from: history.at(-1)!.uci.slice(0, 2),
            to: history.at(-1)!.uci.slice(2, 4),
          }
        : null,
    });

    return true;
  },

  setHintMove: (move) => {
    set({ hintMove: move });
  },

  clearHint: () => {
    set({ hintMove: null });
  },
}));
