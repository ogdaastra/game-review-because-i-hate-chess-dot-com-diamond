import React from 'react';
import { formatScore, scoreToWhiteExpectedPoints } from '../engine/accuracy';
import type { Score } from '../types/chess';

interface EvalBarProps {
  score: Score;
  flipped?: boolean;
}

/**
 * Vertical Stockfish Evaluation Bar using smooth Expected Points (Win%) scaling,
 * identical to Chess.com and Lichess eval bars.
 */
export const EvalBar: React.FC<EvalBarProps> = ({ score, flipped = false }) => {
  const whiteEp = scoreToWhiteExpectedPoints(score);
  // Keep tiny 4% sliver visible unless checkmate so bar remains legible
  const isMate = score.mate !== null;
  const whitePct = isMate
    ? score.mate! > 0
      ? 100
      : score.mate! < 0
        ? 0
        : 50
    : Math.max(4, Math.min(96, whiteEp * 100));

  const whiteAdvantage = whiteEp >= 0.5;
  const label = formatScore(score, 1).replace(/^\+/, '');
  const signedLabel =
    score.mate !== null
      ? score.mate === 0
        ? '#'
        : `M${Math.abs(score.mate)}`
      : label;

  // Determine whether label sits at top or bottom
  const labelAtBottom = flipped ? !whiteAdvantage : whiteAdvantage;

  return (
    <div
      className="eval-bar"
      role="meter"
      aria-label={`Position evaluation ${formatScore(score, 2)}`}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(whitePct)}
    >
      <div
        className={`eval-bar-fill ${flipped ? 'is-flipped' : ''}`}
        style={{ height: `${whitePct}%` }}
      />
      <div className="eval-bar-midline" />
      <span
        className={`eval-bar-label ${labelAtBottom ? 'is-bottom' : 'is-top'} ${
          whiteAdvantage ? 'is-white-adv' : 'is-black-adv'
        }`}
      >
        {signedLabel}
      </span>
    </div>
  );
};
