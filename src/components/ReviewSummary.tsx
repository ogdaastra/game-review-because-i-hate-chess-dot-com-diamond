import { BookOpen, Clock, Cpu, Cloud } from 'lucide-react';
import React from 'react';
import { CLASSIFICATION_META } from '../engine/accuracy';
import type {
  Color,
  GameReview,
  MoveClassification,
  PhaseGrade,
} from '../types/chess';
import { ClassificationBadge } from './ClassificationBadge';
import { EvalGraph } from './EvalGraph';

interface ReviewSummaryProps {
  review: GameReview;
  currentPly: number;
  onSelectPly: (ply: number) => void;
  onJumpToClassification: (color: Color, classification: MoveClassification) => void;
}

const SUMMARY_ROWS: MoveClassification[] = [
  'brilliant',
  'great',
  'best',
  'excellent',
  'good',
  'book',
  'inaccuracy',
  'mistake',
  'miss',
  'blunder',
];

function gradeColor(grade: PhaseGrade | null): string {
  switch (grade) {
    case 'S':
      return '#26c2a3';
    case 'A':
      return '#81b64c';
    case 'B':
      return '#95bb4a';
    case 'C':
      return '#f7c631';
    case 'D':
      return '#e6912c';
    case 'F':
      return '#ca3431';
    default:
      return '#6d6961';
  }
}

export const ReviewSummary: React.FC<ReviewSummaryProps> = ({
  review,
  currentPly,
  onSelectPly,
  onJumpToClassification,
}) => {
  return (
    <div className="review-summary">
      {/* Opening & Analysis Info Strip */}
      <div className="opening-banner">
        <div className="opening-banner-main">
          <BookOpen size={15} className="opening-icon" />
          {review.opening ? (
            <>
              {review.opening.eco && (
                <span className="eco-pill mono">{review.opening.eco}</span>
              )}
              <span className="opening-name">{review.opening.name}</span>
            </>
          ) : (
            <span className="opening-name muted">Custom / Unclassified Opening</span>
          )}
        </div>
        <div className="review-stats-mini mono">
          <span title="Stockfish 19 local evaluations">
            <Cpu size={12} /> d{review.depth}
          </span>
          {review.cloudHits > 0 && (
            <span title="Lichess Cloud Eval hits">
              <Cloud size={12} /> {review.cloudHits}
            </span>
          )}
          <span title="Total analysis time">
            <Clock size={12} /> {(review.durationMs / 1000).toFixed(1)}s
          </span>
        </div>
      </div>

      {/* Accuracy & Game Rating Cards */}
      <div className="accuracy-comparison">
        <div className="accuracy-player-card is-white">
          <div className="accuracy-player-header">
            <span className="color-pip is-white" />
            <span className="accuracy-player-name" title={review.white.name}>
              {review.white.name}
            </span>
            {review.white.elo && (
              <span className="accuracy-player-elo mono">{review.white.elo}</span>
            )}
          </div>
          <div className="accuracy-score-big mono">
            {review.white.accuracy.toFixed(1)}
            <span className="accuracy-pct-sign">%</span>
          </div>
          <div className="accuracy-sub-row">
            <span className="rating-estimate-pill">
              Est. <strong className="mono">{review.white.estimatedRating}</strong>
            </span>
            <span className="acpl-label mono" title="Average Centipawn Loss">
              {review.white.avgCpLoss} ACPL
            </span>
          </div>
        </div>

        <div className="accuracy-player-card is-black">
          <div className="accuracy-player-header">
            <span className="color-pip is-black" />
            <span className="accuracy-player-name" title={review.black.name}>
              {review.black.name}
            </span>
            {review.black.elo && (
              <span className="accuracy-player-elo mono">{review.black.elo}</span>
            )}
          </div>
          <div className="accuracy-score-big mono">
            {review.black.accuracy.toFixed(1)}
            <span className="accuracy-pct-sign">%</span>
          </div>
          <div className="accuracy-sub-row">
            <span className="rating-estimate-pill">
              Est. <strong className="mono">{review.black.estimatedRating}</strong>
            </span>
            <span className="acpl-label mono" title="Average Centipawn Loss">
              {review.black.avgCpLoss} ACPL
            </span>
          </div>
        </div>
      </div>

      {/* Interactive Advantage Graph */}
      <EvalGraph
        moves={review.moves}
        currentPly={currentPly}
        onSelectPly={onSelectPly}
      />

      {/* Move Classification Breakdown Table */}
      <div className="classification-table-card">
        <div className="section-label-row">
          <span className="section-label">Move Breakdown</span>
          <span className="section-hint">Click any count to jump</span>
        </div>

        <div className="classification-table">
          {SUMMARY_ROWS.map((cls) => {
            const meta = CLASSIFICATION_META[cls];
            const wCount = review.white.counts[cls];
            const bCount = review.black.counts[cls];
            return (
              <div key={cls} className="classification-row">
                <button
                  type="button"
                  className={`count-btn mono ${wCount > 0 ? 'has-hits' : 'is-zero'}`}
                  style={wCount > 0 ? { color: meta.color } : undefined}
                  disabled={wCount === 0}
                  onClick={() => onJumpToClassification('w', cls)}
                  title={
                    wCount > 0
                      ? `Jump to White's ${meta.label} moves`
                      : `No White ${meta.label} moves`
                  }
                >
                  {wCount}
                </button>

                <div className="classification-center">
                  <ClassificationBadge classification={cls} size={18} />
                  <span className="classification-name">{meta.label}</span>
                </div>

                <button
                  type="button"
                  className={`count-btn mono ${bCount > 0 ? 'has-hits' : 'is-zero'}`}
                  style={bCount > 0 ? { color: meta.color } : undefined}
                  disabled={bCount === 0}
                  onClick={() => onJumpToClassification('b', cls)}
                  title={
                    bCount > 0
                      ? `Jump to Black's ${meta.label} moves`
                      : `No Black ${meta.label} moves`
                  }
                >
                  {bCount}
                </button>
              </div>
            );
          })}
        </div>
      </div>

      {/* Game Phase Performance Breakdown */}
      <div className="phases-card">
        <div className="section-label-row">
          <span className="section-label">Phase Performance</span>
          <span className="section-hint">White · Black</span>
        </div>

        <div className="phases-grid">
          {(['opening', 'middlegame', 'endgame'] as const).map((phaseKey) => {
            const wPhase = review.white.phases[phaseKey];
            const bPhase = review.black.phases[phaseKey];
            const label =
              phaseKey.charAt(0).toUpperCase() + phaseKey.slice(1);
            return (
              <div key={phaseKey} className="phase-row">
                <div className="phase-grade-cell">
                  {wPhase.grade ? (
                    <>
                      <span
                        className="phase-grade-badge mono"
                        style={{
                          backgroundColor: `${gradeColor(wPhase.grade)}22`,
                          color: gradeColor(wPhase.grade),
                        }}
                      >
                        {wPhase.grade}
                      </span>
                      <span className="phase-acc mono">
                        {wPhase.accuracy?.toFixed(0)}%
                      </span>
                    </>
                  ) : (
                    <span className="muted mono">—</span>
                  )}
                </div>

                <span className="phase-label">{label}</span>

                <div className="phase-grade-cell is-right">
                  {bPhase.grade ? (
                    <>
                      <span className="phase-acc mono">
                        {bPhase.accuracy?.toFixed(0)}%
                      </span>
                      <span
                        className="phase-grade-badge mono"
                        style={{
                          backgroundColor: `${gradeColor(bPhase.grade)}22`,
                          color: gradeColor(bPhase.grade),
                        }}
                      >
                        {bPhase.grade}
                      </span>
                    </>
                  ) : (
                    <span className="muted mono">—</span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
