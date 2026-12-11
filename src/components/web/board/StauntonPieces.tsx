import type { BoardPiece } from './BoardPieces';

type PieceColor = 'w' | 'b';
type PieceType = 'p' | 'n' | 'b' | 'r' | 'q' | 'k';

export type CapturedMaterialSummary = {
  /** Enemy pieces captured by White (black piece glyphs). */
  capturedByWhite: Array<{ type: PieceType; color: 'b'; symbol: string }>;
  /** Enemy pieces captured by Black (white piece glyphs). */
  capturedByBlack: Array<{ type: PieceType; color: 'w'; symbol: string }>;
  /** Positive means White is ahead in material; negative means Black leads. */
  whiteAdvantage: number;
};

const STARTING_COUNTS: Record<Exclude<PieceType, 'k'>, number> = {
  q: 1,
  r: 2,
  b: 2,
  n: 2,
  p: 8,
};

const CAPTURE_ORDER: Array<Exclude<PieceType, 'k'>> = ['q', 'r', 'b', 'n', 'p'];

const PIECE_VALUES: Record<Exclude<PieceType, 'k'>, number> = {
  q: 9,
  r: 5,
  b: 3,
  n: 3,
  p: 1,
};

const CAPTURE_GLYPHS: Record<PieceColor, Record<Exclude<PieceType, 'k'>, string>> = {
  w: { q: '♕', r: '♖', b: '♗', n: '♘', p: '♙' },
  b: { q: '♛', r: '♜', b: '♝', n: '♞', p: '♟' },
};

export function getCapturedMaterialFromFen(fen: string): CapturedMaterialSummary {
  const boardPart = fen.trim().split(/\s+/)[0] ?? '';
  const remaining: Record<PieceColor, Record<Exclude<PieceType, 'k'>, number>> = {
    w: { q: 0, r: 0, b: 0, n: 0, p: 0 },
    b: { q: 0, r: 0, b: 0, n: 0, p: 0 },
  };

  let whiteMaterial = 0;
  let blackMaterial = 0;

  for (const ch of boardPart) {
    const lower = ch.toLowerCase();
    if (lower !== 'q' && lower !== 'r' && lower !== 'b' && lower !== 'n' && lower !== 'p') {
      continue;
    }

    const color: PieceColor = ch === ch.toUpperCase() ? 'w' : 'b';
    remaining[color][lower] += 1;

    if (color === 'w') {
      whiteMaterial += PIECE_VALUES[lower];
    } else {
      blackMaterial += PIECE_VALUES[lower];
    }
  }

  const capturedByWhite: CapturedMaterialSummary['capturedByWhite'] = [];
  const capturedByBlack: CapturedMaterialSummary['capturedByBlack'] = [];

  for (const type of CAPTURE_ORDER) {
    const missingBlack = Math.max(0, STARTING_COUNTS[type] - remaining.b[type]);
    for (let i = 0; i < missingBlack; i += 1) {
      capturedByWhite.push({ type, color: 'b', symbol: CAPTURE_GLYPHS.b[type] });
    }

    const missingWhite = Math.max(0, STARTING_COUNTS[type] - remaining.w[type]);
    for (let i = 0; i < missingWhite; i += 1) {
      capturedByBlack.push({ type, color: 'w', symbol: CAPTURE_GLYPHS.w[type] });
    }
  }

  return {
    capturedByWhite,
    capturedByBlack,
    whiteAdvantage: whiteMaterial - blackMaterial,
  };
}

export function StauntonPieceSvg({
  color,
  type,
}: Pick<BoardPiece, 'color' | 'type'>) {
  const isWhite = color === 'w';
  const fill = isWhite ? '#f6f2e9' : '#242522';
  const outline = isWhite ? '#1b1a17' : '#111210';
  const detail = isWhite ? '#1b1a17' : '#d2ccbf';

  return (
    <svg
      aria-hidden="true"
      fill="none"
      height="100%"
      viewBox="0 0 45 45"
      width="100%"
    >
      {type === 'p' ? (
        <g strokeLinecap="round" strokeLinejoin="round">
          <path
            d="M22.5 9c-2.2 0-4 1.8-4 4 0 .9.3 1.7.8 2.4-2 1.1-3.3 3.2-3.3 5.6 0 2 1 3.8 2.5 4.9-3 1.1-5.5 4.3-5.5 9.6h19c0-5.3-2.5-8.5-5.5-9.6 1.5-1.1 2.5-2.9 2.5-4.9 0-2.4-1.3-4.5-3.3-5.6.5-.7.8-1.5.8-2.4 0-2.2-1.8-4-4-4z"
            fill={fill}
            stroke={outline}
            strokeWidth="1.6"
          />
          {!isWhite ? (
            <path
              d="M17.5 26.2c3.2.8 6.8.8 10 0M15 33.2h15"
              stroke={detail}
              strokeWidth="1.15"
            />
          ) : null}
        </g>
      ) : null}

      {type === 'r' ? (
        <g strokeLinecap="round" strokeLinejoin="round">
          <path
            d="M9 39h27v-3H9v3zm3-3v-4h21v4H12zm-1-22V9h4v2h5V9h5v2h5V9h4v5l-3 2.5H14L11 14z"
            fill={fill}
            stroke={outline}
            strokeWidth="1.6"
          />
          <path
            d="M14 16.5v13h17v-13H14zM11 32l3-2.5h17l3 2.5H11z"
            fill={fill}
            stroke={outline}
            strokeWidth="1.6"
          />
          <path
            d="M14 16.5h17M14 29.5h17M12 36h21"
            stroke={detail}
            strokeWidth="1.2"
          />
        </g>
      ) : null}

      {type === 'n' ? (
        <g strokeLinecap="round" strokeLinejoin="round">
          <path
            d="M22 10c10.5 1 16.5 8 16 29H15c0-9 10-6.5 8-21"
            fill={fill}
            stroke={outline}
            strokeWidth="1.6"
          />
          <path
            d="M24 18c.38 2.91-5.55 7.37-8 9-3 2-2.82 4.34-5 4-1.04-.94 1.41-3.04 0-3-1 0 .19 1.23-1 2-1 0-4 1-4-4 0-2 6-12 6-12s1.89-1.9 2-3.5c-.73-.99-.5-2-.5-3 1-1 3 2.5 3 2.5h2s.78-1.99 2.5-3c1 0 1 3 1 3"
            fill={fill}
            stroke={outline}
            strokeWidth="1.6"
          />
          <circle cx="15" cy="15.5" fill={detail} r="0.9" />
          <path
            d="M24.5 13.5c5.5 2.5 9.2 8.5 9.5 21.5"
            stroke={detail}
            strokeWidth="1.15"
          />
        </g>
      ) : null}

      {type === 'b' ? (
        <g strokeLinecap="round" strokeLinejoin="round">
          <path
            d="M9 36c3.39-.97 10.11.43 13.5-2 3.39 2.43 10.11 1.03 13.5 2 0 0 1.65.54 3 2-.68.97-1.65.99-3 .5-3.39-.97-10.11.46-13.5-1-3.39 1.46-10.11.03-13.5 1-1.35.49-2.32.47-3-.5 1.35-1.94 3-2 3-2z"
            fill={fill}
            stroke={outline}
            strokeWidth="1.6"
          />
          <path
            d="M15 32c2.5 2.5 12.5 2.5 15 0 .5-1.5 0-2 0-2 0-2.5-2.5-4-2.5-4 5.5-1.5 6-11.5-5-15.5-11 4-10.5 14-5 15.5 0 0-2.5 1.5-2.5 4 0 0-.5.5 0 2z"
            fill={fill}
            stroke={outline}
            strokeWidth="1.6"
          />
          <circle cx="22.5" cy="8" fill={fill} r="2.2" stroke={outline} strokeWidth="1.5" />
          <path
            d="M17.5 26h10M15 30h15M22.5 15.5v5M20 18h5"
            stroke={detail}
            strokeWidth="1.25"
          />
        </g>
      ) : null}

      {type === 'q' ? (
        <g strokeLinecap="round" strokeLinejoin="round">
          <path
            d="M9 26c8.5-1.5 21-1.5 27 0l2.5-12.5L31 25l-.3-14.1-5.2 13.6-3-14.5-3 14.5-5.2-13.6L14 25 6.5 13.5 9 26z"
            fill={fill}
            stroke={outline}
            strokeWidth="1.6"
          />
          <path
            d="M9 26c0 2 1.5 2 2.5 4 1 1.5 1 1 .5 3.5-1.5 1-1.5 2.5-1.5 2.5-1.5 1.5.5 2.5.5 2.5 6.5 1 16.5 1 23 0 0 0 1.5-1 0-2.5 0 0 .5-1.5-1-2.5-.5-2.5-.5-2 .5-3.5 1-2 2.5-2 2.5-4-8.5-1.5-18.5-1.5-27 0z"
            fill={fill}
            stroke={outline}
            strokeWidth="1.6"
          />
          <circle cx="6" cy="12" fill={fill} r="2" stroke={outline} strokeWidth="1.4" />
          <circle cx="14" cy="9" fill={fill} r="2" stroke={outline} strokeWidth="1.4" />
          <circle cx="22.5" cy="7.5" fill={fill} r="2" stroke={outline} strokeWidth="1.4" />
          <circle cx="31" cy="9" fill={fill} r="2" stroke={outline} strokeWidth="1.4" />
          <circle cx="39" cy="12" fill={fill} r="2" stroke={outline} strokeWidth="1.4" />
          <path d="M11.5 30c3.5-1 18.5-1 22 0M12 33.5c6-1 15-1 21 0" stroke={detail} strokeWidth="1.2" />
        </g>
      ) : null}

      {type === 'k' ? (
        <g strokeLinecap="round" strokeLinejoin="round">
          <path d="M22.5 11.63V6M20 8h5" stroke={outline} strokeWidth="1.8" />
          <path
            d="M22.5 25s4.5-7.5 3-10.5c0 0-1-2.5-3-2.5s-3 2.5-3 2.5c-1.5 3 3 10.5 3 10.5"
            fill={fill}
            stroke={outline}
            strokeWidth="1.6"
          />
          <path
            d="M11.5 37c5.5 3.5 15.5 3.5 21 0v-7s9-4.5 6-10.5c-4-6.5-13.5-3.5-16 4V27v-3.5c-3.5-7.5-13-10.5-16-4-3 6 5 10 5 10V37z"
            fill={fill}
            stroke={outline}
            strokeWidth="1.6"
          />
          <path
            d="M11.5 30c5.5-3 15.5-3 21 0M11.5 33.5c5.5-3 15.5-3 21 0M11.5 37c5.5-3 15.5-3 21 0"
            stroke={detail}
            strokeWidth="1.2"
          />
        </g>
      ) : null}
    </svg>
  );
}
