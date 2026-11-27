import { CheckCircle2, Eye, HelpCircle, SkipForward, Trophy } from 'lucide-react';
import React from 'react';
import { CLASSIFICATION_META, formatScore } from '../engine/accuracy';
import { getDrillMistakes } from '../engine/drill';
import type { Color, GameReview } from '../types/chess';
import { ClassificationBadge } from './ClassificationBadge';

export interface RetryFeedback {
  status: 'idle' | 'correct' | 'same-mistake' | 'wrong' | 'revealed';
  message: string;
  attemptedSan?: string;
}

interface RetryDrillProps {
  review: GameReview;
  sideFilter: 'both' | Color;
  onChangeSideFilter: (filter: 'both' | Color) => void;
  activeDrillIndex: number;
  solvedPlies: Set<number>;
  feedback: RetryFeedback;
  hintShown: boolean;
  onSelectDrillIndex: (idx: number) => void;
  onShowHint: () => void;
  onRevealSolution: () => void;
  onExitDrill: () => void;
}

export const RetryDrill: React.FC<RetryDrillProps> = ({
  review,
  sideFilter,
  onChangeSideFilter,
  activeDrillIndex,
  solvedPlies,
  feedback,
  hintShown,
  onSelectDrillIndex,
  onShowHint,
  onRevealSolution,
  onExitDrill,
}) => {
  const mistakes = getDrillMistakes(review, sideFilter);
  const currentMistake = mistakes[activeDrillIndex] ?? null;
  const solvedCount = mistakes.filter((m) => solvedPlies.has(m.ply)).length;

  return (
    <div className="retry-panel">
      <div className="retry-header">
        <div>
          <h3 className="retry-title">Retry Key Mistakes</h3>
          <p className="retry-subtitle">
            Play a stronger move directly on the board to fix errors from this game.
          </p>
        </div>
        <div className="retry-score-pill mono">
          <Trophy size={14} />
          {solvedCount}/{mistakes.length}
        </div>
      </div>

      {/* Filter by side */}
      <div className="segmented-control">
        {(['both', 'w', 'b'] as const).map((opt) => (
          <button
            key={opt}
            type="button"
            className={`seg-btn ${sideFilter === opt ? 'is-active' : ''}`}
            onClick={() => onChangeSideFilter(opt)}
          >
            {opt === 'both'
              ? 'Both Sides'
              : opt === 'w'
                ? review.white.name
                : review.black.name}
          </button>
        ))}
      </div>

      {mistakes.length === 0 ? (
        <div className="retry-empty-card">
          <CheckCircle2 size={28} className="accent-green" />
          <div className="retry-empty-title">Flawless play!</div>
          <p className="muted">
            No inaccuracies, mistakes, misses, or blunders were found for this filter.
          </p>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={onExitDrill}
          >
            Back to Review
          </button>
        </div>
      ) : currentMistake ? (
        <>
          <div className="retry-card">
            <div className="retry-card-top">
              <span className="mono retry-counter">
                Moment {activeDrillIndex + 1} of {mistakes.length}
              </span>
              <span className="retry-played-tag">
                In game:{' '}
                <strong
                  className="mono"
                  style={{
                    color: CLASSIFICATION_META[currentMistake.classification].color,
                  }}
                >
                  {currentMistake.moveNumber}
                  {currentMistake.color === 'w' ? '.' : '...'}
                  {currentMistake.san}
                </strong>
                <ClassificationBadge
                  classification={currentMistake.classification}
                  size={16}
                />
              </span>
            </div>

            <div className="retry-prompt">
              <strong>
                {currentMistake.color === 'w' ? 'White' : 'Black'} to move.
              </strong>{' '}
              Find a better continuation than{' '}
              <span className="mono">{currentMistake.san}</span> (dropped{' '}
              {Math.round(currentMistake.epLoss * 100)}% winning chances).
            </div>

            {feedback.status !== 'idle' && (
              <div className={`retry-feedback is-${feedback.status}`}>
                <div className="retry-feedback-text">{feedback.message}</div>
                {(feedback.status === 'correct' ||
                  feedback.status === 'revealed') &&
                  currentMistake.linesBefore[0]?.pvSan && (
                    <div className="retry-solution-line mono">
                      Best line:{' '}
                      {currentMistake.linesBefore[0].pvSan
                        .slice(0, 5)
                        .join(' ')}{' '}
                      ({formatScore(currentMistake.evalBefore)})
                    </div>
                  )}
              </div>
            )}

            <div className="retry-actions">
              <button
                type="button"
                className="btn btn-sm btn-secondary"
                onClick={onShowHint}
                disabled={
                  hintShown ||
                  feedback.status === 'correct' ||
                  feedback.status === 'revealed'
                }
              >
                <HelpCircle size={14} />
                {hintShown ? 'Hint Shown' : 'Hint'}
              </button>
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                onClick={onRevealSolution}
                disabled={
                  feedback.status === 'correct' || feedback.status === 'revealed'
                }
              >
                <Eye size={14} />
                Solution
              </button>
              <button
                type="button"
                className="btn btn-sm btn-accent"
                onClick={() =>
                  onSelectDrillIndex((activeDrillIndex + 1) % mistakes.length)
                }
              >
                Next
                <SkipForward size={14} />
              </button>
            </div>
          </div>

          {/* Mini list of all mistakes in drill */}
          <div className="retry-list">
            {mistakes.map((m, idx) => {
              const solved = solvedPlies.has(m.ply);
              const isActive = idx === activeDrillIndex;
              return (
                <button
                  key={m.ply}
                  type="button"
                  className={`retry-list-item ${isActive ? 'is-active' : ''} ${
                    solved ? 'is-solved' : ''
                  }`}
                  onClick={() => onSelectDrillIndex(idx)}
                >
                  <ClassificationBadge
                    classification={m.classification}
                    size={16}
                  />
                  <span className="mono">
                    {m.moveNumber}
                    {m.color === 'w' ? '.' : '...'}
                    {m.san}
                  </span>
                  <span className="muted mono retry-loss">
                    −{(m.epLoss * 100).toFixed(0)}%
                  </span>
                  <span className="retry-status-dot">
                    {solved ? 'Solved' : isActive ? 'Active' : ''}
                  </span>
                </button>
              );
            })}
          </div>
        </>
      ) : null}
    </div>
  );
};
