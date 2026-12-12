'use client';

import type { RefObject } from 'react';

import type { MoveNode, MoveQuality } from '@/types/chess';

export type PlayMoveRow = {
  moveNumber: number;
  white?: string;
  whitePly?: number;
  whiteQuality?: MoveQuality | null;
  black?: string;
  blackPly?: number;
  blackQuality?: MoveQuality | null;
};

type PlayMoveTimelineProps = {
  history: MoveNode[];
  moveRows: PlayMoveRow[];
  inspectPly: number | null;
  latestStripChipRef: RefObject<HTMLButtonElement | null>;
  onSelectPly: (ply: number) => void;
};

export function PlayMoveTimeline({
  history,
  moveRows,
  inspectPly,
  latestStripChipRef,
  onSelectPly,
}: PlayMoveTimelineProps) {
  return (
    <>
      <aside className="play-history" aria-label="Move history">
        <div className="play-history__head">
          <p className="eyebrow">Move History</p>
          <span className="play-history__count">{history.length}</span>
        </div>
        <ol>
          {moveRows.length > 0 ? moveRows.map((row) => (
            <li key={row.moveNumber}>
              <span>{row.moveNumber}.</span>
              <button
                className="play-history__move"
                data-active={
                  row.whitePly !== undefined &&
                  (inspectPly === row.whitePly || (inspectPly === null && history.length === row.whitePly))
                    ? 'true'
                    : undefined
                }
                disabled={!row.whitePly}
                onClick={() => row.whitePly && onSelectPly(row.whitePly)}
                type="button"
              >
                {row.whiteQuality ? (
                  <span
                    aria-hidden="true"
                    className="play-history__dot"
                    data-quality={row.whiteQuality}
                  />
                ) : null}
                {row.white ?? ''}
              </button>
              <button
                className="play-history__move"
                data-active={
                  row.blackPly !== undefined &&
                  (inspectPly === row.blackPly || (inspectPly === null && history.length === row.blackPly))
                    ? 'true'
                    : undefined
                }
                disabled={!row.blackPly}
                onClick={() => row.blackPly && onSelectPly(row.blackPly)}
                type="button"
              >
                {row.blackQuality ? (
                  <span
                    aria-hidden="true"
                    className="play-history__dot"
                    data-quality={row.blackQuality}
                  />
                ) : null}
                {row.black ?? ''}
              </button>
            </li>
          )) : (
            <li>
              <span>1.</span>
              <span className="play-history__move">Start</span>
              <span className="play-history__move" />
            </li>
          )}
        </ol>
      </aside>

      <div className="play-move-strip" aria-label="Moves timeline">
        {history.length > 0 ? history.map((move, index) => {
          const ply = index + 1;
          const isLatest = ply === history.length;
          const isActive = inspectPly === ply || (inspectPly === null && isLatest);

          return (
            <button
              className="play-move-chip"
              data-active={isActive ? 'true' : undefined}
              key={`${ply}-${move.uci}`}
              onClick={() => onSelectPly(ply)}
              ref={isLatest ? latestStripChipRef : undefined}
              type="button"
            >
              {move.aiShortCommentary || move.evalAfter !== null ? (
                <span
                  aria-hidden="true"
                  className="play-history__dot"
                  data-quality={move.quality ?? 'good'}
                />
              ) : null}
              {`${Math.floor(index / 2) + 1}${move.player === 'w' ? '.' : '...'} ${move.san}`}
            </button>
          );
        }) : (
          <span className="play-move-chip">1. Start</span>
        )}
      </div>
    </>
  );
}
