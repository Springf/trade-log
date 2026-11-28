import React, { useCallback, useEffect, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  ArrowLeftRight,
  BarChart3,
  FlaskConical,
  Link2,
  Loader2,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { api } from '../api/client';
import type { AnalyticsResponse, LinkedPair, PortfolioStats } from '../types/api';
import {
  formatCurrency,
  formatPercent,
  formatPrice,
  formatR,
  formatRatio,
  pnlTextColor,
} from '../utils/format';
import { SideBadge, TickerPill } from './Badges';

export type AnalyticsTab = 'REAL' | 'PSEUDO' | 'COMPARE';

interface AnalyticsViewProps {
  activeTab: AnalyticsTab;
  onTabChange: (tab: AnalyticsTab) => void;
  refreshToken: number;
  onOpenTrade: (tradeId: number) => void;
  onOpenTicker: (symbol: string) => void;
  onToast: (type: 'success' | 'error' | 'info', message: string) => void;
}

function normalizeLinkedPair(pair: LinkedPair) {
  const symbol = pair.symbol || pair.real_trade?.symbol || pair.pseudo_trade?.symbol || '—';
  const side = pair.side || pair.real_trade?.side || pair.pseudo_trade?.side || 'LONG';
  const pseudoId = pair.pseudo_trade_id ?? pair.pseudo_trade?.id ?? null;
  const realId = pair.real_trade_id ?? pair.real_trade?.id ?? null;
  const pseudoEntry =
    pair.pseudo_entry ?? pair.pseudo_trade?.metrics.avg_entry_price ?? pair.pseudo_trade?.planned_entry ?? null;
  const realEntry =
    pair.real_entry ?? pair.real_trade?.metrics.avg_entry_price ?? pair.real_trade?.planned_entry ?? null;
  const pseudoReturn = pair.pseudo_return_pct ?? pair.pseudo_trade?.metrics.return_pct ?? null;
  const realReturn = pair.real_return_pct ?? pair.real_trade?.metrics.return_pct ?? null;
  const pseudoR = pair.pseudo_r ?? pair.pseudo_trade?.metrics.total_r ?? null;
  const realR = pair.real_r ?? pair.real_trade?.metrics.total_r ?? null;

  const returnDiff =
    pair.return_pct_diff !== undefined
      ? pair.return_pct_diff
      : realReturn !== null && pseudoReturn !== null
        ? realReturn - pseudoReturn
        : null;
  const rDiff =
    pair.r_diff !== undefined
      ? pair.r_diff
      : realR !== null && pseudoR !== null
        ? realR - pseudoR
        : null;

  return {
    symbol,
    side,
    pseudoId,
    realId,
    pseudoEntry,
    realEntry,
    pseudoReturn,
    realReturn,
    pseudoR,
    realR,
    returnDiff,
    rDiff,
  };
}

const KpiCard: React.FC<{
  label: string;
  value: string;
  sub?: string;
  valueClass?: string;
  accent?: 'real' | 'pseudo' | 'neutral';
}> = ({ label, value, sub, valueClass = 'text-zinc-100', accent = 'neutral' }) => {
  const border =
    accent === 'pseudo'
      ? 'border-dashed border-amber-500/35'
      : accent === 'real'
        ? 'border-emerald-500/30'
        : 'border-zinc-800';
  return (
    <div className={`p-4 rounded-xl bg-[#111114] border ${border}`}>
      <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">{label}</div>
      <div className={`mt-1.5 font-num text-xl font-bold ${valueClass}`}>{value}</div>
      {sub && <div className="mt-1 text-[11px] font-num text-zinc-500">{sub}</div>}
    </div>
  );
};

const PortfolioStatsPanel: React.FC<{
  stats: PortfolioStats;
  kind: 'REAL' | 'PSEUDO';
  onOpenTicker: (symbol: string) => void;
}> = ({ stats, kind, onOpenTicker }) => {
  const isPseudo = kind === 'PSEUDO';
  const strokeColor = isPseudo ? '#f59e0b' : '#10b981';
  const gradientId = isPseudo ? 'pseudoEquityGrad' : 'realEquityGrad';
  const accent = isPseudo ? 'pseudo' : 'real';

  const curveData = stats.equity_curve.map((pt, i) => {
    const dt = pt.closed_at || pt.date;
    return {
      ...pt,
      label: dt ? new Date(dt).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : `#${i + 1}`,
    };
  });

  const tickerRows = stats.by_ticker.map((row) => ({
    symbol: row.symbol,
    count: row.trade_count ?? row.trades ?? 0,
    subCount: row.wins !== undefined ? `${row.wins}W` : `${row.closed_count ?? 0} cl`,
    win_rate: row.win_rate,
    avg_r: row.avg_r,
    net_pnl: row.net_realized_pnl ?? row.net_pnl ?? 0,
  }));

  const tagRows = stats.by_tag.map((row) => ({
    tag: row.tag,
    count: row.trade_count ?? row.trades ?? 0,
    subCount: row.wins !== undefined ? `${row.wins}W` : `${row.closed_count ?? 0} cl`,
    win_rate: row.win_rate,
    avg_r: row.avg_r,
    net_pnl: row.net_realized_pnl ?? row.net_pnl ?? 0,
  }));

  return (
    <div className="space-y-5">
      {/* KPI Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
        <KpiCard
          accent={accent}
          label="Net Realized PnL"
          value={formatCurrency(stats.net_realized_pnl, true)}
          sub={`Gross ${formatCurrency(stats.gross_realized_pnl, true)}`}
          valueClass={pnlTextColor(stats.net_realized_pnl)}
        />
        <KpiCard
          accent={accent}
          label="Open Unrealized PnL"
          value={formatCurrency(stats.unrealized_pnl, true)}
          sub={`${stats.open_trades} open · ${stats.closed_trades} closed`}
          valueClass={pnlTextColor(stats.unrealized_pnl)}
        />
        <KpiCard
          accent={accent}
          label="Win Rate"
          value={`${stats.win_rate.toFixed(1)}%`}
          sub={`${stats.winning_trades}W · ${stats.losing_trades}L · ${stats.breakeven_trades}BE`}
          valueClass={stats.win_rate >= 50 ? 'text-emerald-400' : 'text-amber-300'}
        />
        <KpiCard
          accent={accent}
          label="Profit Factor"
          value={formatRatio(stats.profit_factor)}
          sub={`Total trades: ${stats.total_trades}`}
          valueClass={
            stats.profit_factor !== null && stats.profit_factor >= 1.5
              ? 'text-emerald-400'
              : 'text-zinc-100'
          }
        />
        <KpiCard
          accent={accent}
          label="Expectancy / Trade"
          value={formatCurrency(stats.expectancy, true)}
          sub={`Avg Return ${formatPercent(stats.avg_return_pct)}`}
          valueClass={pnlTextColor(stats.expectancy)}
        />
        <KpiCard
          accent={accent}
          label="Average R-Multiple"
          value={formatR(stats.avg_r)}
          sub="Across trades with stop loss"
          valueClass={pnlTextColor(stats.avg_r)}
        />
        <KpiCard
          accent={accent}
          label="Avg Win / Avg Loss"
          value={`${formatCurrency(stats.avg_win, true)}`}
          sub={`Avg Loss: ${formatCurrency(stats.avg_loss, true)}`}
          valueClass="text-emerald-400"
        />
        <KpiCard
          accent={accent}
          label="Total Fees Paid"
          value={formatCurrency(stats.total_fees)}
          sub={isPseudo ? 'Simulated commissions' : 'Live commissions & fees'}
          valueClass="text-zinc-300"
        />
      </div>

      {/* Equity Curve */}
      <div
        className={`p-5 rounded-xl bg-[#111114] border ${
          isPseudo ? 'border-dashed border-amber-500/40' : 'border-zinc-800'
        }`}
      >
        <div className="flex items-center justify-between mb-4">
          <div>
            <h3 className="text-sm font-semibold text-zinc-100">
              {isPseudo ? 'Pseudo (Paper)' : 'Real (Live)'} Cumulative Equity Curve
            </h3>
            <p className="text-xs text-zinc-500 mt-0.5">
              Cumulative net realized PnL across closed {isPseudo ? 'paper' : 'live'} trades
            </p>
          </div>
          <span className={`font-num text-sm font-bold ${pnlTextColor(stats.net_realized_pnl)}`}>
            {formatCurrency(stats.net_realized_pnl, true)}
          </span>
        </div>

        {curveData.length === 0 ? (
          <div className="h-56 flex items-center justify-center text-xs text-zinc-500 border border-dashed border-zinc-800 rounded-lg">
            Close at least one {isPseudo ? 'Pseudo' : 'Real'} trade to plot the equity curve.
          </div>
        ) : (
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={curveData} margin={{ top: 8, right: 16, left: 4, bottom: 0 }}>
                <defs>
                  <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor={strokeColor} stopOpacity={0.35} />
                    <stop offset="95%" stopColor={strokeColor} stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#27272a" />
                <XAxis
                  dataKey="label"
                  tick={{ fill: '#a1a1aa', fontSize: 11 }}
                  axisLine={{ stroke: '#3f3f46' }}
                  tickLine={false}
                />
                <YAxis
                  tick={{ fill: '#a1a1aa', fontSize: 11 }}
                  axisLine={{ stroke: '#3f3f46' }}
                  tickLine={false}
                  tickFormatter={(v: number) => `$${v}`}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#09090b',
                    borderColor: '#3f3f46',
                    borderRadius: '0.75rem',
                    fontSize: '12px',
                  }}
                  formatter={(value: number, name: string) => [
                    formatCurrency(value, true),
                    name === 'cumulative_pnl' ? 'Cumulative PnL' : 'Trade PnL',
                  ]}
                  labelFormatter={(label, payload) => {
                    const pt = payload?.[0]?.payload;
                    return pt ? `${label} · $${pt.symbol} (#${pt.trade_id})` : String(label);
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="cumulative_pnl"
                  stroke={strokeColor}
                  strokeWidth={2.5}
                  fill={`url(#${gradientId})`}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>

      {/* Breakdown by Ticker & Tag */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
        {/* By Ticker */}
        <div className="card-surface p-5 space-y-4">
          <h3 className="text-sm font-semibold text-zinc-100">Performance by Ticker</h3>
          {tickerRows.length === 0 ? (
            <div className="py-8 text-center text-xs text-zinc-500">No closed ticker data yet.</div>
          ) : (
            <>
              <div className="h-44 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={tickerRows.slice(0, 8)} margin={{ top: 4, right: 8, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#27272a" />
                    <XAxis dataKey="symbol" tick={{ fill: '#a1a1aa', fontSize: 11 }} />
                    <YAxis tick={{ fill: '#a1a1aa', fontSize: 11 }} tickFormatter={(v: number) => `$${v}`} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#09090b',
                        borderColor: '#3f3f46',
                        borderRadius: '0.75rem',
                        fontSize: '12px',
                      }}
                      formatter={(val: number) => [formatCurrency(val, true), 'Net PnL']}
                    />
                    <Bar dataKey="net_pnl" radius={[4, 4, 0, 0]}>
                      {tickerRows.slice(0, 8).map((row) => (
                        <Cell
                          key={row.symbol}
                          fill={row.net_pnl >= 0 ? (isPseudo ? '#f59e0b' : '#10b981') : '#f43f5e'}
                        />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-zinc-800 text-[10px] uppercase tracking-wider text-zinc-500">
                      <th className="py-2">Ticker</th>
                      <th className="py-2 text-right">Trades</th>
                      <th className="py-2 text-right">Win %</th>
                      <th className="py-2 text-right">Avg R</th>
                      <th className="py-2 text-right">Net PnL</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-800/70 font-num">
                    {tickerRows.map((row) => (
                      <tr key={row.symbol} className="hover:bg-zinc-800/40">
                        <td className="py-2">
                          <TickerPill symbol={row.symbol} onClick={onOpenTicker} />
                        </td>
                        <td className="py-2 text-right text-zinc-300">
                          {row.count} ({row.subCount})
                        </td>
                        <td className="py-2 text-right text-zinc-300">{row.win_rate.toFixed(1)}%</td>
                        <td className={`py-2 text-right ${pnlTextColor(row.avg_r)}`}>
                          {formatR(row.avg_r)}
                        </td>
                        <td className={`py-2 text-right font-semibold ${pnlTextColor(row.net_pnl)}`}>
                          {formatCurrency(row.net_pnl, true)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>

        {/* By Setup Tag */}
        <div className="card-surface p-5 space-y-4">
          <h3 className="text-sm font-semibold text-zinc-100">Performance by Setup Tag</h3>
          {tagRows.length === 0 ? (
            <div className="py-8 text-center text-xs text-zinc-500">
              Add <code className="text-zinc-300">#tags</code> to trades to track setup performance.
            </div>
          ) : (
            <>
              <div className="h-44 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={tagRows.slice(0, 8)} margin={{ top: 4, right: 8, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#27272a" />
                    <XAxis dataKey="tag" tick={{ fill: '#a1a1aa', fontSize: 11 }} />
                    <YAxis tick={{ fill: '#a1a1aa', fontSize: 11 }} tickFormatter={(v: number) => `$${v}`} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#09090b',
                        borderColor: '#3f3f46',
                        borderRadius: '0.75rem',
                        fontSize: '12px',
                      }}
                      formatter={(val: number) => [formatCurrency(val, true), 'Net PnL']}
                    />
                    <Bar dataKey="net_pnl" radius={[4, 4, 0, 0]}>
                      {tagRows.slice(0, 8).map((row) => (
                        <Cell
                          key={row.tag}
                          fill={row.net_pnl >= 0 ? '#a1a1aa' : '#f43f5e'}
                        />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-zinc-800 text-[10px] uppercase tracking-wider text-zinc-500">
                      <th className="py-2">Setup Tag</th>
                      <th className="py-2 text-right">Trades</th>
                      <th className="py-2 text-right">Win %</th>
                      <th className="py-2 text-right">Avg R</th>
                      <th className="py-2 text-right">Net PnL</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-800/70 font-num">
                    {tagRows.map((row) => (
                      <tr key={row.tag} className="hover:bg-zinc-800/40">
                        <td className="py-2 text-zinc-200 font-sans font-medium">#{row.tag}</td>
                        <td className="py-2 text-right text-zinc-300">
                          {row.count} ({row.subCount})
                        </td>
                        <td className="py-2 text-right text-zinc-300">{row.win_rate.toFixed(1)}%</td>
                        <td className={`py-2 text-right ${pnlTextColor(row.avg_r)}`}>
                          {formatR(row.avg_r)}
                        </td>
                        <td className={`py-2 text-right font-semibold ${pnlTextColor(row.net_pnl)}`}>
                          {formatCurrency(row.net_pnl, true)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};

export const AnalyticsView: React.FC<AnalyticsViewProps> = ({
  activeTab,
  onTabChange,
  refreshToken,
  onOpenTrade,
  onOpenTicker,
  onToast,
}) => {
  const tab = activeTab;
  const setTab = onTabChange;
  const [data, setData] = useState<AnalyticsResponse | null>(null);
  const [loading, setLoading] = useState(true);

  const loadAnalytics = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.getAnalytics();
      setData(res);
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Failed to load analytics');
    } finally {
      setLoading(false);
    }
  }, [onToast]);

  useEffect(() => {
    void loadAnalytics();
  }, [loadAnalytics, refreshToken]);

  const compareRows = data
    ? [
        {
          label: 'Total / Closed Trades',
          real: `${data.real.total_trades} (${data.real.closed_trades} closed)`,
          pseudo: `${data.pseudo.total_trades} (${data.pseudo.closed_trades} closed)`,
          delta: `${data.real.closed_trades - data.pseudo.closed_trades >= 0 ? '+' : ''}${data.real.closed_trades - data.pseudo.closed_trades} closed`,
          deltaNum: null as number | null,
        },
        {
          label: 'Win Rate',
          real: `${data.real.win_rate.toFixed(1)}%`,
          pseudo: `${data.pseudo.win_rate.toFixed(1)}%`,
          delta: `${data.real.win_rate - data.pseudo.win_rate >= 0 ? '+' : ''}${(data.real.win_rate - data.pseudo.win_rate).toFixed(1)}%`,
          deltaNum: data.real.win_rate - data.pseudo.win_rate,
        },
        {
          label: 'Net Realized PnL',
          real: formatCurrency(data.real.net_realized_pnl, true),
          pseudo: formatCurrency(data.pseudo.net_realized_pnl, true),
          delta: formatCurrency(data.real.net_realized_pnl - data.pseudo.net_realized_pnl, true),
          deltaNum: data.real.net_realized_pnl - data.pseudo.net_realized_pnl,
        },
        {
          label: 'Open Unrealized PnL',
          real: formatCurrency(data.real.unrealized_pnl, true),
          pseudo: formatCurrency(data.pseudo.unrealized_pnl, true),
          delta: formatCurrency(data.real.unrealized_pnl - data.pseudo.unrealized_pnl, true),
          deltaNum: data.real.unrealized_pnl - data.pseudo.unrealized_pnl,
        },
        {
          label: 'Profit Factor',
          real: formatRatio(data.real.profit_factor),
          pseudo: formatRatio(data.pseudo.profit_factor),
          delta:
            data.real.profit_factor !== null && data.pseudo.profit_factor !== null
              ? `${data.real.profit_factor - data.pseudo.profit_factor >= 0 ? '+' : ''}${(data.real.profit_factor - data.pseudo.profit_factor).toFixed(2)}`
              : '—',
          deltaNum:
            data.real.profit_factor !== null && data.pseudo.profit_factor !== null
              ? data.real.profit_factor - data.pseudo.profit_factor
              : null,
        },
        {
          label: 'Expectancy / Trade',
          real: formatCurrency(data.real.expectancy, true),
          pseudo: formatCurrency(data.pseudo.expectancy, true),
          delta:
            data.real.expectancy !== null && data.pseudo.expectancy !== null
              ? formatCurrency(data.real.expectancy - data.pseudo.expectancy, true)
              : '—',
          deltaNum:
            data.real.expectancy !== null && data.pseudo.expectancy !== null
              ? data.real.expectancy - data.pseudo.expectancy
              : null,
        },
        {
          label: 'Average R-Multiple',
          real: formatR(data.real.avg_r),
          pseudo: formatR(data.pseudo.avg_r),
          delta:
            data.real.avg_r !== null && data.pseudo.avg_r !== null
              ? formatR(data.real.avg_r - data.pseudo.avg_r)
              : '—',
          deltaNum:
            data.real.avg_r !== null && data.pseudo.avg_r !== null
              ? data.real.avg_r - data.pseudo.avg_r
              : null,
        },
        {
          label: 'Avg Return %',
          real: formatPercent(data.real.avg_return_pct),
          pseudo: formatPercent(data.pseudo.avg_return_pct),
          delta:
            data.real.avg_return_pct !== null && data.pseudo.avg_return_pct !== null
              ? formatPercent(data.real.avg_return_pct - data.pseudo.avg_return_pct)
              : '—',
          deltaNum:
            data.real.avg_return_pct !== null && data.pseudo.avg_return_pct !== null
              ? data.real.avg_return_pct - data.pseudo.avg_return_pct
              : null,
        },
        {
          label: 'Total Fees',
          real: formatCurrency(data.real.total_fees),
          pseudo: formatCurrency(data.pseudo.total_fees),
          delta: formatCurrency(data.real.total_fees - data.pseudo.total_fees, true),
          deltaNum: null,
        },
      ]
    : [];

  return (
    <div className="space-y-5">
      {/* Top Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="inline-flex flex-wrap items-center gap-1.5 p-1 rounded-xl bg-[#111114] border border-zinc-800">
          <button
            type="button"
            onClick={() => setTab('REAL')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold border transition-colors ${
              tab === 'REAL'
                ? 'bg-emerald-500/20 text-emerald-200 border-emerald-400/50'
                : 'text-zinc-400 border-transparent hover:text-zinc-200'
            }`}
          >
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
            Real Performance
          </button>

          <button
            type="button"
            onClick={() => setTab('PSEUDO')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold border transition-colors ${
              tab === 'PSEUDO'
                ? 'bg-amber-500/15 text-amber-200 border-dashed border-amber-400/65'
                : 'text-zinc-400 border-transparent hover:text-zinc-200'
            }`}
          >
            <FlaskConical className="w-3.5 h-3.5 text-amber-400" />
            Pseudo Performance
          </button>

          <button
            type="button"
            onClick={() => setTab('COMPARE')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold border transition-colors ${
              tab === 'COMPARE'
                ? 'bg-zinc-800 text-zinc-100 border-zinc-700'
                : 'text-zinc-400 border-transparent hover:text-zinc-200'
            }`}
          >
            <ArrowLeftRight className="w-3.5 h-3.5 text-zinc-300" />
            Pseudo vs. Real Comparison
          </button>
        </div>

        <button
          type="button"
          onClick={() => void loadAnalytics()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-xs font-medium text-zinc-200 transition-colors self-start sm:self-auto"
        >
          <RefreshCw className={`w-3.5 h-3.5 text-zinc-400 ${loading ? 'animate-spin text-zinc-100' : ''}`} />
          Recalculate
        </button>
      </div>

      {loading && !data ? (
        <div className="card-surface p-12 flex items-center justify-center gap-2 text-zinc-400 text-sm">
          <Loader2 className="w-4 h-4 animate-spin" />
          Computing isolated portfolio analytics...
        </div>
      ) : data ? (
        tab === 'REAL' ? (
          <PortfolioStatsPanel stats={data.real} kind="REAL" onOpenTicker={onOpenTicker} />
        ) : tab === 'PSEUDO' ? (
          <PortfolioStatsPanel stats={data.pseudo} kind="PSEUDO" onOpenTicker={onOpenTicker} />
        ) : (
          <div className="space-y-5">
            {/* Side-by-side Metrics Table */}
            <div className="card-surface overflow-hidden">
              <div className="px-5 py-4 border-b border-zinc-800 flex items-center gap-2">
                <BarChart3 className="w-4 h-4 text-zinc-400" />
                <div>
                  <h3 className="text-sm font-semibold text-zinc-100">
                    Real (Live) vs. Pseudo (Paper) — Strictly Isolated Comparison
                  </h3>
                  <p className="text-xs text-zinc-500">
                    Spot execution gaps, hesitation, or over-trading between paper setups and live capital
                  </p>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-zinc-800 bg-[#0d0d10] text-[10px] uppercase tracking-wider">
                      <th className="py-3 px-5 text-zinc-400">Metric</th>
                      <th className="py-3 px-4 text-right text-emerald-300">REAL · LIVE</th>
                      <th className="py-3 px-4 text-right text-amber-300">PSEUDO · PAPER</th>
                      <th className="py-3 px-5 text-right text-zinc-300">Real − Pseudo</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-800/70">
                    {compareRows.map((row) => (
                      <tr key={row.label} className="hover:bg-zinc-800/35">
                        <td className="py-3 px-5 font-medium text-zinc-200">{row.label}</td>
                        <td className="py-3 px-4 text-right font-num font-semibold text-emerald-200">
                          {row.real}
                        </td>
                        <td className="py-3 px-4 text-right font-num font-semibold text-amber-200">
                          {row.pseudo}
                        </td>
                        <td
                          className={`py-3 px-5 text-right font-num font-semibold ${
                            row.deltaNum !== null ? pnlTextColor(row.deltaNum) : 'text-zinc-400'
                          }`}
                        >
                          {row.delta}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Linked Twin Trades Diff Table */}
            <div className="card-surface overflow-hidden">
              <div className="px-5 py-4 border-b border-zinc-800 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Link2 className="w-4 h-4 text-zinc-400" />
                  <div>
                    <h3 className="text-sm font-semibold text-zinc-100">
                      Linked Twin Trades Diff ({data.linked_pairs.length})
                    </h3>
                    <p className="text-xs text-zinc-500">
                      Direct slippage &amp; execution comparison for Pseudo trades promoted or linked to Real trades
                    </p>
                  </div>
                </div>
              </div>

              {data.linked_pairs.length === 0 ? (
                <div className="p-8 text-center text-xs text-zinc-500">
                  No linked Pseudo ↔ Real twin pairs yet. Promote a Pseudo trade to Real from the Trades Workspace to compare them side by side!
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-zinc-800 bg-[#0d0d10] text-[10px] uppercase tracking-wider text-zinc-400">
                        <th className="py-3 px-4">Ticker / Side</th>
                        <th className="py-3 px-3 text-right text-amber-300">Pseudo Entry</th>
                        <th className="py-3 px-3 text-right text-emerald-300">Real Entry</th>
                        <th className="py-3 px-3 text-right text-amber-300">Pseudo Ret / R</th>
                        <th className="py-3 px-3 text-right text-emerald-300">Real Ret / R</th>
                        <th className="py-3 px-3 text-right text-zinc-300">Return Diff</th>
                        <th className="py-3 px-4 text-right text-zinc-300">R Diff</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-800/70 font-num">
                      {data.linked_pairs.map((raw, idx) => {
                        const p = normalizeLinkedPair(raw);
                        return (
                          <tr key={`${p.pseudoId}-${p.realId}-${idx}`} className="hover:bg-zinc-800/35">
                            <td className="py-3 px-4">
                              <div className="flex items-center gap-2">
                                <TickerPill
                                  symbol={p.symbol}
                                  assetClass={raw.real_trade?.asset_class ?? raw.pseudo_trade?.asset_class}
                                  onClick={onOpenTicker}
                                />
                                <SideBadge side={p.side} />
                              </div>
                            </td>
                            <td className="py-3 px-3 text-right">
                              {p.pseudoId ? (
                                <button
                                  type="button"
                                  onClick={() => onOpenTrade(p.pseudoId!)}
                                  className="text-amber-200 hover:underline"
                                >
                                  {formatPrice(p.pseudoEntry)} <span className="text-zinc-500">#{p.pseudoId}</span>
                                </button>
                              ) : (
                                formatPrice(p.pseudoEntry)
                              )}
                            </td>
                            <td className="py-3 px-3 text-right">
                              {p.realId ? (
                                <button
                                  type="button"
                                  onClick={() => onOpenTrade(p.realId!)}
                                  className="text-emerald-200 hover:underline"
                                >
                                  {formatPrice(p.realEntry)} <span className="text-zinc-500">#{p.realId}</span>
                                </button>
                              ) : (
                                formatPrice(p.realEntry)
                              )}
                            </td>
                            <td className="py-3 px-3 text-right">
                              <div className={pnlTextColor(p.pseudoReturn)}>
                                {formatPercent(p.pseudoReturn)}
                              </div>
                              <div className="text-[10px] text-zinc-400">{formatR(p.pseudoR)}</div>
                            </td>
                            <td className="py-3 px-3 text-right">
                              <div className={pnlTextColor(p.realReturn)}>
                                {formatPercent(p.realReturn)}
                              </div>
                              <div className="text-[10px] text-zinc-400">{formatR(p.realR)}</div>
                            </td>
                            <td className={`py-3 px-3 text-right font-semibold ${pnlTextColor(p.returnDiff)}`}>
                              {formatPercent(p.returnDiff)}
                            </td>
                            <td className={`py-3 px-4 text-right font-semibold ${pnlTextColor(p.rDiff)}`}>
                              {formatR(p.rDiff)}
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
        )
      ) : null}
    </div>
  );
};
