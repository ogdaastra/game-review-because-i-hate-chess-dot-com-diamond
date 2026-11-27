import { Chess, type Square } from 'chess.js';
import type {
  ClassificationThresholds,
  Color,
  EngineLine,
  MoveClassification,
  ParsedMove,
  Score,
} from '../types/chess';
import {
  DEFAULT_THRESHOLDS,
  computeMoveAccuracy,
  scoreToExpectedPoints,
} from './accuracy';

const PIECE_VALUES: Record<string, number> = {
  p: 1,
  n: 3,
  b: 3,
  r: 5,
  q: 9,
  k: 100,
};

function pieceValue(piece?: string): number {
  if (!piece) return 0;
  return PIECE_VALUES[piece.toLowerCase()] ?? 0;
}

function oppositeColor(color: Color): Color {
  return color === 'w' ? 'b' : 'w';
}

function isWinningMateFor(score: Score, color: Color): boolean {
  if (score.mate === null) return false;
  return color === 'w' ? score.mate > 0 : score.mate < 0;
}

function isLosingMateFor(score: Score, color: Color): boolean {
  if (score.mate === null) return false;
  return color === 'w' ? score.mate < 0 : score.mate > 0;
}

/**
 * Static Exchange Evaluation (SEE) on `targetSquare` starting from `fenAfter`
 * where it is the opponent's turn to capture first.
 * Returns the net material score for `moverColor` (negative means mover loses material on `targetSquare`).
 */
export function staticExchangeOnSquare(
  fenAfter: string,
  targetSquare: Square,
  moverColor: Color,
  initialCapturedValue: number
): { netForMover: number; opponentCanCapture: boolean; lowestCapturer?: string } {
  const board = new Chess(fenAfter);
  const targetPiece = board.get(targetSquare);
  if (!targetPiece || targetPiece.color !== moverColor) {
    return { netForMover: initialCapturedValue, opponentCanCapture: false };
  }

  // Gather legal opponent captures on targetSquare
  const oppCaptures = board
    .moves({ verbose: true })
    .filter((m) => m.to === targetSquare && m.captured);

  if (oppCaptures.length === 0) {
    return { netForMover: initialCapturedValue, opponentCanCapture: false };
  }

  // Sort captures by lowest-value attacker first
  oppCaptures.sort((a, b) => pieceValue(a.piece) - pieceValue(b.piece));
  const lowestCapturer = oppCaptures[0].piece;

  // Simulate greedy min-value recapture sequence on targetSquare
  const sim = new Chess(fenAfter);
  const gains: number[] = [];
  let currentPieceOnSquareVal = pieceValue(targetPiece.type);
  let sideToMove: Color = oppositeColor(moverColor);

  for (let ply = 0; ply < 12; ply++) {
    const legalCaps = sim
      .moves({ verbose: true })
      .filter((m) => m.to === targetSquare && m.captured);
    if (legalCaps.length === 0) break;

    legalCaps.sort((a, b) => pieceValue(a.piece) - pieceValue(b.piece));
    const chosen = legalCaps[0];

    // Don't simulate King capturing into a defended square (chess.js already filters illegal king captures!)
    gains.push(currentPieceOnSquareVal);
    currentPieceOnSquareVal = chosen.promotion
      ? pieceValue(chosen.promotion)
      : pieceValue(chosen.piece);

    sim.move(chosen);
    sideToMove = oppositeColor(sideToMove);
  }

  if (gains.length === 0) {
    return { netForMover: initialCapturedValue, opponentCanCapture: false };
  }

  // Negamax backward pass for SEE (either side can stop recapturing at any step)
  const d = new Array<number>(gains.length);
  d[gains.length - 1] = gains[gains.length - 1];
  for (let i = gains.length - 2; i >= 0; i--) {
    d[i] = Math.max(0, gains[i] - d[i + 1]);
  }

  // d[0] is the material the opponent wins by initiating the capture on targetSquare
  const opponentGain = d[0];
  return {
    netForMover: initialCapturedValue - opponentGain,
    opponentCanCapture: true,
    lowestCapturer,
  };
}

export interface SacrificeAnalysis {
  isSacrifice: boolean;
  kind?: 'direct' | 'capture-sacrifice' | 'exchange' | 'indirect';
  sacrificedPiece?: string;
  square?: string;
  materialRisk: number;
  note?: string;
}

const PIECE_NAMES: Record<string, string> = {
  p: 'pawn',
  n: 'knight',
  b: 'bishop',
  r: 'rook',
  q: 'queen',
  k: 'king',
};

/**
 * Detects whether a move represents a genuine non-pawn piece sacrifice across the
 * 5 canonical Chess.com brilliant shapes:
 *  1. Direct hanging sacrifice (moving a piece onto a square where opponent wins >= 2 pts)
 *  2. Sacrifice by capture (capturing a lower-value piece on a defended square, net <= -2)
 *  3. Exchange sacrifice (Rook for Knight/Bishop, net = -2)
 *  4. Indirect / ignoring-a-threat sacrifice (leaving another non-pawn piece hanging while creating a bigger threat)
 */
export function detectPieceSacrifice(
  move: ParsedMove,
  linesAfter: EngineLine[]
): SacrificeAnalysis {
  const movedVal = pieceValue(move.piece);
  const capturedVal = pieceValue(move.captured);

  // Promotions (e.g. e8=Q) are almost never "sacrifices" unless a queen is sacrificed directly
  if (move.promotion) {
    return { isSacrifice: false, materialRisk: 0 };
  }

  // Immediate checkmate on this move isn't a sacrifice (opponent has no reply)
  if (move.isCheckmate) {
    return { isSacrifice: false, materialRisk: 0 };
  }

  // 1. Check the destination square (direct sacrifice / capture sacrifice / exchange sacrifice)
  if (movedVal >= 3) {
    const see = staticExchangeOnSquare(
      move.fenAfter,
      move.to as Square,
      move.color,
      capturedVal
    );

    if (see.opponentCanCapture && see.netForMover <= -2) {
      // Avoid calling equal-or-better trades a sacrifice
      if (capturedVal < movedVal) {
        let kind: SacrificeAnalysis['kind'] = 'direct';
        if (capturedVal > 0) {
          kind =
            movedVal === 5 && capturedVal === 3
              ? 'exchange'
              : 'capture-sacrifice';
        }
        const pieceLabel = PIECE_NAMES[move.piece] ?? 'piece';
        const note =
          kind === 'exchange'
            ? `Sacrifices the exchange (${pieceLabel} on ${move.to})`
            : kind === 'capture-sacrifice'
              ? `Sacrifices the ${pieceLabel} on ${move.to}`
              : `Offers the ${pieceLabel} on ${move.to}`;
        return {
          isSacrifice: true,
          kind,
          sacrificedPiece: move.piece,
          square: move.to,
          materialRisk: Math.abs(see.netForMover),
          note,
        };
      }
    }
  }

  // 2. Indirect / Ignoring-a-threat sacrifice:
  // Check if another friendly non-pawn piece (N, B, R, Q) is left hanging for >= 2 net material loss,
  // and we did NOT just capture an equally valuable or bigger piece ourselves (which would be a counter-trade).
  const beforeBoard = new Chess(move.fenBefore);
  const afterBoard = new Chess(move.fenAfter);
  const wasInCheck = beforeBoard.inCheck();

  // Avoid false positives when forced to move the king out of check
  if (!(wasInCheck && move.piece === 'k')) {
    const oppBestReply = linesAfter[0]?.pv[0];
    const squares = afterBoard.board();
    let bestIndirect: SacrificeAnalysis | null = null;

    for (let r = 0; r < 8; r++) {
      for (let f = 0; f < 8; f++) {
        const cell = squares[r][f];
        if (!cell || cell.color !== move.color) continue;
        if (cell.square === move.to) continue;
        const val = pieceValue(cell.type);
        if (val < 3 || cell.type === 'k') continue;

        // If we already captured something of nearly equal or greater value this turn,
        // leaving a piece hanging is usually just an ordinary trade (e.g. Qxd8 leaving our queen on d8)
        if (capturedVal >= val - 1) continue;

        const see = staticExchangeOnSquare(
          move.fenAfter,
          cell.square,
          move.color,
          capturedVal
        );

        if (see.opponentCanCapture && see.netForMover <= -2) {
          // Verify this piece is genuinely capturable and wasn't simply compensated by a trivial equal counter-capture:
          // Either the engine's best reply for the opponent actually takes on cell.square,
          // OR our move ignores an active threat / leaves the piece cleanly en prise (net <= -3).
          const oppBestTakesIt =
            oppBestReply !== undefined && oppBestReply.slice(2, 4) === cell.square;
          const wasAttackedBefore = beforeBoard.isAttacked(
            cell.square,
            oppositeColor(move.color)
          );

          if (oppBestTakesIt || (wasAttackedBefore && see.netForMover <= -3) || see.netForMover <= -3) {
            const risk = Math.abs(see.netForMover);
            if (!bestIndirect || risk > bestIndirect.materialRisk) {
              const pieceLabel = PIECE_NAMES[cell.type] ?? 'piece';
              bestIndirect = {
                isSacrifice: true,
                kind: 'indirect',
                sacrificedPiece: cell.type,
                square: cell.square,
                materialRisk: risk,
                note: `Leaves the ${pieceLabel} on ${cell.square} en prise to unleash a deeper threat`,
              };
            }
          }
        }
      }
    }

    if (bestIndirect) {
      return bestIndirect;
    }
  }

  return { isSacrifice: false, materialRisk: 0 };
}

export interface ClassifyMoveInput {
  move: ParsedMove;
  linesBefore: EngineLine[];
  linesAfter: EngineLine[];
  bestMoveUci: string | null;
  isBook: boolean;
  prevMove?: {
    to: string;
    epLoss: number;
    classification: MoveClassification;
  };
  thresholds?: ClassificationThresholds;
}

export interface ClassificationResult {
  classification: MoveClassification;
  evalBefore: Score;
  evalAfter: Score;
  epBefore: number;
  epAfter: number;
  epLoss: number;
  accuracy: number;
  sacrifice?: SacrificeAnalysis;
}

/**
 * Classifies a single chess move into one of Chess.com's 11 Game Review labels:
 * Book, Forced, Brilliant, Great, Best, Excellent, Good, Inaccuracy, Mistake, Miss, Blunder.
 */
export function classifyMove(input: ClassifyMoveInput): ClassificationResult {
  const {
    move,
    linesBefore,
    linesAfter,
    bestMoveUci,
    isBook,
    prevMove,
    thresholds = DEFAULT_THRESHOLDS,
  } = input;

  const evalBefore: Score = linesBefore[0]?.score ?? { cp: 0, mate: null };
  const evalAfter: Score = move.isCheckmate
    ? { cp: null, mate: move.color === 'w' ? 0 : 0 }
    : move.isDraw
      ? { cp: 0, mate: null }
      : linesAfter[0]?.score ?? evalBefore;

  // Special handling: if this move delivered checkmate, mover has EP = 1.0
  const epBefore = scoreToExpectedPoints(
    evalBefore,
    move.color,
    thresholds.winCurveSlope
  );
  const epAfter = move.isCheckmate
    ? 1.0
    : move.isDraw
      ? 0.5
      : scoreToExpectedPoints(evalAfter, move.color, thresholds.winCurveSlope);

  const isTopEngineMove = bestMoveUci !== null && move.uci === bestMoveUci;

  // When a move IS Stockfish's exact top recommendation (or delivers checkmate),
  // horizon differences between consecutive depth evaluations should never penalize it.
  const rawEpLoss = Math.max(0, epBefore - epAfter);
  const epLoss = isTopEngineMove || move.isCheckmate ? 0 : rawEpLoss;
  const accuracy = computeMoveAccuracy(epLoss);

  // 1. Opening Book move (never classify a massive blunder as book)
  if (isBook && epLoss <= thresholds.goodMaxLoss) {
    return {
      classification: 'book',
      evalBefore,
      evalAfter,
      epBefore,
      epAfter,
      epLoss,
      accuracy: Math.max(accuracy, 98),
    };
  }

  // 2. Forced move (only 1 legal move in the position)
  if (move.legalMoveCount <= 1) {
    return {
      classification: 'forced',
      evalBefore,
      evalAfter,
      epBefore,
      epAfter,
      epLoss: 0,
      accuracy: 100,
    };
  }

  // Compute 2nd-best move EP for Great & Brilliant checks
  const secondLine = linesBefore.length >= 2 ? linesBefore[1] : null;
  const epSecondBest = secondLine
    ? scoreToExpectedPoints(
        secondLine.score,
        move.color,
        thresholds.winCurveSlope
      )
    : null;
  const onlyMoveGap = epSecondBest !== null ? epBefore - epSecondBest : 0;

  // 3. Check for BRILLIANT (!!) — 4-gate piece sacrifice detector
  if (epLoss <= thresholds.brilliantMaxLoss && epAfter >= thresholds.brilliantMinEpAfter) {
    const sacrifice = detectPieceSacrifice(move, linesAfter);
    if (sacrifice.isSacrifice) {
      const forcesMate = isWinningMateFor(evalAfter, move.color);
      const secondForcesMate =
        secondLine !== null && isWinningMateFor(secondLine.score, move.color);

      // Gate 4: "Fight, not a victory lap" —
      // Must not already be completely won even without finding the sacrifice,
      // UNLESS it's a major-piece (R/Q) forcing mate sacrifice where 2nd best doesn't force an equal/faster mate.
      const notAlreadyCompletelyWon =
        epSecondBest === null
          ? epBefore <= 0.88
          : epSecondBest <= thresholds.brilliantMaxSecondBestEp;

      const isSharpMateSacrifice =
        forcesMate &&
        !secondForcesMate &&
        sacrifice.materialRisk >= 3;

      const isMajorMateSacrifice =
        forcesMate &&
        isTopEngineMove &&
        sacrifice.materialRisk >= 5 &&
        (secondLine === null ||
          !secondForcesMate ||
          (secondLine.score.mate !== null &&
            evalAfter.mate !== null &&
            Math.abs(evalAfter.mate) < Math.abs(secondLine.score.mate)));

      if (notAlreadyCompletelyWon || isSharpMateSacrifice || isMajorMateSacrifice) {
        return {
          classification: 'brilliant',
          evalBefore,
          evalAfter,
          epBefore,
          epAfter,
          epLoss,
          accuracy: 100,
          sacrifice,
        };
      }
    }
  }

  // 4. Check for GREAT (!) — Critical / Only-good-move find
  const isRoutineRecapture =
    prevMove !== undefined &&
    move.to === prevMove.to &&
    move.captured !== undefined &&
    pieceValue(move.captured) >= pieceValue(move.piece);

  if (
    !isRoutineRecapture &&
    (isTopEngineMove || epLoss <= 0.012) &&
    epSecondBest !== null
  ) {
    const isClearOnlyMove = onlyMoveGap >= thresholds.greatOnlyMoveGap;
    const isGameSaver =
      epSecondBest < 0.35 && epAfter >= 0.48 && onlyMoveGap >= 0.11;
    const isPunishingFind =
      prevMove !== undefined &&
      prevMove.epLoss >= 0.1 &&
      epAfter >= 0.68 &&
      onlyMoveGap >= 0.1;

    // Don't call a move "Great" if the player is still completely lost afterward
    if (epAfter >= 0.38 && (isClearOnlyMove || isGameSaver || isPunishingFind)) {
      return {
        classification: 'great',
        evalBefore,
        evalAfter,
        epBefore,
        epAfter,
        epLoss,
        accuracy: Math.max(accuracy, 99),
      };
    }
  }

  // 5. Check for BEST (★)
  if (isTopEngineMove || epLoss <= thresholds.bestMaxLoss) {
    return {
      classification: 'best',
      evalBefore,
      evalAfter,
      epBefore,
      epAfter,
      epLoss,
      accuracy: Math.max(accuracy, 99.5),
    };
  }

  // 6. Check for EXCELLENT & GOOD
  if (epLoss <= thresholds.excellentMaxLoss) {
    return {
      classification: 'excellent',
      evalBefore,
      evalAfter,
      epBefore,
      epAfter,
      epLoss,
      accuracy,
    };
  }

  if (epLoss <= thresholds.goodMaxLoss) {
    return {
      classification: 'good',
      evalBefore,
      evalAfter,
      epBefore,
      epAfter,
      epLoss,
      accuracy,
    };
  }

  // 7. Check for MISS (✕) vs BLUNDER (??) vs MISTAKE (?) vs INACCURACY (?!)
  const hadWinningMate = isWinningMateFor(evalBefore, move.color);
  const stillHasWinningMate = isWinningMateFor(evalAfter, move.color);
  const walkedIntoMate =
    !isLosingMateFor(evalBefore, move.color) &&
    isLosingMateFor(evalAfter, move.color);

  // Walking into forced mate is always a Blunder
  if (walkedIntoMate) {
    return {
      classification: 'blunder',
      evalBefore,
      evalAfter,
      epBefore,
      epAfter,
      epLoss,
      accuracy,
    };
  }

  // Missing a forced mate without losing the game is a classic Miss
  if (hadWinningMate && !stillHasWinningMate && epAfter >= 0.35 && epLoss >= 0.08) {
    return {
      classification: 'miss',
      evalBefore,
      evalAfter,
      epBefore,
      epAfter,
      epLoss,
      accuracy,
    };
  }

  // Failing to capitalize on a winning position (especially after opponent's mistake)
  // and slipping back to equal/slightly worse (without collapsing into dead lost)
  const opponentJustErred =
    prevMove !== undefined &&
    (prevMove.classification === 'mistake' ||
      prevMove.classification === 'blunder' ||
      prevMove.classification === 'miss' ||
      prevMove.epLoss >= 0.09);

  if (
    epBefore >= thresholds.missMinEpBefore &&
    epLoss >= thresholds.missMinEpLoss &&
    epAfter >= 0.32 &&
    epAfter <= 0.65 &&
    (opponentJustErred || epBefore >= 0.8)
  ) {
    return {
      classification: 'miss',
      evalBefore,
      evalAfter,
      epBefore,
      epAfter,
      epLoss,
      accuracy,
    };
  }

  if (epLoss <= thresholds.inaccuracyMaxLoss) {
    return {
      classification: 'inaccuracy',
      evalBefore,
      evalAfter,
      epBefore,
      epAfter,
      epLoss,
      accuracy,
    };
  }

  if (epLoss <= thresholds.mistakeMaxLoss) {
    return {
      classification: 'mistake',
      evalBefore,
      evalAfter,
      epBefore,
      epAfter,
      epLoss,
      accuracy,
    };
  }

  return {
    classification: 'blunder',
    evalBefore,
    evalAfter,
    epBefore,
    epAfter,
    epLoss,
    accuracy,
  };
}
