export interface OpeningEntry {
  eco: string;
  name: string;
  moves: string; // space-separated SAN moves, e.g. "e4 e5 Nf3 Nc6 Bb5"
}

export interface OpeningBook {
  /** Exact move-sequence key -> OpeningEntry */
  byMoveSeq: Map<string, OpeningEntry>;
  /** All prefixes of known ECO opening sequences (for Book move detection) */
  validPrefixes: Set<string>;
}

let cachedBookPromise: Promise<OpeningBook> | null = null;

function buildBook(raw: [string, string, string][]): OpeningBook {
  const byMoveSeq = new Map<string, OpeningEntry>();
  const validPrefixes = new Set<string>();

  for (const [eco, name, moves] of raw) {
    const trimmed = moves.trim();
    if (!trimmed) continue;
    byMoveSeq.set(trimmed, { eco, name, moves: trimmed });

    // Record every prefix so intermediate plies leading into an ECO line count as Book
    const tokens = trimmed.split(' ');
    let prefix = '';
    for (let i = 0; i < tokens.length; i++) {
      prefix = i === 0 ? tokens[i] : `${prefix} ${tokens[i]}`;
      validPrefixes.add(prefix);
    }
  }

  return { byMoveSeq, validPrefixes };
}

/**
 * Loads the bundled 3,865-line offline ECO opening database from /data/openings.json.
 * Zero API calls, zero quota limits.
 */
export async function loadOpeningBook(): Promise<OpeningBook> {
  if (!cachedBookPromise) {
    const base =
      typeof import.meta !== 'undefined' && import.meta.env?.BASE_URL
        ? import.meta.env.BASE_URL
        : '/';
    cachedBookPromise = fetch(`${base}data/openings.json`)
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json() as Promise<[string, string, string][]>;
      })
      .then((rows) => buildBook(rows))
      .catch(() => ({
        byMoveSeq: new Map<string, OpeningEntry>(),
        validPrefixes: new Set<string>(),
      }));
  }
  return cachedBookPromise;
}

/**
 * Creates an OpeningBook synchronously from preloaded rows (useful in tests).
 */
export function createOpeningBookFromRows(
  rows: [string, string, string][]
): OpeningBook {
  return buildBook(rows);
}

/**
 * Matches a game's SAN move list against the ECO opening book.
 * Returns:
 *  - `opening`: the deepest named ECO opening reached in the game
 *  - `bookPlies`: Set of 1-indexed plies that are established book theory
 *  - `plyOpening`: Map of ply -> OpeningEntry when an opening name applies
 */
export function matchGameOpenings(
  sans: string[],
  book: OpeningBook,
  maxBookPly: number = 20
): {
  opening: { eco: string; name: string } | null;
  bookPlies: Set<number>;
  plyOpening: Map<number, OpeningEntry>;
} {
  const bookPlies = new Set<number>();
  const plyOpening = new Map<number, OpeningEntry>();
  let latestOpening: OpeningEntry | null = null;
  let stillInBook = true;
  let seq = '';

  for (let i = 0; i < sans.length; i++) {
    const ply = i + 1;
    // Strip check/mate symbols (+/#) only if needed; ECO TSV keeps standard SAN with +
    const san = sans[i];
    seq = i === 0 ? san : `${seq} ${san}`;

    const exact = book.byMoveSeq.get(seq);
    if (exact) {
      latestOpening = exact;
      plyOpening.set(ply, exact);
    }

    if (stillInBook && ply <= maxBookPly) {
      if (book.validPrefixes.has(seq)) {
        bookPlies.add(ply);
        if (latestOpening && !plyOpening.has(ply)) {
          plyOpening.set(ply, latestOpening);
        }
      } else {
        stillInBook = false;
      }
    }
  }

  return {
    opening: latestOpening
      ? { eco: latestOpening.eco, name: latestOpening.name }
      : null,
    bookPlies,
    plyOpening,
  };
}
