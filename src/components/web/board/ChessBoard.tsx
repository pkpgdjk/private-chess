'use client';

import { memo, useEffect, useMemo, useRef, useState } from 'react';
import type { PointerEvent } from 'react';

import { BoardPieces, PieceGlyph, piecesFromFen, type BoardPiece } from './BoardPieces';
import styles from './ChessBoard.module.css';
import {
  type BoardBox,
  canStartPointerInteraction,
  dragDropMove,
  getTouchDragLiftPx,
  gridToSquare,
  isActivePointer,
  pointToSquare,
  squareCenterSvg,
} from './boardGeometry';

export type BoardArrow = {
  from: string;
  to: string;
  tone?: 'hint' | 'coach' | 'threat';
};

export type ChessBoardProps = {
  fen: string;
  flipped: boolean;
  selectedSquare: string | null;
  legalMoves: string[];
  lastMove?: { from: string; to: string } | null;
  recentEnemyMove?: { from: string; to: string } | null;
  premove?: { from: string; to: string } | null;
  checkSquare?: string | null;
  threatSquares?: string[];
  focusSquares?: string[];
  arrows?: BoardArrow[];
  boardTheme?: 'classic' | 'dark' | 'marble';
  pieceSet?: 'svg' | 'unicode';
  showCoordinates?: boolean;
  inputMode?: 'drag' | 'tap';
  interactive?: boolean;
  pendingPromotion?: { from: string; to: string; color: 'w' | 'b' } | null;
  onSelectSquare(square: string): void;
  onMove(from: string, to: string): void;
  onSelectPromotion?: (piece: 'q' | 'r' | 'b' | 'n') => void;
  onCancelPromotion?: () => void;
};

type ActivePointer = {
  pointerId: number;
  from: string;
  startedOnPiece: boolean;
  isTouch: boolean;
  moved: boolean;
  downX: number;
  downY: number;
  liftPx: number;
};

type ActiveDrag = {
  from: string;
  piece: BoardPiece;
  isTouch: boolean;
};

const DRAG_THRESHOLD_PX = 6;
const PROMOTION_OPTIONS: Array<{ type: 'q' | 'r' | 'b' | 'n'; label: string }> = [
  { type: 'q', label: 'Queen' },
  { type: 'r', label: 'Rook' },
  { type: 'b', label: 'Bishop' },
  { type: 'n', label: 'Knight' },
];

const SquareLayer = memo(function SquareLayer({
  flipped,
  piecesBySquare,
  selectedSquare,
  legalMoveSet,
  lastMove,
  recentEnemyMove,
  premove,
  checkSquare,
  hoverSquare,
  threatSquareSet,
  focusSquareSet,
  showCoordinates,
}: {
  flipped: boolean;
  piecesBySquare: Map<string, BoardPiece>;
  selectedSquare: string | null;
  legalMoveSet: Set<string>;
  lastMove: { from: string; to: string } | null;
  recentEnemyMove: { from: string; to: string } | null;
  premove: { from: string; to: string } | null;
  checkSquare: string | null;
  hoverSquare: string | null;
  threatSquareSet: Set<string>;
  focusSquareSet: Set<string>;
  showCoordinates: boolean;
}) {
  return (
    <div className={styles.squareLayer}>
      {Array.from({ length: 8 }, (_, rowIndex) =>
        Array.from({ length: 8 }, (_unused, columnIndex) => {
          const row = rowIndex + 1;
          const column = columnIndex + 1;
          const square = gridToSquare(row, column, flipped);
          const piece = piecesBySquare.get(square);
          const isLight = (rowIndex + columnIndex) % 2 === 0;
          const isSelected = selectedSquare === square;
          const isLegal = legalMoveSet.has(square);
          const isCapture = isLegal && Boolean(piece);
          const isLastFrom = lastMove?.from === square;
          const isLastTo = lastMove?.to === square;
          const isEnemyMoveFrom = recentEnemyMove?.from === square;
          const isEnemyMoveTo = recentEnemyMove?.to === square;
          const isPremoveFrom = premove?.from === square;
          const isPremoveTo = premove?.to === square;
          const isCheck = checkSquare === square;
          const isDropTarget = hoverSquare === square;
          const isThreatened = threatSquareSet.has(square);
          const isFocused = focusSquareSet.has(square);

          return (
            <div
              aria-label={square}
              className={[
                styles.square,
                isLight ? styles.light : styles.dark,
                isLastFrom ? styles.lastMoveFrom : '',
                isLastTo ? styles.lastMoveTo : '',
                isFocused ? styles.focused : '',
                isSelected ? styles.selected : '',
                isEnemyMoveFrom ? styles.enemyRecentFrom : '',
                isEnemyMoveTo ? styles.enemyRecentTo : '',
                isPremoveFrom ? styles.premoveFrom : '',
                isPremoveTo ? styles.premoveTo : '',
                isCheck ? styles.inCheck : '',
                isDropTarget ? styles.dropTarget : '',
                isThreatened ? styles.threatened : '',
                isLegal && !isCapture ? styles.legal : '',
                isCapture ? styles.capture : '',
              ]
                .filter(Boolean)
                .join(' ')}
              key={square}
              role="gridcell"
              style={{ gridColumn: column, gridRow: row }}
            >
              {showCoordinates && column === 1 ? (
                <span aria-hidden="true" className={styles.coordRank}>
                  {square[1]}
                </span>
              ) : null}
              {showCoordinates && row === 8 ? (
                <span aria-hidden="true" className={styles.coordFile}>
                  {square[0]}
                </span>
              ) : null}
            </div>
          );
        }),
      )}
    </div>
  );
});

export function ChessBoard({
  fen,
  flipped,
  selectedSquare,
  legalMoves,
  lastMove = null,
  recentEnemyMove = null,
  premove = null,
  checkSquare = null,
  threatSquares = [],
  focusSquares = [],
  arrows = [],
  boardTheme = 'classic',
  pieceSet = 'unicode',
  showCoordinates = true,
  inputMode = 'drag',
  interactive = true,
  pendingPromotion = null,
  onSelectSquare,
  onMove,
  onSelectPromotion,
  onCancelPromotion,
}: ChessBoardProps) {
  const boardRef = useRef<HTMLDivElement | null>(null);
  const floatingRef = useRef<HTMLDivElement | null>(null);
  const activePointerRef = useRef<ActivePointer | null>(null);
  const latestPointRef = useRef<{ x: number; y: number } | null>(null);
  const frameRef = useRef<number | null>(null);
  const selectedOnDownRef = useRef<string | null>(null);

  const [activeDrag, setActiveDrag] = useState<ActiveDrag | null>(null);
  const [hoverSquare, setHoverSquare] = useState<string | null>(null);
  const [droppedMoveKey, setDroppedMoveKey] = useState<string | null>(null);

  const pieces = useMemo(() => piecesFromFen(fen), [fen]);
  const piecesBySquare = useMemo(() => {
    const map = new Map<string, BoardPiece>();
    for (const piece of pieces) {
      map.set(piece.square, piece);
    }
    return map;
  }, [pieces]);
  const legalMoveSet = useMemo(() => new Set(legalMoves), [legalMoves]);
  const threatSquareSet = useMemo(() => new Set(threatSquares), [threatSquares]);
  const focusSquareSet = useMemo(() => new Set(focusSquares), [focusSquares]);

  const slideFrom = useMemo(() => {
    if (!lastMove) {
      return null;
    }
    const moveKey = `${lastMove.from}-${lastMove.to}`;
    if (droppedMoveKey === moveKey) {
      return null;
    }
    return {
      from: lastMove.from,
      to: lastMove.to,
      key: `${moveKey}-${fen.slice(0, 18)}`,
    };
  }, [droppedMoveKey, fen, lastMove]);

  useEffect(() => {
    return () => {
      if (frameRef.current !== null) {
        window.cancelAnimationFrame(frameRef.current);
      }
    };
  }, []);

  const getBoardBox = (): BoardBox | null => {
    const board = boardRef.current;
    if (!board) {
      return null;
    }

    const rect = board.getBoundingClientRect();
    return {
      left: rect.left,
      top: rect.top,
      size: rect.width,
      flipped,
    };
  };

  const applyFloatingTransform = (x: number, y: number, isTouch: boolean) => {
    const el = floatingRef.current;
    if (!el) {
      return;
    }
    const scale = isTouch ? 1.16 : 1.06;
    el.style.transform = `translate3d(${x}px, ${y}px, 0) translate(-50%, -50%) scale(${scale})`;
  };

  const queueDragPoint = (x: number, y: number, isTouch: boolean) => {
    latestPointRef.current = { x, y };

    if (frameRef.current !== null) {
      return;
    }

    frameRef.current = window.requestAnimationFrame(() => {
      frameRef.current = null;
      const point = latestPointRef.current;
      if (!point) {
        return;
      }
      applyFloatingTransform(point.x, point.y, isTouch);
    });
  };

  const clearDrag = () => {
    activePointerRef.current = null;
    latestPointRef.current = null;
    if (frameRef.current !== null) {
      window.cancelAnimationFrame(frameRef.current);
      frameRef.current = null;
    }
    setActiveDrag(null);
    setHoverSquare(null);
  };

  const handlePointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (!interactive || pendingPromotion) {
      return;
    }

    if (event.pointerType === 'mouse' && event.button !== 0) {
      return;
    }

    if (!canStartPointerInteraction(activePointerRef.current?.pointerId ?? null)) {
      return;
    }

    const board = getBoardBox();
    if (!board) {
      return;
    }

    const square = pointToSquare({ x: event.clientX, y: event.clientY }, board);
    if (!square) {
      return;
    }

    const piece = piecesBySquare.get(square);
    const isLegalTarget = Boolean(selectedSquare && selectedSquare !== square && legalMoveSet.has(square));

    // Show legal move dots immediately on touch/press down when selecting a new piece.
    if (piece && !isLegalTarget && selectedSquare !== square) {
      onSelectSquare(square);
      selectedOnDownRef.current = square;
    } else {
      selectedOnDownRef.current = null;
    }

    const canDragPiece = Boolean(piece) && inputMode === 'drag' && !isLegalTarget;
    const isTouch = event.pointerType === 'touch';
    const liftPx = getTouchDragLiftPx(board.size, isTouch);

    activePointerRef.current = {
      pointerId: event.pointerId,
      from: square,
      startedOnPiece: canDragPiece,
      isTouch,
      moved: false,
      downX: event.clientX,
      downY: event.clientY,
      liftPx,
    };

    event.currentTarget.setPointerCapture(event.pointerId);

    if (canDragPiece && piece) {
      const localX = event.clientX - board.left;
      const localY = event.clientY - board.top;
      latestPointRef.current = { x: localX, y: localY };
      setActiveDrag({ from: square, piece, isTouch });
      window.requestAnimationFrame(() => {
        if (latestPointRef.current) {
          applyFloatingTransform(latestPointRef.current.x, latestPointRef.current.y, isTouch);
        }
      });
    }
  };

  const handlePointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const active = activePointerRef.current;
    if (!active || !isActivePointer(active.pointerId, event.pointerId) || !active.startedOnPiece) {
      return;
    }

    const board = getBoardBox();
    if (!board) {
      return;
    }

    const dx = event.clientX - active.downX;
    const dy = event.clientY - active.downY;
    if (!active.moved && Math.hypot(dx, dy) >= DRAG_THRESHOLD_PX) {
      active.moved = true;
    }

    const effectiveClientY = active.moved && active.isTouch ? event.clientY - active.liftPx : event.clientY;
    const nextHover = active.moved
      ? pointToSquare({ x: event.clientX, y: effectiveClientY }, board)
      : null;

    setHoverSquare((prev) => (prev === nextHover ? prev : nextHover));
    queueDragPoint(
      event.clientX - board.left,
      effectiveClientY - board.top,
      active.isTouch,
    );
  };

  const handlePointerUp = (event: PointerEvent<HTMLDivElement>) => {
    const active = activePointerRef.current;
    if (!active || !isActivePointer(active.pointerId, event.pointerId)) {
      return;
    }

    const board = getBoardBox();
    const effectiveClientY = active.moved && active.isTouch ? event.clientY - active.liftPx : event.clientY;
    const toSquare = board
      ? pointToSquare({ x: event.clientX, y: effectiveClientY }, board)
      : null;

    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }

    const fromSquare = active.from;
    const moved = active.moved;
    const selectedOnDown = selectedOnDownRef.current;
    selectedOnDownRef.current = null;
    clearDrag();

    if (!toSquare) {
      return;
    }

    if (moved) {
      const move = dragDropMove(fromSquare, toSquare);
      if (move) {
        setDroppedMoveKey(`${move.from}-${move.to}`);
        onMove(move.from, move.to);
      } else if (toSquare === fromSquare && selectedOnDown !== fromSquare) {
        onSelectSquare(fromSquare);
      }
      return;
    }

    setDroppedMoveKey(null);

    if (selectedSquare && selectedSquare !== toSquare && legalMoveSet.has(toSquare)) {
      onMove(selectedSquare, toSquare);
      return;
    }

    if (selectedOnDown === toSquare) {
      return;
    }

    onSelectSquare(toSquare);
  };

  const handlePointerCancel = (event: PointerEvent<HTMLDivElement>) => {
    const active = activePointerRef.current;
    if (!active || !isActivePointer(active.pointerId, event.pointerId)) {
      return;
    }

    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    selectedOnDownRef.current = null;
    clearDrag();
  };

  const renderedArrows = useMemo(() => {
    return arrows
      .map((arrow, index) => {
        const start = squareCenterSvg(arrow.from, flipped);
        const end = squareCenterSvg(arrow.to, flipped);
        if (!start || !end) {
          return null;
        }

        const dx = end.x - start.x;
        const dy = end.y - start.y;
        const len = Math.hypot(dx, dy);
        if (len < 1) {
          return null;
        }

        const trimEnd = 22;
        const ex = end.x - (dx / len) * trimEnd;
        const ey = end.y - (dy / len) * trimEnd;
        const tone = arrow.tone ?? 'hint';

        return {
          key: `${arrow.from}-${arrow.to}-${tone}-${index}`,
          x1: start.x,
          y1: start.y,
          x2: ex,
          y2: ey,
          tone,
        };
      })
      .filter((item): item is NonNullable<typeof item> => item !== null);
  }, [arrows, flipped]);

  return (
    <div className={styles.shell}>
      <div
        aria-label={flipped ? 'Chess board, black orientation' : 'Chess board, white orientation'}
        className={styles.board}
        data-interactive={interactive ? 'true' : 'false'}
        data-theme={boardTheme}
        ref={boardRef}
        role="grid"
      >
        <SquareLayer
          checkSquare={checkSquare}
          flipped={flipped}
          focusSquareSet={focusSquareSet}
          hoverSquare={hoverSquare}
          lastMove={lastMove}
          legalMoveSet={legalMoveSet}
          piecesBySquare={piecesBySquare}
          premove={premove}
          recentEnemyMove={recentEnemyMove}
          selectedSquare={selectedSquare}
          showCoordinates={showCoordinates}
          threatSquareSet={threatSquareSet}
        />

        <BoardPieces
          flipped={flipped}
          hiddenSquare={activeDrag ? activeDrag.from : null}
          pieceSet={pieceSet}
          pieces={pieces}
          slideFrom={slideFrom}
        />

        {renderedArrows.length > 0 ? (
          <svg
            aria-hidden="true"
            className={styles.arrowLayer}
            viewBox="0 0 800 800"
          >
            <defs>
              <marker id="purr-arrow-hint" markerHeight="4.5" markerWidth="4.5" orient="auto" refX="2.5" refY="2.2">
                <path d="M0,0 L4.5,2.2 L0,4.5 Z" fill="rgba(166, 227, 161, 0.92)" />
              </marker>
              <marker id="purr-arrow-coach" markerHeight="4.5" markerWidth="4.5" orient="auto" refX="2.5" refY="2.2">
                <path d="M0,0 L4.5,2.2 L0,4.5 Z" fill="rgba(203, 166, 247, 0.9)" />
              </marker>
              <marker id="purr-arrow-threat" markerHeight="4.5" markerWidth="4.5" orient="auto" refX="2.5" refY="2.2">
                <path d="M0,0 L4.5,2.2 L0,4.5 Z" fill="rgba(243, 139, 168, 0.92)" />
              </marker>
            </defs>
            {renderedArrows.map((arrow) => (
              <line
                data-tone={arrow.tone}
                key={arrow.key}
                markerEnd={`url(#purr-arrow-${arrow.tone})`}
                strokeLinecap="round"
                strokeWidth="16"
                x1={arrow.x1}
                x2={arrow.x2}
                y1={arrow.y1}
                y2={arrow.y2}
              />
            ))}
          </svg>
        ) : null}

        {interactive ? (
          <div
            aria-hidden="true"
            className={styles.pointerLayer}
            onPointerCancel={handlePointerCancel}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
          />
        ) : null}

        {activeDrag ? (
          <div
            aria-hidden="true"
            className={styles.floatingPiece}
            data-touch={activeDrag.isTouch ? 'true' : undefined}
            ref={floatingRef}
          >
            <PieceGlyph piece={activeDrag.piece} pieceSet={pieceSet} />
          </div>
        ) : null}

        {pendingPromotion && onSelectPromotion ? (
          <div
            aria-label="Choose promotion piece"
            className={styles.promotionOverlay}
            onClick={() => onCancelPromotion?.()}
            role="dialog"
          >
            <div
              className={styles.promotionPicker}
              onClick={(event) => event.stopPropagation()}
            >
              {PROMOTION_OPTIONS.map((option) => (
                <button
                  aria-label={`Promote to ${option.label}`}
                  className={styles.promotionChoice}
                  key={option.type}
                  onClick={() => onSelectPromotion(option.type)}
                  type="button"
                >
                  <PieceGlyph
                    piece={{ color: pendingPromotion.color, type: option.type }}
                    pieceSet={pieceSet}
                  />
                  <span>{option.label}</span>
                </button>
              ))}
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
