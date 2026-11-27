import { Chess } from 'chess.js';
import type {
  ClassificationThresholds,
  GameReview,
  MoveClassification,
  ParsedGame,
  PlayerReviewSummary,
  PositionEval,
  ReviewedMove,
  ReviewProgress,
  ReviewSettings,
} from '../types/chess';
import {
  CLASSIFICATION_META,
  computeAverageCpLoss,
  computePhaseMetrics,
  computePlayerAccuracy,
  createEmptyCounts,
  estimateGameRating,
} from './accuracy';
import { classifyMove } from './classifier';
import { generateCoachCommentary } from './coach';
import { fetchLichessCloudEval, isLichessCloudRateLimited } from './lichessApi';
import { loadOpeningBook, matchGameOpenings } from './openings';
import { pvUciToSan, uciToSan } from './pgnParser';
import { StockfishPool } from './stockfishWorker';

function buildPlayerSummary(
  name: string,
  eloStr: string | undefined,
  moves: ReviewedMove[],
  color: 'w' | 'b'
): PlayerReviewSummary {
  const counts = createEmptyCounts();
  const playerMoves = moves.filter((m) => m.color === color);
  for (const m of playerMoves) {
    counts[m.classification]++;
  }

  const accuracy = computePlayerAccuracy(moves, color);
  const parsedElo = eloStr ? Number(eloStr) : undefined;
  const validElo =
    parsedElo && Number.isFinite(parsedElo) && parsedElo > 0
      ? parsedElo
      : undefined;

  return {
    name,
    elo: validElo,
    accuracy,
    estimatedRating: estimateGameRating(accuracy, validElo, playerMoves.length),
    counts,
    phases: computePhaseMetrics(moves, color),
    avgCpLoss: computeAverageCpLoss(moves, color),
  };
}

function hydrateLineSans(fen: string, evalData: PositionEval): PositionEval {
  return {
    ...evalData,
    lines: evalData.lines.map((line) => ({
      ...line,
      pvSan: pvUciToSan(fen, line.pv, 8),
    })),
  };
}

/**
 * Full Chess.com-style Game Review pipeline:
 * 1. Matches moves against the 3,865-line offline ECO opening book.
 * 2. Optionally checks Lichess Cloud Eval for early positions (plies 0..16) with graceful fallback.
 * 3. Evaluates every unique non-terminal FEN in parallel using Stockfish 19 Lite WASM (MultiPV=3).
 * 4. Classifies every move into Brilliant, Great, Best, Excellent, Good, Book, Forced, Inaccuracy, Mistake, Miss, Blunder.
 * 5. Generates Coach commentary, Volatility-Harmonic Accuracy%, Estimated Game Rating, and Phase Grades.
 */
export async function runGameReview(
  game: ParsedGame,
  pool: StockfishPool,
  settings: ReviewSettings,
  onProgress: (progress: ReviewProgress) => void,
  signal?: AbortSignal
): Promise<GameReview> {
  const startedAt = performance.now();

  onProgress({
    completed: 0,
    total: Math.max(1, game.moves.length + 1),
    phase: 'loading-book',
    cloudHits: 0,
    stockfishHits: 0,
  });

  const book = await loadOpeningBook();
  const sans = game.moves.map((m) => m.san);
  const { opening, bookPlies, plyOpening } = matchGameOpenings(sans, book);

  // Collect all unique positions to evaluate: initialFen + each move.fenAfter
  const positionEvalMap = new Map<string, PositionEval>();
  const fensToAnalyze: string[] = [];
  const seenFens = new Set<string>();

  const registerFen = (fen: string, isTerminal: boolean, moveColor?: 'w' | 'b', isCheckmate?: boolean) => {
    if (seenFens.has(fen)) return;
    seenFens.add(fen);

    if (isTerminal) {
      positionEvalMap.set(fen, {
        fen,
        depth: settings.depth,
        lines: [
          {
            multipv: 1,
            depth: settings.depth,
            score: isCheckmate
              ? { cp: null, mate: moveColor === 'w' ? 0 : 0 }
              : { cp: 0, mate: null },
            pv: [],
          },
        ],
        bestMoveUci: null,
        source: 'terminal',
      });
      return;
    }

    // Also verify not stalemate/checkmate on initialFen
    const board = new Chess(fen);
    if (board.isGameOver()) {
      const mate = board.isCheckmate()
        ? board.turn() === 'w'
          ? -0
          : 0
        : null;
      positionEvalMap.set(fen, {
        fen,
        depth: settings.depth,
        lines: [
          {
            multipv: 1,
            depth: settings.depth,
            score: { cp: mate === null ? 0 : null, mate },
            pv: [],
          },
        ],
        bestMoveUci: null,
        source: 'terminal',
      });
      return;
    }

    fensToAnalyze.push(fen);
  };

  registerFen(game.initialFen, false);
  for (const m of game.moves) {
    registerFen(m.fenAfter, m.isCheckmate || m.isDraw, m.color, m.isCheckmate);
  }

  const totalPositions = fensToAnalyze.length;
  let completed = 0;
  let cloudHits = 0;
  let stockfishHits = 0;

  onProgress({
    completed: 0,
    total: Math.max(1, totalPositions),
    phase: 'analyzing',
    cloudHits: 0,
    stockfishHits: 0,
  });

  // Step 2: Optional Lichess Cloud Eval probe for early positions (plies 0..14)
  // Kept strictly sequential & limited to avoid hitting Lichess rate limits.
  const remainingFens: string[] = [];
  const maxCloudProbeCount = settings.lichessToken.trim() ? 24 : 12;

  for (let i = 0; i < fensToAnalyze.length; i++) {
    const fen = fensToAnalyze[i];
    if (
      settings.useLichessCloud &&
      i < maxCloudProbeCount &&
      !isLichessCloudRateLimited()
    ) {
      if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
      const cloudRes = await fetchLichessCloudEval(
        fen,
        3,
        settings.lichessToken,
        signal
      );
      if (cloudRes && cloudRes.depth >= settings.depth) {
        positionEvalMap.set(fen, hydrateLineSans(fen, cloudRes));
        cloudHits++;
        completed++;
        onProgress({
          completed,
          total: Math.max(1, totalPositions),
          phase: 'analyzing',
          cloudHits,
          stockfishHits,
        });
        continue;
      }
    }
    remainingFens.push(fen);
  }

  // Step 3: Local Stockfish 19 Lite WASM parallel evaluation (MultiPV = 2 for Great/Brilliant gap + fast speed)
  if (remainingFens.length > 0) {
    await pool.evaluateBatch(
      remainingFens,
      settings.depth,
      2,
      settings.workers,
      (fen, res) => {
        positionEvalMap.set(fen, hydrateLineSans(fen, res));
        stockfishHits++;
        completed++;
        onProgress({
          completed,
          total: Math.max(1, totalPositions),
          phase: 'analyzing',
          cloudHits,
          stockfishHits,
        });
      },
      signal
    );
  }

  onProgress({
    completed: totalPositions,
    total: Math.max(1, totalPositions),
    phase: 'classifying',
    cloudHits,
    stockfishHits,
  });

  // Step 4: Classify all moves sequentially with full context
  const reviewedMoves: ReviewedMove[] = [];
  let prevContext:
    | { to: string; epLoss: number; classification: MoveClassification }
    | undefined;

  for (const move of game.moves) {
    const beforeEval = positionEvalMap.get(move.fenBefore);
    const afterEval = positionEvalMap.get(move.fenAfter);
    const linesBefore = beforeEval?.lines ?? [];
    const linesAfter = afterEval?.lines ?? [];
    const bestMoveUci = beforeEval?.bestMoveUci ?? linesBefore[0]?.pv[0] ?? null;
    const bestMoveSan = bestMoveUci ? uciToSan(move.fenBefore, bestMoveUci) : null;
    const isBook = bookPlies.has(move.ply);
    const openingInfo = plyOpening.get(move.ply);

    const classified = classifyMove({
      move,
      linesBefore,
      linesAfter,
      bestMoveUci,
      isBook,
      prevMove: prevContext,
      thresholds: settings.thresholds,
    });

    const commentary = generateCoachCommentary({
      move,
      classification: classified.classification,
      evalBefore: classified.evalBefore,
      evalAfter: classified.evalAfter,
      epLoss: classified.epLoss,
      bestMoveSan,
      linesBefore,
      linesAfter,
      openingName: openingInfo?.name ?? opening?.name,
      sacrifice: classified.sacrifice,
    });

    reviewedMoves.push({
      ...move,
      classification: classified.classification,
      evalBefore: classified.evalBefore,
      evalAfter: classified.evalAfter,
      linesBefore,
      linesAfter,
      bestMoveUci,
      bestMoveSan,
      epBefore: classified.epBefore,
      epAfter: classified.epAfter,
      epLoss: classified.epLoss,
      accuracy: classified.accuracy,
      openingName: openingInfo?.name,
      openingEco: openingInfo?.eco,
      evalSource: afterEval?.source ?? beforeEval?.source ?? 'stockfish',
      depth: afterEval?.depth ?? beforeEval?.depth ?? settings.depth,
      coachSummary: commentary.summary,
      coachDetail: commentary.detail,
      sacrificeNote: classified.sacrifice?.note,
    });

    prevContext = {
      to: move.to,
      epLoss: classified.epLoss,
      classification: classified.classification,
    };
  }

  const finalOpening =
    opening ??
    (game.headers.Opening
      ? { eco: game.headers.ECO || '', name: game.headers.Opening }
      : null);

  const review: GameReview = {
    id: `review-${Date.now()}`,
    headers: game.headers,
    initialFen: game.initialFen,
    rawPgn: game.rawPgn,
    opening: finalOpening,
    moves: reviewedMoves,
    white: buildPlayerSummary(
      game.headers.White,
      game.headers.WhiteElo,
      reviewedMoves,
      'w'
    ),
    black: buildPlayerSummary(
      game.headers.Black,
      game.headers.BlackElo,
      reviewedMoves,
      'b'
    ),
    analyzedAt: Date.now(),
    depth: settings.depth,
    cloudHits,
    stockfishHits,
    durationMs: Math.round(performance.now() - startedAt),
  };

  onProgress({
    completed: Math.max(1, totalPositions),
    total: Math.max(1, totalPositions),
    phase: 'done',
    cloudHits,
    stockfishHits,
  });

  return review;
}

/**
 * Re-classifies an already-analyzed GameReview instantaneously when the user
 * edits Expected Points thresholds or switches classification presets.
 */
export function reclassifyGameReview(
  review: GameReview,
  thresholds: ClassificationThresholds
): GameReview {
  let prevContext:
    | { to: string; epLoss: number; classification: MoveClassification }
    | undefined;

  const updatedMoves: ReviewedMove[] = review.moves.map((m) => {
    const isBook = m.classification === 'book' || Boolean(m.openingName && m.ply <= 20 && m.epLoss <= 0.05);
    const classified = classifyMove({
      move: m,
      linesBefore: m.linesBefore,
      linesAfter: m.linesAfter,
      bestMoveUci: m.bestMoveUci,
      isBook: m.openingName !== undefined && m.ply <= 20 && isBook,
      prevMove: prevContext,
      thresholds,
    });

    const commentary = generateCoachCommentary({
      move: m,
      classification: classified.classification,
      evalBefore: classified.evalBefore,
      evalAfter: classified.evalAfter,
      epLoss: classified.epLoss,
      bestMoveSan: m.bestMoveSan,
      linesBefore: m.linesBefore,
      linesAfter: m.linesAfter,
      openingName: m.openingName ?? review.opening?.name,
      sacrifice: classified.sacrifice,
    });

    prevContext = {
      to: m.to,
      epLoss: classified.epLoss,
      classification: classified.classification,
    };

    return {
      ...m,
      classification: classified.classification,
      epBefore: classified.epBefore,
      epAfter: classified.epAfter,
      epLoss: classified.epLoss,
      accuracy: classified.accuracy,
      coachSummary: commentary.summary,
      coachDetail: commentary.detail,
      sacrificeNote: classified.sacrifice?.note,
    };
  });

  return {
    ...review,
    moves: updatedMoves,
    white: buildPlayerSummary(
      review.headers.White,
      review.headers.WhiteElo,
      updatedMoves,
      'w'
    ),
    black: buildPlayerSummary(
      review.headers.Black,
      review.headers.BlackElo,
      updatedMoves,
      'b'
    ),
  };
}

/**
 * Exports a fully annotated PGN containing NAG symbols ($3 !!, $1 !, $6 ?!, $2 ?, $4 ??),
 * Stockfish [%eval ...] tags, and concise coach notes.
 */
export function exportAnnotatedPgn(review: GameReview): string {
  const headerLines: string[] = [
    `[Event "${review.headers.Event || 'OpenReview Game Analysis'}"]`,
    `[Site "${review.headers.Site || 'OpenReview (Stockfish 19)'}"]`,
    `[Date "${review.headers.Date || new Date().toISOString().slice(0, 10).replace(/-/g, '.')}"]`,
    `[White "${review.headers.White}"]`,
    `[Black "${review.headers.Black}"]`,
    `[Result "${review.headers.Result}"]`,
  ];
  if (review.headers.WhiteElo) {
    headerLines.push(`[WhiteElo "${review.headers.WhiteElo}"]`);
  }
  if (review.headers.BlackElo) {
    headerLines.push(`[BlackElo "${review.headers.BlackElo}"]`);
  }
  if (review.opening?.eco) {
    headerLines.push(`[ECO "${review.opening.eco}"]`);
  }
  if (review.opening?.name) {
    headerLines.push(`[Opening "${review.opening.name}"]`);
  }
  headerLines.push(`[Annotator "OpenReview Stockfish 19 (Depth ${review.depth})"]`);

  const moveTokens: string[] = [];
  for (const m of review.moves) {
    const prefix = m.color === 'w' ? `${m.moveNumber}. ` : '';
    const meta = CLASSIFICATION_META[m.classification];
    const nag = meta.nag ? ` ${meta.nag}` : '';
    const evalTag =
      m.evalAfter.mate !== null
        ? `#${m.evalAfter.mate}`
        : ((m.evalAfter.cp ?? 0) / 100).toFixed(2);
    const note =
      m.classification === 'brilliant' ||
      m.classification === 'great' ||
      m.classification === 'miss' ||
      m.classification === 'mistake' ||
      m.classification === 'blunder'
        ? ` ${meta.label}. ${m.bestMoveSan && m.bestMoveSan !== m.san ? `Best: ${m.bestMoveSan}.` : ''}`
        : '';
    moveTokens.push(`${prefix}${m.san}${nag} {[%eval ${evalTag}]${note}}`);
  }

  return `${headerLines.join('\n')}\n\n${moveTokens.join(' ')} ${review.headers.Result}`;
}
