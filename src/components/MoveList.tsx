import { Check, Copy, Download } from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import { CLASSIFICATION_META, formatScore } from '../engine/accuracy';
import { exportAnnotatedPgn } from '../engine/reviewPipeline';
import type { GameReview, ReviewedMove } from '../types/chess';
import { ClassificationBadge } from './ClassificationBadge';

interface MoveListProps {
  review: GameReview;
  currentPly: number;
  currentFen: string;
  onSelectPly: (ply: number) => void;
}

export const MoveList: React.FC<MoveListProps> = ({
  review,
  currentPly,
  currentFen,
  onSelectPly,
}) => {
  const activeRef = useRef<HTMLButtonElement | null>(null);
  const [copiedType, setCopiedType] = useState<'pgn' | 'fen' | null>(null);

  useEffect(() => {
    activeRef.current?.scrollIntoView({
      block: 'nearest',
      behavior: 'smooth',
    });
  }, [currentPly]);

  // Group moves into pairs by moveNumber
  const pairs: Array<{
    moveNumber: number;
    white?: ReviewedMove;
    black?: ReviewedMove;
  }> = [];

  for (const m of review.moves) {
    const last = pairs[pairs.length - 1];
    if (!last || last.moveNumber !== m.moveNumber) {
      pairs.push({
        moveNumber: m.moveNumber,
        white: m.color === 'w' ? m : undefined,
        black: m.color === 'b' ? m : undefined,
      });
    } else if (m.color === 'w') {
      last.white = m;
    } else {
      last.black = m;
    }
  }

  const handleCopyAnnotatedPgn = async () => {
    const pgn = exportAnnotatedPgn(review);
    await navigator.clipboard.writeText(pgn);
    setCopiedType('pgn');
    setTimeout(() => setCopiedType(null), 1800);
  };

  const handleCopyFen = async () => {
    await navigator.clipboard.writeText(currentFen);
    setCopiedType('fen');
    setTimeout(() => setCopiedType(null), 1800);
  };

  const handleDownloadPgn = () => {
    const pgn = exportAnnotatedPgn(review);
    const blob = new Blob([pgn], { type: 'application/x-chess-pgn' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${review.headers.White}_vs_${review.headers.Black}_review.pgn`.replace(
      /[^a-zA-Z0-9._-]+/g,
      '_'
    );
    a.click();
    URL.revokeObjectURL(url);
  };

  const renderMoveCell = (move?: ReviewedMove) => {
    if (!move) return <div className="move-cell is-empty" />;
    const isActive = currentPly === move.ply;
    const meta = CLASSIFICATION_META[move.classification];
    const showTint =
      move.classification === 'brilliant' ||
      move.classification === 'great' ||
      move.classification === 'blunder' ||
      move.classification === 'miss' ||
      move.classification === 'mistake';

    return (
      <button
        key={move.ply}
        ref={isActive ? activeRef : undefined}
        type="button"
        className={`move-cell ${isActive ? 'is-active' : ''}`}
        onClick={() => onSelectPly(move.ply)}
      >
        <ClassificationBadge classification={move.classification} size={16} />
        <span
          className="move-san mono"
          style={showTint ? { color: meta.color } : undefined}
        >
          {move.san}
        </span>
        <span className="move-eval mono">{formatScore(move.evalAfter, 1)}</span>
      </button>
    );
  };

  return (
    <div className="move-list-container">
      <div className="move-list-toolbar">
        <span className="section-label">
          Move Notation ({review.moves.length} plies)
        </span>
        <div className="move-list-export-btns">
          <button
            type="button"
            className="btn btn-xs btn-ghost"
            onClick={handleCopyFen}
            title="Copy current position FEN"
          >
            {copiedType === 'fen' ? <Check size={12} /> : <Copy size={12} />}
            FEN
          </button>
          <button
            type="button"
            className="btn btn-xs btn-ghost"
            onClick={handleCopyAnnotatedPgn}
            title="Copy annotated PGN with evaluations & NAG symbols"
          >
            {copiedType === 'pgn' ? <Check size={12} /> : <Copy size={12} />}
            PGN
          </button>
          <button
            type="button"
            className="btn btn-xs btn-ghost"
            onClick={handleDownloadPgn}
            title="Download annotated PGN file"
          >
            <Download size={12} />
          </button>
        </div>
      </div>

      <div className="move-list-scroll">
        {pairs.map((pair) => (
          <div key={pair.moveNumber} className="move-pair-row">
            <span className="move-num mono">{pair.moveNumber}.</span>
            {renderMoveCell(pair.white)}
            {renderMoveCell(pair.black)}
          </div>
        ))}
        {review.headers.Result && review.headers.Result !== '*' && (
          <div className="move-list-result mono">{review.headers.Result}</div>
        )}
      </div>
    </div>
  );
};
