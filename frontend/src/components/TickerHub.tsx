import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Check,
  FlaskConical,
  Loader2,
  NotebookPen,
  Pencil,
  RefreshCw,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react';
import { api } from '../api/client';
import type {
  AssetClass,
  AttachmentOut,
  MessageOut,
  TickerDetailOut,
  TickerSummary,
  TradeKind,
  TradeOut,
} from '../types/api';
import {
  formatCurrency,
  formatDateTime,
  formatPercent,
  formatPrice,
  formatQty,
  formatR,
  formatRelativeTime,
  getAttachmentUrl,
  guessAssetClass,
  parseNumberInput,
  pnlTextColor,
} from '../utils/format';
import {
  AssetBadge,
  MarketNoteBadge,
  RichTickerText,
  SentimentBadge,
  SideBadge,
  StatusBadge,
  TagPill,
  TradeKindBadge,
  YahooChartLink,
} from './Badges';

interface TickerHubProps {
  selectedSymbol: string | null;
  refreshToken: number;
  onSelectSymbol: (symbol: string) => void;
  onOpenTrade: (tradeId: number) => void;
  onQuickLogForTicker: (symbol: string, mode: 'MARKET_NOTE' | 'PSEUDO' | 'REAL', assetClass?: AssetClass | null) => void;
  onSpawnTradeFromNote: (msg: MessageOut, kind: TradeKind) => void;
  onPreviewImage: (att: AttachmentOut) => void;
  onToast: (type: 'success' | 'error' | 'info', message: string) => void;
}

export const TickerHub: React.FC<TickerHubProps> = ({
  selectedSymbol,
  refreshToken,
  onSelectSymbol,
  onOpenTrade,
  onQuickLogForTicker,
  onSpawnTradeFromNote,
  onPreviewImage,
  onToast,
}) => {
  const [tickers, setTickers] = useState<TickerSummary[]>([]);
  const [loadingList, setLoadingList] = useState(true);
  const [detail, setDetail] = useState<TickerDetailOut | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [search, setSearch] = useState('');
  const [sectionTab, setSectionTab] = useState<'ALL' | 'NOTES' | 'PSEUDO' | 'REAL'>('ALL');
  const [refreshingQuote, setRefreshingQuote] = useState(false);
  const [editingPrice, setEditingPrice] = useState(false);
  const [manualPrice, setManualPrice] = useState('');

  const loadTickers = useCallback(async () => {
    setLoadingList(true);
    try {
      const list = await api.getTickers();
      setTickers(list);
      if (!selectedSymbol && list.length > 0) {
        onSelectSymbol(list[0].symbol);
      }
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Failed to load tickers');
    } finally {
      setLoadingList(false);
    }
  }, [selectedSymbol, onSelectSymbol, onToast]);

  const loadDetail = useCallback(
    async (sym: string) => {
      setLoadingDetail(true);
      try {
        const d = await api.getTickerDetail(sym);
        setDetail(d);
        setManualPrice(d.live_quote ? String(d.live_quote.price) : '');
      } catch (err) {
        onToast('error', err instanceof Error ? err.message : `Failed to load ${sym}`);
      } finally {
        setLoadingDetail(false);
      }
    },
    [onToast],
  );

  useEffect(() => {
    void loadTickers();
  }, [loadTickers, refreshToken]);

  useEffect(() => {
    if (selectedSymbol) {
      setEditingPrice(false);
      void loadDetail(selectedSymbol);
    } else {
      setDetail(null);
    }
  }, [selectedSymbol, refreshToken, loadDetail]);

  const filteredTickers = useMemo(() => {
    const q = search.trim().toUpperCase();
    if (!q) return tickers;
    return tickers.filter((t) => t.symbol.toUpperCase().includes(q));
  }, [tickers, search]);

  const activeSummary = useMemo(
    () => tickers.find((t) => t.symbol === selectedSymbol) || null,
    [tickers, selectedSymbol],
  );

  const inferredAssetClass: AssetClass =
    detail?.live_quote?.asset_class ||
    activeSummary?.asset_class ||
    (selectedSymbol ? guessAssetClass(selectedSymbol) : 'STOCK');

  const handleRefreshQuote = async () => {
    if (!selectedSymbol) return;
    setRefreshingQuote(true);
    try {
      const res = await api.refreshQuotes({
        force: true,
        items: [{ symbol: selectedSymbol, asset_class: inferredAssetClass }],
      });
      await Promise.all([loadDetail(selectedSymbol), loadTickers()]);
      if (res.errors?.[selectedSymbol]) {
        onToast('info', `Quote fetch failed for $${selectedSymbol}: ${res.errors[selectedSymbol]}. You can set a manual price.`);
      } else {
        onToast('success', `Updated live quote for $${selectedSymbol}`);
      }
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Failed to refresh quote');
    } finally {
      setRefreshingQuote(false);
    }
  };

  const handleSaveManualPrice = async () => {
    if (!selectedSymbol) return;
    const p = parseNumberInput(manualPrice);
    if (p === null || p <= 0) {
      onToast('error', 'Enter a valid price');
      return;
    }
    try {
      await api.setManualQuote({
        symbol: selectedSymbol,
        asset_class: inferredAssetClass,
        price: p,
      });
      setEditingPrice(false);
      await Promise.all([loadDetail(selectedSymbol), loadTickers()]);
      onToast('success', `Manual quote saved for $${selectedSymbol}`);
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Failed to save manual quote');
    }
  };

  const renderTradeCard = (t: TradeOut) => {
    const isPseudo = t.trade_kind === 'PSEUDO';
    const m = t.metrics;
    return (
      <div
        key={t.id}
        onClick={() => onOpenTrade(t.id)}
        className={`p-3.5 cursor-pointer transition-colors ${
          isPseudo
            ? 'card-pseudo hover:border-amber-400/80'
            : 'card-real hover:border-emerald-400/60'
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
          <div className="flex items-center gap-1.5">
            <TradeKindBadge kind={t.trade_kind} compact />
            <SideBadge side={t.side} />
            <StatusBadge status={t.status} />
            <span className="text-[11px] font-num text-zinc-500">#{t.id}</span>
          </div>
          <span className="text-[11px] font-num text-zinc-500">
            {formatRelativeTime(t.opened_at || t.created_at)}
          </span>
        </div>

        <div className="grid grid-cols-3 gap-2 text-xs font-num bg-[#09090b] rounded-lg p-2.5 border border-zinc-800/80">
          <div>
            <div className="text-[10px] text-zinc-500">Entry</div>
            <div className="text-zinc-200 font-semibold">
              {formatPrice(m.avg_entry_price ?? t.planned_entry)}
            </div>
          </div>
          <div>
            <div className="text-[10px] text-zinc-500">Size</div>
            <div className="text-zinc-200">
              {m.is_sizeless ? 'Sizeless' : `${formatQty(m.open_qty)} / ${formatQty(m.total_entry_qty)}`}
            </div>
          </div>
          <div className="text-right">
            <div className="text-[10px] text-zinc-500">PnL / Ret</div>
            <div className={`font-semibold ${pnlTextColor(m.total_pnl_net ?? m.return_pct)}`}>
              {m.is_sizeless
                ? formatPercent(m.return_pct)
                : formatCurrency(m.total_pnl_net ?? m.realized_pnl_net, true)}
            </div>
            {m.total_r !== null && (
              <div className={`text-[10px] ${pnlTextColor(m.total_r)}`}>{formatR(m.total_r)}</div>
            )}
          </div>
        </div>

        {t.thesis && (
          <p className="mt-2 text-xs text-zinc-300 line-clamp-2 leading-relaxed">{t.thesis}</p>
        )}
      </div>
    );
  };

  const marketNotes = useMemo(
    () => (detail?.messages || []).filter((m) => m.message_type === 'MARKET_NOTE' && !m.trade_id),
    [detail],
  );

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
      {/* Left Rail: Tracked Tickers */}
      <div className="lg:col-span-4 xl:col-span-3 space-y-3">
        <div className="card-surface p-3 space-y-2.5">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-300">
              Tracked Tickers ({tickers.length})
            </h3>
          </div>
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-1/2 -tranzinc-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search $SYMBOL..."
              className="input-desk w-full pl-8 py-1.5 text-xs font-num uppercase"
            />
          </div>

          {loadingList ? (
            <div className="py-8 flex justify-center text-zinc-400">
              <Loader2 className="w-4 h-4 animate-spin" />
            </div>
          ) : filteredTickers.length === 0 ? (
            <div className="py-6 text-center text-xs text-zinc-500">
              No tickers tracked yet. Mention <code className="text-zinc-300 font-num">$TICKER</code> in a note or log a trade.
            </div>
          ) : (
            <div className="space-y-1 max-h-[68vh] overflow-y-auto pr-0.5">
              {filteredTickers.map((tk) => {
                const active = tk.symbol === selectedSymbol;
                return (
                  <div
                    key={tk.symbol}
                    role="button"
                    tabIndex={0}
                    onClick={() => onSelectSymbol(tk.symbol)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onSelectSymbol(tk.symbol);
                      }
                    }}
                    className={`w-full cursor-pointer text-left p-2.5 rounded-lg border transition-colors ${
                      active
                        ? 'bg-zinc-800/90 border-zinc-600'
                        : 'bg-[#09090b]/70 border-zinc-800/80 hover:border-zinc-700 hover:bg-zinc-800/40'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="font-num text-sm font-bold text-zinc-100 truncate">
                          ${tk.symbol}
                        </span>
                        <YahooChartLink symbol={tk.symbol} assetClass={tk.asset_class} size="xs" />
                        {tk.open_count > 0 && (
                          <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0" title={`${tk.open_count} open`} />
                        )}
                      </div>
                      <span className="font-num text-xs font-medium text-zinc-200">
                        {formatPrice(tk.live_price)}
                      </span>
                    </div>

                    <div className="flex items-center justify-between mt-1.5 text-[10px] font-num">
                      <div className="flex items-center gap-2">
                        <span className="text-zinc-400">{tk.note_count}N</span>
                        <span className="text-amber-300/90">{tk.pseudo_count}P</span>
                        <span className="text-emerald-400/90">{tk.real_count}R</span>
                      </div>
                      <span className="text-zinc-500">
                        {formatRelativeTime(tk.latest_activity_at)}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Right Dossier Panel */}
      <div className="lg:col-span-8 xl:col-span-9 space-y-4">
        {!selectedSymbol ? (
          <div className="card-surface p-12 text-center">
            <p className="text-sm text-zinc-300 font-medium">Select a ticker to inspect its research dossier.</p>
            <p className="text-xs text-zinc-500 mt-1">
              All unrelated Market Notes, Pseudo Trades, and Real Trades for a symbol appear together here.
            </p>
          </div>
        ) : loadingDetail && !detail ? (
          <div className="card-surface p-12 flex items-center justify-center gap-2 text-zinc-400 text-sm">
            <Loader2 className="w-4 h-4 animate-spin" />
            Loading ${selectedSymbol} research hub...
          </div>
        ) : detail ? (
          <>
            {/* Ticker Header Card */}
            <div className="card-surface p-5">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div>
                  <div className="flex flex-wrap items-center gap-2.5">
                    <h2 className="font-num text-2xl font-bold text-zinc-100">${detail.symbol}</h2>
                    <YahooChartLink
                      symbol={detail.symbol}
                      assetClass={inferredAssetClass}
                      size="md"
                      showLabel
                    />
                    <AssetBadge assetClass={inferredAssetClass} />

                    {editingPrice ? (
                      <div className="inline-flex items-center gap-1 bg-[#09090b] border border-zinc-600 rounded-lg px-2 py-1">
                        <input
                          type="number"
                          step="any"
                          value={manualPrice}
                          onChange={(e) => setManualPrice(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') void handleSaveManualPrice();
                            if (e.key === 'Escape') setEditingPrice(false);
                          }}
                          className="w-24 bg-transparent font-num text-sm text-zinc-100 focus:outline-none"
                          autoFocus
                        />
                        <button
                          type="button"
                          onClick={() => void handleSaveManualPrice()}
                          className="p-1 rounded bg-zinc-100 text-zinc-950"
                        >
                          <Check className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingPrice(false)}
                          className="p-1 text-zinc-400 hover:text-white"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ) : (
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setEditingPrice(true)}
                          className="inline-flex items-center gap-1.5 font-num text-lg font-semibold text-zinc-100 hover:text-white transition-colors"
                          title="Click to set manual quote"
                        >
                          {formatPrice(detail.live_quote?.price)}
                          <Pencil className="w-3.5 h-3.5 text-zinc-500" />
                        </button>
                        {detail.live_quote?.source && (
                          <span className="text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-400">
                            {detail.live_quote.source}
                          </span>
                        )}
                        <button
                          type="button"
                          disabled={refreshingQuote}
                          onClick={() => void handleRefreshQuote()}
                          className="p-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-300 transition-colors"
                          title="Refresh live quote"
                        >
                          <RefreshCw className={`w-3.5 h-3.5 ${refreshingQuote ? 'animate-spin text-zinc-100' : ''}`} />
                        </button>
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-4 mt-2 text-xs text-zinc-400 font-num">
                    <span className="text-zinc-300">{marketNotes.length} Market Notes</span>
                    <span className="text-amber-300/90">{detail.pseudo_trades.length} Pseudo Trades</span>
                    <span className="text-emerald-400/90">{detail.real_trades.length} Real Trades</span>
                  </div>
                </div>

                {/* Quick Log Buttons */}
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onQuickLogForTicker(detail.symbol, 'MARKET_NOTE', inferredAssetClass)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-zinc-900 hover:bg-zinc-800 text-zinc-200 border border-zinc-800 transition-colors"
                  >
                    <NotebookPen className="w-3.5 h-3.5" />
                    Log Note
                  </button>
                  <button
                    type="button"
                    onClick={() => onQuickLogForTicker(detail.symbol, 'PSEUDO', inferredAssetClass)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-amber-500/8 hover:bg-amber-500/15 text-amber-200 border border-dashed border-amber-500/45 transition-colors"
                  >
                    <FlaskConical className="w-3.5 h-3.5" />
                    Pseudo Trade
                  </button>
                  <button
                    type="button"
                    onClick={() => onQuickLogForTicker(detail.symbol, 'REAL', inferredAssetClass)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-zinc-100 hover:bg-white text-zinc-950 transition-colors"
                  >
                    <ShieldCheck className="w-3.5 h-3.5" />
                    Real Trade
                  </button>
                </div>
              </div>

              {/* Section Filter Tabs */}
              <div className="flex flex-wrap items-center gap-1.5 mt-4 pt-3 border-t border-zinc-800">
                {(
                  [
                    { key: 'ALL', label: 'All Dossier' },
                    { key: 'NOTES', label: `Market Notes (${marketNotes.length})` },
                    { key: 'PSEUDO', label: `Pseudo Trades (${detail.pseudo_trades.length})` },
                    { key: 'REAL', label: `Real Trades (${detail.real_trades.length})` },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => setSectionTab(tab.key)}
                    className={`px-3 py-1 rounded-lg text-xs font-semibold transition-colors ${
                      sectionTab === tab.key
                        ? 'bg-zinc-700 text-white'
                        : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800/60'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Trades Side-by-Side (Real vs Pseudo) */}
            {(sectionTab === 'ALL' || sectionTab === 'REAL' || sectionTab === 'PSEUDO') && (
              <div
                className={`grid gap-4 ${
                  sectionTab === 'ALL' ? 'grid-cols-1 xl:grid-cols-2' : 'grid-cols-1'
                }`}
              >
                {(sectionTab === 'ALL' || sectionTab === 'REAL') && (
                  <div className="space-y-2.5">
                    <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-emerald-300 px-1">
                      <ShieldCheck className="w-3.5 h-3.5" />
                      Real Trades ({detail.real_trades.length})
                    </div>
                    {detail.real_trades.length === 0 ? (
                      <div className="card-surface p-5 text-center text-xs text-zinc-500">
                        No real trades on ${detail.symbol} yet.
                      </div>
                    ) : (
                      detail.real_trades.map(renderTradeCard)
                    )}
                  </div>
                )}

                {(sectionTab === 'ALL' || sectionTab === 'PSEUDO') && (
                  <div className="space-y-2.5">
                    <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-amber-300 px-1">
                      <FlaskConical className="w-3.5 h-3.5" />
                      Pseudo Trades ({detail.pseudo_trades.length})
                    </div>
                    {detail.pseudo_trades.length === 0 ? (
                      <div className="card-surface p-5 text-center text-xs text-zinc-500">
                        No pseudo paper trades on ${detail.symbol} yet.
                      </div>
                    ) : (
                      detail.pseudo_trades.map(renderTradeCard)
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Unrelated Market Notes Timeline */}
            {(sectionTab === 'ALL' || sectionTab === 'NOTES') && (
              <div className="space-y-2.5">
                <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-zinc-300 px-1">
                  <NotebookPen className="w-3.5 h-3.5 text-zinc-400" />
                  Market Notes &amp; Research ({marketNotes.length})
                </div>
                {marketNotes.length === 0 ? (
                  <div className="card-surface p-6 text-center text-xs text-zinc-500">
                    No standalone market notes mentioning ${detail.symbol} yet.
                  </div>
                ) : (
                  marketNotes.map((msg) => (
                    <div key={msg.id} className="card-note p-4 space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <MarketNoteBadge compact />
                          <SentimentBadge sentiment={msg.sentiment} />
                        </div>
                        <span
                          className="text-[11px] font-num text-zinc-500"
                          title={formatDateTime(msg.created_at)}
                        >
                          {formatRelativeTime(msg.created_at)}
                        </span>
                      </div>

                      <p className="text-sm text-zinc-200 whitespace-pre-wrap leading-relaxed">
                        <RichTickerText text={msg.content} onOpenTicker={onSelectSymbol} />
                      </p>

                      {msg.attachments.length > 0 && (
                        <div className="flex flex-wrap gap-2">
                          {msg.attachments.map((att) => (
                            <button
                              key={att.id}
                              type="button"
                              onClick={() => onPreviewImage(att)}
                              className="rounded-lg overflow-hidden border border-zinc-800 hover:border-zinc-600"
                            >
                              <img
                                src={getAttachmentUrl(att)}
                                alt={att.original_name}
                                className="h-24 max-w-[200px] object-cover"
                              />
                            </button>
                          ))}
                        </div>
                      )}

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-zinc-800/70">
                        <div className="flex flex-wrap gap-1.5">
                          {msg.tags.map((tg) => (
                            <TagPill key={tg} tag={tg} />
                          ))}
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => onSpawnTradeFromNote(msg, 'PSEUDO')}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-amber-500/10 hover:bg-amber-500/20 text-amber-300 border border-dashed border-amber-500/50"
                          >
                            <FlaskConical className="w-3 h-3" />
                            Start Pseudo
                          </button>
                          <button
                            type="button"
                            onClick={() => onSpawnTradeFromNote(msg, 'REAL')}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-emerald-500/12 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/40"
                          >
                            <ShieldCheck className="w-3 h-3" />
                            Start Real
                          </button>
                        </div>
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}
          </>
        ) : null}
      </div>
    </div>
  );
};
