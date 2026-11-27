import { Cpu, Zap } from 'lucide-react';
import React from 'react';
import { formatScore } from '../engine/accuracy';
import { pvUciToSan } from '../engine/pgnParser';
import type { EngineLine } from '../types/chess';

interface EngineLinesPanelProps {
  fen: string;
  lines: EngineLine[];
  depth: number;
  isLiveSearching: boolean;
  liveEnabled: boolean;
  onToggleLive: () => void;
  onPreviewMove: (uci: string) => void;
}

export const EngineLinesPanel: React.FC<EngineLinesPanelProps> = ({
  fen,
  lines,
  depth,
  isLiveSearching,
  liveEnabled,
  onToggleLive,
  onPreviewMove,
}) => {
  const topNps = lines[0]?.nps;

  return (
    <div className="engine-panel">
      <div className="engine-panel-header">
        <div className="engine-panel-title">
          <Cpu size={14} />
          <span>Stockfish 19 NNUE</span>
          <span className="engine-depth-tag mono">
            d{depth}
            {topNps ? ` · ${Math.round(topNps / 1000)}k n/s` : ''}
          </span>
        </div>

        <button
          type="button"
          className={`btn btn-xs ${liveEnabled ? 'btn-accent' : 'btn-secondary'}`}
          onClick={onToggleLive}
          title="Continuously deepen Stockfish 19 MultiPV lines on the current board"
        >
          <Zap size={12} />
          {liveEnabled ? (isLiveSearching ? 'Live ···' : 'Live On') : 'Deepen'}
        </button>
      </div>

      <div className="engine-lines-list">
        {lines.length === 0 ? (
          <div className="engine-empty muted">
            {isLiveSearching
              ? 'Calculating top 3 continuations...'
              : 'No legal moves or waiting for engine.'}
          </div>
        ) : (
          lines.slice(0, 3).map((line) => {
            const sans =
              line.pvSan && line.pvSan.length > 0
                ? line.pvSan
                : pvUciToSan(fen, line.pv, 7);
            const scoreStr = formatScore(line.score, 2);
            const isWhiteGood =
              line.score.mate !== null
                ? line.score.mate > 0
                : (line.score.cp ?? 0) >= 0;
            const firstUci = line.pv[0];

            return (
              <button
                key={line.multipv}
                type="button"
                className="engine-line-row"
                onClick={() => firstUci && onPreviewMove(firstUci)}
                title="Click to play this top engine move on the board"
              >
                <span
                  className={`engine-score-badge mono ${
                    isWhiteGood ? 'is-white-score' : 'is-black-score'
                  }`}
                >
                  {scoreStr}
                </span>
                <span className="engine-pv-moves mono">
                  {sans.slice(0, 7).join(' ')}
                </span>
              </button>
            );
          })
        )}
      </div>
    </div>
  );
};
