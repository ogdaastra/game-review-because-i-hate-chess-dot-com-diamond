import React from 'react';
import { CLASSIFICATION_META } from '../engine/accuracy';
import type { MoveClassification } from '../types/chess';

interface ClassificationBadgeProps {
  classification: MoveClassification;
  size?: number;
  className?: string;
}

/**
 * Chess.com-inspired circular move classification badge rendered cleanly in SVG
 * for board square overlays, move list cells, coach cards, and summary rows.
 */
export const ClassificationBadge: React.FC<ClassificationBadgeProps> = ({
  classification,
  size = 20,
  className,
}) => {
  const meta = CLASSIFICATION_META[classification];
  const color = meta.color;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 28 28"
      className={className}
      aria-label={meta.label}
      role="img"
    >
      <circle cx="14" cy="14" r="13" fill={color} />
      <circle
        cx="14"
        cy="14"
        r="12.2"
        fill="none"
        stroke="rgba(255,255,255,0.28)"
        strokeWidth="1.2"
      />
      {classification === 'brilliant' && (
        <text
          x="14"
          y="19.5"
          textAnchor="middle"
          fill="#ffffff"
          fontFamily="Inter, system-ui, sans-serif"
          fontWeight="800"
          fontSize="15.5"
          letterSpacing="-1"
        >
          !!
        </text>
      )}
      {classification === 'great' && (
        <text
          x="14"
          y="20"
          textAnchor="middle"
          fill="#ffffff"
          fontFamily="Inter, system-ui, sans-serif"
          fontWeight="800"
          fontSize="17"
        >
          !
        </text>
      )}
      {classification === 'best' && (
        <path
          d="M14 6.2l2.2 4.5 5 .7-3.6 3.5.85 5L14 17.5 9.55 19.9l.85-5-3.6-3.5 5-.7L14 6.2z"
          fill="#ffffff"
        />
      )}
      {(classification === 'excellent' || classification === 'good') && (
        <path
          d="M8.5 14.4l3.7 3.7 7.4-7.8"
          fill="none"
          stroke="#ffffff"
          strokeWidth={classification === 'excellent' ? '2.8' : '2.3'}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )}
      {classification === 'book' && (
        <g fill="none" stroke="#ffffff" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <path d="M7.5 9.5c2.2 0 4.5.7 6.5 2 2-1.3 4.3-2 6.5-2v9.5c-2.2 0-4.5.6-6.5 1.8-2-1.2-4.3-1.8-6.5-1.8V9.5z" />
          <path d="M14 11.5v9.3" />
        </g>
      )}
      {classification === 'forced' && (
        <path
          d="M8.5 14h10.5m-4-4l4.5 4-4.5 4"
          fill="none"
          stroke="#ffffff"
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )}
      {classification === 'inaccuracy' && (
        <text
          x="14"
          y="19.3"
          textAnchor="middle"
          fill="#1e1d1b"
          fontFamily="Inter, system-ui, sans-serif"
          fontWeight="800"
          fontSize="14.2"
          letterSpacing="-0.8"
        >
          ?!
        </text>
      )}
      {classification === 'mistake' && (
        <text
          x="14"
          y="20"
          textAnchor="middle"
          fill="#ffffff"
          fontFamily="Inter, system-ui, sans-serif"
          fontWeight="800"
          fontSize="17"
        >
          ?
        </text>
      )}
      {classification === 'miss' && (
        <path
          d="M9.5 9.5l9 9m0-9l-9 9"
          fill="none"
          stroke="#ffffff"
          strokeWidth="2.8"
          strokeLinecap="round"
        />
      )}
      {classification === 'blunder' && (
        <text
          x="14"
          y="19.5"
          textAnchor="middle"
          fill="#ffffff"
          fontFamily="Inter, system-ui, sans-serif"
          fontWeight="800"
          fontSize="14.5"
          letterSpacing="-1"
        >
          ??
        </text>
      )}
    </svg>
  );
};
