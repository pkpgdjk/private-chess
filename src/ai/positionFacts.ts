import { Chess, type Color, type PieceSymbol, type Square } from 'chess.js';

export interface PositionFacts {
  sideToMove: 'White' | 'Black';
  inCheck: boolean;
  isCheckmate: boolean;
  isDraw: boolean;
  materialDiffWhite: number;
  castlingRights: string;
  undefendedAttackedWhite: string[];
  undefendedAttackedBlack: string[];
  playerAttackedPieces: string[];
}

const PIECE_VALUES: Record<PieceSymbol, number> = {
  p: 1,
  n: 3,
  b: 3,
  r: 5,
  q: 9,
  k: 0,
};

const MAX_LISTED_PIECES = 6;

function formatPieceOnSquare(type: PieceSymbol, square: Square): string {
  if (type === 'p') {
    return `${square} pawn`;
  }

  return `${type.toUpperCase()}${square}`;
}

function summarizeCastlingRights(fen: string): string {
  const castlingField = fen.split(' ')[2] ?? '-';
  if (castlingField === '-') {
    return 'White: none, Black: none';
  }

  const white = [...castlingField].filter((ch) => ch === 'K' || ch === 'Q').join('');
  const black = [...castlingField].filter((ch) => ch === 'k' || ch === 'q').join('');

  return `White: ${white || 'none'}, Black: ${black || 'none'}`;
}

function oppositeColor(color: Color): Color {
  return color === 'w' ? 'b' : 'w';
}

export function extractPositionFacts(
  fen: string,
  playerColor?: 'w' | 'b',
): PositionFacts | null {
  let chess: Chess;

  try {
    chess = new Chess(fen);
  } catch {
    return null;
  }

  let materialDiffWhite = 0;
  const undefendedAttackedWhite: string[] = [];
  const undefendedAttackedBlack: string[] = [];
  const playerAttackedPieces: string[] = [];

  for (const row of chess.board()) {
    for (const cell of row) {
      if (!cell) {
        continue;
      }

      const value = PIECE_VALUES[cell.type];
      materialDiffWhite += cell.color === 'w' ? value : -value;

      if (cell.type === 'k') {
        continue;
      }

      const enemy = oppositeColor(cell.color);
      const isAttacked = chess.isAttacked(cell.square, enemy);
      if (!isAttacked) {
        continue;
      }

      const isDefended = chess.isAttacked(cell.square, cell.color);
      const pieceLabel = formatPieceOnSquare(cell.type, cell.square);

      if (!isDefended) {
        if (cell.color === 'w' && undefendedAttackedWhite.length < MAX_LISTED_PIECES) {
          undefendedAttackedWhite.push(pieceLabel);
        } else if (cell.color === 'b' && undefendedAttackedBlack.length < MAX_LISTED_PIECES) {
          undefendedAttackedBlack.push(pieceLabel);
        }
      }

      if (playerColor && cell.color === playerColor && playerAttackedPieces.length < MAX_LISTED_PIECES) {
        playerAttackedPieces.push(`${pieceLabel} (${isDefended ? 'defended' : 'undefended'})`);
      }
    }
  }

  return {
    sideToMove: chess.turn() === 'w' ? 'White' : 'Black',
    inCheck: chess.isCheck(),
    isCheckmate: chess.isCheckmate(),
    isDraw: chess.isDraw(),
    materialDiffWhite,
    castlingRights: summarizeCastlingRights(chess.fen()),
    undefendedAttackedWhite,
    undefendedAttackedBlack,
    playerAttackedPieces,
  };
}

export function formatPositionFacts(facts: PositionFacts): string {
  const lines: string[] = [`- Side to move: ${facts.sideToMove}`];

  if (facts.isCheckmate) {
    lines.push('- Status: Checkmate');
  } else if (facts.isDraw) {
    lines.push('- Status: Draw');
  } else if (facts.inCheck) {
    lines.push('- Status: In check');
  }

  if (facts.materialDiffWhite === 0) {
    lines.push('- Material: Equal');
  } else if (facts.materialDiffWhite > 0) {
    lines.push(`- Material: White +${facts.materialDiffWhite}`);
  } else {
    lines.push(`- Material: Black +${Math.abs(facts.materialDiffWhite)}`);
  }

  lines.push(`- Castling: ${facts.castlingRights}`);

  if (facts.playerAttackedPieces.length > 0) {
    lines.push(`- Player pieces under attack: ${facts.playerAttackedPieces.join(', ')}`);
  }

  const hangingParts: string[] = [];
  if (facts.undefendedAttackedWhite.length > 0) {
    hangingParts.push(`White: ${facts.undefendedAttackedWhite.join(', ')}`);
  }
  if (facts.undefendedAttackedBlack.length > 0) {
    hangingParts.push(`Black: ${facts.undefendedAttackedBlack.join(', ')}`);
  }
  if (hangingParts.length > 0) {
    lines.push(`- Hanging/undefended attacked pieces: ${hangingParts.join('; ')}`);
  }

  return lines.join('\n');
}
