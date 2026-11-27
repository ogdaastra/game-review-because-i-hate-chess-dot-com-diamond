import type { Color, GameReview, ReviewedMove } from '../types/chess';

export function getDrillMistakes(
  review: GameReview,
  sideFilter: 'both' | Color
): ReviewedMove[] {
  return review.moves.filter((m) => {
    if (sideFilter !== 'both' && m.color !== sideFilter) return false;
    return (
      m.classification === 'blunder' ||
      m.classification === 'miss' ||
      m.classification === 'mistake' ||
      m.classification === 'inaccuracy'
    );
  });
}
