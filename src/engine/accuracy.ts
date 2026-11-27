import type {
  ClassificationCounts,
  ClassificationThresholds,
  Color,
  MoveClassification,
  PhaseGrade,
  PhaseMetrics,
  ReviewedMove,
  Score,
} from '../types/chess';

export const PRESET_THRESHOLDS: Record<
  Exclude<ClassificationThresholds['preset'], 'custom'>,
  ClassificationThresholds
> = {
  'chesscom-standard': {
    preset: 'chesscom-standard',
    winCurveSlope: 0.00368208,
    bestMaxLoss: 0.005,
    excellentMaxLoss: 0.02,
    goodMaxLoss: 0.05,
    inaccuracyMaxLoss: 0.1,
    mistakeMaxLoss: 0.2,
    greatOnlyMoveGap: 0.14,
    missMinEpBefore: 0.72,
    missMinEpLoss: 0.12,
    brilliantMaxLoss: 0.03,
    brilliantMinEpAfter: 0.41,
    brilliantMaxSecondBestEp: 0.9,
  },
  'strict-master': {
    preset: 'strict-master',
    winCurveSlope: 0.0044,
    bestMaxLoss: 0.004,
    excellentMaxLoss: 0.015,
    goodMaxLoss: 0.04,
    inaccuracyMaxLoss: 0.08,
    mistakeMaxLoss: 0.16,
    greatOnlyMoveGap: 0.17,
    missMinEpBefore: 0.74,
    missMinEpLoss: 0.11,
    brilliantMaxLoss: 0.012,
    brilliantMinEpAfter: 0.48,
    brilliantMaxSecondBestEp: 0.8,
  },
  'forgiving-club': {
    preset: 'forgiving-club',
    winCurveSlope: 0.0031,
    bestMaxLoss: 0.008,
    excellentMaxLoss: 0.025,
    goodMaxLoss: 0.06,
    inaccuracyMaxLoss: 0.12,
    mistakeMaxLoss: 0.22,
    greatOnlyMoveGap: 0.12,
    missMinEpBefore: 0.7,
    missMinEpLoss: 0.14,
    brilliantMaxLoss: 0.025,
    brilliantMinEpAfter: 0.42,
    brilliantMaxSecondBestEp: 0.88,
  },
};

export const DEFAULT_THRESHOLDS: ClassificationThresholds =
  PRESET_THRESHOLDS['chesscom-standard'];

/**
 * Converts a Stockfish Score (always from White's POV) into White's Expected Points in [0.00, 1.00].
 * Uses the empirical logistic curve: EP = 1 / (1 + exp(-k * cp))
 * where k = 0.00368208 matches Lichess's Win% = 50 + 50 * (2 / (1 + exp(-k * cp)) - 1).
 */
export function scoreToWhiteExpectedPoints(
  score: Score,
  slope: number = DEFAULT_THRESHOLDS.winCurveSlope
): number {
  if (score.mate !== null) {
    if (score.mate > 0) return 1.0;
    if (score.mate < 0) return 0.0;
    return 0.5;
  }
  const cp = score.cp ?? 0;
  const clampedCp = Math.max(-2500, Math.min(2500, cp));
  return 1 / (1 + Math.exp(-slope * clampedCp));
}

/**
 * Converts a Stockfish Score (from White's POV) into Expected Points [0.00, 1.00]
 * from the perspective of `color`.
 */
export function scoreToExpectedPoints(
  score: Score,
  color: Color,
  slope: number = DEFAULT_THRESHOLDS.winCurveSlope
): number {
  const whiteEp = scoreToWhiteExpectedPoints(score, slope);
  return color === 'w' ? whiteEp : 1 - whiteEp;
}

/**
 * Converts Score to signed centipawns from White's POV for graph/CPL metrics.
 */
export function scoreToEffectiveCp(score: Score): number {
  if (score.mate !== null) {
    if (score.mate > 0) return Math.max(1200, 3000 - score.mate * 40);
    if (score.mate < 0) return Math.min(-1200, -3000 - score.mate * 40);
    return 0;
  }
  return score.cp ?? 0;
}

/**
 * Formats a White-POV Score into compact display text (e.g. "+1.4", "-0.3", "M3", "-M2").
 */
export function formatScore(score: Score, decimals: number = 1): string {
  if (score.mate !== null) {
    if (score.mate === 0) return '#';
    return score.mate > 0 ? `M${score.mate}` : `-M${Math.abs(score.mate)}`;
  }
  const cp = score.cp ?? 0;
  const pawns = cp / 100;
  if (Math.abs(pawns) < 0.05) return '0.0';
  return `${pawns > 0 ? '+' : ''}${pawns.toFixed(decimals)}`;
}

/**
 * Computes single-move accuracy [0, 100] from expected points lost (0..1).
 * Uses Lichess's documented empirical exponential fit:
 *   Accuracy% = 103.1668 * exp(-0.04354 * winPercentLoss) - 3.1669
 */
export function computeMoveAccuracy(epLoss: number): number {
  const winDiff = Math.max(0, epLoss * 100);
  if (winDiff <= 0.001) return 100;
  const raw = 103.1668 * Math.exp(-0.04354 * winDiff) - 3.1669;
  return Math.max(0, Math.min(100, raw));
}

function standardDeviation(values: number[]): number {
  if (values.length <= 1) return 0;
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  const variance =
    values.reduce((acc, v) => acc + (v - mean) * (v - mean), 0) / values.length;
  return Math.sqrt(variance);
}

/**
 * Computes player game accuracy using Lichess's volatility-weighted mean + harmonic mean blend.
 * Prevents artificially inflated accuracy in completely one-sided positions while rewarding
 * precision during critical turning points.
 */
export function computePlayerAccuracy(
  allMoves: ReviewedMove[],
  color: Color
): number {
  const playerMoves = allMoves.filter((m) => m.color === color);
  if (playerMoves.length === 0) return 0;

  // Build White Win% series across the game to compute window volatility
  const winSeries: number[] = [];
  if (allMoves.length > 0) {
    winSeries.push(scoreToWhiteExpectedPoints(allMoves[0].evalBefore) * 100);
    for (const m of allMoves) {
      winSeries.push(scoreToWhiteExpectedPoints(m.evalAfter) * 100);
    }
  }

  const windowSize = Math.max(2, Math.min(8, Math.round(allMoves.length / 10)));

  let weightedSum = 0;
  let totalWeight = 0;
  let harmonicDenom = 0;

  for (const move of playerMoves) {
    const idx = move.ply; // index into winSeries
    const start = Math.max(0, idx - windowSize);
    const end = Math.min(winSeries.length, start + windowSize + 1);
    const slice = winSeries.slice(start, end);
    const volatility = Math.max(0.5, Math.min(12, standardDeviation(slice)));

    const acc = Math.max(1, move.accuracy);
    weightedSum += acc * volatility;
    totalWeight += volatility;
    harmonicDenom += 1 / acc;
  }

  const volatilityWeightedMean = totalWeight > 0 ? weightedSum / totalWeight : 0;
  const harmonicMean = playerMoves.length / harmonicDenom;
  const blended = (volatilityWeightedMean + harmonicMean) / 2;

  return Math.round(Math.max(0, Math.min(100, blended)) * 10) / 10;
}

/**
 * Estimates game performance rating (Chess.com-style "Game Rating") from player accuracy
 * and optional reported Elo header.
 */
export function estimateGameRating(
  accuracy: number,
  reportedElo?: number,
  moveCount: number = 25
): number {
  // Smooth monotonic curve mapping accuracy (0..100) to chess performance Elo (~300..2850)
  // 50% -> ~650, 65% -> ~1020, 75% -> ~1350, 82% -> ~1660, 88% -> ~1980, 93% -> ~2300, 97% -> ~2620
  const clamped = Math.max(20, Math.min(99.5, accuracy));
  let rawRating: number;
  if (clamped < 60) {
    rawRating = 250 + (clamped - 20) * 16;
  } else if (clamped < 80) {
    rawRating = 890 + (clamped - 60) * 34;
  } else if (clamped < 92) {
    rawRating = 1570 + (clamped - 80) * 58;
  } else {
    rawRating = 2266 + (clamped - 92) * 76;
  }

  // Short games (<12 moves) dampen extreme estimates slightly
  if (moveCount < 12) {
    const weight = Math.max(0.35, moveCount / 12);
    const anchor = reportedElo ?? 1400;
    rawRating = rawRating * weight + anchor * (1 - weight);
  } else if (reportedElo && reportedElo >= 300 && reportedElo <= 3200) {
    // Subtle anchoring toward player's rating bracket (just like Chess.com's Game Rating)
    rawRating = rawRating * 0.72 + reportedElo * 0.28;
  }

  // Round to nearest 50 like Chess.com's Game Rating display
  const rounded = Math.round(rawRating / 50) * 50;
  return Math.max(200, Math.min(3100, rounded));
}

export function accuracyToGrade(acc: number | null): PhaseGrade | null {
  if (acc === null) return null;
  if (acc >= 93) return 'S';
  if (acc >= 85) return 'A';
  if (acc >= 75) return 'B';
  if (acc >= 62) return 'C';
  if (acc >= 48) return 'D';
  return 'F';
}

/**
 * Counts non-king, non-pawn piece material on a FEN to distinguish middlegame vs endgame.
 */
function countMinorMajorMaterial(fen: string): number {
  const boardPart = fen.split(' ')[0];
  let total = 0;
  for (const ch of boardPart) {
    const lower = ch.toLowerCase();
    if (lower === 'q') total += 9;
    else if (lower === 'r') total += 5;
    else if (lower === 'b' || lower === 'n') total += 3;
  }
  return total;
}

export function computePhaseMetrics(
  allMoves: ReviewedMove[],
  color: Color
): PhaseMetrics {
  const openingMoves: ReviewedMove[] = [];
  const middlegameMoves: ReviewedMove[] = [];
  const endgameMoves: ReviewedMove[] = [];

  let inEndgame = false;
  for (const m of allMoves) {
    if (!inEndgame && countMinorMajorMaterial(m.fenBefore) <= 26) {
      inEndgame = true;
    }
    if (m.color !== color) continue;

    if (m.moveNumber <= 10 && !inEndgame) {
      openingMoves.push(m);
    } else if (inEndgame) {
      endgameMoves.push(m);
    } else {
      middlegameMoves.push(m);
    }
  }

  const avg = (list: ReviewedMove[]): number | null => {
    if (list.length === 0) return null;
    const sum = list.reduce((a, b) => a + b.accuracy, 0);
    return Math.round((sum / list.length) * 10) / 10;
  };

  const openAcc = avg(openingMoves);
  const midAcc = avg(middlegameMoves);
  const endAcc = avg(endgameMoves);

  return {
    opening: {
      accuracy: openAcc,
      grade: accuracyToGrade(openAcc),
      moveCount: openingMoves.length,
    },
    middlegame: {
      accuracy: midAcc,
      grade: accuracyToGrade(midAcc),
      moveCount: middlegameMoves.length,
    },
    endgame: {
      accuracy: endAcc,
      grade: accuracyToGrade(endAcc),
      moveCount: endgameMoves.length,
    },
  };
}

export function createEmptyCounts(): ClassificationCounts {
  return {
    brilliant: 0,
    great: 0,
    best: 0,
    excellent: 0,
    good: 0,
    book: 0,
    forced: 0,
    inaccuracy: 0,
    mistake: 0,
    miss: 0,
    blunder: 0,
  };
}

export function computeAverageCpLoss(
  allMoves: ReviewedMove[],
  color: Color
): number {
  const playerMoves = allMoves.filter((m) => m.color === color);
  if (playerMoves.length === 0) return 0;

  let totalLoss = 0;
  for (const m of playerMoves) {
    const beforeCp = scoreToEffectiveCp(m.evalBefore);
    const afterCp = scoreToEffectiveCp(m.evalAfter);
    const signedBefore = color === 'w' ? beforeCp : -beforeCp;
    const signedAfter = color === 'w' ? afterCp : -afterCp;
    // Cap per-move CPL at 1000 so a single mate blunder doesn't blow up ACPL
    const loss = Math.max(0, Math.min(1000, signedBefore - signedAfter));
    totalLoss += loss;
  }
  return Math.round(totalLoss / playerMoves.length);
}

export const CLASSIFICATION_META: Record<
  MoveClassification,
  {
    label: string;
    symbol: string;
    nag: string;
    color: string;
    bgTint: string;
    description: string;
    order: number;
  }
> = {
  brilliant: {
    label: 'Brilliant',
    symbol: '!!',
    nag: '$3',
    color: '#26c2a3',
    bgTint: 'rgba(38, 194, 163, 0.16)',
    description: 'A sound piece sacrifice that is best or near-best and turns the tide.',
    order: 0,
  },
  great: {
    label: 'Great',
    symbol: '!',
    nag: '$1',
    color: '#5c8bb0',
    bgTint: 'rgba(92, 139, 176, 0.16)',
    description: 'A critical find — the only good move in a sharp or decisive position.',
    order: 1,
  },
  best: {
    label: 'Best',
    symbol: '★',
    nag: '',
    color: '#81b64c',
    bgTint: 'rgba(129, 182, 76, 0.16)',
    description: 'The strongest move found by Stockfish.',
    order: 2,
  },
  excellent: {
    label: 'Excellent',
    symbol: '✓',
    nag: '',
    color: '#95bb4a',
    bgTint: 'rgba(149, 187, 74, 0.14)',
    description: 'Nearly identical to the top engine move (≤ 0.02 expected points lost).',
    order: 3,
  },
  good: {
    label: 'Good',
    symbol: '✓',
    nag: '',
    color: '#96af8b',
    bgTint: 'rgba(150, 175, 139, 0.13)',
    description: 'Solid move that keeps your position healthy (0.02–0.05 EP lost).',
    order: 4,
  },
  book: {
    label: 'Book',
    symbol: 'B',
    nag: '',
    color: '#c49b66',
    bgTint: 'rgba(196, 155, 102, 0.15)',
    description: 'Established opening theory from the ECO database.',
    order: 5,
  },
  forced: {
    label: 'Forced',
    symbol: '→',
    nag: '$7',
    color: '#8b9991',
    bgTint: 'rgba(139, 153, 145, 0.14)',
    description: 'The only legal move available in the position.',
    order: 6,
  },
  inaccuracy: {
    label: 'Inaccuracy',
    symbol: '?!',
    nag: '$6',
    color: '#f7c631',
    bgTint: 'rgba(247, 198, 49, 0.15)',
    description: 'A slightly imprecise move that concedes some advantage (0.05–0.10 EP lost).',
    order: 7,
  },
  mistake: {
    label: 'Mistake',
    symbol: '?',
    nag: '$2',
    color: '#e6912c',
    bgTint: 'rgba(230, 145, 44, 0.16)',
    description: 'A clear error that worsens your position (0.10–0.20 EP lost).',
    order: 8,
  },
  miss: {
    label: 'Miss',
    symbol: '✕',
    nag: '$2',
    color: '#ff7769',
    bgTint: 'rgba(255, 119, 105, 0.16)',
    description: 'Missed a winning tactic or checkmate opportunity.',
    order: 9,
  },
  blunder: {
    label: 'Blunder',
    symbol: '??',
    nag: '$4',
    color: '#ca3431',
    bgTint: 'rgba(202, 52, 49, 0.18)',
    description: 'A severe error that drops > 0.20 expected points or allows forced mate.',
    order: 10,
  },
};
