import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  Briefcase,
  Compass,
  FlaskConical,
  RefreshCw,
  ShieldCheck,
  Terminal,
} from 'lucide-react';
import { api } from './api/client';
import { AnalyticsView, type AnalyticsTab } from './components/AnalyticsView';
import { SideBadge, TradeKindBadge, YahooChartLink } from './components/Badges';
import { ExecutionModal, type ExecutionModalMode } from './components/ExecutionModal';
import { ExportMenu } from './components/ExportMenu';
import { ImageLightbox } from './components/ImageLightbox';
import { QuickComposer, type ComposerMode, type ComposerPrefill } from './components/QuickComposer';
import { StreamFeed, type StreamFilterTab } from './components/StreamFeed';
import { TickerHub } from './components/TickerHub';
import { ToastContainer, type ToastItem } from './components/Toast';
import { TradeDetailDrawer } from './components/TradeDetailDrawer';
import { TradeTable } from './components/TradeTable';
import type {
  AssetClass,
  AttachmentOut,
  MessageOut,
  PortfolioSettings,
  TradeKind,
  TradeOut,
} from './types/api';
import {
  calculateBookHeat,
  calculateTradeRisk,
  formatCurrency,
  formatPercent,
  formatPrice,
  pnlTextColor,
} from './utils/format';

type NavTab = 'DESK' | 'TRADES' | 'TICKERS' | 'ANALYTICS';

interface ParsedRoute {
  navTab: NavTab;
  tradesKindTab: TradeKind;
  selectedTicker: string | null;
  analyticsTab: AnalyticsTab;
}

function parseRoute(pathname: string): ParsedRoute {
  const segments = pathname.replace(/^\/+|\/+$/g, '').split('/').filter(Boolean);
  const head = (segments[0] || '').toLowerCase();
  const sub = segments[1] ? decodeURIComponent(segments[1]) : null;

  if (head === 'trades') {
    const kind: TradeKind = sub?.toLowerCase() === 'pseudo' ? 'PSEUDO' : 'REAL';
    return { navTab: 'TRADES', tradesKindTab: kind, selectedTicker: null, analyticsTab: 'REAL' };
  }
  if (head === 'tickers') {
    return {
      navTab: 'TICKERS',
      tradesKindTab: 'REAL',
      selectedTicker: sub ? sub.toUpperCase() : null,
      analyticsTab: 'REAL',
    };
  }
  if (head === 'analytics') {
    const subLower = sub?.toLowerCase();
    const aTab: AnalyticsTab =
      subLower === 'pseudo' ? 'PSEUDO' : subLower === 'compare' ? 'COMPARE' : 'REAL';
    return { navTab: 'ANALYTICS', tradesKindTab: 'REAL', selectedTicker: null, analyticsTab: aTab };
  }
  return { navTab: 'DESK', tradesKindTab: 'REAL', selectedTicker: null, analyticsTab: 'REAL' };
}

function buildRoutePath(
  navTab: NavTab,
  opts?: { tradesKindTab?: TradeKind; selectedTicker?: string | null; analyticsTab?: AnalyticsTab },
): string {
  if (navTab === 'TRADES') {
    if (opts?.tradesKindTab === 'PSEUDO') return '/trades/pseudo';
    if (opts?.tradesKindTab === 'REAL') return '/trades/real';
    return '/trades';
  }
  if (navTab === 'TICKERS') {
    return opts?.selectedTicker ? `/tickers/${encodeURIComponent(opts.selectedTicker.toUpperCase())}` : '/tickers';
  }
  if (navTab === 'ANALYTICS') {
    if (opts?.analyticsTab === 'PSEUDO') return '/analytics/pseudo';
    if (opts?.analyticsTab === 'COMPARE') return '/analytics/compare';
    return '/analytics';
  }
  return '/desk';
}

export default function App() {
  const initialRoute = useMemo(() => parseRoute(window.location.pathname), []);
  const [navTab, setNavTab] = useState<NavTab>(initialRoute.navTab);

  // Stream state
  const [messages, setMessages] = useState<MessageOut[]>([]);
  const [loadingMessages, setLoadingMessages] = useState(true);
  const [streamFilter, setStreamFilter] = useState<StreamFilterTab>('ALL');
  const [streamSearch, setStreamSearch] = useState('');
  const [streamTicker, setStreamTicker] = useState<string | null>(null);
  const [streamTag, setStreamTag] = useState<string | null>(null);

  // Trades state
  const [trades, setTrades] = useState<TradeOut[]>([]);
  const [loadingTrades, setLoadingTrades] = useState(true);
  const [tradesKindTab, setTradesKindTab] = useState<TradeKind>(initialRoute.tradesKindTab);

  // Analytics sub-tab state
  const [analyticsTab, setAnalyticsTab] = useState<AnalyticsTab>(initialRoute.analyticsTab);

  // Persisted Total AUM settings (isolated for Real vs Pseudo)
  const [portfolioSettings, setPortfolioSettings] = useState<PortfolioSettings>({
    real_aum: null,
    pseudo_aum: null,
  });

  // Ticker hub state
  const [selectedTicker, setSelectedTicker] = useState<string | null>(initialRoute.selectedTicker);

  // Sync URL with browser History API
  const navigateTo = useCallback(
    (
      nextTab: NavTab,
      opts?: {
        tradesKind?: TradeKind;
        ticker?: string | null;
        analytics?: AnalyticsTab;
        replace?: boolean;
      },
    ) => {
      const nextKind = opts?.tradesKind ?? tradesKindTab;
      const nextTicker = opts && 'ticker' in opts ? (opts.ticker ?? null) : selectedTicker;
      const nextAnalytics = opts?.analytics ?? analyticsTab;

      setNavTab(nextTab);
      if (opts?.tradesKind) setTradesKindTab(opts.tradesKind);
      if (opts && 'ticker' in opts) setSelectedTicker(nextTicker);
      if (opts?.analytics) setAnalyticsTab(opts.analytics);

      const nextPath = buildRoutePath(nextTab, {
        tradesKindTab: nextTab === 'TRADES' ? nextKind : undefined,
        selectedTicker: nextTab === 'TICKERS' ? nextTicker : undefined,
        analyticsTab: nextTab === 'ANALYTICS' ? nextAnalytics : undefined,
      });

      if (window.location.pathname !== nextPath) {
        if (opts?.replace) {
          window.history.replaceState(null, '', nextPath);
        } else {
          window.history.pushState(null, '', nextPath);
        }
      }
    },
    [tradesKindTab, selectedTicker, analyticsTab],
  );

  // Normalize bare "/" to "/desk" on first load and listen to browser Back/Forward
  useEffect(() => {
    if (window.location.pathname === '/' || window.location.pathname === '') {
      window.history.replaceState(null, '', '/desk');
    }
    const onPopState = () => {
      const parsed = parseRoute(window.location.pathname);
      setNavTab(parsed.navTab);
      if (parsed.navTab === 'TRADES') setTradesKindTab(parsed.tradesKindTab);
      if (parsed.navTab === 'TICKERS') setSelectedTicker(parsed.selectedTicker);
      if (parsed.navTab === 'ANALYTICS') setAnalyticsTab(parsed.analyticsTab);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  // Composer prefill
  const [composerPrefill, setComposerPrefill] = useState<ComposerPrefill | null>(null);

  // Overlays & modals
  const [drawerTradeId, setDrawerTradeId] = useState<number | null>(null);
  const [modalState, setModalState] = useState<{
    trade: TradeOut;
    mode: ExecutionModalMode;
  } | null>(null);
  const [lightboxAttachment, setLightboxAttachment] = useState<AttachmentOut | null>(null);

  // Global refresh token for child views (Drawer, TickerHub, Analytics)
  const [refreshToken, setRefreshToken] = useState(0);
  const [refreshingAll, setRefreshingAll] = useState(false);

  // Toasts
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const pushToast = useCallback((type: 'success' | 'error' | 'info', message: string) => {
    const id = Date.now() + Math.floor(Math.random() * 1000);
    setToasts((prev) => [...prev.slice(-3), { id, type, message }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4200);
  }, []);

  const dismissToast = useCallback((id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  // Fetch messages according to active stream filters
  const fetchMessages = useCallback(async () => {
    setLoadingMessages(true);
    try {
      const params: Parameters<typeof api.getMessages>[0] = {};
      if (streamFilter === 'MARKET_NOTE') {
        params.message_type = 'MARKET_NOTE';
      } else if (streamFilter === 'PSEUDO') {
        params.trade_kind = 'PSEUDO';
      } else if (streamFilter === 'REAL') {
        params.trade_kind = 'REAL';
      }
      if (streamTicker) params.ticker = streamTicker;
      if (streamTag) params.tag = streamTag;
      if (streamSearch.trim()) params.q = streamSearch.trim();

      const list = await api.getMessages(params);
      setMessages(list);
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Failed to load stream messages');
    } finally {
      setLoadingMessages(false);
    }
  }, [streamFilter, streamTicker, streamTag, streamSearch, pushToast]);

  // Fetch all trades
  const fetchTrades = useCallback(async () => {
    setLoadingTrades(true);
    try {
      const list = await api.getTrades();
      setTrades(list);
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Failed to load trades');
    } finally {
      setLoadingTrades(false);
    }
  }, [pushToast]);

  const fetchSettings = useCallback(async () => {
    try {
      const s = await api.getSettings();
      setPortfolioSettings(s);
    } catch {
      // Non-fatal on startup
    }
  }, []);

  const handleUpdateAum = useCallback(
    async (kind: TradeKind, aum: number | null) => {
      try {
        const payload = kind === 'REAL' ? { real_aum: aum } : { pseudo_aum: aum };
        const updated = await api.updateSettings(payload);
        setPortfolioSettings(updated);
        pushToast(
          'success',
          aum !== null
            ? `${kind === 'REAL' ? 'Real' : 'Pseudo'} Total AUM set to ${formatCurrency(aum)}`
            : `${kind === 'REAL' ? 'Real' : 'Pseudo'} Total AUM cleared`,
        );
      } catch (err) {
        pushToast('error', err instanceof Error ? err.message : 'Failed to save Total AUM');
      }
    },
    [pushToast],
  );

  const triggerGlobalRefresh = useCallback(async () => {
    setRefreshingAll(true);
    await Promise.all([fetchMessages(), fetchTrades(), fetchSettings()]);
    setRefreshToken((n) => n + 1);
    setRefreshingAll(false);
  }, [fetchMessages, fetchTrades, fetchSettings]);

  // Initial load + reload messages on filter changes
  useEffect(() => {
    const timer = window.setTimeout(() => {
      void fetchMessages();
    }, streamSearch ? 180 : 0);
    return () => window.clearTimeout(timer);
  }, [fetchMessages, streamSearch]);

  useEffect(() => {
    void fetchTrades();
    void fetchSettings();
  }, [fetchTrades, fetchSettings]);

  const activeTrades = useMemo(
    () => trades.filter((t) => t.status === 'OPEN' || t.status === 'PLANNED'),
    [trades],
  );
  const openRealTrades = useMemo(
    () => trades.filter((t) => t.trade_kind === 'REAL' && t.status === 'OPEN'),
    [trades],
  );
  const openPseudoTrades = useMemo(
    () => trades.filter((t) => t.trade_kind === 'PSEUDO' && t.status === 'OPEN'),
    [trades],
  );
  const realHeat = useMemo(
    () => calculateBookHeat(openRealTrades, portfolioSettings.real_aum),
    [openRealTrades, portfolioSettings.real_aum],
  );
  const pseudoHeat = useMemo(
    () => calculateBookHeat(openPseudoTrades, portfolioSettings.pseudo_aum),
    [openPseudoTrades, portfolioSettings.pseudo_aum],
  );

  // Navigation & interaction handlers
  const handleOpenTicker = useCallback(
    (symbol: string) => {
      navigateTo('TICKERS', { ticker: symbol.toUpperCase() });
    },
    [navigateTo],
  );

  const handleSelectTickerInHub = useCallback(
    (symbol: string) => {
      const sym = symbol.toUpperCase();
      navigateTo('TICKERS', { ticker: sym, replace: selectedTicker === null });
    },
    [navigateTo, selectedTicker],
  );

  const handleSpawnTradeFromNote = useCallback(
    (msg: MessageOut, kind: TradeKind) => {
      navigateTo('DESK');
      setComposerPrefill({
        id: Date.now(),
        mode: kind,
        symbol: msg.tickers[0] || '',
        content: msg.content,
        tags: msg.tags,
        origin_message_id: msg.id,
        origin_preview: msg.content.slice(0, 90),
      });
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    [navigateTo],
  );

  const handleQuickLogForTicker = useCallback(
    (symbol: string, mode: 'MARKET_NOTE' | 'PSEUDO' | 'REAL', assetClass?: AssetClass | null) => {
      navigateTo('DESK');
      setComposerPrefill({
        id: Date.now(),
        mode: mode as ComposerMode,
        symbol,
        asset_class: assetClass || undefined,
        content: mode === 'MARKET_NOTE' ? `$${symbol} ` : '',
      });
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    [navigateTo],
  );

  const handleNewTradeFromTable = useCallback(
    (kind: TradeKind) => {
      navigateTo('DESK');
      setComposerPrefill({
        id: Date.now(),
        mode: kind,
      });
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    [navigateTo],
  );

  const handleMessageCreated = useCallback(() => {
    void fetchMessages();
    setRefreshToken((n) => n + 1);
  }, [fetchMessages]);

  const handleTradeCreated = useCallback(
    (trade: TradeOut) => {
      setTrades((prev) => [trade, ...prev]);
      void fetchMessages();
      setRefreshToken((n) => n + 1);
    },
    [fetchMessages],
  );

  const handleExecutionSuccess = useCallback(
    (updatedOrNew: TradeOut, mode: ExecutionModalMode) => {
      void fetchTrades();
      void fetchMessages();
      setRefreshToken((n) => n + 1);
      if (mode === 'PROMOTE') {
        setDrawerTradeId(updatedOrNew.id);
      }
    },
    [fetchTrades, fetchMessages],
  );

  const navItems: Array<{
    key: NavTab;
    label: string;
    href: string;
    icon: React.FC<{ className?: string }>;
  }> = [
    { key: 'DESK', label: 'Desk', href: '/desk', icon: Activity },
    { key: 'TRADES', label: 'Trades', href: '/trades', icon: Briefcase },
    { key: 'TICKERS', label: 'Tickers', href: '/tickers', icon: Compass },
    { key: 'ANALYTICS', label: 'Analytics', href: '/analytics', icon: BarChart3 },
  ];

  const handleNavLinkClick = (
    e: React.MouseEvent<HTMLAnchorElement>,
    tab: NavTab,
    opts?: { tradesKind?: TradeKind },
  ) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) {
      return; // Allow native open-in-new-tab behavior
    }
    e.preventDefault();
    navigateTo(tab, opts);
  };

  return (
    <div className="min-h-screen bg-[#09090b] text-zinc-100 flex flex-col">
      {/* Top Desk Header */}
      <header className="sticky top-0 z-30 bg-[#09090b]/90 backdrop-blur-md border-b border-zinc-800/90">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-3">
          {/* Brand */}
          <div className="flex items-center gap-5 min-w-0">
            <a
              href="/desk"
              onClick={(e) => handleNavLinkClick(e, 'DESK')}
              className="flex items-center gap-2.5 shrink-0 group"
            >
              <div className="w-8 h-8 rounded-lg bg-zinc-900 border border-zinc-800 flex items-center justify-center group-hover:border-zinc-700 transition-colors">
                <Terminal className="w-4 h-4 text-zinc-200" />
              </div>
              <div className="text-left hidden sm:block">
                <div className="text-sm font-bold tracking-tight text-zinc-100 leading-none">
                  TRADE LOG
                </div>
                <div className="text-[10px] font-num text-zinc-500 tracking-wider mt-0.5">
                  LOCAL TRADING DESK
                </div>
              </div>
            </a>

            {/* Primary Navigation */}
            <nav className="flex items-center gap-1">
              {navItems.map((item) => {
                const Icon = item.icon;
                const active = navTab === item.key;
                return (
                  <a
                    key={item.key}
                    href={item.href}
                    onClick={(e) => handleNavLinkClick(e, item.key)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                      active
                        ? 'bg-zinc-800 text-white border border-zinc-700/80'
                        : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800/50 border border-transparent'
                    }`}
                  >
                    <Icon className={`w-3.5 h-3.5 ${active ? 'text-zinc-100' : 'text-zinc-500'}`} />
                    <span>{item.label}</span>
                  </a>
                );
              })}
            </nav>
          </div>

          {/* Right Utility Strip */}
          <div className="flex items-center gap-2 shrink-0">
            {/* Live Open Position Counters (strictly separated) */}
            <div className="hidden md:flex items-center gap-1.5 mr-1">
              <a
                href="/trades/real"
                onClick={(e) => handleNavLinkClick(e, 'TRADES', { tradesKind: 'REAL' })}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-num font-semibold bg-emerald-500/10 hover:bg-emerald-500/18 text-emerald-300 border border-emerald-500/30 transition-colors"
                title="View Open Real Trades"
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>{openRealTrades.length} Real</span>
              </a>
              <a
                href="/trades/pseudo"
                onClick={(e) => handleNavLinkClick(e, 'TRADES', { tradesKind: 'PSEUDO' })}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-num font-semibold bg-amber-500/10 hover:bg-amber-500/18 text-amber-300 border border-dashed border-amber-500/50 transition-colors"
                title="View Open Pseudo Trades"
              >
                <FlaskConical className="w-3.5 h-3.5" />
                <span>{openPseudoTrades.length} Pseudo</span>
              </a>
            </div>

            <button
              type="button"
              onClick={() => void triggerGlobalRefresh()}
              disabled={refreshingAll}
              className="p-1.5 rounded-lg bg-zinc-800/80 hover:bg-zinc-700 border border-zinc-700/80 text-zinc-300 transition-colors"
              title="Refresh all desk data"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshingAll ? 'animate-spin text-zinc-100' : ''}`} />
            </button>

            <ExportMenu />
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-6 py-5">
        {navTab === 'DESK' && (
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
            {/* Primary Stream Column */}
            <div className="xl:col-span-8 space-y-4">
              <QuickComposer
                activeTrades={activeTrades}
                portfolioSettings={portfolioSettings}
                prefill={composerPrefill}
                onClearPrefill={() => setComposerPrefill(null)}
                onMessageCreated={handleMessageCreated}
                onTradeCreated={handleTradeCreated}
                onPreviewImage={setLightboxAttachment}
                onToast={pushToast}
              />

              <StreamFeed
                messages={messages}
                loading={loadingMessages}
                filterTab={streamFilter}
                onFilterTabChange={setStreamFilter}
                searchQuery={streamSearch}
                onSearchQueryChange={setStreamSearch}
                activeTicker={streamTicker}
                onClearTicker={() => setStreamTicker(null)}
                activeTag={streamTag}
                onSelectTag={setStreamTag}
                onOpenTicker={handleOpenTicker}
                onOpenTrade={(id) => setDrawerTradeId(id)}
                onSpawnTrade={handleSpawnTradeFromNote}
                onPreviewImage={setLightboxAttachment}
                onMessageUpdated={(updated) =>
                  setMessages((prev) => prev.map((m) => (m.id === updated.id ? updated : m)))
                }
                onMessageDeleted={(id) =>
                  setMessages((prev) => prev.filter((m) => m.id !== id))
                }
                onToast={pushToast}
              />
            </div>

            {/* Right Desk Rail: Separated Live Open Real & Open Pseudo Watchers */}
            <aside className="xl:col-span-4 space-y-4 xl:sticky xl:top-20">
              {/* Open Real Positions Rail */}
              <div
                className={`card-real p-4 space-y-3 ${
                  realHeat.exceedsLimit ? 'border-rose-500/75 ring-1 ring-rose-500/35' : ''
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
                    <h3 className="text-xs font-bold uppercase tracking-wider text-emerald-300 truncate">
                      Open Real Positions ({openRealTrades.length})
                    </h3>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {realHeat.totalRiskPct !== null && (
                      <span
                        className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-num font-bold border ${
                          realHeat.exceedsLimit
                            ? 'bg-rose-500/20 text-rose-200 border-rose-500/60'
                            : 'bg-zinc-800/90 text-zinc-300 border-zinc-700'
                        }`}
                        title={`Total Real Position Risk: ${formatCurrency(realHeat.totalRiskUsd)} (${realHeat.totalRiskPct.toFixed(2)}% of ${formatCurrency(portfolioSettings.real_aum)} AUM)`}
                      >
                        {realHeat.exceedsLimit && <AlertTriangle className="w-3 h-3 text-rose-400" />}
                        Risk {realHeat.totalRiskPct.toFixed(2)}%
                      </span>
                    )}
                    <a
                      href="/trades/real"
                      onClick={(e) => handleNavLinkClick(e, 'TRADES', { tradesKind: 'REAL' })}
                      className="text-[11px] text-zinc-400 hover:text-emerald-300"
                    >
                      Manage →
                    </a>
                  </div>
                </div>

                {openRealTrades.length === 0 ? (
                  <p className="text-xs text-zinc-500 py-2">No live Real positions open.</p>
                ) : (
                  <div className="space-y-2">
                    {openRealTrades.slice(0, 6).map((t) => {
                      const risk = calculateTradeRisk(t, portfolioSettings.real_aum);
                      return (
                        <div
                          key={t.id}
                          role="button"
                          tabIndex={0}
                          onClick={() => setDrawerTradeId(t.id)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              setDrawerTradeId(t.id);
                            }
                          }}
                          className={`w-full cursor-pointer text-left p-2.5 rounded-lg bg-[#09090b] hover:bg-zinc-800/60 border transition-colors flex items-center justify-between gap-2 ${
                            risk.exceedsLimit
                              ? 'border-rose-500/65 bg-rose-950/15'
                              : 'border-zinc-800/90'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-num text-xs font-bold text-zinc-100">
                                ${t.symbol}
                              </span>
                              <YahooChartLink symbol={t.symbol} assetClass={t.asset_class} size="xs" />
                              <SideBadge side={t.side} />
                              {risk.exceedsLimit && risk.riskPct !== null && (
                                <span
                                  className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[9px] font-num font-bold bg-rose-500/20 text-rose-200 border border-rose-500/60"
                                  title="Exceeds 2% per-trade risk limit"
                                >
                                  <AlertTriangle className="w-2.5 h-2.5 text-rose-400" />
                                  {risk.riskPct.toFixed(2)}%
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] font-num text-zinc-500 mt-0.5">
                              Avg {formatPrice(t.metrics.avg_entry_price)} · Live{' '}
                              {formatPrice(t.metrics.live_price)}
                              {risk.riskPct !== null && !risk.exceedsLimit && (
                                <span className="text-zinc-400"> · Risk {risk.riskPct.toFixed(2)}%</span>
                              )}
                            </div>
                          </div>
                          <div className="text-right font-num shrink-0">
                            <div
                              className={`text-xs font-semibold ${pnlTextColor(
                                t.metrics.unrealized_pnl,
                              )}`}
                            >
                              {formatCurrency(t.metrics.unrealized_pnl, true)}
                            </div>
                            <div
                              className={`text-[10px] ${pnlTextColor(t.metrics.return_pct)}`}
                            >
                              {formatPercent(t.metrics.return_pct)}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Open Pseudo Positions Rail */}
              <div
                className={`card-pseudo p-4 space-y-3 ${
                  pseudoHeat.exceedsLimit ? 'border-rose-500/80 ring-1 ring-rose-500/35' : ''
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <FlaskConical className="w-4 h-4 text-amber-400 shrink-0" />
                    <h3 className="text-xs font-bold uppercase tracking-wider text-amber-300 truncate">
                      Open Pseudo / Paper ({openPseudoTrades.length})
                    </h3>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {pseudoHeat.totalRiskPct !== null && (
                      <span
                        className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-num font-bold border ${
                          pseudoHeat.exceedsLimit
                            ? 'bg-rose-500/20 text-rose-200 border-rose-500/60'
                            : 'bg-zinc-800/90 text-zinc-300 border-zinc-700'
                        }`}
                        title={`Total Pseudo Position Risk: ${formatCurrency(pseudoHeat.totalRiskUsd)} (${pseudoHeat.totalRiskPct.toFixed(2)}% of ${formatCurrency(portfolioSettings.pseudo_aum)} AUM)`}
                      >
                        {pseudoHeat.exceedsLimit && <AlertTriangle className="w-3 h-3 text-rose-400" />}
                        Risk {pseudoHeat.totalRiskPct.toFixed(2)}%
                      </span>
                    )}
                    <a
                      href="/trades/pseudo"
                      onClick={(e) => handleNavLinkClick(e, 'TRADES', { tradesKind: 'PSEUDO' })}
                      className="text-[11px] text-zinc-400 hover:text-amber-300"
                    >
                      Manage →
                    </a>
                  </div>
                </div>

                {openPseudoTrades.length === 0 ? (
                  <p className="text-xs text-zinc-500 py-2">No paper Pseudo positions open.</p>
                ) : (
                  <div className="space-y-2">
                    {openPseudoTrades.slice(0, 6).map((t) => {
                      const risk = calculateTradeRisk(t, portfolioSettings.pseudo_aum);
                      return (
                        <div
                          key={t.id}
                          role="button"
                          tabIndex={0}
                          onClick={() => setDrawerTradeId(t.id)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              setDrawerTradeId(t.id);
                            }
                          }}
                          className={`w-full cursor-pointer text-left p-2.5 rounded-lg bg-[#09090b] hover:bg-zinc-800/60 border border-dashed transition-colors flex items-center justify-between gap-2 ${
                            risk.exceedsLimit
                              ? 'border-rose-500/75 bg-rose-950/15'
                              : 'border-amber-500/30'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-num text-xs font-bold text-amber-200">
                                ${t.symbol}
                              </span>
                              <YahooChartLink symbol={t.symbol} assetClass={t.asset_class} size="xs" />
                              <SideBadge side={t.side} />
                              {t.metrics.is_sizeless && (
                                <span className="text-[9px] uppercase px-1 py-0.5 rounded bg-amber-500/15 text-amber-300">
                                  Sizeless
                                </span>
                              )}
                              {risk.exceedsLimit && risk.riskPct !== null && (
                                <span
                                  className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[9px] font-num font-bold bg-rose-500/20 text-rose-200 border border-rose-500/60"
                                  title="Exceeds 2% per-trade risk limit"
                                >
                                  <AlertTriangle className="w-2.5 h-2.5 text-rose-400" />
                                  {risk.riskPct.toFixed(2)}%
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] font-num text-zinc-500 mt-0.5">
                              Entry {formatPrice(t.metrics.avg_entry_price ?? t.planned_entry)} · Live{' '}
                              {formatPrice(t.metrics.live_price)}
                              {risk.riskPct !== null && !risk.exceedsLimit && (
                                <span className="text-zinc-400"> · Risk {risk.riskPct.toFixed(2)}%</span>
                              )}
                            </div>
                          </div>
                          <div className="text-right font-num shrink-0">
                            <div
                              className={`text-xs font-semibold ${pnlTextColor(
                                t.metrics.is_sizeless
                                  ? t.metrics.return_pct
                                  : t.metrics.unrealized_pnl,
                              )}`}
                            >
                              {t.metrics.is_sizeless
                                ? formatPercent(t.metrics.return_pct)
                                : formatCurrency(t.metrics.unrealized_pnl, true)}
                            </div>
                            {!t.metrics.is_sizeless && (
                              <div
                                className={`text-[10px] ${pnlTextColor(t.metrics.return_pct)}`}
                              >
                                {formatPercent(t.metrics.return_pct)}
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Quick Legend */}
              <div className="card-surface p-3.5 text-[11px] text-zinc-400 space-y-2">
                <div className="font-semibold text-zinc-300 uppercase tracking-wider text-[10px]">
                  Accounting Isolation
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <TradeKindBadge kind="REAL" compact />
                  <span className="text-zinc-500">Live capital</span>
                  <TradeKindBadge kind="PSEUDO" compact />
                  <span className="text-zinc-500">Paper / shadow</span>
                </div>
                <p className="leading-relaxed text-zinc-500">
                  Real and Pseudo PnL totals, win rates, and equity curves are strictly separated across every view.
                </p>
              </div>
            </aside>
          </div>
        )}

        {navTab === 'TRADES' && (
          <TradeTable
            trades={trades}
            loading={loadingTrades}
            activeKind={tradesKindTab}
            aum={tradesKindTab === 'REAL' ? portfolioSettings.real_aum : portfolioSettings.pseudo_aum}
            onUpdateAum={(aum) => handleUpdateAum(tradesKindTab, aum)}
            onActiveKindChange={(kind) => navigateTo('TRADES', { tradesKind: kind })}
            onOpenTrade={(id) => setDrawerTradeId(id)}
            onOpenTicker={handleOpenTicker}
            onTradeAction={(trade, mode) => setModalState({ trade, mode })}
            onNewTrade={handleNewTradeFromTable}
            onQuotesRefreshed={async () => {
              await fetchTrades();
              setRefreshToken((n) => n + 1);
            }}
            onToast={pushToast}
          />
        )}

        {navTab === 'TICKERS' && (
          <TickerHub
            selectedSymbol={selectedTicker}
            refreshToken={refreshToken}
            onSelectSymbol={handleSelectTickerInHub}
            onOpenTrade={(id) => setDrawerTradeId(id)}
            onQuickLogForTicker={handleQuickLogForTicker}
            onSpawnTradeFromNote={handleSpawnTradeFromNote}
            onPreviewImage={setLightboxAttachment}
            onToast={pushToast}
          />
        )}

        {navTab === 'ANALYTICS' && (
          <AnalyticsView
            activeTab={analyticsTab}
            onTabChange={(t) => navigateTo('ANALYTICS', { analytics: t })}
            refreshToken={refreshToken}
            onOpenTrade={(id) => setDrawerTradeId(id)}
            onOpenTicker={handleOpenTicker}
            onToast={pushToast}
          />
        )}
      </main>

      {/* Global Slide-over Trade Detail Drawer */}
      <TradeDetailDrawer
        tradeId={drawerTradeId}
        portfolioSettings={portfolioSettings}
        refreshToken={refreshToken}
        onClose={() => setDrawerTradeId(null)}
        onSelectTrade={(id) => setDrawerTradeId(id)}
        onOpenTicker={handleOpenTicker}
        onTradeAction={(trade, mode) => setModalState({ trade, mode })}
        onTradeMutated={() => {
          void fetchTrades();
          void fetchMessages();
          setRefreshToken((n) => n + 1);
        }}
        onPreviewImage={setLightboxAttachment}
        onToast={pushToast}
      />

      {/* Global Execution / Close / Promote Modal */}
      <ExecutionModal
        trade={modalState?.trade ?? null}
        mode={modalState?.mode ?? null}
        onClose={() => setModalState(null)}
        onSuccess={handleExecutionSuccess}
        onToast={pushToast}
      />

      {/* Global Image Lightbox */}
      <ImageLightbox
        attachment={lightboxAttachment}
        onClose={() => setLightboxAttachment(null)}
      />

      {/* Toast Notifications */}
      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}
