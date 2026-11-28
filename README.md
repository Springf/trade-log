# Trade Log System

A local-first web application for capturing **standalone market observations/ideas**, **pseudo (paper/shadow) trades**, and **real trades** in one `$TICKER` / `#tag` stream with threaded trade lifecycles, partial fills (scaling in & out), chart screenshot attachments, live quotes, and strictly separated Real vs. Pseudo analytics.

## Features

- **Market / Interest Notes (Unrelated to a Trade)**: Fast stream logging with auto-extracted `$TICKER` and `#tag` badges, sentiment (`BULLISH` / `BEARISH` / `NEUTRAL`), `Ctrl+V` clipboard screenshot paste, and 1-click **"Start Pseudo Trade"** or **"Start Real Trade"** actions.
- **Pseudo Trades (Paper / Shadow Tracking)**: Full lifecycle tracking (`PLANNED`, `OPEN`, `CLOSED`, `CANCELLED`) supporting both virtual share/coin sizing and **sizeless quick mode** (`% return` and `R-multiple` without requiring quantity). Visually badged in amber dashed styling and 1-click **Promote to Real** with bidirectional linking.
- **Real Trades (Live Execution Log)**: Supports `STOCK`, `ETF`, and `CRYPTO` (`LONG` & `SHORT`) with multi-fill scaling in/out, `Decimal`-exact weighted average cost basis, fee accounting, R-multiples, and per-trade chronological threads.
- **Ticker Research Hub**: Click any `$TICKER` to inspect all prior unrelated notes, pseudo trades, and real trades for that symbol in one timeline.
- **Live Market Quotes**: Zero-key Stock/ETF quotes (Yahoo Finance) and Crypto quotes (Coinbase spot with Binance fallback), 30s SQLite cache, plus manual price override for offline or custom tickers.
- **Separated Analytics & Export**: Strictly isolated Real vs. Pseudo KPIs, equity curves, ticker/tag breakdowns, linked Pseudo vs. Real twin comparisons, plus CSV & JSON exports.

## Quick Start

### Single-command dev launch
```bash
./scripts/dev.sh
```
- Frontend UI: `http://127.0.0.1:5173`
- Backend API & Swagger docs: `http://127.0.0.1:8000/docs`

### Manual setup & run

**Backend (FastAPI + SQLite)**
```bash
cd backend
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
.venv/bin/uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
```

**Frontend (React + TypeScript + Vite)**
```bash
cd frontend
npm install
npm run dev -- --host 127.0.0.1 --port 5173
```

## Testing

```bash
# Backend test suite
cd backend && .venv/bin/pytest -v

# Frontend typecheck & production build
cd frontend && npx tsc --noEmit && npm run build
```

## Local Data Storage

All runtime data is stored locally under `data/` (git-ignored):
- `data/trade_log.db` — SQLite database (configured with `journal_mode=TRUNCATE` for WSL/DrvFs compatibility)
- `data/uploads/` — uploaded and pasted chart screenshots
