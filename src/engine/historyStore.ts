import type { GameReview } from '../types/chess';

export interface SavedGameSummary {
  id: string;
  white: string;
  black: string;
  whiteAccuracy: number;
  blackAccuracy: number;
  result: string;
  opening: string;
  brilliants: number;
  blunders: number;
  analyzedAt: number;
  pgn: string;
}

const HISTORY_KEY = 'openreview_history_v1';
const MAX_SAVED = 25;

export function loadSavedHistory(): SavedGameSummary[] {
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as SavedGameSummary[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

/**
 * Saves a completed review locally (localStorage) and optionally syncs metadata
 * to Firebase Firestore via REST API when VITE_FIREBASE_PROJECT_ID and VITE_FIREBASE_API_KEY are set.
 */
export function saveReviewToHistory(review: GameReview): SavedGameSummary[] {
  const entry: SavedGameSummary = {
    id: review.id,
    white: review.white.name,
    black: review.black.name,
    whiteAccuracy: review.white.accuracy,
    blackAccuracy: review.black.accuracy,
    result: review.headers.Result || '*',
    opening: review.opening
      ? `${review.opening.eco ? `${review.opening.eco} ` : ''}${review.opening.name}`
      : 'Custom Game',
    brilliants: review.white.counts.brilliant + review.black.counts.brilliant,
    blunders: review.white.counts.blunder + review.black.counts.blunder,
    analyzedAt: review.analyzedAt,
    pgn: review.rawPgn,
  };

  const existing = loadSavedHistory().filter((item) => item.pgn !== entry.pgn);
  const updated = [entry, ...existing].slice(0, MAX_SAVED);

  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(updated));
  } catch {
    // ignore localStorage quota errors
  }

  // Optional zero-bloat Firebase Firestore sync when Firebase env vars are configured
  const fbProjectId = import.meta.env?.VITE_FIREBASE_PROJECT_ID as string | undefined;
  const fbApiKey = import.meta.env?.VITE_FIREBASE_API_KEY as string | undefined;
  if (fbProjectId && fbApiKey) {
    void syncSummaryToFirestore(fbProjectId, fbApiKey, entry);
  }

  return updated;
}

export function clearSavedHistory(): void {
  try {
    localStorage.removeItem(HISTORY_KEY);
  } catch {
    // ignore
  }
}

async function syncSummaryToFirestore(
  projectId: string,
  apiKey: string,
  entry: SavedGameSummary
): Promise<void> {
  try {
    const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      projectId
    )}/databases/(default)/documents/game_reviews?key=${encodeURIComponent(apiKey)}`;

    await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fields: {
          white: { stringValue: entry.white },
          black: { stringValue: entry.black },
          whiteAccuracy: { doubleValue: entry.whiteAccuracy },
          blackAccuracy: { doubleValue: entry.blackAccuracy },
          result: { stringValue: entry.result },
          opening: { stringValue: entry.opening },
          brilliants: { integerValue: String(entry.brilliants) },
          blunders: { integerValue: String(entry.blunders) },
          analyzedAt: { integerValue: String(entry.analyzedAt) },
          pgn: { stringValue: entry.pgn },
        },
      }),
    });
  } catch {
    // non-fatal cloud sync error; local history remains authoritative
  }
}
