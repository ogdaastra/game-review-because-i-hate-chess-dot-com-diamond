import {
  BookMarked,
  ClipboardPaste,
  Globe,
  History,
  Loader2,
  Play,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import React, { useState } from 'react';
import { SAMPLE_GAMES } from '../data/sampleGames';
import { fetchChessComUserGames } from '../engine/chesscomApi';
import type { SavedGameSummary } from '../engine/historyStore';
import { fetchLichessUserGames } from '../engine/lichessApi';
import type { RemoteGameItem } from '../types/chess';

interface ImportModalProps {
  open: boolean;
  canClose: boolean;
  lichessToken: string;
  history: SavedGameSummary[];
  onClearHistory: () => void;
  onClose: () => void;
  onSubmitPgn: (pgn: string) => void;
}

type ImportTab = 'pgn' | 'chesscom' | 'lichess' | 'samples' | 'recent';

export const ImportModal: React.FC<ImportModalProps> = ({
  open,
  canClose,
  lichessToken,
  history,
  onClearHistory,
  onClose,
  onSubmitPgn,
}) => {
  const [tab, setTab] = useState<ImportTab>('pgn');
  const [pgnText, setPgnText] = useState('');
  const [pgnError, setPgnError] = useState<string | null>(null);

  const [chessComUser, setChessComUser] = useState('');
  const [lichessUser, setLichessUser] = useState('');
  const [remoteGames, setRemoteGames] = useState<RemoteGameItem[]>([]);
  const [loadingRemote, setLoadingRemote] = useState(false);
  const [remoteError, setRemoteError] = useState<string | null>(null);

  if (!open) return null;

  const handlePgnSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!pgnText.trim()) {
      setPgnError('Paste a PGN, move list (e.g. 1. e4 e5 2. Nf3...), or FEN first.');
      return;
    }
    setPgnError(null);
    onSubmitPgn(pgnText);
  };

  const handleFetchChessCom = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoadingRemote(true);
    setRemoteError(null);
    setRemoteGames([]);
    try {
      const games = await fetchChessComUserGames(chessComUser, 20);
      if (games.length === 0) {
        setRemoteError(`No standard chess games found for "${chessComUser}".`);
      }
      setRemoteGames(games);
    } catch (err) {
      setRemoteError(err instanceof Error ? err.message : 'Failed to fetch games.');
    } finally {
      setLoadingRemote(false);
    }
  };

  const handleFetchLichess = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoadingRemote(true);
    setRemoteError(null);
    setRemoteGames([]);
    try {
      const games = await fetchLichessUserGames(lichessUser, 20, lichessToken);
      if (games.length === 0) {
        setRemoteError(`No public games found for "${lichessUser}".`);
      }
      setRemoteGames(games);
    } catch (err) {
      setRemoteError(err instanceof Error ? err.message : 'Failed to fetch games.');
    } finally {
      setLoadingRemote(false);
    }
  };

  return (
    <div
      className="modal-backdrop"
      onClick={() => canClose && onClose()}
      role="dialog"
      aria-modal="true"
      aria-label="Import Chess Game"
    >
      <div className="modal-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div>
            <h2 className="modal-title">Review a Chess Game</h2>
            <p className="modal-subtitle">
              Free unlimited Stockfish 19 review — paste any PGN, pull directly from Chess.com or Lichess, or test an iconic game.
            </p>
          </div>
          {canClose && (
            <button
              type="button"
              className="icon-btn"
              onClick={onClose}
              aria-label="Close modal"
            >
              <X size={18} />
            </button>
          )}
        </div>

        <div className="modal-tabs">
          <button
            type="button"
            className={`modal-tab ${tab === 'pgn' ? 'is-active' : ''}`}
            onClick={() => setTab('pgn')}
          >
            <ClipboardPaste size={15} />
            Paste PGN
          </button>
          <button
            type="button"
            className={`modal-tab ${tab === 'chesscom' ? 'is-active' : ''}`}
            onClick={() => {
              setTab('chesscom');
              setRemoteGames([]);
              setRemoteError(null);
            }}
          >
            <Globe size={15} />
            Chess.com
          </button>
          <button
            type="button"
            className={`modal-tab ${tab === 'lichess' ? 'is-active' : ''}`}
            onClick={() => {
              setTab('lichess');
              setRemoteGames([]);
              setRemoteError(null);
            }}
          >
            <Globe size={15} />
            Lichess
          </button>
          <button
            type="button"
            className={`modal-tab ${tab === 'samples' ? 'is-active' : ''}`}
            onClick={() => setTab('samples')}
          >
            <BookMarked size={15} />
            Classics
          </button>
          <button
            type="button"
            className={`modal-tab ${tab === 'recent' ? 'is-active' : ''}`}
            onClick={() => setTab('recent')}
          >
            <History size={15} />
            Recent ({history.length})
          </button>
        </div>

        <div className="modal-body">
          {tab === 'pgn' && (
            <form onSubmit={handlePgnSubmit} className="import-pgn-form">
              <textarea
                id="pgn-input-textarea"
                className="pgn-textarea mono"
                rows={9}
                placeholder={`Paste PGN from Chess.com / Lichess, a raw move list, or a FEN...\n\nExample:\n1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. c3 Nf6 5. d4 exd4...`}
                value={pgnText}
                onChange={(e) => {
                  setPgnText(e.target.value);
                  setPgnError(null);
                }}
              />
              {pgnError && <div className="form-error">{pgnError}</div>}

              <div className="import-footer">
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => setPgnText(SAMPLE_GAMES[0].pgn)}
                >
                  Load Opera Game Example
                </button>
                <button
                  type="submit"
                  id="start-review-btn"
                  className="btn btn-accent"
                >
                  <Play size={15} />
                  Run Stockfish 19 Review
                </button>
              </div>
            </form>
          )}

          {tab === 'chesscom' && (
            <div className="remote-import-box">
              <form onSubmit={handleFetchChessCom} className="username-search-row">
                <input
                  type="text"
                  className="text-input"
                  placeholder="Chess.com username (e.g. Hikaru, MagnusCarlsen, or yours)"
                  value={chessComUser}
                  onChange={(e) => setChessComUser(e.target.value)}
                />
                <button
                  type="submit"
                  className="btn btn-accent"
                  disabled={loadingRemote || !chessComUser.trim()}
                >
                  {loadingRemote ? (
                    <Loader2 size={15} className="spin" />
                  ) : (
                    <Search size={15} />
                  )}
                  Fetch Games
                </button>
              </form>
              <p className="remote-hint">
                Uses Chess.com&apos;s free Public API — no account login or API key required.
              </p>
              {remoteError && <div className="form-error">{remoteError}</div>}
              {remoteGames.length > 0 && (
                <div className="remote-games-list">
                  {remoteGames.map((g) => (
                    <button
                      key={g.id}
                      type="button"
                      className="remote-game-row"
                      onClick={() => onSubmitPgn(g.pgn)}
                    >
                      <div className="remote-game-players">
                        <span>
                          <strong>{g.white}</strong>
                          {g.whiteElo ? ` (${g.whiteElo})` : ''} vs{' '}
                          <strong>{g.black}</strong>
                          {g.blackElo ? ` (${g.blackElo})` : ''}
                        </span>
                        <span className="remote-game-meta mono">
                          {g.timeClass} · {g.date}
                        </span>
                      </div>
                      <span className="remote-result-pill mono">{g.result}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {tab === 'lichess' && (
            <div className="remote-import-box">
              <form onSubmit={handleFetchLichess} className="username-search-row">
                <input
                  type="text"
                  className="text-input"
                  placeholder="Lichess username (e.g. DrNykterstein or yours)"
                  value={lichessUser}
                  onChange={(e) => setLichessUser(e.target.value)}
                />
                <button
                  type="submit"
                  className="btn btn-accent"
                  disabled={loadingRemote || !lichessUser.trim()}
                >
                  {loadingRemote ? (
                    <Loader2 size={15} className="spin" />
                  ) : (
                    <Search size={15} />
                  )}
                  Fetch Games
                </button>
              </form>
              <p className="remote-hint">
                Works without an API key (20 games/sec). Add an optional Personal Access Token in Quotas &amp; Rules for higher limits.
              </p>
              {remoteError && <div className="form-error">{remoteError}</div>}
              {remoteGames.length > 0 && (
                <div className="remote-games-list">
                  {remoteGames.map((g) => (
                    <button
                      key={g.id}
                      type="button"
                      className="remote-game-row"
                      onClick={() => onSubmitPgn(g.pgn)}
                    >
                      <div className="remote-game-players">
                        <span>
                          <strong>{g.white}</strong>
                          {g.whiteElo ? ` (${g.whiteElo})` : ''} vs{' '}
                          <strong>{g.black}</strong>
                          {g.blackElo ? ` (${g.blackElo})` : ''}
                        </span>
                        <span className="remote-game-meta mono">
                          {g.timeClass} · {g.date}
                        </span>
                      </div>
                      <span className="remote-result-pill mono">{g.result}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {tab === 'samples' && (
            <div className="sample-games-grid">
              {SAMPLE_GAMES.map((sample) => (
                <button
                  key={sample.id}
                  type="button"
                  className="sample-game-card"
                  onClick={() => onSubmitPgn(sample.pgn)}
                >
                  <div className="sample-card-top">
                    <span className="sample-title">{sample.title}</span>
                    <span className="sample-tag mono">{sample.tag}</span>
                  </div>
                  <span className="sample-subtitle">{sample.subtitle}</span>
                </button>
              ))}
            </div>
          )}

          {tab === 'recent' && (
            <div className="remote-import-box">
              {history.length === 0 ? (
                <p className="remote-hint">
                  No saved reviews yet. Every game you analyze is saved here automatically.
                </p>
              ) : (
                <>
                  <div className="history-header-row">
                    <span className="remote-hint">
                      Stored locally in your browser (syncs to Firebase Firestore if configured).
                    </span>
                    <button
                      type="button"
                      className="btn btn-xs btn-ghost"
                      onClick={onClearHistory}
                    >
                      <Trash2 size={12} />
                      Clear
                    </button>
                  </div>
                  <div className="remote-games-list">
                    {history.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        className="remote-game-row"
                        onClick={() => onSubmitPgn(item.pgn)}
                      >
                        <div className="remote-game-players">
                          <span>
                            <strong>{item.white}</strong> ({item.whiteAccuracy.toFixed(1)}%) vs{' '}
                            <strong>{item.black}</strong> ({item.blackAccuracy.toFixed(1)}%)
                          </span>
                          <span className="remote-game-meta mono">
                            {item.opening}
                            {item.brilliants > 0 ? ` · ${item.brilliants} !!` : ''}
                            {item.blunders > 0 ? ` · ${item.blunders} ??` : ''}
                          </span>
                        </div>
                        <span className="remote-result-pill mono">{item.result}</span>
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
