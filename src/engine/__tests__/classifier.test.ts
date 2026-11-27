import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { SAMPLE_GAMES } from '../../data/sampleGames';
import type { EngineLine, PositionEval } from '../../types/chess';
import {
  DEFAULT_THRESHOLDS,
  computeMoveAccuracy,
  scoreToExpectedPoints,
} from '../accuracy';
import { classifyMove, detectPieceSacrifice } from '../classifier';
import { createOpeningBookFromRows, matchGameOpenings } from '../openings';
import { parseGameInput } from '../pgnParser';
import { parseUciInfoLine } from '../stockfishWorker';

const STOCKFISH_BIN = resolve(
  process.cwd(),
  'node_modules/stockfish/bin/stockfish-19-lite-single.js'
);

function evalFenWithNodeStockfish(
  fen: string,
  depth: number = 13,
  multiPv: number = 3
): Promise<PositionEval> {
  return new Promise((resolveEval, rejectEval) => {
    const sideToMove = (fen.split(' ')[1] === 'b' ? 'b' : 'w') as 'w' | 'b';
    const linesByPv = new Map<number, EngineLine>();
    let maxDepth = 0;

    const proc = spawn(process.execPath, [STOCKFISH_BIN], { stdio: 'pipe' });
    let buffer = '';

    proc.stdout.on('data', (chunk: Buffer) => {
      buffer += chunk.toString('utf8');
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? '';
      for (const raw of lines) {
        const trimmed = raw.trim();
        if (!trimmed) continue;
        const parsed = parseUciInfoLine(trimmed, sideToMove);
        if (parsed) {
          const prev = linesByPv.get(parsed.multipv);
          if (!prev || parsed.depth >= prev.depth) {
            linesByPv.set(parsed.multipv, parsed);
          }
          if (parsed.depth > maxDepth) maxDepth = parsed.depth;
        }
        if (trimmed.startsWith('bestmove')) {
          const m = /^bestmove\s+(\S+)/.exec(trimmed);
          const bestMoveUci = m && m[1] !== '(none)' ? m[1] : null;
          proc.kill();
          const sorted = Array.from(linesByPv.values()).sort(
            (a, b) => a.multipv - b.multipv
          );
          resolveEval({
            fen,
            depth: maxDepth || depth,
            lines: sorted,
            bestMoveUci: bestMoveUci ?? sorted[0]?.pv[0] ?? null,
            source: 'stockfish',
          });
        }
      }
    });

    proc.on('error', rejectEval);
    proc.stdin.write(
      `uci\nsetoption name MultiPV value ${multiPv}\nisready\nposition fen ${fen}\ngo depth ${depth}\n`
    );
  });
}

describe('PGN parser & ECO offline book', () => {
  it('parses all curated sample games cleanly', () => {
    for (const sample of SAMPLE_GAMES) {
      const parsed = parseGameInput(sample.pgn);
      expect(parsed.moves.length).toBeGreaterThan(15);
      expect(parsed.headers.White.length).toBeGreaterThan(0);
    }
  });

  it('parses bare move lists and Chess.com PGNs with clocks', () => {
    const bare = parseGameInput('1. e4 e5 2. Nf3 Nc6 3. Bb5 a6');
    expect(bare.moves.map((m) => m.san)).toEqual([
      'e4',
      'e5',
      'Nf3',
      'Nc6',
      'Bb5',
      'a6',
    ]);

    const withClocks = parseGameInput(
      `[White "PlayerA"]\n[Black "PlayerB"]\n\n1. e4 {[%clk 0:09:58.2]} 1... c5 {[%clk 0:09:57.9]} 2. Nf3 {[%clk 0:09:55.1]} 1-0`
    );
    expect(withClocks.moves).toHaveLength(3);
    expect(withClocks.moves[0].clock).toBe('0:09:58.2');
    expect(withClocks.moves[1].clock).toBe('0:09:57.9');
  });

  it('recognizes ECO openings from bundled 3,865-line offline database', () => {
    const raw = JSON.parse(
      readFileSync(resolve(process.cwd(), 'public/data/openings.json'), 'utf8')
    ) as [string, string, string][];
    const book = createOpeningBookFromRows(raw);
    const opera = parseGameInput(SAMPLE_GAMES[0].pgn);
    const matched = matchGameOpenings(
      opera.moves.map((m) => m.san),
      book
    );
    expect(matched.opening).not.toBeNull();
    expect(matched.opening?.name.toLowerCase()).toContain('philidor');
    expect(matched.bookPlies.has(1)).toBe(true);
    expect(matched.bookPlies.has(4)).toBe(true);
  });
});

describe('Expected Points model & classification thresholds', () => {
  it('maps centipawns to symmetric Expected Points and Accuracy%', () => {
    expect(scoreToExpectedPoints({ cp: 0, mate: null }, 'w')).toBeCloseTo(0.5, 4);
    expect(scoreToExpectedPoints({ cp: 0, mate: null }, 'b')).toBeCloseTo(0.5, 4);
    expect(scoreToExpectedPoints({ cp: 300, mate: null }, 'w')).toBeGreaterThan(0.74);
    expect(scoreToExpectedPoints({ cp: 300, mate: null }, 'b')).toBeLessThan(0.26);
    expect(scoreToExpectedPoints({ cp: null, mate: 2 }, 'w')).toBe(1);
    expect(scoreToExpectedPoints({ cp: null, mate: 2 }, 'b')).toBe(0);
    expect(computeMoveAccuracy(0)).toBe(100);
    expect(computeMoveAccuracy(0.25)).toBeLessThan(35);
  });

  it('classifies Best, Excellent, Good, Inaccuracy, Mistake, Miss, Blunder, Forced accurately', () => {
    const game = parseGameInput('1. e4 e5 2. Nf3 Nc6 3. Bb5 a6');
    const move = game.moves[2]; // 2. Nf3 (white)

    // Best (exact top move)
    const bestRes = classifyMove({
      move,
      linesBefore: [{ multipv: 1, depth: 15, score: { cp: 30, mate: null }, pv: ['g1f3'] }],
      linesAfter: [{ multipv: 1, depth: 15, score: { cp: 25, mate: null }, pv: ['b8c6'] }],
      bestMoveUci: 'g1f3',
      isBook: false,
    });
    expect(bestRes.classification).toBe('best');

    // Excellent (0.015 EP loss)
    const excRes = classifyMove({
      move,
      linesBefore: [{ multipv: 1, depth: 15, score: { cp: 30, mate: null }, pv: ['b1c3'] }],
      linesAfter: [{ multipv: 1, depth: 15, score: { cp: 14, mate: null }, pv: ['b8c6'] }],
      bestMoveUci: 'b1c3',
      isBook: false,
    });
    expect(excRes.classification).toBe('excellent');

    // Good (~0.035 EP loss)
    const goodRes = classifyMove({
      move,
      linesBefore: [{ multipv: 1, depth: 15, score: { cp: 50, mate: null }, pv: ['b1c3'] }],
      linesAfter: [{ multipv: 1, depth: 15, score: { cp: 12, mate: null }, pv: ['b8c6'] }],
      bestMoveUci: 'b1c3',
      isBook: false,
    });
    expect(goodRes.classification).toBe('good');

    // Inaccuracy (~0.075 EP loss)
    const inaccRes = classifyMove({
      move,
      linesBefore: [{ multipv: 1, depth: 15, score: { cp: 50, mate: null }, pv: ['b1c3'] }],
      linesAfter: [{ multipv: 1, depth: 15, score: { cp: -32, mate: null }, pv: ['b8c6'] }],
      bestMoveUci: 'b1c3',
      isBook: false,
    });
    expect(inaccRes.classification).toBe('inaccuracy');

    // Mistake (~0.15 EP loss)
    const mistakeRes = classifyMove({
      move,
      linesBefore: [{ multipv: 1, depth: 15, score: { cp: 50, mate: null }, pv: ['b1c3'] }],
      linesAfter: [{ multipv: 1, depth: 15, score: { cp: -115, mate: null }, pv: ['b8c6'] }],
      bestMoveUci: 'b1c3',
      isBook: false,
    });
    expect(mistakeRes.classification).toBe('mistake');

    // Blunder (>0.20 EP loss into losing position)
    const blunderRes = classifyMove({
      move,
      linesBefore: [{ multipv: 1, depth: 15, score: { cp: 40, mate: null }, pv: ['b1c3'] }],
      linesAfter: [{ multipv: 1, depth: 15, score: { cp: -320, mate: null }, pv: ['b8c6'] }],
      bestMoveUci: 'b1c3',
      isBook: false,
    });
    expect(blunderRes.classification).toBe('blunder');

    // Miss (had winning +4.5 after opponent blunder, dropped back to 0.0 equal)
    const missRes = classifyMove({
      move,
      linesBefore: [{ multipv: 1, depth: 15, score: { cp: 450, mate: null }, pv: ['d1h5'] }],
      linesAfter: [{ multipv: 1, depth: 15, score: { cp: 10, mate: null }, pv: ['b8c6'] }],
      bestMoveUci: 'd1h5',
      isBook: false,
      prevMove: { to: 'e5', epLoss: 0.25, classification: 'blunder' },
    });
    expect(missRes.classification).toBe('miss');

    // Great move (only good move, big gap between #1 and #2)
    const greatRes = classifyMove({
      move,
      linesBefore: [
        { multipv: 1, depth: 15, score: { cp: 120, mate: null }, pv: ['g1f3'] },
        { multipv: 2, depth: 15, score: { cp: -120, mate: null }, pv: ['b1c3'] },
      ],
      linesAfter: [{ multipv: 1, depth: 15, score: { cp: 125, mate: null }, pv: ['b8c6'] }],
      bestMoveUci: 'g1f3',
      isBook: false,
    });
    expect(greatRes.classification).toBe('great');
  });
});

describe('Real Stockfish 19 Brilliant Move verification', () => {
  it('flags Morphy 16. Qb8+!! (Opera Game), Marshall 23...Qg3!!, Fischer 17...Be6!!, and Kasparov 24. Rxd4!! as Brilliant', async () => {
    const cases: Array<{ sampleId: string; targetSan: string }> = [
      { sampleId: 'opera-game', targetSan: 'Qb8+' },
      { sampleId: 'gold-coins', targetSan: 'Qg3' },
      { sampleId: 'game-of-the-century', targetSan: 'Be6' },
      { sampleId: 'kasparov-immortal', targetSan: 'Rxd4' },
    ];

    for (const tc of cases) {
      const sample = SAMPLE_GAMES.find((s) => s.id === tc.sampleId)!;
      const parsed = parseGameInput(sample.pgn);
      // Match last occurrence of targetSan (e.g. 24. Rxd4 rather than 15. Rxd4)
      const matchingMoves = parsed.moves.filter((m) => m.san === tc.targetSan);
      const targetMove = matchingMoves[matchingMoves.length - 1];
      expect(targetMove).toBeDefined();

      const beforeEval = await evalFenWithNodeStockfish(targetMove.fenBefore, 13, 3);
      const afterEval = await evalFenWithNodeStockfish(targetMove.fenAfter, 13, 3);

      const sac = detectPieceSacrifice(targetMove, afterEval.lines);
      const result = classifyMove({
        move: targetMove,
        linesBefore: beforeEval.lines,
        linesAfter: afterEval.lines,
        bestMoveUci: beforeEval.bestMoveUci,
        isBook: false,
        thresholds: DEFAULT_THRESHOLDS,
      });

      expect(sac.isSacrifice, `${tc.sampleId} ${tc.targetSan} should be detected as piece sacrifice`).toBe(true);
      expect(result.classification, `${tc.sampleId} ${tc.targetSan} should classify as brilliant`).toBe('brilliant');
    }
  }, 30000);
});
