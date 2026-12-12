import { evalToWinProbability } from '@/engine/evaluator';

import styles from './EvalBar.module.css';

type EvalBarProps = {
  evalCp: number | null;
};

function formatEvalLabel(evalCp: number | null): string {
  if (evalCp === null) {
    return '0.0';
  }

  if (Math.abs(evalCp) >= 9000) {
    return evalCp > 0 ? '+M' : '-M';
  }

  const pawns = evalCp / 100;
  return `${pawns >= 0 ? '+' : ''}${pawns.toFixed(1)}`;
}

export function EvalBar({ evalCp }: EvalBarProps) {
  const safeCp = evalCp ?? 0;
  const whitePercent = Math.min(96, Math.max(4, evalToWinProbability(safeCp)));
  const isWhiteBetter = safeCp >= 0;

  return (
    <div
      aria-label={`Position evaluation ${formatEvalLabel(evalCp)}`}
      className={styles.wrap}
    >
      <div className={styles.track} role="meter" aria-valuenow={Math.round(whitePercent)} aria-valuemin={0} aria-valuemax={100}>
        <div
          className={styles.whiteFill}
          style={{ width: `${whitePercent}%` }}
        />
      </div>
      <span className={styles.badge} data-side={isWhiteBetter ? 'white' : 'black'}>
        {formatEvalLabel(evalCp)}
      </span>
    </div>
  );
}
