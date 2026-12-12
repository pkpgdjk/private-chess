import { memo, type CSSProperties } from 'react';

import styles from './ChessBoard.module.css';
import { squareToGrid } from './boardGeometry';
import { StauntonPieceSvg } from './StauntonPieces';

type PieceColor = 'w' | 'b';
type PieceType = 'p' | 'n' | 'b' | 'r' | 'q' | 'k';

export type BoardPiece = {
  id: string;
  square: string;
  color: PieceColor;
  type: PieceType;
};

type BoardPiecesProps = {
  pieces: BoardPiece[];
  flipped: boolean;
  hiddenSquare?: string | null;
  pieceSet?: 'svg' | 'unicode';
  slideFrom?: { from: string; to: string; key: string } | null;
};

type SlideStyle = CSSProperties & {
  '--slide-x'?: string;
  '--slide-y'?: string;
};

const PIECE_LABELS: Record<`${PieceColor}${Uppercase<PieceType>}`, string> = {
  wP: 'White pawn',
  wN: 'White knight',
  wB: 'White bishop',
  wR: 'White rook',
  wQ: 'White queen',
  wK: 'White king',
  bP: 'Black pawn',
  bN: 'Black knight',
  bB: 'Black bishop',
  bR: 'Black rook',
  bQ: 'Black queen',
  bK: 'Black king',
};

export function piecesFromFen(fen: string): BoardPiece[] {
  const boardFen = fen.trim().split(/\s+/)[0] ?? '';
  const rows = boardFen.split('/');
  const pieces: BoardPiece[] = [];

  for (let rowIndex = 0; rowIndex < Math.min(rows.length, 8); rowIndex += 1) {
    let fileIndex = 0;

    for (const char of rows[rowIndex]) {
      if (/\d/.test(char)) {
        fileIndex += Number(char);
        continue;
      }

      if (fileIndex > 7) {
        continue;
      }

      const type = char.toLowerCase() as PieceType;
      if (!['p', 'n', 'b', 'r', 'q', 'k'].includes(type)) {
        fileIndex += 1;
        continue;
      }

      const color: PieceColor = char === char.toUpperCase() ? 'w' : 'b';
      const square = `${String.fromCharCode(97 + fileIndex)}${8 - rowIndex}`;
      pieces.push({
        id: `${square}-${char}`,
        square,
        color,
        type,
      });
      fileIndex += 1;
    }
  }

  return pieces;
}

export function pieceAssetKey(piece: Pick<BoardPiece, 'color' | 'type'>) {
  return `${piece.color}${piece.type.toUpperCase()}` as `${PieceColor}${Uppercase<PieceType>}`;
}

export function PieceGlyph({
  piece,
  pieceSet = 'unicode',
}: {
  piece: Pick<BoardPiece, 'color' | 'type'>;
  pieceSet?: 'svg' | 'unicode';
}) {
  const assetKey = pieceAssetKey(piece);

  return (
    <span aria-label={PIECE_LABELS[assetKey]} className={styles.pieceGlyph} role="img">
      {pieceSet === 'svg' ? (
        <StauntonPieceSvg color={piece.color} type={piece.type} />
      ) : (
        // Native eager img avoids Next Image wrapper overhead across 32 pieces on mobile drag.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          alt=""
          aria-hidden="true"
          decoding="async"
          draggable={false}
          height={96}
          loading="eager"
          src={`/assets/pieces/cute/${assetKey}-v3.webp`}
          width={96}
        />
      )}
    </span>
  );
}

export const BoardPieces = memo(function BoardPieces({
  pieces,
  flipped,
  hiddenSquare,
  pieceSet = 'unicode',
  slideFrom = null,
}: BoardPiecesProps) {
  const fromGrid = slideFrom ? squareToGrid(slideFrom.from, flipped) : null;

  return (
    <div aria-hidden="true" className={styles.pieceLayer}>
      {pieces.map((piece) => {
        const grid = squareToGrid(piece.square, flipped);
        if (!grid) {
          return null;
        }

        const shouldSlide = Boolean(slideFrom && fromGrid && piece.square === slideFrom.to);
        const style: SlideStyle = {
          gridColumn: grid.column,
          gridRow: grid.row,
        };

        if (shouldSlide && fromGrid) {
          style['--slide-x'] = `${(fromGrid.column - grid.column) * 100}%`;
          style['--slide-y'] = `${(fromGrid.row - grid.row) * 100}%`;
        }

        return (
          <div
            className={styles.pieceSquare}
            data-hidden={hiddenSquare === piece.square ? 'true' : undefined}
            data-slide={shouldSlide ? 'true' : undefined}
            key={shouldSlide && slideFrom ? `${piece.id}-${slideFrom.key}` : piece.id}
            style={style}
          >
            <PieceGlyph piece={piece} pieceSet={pieceSet} />
          </div>
        );
      })}
    </div>
  );
});
