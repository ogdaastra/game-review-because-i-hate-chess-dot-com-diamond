import { Cloud, Cpu, Database, KeyRound, RotateCcw, Sliders } from 'lucide-react';
import React from 'react';
import {
  CLASSIFICATION_META,
  PRESET_THRESHOLDS,
} from '../engine/accuracy';
import type {
  BoardTheme,
  ClassificationThresholds,
  MoveClassification,
  ReviewSettings,
} from '../types/chess';
import { BOARD_THEMES } from '../utils/boardThemes';
import { ClassificationBadge } from './ClassificationBadge';

interface QuotasAndRulesProps {
  settings: ReviewSettings;
  onUpdateSettings: (patch: Partial<ReviewSettings>) => void;
  onUpdateThresholds: (thresholds: ClassificationThresholds) => void;
  onReanalyze?: () => void;
  hasGame: boolean;
}

const QUOTA_ROWS: Array<{
  cls: MoveClassification;
  quotaRule: (t: ClassificationThresholds) => string;
}> = [
  {
    cls: 'brilliant',
    quotaRule: (t) =>
      `Piece sacrifice (SEE ≤ -2), ΔEP ≤ ${(t.brilliantMaxLoss * 100).toFixed(1)}%, EP after ≥ ${(t.brilliantMinEpAfter * 100).toFixed(0)}%, not dead won (2nd ≤ ${(t.brilliantMaxSecondBestEp * 100).toFixed(0)}%)`,
  },
  {
    cls: 'great',
    quotaRule: (t) =>
      `Top/near-top move (ΔEP ≤ 1.2%) where #1 beats #2 by ≥ ${(t.greatOnlyMoveGap * 100).toFixed(0)}% EP (only good move or critical save)`,
  },
  {
    cls: 'best',
    quotaRule: (t) =>
      `Matches Stockfish #1 move or ΔEP ≤ ${(t.bestMaxLoss * 100).toFixed(1)}%`,
  },
  {
    cls: 'excellent',
    quotaRule: (t) =>
      `0.0% < ΔEP ≤ ${(t.excellentMaxLoss * 100).toFixed(1)}% expected points lost`,
  },
  {
    cls: 'good',
    quotaRule: (t) =>
      `${(t.excellentMaxLoss * 100).toFixed(1)}% < ΔEP ≤ ${(t.goodMaxLoss * 100).toFixed(1)}% expected points lost`,
  },
  {
    cls: 'book',
    quotaRule: () => `Matches bundled 3,865-line ECO opening database (plies ≤ 20)`,
  },
  {
    cls: 'forced',
    quotaRule: () => `Only 1 legal move available in the position`,
  },
  {
    cls: 'inaccuracy',
    quotaRule: (t) =>
      `${(t.goodMaxLoss * 100).toFixed(1)}% < ΔEP ≤ ${(t.inaccuracyMaxLoss * 100).toFixed(1)}% expected points lost`,
  },
  {
    cls: 'mistake',
    quotaRule: (t) =>
      `${(t.inaccuracyMaxLoss * 100).toFixed(1)}% < ΔEP ≤ ${(t.mistakeMaxLoss * 100).toFixed(1)}% expected points lost`,
  },
  {
    cls: 'miss',
    quotaRule: (t) =>
      `Had winning EP ≥ ${(t.missMinEpBefore * 100).toFixed(0)}% (or forced mate) and lost ≥ ${(t.missMinEpLoss * 100).toFixed(0)}% EP without blundering to lost`,
  },
  {
    cls: 'blunder',
    quotaRule: (t) =>
      `ΔEP > ${(t.mistakeMaxLoss * 100).toFixed(1)}% expected points lost, or allows forced mate`,
  },
];

export const QuotasAndRules: React.FC<QuotasAndRulesProps> = ({
  settings,
  onUpdateSettings,
  onUpdateThresholds,
  onReanalyze,
  hasGame,
}) => {
  const t = settings.thresholds;

  const setPreset = (preset: Exclude<ClassificationThresholds['preset'], 'custom'>) => {
    onUpdateThresholds({ ...PRESET_THRESHOLDS[preset] });
  };

  const patchThreshold = (patch: Partial<ClassificationThresholds>) => {
    onUpdateThresholds({
      ...t,
      ...patch,
      preset: 'custom',
    });
  };

  return (
    <div className="quotas-panel">
      {/* Engine & API Quotas Section */}
      <section className="settings-section">
        <div className="section-heading">
          <Cpu size={15} />
          <h3>Engine & API Quotas</h3>
        </div>
        <p className="settings-desc">
          Unlike Chess.com Diamond, analysis runs locally on your CPU with{' '}
          <strong>Stockfish 19 Lite WASM</strong> — zero paywalls, zero daily caps, and no API key needed.
        </p>

        <div className="quota-service-list">
          <div className="quota-service-row">
            <div className="quota-service-name">
              <Cpu size={14} className="accent-teal" />
              <span>Stockfish 19 WASM</span>
            </div>
            <span className="quota-pill is-unlimited">Unlimited · Local</span>
          </div>
          <div className="quota-service-row">
            <div className="quota-service-name">
              <Database size={14} className="accent-tan" />
              <span>ECO Opening Book (3,865 lines)</span>
            </div>
            <span className="quota-pill is-unlimited">Unlimited · Offline</span>
          </div>
          <div className="quota-service-row">
            <div className="quota-service-name">
              <Cloud size={14} className="accent-green" />
              <span>Chess.com PubAPI (Import)</span>
            </div>
            <span className="quota-pill">Free · No Key · Serial</span>
          </div>
          <div className="quota-service-row">
            <div className="quota-service-name">
              <Cloud size={14} className="accent-blue" />
              <span>Lichess Games Export</span>
            </div>
            <span className="quota-pill">20/s unauth · 60/s w/ PAT</span>
          </div>
          <div className="quota-service-row">
            <div className="quota-service-name">
              <Cloud size={14} className="accent-amber" />
              <span>Lichess Cloud Eval (d40–60)</span>
            </div>
            <span className="quota-pill is-warn">Strict 429 · Auto-fallback</span>
          </div>
          <div className="quota-service-row">
            <div className="quota-service-name">
              <KeyRound size={14} className="accent-teal" />
              <span>Gemini AI Coach (4-Hydrogen)</span>
            </div>
            <span className="quota-pill is-unlimited">Free Tier · Optional Key</span>
          </div>
        </div>
      </section>

      {/* Engine Configuration & Optional Tokens */}
      <section className="settings-section">
        <div className="section-heading">
          <KeyRound size={15} />
          <h3>Engine &amp; Optional API Keys</h3>
        </div>

        <div className="control-grid">
          <label className="control-field">
            <span className="control-label">
              Stockfish Depth <strong className="mono">{settings.depth}</strong>
            </span>
            <select
              className="select-input"
              value={settings.depth}
              onChange={(e) => onUpdateSettings({ depth: Number(e.target.value) })}
            >
              <option value={12}>Depth 12 — Fast (~3s)</option>
              <option value={14}>Depth 14 — Balanced (~6s)</option>
              <option value={16}>Depth 16 — Strong (~12s)</option>
              <option value={18}>Depth 18 — Deep (~25s)</option>
              <option value={20}>Depth 20 — Tournament (~50s)</option>
            </select>
          </label>

          <label className="control-field">
            <span className="control-label">
              Parallel Workers <strong className="mono">{settings.workers}</strong>
            </span>
            <select
              className="select-input"
              value={settings.workers}
              onChange={(e) => onUpdateSettings({ workers: Number(e.target.value) })}
            >
              <option value={1}>1 Worker (Low CPU)</option>
              <option value={2}>2 Workers (Balanced)</option>
              <option value={3}>3 Workers (Fast)</option>
              <option value={4}>4 Workers (Max Speed)</option>
            </select>
          </label>
        </div>

        <label className="control-field">
          <span className="control-label">Board Theme</span>
          <div className="theme-swatches">
            {(Object.keys(BOARD_THEMES) as BoardTheme[]).map((key) => (
              <button
                key={key}
                type="button"
                className={`theme-swatch-btn ${
                  settings.boardTheme === key ? 'is-active' : ''
                }`}
                onClick={() => onUpdateSettings({ boardTheme: key })}
              >
                <span className="swatch-preview">
                  <span style={{ background: BOARD_THEMES[key].light }} />
                  <span style={{ background: BOARD_THEMES[key].dark }} />
                </span>
                <span>{BOARD_THEMES[key].name.split(' ')[1]}</span>
              </button>
            ))}
          </div>
        </label>

        <label className="toggle-row">
          <input
            type="checkbox"
            checked={settings.useLichessCloud}
            onChange={(e) =>
              onUpdateSettings({ useLichessCloud: e.target.checked })
            }
          />
          <span>
            Accelerate opening moves with <strong>Lichess Cloud Eval</strong> (falls back to Stockfish on 404/429)
          </span>
        </label>

        <label className="control-field">
          <span className="control-label">
            Optional Lichess API Token{' '}
            <span className="muted">(stored locally in browser only)</span>
          </span>
          <input
            type="password"
            className="text-input mono"
            placeholder="lip_xxxxxxxxxxxxxxxx (optional)"
            value={settings.lichessToken}
            onChange={(e) => onUpdateSettings({ lichessToken: e.target.value })}
          />
        </label>

        <label className="control-field">
          <span className="control-label">
            Optional Gemini API Key{' '}
            <span className="muted">(free at aistudio.google.com/apikey · local only)</span>
          </span>
          <input
            type="password"
            className="text-input mono"
            placeholder="AIza... (optional if GEMINI_API_KEY is set on Vercel)"
            value={settings.geminiApiKey}
            onChange={(e) => onUpdateSettings({ geminiApiKey: e.target.value })}
          />
        </label>

        {hasGame && onReanalyze && (
          <button
            type="button"
            className="btn btn-secondary btn-sm full-width"
            onClick={onReanalyze}
          >
            <RotateCcw size={13} />
            Re-run Stockfish 19 Review at Depth {settings.depth}
          </button>
        )}
      </section>

      {/* Move Classification Thresholds (Chess.com Expected Points V2) */}
      <section className="settings-section">
        <div className="section-heading">
          <Sliders size={15} />
          <h3>Classification Quotas (Expected Points Model)</h3>
        </div>
        <p className="settings-desc">
          Chess.com Classification V2 converts centipawns into Expected Points{' '}
          <span className="mono">EP ∈ [0.00, 1.00]</span> via{' '}
          <span className="mono">1 / (1 + e^(−k·cp))</span>. Tweaking thresholds re-grades your game instantly!
        </p>

        <div className="segmented-control">
          {(
            [
              ['chesscom-standard', 'Chess.com V2'],
              ['strict-master', 'Strict GM'],
              ['forgiving-club', 'Club Friendly'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              className={`seg-btn ${t.preset === key ? 'is-active' : ''}`}
              onClick={() => setPreset(key)}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="threshold-sliders">
          <label className="slider-row">
            <span className="slider-label">
              Excellent ≤ <strong className="mono">{(t.excellentMaxLoss * 100).toFixed(1)}%</strong>
            </span>
            <input
              type="range"
              min={0.01}
              max={0.04}
              step={0.005}
              value={t.excellentMaxLoss}
              onChange={(e) =>
                patchThreshold({ excellentMaxLoss: Number(e.target.value) })
              }
            />
          </label>
          <label className="slider-row">
            <span className="slider-label">
              Good ≤ <strong className="mono">{(t.goodMaxLoss * 100).toFixed(1)}%</strong>
            </span>
            <input
              type="range"
              min={0.03}
              max={0.08}
              step={0.005}
              value={t.goodMaxLoss}
              onChange={(e) =>
                patchThreshold({ goodMaxLoss: Number(e.target.value) })
              }
            />
          </label>
          <label className="slider-row">
            <span className="slider-label">
              Inaccuracy ≤ <strong className="mono">{(t.inaccuracyMaxLoss * 100).toFixed(1)}%</strong>
            </span>
            <input
              type="range"
              min={0.06}
              max={0.14}
              step={0.01}
              value={t.inaccuracyMaxLoss}
              onChange={(e) =>
                patchThreshold({ inaccuracyMaxLoss: Number(e.target.value) })
              }
            />
          </label>
          <label className="slider-row">
            <span className="slider-label">
              Mistake ≤ / Blunder &gt;{' '}
              <strong className="mono">{(t.mistakeMaxLoss * 100).toFixed(0)}%</strong>
            </span>
            <input
              type="range"
              min={0.14}
              max={0.3}
              step={0.01}
              value={t.mistakeMaxLoss}
              onChange={(e) =>
                patchThreshold({ mistakeMaxLoss: Number(e.target.value) })
              }
            />
          </label>
          <label className="slider-row">
            <span className="slider-label">
              Great Only-Move Gap ≥{' '}
              <strong className="mono">{(t.greatOnlyMoveGap * 100).toFixed(0)}%</strong>
            </span>
            <input
              type="range"
              min={0.09}
              max={0.22}
              step={0.01}
              value={t.greatOnlyMoveGap}
              onChange={(e) =>
                patchThreshold({ greatOnlyMoveGap: Number(e.target.value) })
              }
            />
          </label>
        </div>

        <div className="rules-reference-list">
          {QUOTA_ROWS.map(({ cls, quotaRule }) => {
            const meta = CLASSIFICATION_META[cls];
            return (
              <div key={cls} className="rule-ref-row">
                <div className="rule-ref-badge">
                  <ClassificationBadge classification={cls} size={18} />
                  <span className="rule-ref-name" style={{ color: meta.color }}>
                    {meta.label}
                  </span>
                </div>
                <div className="rule-ref-desc">{quotaRule(t)}</div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
};
