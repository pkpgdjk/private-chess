'use client';

export type TimeControlId = 'none' | '3+2' | '5+0' | '10+0';

export type TimeControlPreset = {
  id: TimeControlId;
  label: string;
  baseMs: number;
  incrementMs: number;
};

export const TIME_CONTROL_OPTIONS: TimeControlPreset[] = [
  { id: 'none', label: '∞', baseMs: 0, incrementMs: 0 },
  { id: '3+2', label: '3+2', baseMs: 3 * 60 * 1000, incrementMs: 2000 },
  { id: '5+0', label: '5+0', baseMs: 5 * 60 * 1000, incrementMs: 0 },
  { id: '10+0', label: '10+0', baseMs: 10 * 60 * 1000, incrementMs: 0 },
];

export function formatClockMs(ms: number): string {
  const safeMs = Math.max(0, ms);
  const totalSeconds = Math.ceil(safeMs / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${seconds.toString().padStart(2, '0')}`;
}

type PlayControlBarProps = {
  isSettingsLoading: boolean;
  status: string;
  turnLabel: string;
  playerColor: 'w' | 'b';
  showHint: boolean;
  allowUndo: boolean;
  canHint: boolean;
  isHintPending: boolean;
  isFlipped: boolean;
  canResign: boolean;
  confirmResign: boolean;
  timeControl: TimeControlId;
  canChangeClock: boolean;
  onSelectTimeControl: (id: TimeControlId) => void;
  onChooseSide: (side: 'w' | 'b') => void;
  onUndo: () => void;
  onHint: () => void;
  onFlip: () => void;
  onResignClick: () => void;
  onNewGame: () => void;
};

export function PlayControlBar({
  isSettingsLoading,
  status,
  turnLabel,
  playerColor,
  showHint,
  allowUndo,
  canHint,
  isHintPending,
  isFlipped,
  canResign,
  confirmResign,
  timeControl,
  canChangeClock,
  onSelectTimeControl,
  onChooseSide,
  onUndo,
  onHint,
  onFlip,
  onResignClick,
  onNewGame,
}: PlayControlBarProps) {
  return (
    <div className="play-panel" aria-label="Game controls">
      <div className="play-panel__status">
        <span>{isSettingsLoading ? 'Loading board' : status}</span>
        <strong>{turnLabel}</strong>
      </div>

      <div className="play-panel__row">
        <div className="play-side" aria-label="Choose your side">
          <button
            aria-pressed={playerColor === 'w'}
            className="play-side__button"
            onClick={() => onChooseSide('w')}
            type="button"
          >
            White
          </button>
          <button
            aria-pressed={playerColor === 'b'}
            className="play-side__button"
            onClick={() => onChooseSide('b')}
            type="button"
          >
            Black
          </button>
        </div>

        <div className="play-clock-select" role="group" aria-label="Time control">
          {TIME_CONTROL_OPTIONS.map((preset) => (
            <button
              aria-pressed={timeControl === preset.id}
              disabled={!canChangeClock}
              key={preset.id}
              onClick={() => onSelectTimeControl(preset.id)}
              type="button"
            >
              {preset.label}
            </button>
          ))}
        </div>
      </div>

      <div
        className="play-actions"
        data-has-hint={showHint ? 'true' : 'false'}
        data-has-resign={canResign ? 'true' : 'false'}
      >
        <button
          className="play-actions__button"
          disabled={!allowUndo}
          onClick={onUndo}
          type="button"
        >
          Undo
        </button>
        {showHint ? (
          <button
            className="play-actions__button"
            disabled={!canHint}
            onClick={onHint}
            type="button"
          >
            {isHintPending ? '…' : 'Hint'}
          </button>
        ) : null}
        <button
          aria-pressed={isFlipped}
          className="play-actions__button"
          onClick={onFlip}
          type="button"
        >
          Flip
        </button>
        {canResign ? (
          <button
            className="play-actions__button"
            data-danger={confirmResign ? 'true' : undefined}
            onClick={onResignClick}
            type="button"
          >
            {confirmResign ? 'Confirm?' : 'Resign'}
          </button>
        ) : null}
        <button
          className="play-actions__button play-actions__button--primary"
          onClick={onNewGame}
          type="button"
        >
          New
        </button>
      </div>
    </div>
  );
}
