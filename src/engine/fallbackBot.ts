import { Chess, type Move, type PieceSymbol } from 'chess.js';

export type FallbackBotMove = {
  uci: string;
  from: string;
  to: string;
  promotion?: 'q' | 'r' | 'b' | 'n';
};

const MATE_SCORE = 100000;
const INF = 200000;
const CENTER_SQUARES = new Set(['d4', 'e4', 'd5', 'e5']);

const PIECE_VALUES: Record<PieceSymbol, number> = {
  p: 100,
  n: 320,
  b: 330,
  r: 500,
  q: 900,
  k: 20000,
};

// Piece-square tables from White's point of view (index 0 = a8, index 63 = h1).
const PAWN_PST = [
   0,  0,  0,  0,  0,  0,  0,  0,
  50, 50, 50, 50, 50, 50, 50, 50,
  10, 10, 20, 30, 30, 20, 10, 10,
   5,  5, 10, 27, 27, 10,  5,  5,
   0,  0,  0, 24, 24,  0,  0,  0,
   5, -5,-10,  0,  0,-10, -5,  5,
   5, 10, 10,-22,-22, 10, 10,  5,
   0,  0,  0,  0,  0,  0,  0,  0,
];

const KNIGHT_PST = [
  -50,-40,-30,-30,-30,-30,-40,-50,
  -40,-20,  0,  0,  0,  0,-20,-40,
  -30,  0, 12, 16, 16, 12,  0,-30,
  -30,  5, 16, 20, 20, 16,  5,-30,
  -30,  0, 16, 20, 20, 16,  0,-30,
  -30,  5, 12, 16, 16, 12,  5,-30,
  -40,-20,  0,  5,  5,  0,-20,-40,
  -50,-40,-30,-30,-30,-30,-40,-50,
];

const BISHOP_PST = [
  -20,-10,-10,-10,-10,-10,-10,-20,
  -10,  0,  0,  0,  0,  0,  0,-10,
  -10,  0,  8, 12, 12,  8,  0,-10,
  -10,  6,  6, 12, 12,  6,  6,-10,
  -10,  0, 12, 12, 12, 12,  0,-10,
  -10, 10, 10, 10, 10, 10, 10,-10,
  -10,  6,  0,  0,  0,  0,  6,-10,
  -20,-10,-10,-10,-10,-10,-10,-20,
];

const ROOK_PST = [
   0,  0,  0,  4,  4,  0,  0,  0,
  10, 16, 16, 16, 16, 16, 16, 10,
  -5,  0,  0,  0,  0,  0,  0, -5,
  -5,  0,  0,  0,  0,  0,  0, -5,
  -5,  0,  0,  0,  0,  0,  0, -5,
  -5,  0,  0,  0,  0,  0,  0, -5,
  -5,  0,  0,  0,  0,  0,  0, -5,
   0,  0,  2,  8,  8,  2,  0,  0,
];

const QUEEN_PST = [
  -20,-10,-10, -5, -5,-10,-10,-20,
  -10,  0,  0,  0,  0,  0,  0,-10,
  -10,  0,  5,  5,  5,  5,  0,-10,
   -5,  0,  5,  6,  6,  5,  0, -5,
    0,  0,  5,  6,  6,  5,  0, -5,
  -10,  5,  5,  5,  5,  5,  0,-10,
  -10,  0,  5,  0,  0,  0,  0,-10,
  -20,-10,-10, -5, -5,-10,-10,-20,
];

const KING_MIDGAME_PST = [
  -30,-40,-40,-50,-50,-40,-40,-30,
  -30,-40,-40,-50,-50,-40,-40,-30,
  -30,-40,-40,-50,-50,-40,-40,-30,
  -30,-40,-40,-50,-50,-40,-40,-30,
  -20,-30,-30,-40,-40,-30,-30,-20,
  -10,-20,-20,-20,-20,-20,-20,-10,
   20, 20,  0,  0,  0,  0, 20, 20,
   20, 32, 10,  0,  0, 10, 32, 20,
];

const KING_ENDGAME_PST = [
  -50,-40,-30,-20,-20,-30,-40,-50,
  -30,-20,-10,  0,  0,-10,-20,-30,
  -30,-10, 20, 30, 30, 20,-10,-30,
  -30,-10, 30, 40, 40, 30,-10,-30,
  -30,-10, 30, 40, 40, 30,-10,-30,
  -30,-10, 20, 30, 30, 20,-10,-30,
  -30,-30,  0,  0,  0,  0,-30,-30,
  -50,-30,-30,-30,-30,-30,-30,-50,
];

const PIECE_PST: Record<Exclude<PieceSymbol, 'k'>, number[]> = {
  p: PAWN_PST,
  n: KNIGHT_PST,
  b: BISHOP_PST,
  r: ROOK_PST,
  q: QUEEN_PST,
};

type SearchState = {
  nodes: number;
  timedOut: boolean;
  enforceTimeout: boolean;
};

type ScoredRootMove = {
  move: Move;
  uci: string;
  score: number;
};

function moveToUci(move: Move): string {
  return `${move.from}${move.to}${move.promotion ?? ''}`;
}

function toFallbackBotMove(move: Move): FallbackBotMove {
  const promotion =
    move.promotion === 'q' ||
    move.promotion === 'r' ||
    move.promotion === 'b' ||
    move.promotion === 'n'
      ? move.promotion
      : undefined;

  return {
    uci: moveToUci(move),
    from: move.from,
    to: move.to,
    ...(promotion ? { promotion } : {}),
  };
}

function scoreMoveOrdering(move: Move, preferredUci?: string): number {
  if (preferredUci && moveToUci(move) === preferredUci) {
    return 100000;
  }

  let score = 0;
  if (move.captured) {
    score += 10000 + PIECE_VALUES[move.captured] * 10 - PIECE_VALUES[move.piece];
  }
  if (move.promotion) {
    score += 8000 + PIECE_VALUES[move.promotion];
  }
  if (move.san.includes('+')) {
    score += 500;
  }
  if (move.isKingsideCastle() || move.isQueensideCastle()) {
    score += 200;
  }
  if (CENTER_SQUARES.has(move.to)) {
    score += 60;
  }
  return score;
}

function orderMoves(moves: Move[], preferredUci?: string): Move[] {
  return [...moves].sort(
    (a, b) => scoreMoveOrdering(b, preferredUci) - scoreMoveOrdering(a, preferredUci),
  );
}

function evaluateBoard(chess: Chess): number {
  const board = chess.board();
  let whiteScore = 0;
  let blackScore = 0;
  let whiteBishops = 0;
  let blackBishops = 0;
  let totalNonPawnMaterial = 0;
  let whiteKingIdx = -1;
  let blackKingIdx = -1;

  for (let row = 0; row < 8; row += 1) {
    const rankRow = board[row];
    for (let col = 0; col < 8; col += 1) {
      const piece = rankRow[col];
      if (!piece) {
        continue;
      }

      const idx = piece.color === 'w' ? row * 8 + col : (7 - row) * 8 + col;
      if (piece.type === 'k') {
        if (piece.color === 'w') {
          whiteKingIdx = idx;
          whiteScore += PIECE_VALUES.k;
        } else {
          blackKingIdx = idx;
          blackScore += PIECE_VALUES.k;
        }
        continue;
      }

      const value = PIECE_VALUES[piece.type] + PIECE_PST[piece.type][idx];
      if (piece.type !== 'p') {
        totalNonPawnMaterial += PIECE_VALUES[piece.type];
      }
      if (piece.type === 'b') {
        if (piece.color === 'w') {
          whiteBishops += 1;
        } else {
          blackBishops += 1;
        }
      }

      if (piece.color === 'w') {
        whiteScore += value;
      } else {
        blackScore += value;
      }
    }
  }

  const kingTable = totalNonPawnMaterial <= 2600 ? KING_ENDGAME_PST : KING_MIDGAME_PST;
  if (whiteKingIdx >= 0) {
    whiteScore += kingTable[whiteKingIdx];
  }
  if (blackKingIdx >= 0) {
    blackScore += kingTable[blackKingIdx];
  }

  if (whiteBishops >= 2) {
    whiteScore += 30;
  }
  if (blackBishops >= 2) {
    blackScore += 30;
  }

  const whitePov = whiteScore - blackScore;
  return chess.turn() === 'w' ? whitePov : -whitePov;
}

function shouldAbort(deadline: number, state: SearchState): boolean {
  state.nodes += 1;
  if (state.enforceTimeout && (state.nodes & 63) === 0 && Date.now() >= deadline) {
    state.timedOut = true;
    return true;
  }
  return state.timedOut;
}

function quiesce(
  chess: Chess,
  alpha: number,
  beta: number,
  qDepth: number,
  ply: number,
  deadline: number,
  state: SearchState,
): number {
  if (shouldAbort(deadline, state)) {
    return evaluateBoard(chess);
  }

  const inCheck = chess.inCheck();
  let bestAlpha = alpha;

  if (!inCheck) {
    const standPat = evaluateBoard(chess);
    if (standPat >= beta) {
      return beta;
    }
    if (standPat > bestAlpha) {
      bestAlpha = standPat;
    }
  }

  if (qDepth <= 0) {
    if (inCheck) {
      const evasions = chess.moves({ verbose: true });
      if (evasions.length === 0) {
        return -MATE_SCORE + ply;
      }
      return evaluateBoard(chess);
    }
    return bestAlpha;
  }

  const legalMoves = chess.moves({ verbose: true });
  if (inCheck && legalMoves.length === 0) {
    return -MATE_SCORE + ply;
  }

  const tacticalMoves = orderMoves(
    inCheck
      ? legalMoves
      : legalMoves.filter((move) => Boolean(move.captured || move.promotion)),
  );

  for (const move of tacticalMoves) {
    chess.move(move);
    const score = -quiesce(chess, -beta, -bestAlpha, qDepth - 1, ply + 1, deadline, state);
    chess.undo();

    if (state.timedOut) {
      return bestAlpha;
    }

    if (score >= beta) {
      return beta;
    }
    if (score > bestAlpha) {
      bestAlpha = score;
    }
  }

  return bestAlpha;
}

function negamax(
  chess: Chess,
  depth: number,
  alpha: number,
  beta: number,
  ply: number,
  deadline: number,
  state: SearchState,
): number {
  if (shouldAbort(deadline, state)) {
    return evaluateBoard(chess);
  }

  if (chess.isDraw()) {
    return 0;
  }

  if (depth <= 0) {
    if (chess.isCheckmate()) {
      return -MATE_SCORE + ply;
    }
    return quiesce(chess, alpha, beta, 4, ply, deadline, state);
  }

  const moves = orderMoves(chess.moves({ verbose: true }));
  if (moves.length === 0) {
    return chess.inCheck() ? -MATE_SCORE + ply : 0;
  }

  let bestAlpha = alpha;
  let bestScore = -INF;

  for (const move of moves) {
    chess.move(move);
    const score = -negamax(chess, depth - 1, -beta, -bestAlpha, ply + 1, deadline, state);
    chess.undo();

    if (state.timedOut) {
      return bestScore > -INF ? bestScore : bestAlpha;
    }

    if (score > bestScore) {
      bestScore = score;
    }
    if (score > bestAlpha) {
      bestAlpha = score;
    }
    if (bestAlpha >= beta) {
      break;
    }
  }

  return bestScore;
}

function getSearchProfile(botStrength: number, timeBudgetMs?: number): {
  targetDepth: number;
  budgetMs: number;
  maxToleranceCp: number;
  allowOpeningVariety: boolean;
} {
  const clamped = Math.min(20, Math.max(1, Math.round(botStrength)));

  if (clamped <= 3) {
    return {
      targetDepth: 1,
      budgetMs: Math.min(timeBudgetMs ?? 120, 120),
      maxToleranceCp: 160,
      allowOpeningVariety: true,
    };
  }

  if (clamped <= 6) {
    return {
      targetDepth: 2,
      budgetMs: Math.min(timeBudgetMs ?? 160, 160),
      maxToleranceCp: 70,
      allowOpeningVariety: true,
    };
  }

  if (clamped <= 12) {
    return {
      targetDepth: 3,
      budgetMs: Math.min(timeBudgetMs ?? 240, 240),
      maxToleranceCp: 0,
      allowOpeningVariety: true,
    };
  }

  return {
    targetDepth: 4,
    budgetMs: Math.min(timeBudgetMs ?? 320, 320),
    maxToleranceCp: 0,
    allowOpeningVariety: false,
  };
}

function pickMoveFromScored(
  scored: ScoredRootMove[],
  toleranceCp: number,
  seed: number,
): Move | null {
  if (scored.length === 0) {
    return null;
  }

  if (toleranceCp <= 0) {
    return scored[0].move;
  }

  const bestScore = scored[0].score;
  const band = scored.filter((item) => bestScore - item.score <= toleranceCp).slice(0, 3);
  if (band.length <= 1) {
    return scored[0].move;
  }

  return band[seed % band.length].move;
}

export function chooseFallbackBotMove(
  fen: string,
  botStrength: number,
  timeBudgetMs?: number,
): FallbackBotMove | null {
  let chess: Chess;
  try {
    chess = new Chess(fen);
  } catch {
    return null;
  }

  if (chess.isGameOver()) {
    return null;
  }

  const legalMoves = chess.moves({ verbose: true });
  if (legalMoves.length === 0) {
    return null;
  }
  if (legalMoves.length === 1) {
    return toFallbackBotMove(legalMoves[0]);
  }

  const profile = getSearchProfile(botStrength, timeBudgetMs);
  const inOpeningVariety = profile.allowOpeningVariety && chess.moveNumber() <= 3;
  const effectiveTolerance =
    profile.maxToleranceCp > 0 ? profile.maxToleranceCp : inOpeningVariety ? 15 : 0;
  const deadline = Date.now() + profile.budgetMs;
  let completedScored: ScoredRootMove[] = [];
  let bestUci: string | undefined;

  for (let depth = 1; depth <= profile.targetDepth; depth += 1) {
    if (depth > 1 && Date.now() >= deadline) {
      break;
    }

    const orderedRoot = orderMoves(legalMoves, bestUci);
    const state: SearchState = {
      nodes: 0,
      timedOut: false,
      enforceTimeout: depth > 1,
    };
    const roundScores: ScoredRootMove[] = [];
    let bestScoreInRound = -INF;

    for (const move of orderedRoot) {
      // Lower bound below tolerance keeps moves within tolerance exact while letting worse moves fail low.
      const windowAlpha =
        bestScoreInRound > -INF ? bestScoreInRound - effectiveTolerance - 1 : -INF;
      const childBeta = windowAlpha === -INF ? INF : -windowAlpha;

      chess.move(move);
      const score =
        depth === 1
          ? chess.isCheckmate()
            ? MATE_SCORE
            : chess.isDraw()
              ? 0
              : -quiesce(chess, -INF, childBeta, 2, 1, deadline, state)
          : -negamax(chess, depth - 1, -INF, childBeta, 1, deadline, state);
      chess.undo();

      if (state.timedOut) {
        break;
      }

      if (score > bestScoreInRound || effectiveTolerance > 0) {
        roundScores.push({ move, uci: moveToUci(move), score });
      }
      if (score > bestScoreInRound) {
        bestScoreInRound = score;
      }
    }

    if (!state.timedOut && roundScores.length > 0) {
      roundScores.sort((a, b) => b.score - a.score);
      completedScored = roundScores;
      bestUci = completedScored[0]?.uci;
      if (completedScored[0] && completedScored[0].score >= MATE_SCORE - 32) {
        break;
      }
    } else {
      break;
    }
  }

  if (completedScored.length === 0) {
    return toFallbackBotMove(orderMoves(legalMoves)[0]);
  }

  const picked = pickMoveFromScored(
    completedScored,
    effectiveTolerance,
    legalMoves.length + chess.moveNumber(),
  );

  return picked ? toFallbackBotMove(picked) : null;
}
