import type { EngineLine, PositionEval, Score } from '../types/chess';

const BASE_URL =
  typeof import.meta !== 'undefined' && import.meta.env?.BASE_URL
    ? import.meta.env.BASE_URL
    : '/';
const STOCKFISH_WORKER_URL = `${BASE_URL}stockfish/stockfish-19-lite-single.js`;

/**
 * Parses a Stockfish UCI `info` line into a structured EngineLine,
 * normalizing score cp/mate from side-to-move POV into White's POV.
 */
export function parseUciInfoLine(
  line: string,
  sideToMove: 'w' | 'b'
): EngineLine | null {
  if (!line.startsWith('info ') || !line.includes(' pv ') || !line.includes(' score ')) {
    return null;
  }
  // Skip upperbound/lowerbound partial Aspiration Window updates
  if (line.includes(' upperbound ') || line.includes(' lowerbound ')) {
    return null;
  }

  const depthMatch = /\bdepth\s+(\d+)/.exec(line);
  const multipvMatch = /\bmultipv\s+(\d+)/.exec(line);
  const scoreMatch = /\bscore\s+(cp|mate)\s+(-?\d+)/.exec(line);
  const pvMatch = /\bpv\s+(.+)$/.exec(line);
  const nodesMatch = /\bnodes\s+(\d+)/.exec(line);
  const npsMatch = /\bnps\s+(\d+)/.exec(line);

  if (!depthMatch || !scoreMatch || !pvMatch) return null;

  const depth = Number(depthMatch[1]);
  const multipv = multipvMatch ? Number(multipvMatch[1]) : 1;
  const scoreType = scoreMatch[1];
  const rawVal = Number(scoreMatch[2]);
  const sign = sideToMove === 'w' ? 1 : -1;

  const score: Score =
    scoreType === 'cp'
      ? { cp: rawVal * sign, mate: null }
      : { cp: null, mate: rawVal * sign };

  const pv = pvMatch[1].trim().split(/\s+/).filter(Boolean);
  if (pv.length === 0) return null;

  return {
    multipv,
    depth,
    score,
    pv,
    nodes: nodesMatch ? Number(nodesMatch[1]) : undefined,
    nps: npsMatch ? Number(npsMatch[1]) : undefined,
  };
}

/**
 * Single Stockfish 19 Lite WASM Web Worker managing sequential UCI commands.
 */
export class StockfishEngineWorker {
  private worker: Worker | null = null;
  private readyPromise: Promise<void> | null = null;
  private listeners: Set<(line: string) => void> = new Set();
  private busy = false;
  private currentAbort: (() => void) | null = null;

  async init(): Promise<void> {
    if (this.readyPromise) return this.readyPromise;

    this.readyPromise = new Promise<void>((resolve, reject) => {
      try {
        const worker = new Worker(STOCKFISH_WORKER_URL);
        this.worker = worker;

        let uciDone = false;
        const onInitMsg = (ev: MessageEvent) => {
          const text = typeof ev.data === 'string' ? ev.data : String(ev.data);
          for (const line of text.split(/\r?\n/)) {
            const trimmed = line.trim();
            if (!trimmed) continue;
            if (!uciDone && trimmed === 'uciok') {
              uciDone = true;
              worker.postMessage('setoption name Hash value 16');
              worker.postMessage('setoption name MultiPV value 3');
              worker.postMessage('isready');
            } else if (uciDone && trimmed === 'readyok') {
              worker.removeEventListener('message', onInitMsg);
              worker.addEventListener('message', this.handleMessage);
              resolve();
            }
          }
        };

        worker.addEventListener('message', onInitMsg);
        worker.addEventListener('error', (err) => {
          reject(new Error(`Stockfish worker failed to load: ${err.message}`));
        });
        worker.postMessage('uci');
      } catch (err) {
        reject(err);
      }
    });

    return this.readyPromise;
  }

  private handleMessage = (ev: MessageEvent) => {
    const text = typeof ev.data === 'string' ? ev.data : String(ev.data);
    for (const raw of text.split(/\r?\n/)) {
      const line = raw.trim();
      if (!line) continue;
      for (const listener of this.listeners) {
        listener(line);
      }
    }
  };

  isBusy(): boolean {
    return this.busy;
  }

  async evaluate(
    fen: string,
    depth: number,
    multiPv: number = 3,
    signal?: AbortSignal
  ): Promise<PositionEval> {
    await this.init();
    if (!this.worker) throw new Error('Stockfish worker terminated');
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');

    this.busy = true;
    const sideToMove = (fen.split(' ')[1] === 'b' ? 'b' : 'w') as 'w' | 'b';
    const linesByPv = new Map<number, EngineLine>();
    let maxDepth = 0;

    return new Promise<PositionEval>((resolve, reject) => {
      let settled = false;

      const cleanup = () => {
        this.listeners.delete(onLine);
        signal?.removeEventListener('abort', onAbort);
        this.currentAbort = null;
        this.busy = false;
      };

      const onAbort = () => {
        if (settled) return;
        settled = true;
        this.worker?.postMessage('stop');
        cleanup();
        reject(new DOMException('Aborted', 'AbortError'));
      };

      this.currentAbort = onAbort;
      signal?.addEventListener('abort', onAbort);

      const onLine = (line: string) => {
        if (settled) return;
        const parsed = parseUciInfoLine(line, sideToMove);
        if (parsed) {
          const existing = linesByPv.get(parsed.multipv);
          if (!existing || parsed.depth >= existing.depth) {
            linesByPv.set(parsed.multipv, parsed);
          }
          if (parsed.depth > maxDepth) maxDepth = parsed.depth;
          return;
        }

        if (line.startsWith('bestmove')) {
          settled = true;
          const bestMatch = /^bestmove\s+(\S+)/.exec(line);
          const bestMoveUci =
            bestMatch && bestMatch[1] !== '(none)' ? bestMatch[1] : null;
          const sortedLines = Array.from(linesByPv.values()).sort(
            (a, b) => a.multipv - b.multipv
          );
          cleanup();
          resolve({
            fen,
            depth: maxDepth || depth,
            lines: sortedLines,
            bestMoveUci: bestMoveUci ?? sortedLines[0]?.pv[0] ?? null,
            source: 'stockfish',
          });
        }
      };

      this.listeners.add(onLine);
      this.worker!.postMessage(`setoption name MultiPV value ${multiPv}`);
      this.worker!.postMessage(`position fen ${fen}`);
      this.worker!.postMessage(`go depth ${depth}`);
    });
  }

  /**
   * Streams continuous MultiPV analysis for live interactive exploration.
   */
  async startLiveAnalysis(
    fen: string,
    targetDepth: number,
    multiPv: number,
    onUpdate: (lines: EngineLine[], depth: number) => void
  ): Promise<() => void> {
    await this.init();
    if (!this.worker) return () => {};

    // Stop any previous live search
    this.stopCurrent();

    const sideToMove = (fen.split(' ')[1] === 'b' ? 'b' : 'w') as 'w' | 'b';
    const linesByPv = new Map<number, EngineLine>();
    let bestDepth = 0;
    let active = true;

    const onLine = (line: string) => {
      if (!active) return;
      const parsed = parseUciInfoLine(line, sideToMove);
      if (parsed) {
        const existing = linesByPv.get(parsed.multipv);
        if (!existing || parsed.depth >= existing.depth) {
          linesByPv.set(parsed.multipv, parsed);
        }
        if (parsed.depth > bestDepth) bestDepth = parsed.depth;
        const sorted = Array.from(linesByPv.values()).sort(
          (a, b) => a.multipv - b.multipv
        );
        onUpdate(sorted, bestDepth);
      }
    };

    this.listeners.add(onLine);
    this.currentAbort = () => {
      active = false;
      this.listeners.delete(onLine);
      this.worker?.postMessage('stop');
    };

    this.worker.postMessage('stop');
    this.worker.postMessage(`setoption name MultiPV value ${multiPv}`);
    this.worker.postMessage(`position fen ${fen}`);
    this.worker.postMessage(`go depth ${targetDepth}`);

    return () => {
      if (active) {
        active = false;
        this.listeners.delete(onLine);
        this.worker?.postMessage('stop');
      }
    };
  }

  stopCurrent(): void {
    if (this.currentAbort) {
      this.currentAbort();
      this.currentAbort = null;
    }
  }

  terminate(): void {
    this.stopCurrent();
    this.listeners.clear();
    this.worker?.terminate();
    this.worker = null;
    this.readyPromise = null;
  }
}

/**
 * Parallel pool of Stockfish 19 Lite WASM workers for fast full-game reviews.
 */
export class StockfishPool {
  private workers: StockfishEngineWorker[] = [];

  async ensureSize(count: number): Promise<void> {
    const safeCount = Math.max(1, Math.min(4, count));
    while (this.workers.length < safeCount) {
      this.workers.push(new StockfishEngineWorker());
    }
    while (this.workers.length > safeCount) {
      const removed = this.workers.pop();
      removed?.terminate();
    }
    await Promise.all(this.workers.map((w) => w.init()));
  }

  async evaluateBatch(
    fens: string[],
    depth: number,
    multiPv: number,
    workerCount: number,
    onResult: (fen: string, result: PositionEval) => void,
    signal?: AbortSignal
  ): Promise<Map<string, PositionEval>> {
    await this.ensureSize(workerCount);
    const results = new Map<string, PositionEval>();
    let nextIndex = 0;

    const runWorker = async (worker: StockfishEngineWorker) => {
      while (nextIndex < fens.length) {
        if (signal?.aborted) {
          throw new DOMException('Aborted', 'AbortError');
        }
        const idx = nextIndex++;
        const fen = fens[idx];
        const res = await worker.evaluate(fen, depth, multiPv, signal);
        results.set(fen, res);
        onResult(fen, res);
      }
    };

    await Promise.all(this.workers.map((w) => runWorker(w)));
    return results;
  }

  terminateAll(): void {
    for (const w of this.workers) {
      w.terminate();
    }
    this.workers = [];
  }
}
