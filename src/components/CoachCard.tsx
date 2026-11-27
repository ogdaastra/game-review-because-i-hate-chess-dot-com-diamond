import {
  ArrowRight,
  Loader2,
  Play,
  RotateCcw,
  Sparkles,
  Target,
  Wand2,
} from 'lucide-react';
import React from 'react';
import { CLASSIFICATION_META, formatScore } from '../engine/accuracy';
import type { ReviewedMove } from '../types/chess';
import { ClassificationBadge } from './ClassificationBadge';

interface CoachCardProps {
  move: ReviewedMove | null;
  openingName?: string | null;
  openingEco?: string | null;
  isSandbox: boolean;
  showingBestLine: boolean;
  onToggleShowBestLine: () => void;
  onExitSandbox: () => void;
  onStartRetry?: (ply: number) => void;
  aiExplanation?: string | null;
  aiLoading?: boolean;
  aiError?: string | null;
  onAskAiCoach?: (move: ReviewedMove) => void;
}

export const CoachCard: React.FC<CoachCardProps> = ({
  move,
  openingName,
  openingEco,
  isSandbox,
  showingBestLine,
  onToggleShowBestLine,
  onExitSandbox,
  onStartRetry,
  aiExplanation,
  aiLoading = false,
  aiError,
  onAskAiCoach,
}) => {
  if (isSandbox) {
    return (
      <div className="coach-card is-sandbox">
        <div className="coach-header">
          <div className="coach-badge-slot sandbox-icon">
            <Sparkles size={18} />
          </div>
          <div className="coach-heading">
            <div className="coach-title">Exploring Custom Line</div>
            <div className="coach-subtitle">
              Stockfish 19 is analyzing your variation live below.
            </div>
          </div>
          <button
            type="button"
            className="btn btn-sm btn-secondary"
            onClick={onExitSandbox}
          >
            <RotateCcw size={14} />
            Back to Game
          </button>
        </div>
      </div>
    );
  }

  if (!move) {
    return (
      <div className="coach-card">
        <div className="coach-header">
          <div className="coach-badge-slot start-icon">
            <Target size={18} />
          </div>
          <div className="coach-heading">
            <div className="coach-title">Starting Position</div>
            <div className="coach-subtitle">
              {openingName
                ? `${openingEco ? `${openingEco} · ` : ''}${openingName}`
                : 'Step through the game with arrow keys or click any move.'}
            </div>
          </div>
        </div>
      </div>
    );
  }

  const meta = CLASSIFICATION_META[move.classification];
  const isError =
    move.classification === 'inaccuracy' ||
    move.classification === 'mistake' ||
    move.classification === 'miss' ||
    move.classification === 'blunder';

  const hasAlternativeBest =
    move.bestMoveSan !== null && move.bestMoveSan !== move.san;

  const bestLinePreview = move.linesBefore[0]?.pvSan?.slice(0, 5).join(' ');

  return (
    <div
      className="coach-card"
      style={{
        borderLeft: `3px solid ${meta.color}`,
      }}
    >
      <div className="coach-header">
        <div className="coach-badge-slot">
          <ClassificationBadge classification={move.classification} size={28} />
        </div>
        <div className="coach-heading">
          <div className="coach-title-row">
            <span className="coach-title">{move.coachSummary}</span>
            <span
              className="coach-eval-pill mono"
              style={{ backgroundColor: meta.bgTint, color: meta.color }}
            >
              {formatScore(move.evalAfter)}
            </span>
          </div>
          <p className="coach-detail">{move.coachDetail}</p>
        </div>
      </div>

      <div className="coach-meta-row">
        <span className="coach-meta-chip mono">
          {move.moveNumber}
          {move.color === 'w' ? '.' : '...'} {move.san}
        </span>
        {move.epLoss > 0.005 && (
          <span className="coach-meta-chip">
            −{(move.epLoss * 100).toFixed(1)}% EP
          </span>
        )}
        <span className="coach-meta-chip mono muted">
          {move.evalSource === 'lichess-cloud'
            ? `Cloud d${move.depth}`
            : `SF19 d${move.depth}`}
        </span>
        {move.clock && (
          <span className="coach-meta-chip mono muted">{move.clock}</span>
        )}
      </div>

      <div className="coach-actions">
        {hasAlternativeBest && (
          <button
            type="button"
            className={`btn btn-sm ${
              showingBestLine ? 'btn-accent' : 'btn-secondary'
            }`}
            onClick={onToggleShowBestLine}
          >
            <Play size={13} />
            {showingBestLine
              ? 'Hide Best'
              : `Best (${move.bestMoveSan})`}
          </button>
        )}
        {isError && onStartRetry && (
          <button
            type="button"
            className="btn btn-sm btn-ghost"
            onClick={() => onStartRetry(move.ply)}
          >
            <ArrowRight size={13} />
            Retry
          </button>
        )}
        {onAskAiCoach && (
          <button
            type="button"
            className="btn btn-sm btn-ghost coach-ai-btn"
            disabled={aiLoading}
            onClick={() => onAskAiCoach(move)}
            title="Explain the chess idea behind this move using Gemini 4 Hydrogen"
          >
            {aiLoading ? (
              <Loader2 size={13} className="spin" />
            ) : (
              <Wand2 size={13} />
            )}
            {aiLoading ? 'Thinking...' : aiExplanation ? 'Re-explain' : 'AI Coach'}
          </button>
        )}
      </div>

      {showingBestLine && bestLinePreview && (
        <div className="coach-pv-strip mono">
          <span className="coach-pv-label">Best line:</span> {bestLinePreview}
        </div>
      )}

      {aiExplanation && (
        <div className="coach-ai-box">
          <div className="coach-ai-header">
            <Wand2 size={12} />
            <span>Gemini AI Coach</span>
          </div>
          <p className="coach-ai-text">{aiExplanation}</p>
        </div>
      )}

      {aiError && <div className="coach-ai-error">{aiError}</div>}
    </div>
  );
};
