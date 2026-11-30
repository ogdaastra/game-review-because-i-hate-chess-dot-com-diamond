# OpenReview — Free Unlimited Chess Game Review

A full-featured, paywall-free clone of Chess.com's Diamond Game Review powered locally in your browser by **Stockfish 19 Lite WASM** and a bundled **3,865-line ECO opening database**.

## Features

- **Unlimited Stockfish 19 Analysis in Browser**: Runs `stockfish-19-lite-single.wasm` across parallel Web Workers (`MultiPV 3`) with zero API keys, zero daily limits, and no server required.
- **All 11 Move Classifications**:
  - **Brilliant (`!!`)** — 4-gate piece sacrifice detector covering direct, capture, exchange, and indirect/ignored-threat sacrifices (verified against Morphy's `16. Qb8+!!`, Marshall's `23...Qg3!!`, Fischer's `17...Be6!!`, and Kasparov's `24. Rxd4!!`).
  - **Great (`!`)** — Critical / only-good-move finds based on MultiPV #1 vs #2 Expected Points gap, game-saving moves, and punishing blunders.
  - **Best (`★`)**, **Excellent (`✓`)**, **Good (`✓`)**, **Book**, **Forced (`→`)**, **Inaccuracy (`?!`)**, **Mistake (`?`)**, **Miss (`✕`)**, and **Blunder (`??`)**.
- **Game Report Card**: Volatility-weighted & harmonic Accuracy% (Lichess formula), Estimated Game Rating, Average Centipawn Loss, Interactive Advantage Graph, clickable Move Breakdown counts, and Opening / Middlegame / Endgame phase grades.
- **Coach Commentary & Retry Mistakes Drill**: Contextual move explanations, "Show Best" line preview, interactive sandbox exploration with live Stockfish 19 deepening, and a Key Moments mistake trainer.
- **Import Anywhere**: Paste any PGN / bare move list / FEN, fetch recent games directly from **Chess.com** or **Lichess** usernames, or test curated master classics.
- **Export Annotated PGN**: Copy or download full PGNs annotated with NAG symbols and `[%eval ...]` tags.

## Move Classification Quotas (Expected Points Model)

Evaluations are mapped into Expected Points (`EP ∈ [0.00, 1.00]`) using the empirical logistic win-probability curve `EP = 1 / (1 + exp(-0.00368208 * cp))`, matching Chess.com's Classification V2 cutoffs:

| Classification | Symbol | Rule / Expected Points Lost (`ΔEP`) |
|---|---|---|
| **Brilliant** | `!!` | Non-pawn piece sacrifice (`SEE ≤ -2`), `ΔEP ≤ 0.03`, sound afterward (`EP ≥ 0.41`), not forced/book, and not already completely won (`EP_2nd ≤ 0.90` or sharp forcing mate) |
| **Great** | `!` | Best or near-best (`ΔEP ≤ 0.012`) where #1 beats #2 by `≥ 0.14 EP` (or game-saving / blunder-punishing sole move) |
| **Best** | `★` | Matches Stockfish #1 move or `ΔEP ≤ 0.005` |
| **Excellent** | `✓` | `0.00 < ΔEP ≤ 0.02` |
| **Good** | `✓` | `0.02 < ΔEP ≤ 0.05` |
| **Book** | 📖 | Matches the bundled 3,865-line ECO opening database (plies ≤ 20) |
| **Forced** | `→` | Only 1 legal move available |
| **Inaccuracy** | `?!` | `0.05 < ΔEP ≤ 0.10` |
| **Mistake** | `?` | `0.10 < ΔEP ≤ 0.20` |
| **Miss** | `✕` | Had a winning position (`EP ≥ 0.72` or forced mate) and lost `≥ 0.12 EP` back toward equality without collapsing into a lost game |
| **Blunder** | `??` | `ΔEP > 0.20` or allows forced checkmate |

All thresholds can be customized live in the **Quotas** tab to instantaneously re-classify any loaded game.

## Engine & External API Quotas

| Source | Auth Required | Rate Limit / Quota | Usage in OpenReview |
|---|---|---|---|
| **Stockfish 19 Lite WASM** | None | **Unlimited** (runs locally in browser) | Primary analysis engine & live sandbox |
| **ECO Openings DB (3,865 lines)** | None | **Unlimited** (bundled offline) | Book moves & opening names |
| **Chess.com Public API** | None | Free; serial requests (HTTP 429 on parallel bursts) | Optional game import by username |
| **Lichess User Games API** | Optional PAT | 20 games/sec unauth · 30–60/sec with Personal Access Token | Optional game import by username |
| **Lichess Cloud Eval** | Optional PAT | Strictly rate-limited (HTTP 429 → 60s backoff) | Optional opening acceleration toggle (auto-falls back to Stockfish 19) |
| **Lichess Opening Explorer** | Required PAT (since Mar 2026) | Auth-gated | Not required; replaced by bundled ECO database |

## Getting Started

```bash
npm install
npm run dev
```

### Scripts

- `npm run dev` — Syncs Stockfish 19 WASM assets into `public/stockfish/` and starts Vite dev server
- `npm run build` — Type-checks and builds production bundle into `dist/`
- `npm test` — Runs Vitest unit & Stockfish 19 integration tests
- `npm run lint` — Runs `oxlint`

## Hosting & Optional Integrations

OpenReview is pre-configured for **zero-cost hosting** across:
- **Vercel** ([`vercel.json`](./vercel.json)) — auto-deploys from GitHub; set `GEMINI_API_KEY` in Environment Variables to enable server-side AI Coach (`/api/coach`).
- **GitHub Pages** ([`.github/workflows/deploy-pages.yml`](./.github/workflows/deploy-pages.yml)) — auto-builds and deploys on push to `main`.
- **Cloudflare Pages** ([`public/_headers`](./public/_headers)) — unlimited static bandwidth with proper WASM headers.
- **Azure Static Web Apps** ([`public/staticwebapp.config.json`](./public/staticwebapp.config.json)) — set App location `/`, Output location `dist`, and leave Api location blank.
- **Netlify** ([`netlify.toml`](./netlify.toml)) & **Firebase Hosting** ([`firebase.json`](./firebase.json)).

See [`.env.example`](./.env.example) for optional **Gemini AI Coach** (`GEMINI_API_KEY`) and **Firebase Firestore** cloud history sync (`VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_API_KEY`).
