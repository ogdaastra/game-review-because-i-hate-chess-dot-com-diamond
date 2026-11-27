import type {
  EngineLine,
  MoveClassification,
  ParsedMove,
  Score,
} from '../types/chess';
import { formatScore } from './accuracy';
import type { SacrificeAnalysis } from './classifier';
import { pvUciToSan } from './pgnParser';

export interface CoachInput {
  move: ParsedMove;
  classification: MoveClassification;
  evalBefore: Score;
  evalAfter: Score;
  epLoss: number;
  bestMoveSan: string | null;
  linesBefore: EngineLine[];
  linesAfter: EngineLine[];
  openingName?: string;
  sacrifice?: SacrificeAnalysis;
}

function formatLineSnippet(fen: string, pv: string[], maxPlies: number = 4): string {
  const sans = pvUciToSan(fen, pv, maxPlies);
  return sans.join(' ');
}

/**
 * Generates concise, contextual Coach commentary for every reviewed move,
 * explaining WHY a move earned its classification and what the best continuation was.
 */
export function generateCoachCommentary(input: CoachInput): {
  summary: string;
  detail: string;
} {
  const {
    move,
    classification,
    evalBefore,
    evalAfter,
    epLoss,
    bestMoveSan,
    linesBefore,
    linesAfter,
    openingName,
    sacrifice,
  } = input;

  const sideName = move.color === 'w' ? 'White' : 'Black';
  const oppName = move.color === 'w' ? 'Black' : 'White';
  const afterEvalStr = formatScore(evalAfter);
  const lossPct = Math.round(epLoss * 100);
  const bestPvText =
    linesBefore[0]?.pv?.length
      ? formatLineSnippet(move.fenBefore, linesBefore[0].pv, 4)
      : bestMoveSan ?? '';
  const refutationText =
    linesAfter[0]?.pv?.length
      ? formatLineSnippet(move.fenAfter, linesAfter[0].pv, 4)
      : '';

  if (move.isCheckmate) {
    return {
      summary: `${move.san} delivers checkmate!`,
      detail: `${sideName} finishes the game cleanly with mate on ${move.to}.`,
    };
  }

  switch (classification) {
    case 'brilliant': {
      const sacReason =
        sacrifice?.note ?? `Sacrifices material with ${move.san}`;
      const mateNote =
        evalAfter.mate !== null &&
        ((move.color === 'w' && evalAfter.mate > 0) ||
          (move.color === 'b' && evalAfter.mate < 0))
          ? ` This forces checkmate in ${Math.abs(evalAfter.mate)}!`
          : ` After best defense (${refutationText || 'best play'}), the evaluation stands at ${afterEvalStr}.`;
      return {
        summary: `${move.san} is a Brilliant move!`,
        detail: `${sacReason}, and the tactics completely justify it.${mateNote}`,
      };
    }

    case 'great': {
      const secondEval = linesBefore[1]?.score
        ? formatScore(linesBefore[1].score)
        : null;
      return {
        summary: `${move.san} is a Great find!`,
        detail: secondEval
          ? `The only move that maintains the position (${afterEvalStr}). Alternatives dropped sharply to ${secondEval}.`
          : `A critical move in a sharp position, keeping the evaluation at ${afterEvalStr}.`,
      };
    }

    case 'book':
      return {
        summary: `${move.san} is a Book move.`,
        detail: openingName
          ? `Standard opening theory in the ${openingName}.`
          : `Established opening theory from the ECO repertoire.`,
      };

    case 'forced':
      return {
        summary: `${move.san} is the only legal move.`,
        detail: `${sideName} had no other legal responses available in this position (${afterEvalStr}).`,
      };

    case 'best':
      return {
        summary: `${move.san} is the Best move.`,
        detail:
          evalAfter.mate !== null &&
          ((move.color === 'w' && evalAfter.mate > 0) ||
            (move.color === 'b' && evalAfter.mate < 0))
            ? `Keeps the forced checkmate in ${Math.abs(evalAfter.mate)} on track.`
            : `Matches Stockfish's top choice, holding the evaluation at ${afterEvalStr}.`,
      };

    case 'excellent':
      return {
        summary: `${move.san} is an Excellent move.`,
        detail: bestMoveSan && bestMoveSan !== move.san
          ? `Very strong choice (${afterEvalStr}). Stockfish slightly preferred ${bestMoveSan}, costing only ${lossPct}% winning chances.`
          : `Strong, accurate play keeping the evaluation at ${afterEvalStr}.`,
      };

    case 'good':
      return {
        summary: `${move.san} is a Good move.`,
        detail: bestMoveSan && bestMoveSan !== move.san
          ? `Playable and solid (${afterEvalStr}), though ${bestMoveSan} was a bit more accurate (${lossPct}% Win% diff).`
          : `A sensible continuation keeping the position balanced at ${afterEvalStr}.`,
      };

    case 'inaccuracy':
      return {
        summary: `${move.san} is an Inaccuracy.`,
        detail: bestMoveSan
          ? `Drops ${lossPct}% winning chances (now ${afterEvalStr}). ${bestMoveSan} was cleaner${bestPvText ? ` (${bestPvText})` : ''}.`
          : `Slightly imprecise, shifting the evaluation to ${afterEvalStr}.`,
      };

    case 'mistake':
      return {
        summary: `${move.san} is a Mistake.`,
        detail: bestMoveSan
          ? `Costs ${lossPct}% winning chances (${formatScore(evalBefore)} → ${afterEvalStr}). ${bestMoveSan} kept things on track${refutationText ? `, whereas ${oppName} can now answer with ${refutationText}` : ''}.`
          : `A notable slip shifting the evaluation from ${formatScore(evalBefore)} to ${afterEvalStr}.`,
      };

    case 'miss': {
      const missedMate =
        evalBefore.mate !== null &&
        ((move.color === 'w' && evalBefore.mate > 0) ||
          (move.color === 'b' && evalBefore.mate < 0));
      return {
        summary: missedMate
          ? `${move.san} misses a forced checkmate!`
          : `${move.san} misses a winning opportunity.`,
        detail: bestMoveSan
          ? missedMate
            ? `${bestMoveSan} started a forced mate in ${Math.abs(evalBefore.mate!)}. Playing ${move.san} lets ${oppName} survive at ${afterEvalStr}.`
            : `${bestMoveSan} would have seized a decisive advantage (${formatScore(evalBefore)}). Instead, the game swings back toward ${afterEvalStr}.`
          : `Missed a chance to take a winning advantage (${formatScore(evalBefore)} → ${afterEvalStr}).`,
      };
    }

    case 'blunder': {
      const allowedMate =
        evalAfter.mate !== null &&
        ((move.color === 'w' && evalAfter.mate < 0) ||
          (move.color === 'b' && evalAfter.mate > 0));
      return {
        summary: allowedMate
          ? `${move.san} blunders into forced mate!`
          : `${move.san} is a Blunder.`,
        detail: allowedMate
          ? `${oppName} now has mate in ${Math.abs(evalAfter.mate!)}${refutationText ? ` starting with ${refutationText}` : ''}. ${bestMoveSan ? `${bestMoveSan} was essential.` : ''}`
          : `Drops ${lossPct}% winning chances (${formatScore(evalBefore)} → ${afterEvalStr}). ${bestMoveSan ? `${bestMoveSan} was much better` : ''}${refutationText ? `; ${oppName} punishes with ${refutationText}` : ''}.`,
      };
    }
  }
}
