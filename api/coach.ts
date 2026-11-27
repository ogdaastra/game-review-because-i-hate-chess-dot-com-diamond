import { GoogleGenAI } from '@google/genai';

interface CoachRequestBody {
  fenBefore: string;
  fenAfter: string;
  moveSan: string;
  color: 'w' | 'b';
  classification: string;
  evalBefore: string;
  evalAfter: string;
  bestMoveSan?: string | null;
  bestLine?: string;
  refutationLine?: string;
  openingName?: string;
}

const SYSTEM_PROMPT = `You are a concise, encouraging Grandmaster chess coach explaining a single move during a Chess.com-style Game Review.
Rules:
- Keep it to 2–3 crisp sentences (under 65 words).
- Explain the concrete chess reason WHY the move earned its rating (tactical motif like pin, fork, deflection, back-rank mate, hanging piece, sacrifice compensation, or positional idea).
- Rely strictly on the Stockfish evaluation and engine lines provided—never invent impossible moves.
- Do not repeat raw FEN strings.`;

/**
 * Vercel Serverless Function for AI Chess Coach explanations using Gemini 4 Hydrogen.
 * Set GEMINI_API_KEY in Vercel Project Settings -> Environment Variables (free at aistudio.google.com/apikey).
 */
export default async function handler(req: Request): Promise<Response> {
  if (req.method !== 'POST') {
    return Response.json({ error: 'Method not allowed' }, { status: 405 });
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return Response.json(
      {
        error:
          'Server GEMINI_API_KEY is not configured. Add GEMINI_API_KEY in Vercel Environment Variables or paste your own free Gemini API key in the Quotas & Settings tab.',
      },
      { status: 503 }
    );
  }

  try {
    const body = (await req.json()) as CoachRequestBody;
    if (!body?.fenBefore || !body?.moveSan) {
      return Response.json({ error: 'Missing required move context' }, { status: 400 });
    }

    const side = body.color === 'w' ? 'White' : 'Black';
    const prompt = [
      `Side to move: ${side}`,
      `Move played: ${body.moveSan} (Classification: ${body.classification})`,
      `Evaluation change: ${body.evalBefore} -> ${body.evalAfter}`,
      body.bestMoveSan ? `Engine top move: ${body.bestMoveSan}` : null,
      body.bestLine ? `Best engine line: ${body.bestLine}` : null,
      body.refutationLine ? `Follow-up / refutation after played move: ${body.refutationLine}` : null,
      body.openingName ? `Opening: ${body.openingName}` : null,
      `Position FEN before move: ${body.fenBefore}`,
      `Position FEN after move: ${body.fenAfter}`,
      `Explain clearly why ${body.moveSan} is classified as ${body.classification}.`,
    ]
      .filter(Boolean)
      .join('\n');

    const ai = new GoogleGenAI({ apiKey });
    const interaction = await ai.interactions.create({
      model: 'gemini-4-hydrogen',
      system_instruction: SYSTEM_PROMPT,
      input: prompt,
      store: false,
    });

    const explanation =
      interaction.output_text?.trim() ||
      'Unable to generate an explanation for this position.';

    return Response.json({ explanation, model: 'gemini-4-hydrogen' });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Gemini request failed.';
    return Response.json({ error: message }, { status: 500 });
  }
}

export const config = {
  runtime: 'edge',
};
