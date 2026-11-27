import React, { useState } from 'react';
import {
  CLASSIFICATION_META,
  formatScore,
  scoreToWhiteExpectedPoints,
} from '../engine/accuracy';
import type { ReviewedMove } from '../types/chess';

interface EvalGraphProps {
  moves: ReviewedMove[];
  currentPly: number;
  onSelectPly: (ply: number) => void;
}

/**
 * Interactive Chess.com-style Game Advantage Graph.
 * Plots White's Expected Points across every ply with click-to-jump navigation
 * and highlighted markers for Brilliant, Great, Miss, and Blunder turning points.
 */
export const EvalGraph: React.FC<EvalGraphProps> = ({
  moves,
  currentPly,
  onSelectPly,
}) => {
  const [hoverPly, setHoverPly] = useState<number | null>(null);

  if (moves.length === 0) return null;

  const width = 440;
  const height = 104;
  const totalPlies = moves.length;

  // Build points for ply 0 .. totalPlies
  const points: Array<{ ply: number; x: number; y: number; ep: number }> = [];
  const startEp = scoreToWhiteExpectedPoints(moves[0].evalBefore);
  points.push({
    ply: 0,
    x: 0,
    y: (1 - startEp) * height,
    ep: startEp,
  });

  for (let i = 0; i < moves.length; i++) {
    const m = moves[i];
    const ep = m.isCheckmate
      ? m.color === 'w'
        ? 1
        : 0
      : scoreToWhiteExpectedPoints(m.evalAfter);
    const x = ((i + 1) / totalPlies) * width;
    const y = Math.max(2, Math.min(height - 2, (1 - ep) * height));
    points.push({ ply: i + 1, x, y, ep });
  }

  const linePath = points
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
    .join(' ');
  const whiteAreaPath = `${linePath} L ${width} ${height} L 0 ${height} Z`;

  const activePoint =
    points[Math.min(Math.max(0, currentPly), points.length - 1)];

  const hoveredMove =
    hoverPly !== null && hoverPly > 0 ? moves[hoverPly - 1] : null;
  const hoveredPoint =
    hoverPly !== null
      ? points[Math.min(Math.max(0, hoverPly), points.length - 1)]
      : null;

  const handleMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = (e.clientX - rect.left) / rect.width;
    const ply = Math.round(relX * totalPlies);
    setHoverPly(Math.max(0, Math.min(totalPlies, ply)));
  };

  const handleClick = (e: React.MouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = (e.clientX - rect.left) / rect.width;
    const ply = Math.round(relX * totalPlies);
    onSelectPly(Math.max(0, Math.min(totalPlies, ply)));
  };

  return (
    <div className="eval-graph-card">
      <div className="eval-graph-header">
        <span className="eval-graph-title">Advantage Graph</span>
        <span className="eval-graph-readout">
          {hoveredMove ? (
            <>
              <span className="mono">
                {hoveredMove.moveNumber}
                {hoveredMove.color === 'w' ? '.' : '...'}
                {hoveredMove.san}
              </span>{' '}
              <span
                style={{
                  color: CLASSIFICATION_META[hoveredMove.classification].color,
                }}
              >
                {CLASSIFICATION_META[hoveredMove.classification].label}
              </span>{' '}
              <span className="mono muted">
                ({formatScore(hoveredMove.evalAfter)})
              </span>
            </>
          ) : (
            <span className="muted">Click any point to jump</span>
          )}
        </span>
      </div>

      <svg
        className="eval-graph-svg"
        viewBox={`0 0 ${width} ${height}`}
        preserveAspectRatio="none"
        onMouseMove={handleMouseMove}
        onMouseLeave={() => setHoverPly(null)}
        onClick={handleClick}
        role="img"
        aria-label="Game Evaluation Advantage Graph"
      >
        {/* Black advantage background */}
        <rect x="0" y="0" width={width} height={height} fill="#171614" />

        {/* White advantage filled area */}
        <path d={whiteAreaPath} fill="#e6e2d8" opacity="0.9" />

        {/* Equal 0.00 midline */}
        <line
          x1="0"
          y1={height / 2}
          x2={width}
          y2={height / 2}
          stroke="rgba(160, 154, 144, 0.35)"
          strokeDasharray="3 3"
          strokeWidth="1"
        />

        {/* Crisp evaluation curve */}
        <path
          d={linePath}
          fill="none"
          stroke="#9e988d"
          strokeWidth="1.4"
          vectorEffect="non-scaling-stroke"
        />

        {/* Turning-point dots for Brilliant / Great / Miss / Blunder */}
        {moves.map((m, idx) => {
          if (
            m.classification !== 'brilliant' &&
            m.classification !== 'great' &&
            m.classification !== 'blunder' &&
            m.classification !== 'miss'
          ) {
            return null;
          }
          const pt = points[idx + 1];
          return (
            <circle
              key={m.ply}
              cx={pt.x}
              cy={pt.y}
              r={m.classification === 'brilliant' ? 4.2 : 3.2}
              fill={CLASSIFICATION_META[m.classification].color}
              stroke="#1e1d1b"
              strokeWidth="1.2"
            />
          );
        })}

        {/* Hover cursor line */}
        {hoveredPoint && (
          <line
            x1={hoveredPoint.x}
            y1="0"
            x2={hoveredPoint.x}
            y2={height}
            stroke="rgba(255,255,255,0.28)"
            strokeWidth="1"
          />
        )}

        {/* Active ply indicator */}
        {activePoint && (
          <>
            <line
              x1={activePoint.x}
              y1="0"
              x2={activePoint.x}
              y2={height}
              stroke="#81b64c"
              strokeWidth="1.6"
            />
            <circle
              cx={activePoint.x}
              cy={activePoint.y}
              r="4.2"
              fill="#81b64c"
              stroke="#1e1d1b"
              strokeWidth="1.5"
            />
          </>
        )}
      </svg>
    </div>
  );
};
