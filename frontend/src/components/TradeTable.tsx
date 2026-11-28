import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  FlaskConical,
  Link2,
  Loader2,
  MessageSquare,
  MinusCircle,
  Pencil,
  Plus,
  PlusCircle,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Wallet,
  X,
} from 'lucide-react';
import { api } from '../api/client';
import type { AssetClass, TradeKind, TradeOut, TradeStatus } from '../types/api';
import {
  calculateBookHeat,
  calculateTradeRisk,
  formatCurrency,
  formatPercent,
  formatPrice,
  formatQty,
  formatR,
  parseNumberInput,
  PER_TRADE_RISK_LIMIT_PCT,
  pnlTextColor,
  TOTAL_POSITION_RISK_LIMIT_PCT,
} from '../utils/format';
import { AssetBadge, SideBadge, StatusBadge, TagPill, TickerPill } from './Badges';
import type { ExecutionModalMode } from './ExecutionModal';

interface TradeTableProps {
  trades: TradeOut[];
  loading: boolean;
  activeKind: TradeKind;
  aum: number | null;
  onUpdateAum: (aum: number | null) => Promise<void>;
  onActiveKindChange: (kind: TradeKind) => void;
  onOpenTrade: (tradeId: number) => void;
  onOpenTicker: (symbol: string) => void;
  onTradeAction: (trade: TradeOut, mode: ExecutionModalMode) => void;
  onNewTrade: (kind: TradeKind) => void;
  onQuotesRefreshed: () => Promise<void>;
  onToast: (type: 'success' | 'error' | 'info', message: string) => void;
}

const LevelBar: React.FC<{ trade: TradeOut }> = ({ trade }) => {
  const stop = trade.stop_loss;
  const target = trade.target_price;
  const entry = trade.metrics.avg_entry_price ?? trade.planned_entry;
  const live = trade.metrics.live_price;

  if (stop === null && target === null) {
    return <span className="text-[11px] text-zinc-600 font-num">No levels</span>;
  }

  // Compute progress between stop (0%) and target (100%)
  let progressPct: number | null = null;
  let entryPct: number | null = null;
  if (stop !== null && target !== null && target !== stop) {
    const span = target - stop;
    if (live !== null) {
      progressPct = Math.max(0, Math.min(100, ((live - stop) / span) * 100));
    }
    if (entry !== null) {
      entryPct = Math.max(0, Math.min(100, ((entry - stop) / span) * 100));
    }
  }

  return (
    <div className="min-w-[130px] max-w-[165px]">
      <div className="flex items-center justify-between text-[10px] font-num mb-1 gap-2">
        <span className="text-rose-400/90" title="Stop Loss">
          SL {stop !== null ? formatPrice(stop) : '—'}
        </span>
        <span className="text-emerald-400/90" title="Target Price">
          TP {target !== null ? formatPrice(target) : '—'}
        </span>
      </div>
      {stop !== null && target !== null && (
        <div className="relative h-1.5 w-full rounded-full bg-zinc-800 overflow-hidden">
          {progressPct !== null && (
            <div
              className={`h-full rounded-full transition-all ${
                entryPct !== null && progressPct >= entryPct ? 'bg-emerald-500/80' : 'bg-rose-500/80'
              }`}
              style={{ width: `${progressPct}%` }}
            />
          )}
          {entryPct !== null && (
            <div
              className="absolute top-0 bottom-0 w-0.5 bg-zinc-200/80"
              style={{ left: `${entryPct}%` }}
              title={`Entry ${formatPrice(entry)}`}
            />
          )}
        </div>
      )}
    </div>
  );
};

export const TradeTable: React.FC<TradeTableProps> = ({
  trades,
  loading,
  activeKind,
  aum,
  onUpdateAum,
  onActiveKindChange,
  onOpenTrade,
  onOpenTicker,
  onTradeAction,
  onNewTrade,
  onQuotesRefreshed,
  onToast,
}) => {
  const [statusFilter, setStatusFilter] = useState<'ALL' | TradeStatus>('OPEN');
  const [assetFilter, setAssetFilter] = useState<'ALL' | AssetClass>('ALL');
  const [search, setSearch] = useState('');
  const [refreshingQuotes, setRefreshingQuotes] = useState(false);

  // Total AUM inline editor state (scoped to activeKind: REAL or PSEUDO)
  const [editingAum, setEditingAum] = useState(false);
  const [aumDraft, setAumDraft] = useState('');
  const [savingAum, setSavingAum] = useState(false);

  // Inline manual price override popover state
  const [overrideTradeId, setOverrideTradeId] = useState<number | null>(null);
  const [overridePrice, setOverridePrice] = useState('');
  const [savingOverride, setSavingOverride] = useState(false);

  useEffect(() => {
    setEditingAum(false);
    setAumDraft(aum !== null ? String(aum) : '');
  }, [activeKind, aum]);

  // Strictly isolate trades to ONLY the activeKind tab (Real vs Pseudo)
  const kindTrades = useMemo(
    () => trades.filter((t) => t.trade_kind === activeKind),
    [trades, activeKind],
  );

  // Isolated Portfolio Heat / Total Position Risk for ONLY the activeKind book
  const bookHeat = useMemo(() => calculateBookHeat(kindTrades, aum), [kindTrades, aum]);

  const handleSaveAum = async () => {
    const trimmed = aumDraft.trim();
    if (!trimmed) {
      setSavingAum(true);
      try {
        await onUpdateAum(null);
        setEditingAum(false);
      } finally {
        setSavingAum(false);
      }
      return;
    }
    const val = parseNumberInput(trimmed.replace(/[$,\s]/g, ''));
    if (val === null || val <= 0) {
      onToast('error', 'Enter a valid positive Total AUM amount (or leave blank to clear).');
      return;
    }
    setSavingAum(true);
    try {
      await onUpdateAum(val);
      setEditingAum(false);
    } finally {
      setSavingAum(false);
    }
  };

  // Tab-isolated live summary metrics (NEVER mixes Real & Pseudo)
  const summary = useMemo(() => {
    let openCount = 0;
    let plannedCount = 0;
    let closedCount = 0;
    let unrealizedPnl = 0;
    let realizedNetPnl = 0;
    let totalFees = 0;

    for (const t of kindTrades) {
      if (t.status === 'OPEN') openCount++;
      else if (t.status === 'PLANNED') plannedCount++;
      else if (t.status === 'CLOSED') closedCount++;

      if (!t.metrics.is_sizeless) {
        if (t.metrics.unrealized_pnl !== null) unrealizedPnl += t.metrics.unrealized_pnl;
        realizedNetPnl += t.metrics.realized_pnl_net || 0;
        totalFees += t.metrics.total_fees || 0;
      }
    }

    return {
      total: kindTrades.length,
      openCount,
      plannedCount,
      closedCount,
      unrealizedPnl,
      realizedNetPnl,
      totalNetPnl: realizedNetPnl + unrealizedPnl,
      totalFees,
    };
  }, [kindTrades]);

  const filteredTrades = useMemo(() => {
    const q = search.trim().toLowerCase();
    return kindTrades.filter((t) => {
      if (statusFilter !== 'ALL' && t.status !== statusFilter) return false;
      if (assetFilter !== 'ALL' && t.asset_class !== assetFilter) return false;
      if (q) {
        const hay = `${t.symbol} ${t.thesis || ''} ${t.tags.join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [kindTrades, statusFilter, assetFilter, search]);

  const handleRefreshQuotes = async () => {
    setRefreshingQuotes(true);
    try {
      const openSymbols = kindTrades
        .filter((t) => t.status === 'OPEN' || t.status === 'PLANNED')
        .map((t) => ({ symbol: t.symbol, asset_class: t.asset_class }));
      const res = await api.refreshQuotes({ force: true, items: openSymbols.length ? openSymbols : undefined });
      await onQuotesRefreshed();
      const errCount = Object.keys(res.errors || {}).length;
      if (errCount > 0) {
        onToast('info', `Refreshed ${res.quotes.length} quote(s); ${errCount} unavailable (use manual override)`);
      } else {
        onToast('success', `Refreshed ${res.quotes.length} live quote${res.quotes.length === 1 ? '' : 's'}`);
      }
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Failed to refresh quotes');
    } finally {
      setRefreshingQuotes(false);
    }
  };

  const handleSaveManualPrice = async (trade: TradeOut) => {
    const p = parseNumberInput(overridePrice);
    if (p === null || p <= 0) {
      onToast('error', 'Enter a valid positive price');
      return;
    }
    setSavingOverride(true);
    try {
      await api.setManualQuote({
        symbol: trade.symbol,
        asset_class: trade.asset_class,
        price: p,
      });
      setOverrideTradeId(null);
      await onQuotesRefreshed();
      onToast('success', `Manual price set for $${trade.symbol}: ${formatPrice(p)}`);
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Failed to set manual quote');
    } finally {
      setSavingOverride(false);
    }
  };

  const realCount = useMemo(() => trades.filter((t) => t.trade_kind === 'REAL').length, [trades]);
  const pseudoCount = useMemo(() => trades.filter((t) => t.trade_kind === 'PSEUDO').length, [trades]);

  const isPseudo = activeKind === 'PSEUDO';

  return (
    <div className="space-y-4">
      {/* Strict Real vs Pseudo Top Split Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="inline-flex items-center gap-2 p-1 rounded-xl bg-[#111114] border border-zinc-800">
          <button
            type="button"
            onClick={() => onActiveKindChange('REAL')}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold transition-all border ${
              activeKind === 'REAL'
                ? 'bg-emerald-500/20 text-emerald-200 border-emerald-400/50 shadow-sm'
                : 'text-zinc-400 border-transparent hover:text-zinc-200 hover:bg-zinc-800/60'
            }`}
          >
            <ShieldCheck className="w-4 h-4 text-emerald-400" />
            <span>REAL · LIVE TRADES</span>
            <span className="font-num px-1.5 py-0.5 rounded bg-black/30 text-[11px]">{realCount}</span>
          </button>

          <button
            type="button"
            onClick={() => onActiveKindChange('PSEUDO')}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold transition-all border ${
              activeKind === 'PSEUDO'
                ? 'bg-amber-500/15 text-amber-200 border-dashed border-amber-400/70 shadow-sm'
                : 'text-zinc-400 border-transparent hover:text-zinc-200 hover:bg-zinc-800/60'
            }`}
          >
            <FlaskConical className="w-4 h-4 text-amber-400" />
            <span>PSEUDO · PAPER TRADES</span>
            <span className="font-num px-1.5 py-0.5 rounded bg-black/30 text-[11px]">{pseudoCount}</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={refreshingQuotes}
            onClick={() => void handleRefreshQuotes()}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-xs font-medium text-zinc-200 transition-colors disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-zinc-400 ${refreshingQuotes ? 'animate-spin text-zinc-100' : ''}`} />
            <span>{refreshingQuotes ? 'Refreshing...' : 'Refresh Live Quotes'}</span>
          </button>

          <button
            type="button"
            onClick={() => onNewTrade(activeKind)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors bg-zinc-100 hover:bg-white text-zinc-950"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>New {isPseudo ? 'Pseudo' : 'Real'} Trade</span>
          </button>
        </div>
      </div>

      {/* Strictly Isolated Live Summary Bar + Total AUM & Position Risk (Heat) */}
      <div
        className={`p-4 rounded-xl border space-y-4 ${
          isPseudo
            ? 'bg-[#111114] border-dashed border-amber-500/40'
            : 'bg-[#111114] border-zinc-800/90'
        }`}
      >
        {/* Top Row: Total AUM + Total Position Risk (6% Limit) */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 pb-3.5 border-b border-zinc-800/80">
          {/* Total AUM Setter */}
          <div className="md:col-span-5 p-3 rounded-xl bg-[#09090b]/85 border border-zinc-800 flex flex-col justify-between">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                <Wallet className="w-3.5 h-3.5 text-zinc-400" />
                {isPseudo ? 'Pseudo Book Total AUM' : 'Real Book Total AUM'}
              </span>
              {!editingAum && (
                <button
                  type="button"
                  onClick={() => {
                    setAumDraft(aum !== null ? String(aum) : '');
                    setEditingAum(true);
                  }}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium bg-zinc-800 hover:bg-zinc-700 text-zinc-200 border border-zinc-700 transition-colors"
                >
                  <Pencil className="w-3 h-3" />
                  {aum !== null ? 'Edit AUM' : 'Set AUM'}
                </button>
              )}
            </div>

            {editingAum ? (
              <div className="mt-2 flex items-center gap-1.5">
                <div className="relative flex-1">
                  <span className="absolute left-2.5 top-1/2 -tranzinc-y-1/2 text-xs text-zinc-500 font-num">
                    $
                  </span>
                  <input
                    type="number"
                    step="any"
                    min="0"
                    value={aumDraft}
                    onChange={(e) => setAumDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') void handleSaveAum();
                      if (e.key === 'Escape') setEditingAum(false);
                    }}
                    placeholder="e.g. 100000"
                    className="input-desk w-full pl-6 py-1.5 font-num text-sm"
                    autoFocus
                  />
                </div>
                <button
                  type="button"
                  disabled={savingAum}
                  onClick={() => void handleSaveAum()}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-zinc-100 hover:bg-white text-zinc-950 disabled:opacity-50"
                >
                  {savingAum ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                  Save
                </button>
                <button
                  type="button"
                  onClick={() => setEditingAum(false)}
                  className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800"
                  title="Cancel"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            ) : (
              <div className="mt-1.5 flex items-baseline justify-between gap-2">
                <div className="font-num text-lg font-bold text-zinc-100">
                  {aum !== null ? formatCurrency(aum) : <span className="text-zinc-500 text-sm font-normal">Not set</span>}
                </div>
                {aum !== null && (
                  <span className="text-[11px] font-num text-zinc-400">
                    2% = {formatCurrency(aum * 0.02)} · 6% = {formatCurrency(aum * 0.06)}
                  </span>
                )}
              </div>
            )}
          </div>

          {/* Total Position Risk (Portfolio Heat) */}
          <div
            className={`md:col-span-7 p-3 rounded-xl border transition-colors ${
              bookHeat.exceedsLimit
                ? 'bg-rose-500/15 border-rose-500/80 ring-1 ring-rose-500/40'
                : 'bg-[#09090b]/85 border-zinc-800'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                {bookHeat.exceedsLimit ? (
                  <ShieldAlert className="w-4 h-4 text-rose-400 animate-pulse" />
                ) : (
                  <AlertTriangle className="w-3.5 h-3.5 text-zinc-400" />
                )}
                <span
                  className={`text-[10px] font-semibold uppercase tracking-wider ${
                    bookHeat.exceedsLimit ? 'text-rose-200' : 'text-zinc-400'
                  }`}
                >
                  Total Position Risk (Open Heat · {TOTAL_POSITION_RISK_LIMIT_PCT}% Cap)
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {bookHeat.exceedsLimit && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider bg-rose-500 text-white shadow-sm">
                    <AlertTriangle className="w-3 h-3" />
                    Exceeds {TOTAL_POSITION_RISK_LIMIT_PCT}% Limit
                  </span>
                )}
                {bookHeat.overLimitTradesCount > 0 && (
                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold bg-rose-500/20 text-rose-200 border border-rose-500/50">
                    {bookHeat.overLimitTradesCount} trade{bookHeat.overLimitTradesCount > 1 ? 's' : ''} &gt;{PER_TRADE_RISK_LIMIT_PCT}%
                  </span>
                )}
                {bookHeat.unprotectedOpenCount > 0 && (
                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold bg-amber-500/15 text-amber-300 border border-amber-500/40">
                    +{bookHeat.unprotectedOpenCount} open w/o SL
                  </span>
                )}
              </div>
            </div>

            <div className="mt-1.5 flex flex-wrap items-baseline justify-between gap-2">
              <div className="flex items-baseline gap-2.5 font-num">
                <span
                  className={`text-lg font-bold ${
                    bookHeat.exceedsLimit
                      ? 'text-rose-300'
                      : bookHeat.totalRiskUsd > 0
                        ? 'text-zinc-100'
                        : 'text-emerald-400'
                  }`}
                >
                  {bookHeat.totalRiskPct !== null
                    ? `${bookHeat.totalRiskPct.toFixed(2)}%`
                    : aum === null
                      ? 'Set AUM for %'
                      : '0.00%'}
                </span>
                <span
                  className={`text-xs font-semibold ${
                    bookHeat.exceedsLimit ? 'text-rose-200' : 'text-zinc-400'
                  }`}
                >
                  ({formatCurrency(bookHeat.totalRiskUsd)} at stop)
                </span>
              </div>
              {bookHeat.totalRiskPct !== null && (
                <span className="text-[11px] font-num text-zinc-400">
                  {bookHeat.totalRiskPct <= TOTAL_POSITION_RISK_LIMIT_PCT
                    ? `${(TOTAL_POSITION_RISK_LIMIT_PCT - bookHeat.totalRiskPct).toFixed(2)}% headroom left`
                    : `+${(bookHeat.totalRiskPct - TOTAL_POSITION_RISK_LIMIT_PCT).toFixed(2)}% over cap`}
                </span>
              )}
            </div>

            {/* Heat Progress Bar (0% -> 6%+) */}
            {bookHeat.totalRiskPct !== null && (
              <div className="mt-2 h-1.5 w-full rounded-full bg-zinc-800 overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all ${
                    bookHeat.exceedsLimit
                      ? 'bg-rose-500'
                      : bookHeat.totalRiskPct >= 4.5
                        ? 'bg-amber-400'
                        : 'bg-emerald-500'
                  }`}
                  style={{
                    width: `${Math.min(100, (bookHeat.totalRiskPct / TOTAL_POSITION_RISK_LIMIT_PCT) * 100)}%`,
                  }}
                />
              </div>
            )}
          </div>
        </div>

        {/* Bottom Row: Book PnL Summary */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-4">
          <div>
            <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400 flex items-center gap-1.5">
              {isPseudo ? (
                <span className="text-amber-300">PAPER BOOK</span>
              ) : (
                <span className="text-emerald-300">LIVE BOOK</span>
              )}
            </div>
            <div className="mt-1 font-num text-base font-bold text-zinc-100">
              {summary.openCount} Open
              <span className="text-xs font-normal text-zinc-400 ml-1.5">
                / {summary.plannedCount} Plan · {summary.closedCount} Closed
              </span>
            </div>
          </div>

          <div>
            <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
              Unrealized PnL
            </div>
            <div className={`mt-1 font-num text-base font-bold ${pnlTextColor(summary.unrealizedPnl)}`}>
              {formatCurrency(summary.unrealizedPnl, true)}
            </div>
          </div>

          <div>
            <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
              Realized Net PnL
            </div>
            <div className={`mt-1 font-num text-base font-bold ${pnlTextColor(summary.realizedNetPnl)}`}>
              {formatCurrency(summary.realizedNetPnl, true)}
            </div>
          </div>

          <div>
            <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
              Total Net PnL
            </div>
            <div className={`mt-1 font-num text-base font-bold ${pnlTextColor(summary.totalNetPnl)}`}>
              {formatCurrency(summary.totalNetPnl, true)}
            </div>
          </div>

          <div>
            <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
              Total Fees
            </div>
            <div className="mt-1 font-num text-base font-bold text-zinc-300">
              {formatCurrency(summary.totalFees)}
            </div>
          </div>
        </div>
      </div>

      {/* Prominent Risk Alert Banner when Total Position Risk > 6% */}
      {bookHeat.exceedsLimit && bookHeat.totalRiskPct !== null && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 rounded-xl bg-rose-500/15 border border-rose-500/70 text-rose-100 text-xs">
          <div className="flex items-center gap-2.5">
            <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0" />
            <span>
              <strong className="text-rose-200">Portfolio Heat Alert:</strong> Total{' '}
              {isPseudo ? 'Pseudo' : 'Real'} open position risk is{' '}
              <strong className="font-num text-white">
                {bookHeat.totalRiskPct.toFixed(2)}% ({formatCurrency(bookHeat.totalRiskUsd)})
              </strong>
              , exceeding the <strong className="font-num">{TOTAL_POSITION_RISK_LIMIT_PCT}%</strong>{' '}
              limit on <strong className="font-num">{formatCurrency(aum)}</strong> AUM.
            </span>
          </div>
          <span className="font-num text-[11px] font-semibold text-rose-300">
            Consider tightening stops or trimming size
          </span>
        </div>
      )}

      {/* Sub-filters */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 bg-[#111114]/80 border border-zinc-800/80 rounded-xl p-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          {(['OPEN', 'PLANNED', 'CLOSED', 'ALL'] as const).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors ${
                statusFilter === st
                  ? 'bg-zinc-700 text-white'
                  : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800/60'
              }`}
            >
              {st === 'ALL' ? 'All' : st.charAt(0) + st.slice(1).toLowerCase()}
            </button>
          ))}

          <span className="w-px h-4 bg-zinc-800 mx-1" />

          {(['ALL', 'STOCK', 'ETF', 'CRYPTO'] as const).map((ac) => (
            <button
              key={ac}
              type="button"
              onClick={() => setAssetFilter(ac)}
              className={`px-2 py-1 rounded-lg text-[11px] font-medium transition-colors ${
                assetFilter === ac
                  ? 'bg-zinc-800 text-zinc-100 border border-zinc-700'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              {ac === 'ALL' ? 'All Assets' : ac}
            </button>
          ))}
        </div>

        <div className="relative sm:w-56">
          <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-1/2 -tranzinc-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter symbol or tag..."
            className="input-desk w-full pl-8 py-1.5 text-xs"
          />
        </div>
      </div>

      {/* Positions Table */}
      <div
        className={`rounded-xl border overflow-hidden ${
          isPseudo
            ? 'bg-[#111114] border-dashed border-amber-500/40'
            : 'bg-[#111114] border-zinc-800/90'
        }`}
      >
        {loading ? (
          <div className="p-10 flex items-center justify-center gap-2 text-zinc-400 text-sm">
            <Loader2 className="w-4 h-4 animate-spin" />
            Loading {isPseudo ? 'pseudo' : 'real'} trades...
          </div>
        ) : filteredTrades.length === 0 ? (
          <div className="p-10 text-center">
            <p className="text-sm font-medium text-zinc-300">
              No {statusFilter === 'ALL' ? '' : statusFilter.toLowerCase() + ' '}
              {isPseudo ? 'Pseudo' : 'Real'} trades found.
            </p>
            <p className="text-xs text-zinc-500 mt-1">
              Click “New {isPseudo ? 'Pseudo' : 'Real'} Trade” or spawn one from a Market Note on the Desk.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-zinc-800 bg-[#0d0d10] text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                  <th className="py-3 px-4">Symbol</th>
                  <th className="py-3 px-3">Side / Status</th>
                  <th className="py-3 px-3 text-right">Open Qty</th>
                  <th className="py-3 px-3 text-right">Avg Entry</th>
                  <th className="py-3 px-3 text-right">Live Price</th>
                  <th className="py-3 px-3">Stop / Target</th>
                  <th className="py-3 px-3 text-right">Risk (≤2%)</th>
                  <th className="py-3 px-3 text-right">Unrealized</th>
                  <th className="py-3 px-3 text-right">Realized</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/70 text-xs">
                {filteredTrades.map((trade) => {
                  const m = trade.metrics;
                  const entryDisplay = m.avg_entry_price ?? trade.planned_entry;
                  const isOpen = trade.status === 'OPEN';
                  const isPlanned = trade.status === 'PLANNED';
                  const isClosed = trade.status === 'CLOSED';
                  const risk = calculateTradeRisk(trade, aum);

                  return (
                    <tr
                      key={trade.id}
                      onClick={() => onOpenTrade(trade.id)}
                      className={`transition-colors cursor-pointer group ${
                        risk.exceedsLimit
                          ? 'bg-rose-500/[0.08] hover:bg-rose-500/[0.14] border-l-2 border-l-rose-500'
                          : 'hover:bg-zinc-800/40'
                      }`}
                    >
                      {/* Symbol */}
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-2">
                          <TickerPill
                            symbol={trade.symbol}
                            assetClass={trade.asset_class}
                            onClick={onOpenTicker}
                            size="md"
                          />
                          <AssetBadge assetClass={trade.asset_class} />
                          {trade.linked_trade_id && (
                            <span
                              className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-300 border border-zinc-700 text-[10px]"
                              title={`Linked twin trade #${trade.linked_trade_id}`}
                            >
                              <Link2 className="w-2.5 h-2.5" />
                              Twin
                            </span>
                          )}
                        </div>
                        {trade.tags.length > 0 && (
                          <div className="flex flex-wrap gap-1 mt-1.5">
                            {trade.tags.slice(0, 3).map((tg) => (
                              <TagPill key={tg} tag={tg} />
                            ))}
                          </div>
                        )}
                      </td>

                      {/* Side & Status */}
                      <td className="py-3 px-3">
                        <div className="flex flex-col items-start gap-1">
                          <SideBadge side={trade.side} />
                          <StatusBadge status={trade.status} />
                        </div>
                      </td>

                      {/* Open Qty */}
                      <td className="py-3 px-3 text-right font-num">
                        {m.is_sizeless ? (
                          <span className="inline-flex px-1.5 py-0.5 rounded text-[10px] font-semibold bg-amber-500/15 text-amber-300 border border-dashed border-amber-500/40">
                            Sizeless
                          </span>
                        ) : (
                          <div>
                            <div className="text-zinc-100 font-semibold">{formatQty(m.open_qty)}</div>
                            {m.total_entry_qty > 0 && m.total_exit_qty > 0 && (
                              <div className="text-[10px] text-zinc-500">
                                of {formatQty(m.total_entry_qty)}
                              </div>
                            )}
                          </div>
                        )}
                      </td>

                      {/* Avg Entry */}
                      <td className="py-3 px-3 text-right font-num">
                        <div className="text-zinc-200 font-medium">{formatPrice(entryDisplay)}</div>
                        {isClosed && (m.avg_exit_price !== null || trade.pseudo_exit_price !== null) && (
                          <div className="text-[10px] text-zinc-500">
                            Exit {formatPrice(m.avg_exit_price ?? trade.pseudo_exit_price)}
                          </div>
                        )}
                      </td>

                      {/* Live Price + Manual Override Popover */}
                      <td
                        className="py-3 px-3 text-right font-num relative"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {overrideTradeId === trade.id ? (
                          <div className="inline-flex items-center gap-1 bg-[#09090b] border border-zinc-600 rounded-lg p-1">
                            <input
                              type="number"
                              step="any"
                              value={overridePrice}
                              onChange={(e) => setOverridePrice(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') void handleSaveManualPrice(trade);
                                if (e.key === 'Escape') setOverrideTradeId(null);
                              }}
                              className="w-20 bg-transparent text-right text-xs text-zinc-100 focus:outline-none font-num"
                              autoFocus
                            />
                            <button
                              type="button"
                              disabled={savingOverride}
                              onClick={() => void handleSaveManualPrice(trade)}
                              className="p-1 rounded bg-zinc-100 text-zinc-950 hover:bg-white"
                              title="Save manual price"
                            >
                              <Check className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setOverrideTradeId(null)}
                              className="p-1 rounded text-zinc-400 hover:text-white"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setOverrideTradeId(trade.id);
                              setOverridePrice(m.live_price !== null ? String(m.live_price) : '');
                            }}
                            className="inline-flex flex-col items-end group/price hover:text-white transition-colors"
                            title="Click to set Manual Price Override"
                          >
                            <span className="inline-flex items-center gap-1 text-zinc-100 font-medium">
                              {formatPrice(m.live_price)}
                              <Pencil className="w-2.5 h-2.5 text-zinc-600 group-hover/price:text-zinc-300" />
                            </span>
                            {m.live_price_source && (
                              <span className="text-[9px] uppercase tracking-wider text-zinc-500">
                                {m.live_price_source}
                              </span>
                            )}
                          </button>
                        )}
                      </td>

                      {/* Stop / Target Bar */}
                      <td className="py-3 px-3">
                        <LevelBar trade={trade} />
                      </td>

                      {/* Per-Trade Risk (Highlight > 2%) */}
                      <td className="py-3 px-3 text-right font-num">
                        {!isOpen ? (
                          <span className="text-zinc-600">—</span>
                        ) : m.is_sizeless ? (
                          risk.stopDistancePct !== null ? (
                            <div className="text-zinc-400 text-[11px]">
                              SL {risk.stopDistancePct.toFixed(1)}%
                            </div>
                          ) : (
                            <span className="inline-flex px-1.5 py-0.5 rounded text-[10px] font-semibold bg-amber-500/15 text-amber-300 border border-amber-500/35">
                              No SL
                            </span>
                          )
                        ) : risk.missingStop ? (
                          <span
                            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold bg-amber-500/15 text-amber-300 border border-amber-500/40"
                            title="Set a stop loss to calculate position risk"
                          >
                            <AlertTriangle className="w-3 h-3" />
                            No SL
                          </span>
                        ) : risk.isProtected ? (
                          <span
                            className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold bg-emerald-500/12 text-emerald-300 border border-emerald-500/30"
                            title="Stop loss is at or beyond breakeven"
                          >
                            0.00% · Safe
                          </span>
                        ) : risk.exceedsLimit && risk.riskPct !== null ? (
                          <div className="inline-flex flex-col items-end">
                            <span
                              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] font-bold bg-rose-500/20 text-rose-200 border border-rose-500/65"
                              title={`Position risk (${risk.riskPct.toFixed(2)}%) exceeds ${PER_TRADE_RISK_LIMIT_PCT}% per-trade limit`}
                            >
                              <AlertTriangle className="w-3 h-3 text-rose-400" />
                              {risk.riskPct.toFixed(2)}%
                            </span>
                            <span className="text-[10px] text-rose-300/90 mt-0.5">
                              {formatCurrency(risk.riskUsd)} (&gt;{PER_TRADE_RISK_LIMIT_PCT}%)
                            </span>
                          </div>
                        ) : (
                          <div>
                            <div className="text-zinc-200 font-semibold">
                              {risk.riskPct !== null
                                ? `${risk.riskPct.toFixed(2)}%`
                                : formatCurrency(risk.riskUsd)}
                            </div>
                            <div className="text-[10px] text-zinc-500">
                              {risk.riskPct !== null ? formatCurrency(risk.riskUsd) : 'Set AUM for %'}
                            </div>
                          </div>
                        )}
                      </td>

                      {/* Unrealized PnL */}
                      <td className="py-3 px-3 text-right font-num">
                        {isOpen ? (
                          <div>
                            {!m.is_sizeless && (
                              <div className={`font-semibold ${pnlTextColor(m.unrealized_pnl)}`}>
                                {formatCurrency(m.unrealized_pnl, true)}
                              </div>
                            )}
                            <div className="flex items-center justify-end gap-1.5 text-[11px]">
                              <span className={pnlTextColor(m.return_pct)}>
                                {formatPercent(m.return_pct)}
                              </span>
                              {(m.unrealized_r ?? m.total_r) !== null && (
                                <span className={`text-[10px] ${pnlTextColor(m.unrealized_r ?? m.total_r)}`}>
                                  ({formatR(m.unrealized_r ?? m.total_r)})
                                </span>
                              )}
                            </div>
                          </div>
                        ) : (
                          <span className="text-zinc-600">—</span>
                        )}
                      </td>

                      {/* Realized PnL */}
                      <td className="py-3 px-3 text-right font-num">
                        {m.is_sizeless ? (
                          isClosed ? (
                            <div>
                              <div className={`font-semibold ${pnlTextColor(m.return_pct)}`}>
                                {formatPercent(m.return_pct)}
                              </div>
                              {m.total_r !== null && (
                                <div className={`text-[10px] ${pnlTextColor(m.total_r)}`}>
                                  {formatR(m.total_r)}
                                </div>
                              )}
                            </div>
                          ) : (
                            <span className="text-zinc-600">—</span>
                          )
                        ) : (
                          <div>
                            <div className={`font-semibold ${pnlTextColor(m.realized_pnl_net)}`}>
                              {formatCurrency(m.realized_pnl_net, true)}
                            </div>
                            {isClosed && m.total_r !== null && (
                              <div className={`text-[10px] ${pnlTextColor(m.total_r)}`}>
                                {formatR(m.total_r)}
                              </div>
                            )}
                          </div>
                        )}
                      </td>

                      {/* Actions */}
                      <td
                        className="py-3 px-4 text-right"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="inline-flex items-center justify-end gap-1">
                          {(isOpen || isPlanned) && (
                            <button
                              type="button"
                              onClick={() => onTradeAction(trade, 'SCALE_IN')}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-300 border border-emerald-500/25 text-[11px] font-medium transition-colors"
                              title="Scale In (Add Entry Fill)"
                            >
                              <PlusCircle className="w-3 h-3" />
                              <span className="hidden xl:inline">In</span>
                            </button>
                          )}

                          {isOpen && !m.is_sizeless && m.open_qty > 0 && (
                            <button
                              type="button"
                              onClick={() => onTradeAction(trade, 'SCALE_OUT')}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-amber-500/10 hover:bg-amber-500/20 text-amber-300 border border-amber-500/25 text-[11px] font-medium transition-colors"
                              title="Scale Out (Partial Exit Fill)"
                            >
                              <MinusCircle className="w-3 h-3" />
                              <span className="hidden xl:inline">Out</span>
                            </button>
                          )}

                          {isOpen && (
                            <button
                              type="button"
                              onClick={() => onTradeAction(trade, 'CLOSE')}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-zinc-800 hover:bg-zinc-700 text-zinc-200 border border-zinc-700 text-[11px] font-medium transition-colors"
                              title="Close Position"
                            >
                              <CheckCircle2 className="w-3 h-3" />
                              <span className="hidden xl:inline">Close</span>
                            </button>
                          )}

                          {isPseudo && (
                            <button
                              type="button"
                              onClick={() => onTradeAction(trade, 'PROMOTE')}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-200 border border-emerald-400/40 text-[11px] font-semibold transition-colors"
                              title="Promote to Real Live Trade"
                            >
                              <ShieldCheck className="w-3 h-3" />
                              <span className="hidden 2xl:inline">Promote</span>
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => onOpenTrade(trade.id)}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-zinc-800 hover:bg-zinc-700 text-zinc-300 border border-zinc-700 text-[11px] font-medium transition-colors"
                            title="Open Trade Detail & Thread"
                          >
                            <MessageSquare className="w-3 h-3" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
