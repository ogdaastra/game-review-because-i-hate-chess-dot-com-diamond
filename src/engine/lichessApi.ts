import type { EngineLine, PositionEval, RemoteGameItem, Score } from '../types/chess';

let rateLimitedUntil = 0;

interface LichessCloudEvalResponse {
  fen: string;
  knodes: number;
  depth: number;
  pvs: Array<{
    moves: string;
    cp?: number;
    mate?: number;
  }>;
}

/**
 * Queries Lichess Cloud Eval (pre-computed Stockfish depth 40–60 database).
 * Note: Lichess returns scores ALREADY from White's perspective!
 * Automatically backs off on HTTP 429 and returns null so local Stockfish 19 takes over seamlessly.
 */
export async function fetchLichessCloudEval(
  fen: string,
  multiPv: number = 3,
  token?: string,
  signal?: AbortSignal
): Promise<PositionEval | null> {
  if (Date.now() < rateLimitedUntil) {
    return null;
  }

  const params = new URLSearchParams({
    fen,
    multiPv: String(multiPv),
  });
  const headers: Record<string, string> = {
    Accept: 'application/json',
  };
  if (token?.trim()) {
    headers.Authorization = `Bearer ${token.trim()}`;
  }

  try {
    const res = await fetch(
      `https://lichess.org/api/cloud-eval?${params.toString()}`,
      { headers, signal }
    );

    if (res.status === 429) {
      // Lichess API Tips: pause for 60 seconds after receiving HTTP 429
      rateLimitedUntil = Date.now() + 60_000;
      return null;
    }

    if (!res.ok) {
      // 404 simply means position is not in Lichess cloud cache
      return null;
    }

    const data = (await res.json()) as LichessCloudEvalResponse;
    if (!data.pvs || data.pvs.length === 0) return null;

    const lines: EngineLine[] = data.pvs.map((pvItem, idx) => {
      const score: Score =
        typeof pvItem.mate === 'number'
          ? { cp: null, mate: pvItem.mate }
          : { cp: pvItem.cp ?? 0, mate: null };
      const pvMoves = pvItem.moves.trim().split(/\s+/).filter(Boolean);
      return {
        multipv: idx + 1,
        depth: data.depth,
        score,
        pv: pvMoves,
      };
    });

    return {
      fen,
      depth: data.depth,
      lines,
      bestMoveUci: lines[0]?.pv[0] ?? null,
      source: 'lichess-cloud',
    };
  } catch {
    return null;
  }
}

export function isLichessCloudRateLimited(): boolean {
  return Date.now() < rateLimitedUntil;
}

interface LichessGameNdjson {
  id: string;
  speed?: string;
  createdAt?: number;
  status?: string;
  winner?: 'white' | 'black';
  players?: {
    white?: { user?: { name?: string }; rating?: number };
    black?: { user?: { name?: string }; rating?: number };
  };
  pgn?: string;
}

/**
 * Fetches recent games for a Lichess username.
 * Quota: 20 games/sec unauthenticated, 30–60 games/sec with Personal Access Token.
 */
export async function fetchLichessUserGames(
  username: string,
  max: number = 15,
  token?: string
): Promise<RemoteGameItem[]> {
  const cleanUser = username.trim();
  if (!cleanUser) throw new Error('Enter a Lichess username.');

  const headers: Record<string, string> = {
    Accept: 'application/x-ndjson',
  };
  if (token?.trim()) {
    headers.Authorization = `Bearer ${token.trim()}`;
  }

  const url = `https://lichess.org/api/games/user/${encodeURIComponent(
    cleanUser
  )}?max=${max}&pgnInJson=true&clocks=true&opening=true`;

  const res = await fetch(url, { headers });
  if (res.status === 404) {
    throw new Error(`Lichess player "${cleanUser}" not found.`);
  }
  if (res.status === 429) {
    throw new Error(
      'Lichess API rate limit hit (HTTP 429). Wait 60 seconds or add a Lichess Personal Access Token in Quotas & Rules.'
    );
  }
  if (!res.ok) {
    throw new Error(`Lichess API returned HTTP ${res.status}.`);
  }

  const text = await res.text();
  const lines = text.split('\n').filter((l) => l.trim().length > 0);
  const items: RemoteGameItem[] = [];

  for (const line of lines) {
    try {
      const g = JSON.parse(line) as LichessGameNdjson;
      if (!g.pgn) continue;
      const white = g.players?.white?.user?.name || 'Anonymous';
      const black = g.players?.black?.user?.name || 'Anonymous';
      const result =
        g.winner === 'white'
          ? '1-0'
          : g.winner === 'black'
            ? '0-1'
            : g.status === 'draw' || g.status === 'stalemate'
              ? '1/2-1/2'
              : '*';
      const dateStr = g.createdAt
        ? new Date(g.createdAt).toISOString().slice(0, 10)
        : '';

      items.push({
        id: `lichess-${g.id}`,
        source: 'lichess',
        white,
        whiteElo: g.players?.white?.rating,
        black,
        blackElo: g.players?.black?.rating,
        result,
        timeClass: g.speed || 'rapid',
        date: dateStr,
        pgn: g.pgn,
        url: `https://lichess.org/${g.id}`,
      });
    } catch {
      // skip malformed ndjson line
    }
  }

  return items;
}
