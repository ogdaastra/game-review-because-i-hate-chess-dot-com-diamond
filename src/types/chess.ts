export type Color = 'w' | 'b';

export type MoveClassification =
  | 'brilliant'
  | 'great'
  | 'best'
  | 'excellent'
  | 'good'
  | 'book'
  | 'forced'
  | 'inaccuracy'
  | 'mistake'
  | 'miss'
  | 'blunder';

export interface Score {
  /** Centipawns from White's perspective (positive = White advantage) */
  cp: number | null;
  /** Mate in N moves from White's perspective (positive = White mates, negative = Black mates) */
  mate: number | null;
}

export interface EngineLine {
  multipv: number;
  depth: number;
  score: Score;
  /** UCI move strings, e.g. ['e2e4', 'e7e5'] */
  pv: string[];
  /** SAN moves formatted for the position */
  pvSan?: string[];
  nodes?: number;
  nps?: number;
}

export interface PositionEval {
  fen: string;
  depth: number;
  lines: EngineLine[];
  bestMoveUci: string | null;
  source: 'stockfish' | 'lichess-cloud' | 'terminal';
}

export interface ParsedMove {
  ply: number; // 1-indexed ply (1 = White move 1, 2 = Black move 1, ...)
  moveNumber: number;
  color: Color;
  san: string;
  uci: string;
  from: string;
  to: string;
  piece: string;
  captured?: string;
  promotion?: string;
  flags: string;
  fenBefore: string;
  fenAfter: string;
  legalMoveCount: number;
  isCheck: boolean;
  isCheckmate: boolean;
  isDraw: boolean;
  clock?: string;
}

export interface GameHeaders {
  White: string;
  Black: string;
  WhiteElo?: string;
  BlackElo?: string;
  Result: string;
  Event?: string;
  Site?: string;
  Date?: string;
  TimeControl?: string;
  ECO?: string;
  Opening?: string;
  Termination?: string;
}

export interface ParsedGame {
  headers: GameHeaders;
  initialFen: string;
  moves: ParsedMove[];
  rawPgn: string;
}

export interface ReviewedMove extends ParsedMove {
  classification: MoveClassification;
  /** Evaluation BEFORE the move (from White's perspective) */
  evalBefore: Score;
  /** Evaluation AFTER the move (from White's perspective) */
  evalAfter: Score;
  /** Top lines BEFORE the move was made */
  linesBefore: EngineLine[];
  /** Top lines AFTER the move was made */
  linesAfter: EngineLine[];
  /** Best move UCI in the position before this move */
  bestMoveUci: string | null;
  /** Best move SAN in the position before this move */
  bestMoveSan: string | null;
  /** Expected points [0, 1] for mover BEFORE move (assuming best play) */
  epBefore: number;
  /** Expected points [0, 1] for mover AFTER move */
  epAfter: number;
  /** Expected points lost [0, 1] */
  epLoss: number;
  /** Move accuracy [0, 100] */
  accuracy: number;
  /** Opening info if this ply is still in known ECO theory */
  openingName?: string;
  openingEco?: string;
  /** Source of eval ('stockfish' | 'lichess-cloud' | 'terminal') */
  evalSource: 'stockfish' | 'lichess-cloud' | 'terminal';
  /** Depth reached */
  depth: number;
  /** Tactical / coach explanation */
  coachSummary: string;
  coachDetail: string;
  /** Sacrifice info if brilliant */
  sacrificeNote?: string;
}

export type PhaseGrade = 'S' | 'A' | 'B' | 'C' | 'D' | 'F';

export interface PhaseMetrics {
  opening: { accuracy: number | null; grade: PhaseGrade | null; moveCount: number };
  middlegame: { accuracy: number | null; grade: PhaseGrade | null; moveCount: number };
  endgame: { accuracy: number | null; grade: PhaseGrade | null; moveCount: number };
}

export type ClassificationCounts = Record<MoveClassification, number>;

export interface PlayerReviewSummary {
  name: string;
  elo?: number;
  accuracy: number;
  estimatedRating: number;
  counts: ClassificationCounts;
  phases: PhaseMetrics;
  avgCpLoss: number;
}

export interface GameReview {
  id: string;
  headers: GameHeaders;
  initialFen: string;
  rawPgn: string;
  opening: { eco: string; name: string } | null;
  moves: ReviewedMove[];
  white: PlayerReviewSummary;
  black: PlayerReviewSummary;
  analyzedAt: number;
  depth: number;
  cloudHits: number;
  stockfishHits: number;
  durationMs: number;
}

export interface ClassificationThresholds {
  /** Preset name */
  preset: 'chesscom-standard' | 'strict-master' | 'forgiving-club' | 'custom';
  /** Logistic slope k for Win% = 1 / (1 + exp(-k * cp)). Default 0.00368208 (Lichess empirical) */
  winCurveSlope: number;
  /** Expected points lost upper bounds */
  bestMaxLoss: number;       // 0.005 (effectively 0.00)
  excellentMaxLoss: number;  // 0.02
  goodMaxLoss: number;       // 0.05
  inaccuracyMaxLoss: number; // 0.10
  mistakeMaxLoss: number;    // 0.20
  /** Great move minimum MultiPV #1 - #2 EP gap */
  greatOnlyMoveGap: number;  // 0.14
  /** Miss thresholds */
  missMinEpBefore: number;   // 0.72
  missMinEpLoss: number;     // 0.12
  /** Brilliant thresholds */
  brilliantMaxLoss: number;         // 0.02
  brilliantMinEpAfter: number;      // 0.45
  brilliantMaxSecondBestEp: number; // 0.85
}

export type BoardTheme = 'tournament' | 'walnut' | 'slate' | 'olive';

export interface ReviewSettings {
  depth: number;
  workers: number;
  useLichessCloud: boolean;
  lichessToken: string;
  geminiApiKey: string;
  showBestArrow: boolean;
  soundEnabled: boolean;
  boardTheme: BoardTheme;
  thresholds: ClassificationThresholds;
}

export interface ReviewProgress {
  completed: number;
  total: number;
  phase: 'loading-book' | 'analyzing' | 'classifying' | 'done';
  cloudHits: number;
  stockfishHits: number;
  currentMoveSan?: string;
}

export interface RemoteGameItem {
  id: string;
  source: 'chess.com' | 'lichess';
  white: string;
  whiteElo?: number;
  black: string;
  blackElo?: number;
  result: string;
  timeClass: string;
  date: string;
  pgn: string;
  url?: string;
}
