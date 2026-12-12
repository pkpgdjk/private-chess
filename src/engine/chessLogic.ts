import { Chess, type Square } from 'chess.js';
import type { MoveQuality, MoveNode } from '@/types/chess';

export function createGame(fen?: string): Chess {
  return new Chess(fen);
}

export function getLegalMoves(
  chess: Chess,
  square: string
): { to: string; flags: string; promotion?: string }[] {
  const moves = chess.moves({ verbose: true, square: square as Square });
  return moves.map((move) => ({
    to: move.to,
    flags: move.flags,
    promotion: move.promotion,
  }));
}

export function makeMove(
  chess: Chess,
  from: string,
  to: string,
  promotion?: string
): { move: any; newFen: string; san: string } | null {
  try {
    const move = chess.move({ from, to, promotion });
    if (!move) return null;
    return { move, newFen: chess.fen(), san: move.san };
  } catch {
    return null;
  }
}

export function getGameState(chess: Chess): {
  fen: string;
  turn: 'w' | 'b';
  isCheckmate: boolean;
  isDraw: boolean;
  isCheck: boolean;
  isStalemate: boolean;
  isThreefoldRepetition: boolean;
  isInsufficientMaterial: boolean;
} {
  return {
    fen: chess.fen(),
    turn: chess.turn(),
    isCheckmate: chess.isCheckmate(),
    isDraw: chess.isDraw(),
    isCheck: chess.isCheck(),
    isStalemate: chess.isStalemate(),
    isThreefoldRepetition: chess.isThreefoldRepetition(),
    isInsufficientMaterial: chess.isInsufficientMaterial(),
  };
}

export function cloneGame(chess: Chess): Chess {
  return new Chess(chess.fen());
}

export function getMoveHistory(chess: Chess): string[] {
  return chess.history();
}

export function getMoveQuality(
  evalBefore: number | null,
  evalAfter: number | null,
  playerColor: 'w' | 'b'
): MoveQuality {
  if (evalBefore === null || evalAfter === null) {
    return 'good';
  }

  // evalBefore/evalAfter are stored in White-POV centipawns (positive = White better).
  const swing =
    playerColor === 'w' ? evalBefore - evalAfter : evalAfter - evalBefore;

  if (swing >= 300) return 'blunder';
  if (swing >= 150) return 'mistake';
  if (swing >= 50) return 'inaccuracy';
  if (swing <= -150) return 'brilliant';
  if (swing <= -40) return 'excellent';
  return 'good';
}

export function createMoveNode(
  chess: Chess,
  move: any,
  moveNumber: number,
  evalBefore: number | null,
  evalAfter: number | null,
  stockfishBestMove: string | null
): MoveNode {
  const player = move.color === 'w' ? 'w' : 'b';
  const quality = getMoveQuality(evalBefore, evalAfter, player);

  return {
    moveNumber,
    san: move.san,
    uci: move.lan ?? `${move.from}${move.to}${move.promotion ?? ''}`,
    fen: chess.fen(),
    player,
    evalBefore,
    evalAfter,
    evalChange:
      evalBefore !== null && evalAfter !== null
        ? evalAfter - evalBefore
        : null,
    quality,
    aiCommentary: null,
    aiShortCommentary: null,
    stockfishBestMove,
    stockfishBestLine: null,
    variations: [],
    timestamp: Date.now(),
  };
}

export function isPromotionMove(chess: Chess, from: string, to: string): boolean {
  const moves = chess.moves({ verbose: true, square: from as Square });
  return moves.some((m: any) => m.to === to && m.promotion !== undefined);
}

export function getTurn(chess: Chess): 'w' | 'b' {
  return chess.turn();
}

const BLUNDER_PIECE_VALUES: Record<string, number> = {
  p: 1,
  n: 3,
  b: 3,
  r: 5,
  q: 9,
  k: 0,
};

export function detectObviousBlunder(
  fenBeforeMove: string,
  from: string,
  to: string,
  promotion: 'q' | 'r' | 'b' | 'n' = 'q',
): {
  isBlunder: boolean;
  reason: 'hung-moved-piece' | 'mate-in-one' | null;
  pieceType?: string;
} {
  let chess: Chess;
  let played: ReturnType<Chess['move']>;

  try {
    chess = new Chess(fenBeforeMove);
    played = chess.move({ from, to, promotion });
  } catch {
    return { isBlunder: false, reason: null };
  }

  if (!played || chess.isCheckmate()) {
    return { isBlunder: false, reason: null };
  }

  const oppMoves = chess.moves({ verbose: true });
  if (oppMoves.some((move) => move.san.endsWith('#'))) {
    return { isBlunder: true, reason: 'mate-in-one' };
  }

  const movedPiece = chess.get(to as Square);
  if (!movedPiece) {
    return { isBlunder: false, reason: null };
  }

  const movedValue = BLUNDER_PIECE_VALUES[movedPiece.type] ?? 0;
  if (movedValue < 3) {
    return { isBlunder: false, reason: null };
  }

  const capturesOnTo = oppMoves.filter((move) => move.to === to);
  if (capturesOnTo.length === 0) {
    return { isBlunder: false, reason: null };
  }

  const capturedValue = played.captured
    ? (BLUNDER_PIECE_VALUES[played.captured] ?? 0)
    : 0;
  const minAttackerValue = Math.min(
    ...capturesOnTo.map((move) => BLUNDER_PIECE_VALUES[move.piece] ?? 0),
  );
  const isDefended = chess.isAttacked(to as Square, movedPiece.color);

  if (
    (!isDefended && capturedValue < movedValue) ||
    minAttackerValue + capturedValue < movedValue
  ) {
    return {
      isBlunder: true,
      reason: 'hung-moved-piece',
      pieceType: movedPiece.type,
    };
  }

  return { isBlunder: false, reason: null };
}
