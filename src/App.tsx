import { Chess } from 'chess.js';
import {
  ChevronFirst,
  ChevronLast,
  ChevronLeft,
  ChevronRight,
  Compass,
  FilePlus2,
  FlipVertical2,
  ListOrdered,
  Pause,
  Play,
  Repeat,
  ShieldCheck,
  Sliders,
  Sparkles,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { type BoardArrow, Chessboard } from './components/Chessboard';
import { ChessPieceSvg } from './components/ChessPieces';
import { CoachCard } from './components/CoachCard';
import { EngineLinesPanel } from './components/EngineLinesPanel';
import { EvalBar } from './components/EvalBar';
import { ImportModal } from './components/ImportModal';
import { MoveList } from './components/MoveList';
import { QuotasAndRules } from './components/QuotasAndRules';
import {
  RetryDrill,
  type RetryFeedback,
} from './components/RetryDrill';
import { ReviewSummary } from './components/ReviewSummary';
import { SAMPLE_GAMES } from './data/sampleGames';
import {
  DEFAULT_THRESHOLDS,
  scoreToExpectedPoints,
} from './engine/accuracy';
import { getDrillMistakes } from './engine/drill';
import { explainMoveWithGemini } from './engine/geminiCoach';
import {
  clearSavedHistory,
  loadSavedHistory,
  saveReviewToHistory,
  type SavedGameSummary,
} from './engine/historyStore';
import { computeMaterialState, parseGameInput } from './engine/pgnParser';
import { reclassifyGameReview, runGameReview } from './engine/reviewPipeline';
import {
  StockfishEngineWorker,
  StockfishPool,
} from './engine/stockfishWorker';
import type {
  ClassificationThresholds,
  Color,
  EngineLine,
  GameReview,
  MoveClassification,
  ParsedGame,
  ReviewedMove,
  ReviewProgress,
  ReviewSettings,
  Score,
} from './types/chess';
import { playMoveSound } from './utils/sounds';

type RightTab = 'review' | 'moves' | 'retry' | 'quotas';

const STORAGE_KEY = 'openreview_settings_v1';

function loadInitialSettings(): ReviewSettings {
  const defaultWorkers =
    typeof navigator !== 'undefined' && navigator.hardwareConcurrency
      ? Math.min(3, Math.max(1, Math.floor(navigator.hardwareConcurrency / 2)))
      : 2;

  const defaults: ReviewSettings = {
    depth: 14,
    workers: defaultWorkers,
    useLichessCloud: false,
    lichessToken: '',
    geminiApiKey: '',
    showBestArrow: true,
    soundEnabled: true,
    boardTheme: 'tournament',
    thresholds: DEFAULT_THRESHOLDS,
  };

  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<ReviewSettings>;
    return {
      ...defaults,
      ...parsed,
      thresholds: {
        ...DEFAULT_THRESHOLDS,
        ...(parsed.thresholds ?? {}),
      },
    };
  } catch {
    return defaults;
  }
}

export function App() {
  const [settings, setSettings] = useState<ReviewSettings>(loadInitialSettings);
  const [parsedGame, setParsedGame] = useState<ParsedGame | null>(null);
  const [review, setReview] = useState<GameReview | null>(null);
  const [history, setHistory] = useState<SavedGameSummary[]>(loadSavedHistory);
  const [progress, setProgress] = useState<ReviewProgress | null>(null);
  const [analysisError, setAnalysisError] = useState<string | null>(null);

  const [aiCache, setAiCache] = useState<Record<string, string>>({});
  const [aiLoadingKey, setAiLoadingKey] = useState<string | null>(null);
  const [aiError, setAiError] = useState<{ key: string; message: string } | null>(null);

  const [currentPly, setCurrentPly] = useState<number>(0);
  const [flipped, setFlipped] = useState<boolean>(false);
  const [activeTab, setActiveTab] = useState<RightTab>('review');
  const [importOpen, setImportOpen] = useState<boolean>(false);
  const [isAutoplaying, setIsAutoplaying] = useState<boolean>(false);
  const [showingBestLine, setShowingBestLine] = useState<boolean>(false);

  // Sandbox exploration state
  const [sandboxFen, setSandboxFen] = useState<string | null>(null);
  const [sandboxLastMove, setSandboxLastMove] = useState<{
    from: string;
    to: string;
  } | null>(null);

  // Live Stockfish continuous analyzer state (keyed by FEN for zero stale flicker)
  const [liveEnabled, setLiveEnabled] = useState<boolean>(false);
  const [liveResult, setLiveResult] = useState<{
    fen: string;
    lines: EngineLine[];
    depth: number;
    done: boolean;
  } | null>(null);

  // Retry Mistakes drill state
  const [drillSide, setDrillSide] = useState<'both' | Color>('both');
  const [drillIndex, setDrillIndex] = useState<number>(0);
  const [drillSolved, setDrillSolved] = useState<Set<number>>(new Set());
  const [drillFeedback, setDrillFeedback] = useState<RetryFeedback>({
    status: 'idle',
    message: '',
  });
  const [drillHint, setDrillHint] = useState<boolean>(false);
  const [drillPreviewFen, setDrillPreviewFen] = useState<string | null>(null);
  const [drillPreviewMove, setDrillPreviewMove] = useState<{
    from: string;
    to: string;
  } | null>(null);

  // Workers & AbortController refs
  const poolRef = useRef<StockfishPool | null>(null);
  const liveWorkerRef = useRef<StockfishEngineWorker | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const settingsRef = useRef<ReviewSettings>(settings);

  // Sync settingsRef and persist settings
  useEffect(() => {
    settingsRef.current = settings;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
    } catch {
      // ignore storage quota errors
    }
  }, [settings]);

  const startReviewForPgn = useCallback(
    async (pgnText: string, overrideSettings?: ReviewSettings) => {
      const cfg = overrideSettings ?? settingsRef.current;
      let parsed: ParsedGame;
      try {
        parsed = parseGameInput(pgnText);
      } catch (err) {
        setAnalysisError(
          err instanceof Error ? err.message : 'Invalid PGN or FEN input.'
        );
        return;
      }

      // Cancel any running review
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      setAnalysisError(null);
      setAiError(null);
      setImportOpen(false);
      setParsedGame(parsed);
      setReview(null);
      setCurrentPly(0);
      setSandboxFen(null);
      setSandboxLastMove(null);
      setShowingBestLine(false);
      setIsAutoplaying(false);
      setDrillIndex(0);
      setDrillSolved(new Set());
      setDrillFeedback({ status: 'idle', message: '' });
      setDrillHint(false);
      setDrillPreviewFen(null);
      setDrillPreviewMove(null);

      if (!poolRef.current) {
        poolRef.current = new StockfishPool();
      }
      const activePool = poolRef.current;

      try {
        const result = await runGameReview(
          parsed,
          activePool,
          cfg,
          (prog) => {
            if (!controller.signal.aborted) {
              setProgress(prog);
            }
          },
          controller.signal
        );
        if (!controller.signal.aborted && abortRef.current === controller) {
          setReview(result);
          setProgress(null);
          if (result.moves.length > 0) {
            setHistory(saveReviewToHistory(result));
          }
          // For pure FEN positions, enable live deepening immediately
          if (parsed.moves.length === 0) {
            setLiveEnabled(true);
            setActiveTab('moves');
          }
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          if (abortRef.current === controller) {
            setProgress(null);
          }
          return;
        }
        if (abortRef.current === controller) {
          setProgress(null);
          setAnalysisError(
            err instanceof Error
              ? err.message
              : 'Stockfish engine encountered an error.'
          );
        }
      }
    },
    []
  );

  // Auto-load the iconic Opera Game on mount and cleanly tear down workers on unmount (StrictMode safe)
  useEffect(() => {
    const timer = window.setTimeout(() => {
      void startReviewForPgn(SAMPLE_GAMES[0].pgn);
    }, 0);
    return () => {
      window.clearTimeout(timer);
      abortRef.current?.abort();
      abortRef.current = null;
      poolRef.current?.terminateAll();
      poolRef.current = null;
      liveWorkerRef.current?.terminate();
      liveWorkerRef.current = null;
    };
  }, [startReviewForPgn]);

  const handleCancelAnalysis = () => {
    abortRef.current?.abort();
    setProgress(null);
  };

  // Active move object
  const activeReviewedMove = useMemo(() => {
    if (!review || currentPly <= 0) return null;
    return review.moves[currentPly - 1] ?? null;
  }, [review, currentPly]);

  const activeParsedMove = useMemo(() => {
    if (!parsedGame || currentPly <= 0) return null;
    return parsedGame.moves[currentPly - 1] ?? null;
  }, [parsedGame, currentPly]);

  // Retry drill mistakes list
  const drillMistakes = useMemo(
    () => (review ? getDrillMistakes(review, drillSide) : []),
    [review, drillSide]
  );
  const currentDrillMistake =
    activeTab === 'retry' ? drillMistakes[drillIndex] ?? null : null;

  // Compute displayed FEN, lastMove, badge, and arrows
  const boardView = useMemo(() => {
    const startFen =
      review?.initialFen ??
      parsedGame?.initialFen ??
      'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

    // Mode 1: Retry Drill tab active
    if (activeTab === 'retry' && currentDrillMistake) {
      const arrows: BoardArrow[] = [];
      if (
        (drillFeedback.status === 'revealed' ||
          drillFeedback.status === 'correct') &&
        currentDrillMistake.bestMoveUci
      ) {
        arrows.push({
          from: currentDrillMistake.bestMoveUci.slice(0, 2),
          to: currentDrillMistake.bestMoveUci.slice(2, 4),
          color: '#58a846',
          opacity: 0.88,
        });
      } else if (drillHint && currentDrillMistake.bestMoveUci) {
        // Subtle hint arrow pointing just from origin square or short indicator?
        // Actually show best move origin via lastMove highlight without giving destination away!
      }

      return {
        fen: drillPreviewFen ?? currentDrillMistake.fenBefore,
        lastMove:
          drillPreviewMove ??
          (drillHint && currentDrillMistake.bestMoveUci
            ? {
                from: currentDrillMistake.bestMoveUci.slice(0, 2),
                to: currentDrillMistake.bestMoveUci.slice(0, 2),
              }
            : null),
        classification: null as MoveClassification | null,
        classificationSquare: null as string | null,
        arrows,
        score: currentDrillMistake.evalBefore,
      };
    }

    // Mode 2: Sandbox custom exploration
    if (sandboxFen) {
      const matchedLive =
        liveResult && liveResult.fen === sandboxFen ? liveResult.lines : [];
      const arrows: BoardArrow[] = [];
      if (settings.showBestArrow && matchedLive[0]?.pv[0]) {
        const u = matchedLive[0].pv[0];
        arrows.push({
          from: u.slice(0, 2),
          to: u.slice(2, 4),
          color: '#26c2a3',
          opacity: 0.8,
        });
      }
      return {
        fen: sandboxFen,
        lastMove: sandboxLastMove,
        classification: null as MoveClassification | null,
        classificationSquare: null as string | null,
        arrows,
        score: matchedLive[0]?.score ?? { cp: 0, mate: null },
      };
    }

    // Mode 3: Previewing Coach "Show Best" continuation
    if (showingBestLine && activeReviewedMove?.bestMoveUci) {
      const uci = activeReviewedMove.bestMoveUci;
      let bestFen = activeReviewedMove.fenBefore;
      try {
        const tmp = new Chess(activeReviewedMove.fenBefore);
        tmp.move({
          from: uci.slice(0, 2),
          to: uci.slice(2, 4),
          promotion: uci.length > 4 ? uci[4] : undefined,
        });
        bestFen = tmp.fen();
      } catch {
        // fallback
      }
      return {
        fen: bestFen,
        lastMove: { from: uci.slice(0, 2), to: uci.slice(2, 4) },
        classification: 'best' as MoveClassification,
        classificationSquare: uci.slice(2, 4),
        arrows: [
          {
            from: uci.slice(0, 2),
            to: uci.slice(2, 4),
            color: '#58a846',
            opacity: 0.86,
          },
        ],
        score: activeReviewedMove.evalBefore,
      };
    }

    // Mode 4: Standard reviewed or unreviewed game position
    if (activeReviewedMove) {
      const matchedLive =
        liveEnabled && liveResult && liveResult.fen === activeReviewedMove.fenAfter
          ? liveResult.lines
          : [];
      const arrows: BoardArrow[] = [];
      const isSuboptimal =
        activeReviewedMove.classification === 'inaccuracy' ||
        activeReviewedMove.classification === 'mistake' ||
        activeReviewedMove.classification === 'miss' ||
        activeReviewedMove.classification === 'blunder';

      if (
        settings.showBestArrow &&
        isSuboptimal &&
        activeReviewedMove.bestMoveUci &&
        activeReviewedMove.bestMoveUci !== activeReviewedMove.uci
      ) {
        arrows.push({
          from: activeReviewedMove.bestMoveUci.slice(0, 2),
          to: activeReviewedMove.bestMoveUci.slice(2, 4),
          color: '#58a846',
          opacity: 0.82,
        });
      }

      return {
        fen: activeReviewedMove.fenAfter,
        lastMove: { from: activeReviewedMove.from, to: activeReviewedMove.to },
        classification: activeReviewedMove.classification,
        classificationSquare: activeReviewedMove.to,
        arrows,
        score: matchedLive[0] ? matchedLive[0].score : activeReviewedMove.evalAfter,
      };
    }

    if (activeParsedMove) {
      return {
        fen: activeParsedMove.fenAfter,
        lastMove: { from: activeParsedMove.from, to: activeParsedMove.to },
        classification: null as MoveClassification | null,
        classificationSquare: null as string | null,
        arrows: [] as BoardArrow[],
        score: { cp: 0, mate: null } as Score,
      };
    }

    // Starting position (ply 0)
    const startLive =
      liveEnabled && liveResult && liveResult.fen === startFen
        ? liveResult.lines
        : [];
    const startScore: Score =
      startLive[0]
        ? startLive[0].score
        : review?.moves[0]?.evalBefore ?? { cp: 20, mate: null };

    return {
      fen: startFen,
      lastMove: null,
      classification: null as MoveClassification | null,
      classificationSquare: null as string | null,
      arrows: [] as BoardArrow[],
      score: startScore,
    };
  }, [
    review,
    parsedGame,
    activeTab,
    currentDrillMistake,
    drillFeedback,
    drillHint,
    drillPreviewFen,
    drillPreviewMove,
    sandboxFen,
    sandboxLastMove,
    showingBestLine,
    activeReviewedMove,
    activeParsedMove,
    settings.showBestArrow,
    liveEnabled,
    liveResult,
  ]);

  const liveLines = useMemo(
    () => (liveResult && liveResult.fen === boardView.fen ? liveResult.lines : []),
    [liveResult, boardView.fen]
  );
  const liveDepth =
    liveResult && liveResult.fen === boardView.fen ? liveResult.depth : 0;
  const shouldRunLive =
    (Boolean(sandboxFen) || liveEnabled) && activeTab !== 'retry';
  const liveSearching =
    shouldRunLive &&
    (!liveResult || liveResult.fen !== boardView.fen || !liveResult.done);

  // Trigger Live Stockfish analyzer whenever in Sandbox OR Live Deepening is turned on
  useEffect(() => {
    if (!shouldRunLive) {
      liveWorkerRef.current?.stopCurrent();
      return;
    }

    if (!liveWorkerRef.current) {
      liveWorkerRef.current = new StockfishEngineWorker();
    }

    const fenToEval = boardView.fen;
    let cancelled = false;
    let stopFn: (() => void) | null = null;

    liveWorkerRef.current
      .startLiveAnalysis(fenToEval, 20, 3, (lines, depth) => {
        if (cancelled) return;
        setLiveResult({
          fen: fenToEval,
          lines,
          depth,
          done: depth >= 20,
        });
      })
      .then((stop) => {
        if (cancelled) stop();
        else stopFn = stop;
      })
      .catch(() => {
        if (!cancelled) {
          setLiveResult({ fen: fenToEval, lines: [], depth: 0, done: true });
        }
      });

    return () => {
      cancelled = true;
      stopFn?.();
    };
  }, [boardView.fen, shouldRunLive]);

  const totalPlies = parsedGame?.moves.length ?? 0;

  const goToPly = useCallback(
    (nextPly: number, withSound: boolean = true) => {
      const clamped = Math.max(0, Math.min(totalPlies, nextPly));
      setSandboxFen(null);
      setSandboxLastMove(null);
      setShowingBestLine(false);
      setCurrentPly(clamped);

      if (withSound && clamped > 0 && parsedGame) {
        const m = parsedGame.moves[clamped - 1];
        const rm = review?.moves[clamped - 1];
        if (m) {
          playMoveSound({
            enabled: settings.soundEnabled,
            captured: Boolean(m.captured),
            isCheck: m.isCheck,
            isCastle: m.flags.includes('k') || m.flags.includes('q'),
            classification: rm?.classification,
          });
        }
      }
    },
    [totalPlies, parsedGame, review, settings.soundEnabled]
  );

  // Autoplay interval
  useEffect(() => {
    if (!isAutoplaying || currentPly >= totalPlies) return;
    const nextPly = currentPly + 1;
    const timer = window.setTimeout(() => {
      goToPly(nextPly, true);
      if (nextPly >= totalPlies) {
        setIsAutoplaying(false);
      }
    }, 850);
    return () => window.clearTimeout(timer);
  }, [isAutoplaying, currentPly, totalPlies, goToPly]);

  // Global keyboard shortcuts (ArrowLeft, ArrowRight, ArrowUp, ArrowDown, F, Space)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (importOpen) {
        if (e.key === 'Escape' && parsedGame) setImportOpen(false);
        return;
      }

      if (e.key === 'ArrowRight') {
        e.preventDefault();
        setIsAutoplaying(false);
        if (activeTab === 'retry') setActiveTab('review');
        goToPly(currentPly + 1);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setIsAutoplaying(false);
        if (activeTab === 'retry') setActiveTab('review');
        goToPly(currentPly - 1);
      } else if (e.key === 'ArrowUp' || e.key === 'Home') {
        e.preventDefault();
        setIsAutoplaying(false);
        goToPly(0, false);
      } else if (e.key === 'ArrowDown' || e.key === 'End') {
        e.preventDefault();
        setIsAutoplaying(false);
        goToPly(totalPlies, false);
      } else if (e.key.toLowerCase() === 'f') {
        setFlipped((v) => !v);
      } else if (e.key === ' ') {
        e.preventDefault();
        if (currentPly >= totalPlies) {
          goToPly(0, false);
          setIsAutoplaying(true);
        } else {
          setIsAutoplaying((v) => !v);
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [currentPly, totalPlies, goToPly, importOpen, parsedGame, activeTab]);

  // Handle user drag/click move on the board (either Retry Drill grading OR Sandbox exploration)
  const handleUserMove = useCallback(
    (from: string, to: string, promotion?: string): boolean => {
      const currentFen = boardView.fen;
      const chess = new Chess(currentFen);
      let played;
      try {
        played = chess.move({ from, to, promotion });
      } catch {
        return false;
      }
      if (!played) return false;

      const uci = `${from}${to}${promotion ?? ''}`;
      playMoveSound({
        enabled: settings.soundEnabled,
        captured: Boolean(played.captured),
        isCheck: chess.inCheck(),
        isCastle: played.flags.includes('k') || played.flags.includes('q'),
      });

      // Mode A: Retry Drill evaluation
      if (activeTab === 'retry' && currentDrillMistake) {
        if (uci === currentDrillMistake.uci) {
          setDrillFeedback({
            status: 'same-mistake',
            attemptedSan: played.san,
            message: `${played.san} is the exact move played in the game. Try finding a stronger idea!`,
          });
          return true;
        }

        // Check against precomputed MultiPV lines
        const matchedLine = currentDrillMistake.linesBefore.find(
          (l) => l.pv[0] === uci
        );
        const isBest = uci === currentDrillMistake.bestMoveUci;

        if (isBest) {
          setDrillPreviewFen(chess.fen());
          setDrillPreviewMove({ from, to });
          setDrillSolved((prev) => new Set(prev).add(currentDrillMistake.ply));
          setDrillFeedback({
            status: 'correct',
            attemptedSan: played.san,
            message: `Spot on! ${played.san} is Stockfish's #1 best move.`,
          });
          return true;
        }

        if (matchedLine) {
          const epAlt = scoreToExpectedPoints(
            matchedLine.score,
            currentDrillMistake.color,
            settings.thresholds.winCurveSlope
          );
          const loss = Math.max(0, currentDrillMistake.epBefore - epAlt);
          if (loss <= 0.04) {
            setDrillPreviewFen(chess.fen());
            setDrillPreviewMove({ from, to });
            setDrillSolved((prev) => new Set(prev).add(currentDrillMistake.ply));
            setDrillFeedback({
              status: 'correct',
              attemptedSan: played.san,
              message: `Nice find! ${played.san} is a strong improvement over ${currentDrillMistake.san}.`,
            });
            return true;
          }
        }

        setDrillFeedback({
          status: 'wrong',
          attemptedSan: played.san,
          message: `${played.san} still misses the best idea. Try another candidate move or click Hint.`,
        });
        return true;
      }

      // Mode B: Sandbox exploration
      setIsAutoplaying(false);
      setShowingBestLine(false);
      setSandboxFen(chess.fen());
      setSandboxLastMove({ from, to });
      return true;
    },
    [
      boardView.fen,
      activeTab,
      currentDrillMistake,
      settings.soundEnabled,
      settings.thresholds.winCurveSlope,
    ]
  );

  // Clicking a move in EngineLinesPanel plays it into sandbox
  const handlePreviewEngineMove = useCallback(
    (uci: string) => {
      const from = uci.slice(0, 2);
      const to = uci.slice(2, 4);
      const promo = uci.length > 4 ? uci[4] : undefined;
      handleUserMove(from, to, promo);
    },
    [handleUserMove]
  );

  // Clicking a classification count in ReviewSummary cycles through that player's moves of that class
  const handleJumpToClassification = useCallback(
    (color: Color, classification: MoveClassification) => {
      if (!review) return;
      const matches = review.moves.filter(
        (m) => m.color === color && m.classification === classification
      );
      if (matches.length === 0) return;
      const next = matches.find((m) => m.ply > currentPly) ?? matches[0];
      goToPly(next.ply, true);
    },
    [review, currentPly, goToPly]
  );

  // Instant threshold reclassification (0ms — no re-running Stockfish!)
  const handleUpdateThresholds = useCallback(
    (newThresholds: ClassificationThresholds) => {
      setSettings((prev) => ({ ...prev, thresholds: newThresholds }));
      setReview((prev) =>
        prev ? reclassifyGameReview(prev, newThresholds) : null
      );
    },
    []
  );

  const handleUpdateSettings = useCallback((patch: Partial<ReviewSettings>) => {
    setSettings((prev) => ({ ...prev, ...patch }));
  }, []);

  const handleSelectDrillIndex = useCallback((idx: number) => {
    setDrillIndex(idx);
    setDrillFeedback({ status: 'idle', message: '' });
    setDrillHint(false);
    setDrillPreviewFen(null);
    setDrillPreviewMove(null);
  }, []);

  const handleStartRetryFromMove = useCallback(
    (ply: number) => {
      if (!review) return;
      setDrillSide('both');
      const allMistakes = getDrillMistakes(review, 'both');
      const idx = allMistakes.findIndex((m) => m.ply === ply);
      setActiveTab('retry');
      handleSelectDrillIndex(idx >= 0 ? idx : 0);
    },
    [review, handleSelectDrillIndex]
  );

  // Material & Player headers above/below board
  const material = useMemo(
    () => computeMaterialState(boardView.fen),
    [boardView.fen]
  );

  const whiteName = review?.white.name ?? parsedGame?.headers.White ?? 'White';
  const blackName = review?.black.name ?? parsedGame?.headers.Black ?? 'Black';
  const whiteElo = review?.white.elo ?? (parsedGame?.headers.WhiteElo ? Number(parsedGame.headers.WhiteElo) : undefined);
  const blackElo = review?.black.elo ?? (parsedGame?.headers.BlackElo ? Number(parsedGame.headers.BlackElo) : undefined);

  const topColor: Color = flipped ? 'w' : 'b';
  const bottomColor: Color = flipped ? 'b' : 'w';

  const renderPlayerBar = (color: Color) => {
    const isWhite = color === 'w';
    const name = isWhite ? whiteName : blackName;
    const elo = isWhite ? whiteElo : blackElo;
    const acc = review
      ? isWhite
        ? review.white.accuracy
        : review.black.accuracy
      : null;
    const captured = isWhite
      ? material.capturedByWhite
      : material.capturedByBlack;
    const adv = isWhite ? material.whiteAdvantage : -material.whiteAdvantage;
    const capturedColorPrefix = isWhite ? 'b' : 'w';

    return (
      <div className="player-bar">
        <div className="player-identity">
          <span className={`player-avatar ${isWhite ? 'is-white' : 'is-black'}`}>
            {name.slice(0, 1).toUpperCase()}
          </span>
          <div className="player-text">
            <div className="player-name-line">
              <span className="player-name">{name}</span>
              {elo ? <span className="player-elo mono">({elo})</span> : null}
            </div>
            <div className="captured-strip">
              {captured.map((p, i) => (
                <ChessPieceSvg
                  key={`${p}-${i}`}
                  piece={`${capturedColorPrefix}${p.toUpperCase()}`}
                  className="captured-mini-piece"
                />
              ))}
              {adv > 0 && <span className="material-adv mono">+{adv}</span>}
            </div>
          </div>
        </div>
        {acc !== null && (
          <div className={`player-acc-badge mono ${isWhite ? 'is-white' : 'is-black'}`}>
            {acc.toFixed(1)}%
          </div>
        )}
      </div>
    );
  };

  // Lines displayed in EngineLinesPanel
  const displayedEngineLines = useMemo(() => {
    if (sandboxFen || liveEnabled) return liveLines;
    if (activeReviewedMove) return activeReviewedMove.linesAfter;
    if (review?.moves[0]) return review.moves[0].linesBefore;
    return [];
  }, [sandboxFen, liveEnabled, liveLines, activeReviewedMove, review]);

  const displayedEngineDepth =
    sandboxFen || liveEnabled
      ? liveDepth
      : activeReviewedMove?.depth ?? review?.depth ?? settings.depth;

  const progressPct = progress
    ? Math.round((progress.completed / Math.max(1, progress.total)) * 100)
    : 0;

  return (
    <div className="app-shell">
      {/* Top Navigation Bar */}
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark mono">!!</span>
          <div className="brand-copy">
            <h1>OpenReview</h1>
            <span className="brand-tagline">
              Free Stockfish 19 Game Review · No Diamond Paywall
            </span>
          </div>
        </div>

        <div className="topbar-actions">
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() =>
              handleUpdateSettings({ showBestArrow: !settings.showBestArrow })
            }
            title="Toggle best-move green arrow on mistakes"
          >
            <Compass size={15} />
            <span className="hide-sm">
              {settings.showBestArrow ? 'Best Arrow On' : 'Best Arrow Off'}
            </span>
          </button>

          <button
            type="button"
            className="icon-btn"
            onClick={() =>
              handleUpdateSettings({ soundEnabled: !settings.soundEnabled })
            }
            title={settings.soundEnabled ? 'Mute board sounds' : 'Enable board sounds'}
            aria-label="Toggle sound"
          >
            {settings.soundEnabled ? <Volume2 size={17} /> : <VolumeX size={17} />}
          </button>

          <button
            type="button"
            className="icon-btn"
            onClick={() => setFlipped((v) => !v)}
            title="Flip board (F)"
            aria-label="Flip board"
          >
            <FlipVertical2 size={17} />
          </button>

          <button
            type="button"
            id="open-import-btn"
            className="btn btn-accent btn-sm"
            onClick={() => setImportOpen(true)}
          >
            <FilePlus2 size={15} />
            Import PGN / Game
          </button>
        </div>
      </header>

      {/* Main Studio Workspace */}
      <main className="workspace">
        {/* Left/Center Stage: Eval Bar + Board + Controls */}
        <section className="board-stage" aria-label="Chessboard Stage">
          <div className="board-stage-inner">
            <EvalBar score={boardView.score} flipped={flipped} />

            <div className="board-column">
              {renderPlayerBar(topColor)}

              <Chessboard
                fen={boardView.fen}
                flipped={flipped}
                theme={settings.boardTheme}
                lastMove={boardView.lastMove}
                classification={boardView.classification}
                classificationSquare={boardView.classificationSquare}
                arrows={boardView.arrows}
                interactive={true}
                onUserMove={handleUserMove}
              />

              {renderPlayerBar(bottomColor)}

              {/* Playback Transport Bar */}
              <div className="transport-bar">
                <div className="transport-buttons">
                  <button
                    type="button"
                    className="transport-btn"
                    onClick={() => {
                      setIsAutoplaying(false);
                      goToPly(0, false);
                    }}
                    disabled={currentPly === 0 && !sandboxFen}
                    title="Start of game (↑)"
                    aria-label="First move"
                  >
                    <ChevronFirst size={18} />
                  </button>
                  <button
                    type="button"
                    className="transport-btn"
                    onClick={() => {
                      setIsAutoplaying(false);
                      goToPly(currentPly - 1);
                    }}
                    disabled={currentPly === 0 && !sandboxFen}
                    title="Previous move (←)"
                    aria-label="Previous move"
                  >
                    <ChevronLeft size={18} />
                  </button>
                  <button
                    type="button"
                    className={`transport-btn ${isAutoplaying ? 'is-active' : ''}`}
                    onClick={() => {
                      if (currentPly >= totalPlies) {
                        goToPly(0, false);
                        setIsAutoplaying(true);
                      } else {
                        setIsAutoplaying((v) => !v);
                      }
                    }}
                    disabled={totalPlies === 0}
                    title="Play / Pause (Space)"
                    aria-label={isAutoplaying ? 'Pause autoplay' : 'Play autoplay'}
                  >
                    {isAutoplaying ? <Pause size={17} /> : <Play size={17} />}
                  </button>
                  <button
                    type="button"
                    className="transport-btn"
                    onClick={() => {
                      setIsAutoplaying(false);
                      goToPly(currentPly + 1);
                    }}
                    disabled={currentPly >= totalPlies && !sandboxFen}
                    title="Next move (→)"
                    aria-label="Next move"
                  >
                    <ChevronRight size={18} />
                  </button>
                  <button
                    type="button"
                    className="transport-btn"
                    onClick={() => {
                      setIsAutoplaying(false);
                      goToPly(totalPlies, false);
                    }}
                    disabled={currentPly >= totalPlies && !sandboxFen}
                    title="End of game (↓)"
                    aria-label="Last move"
                  >
                    <ChevronLast size={18} />
                  </button>
                </div>

                <div className="transport-meta mono">
                  {sandboxFen ? (
                    <span className="sandbox-pill">Sandbox Variation</span>
                  ) : (
                    <span>
                      Move {Math.ceil(currentPly / 2)} /{' '}
                      {Math.ceil(totalPlies / 2)}
                    </span>
                  )}
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Right Side Panel: Review / Moves / Retry / Quotas */}
        <aside className="review-panel" aria-label="Game Review Panel">
          {/* Panel Tab Navigation */}
          <nav className="panel-tabs" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'review'}
              className={`panel-tab ${activeTab === 'review' ? 'is-active' : ''}`}
              onClick={() => setActiveTab('review')}
            >
              <Sparkles size={14} />
              Review
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'moves'}
              className={`panel-tab ${activeTab === 'moves' ? 'is-active' : ''}`}
              onClick={() => setActiveTab('moves')}
            >
              <ListOrdered size={14} />
              Moves
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'retry'}
              className={`panel-tab ${activeTab === 'retry' ? 'is-active' : ''}`}
              onClick={() => {
                setActiveTab('retry');
                handleSelectDrillIndex(0);
              }}
            >
              <Repeat size={14} />
              Retry
              {review && drillMistakes.length > 0 && (
                <span className="tab-badge mono">{drillMistakes.length}</span>
              )}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'quotas'}
              className={`panel-tab ${activeTab === 'quotas' ? 'is-active' : ''}`}
              onClick={() => setActiveTab('quotas')}
            >
              <Sliders size={14} />
              Quotas
            </button>
          </nav>

          {/* Analysis Progress Strip */}
          {progress && (
            <div className="analysis-progress-banner">
              <div className="progress-top">
                <span className="progress-label">
                  {progress.phase === 'loading-book'
                    ? 'Loading 3,865 ECO openings...'
                    : progress.phase === 'classifying'
                      ? 'Classifying moves & building report...'
                      : `Stockfish 19 (d${settings.depth}) · ${progress.completed}/${progress.total} positions`}
                </span>
                <div className="progress-right">
                  <span className="mono progress-pct">{progressPct}%</span>
                  <button
                    type="button"
                    className="icon-btn-xs"
                    onClick={handleCancelAnalysis}
                    title="Cancel review"
                    aria-label="Cancel review"
                  >
                    <X size={14} />
                  </button>
                </div>
              </div>
              <div className="progress-track">
                <div
                  className="progress-fill"
                  style={{ width: `${Math.max(4, progressPct)}%` }}
                />
              </div>
            </div>
          )}

          {analysisError && (
            <div className="panel-error-banner">
              <span>{analysisError}</span>
              <button
                type="button"
                className="icon-btn-xs"
                onClick={() => setAnalysisError(null)}
              >
                <X size={14} />
              </button>
            </div>
          )}

          {/* Panel Content Scroll Area */}
          <div className="panel-body">
            {(() => {
              const activeAiKey =
                review && activeReviewedMove
                  ? `${review.id}:${activeReviewedMove.ply}`
                  : null;
              const activeAiText = activeAiKey ? aiCache[activeAiKey] ?? null : null;
              const activeAiLoading =
                activeAiKey !== null && aiLoadingKey === activeAiKey;
              const activeAiErr =
                activeAiKey && aiError?.key === activeAiKey ? aiError.message : null;

              const handleAskAiCoach = async (move: ReviewedMove) => {
                if (!review) return;
                const key = `${review.id}:${move.ply}`;
                setAiLoadingKey(key);
                setAiError(null);
                try {
                  const text = await explainMoveWithGemini(
                    move,
                    review.opening?.name,
                    settings.geminiApiKey
                  );
                  setAiCache((prev) => ({ ...prev, [key]: text }));
                } catch (err) {
                  setAiError({
                    key,
                    message:
                      err instanceof Error
                        ? err.message
                        : 'Could not reach Gemini AI Coach.',
                  });
                } finally {
                  setAiLoadingKey((prev) => (prev === key ? null : prev));
                }
              };

              const coachElement = (
                <CoachCard
                  move={activeReviewedMove}
                  openingName={review?.opening?.name}
                  openingEco={review?.opening?.eco}
                  isSandbox={Boolean(sandboxFen)}
                  showingBestLine={showingBestLine}
                  onToggleShowBestLine={() => setShowingBestLine((v) => !v)}
                  onExitSandbox={() => {
                    setSandboxFen(null);
                    setSandboxLastMove(null);
                  }}
                  onStartRetry={handleStartRetryFromMove}
                  aiExplanation={activeAiText}
                  aiLoading={activeAiLoading}
                  aiError={activeAiErr}
                  onAskAiCoach={handleAskAiCoach}
                />
              );

              return (
                <>
                  {activeTab === 'review' && (
                    <>
                      {coachElement}

                      {review ? (
                        <ReviewSummary
                          review={review}
                          currentPly={currentPly}
                          onSelectPly={(ply) => goToPly(ply, true)}
                          onJumpToClassification={handleJumpToClassification}
                        />
                      ) : !progress ? (
                        <div className="empty-review-card">
                          <ShieldCheck size={32} className="accent-teal" />
                          <h3>Ready for Unlimited Review</h3>
                          <p className="muted">
                            Paste a PGN, import your recent Chess.com or Lichess games, or pick a classic game to run Stockfish 19 locally.
                          </p>
                          <button
                            type="button"
                            className="btn btn-accent"
                            onClick={() => setImportOpen(true)}
                          >
                            <FilePlus2 size={15} />
                            Import a Game
                          </button>
                        </div>
                      ) : null}
                    </>
                  )}

                  {activeTab === 'moves' && (
                    <>
                      {coachElement}

                      <EngineLinesPanel
                        fen={boardView.fen}
                        lines={displayedEngineLines}
                        depth={displayedEngineDepth}
                        isLiveSearching={liveSearching}
                        liveEnabled={liveEnabled || Boolean(sandboxFen)}
                        onToggleLive={() => setLiveEnabled((v) => !v)}
                        onPreviewMove={handlePreviewEngineMove}
                      />

                      {review && (
                        <MoveList
                          review={review}
                          currentPly={currentPly}
                          currentFen={boardView.fen}
                          onSelectPly={(ply) => goToPly(ply, true)}
                        />
                      )}
                    </>
                  )}
                </>
              );
            })()}

            {activeTab === 'retry' &&
              (review ? (
                <RetryDrill
                  review={review}
                  sideFilter={drillSide}
                  onChangeSideFilter={(f) => {
                    setDrillSide(f);
                    handleSelectDrillIndex(0);
                  }}
                  activeDrillIndex={drillIndex}
                  solvedPlies={drillSolved}
                  feedback={drillFeedback}
                  hintShown={drillHint}
                  onSelectDrillIndex={handleSelectDrillIndex}
                  onShowHint={() => setDrillHint(true)}
                  onRevealSolution={() => {
                    if (!currentDrillMistake) return;
                    setDrillFeedback({
                      status: 'revealed',
                      message: `Stockfish's top move was ${
                        currentDrillMistake.bestMoveSan ?? 'the highlighted move'
                      }.`,
                    });
                  }}
                  onExitDrill={() => setActiveTab('review')}
                />
              ) : (
                <div className="empty-review-card">
                  <p className="muted">
                    Finish analyzing a game to practice fixing its mistakes.
                  </p>
                </div>
              ))}

            {activeTab === 'quotas' && (
              <QuotasAndRules
                settings={settings}
                onUpdateSettings={handleUpdateSettings}
                onUpdateThresholds={handleUpdateThresholds}
                hasGame={Boolean(parsedGame)}
                onReanalyze={
                  parsedGame
                    ? () => startReviewForPgn(parsedGame.rawPgn, settings)
                    : undefined
                }
              />
            )}
          </div>
        </aside>
      </main>

      {/* Import Game Modal */}
      <ImportModal
        open={importOpen}
        canClose={Boolean(parsedGame)}
        lichessToken={settings.lichessToken}
        history={history}
        onClearHistory={() => {
          clearSavedHistory();
          setHistory([]);
        }}
        onClose={() => setImportOpen(false)}
        onSubmitPgn={(pgn) => startReviewForPgn(pgn)}
      />
    </div>
  );
}

export default App;
