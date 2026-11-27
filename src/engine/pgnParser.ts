import { Chess } from 'chess.js';
import type { Color, GameHeaders, ParsedGame, ParsedMove } from '../types/chess';

const DEFAULT_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

/**
 * Extracts `[%clk H:MM:SS.s]` timestamps per ply from a PGN if present.
 */
function extractClocks(pgn: string): string[] {
  const clocks: string[] = [];
  const regex = /\[%clk\s+([0-9:.]+)\]/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(pgn)) !== null) {
    clocks.push(match[1]);
  }
  return clocks;
}

/**
 * Strips nested comments, RAV variations, and NAG annotations to rescue malformed PGNs.
 */
function sanitizePgnMovesOnly(raw: string): string {
  // Remove header lines
  let body = raw
    .split(/\r?\n/)
    .filter((line) => !line.trim().startsWith('['))
    .join(' ');
  // Remove { ... } comments
  body = body.replace(/\{[^}]*\}/g, ' ');
  // Remove ; line comments
  body = body.replace(/;[^\n]*/g, ' ');
  // Remove recursive ( ... ) variations (up to 4 levels)
  for (let i = 0; i < 4; i++) {
    body = body.replace(/\([^()]*\)/g, ' ');
  }
  // Remove NAGs ($1, $2, etc.) and trailing result markers
  body = body.replace(/\$\d+/g, ' ');
  return body.replace(/\s+/g, ' ').trim();
}

function parseHeadersManually(raw: string): Record<string, string> {
  const headers: Record<string, string> = {};
  const regex = /^\s*\[(\w+)\s+"([^"]*)"\]\s*$/gm;
  let m: RegExpExecArray | null;
  while ((m = regex.exec(raw)) !== null) {
    headers[m[1]] = m[2];
  }
  return headers;
}

/**
 * Looks like a raw FEN string (6 space-separated fields, 7 slashes in board field).
 */
export function isFenString(input: string): boolean {
  const trimmed = input.trim();
  const parts = trimmed.split(/\s+/);
  if (parts.length < 4 || parts.length > 6) return false;
  return (parts[0].match(/\//g) ?? []).length === 7 && /^[wb]$/.test(parts[1]);
}

/**
 * Parses a PGN, bare SAN move list, or FEN into a structured `ParsedGame`.
 */
export function parseGameInput(input: string): ParsedGame {
  const trimmed = input.trim();
  if (!trimmed) {
    throw new Error('Please paste a PGN, move list, or FEN to review.');
  }

  // Case 1: Pure FEN string (0 moves, opens position for live Stockfish analysis)
  if (isFenString(trimmed)) {
    const testChess = new Chess();
    testChess.load(trimmed);
    return {
      headers: {
        White: 'White',
        Black: 'Black',
        Result: '*',
        Event: 'Custom Position (FEN)',
      },
      initialFen: testChess.fen(),
      moves: [],
      rawPgn: `[FEN "${testChess.fen()}"]\n*`,
    };
  }

  // Case 2: PGN or bare move list
  const chess = new Chess();
  const clocks = extractClocks(trimmed);
  const manualHeaders = parseHeadersManually(trimmed);

  let loaded = false;
  try {
    chess.loadPgn(trimmed);
    loaded = chess.history().length > 0 || Boolean(manualHeaders.FEN);
  } catch {
    loaded = false;
  }

  // Fallback: strip Chess.com/Lichess weird comments/variations and replay tokens
  if (!loaded) {
    const cleaned = sanitizePgnMovesOnly(trimmed);
    try {
      chess.reset();
      if (manualHeaders.FEN) {
        chess.load(manualHeaders.FEN);
      }
      chess.loadPgn(cleaned);
      loaded = chess.history().length > 0;
    } catch {
      // Token-by-token replay fallback
      chess.reset();
      if (manualHeaders.FEN) {
        chess.load(manualHeaders.FEN);
      }
      const tokens = cleaned
        .replace(/\d+\.(\.\.)?/g, ' ')
        .replace(/[!?]+/g, '')
        .split(/\s+/)
        .filter(
          (t) =>
            t.length > 0 &&
            !['1-0', '0-1', '1/2-1/2', '*', '½-½'].includes(t)
        );

      for (const token of tokens) {
        const res = chess.move(token);
        if (!res) {
          throw new Error(
            `Could not parse move "${token}". Check that the PGN or move list is valid.`
          );
        }
      }
      loaded = chess.history().length > 0;
    }
  }

  if (!loaded) {
    throw new Error(
      'No valid chess moves found. Paste a PGN from Chess.com/Lichess or a move list like "1. e4 e5 2. Nf3 Nc6".'
    );
  }

  const parsedHeaders = { ...manualHeaders, ...chess.getHeaders() };
  const initialFen = parsedHeaders.FEN || DEFAULT_FEN;
  const verboseMoves = chess.history({ verbose: true });

  // Replay from initialFen to capture exact FEN before/after, legal move counts, check/mate flags
  const replay = new Chess(initialFen);
  const moves: ParsedMove[] = [];

  for (let i = 0; i < verboseMoves.length; i++) {
    const vm = verboseMoves[i];
    const fenBefore = replay.fen();
    const legalMoveCount = replay.moves().length;
    const moveNumber = Math.floor(i / 2) + 1;

    replay.move({
      from: vm.from,
      to: vm.to,
      promotion: vm.promotion,
    });

    const fenAfter = replay.fen();
    const uci = `${vm.from}${vm.to}${vm.promotion ?? ''}`;

    moves.push({
      ply: i + 1,
      moveNumber,
      color: vm.color as Color,
      san: vm.san,
      uci,
      from: vm.from,
      to: vm.to,
      piece: vm.piece,
      captured: vm.captured,
      promotion: vm.promotion,
      flags: vm.flags,
      fenBefore,
      fenAfter,
      legalMoveCount,
      isCheck: replay.inCheck(),
      isCheckmate: replay.isCheckmate(),
      isDraw: replay.isDraw(),
      clock: clocks[i],
    });
  }

  const headers: GameHeaders = {
    White: parsedHeaders.White || 'White',
    Black: parsedHeaders.Black || 'Black',
    WhiteElo: parsedHeaders.WhiteElo,
    BlackElo: parsedHeaders.BlackElo,
    Result: parsedHeaders.Result || '*',
    Event: parsedHeaders.Event,
    Site: parsedHeaders.Site,
    Date: parsedHeaders.Date || parsedHeaders.UTCDate,
    TimeControl: parsedHeaders.TimeControl,
    ECO: parsedHeaders.ECO,
    Opening: parsedHeaders.Opening,
    Termination: parsedHeaders.Termination,
  };

  return {
    headers,
    initialFen,
    moves,
    rawPgn: trimmed,
  };
}

/**
 * Converts a UCI move string (e.g. "e2e4" or "e7e8q") into SAN for the given FEN.
 */
export function uciToSan(fen: string, uci: string): string {
  try {
    const chess = new Chess(fen);
    const from = uci.slice(0, 2);
    const to = uci.slice(2, 4);
    const promotion = uci.length > 4 ? uci[4] : undefined;
    const m = chess.move({ from, to, promotion });
    return m ? m.san : uci;
  } catch {
    return uci;
  }
}

/**
 * Converts a UCI PV array into SAN moves starting from `fen`.
 */
export function pvUciToSan(
  fen: string,
  pv: string[],
  maxPlies: number = 8
): string[] {
  const result: string[] = [];
  try {
    const chess = new Chess(fen);
    const limit = Math.min(pv.length, maxPlies);
    for (let i = 0; i < limit; i++) {
      const uci = pv[i];
      if (!uci || uci.length < 4) break;
      const m = chess.move({
        from: uci.slice(0, 2),
        to: uci.slice(2, 4),
        promotion: uci.length > 4 ? uci[4] : undefined,
      });
      if (!m) break;
      result.push(m.san);
    }
  } catch {
    // stop on invalid move
  }
  return result;
}

const START_COUNTS: Record<string, number> = {
  q: 1,
  r: 2,
  b: 2,
  n: 2,
  p: 8,
};

const MAT_VAL: Record<string, number> = {
  q: 9,
  r: 5,
  b: 3,
  n: 3,
  p: 1,
};

/**
 * Calculates captured pieces (pieces missing compared to standard start) and material advantage.
 */
export function computeMaterialState(fen: string): {
  capturedByWhite: string[]; // black pieces captured by white
  capturedByBlack: string[]; // white pieces captured by black
  whiteAdvantage: number; // positive = white up, negative = black up
} {
  const boardStr = fen.split(' ')[0];
  const whiteOnBoard: Record<string, number> = { q: 0, r: 0, b: 0, n: 0, p: 0 };
  const blackOnBoard: Record<string, number> = { q: 0, r: 0, b: 0, n: 0, p: 0 };

  for (const ch of boardStr) {
    const lower = ch.toLowerCase();
    if (!(lower in START_COUNTS)) continue;
    if (ch === ch.toUpperCase()) {
      whiteOnBoard[lower]++;
    } else {
      blackOnBoard[lower]++;
    }
  }

  const order = ['q', 'r', 'b', 'n', 'p'];
  const capturedByWhite: string[] = [];
  const capturedByBlack: string[] = [];
  let whiteMat = 0;
  let blackMat = 0;

  for (const p of order) {
    whiteMat += whiteOnBoard[p] * MAT_VAL[p];
    blackMat += blackOnBoard[p] * MAT_VAL[p];

    const missingBlack = Math.max(0, START_COUNTS[p] - blackOnBoard[p]);
    for (let i = 0; i < missingBlack; i++) capturedByWhite.push(p);

    const missingWhite = Math.max(0, START_COUNTS[p] - whiteOnBoard[p]);
    for (let i = 0; i < missingWhite; i++) capturedByBlack.push(p);
  }

  return {
    capturedByWhite,
    capturedByBlack,
    whiteAdvantage: whiteMat - blackMat,
  };
}
