import { Chess, type Square } from 'chess.js';
import React, { useMemo, useRef, useState } from 'react';
import { CLASSIFICATION_META } from '../engine/accuracy';
import type { BoardTheme, MoveClassification } from '../types/chess';
import { BOARD_THEMES } from '../utils/boardThemes';
import { ChessPieceSvg } from './ChessPieces';
import { ClassificationBadge } from './ClassificationBadge';

export interface BoardArrow {
  from: string;
  to: string;
  color: string;
  opacity?: number;
}

interface ChessboardProps {
  fen: string;
  flipped?: boolean;
  theme?: BoardTheme;
  lastMove?: { from: string; to: string } | null;
  classification?: MoveClassification | null;
  classificationSquare?: string | null;
  arrows?: BoardArrow[];
  interactive?: boolean;
  onUserMove?: (from: string, to: string, promotion?: string) => boolean;
}

const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
const RANKS = ['8', '7', '6', '5', '4', '3', '2', '1'];

function squareToCoords(sq: string, flipped: boolean): { x: number; y: number } {
  const fileIdx = FILES.indexOf(sq[0]);
  const rankIdx = RANKS.indexOf(sq[1]);
  const col = flipped ? 7 - fileIdx : fileIdx;
  const row = flipped ? 7 - rankIdx : rankIdx;
  return { x: col * 100 + 50, y: row * 100 + 50 };
}

function pointToSquare(
  clientX: number,
  clientY: number,
  rect: DOMRect,
  flipped: boolean
): Square | null {
  const relX = clientX - rect.left;
  const relY = clientY - rect.top;
  if (relX < 0 || relY < 0 || relX > rect.width || relY > rect.height) {
    return null;
  }
  const col = Math.min(7, Math.max(0, Math.floor((relX / rect.width) * 8)));
  const row = Math.min(7, Math.max(0, Math.floor((relY / rect.height) * 8)));
  const file = FILES[flipped ? 7 - col : col];
  const rank = RANKS[flipped ? 7 - row : row];
  return `${file}${rank}` as Square;
}

export const Chessboard: React.FC<ChessboardProps> = ({
  fen,
  flipped = false,
  theme = 'tournament',
  lastMove = null,
  classification = null,
  classificationSquare = null,
  arrows = [],
  interactive = true,
  onUserMove,
}) => {
  const boardRef = useRef<HTMLDivElement>(null);
  const [selectedSq, setSelectedSq] = useState<Square | null>(null);
  const [pendingPromotion, setPendingPromotion] = useState<{
    from: Square;
    to: Square;
    color: 'w' | 'b';
  } | null>(null);
  const [dragState, setDragState] = useState<{
    from: Square;
    piece: string;
    x: number;
    y: number;
    moved: boolean;
  } | null>(null);
  const [userArrows, setUserArrows] = useState<BoardArrow[]>([]);
  const [userHighlights, setUserHighlights] = useState<Set<string>>(new Set());
  const rightDragStartRef = useRef<Square | null>(null);

  const chess = useMemo(() => {
    try {
      return new Chess(fen);
    } catch {
      return new Chess();
    }
  }, [fen]);

  const turn = chess.turn();
  const inCheck = chess.inCheck();

  const kingInCheckSquare = useMemo(() => {
    if (!inCheck) return null;
    const grid = chess.board();
    for (let r = 0; r < 8; r++) {
      for (let f = 0; f < 8; f++) {
        const cell = grid[r][f];
        if (cell && cell.type === 'k' && cell.color === turn) {
          return cell.square;
        }
      }
    }
    return null;
  }, [chess, inCheck, turn]);

  const legalTargets = useMemo(() => {
    const map = new Map<string, { isCapture: boolean; isPromotion: boolean }>();
    if (!selectedSq || !interactive) return map;
    const moves = chess.moves({ square: selectedSq, verbose: true });
    for (const m of moves) {
      map.set(m.to, {
        isCapture: Boolean(m.captured),
        isPromotion: Boolean(m.promotion),
      });
    }
    return map;
  }, [chess, selectedSq, interactive]);

  const colors = BOARD_THEMES[theme];
  const displayRanks = flipped ? [...RANKS].reverse() : RANKS;
  const displayFiles = flipped ? [...FILES].reverse() : FILES;

  const tryCommitMove = (from: Square, to: Square) => {
    if (!interactive || !onUserMove) return false;
    const legal = chess
      .moves({ square: from, verbose: true })
      .filter((m) => m.to === to);
    if (legal.length === 0) return false;

    if (legal.some((m) => m.promotion)) {
      setPendingPromotion({ from, to, color: turn });
      setSelectedSq(null);
      return true;
    }

    const ok = onUserMove(from, to);
    if (ok) {
      setSelectedSq(null);
      setUserArrows([]);
      setUserHighlights(new Set());
    }
    return ok;
  };

  const handleSquarePointerDown = (
    e: React.PointerEvent,
    sq: Square,
    pieceCode: string | null
  ) => {
    if (e.button === 2) {
      e.preventDefault();
      rightDragStartRef.current = sq;
      return;
    }
    if (e.button !== 0) return;

    // Clear right-click drawings on left click
    if (userArrows.length > 0 || userHighlights.size > 0) {
      setUserArrows([]);
      setUserHighlights(new Set());
    }

    if (pendingPromotion) {
      setPendingPromotion(null);
      return;
    }

    if (!interactive) return;

    // If a piece is already selected and user clicks a legal target, execute move
    if (selectedSq && selectedSq !== sq && legalTargets.has(sq)) {
      tryCommitMove(selectedSq, sq);
      return;
    }

    // Select own piece & begin pointer drag
    if (pieceCode && pieceCode[0] === turn) {
      setSelectedSq(sq);
      const rect = boardRef.current?.getBoundingClientRect();
      if (rect) {
        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
        setDragState({
          from: sq,
          piece: pieceCode,
          x: e.clientX - rect.left,
          y: e.clientY - rect.top,
          moved: false,
        });
      }
    } else {
      setSelectedSq(null);
    }
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!dragState || !boardRef.current) return;
    const rect = boardRef.current.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const dist = Math.hypot(x - dragState.x, y - dragState.y);
    setDragState((prev) =>
      prev ? { ...prev, x, y, moved: prev.moved || dist > 5 } : null
    );
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    if (e.button === 2 && rightDragStartRef.current && boardRef.current) {
      const start = rightDragStartRef.current;
      rightDragStartRef.current = null;
      const end = pointToSquare(
        e.clientX,
        e.clientY,
        boardRef.current.getBoundingClientRect(),
        flipped
      );
      if (!end) return;
      if (end === start) {
        setUserHighlights((prev) => {
          const next = new Set(prev);
          if (next.has(end)) next.delete(end);
          else next.add(end);
          return next;
        });
      } else {
        setUserArrows((prev) => {
          const exists = prev.some((a) => a.from === start && a.to === end);
          if (exists) {
            return prev.filter((a) => !(a.from === start && a.to === end));
          }
          return [...prev, { from: start, to: end, color: '#e8a838', opacity: 0.85 }];
        });
      }
      return;
    }

    if (!dragState || !boardRef.current) return;
    const dropSq = pointToSquare(
      e.clientX,
      e.clientY,
      boardRef.current.getBoundingClientRect(),
      flipped
    );
    const { from, moved } = dragState;
    setDragState(null);

    if (dropSq && dropSq !== from) {
      const ok = tryCommitMove(from, dropSq);
      if (!ok && moved) {
        setSelectedSq(null);
      }
    }
  };

  const allArrows = [...arrows, ...userArrows];

  return (
    <div
      ref={boardRef}
      className="chessboard-frame"
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onContextMenu={(e) => e.preventDefault()}
      role="region"
      aria-label="Interactive Chessboard"
    >
      <div className="chessboard-grid">
        {displayRanks.map((rank, rIdx) =>
          displayFiles.map((file, fIdx) => {
            const sq = `${file}${rank}` as Square;
            const pieceObj = chess.get(sq);
            const pieceCode = pieceObj
              ? `${pieceObj.color}${pieceObj.type.toUpperCase()}`
              : null;
            const isLight = (FILES.indexOf(file) + RANKS.indexOf(rank)) % 2 === 0;
            const isLast =
              lastMove && (lastMove.from === sq || lastMove.to === sq);
            const isSelected = selectedSq === sq;
            const targetInfo = legalTargets.get(sq);
            const isDraggingOrigin = dragState?.from === sq && dragState.moved;
            const isKingCheck = kingInCheckSquare === sq;
            const isUserMarked = userHighlights.has(sq);

            let bgColor = isLight ? colors.light : colors.dark;
            if (isLast) {
              bgColor = isLight ? colors.lastLight : colors.lastDark;
            }

            const classTint =
              classification && classificationSquare === sq
                ? CLASSIFICATION_META[classification].color
                : null;

            return (
              <div
                key={sq}
                className={`board-square${isSelected ? ' is-selected' : ''}${
                  isKingCheck ? ' is-check' : ''
                }`}
                style={{ backgroundColor: bgColor }}
                data-square={sq}
                onPointerDown={(e) => handleSquarePointerDown(e, sq, pieceCode)}
              >
                {classTint && (
                  <div
                    className="square-classification-tint"
                    style={{ backgroundColor: classTint }}
                  />
                )}
                {isUserMarked && <div className="square-user-mark" />}

                {/* Coordinates on left & bottom edges */}
                {fIdx === 0 && (
                  <span
                    className="coord-rank"
                    style={{ color: isLight ? colors.dark : colors.light }}
                  >
                    {rank}
                  </span>
                )}
                {rIdx === 7 && (
                  <span
                    className="coord-file"
                    style={{ color: isLight ? colors.dark : colors.light }}
                  >
                    {file}
                  </span>
                )}

                {/* Legal target indicators */}
                {targetInfo && !targetInfo.isCapture && (
                  <span className="legal-dot" />
                )}
                {targetInfo && targetInfo.isCapture && (
                  <span className="legal-capture-ring" />
                )}

                {/* Chess Piece */}
                {pieceCode && !isDraggingOrigin && (
                  <ChessPieceSvg piece={pieceCode} className="board-piece" />
                )}

                {/* Destination Classification Badge (Chess.com style) */}
                {classification && classificationSquare === sq && (
                  <div className="board-move-badge">
                    <ClassificationBadge classification={classification} size={24} />
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* SVG Move Arrows Layer */}
      {allArrows.length > 0 && (
        <svg
          className="board-arrows-svg"
          viewBox="0 0 800 800"
          aria-hidden="true"
        >
          {allArrows.map((arrow, idx) => {
            const p1 = squareToCoords(arrow.from, flipped);
            const p2 = squareToCoords(arrow.to, flipped);
            const dx = p2.x - p1.x;
            const dy = p2.y - p1.y;
            const len = Math.hypot(dx, dy);
            if (len < 1) return null;

            const ux = dx / len;
            const uy = dy / len;
            const headLen = 30;
            const headWidth = 22;
            const shaftWidth = 13;

            const startX = p1.x + ux * 18;
            const startY = p1.y + uy * 18;
            const tipX = p2.x - ux * 10;
            const tipY = p2.y - uy * 10;
            const baseX = tipX - ux * headLen;
            const baseY = tipY - uy * headLen;

            const px = -uy;
            const py = ux;

            const points = [
              `${startX + px * (shaftWidth / 2)},${startY + py * (shaftWidth / 2)}`,
              `${baseX + px * (shaftWidth / 2)},${baseY + py * (shaftWidth / 2)}`,
              `${baseX + px * headWidth},${baseY + py * headWidth}`,
              `${tipX},${tipY}`,
              `${baseX - px * headWidth},${baseY - py * headWidth}`,
              `${baseX - px * (shaftWidth / 2)},${baseY - py * (shaftWidth / 2)}`,
              `${startX - px * (shaftWidth / 2)},${startY - py * (shaftWidth / 2)}`,
            ].join(' ');

            return (
              <polygon
                key={`${arrow.from}-${arrow.to}-${idx}`}
                points={points}
                fill={arrow.color}
                opacity={arrow.opacity ?? 0.82}
              />
            );
          })}
        </svg>
      )}

      {/* Floating dragged piece */}
      {dragState && dragState.moved && (
        <div
          className="board-drag-ghost"
          style={{
            transform: `translate(${dragState.x}px, ${dragState.y}px) translate(-50%, -50%)`,
          }}
        >
          <ChessPieceSvg piece={dragState.piece} className="board-piece" />
        </div>
      )}

      {/* Promotion Picker Modal */}
      {pendingPromotion && (
        <div
          className="promotion-overlay"
          onClick={() => setPendingPromotion(null)}
        >
          <div
            className="promotion-picker"
            onClick={(e) => e.stopPropagation()}
          >
            {(['q', 'r', 'b', 'n'] as const).map((promo) => (
              <button
                key={promo}
                type="button"
                className="promotion-choice"
                onClick={() => {
                  onUserMove?.(
                    pendingPromotion.from,
                    pendingPromotion.to,
                    promo
                  );
                  setPendingPromotion(null);
                }}
                aria-label={`Promote to ${promo.toUpperCase()}`}
              >
                <ChessPieceSvg
                  piece={`${pendingPromotion.color}${promo.toUpperCase()}`}
                  className="board-piece"
                />
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
