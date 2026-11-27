import type { ReviewedMove } from '../types/chess';
import { CLASSIFICATION_META, formatScore } from './accuracy';

const COACH_SYSTEM_PROMPT = `You are a concise, encouraging Grandmaster chess coach explaining a single move during a Game Review.
Rules:
- Keep it to 2–3 crisp sentences (under 65 words).
- Explain the concrete chess reason WHY the move earned its rating (tactical motif like pin, fork, deflection, back-rank mate, hanging piece, sacrifice compensation, or positional idea).
- Rely strictly on the Stockfish evaluation and engine lines provided—never invent impossible moves.
- Do not repeat raw FEN strings.`;

function buildPrompt(move: ReviewedMove, openingName?: string | null): string {
  const side = move.color === 'w' ? 'White' : 'Black';
  const meta = CLASSIFICATION_META[move.classification];
  const bestLine = move.linesBefore[0]?.pvSan?.slice(0, 6).join(' ');
  const refutationLine = move.linesAfter[0]?.pvSan?.slice(0, 6).join(' ');

  return [
    `Side to move: ${side}`,
    `Move played: ${move.moveNumber}${move.color === 'w' ? '.' : '...'}${move.san} (Classification: ${meta.label})`,
    `Evaluation change: ${formatScore(move.evalBefore)} -> ${formatScore(move.evalAfter)}`,
    move.bestMoveSan ? `Engine top move: ${move.bestMoveSan}` : null,
    bestLine ? `Best engine line: ${bestLine}` : null,
    refutationLine ? `Follow-up / refutation after played move: ${refutationLine}` : null,
    move.sacrificeNote ? `Tactical note: ${move.sacrificeNote}` : null,
    openingName ? `Opening: ${openingName}` : null,
    `FEN before move: ${move.fenBefore}`,
    `FEN after move: ${move.fenAfter}`,
    `Explain clearly why ${move.san} is classified as ${meta.label}.`,
  ]
    .filter(Boolean)
    .join('\n');
}

/**
 * Generates an AI Grandmaster explanation for a reviewed move.
 * - If the user supplied a personal Gemini API key in Settings, lazily loads @google/genai and calls Gemini 4 Hydrogen directly.
 * - Otherwise calls the deployed Vercel serverless endpoint (/api/coach).
 */
export async function explainMoveWithGemini(
  move: ReviewedMove,
  openingName?: string | null,
  clientApiKey?: string
): Promise<string> {
  const key = clientApiKey?.trim();
  const prompt = buildPrompt(move, openingName);

  // Path 1: Direct browser call with user's free Google AI Studio key (works on GitHub Pages, Cloudflare, Netlify, Vercel)
  if (key) {
    const { GoogleGenAI } = await import('@google/genai');
    const ai = new GoogleGenAI({ apiKey: key });
    const interaction = await ai.interactions.create({
      model: 'gemini-4-hydrogen',
      system_instruction: COACH_SYSTEM_PROMPT,
      input: prompt,
      store: false,
    });
    const text = interaction.output_text?.trim();
    if (!text) {
      throw new Error('Gemini returned an empty explanation.');
    }
    return text;
  }

  // Path 2: Vercel serverless endpoint (/api/coach) using server-side GEMINI_API_KEY
  const res = await fetch('/api/coach', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      fenBefore: move.fenBefore,
      fenAfter: move.fenAfter,
      moveSan: move.san,
      color: move.color,
      classification: CLASSIFICATION_META[move.classification].label,
      evalBefore: formatScore(move.evalBefore),
      evalAfter: formatScore(move.evalAfter),
      bestMoveSan: move.bestMoveSan,
      bestLine: move.linesBefore[0]?.pvSan?.slice(0, 6).join(' '),
      refutationLine: move.linesAfter[0]?.pvSan?.slice(0, 6).join(' '),
      openingName,
    }),
  });

  const data = (await res.json().catch(() => ({}))) as {
    explanation?: string;
    error?: string;
  };

  if (!res.ok) {
    throw new Error(
      data.error ||
        'Add a free Gemini API key in the Quotas & Settings tab (or set GEMINI_API_KEY on Vercel) to unlock AI Coach explanations.'
    );
  }

  return (
    data.explanation?.trim() ||
    'Unable to generate an explanation for this position.'
  );
}
