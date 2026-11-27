import type { RemoteGameItem } from '../types/chess';

interface ChessComArchivesResponse {
  archives: string[];
}

interface ChessComGame {
  url: string;
  pgn?: string;
  time_class?: string;
  end_time?: number;
  rated?: boolean;
  rules?: string;
  white: {
    username: string;
    rating?: number;
    result?: string;
  };
  black: {
    username: string;
    rating?: number;
    result?: string;
  };
}

interface ChessComMonthlyGamesResponse {
  games: ChessComGame[];
}

function deriveResult(whiteResult?: string, blackResult?: string): string {
  if (whiteResult === 'win') return '1-0';
  if (blackResult === 'win') return '0-1';
  if (
    whiteResult &&
    ['agreed', 'repetition', 'stalemate', 'insufficient', '50move', 'timevsinsufficient'].includes(
      whiteResult
    )
  ) {
    return '1/2-1/2';
  }
  return '*';
}

/**
 * Fetches recent standard chess games directly from Chess.com's Public API.
 * Completely free, no API key required, CORS-enabled.
 */
export async function fetchChessComUserGames(
  username: string,
  max: number = 20
): Promise<RemoteGameItem[]> {
  const cleanUser = username.trim().toLowerCase();
  if (!cleanUser) throw new Error('Enter a Chess.com username.');

  const archivesRes = await fetch(
    `https://api.chess.com/pub/player/${encodeURIComponent(
      cleanUser
    )}/games/archives`
  );

  if (archivesRes.status === 404) {
    throw new Error(`Chess.com player "${username.trim()}" not found.`);
  }
  if (archivesRes.status === 429) {
    throw new Error('Chess.com PubAPI rate limit hit. Please wait a few seconds.');
  }
  if (!archivesRes.ok) {
    throw new Error(`Chess.com API returned HTTP ${archivesRes.status}.`);
  }

  const { archives } = (await archivesRes.json()) as ChessComArchivesResponse;
  if (!archives || archives.length === 0) {
    return [];
  }

  const collected: RemoteGameItem[] = [];

  // Pull sequentially from the most recent monthly archives (respecting PubAPI serial recommendation)
  for (let i = archives.length - 1; i >= 0 && collected.length < max; i--) {
    const monthRes = await fetch(archives[i]);
    if (!monthRes.ok) continue;
    const data = (await monthRes.json()) as ChessComMonthlyGamesResponse;
    const games = [...(data.games || [])].reverse();

    for (const g of games) {
      if (collected.length >= max) break;
      if (!g.pgn || (g.rules && g.rules !== 'chess')) continue;

      const dateStr = g.end_time
        ? new Date(g.end_time * 1000).toISOString().slice(0, 10)
        : '';

      collected.push({
        id: `chesscom-${g.url}`,
        source: 'chess.com',
        white: g.white.username,
        whiteElo: g.white.rating,
        black: g.black.username,
        blackElo: g.black.rating,
        result: deriveResult(g.white.result, g.black.result),
        timeClass: g.time_class || 'rapid',
        date: dateStr,
        pgn: g.pgn,
        url: g.url,
      });
    }
  }

  return collected;
}
