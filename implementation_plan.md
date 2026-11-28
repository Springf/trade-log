# Trade Log System — Architecture & Implementation Plan

A local-first web application for capturing **market observations/ideas**, **pseudo (paper/shadow) trades**, and **real trades** in a unified `$TICKER` / `#tag` stream with threaded trade lifecycles, partial fills (scaling in/out), chart screenshots, live market quotes, and strictly separated Real vs. Pseudo PnL analytics.

---

## 1. Core Concepts & Workflow

The system revolves around three first-class logging modes that connect seamlessly while keeping financial accounting strictly isolated:

1. **Market / Interest Messages (Unrelated to an Active Trade)**
   - Fast stream notes for watchlists, macro thoughts, catalysts, key levels, or chart screenshots on tickers you are interested in trading (e.g., *"Watching $NVDA reclaim 142 after earnings volume #breakout #semis"*).
   - Auto-extracts `$TICKER` symbols and `#tags`, stores optional sentiment (`BULLISH`, `BEARISH`, `NEUTRAL`), and supports clipboard-pasted screenshots.
   - Can remain standalone indefinitely, show up automatically in that ticker's history hub, or spawn a **Pseudo Trade** or **Real Trade** in one click.
2. **Pseudo Trade Log (Paper / Shadow / "What-If" Tracking)**
   - Full trade tracking without risking live capital—ideal for forward-testing setups, logging missed trades ("what if I took it"), or shadowing an idea alongside a real trade.
   - Supports both **sized mode** (virtual share/coin quantity & dollar PnL) and **size-optional mode** (tracks `% return` and `R-multiple` even if no share count is entered).
   - Visually badged as `PSEUDO` (amber dashed styling) everywhere so it can never be confused with live positions.
   - Can be **promoted** to a Real Trade (creating a linked live trade pre-filled with the setup) or **linked** to a Real Trade for side-by-side execution comparison.
3. **Real Trade Log (Live Capital Execution)**
   - Tracks real money trades across `STOCK`, `ETF`, and `CRYPTO` (`LONG` or `SHORT`).
   - Full execution ledger for **scaling in and scaling out** (multiple partial entries and exits, fees, weighted-average entry, realized PnL on partial closes, and live unrealized PnL on remaining open size).
   - Dedicated **Trade Thread** for ongoing commentary, stop adjustments, screenshots, and post-mortem review.

```mermaid
flowchart LR
    Note["Market Note ($TICKER / #tag)"] -->|"Standalone"| Hub["Ticker Research Hub"]
    Note -->|"Spawn Pseudo"| Pseudo["Pseudo Trade (Paper)"]
    Note -->|"Spawn Real"| Real["Real Trade (Live)"]
    Pseudo -->|"Promote or Twin Link"| Real

    Pseudo --> PExec["Virtual Fills + Thread Notes"]
    Real --> RExec["Real Fills (Scale In/Out) + Thread Notes"]

    PExec --> PStats["Pseudo Analytics (Paper PnL / R)"]
    RExec --> RStats["Real Analytics (Live PnL / Equity)"]
    PStats --> Compare["Pseudo vs Real Comparison"]
    RStats --> Compare
```

---

## 2. System Architecture & Tech Stack

- **Backend**: Python 3.14 + **FastAPI** + **SQLAlchemy 2.0** + **Pydantic v2** + `httpx` (async quote fetching).
- **Database & Storage**: Local **SQLite** database (`data/trade_log.db`) + local image storage (`data/uploads/`).
- **Frontend**: **React + TypeScript + Vite + Tailwind CSS**, `lucide-react` icons, and `recharts` for equity/PnL charts.
- **Portability**: Built-in **CSV** and **JSON** export endpoints for messages, trades, and executions.

> [!IMPORTANT]
> Because `/mnt/f/agents/trade_log` resides on a WSL-mounted Windows drive (DrvFs), SQLite will be configured with `PRAGMA journal_mode=TRUNCATE`, `PRAGMA synchronous=NORMAL`, `PRAGMA foreign_keys=ON`, and `busy_timeout=5000` rather than `WAL` mode, avoiding shared-memory (`-shm`) locking issues on DrvFs.

### Project Directory Layout

```text
/mnt/f/agents/trade_log/
├── backend/
│   ├── app/
│   │   ├── main.py              # FastAPI app, CORS, static upload mount
│   │   ├── database.py          # SQLite engine & DrvFs-safe PRAGMA setup
│   │   ├── models.py            # SQLAlchemy ORM models
│   │   ├── schemas.py           # Pydantic request/response schemas
│   │   ├── services/
│   │   │   ├── parser.py        # $TICKER and #tag extraction from message text
│   │   │   ├── pnl.py           # Decimal-based scale in/out accounting & R-multiples
│   │   │   ├── quotes.py        # Stock/ETF (Yahoo) & Crypto (Coinbase/Binance) quotes + cache
│   │   │   └── exporter.py      # CSV & JSON full-data export
│   │   └── routers/
│   │       ├── messages.py      # Stream CRUD, filtering, ticker/tag feeds
│   │       ├── trades.py        # Pseudo & Real trade CRUD, fills, promote/link
│   │       ├── quotes.py        # Batch live quote refresh & manual price override
│   │       ├── attachments.py   # Clipboard/file image upload & serving
│   │       └── analytics.py     # Separated Real vs Pseudo KPIs, equity curves, comparisons
│   ├── tests/                   # Pytest suite (PnL math, lifecycle, API integration)
│   └── requirements.txt
├── frontend/
│   ├── src/
│   │   ├── api/                 # Typed API client
│   │   ├── components/
│   │   │   ├── QuickComposer.tsx      # Unified message / trade quick-entry + Ctrl+V image paste
│   │   │   ├── StreamFeed.tsx         # Filterable chronological feed (Notes, Pseudo, Real)
│   │   │   ├── TradeTable.tsx         # Open & closed positions with live unrealized PnL
│   │   │   ├── TradeDetailDrawer.tsx  # Execution ladder (scale in/out) + Trade Thread
│   │   │   ├── ExecutionModal.tsx     # Add partial entry/exit fill
│   │   │   ├── TickerHub.tsx          # All notes, pseudo trades & real trades for $TICKER
│   │   │   └── AnalyticsView.tsx      # Strictly separated Real, Pseudo, and Comparison tabs
│   │   ├── App.tsx
│   │   └── main.tsx
│   └── package.json
├── data/                        # Git-ignored runtime state
│   ├── trade_log.db
│   └── uploads/
└── scripts/
    └── dev.sh                   # Starts backend & frontend together
```

---

## 3. Data Model & Accounting Rules

```mermaid
erDiagram
    TRADES ||--o{ EXECUTIONS : "has fills"
    TRADES ||--o{ MESSAGES : "thread updates"
    MESSAGES ||--o{ TRADES : "origin_message_id"
    TRADES ||--o| TRADES : "linked_trade_id (Pseudo <-> Real)"
    MESSAGES ||--o{ ATTACHMENTS : "screenshots"
    TRADES ||--o{ ATTACHMENTS : "chart images"

    MESSAGES {
        int id PK
        string message_type "MARKET_NOTE | TRADE_UPDATE | SYSTEM_EVENT"
        int trade_id FK "nullable (null = unrelated market message)"
        string content
        string tickers_json "extracted + manual $TICKER list"
        string tags_json "extracted + manual #tags"
        string sentiment "BULLISH | BEARISH | NEUTRAL | null"
        datetime created_at
        datetime updated_at
    }

    TRADES {
        int id PK
        string trade_kind "PSEUDO | REAL"
        string asset_class "STOCK | ETF | CRYPTO"
        string symbol "normalized ticker e.g. NVDA, BTC-USD"
        string side "LONG | SHORT"
        string status "PLANNED | OPEN | CLOSED | CANCELLED"
        decimal planned_entry "nullable"
        decimal stop_loss "nullable"
        decimal target_price "nullable"
        decimal pseudo_exit_price "optional quick-close for sizeless pseudo trades"
        string thesis "initial setup summary"
        string tags_json "setup & mistake tags"
        int origin_message_id FK "nullable link to initial Market Note"
        int linked_trade_id FK "nullable link between Pseudo & Real trade"
        datetime opened_at
        datetime closed_at
        datetime created_at
    }

    EXECUTIONS {
        int id PK
        int trade_id FK
        string action "ENTRY | EXIT"
        decimal quantity
        decimal price
        decimal fee
        datetime executed_at
        string notes
    }

    ATTACHMENTS {
        int id PK
        int message_id FK "nullable"
        int trade_id FK "nullable"
        string file_path
        string original_name
        string mime_type
        datetime created_at
    }

    PRICE_CACHE {
        string symbol PK
        string asset_class
        decimal price
        decimal change_pct_24h
        string source "YAHOO | COINBASE | BINANCE | MANUAL"
        datetime updated_at
    }
```

### Scaling In / Out & PnL Calculation (`pnl.py`)
All financial calculations use Python `Decimal` to support fractional crypto sizes and exact fee accounting:

- **Scaling In (`ENTRY` fill of qty $q$ at price $p$, fee $f$)**:
  - Updates weighted average entry on current open size:
    $$\text{avg\_entry}_{\text{new}} = \frac{(\text{open\_qty} \times \text{avg\_entry}_{\text{old}}) + (q \times p)}{\text{open\_qty} + q}$$
  - Increases $\text{open\_qty}$ by $q$ and transitions `PLANNED -> OPEN`.
- **Scaling Out (`EXIT` fill of qty $q \le \text{open\_qty}$ at price $p$, fee $f$)**:
  - Realizes gross PnL on the closed tranche:
    - `LONG`: $(p - \text{avg\_entry}) \times q$
    - `SHORT`: $(\text{avg\_entry} - p) \times q$
  - Reduces $\text{open\_qty}$ by $q$ while keeping $\text{avg\_entry}$ constant for the remaining position.
  - When $\text{open\_qty} == 0$, automatically sets status to `CLOSED` (with an option to keep adding post-mortem notes).
- **Net PnL & R-Multiples**:
  - $\text{Net Realized PnL} = \text{Gross Realized PnL} - \text{Allocated Fees}$.
  - $\text{Unrealized PnL}$ uses live cached price $p_{\text{live}}$ against remaining $\text{open\_qty}$ and $\text{avg\_entry}$.
  - When `stop_loss` is set, initial risk per unit $R_{\text{unit}} = |\text{entry} - \text{stop\_loss}|$, enabling live and realized **R-Multiple** tracking for both sized trades and sizeless Pseudo trades.

> [!TIP]
> **Frictionless Pseudo Trades**: If you want to track a quick paper idea without choosing a position size (e.g., *"Pseudo Long $SOL @ 185, stop 175, target 215"*), you can either enter fills normally or open/close with price-only (`quantity = 1` or sizeless mode) and still get exact `% Return` and `R-Multiple` metrics.

---

## 4. Live Market Quotes Design

Zero-API-key default providers so live PnL works immediately out of the box:

- **Crypto (`CRYPTO`)**: Queries **Coinbase Spot API** (`api.coinbase.com`) with **Binance** (`api.binance.com`) fallback (normalizing symbols like `BTC`, `ETH`, `SOL` -> `BTC-USD` / `BTCUSDT`).
- **Stocks & ETFs (`STOCK`, `ETF`)**: Queries **Yahoo Finance** chart/quote endpoint via `httpx`.
- **Caching & Offline Safety**:
  - Quotes are cached in `price_cache` (default 30s TTL) and fetched asynchronously in batches for all `OPEN` Real and Pseudo positions.
  - Includes a **Manual Price Override** input per ticker so unrealized PnL works even offline or for custom/illiquid tickers.

---

## 5. User Interface Views

1. **The Desk (Stream + Quick Capture)**
   - **Quick Composer**: Write a standalone Market Note (`$TICKER` and `#tag` autocomplete/highlighting + `Ctrl+V` chart screenshot paste), attach an update to an open trade, or toggle inline `Pseudo` / `Real` ticket fields to open a trade directly from the composer.
   - **Unified Feed**: Filterable by `All` | `Market Notes` | `Pseudo` | `Real` | `$TICKER` | `#tag` | date/text search. Market Notes have 1-click **"Start Pseudo Trade"** and **"Start Real Trade"** actions.
2. **Trades Workspace (Open & Closed Positions)**
   - Dedicated tabs for **Real Trades** and **Pseudo Trades** (never mixed in totals).
   - Live position table showing Symbol, Side, Open Qty, Avg Entry, Live Price, Stop/Target progress bar, Unrealized PnL (`$` / `%` / `R`), Realized PnL (from partial exits), and quick buttons: `+ Scale In`, `- Scale Out`, `Close`, `Promote to Real`.
   - Slide-over **Trade Detail Drawer** showing the execution fill table, chart gallery, linked origin note / twin trade, and chronological **Trade Thread**.
3. **Ticker Research Hub (`$TICKER` View)**
   - Clicking any `$TICKER` badge opens a consolidated dossier of every prior unrelated Market Note, Pseudo Trade, and Real Trade on that asset—turning scattered observations into an actionable research timeline.
4. **Analytics & Comparison Dashboard**
   - **Real Performance Tab**: Net PnL, Win Rate, Profit Factor, Expectancy, Avg Win/Loss, Avg R, Fees, cumulative Equity Curve, and breakdown by `$TICKER` & `#setup` tag.
   - **Pseudo Performance Tab**: Same KPI suite isolated strictly to Pseudo trades.
   - **Pseudo vs. Real Comparison Tab**: Side-by-side comparison of paper vs. live metrics plus direct diff cards for linked Pseudo <-> Real twin trades (highlighting execution slippage, hesitation, or early exits).
5. **Data & Export Modal**
   - Export Messages, Pseudo Trades, Real Trades, and Executions as **CSV** or **JSON** backup.

---

## 6. Phased Implementation & Verification Plan

1. **Phase 1 — Backend Foundation & Core Domain**
   - Initialize FastAPI project, DrvFs-safe SQLite setup, SQLAlchemy models, `$TICKER`/`#tag` parser, and `Decimal` scale-in/scale-out PnL engine.
   - Build CRUD & lifecycle endpoints for Messages, Trades (Pseudo & Real), Executions, Promote/Link actions, Attachments, Live Quotes, Analytics, and CSV/JSON Export.
2. **Phase 2 — Automated Backend Verification**
   - Write `pytest` tests covering: standalone market notes, `$TICKER`/`#tag` parsing, long & short multi-fill scaling in/out math, fees, R-multiples, spawning trades from notes, promoting pseudo -> real trades, strict Real vs. Pseudo analytics isolation, and CSV/JSON export.
3. **Phase 3 — Frontend Web Application**
   - Scaffold React + TypeScript + Vite + Tailwind app.
   - Build Quick Composer (with clipboard screenshot paste), Filterable Stream Feed, Trades Workspace with Scale In/Out modals & Trade Detail Drawer, Ticker Hub, Analytics Dashboard, and Export controls.
4. **Phase 4 — End-to-End Verification & Launch Script**
   - Build frontend production check (`tsc && vite build`), verify live API + quote fetching + upload flow end-to-end, and add `scripts/dev.sh` + `README.md` for single-command local startup.
