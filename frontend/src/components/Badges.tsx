import React from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  ExternalLink,
  FlaskConical,
  LineChart,
  Minus,
  NotebookPen,
  ShieldCheck,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import type { AssetClass, Sentiment, TradeKind, TradeSide, TradeStatus } from '../types/api';
import { getYahooChartUrl } from '../utils/format';

export const MarketNoteBadge: React.FC<{ compact?: boolean }> = ({ compact }) => (
  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium tracking-wide bg-zinc-800/90 text-zinc-300 border border-zinc-700/80">
    <NotebookPen className="w-3 h-3 text-zinc-400" />
    {compact ? 'NOTE' : 'NOTE'}
  </span>
);

export const TradeKindBadge: React.FC<{ kind: TradeKind; compact?: boolean }> = ({ kind, compact }) => {
  if (kind === 'PSEUDO') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium tracking-wide bg-amber-500/8 text-amber-300/90 border border-dashed border-amber-500/45">
        <FlaskConical className="w-3 h-3" />
        {compact ? 'PSEUDO' : 'PSEUDO · PAPER'}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium tracking-wide bg-emerald-500/10 text-emerald-300 border border-emerald-500/30">
      <ShieldCheck className="w-3 h-3" />
      {compact ? 'REAL' : 'REAL · LIVE'}
    </span>
  );
};

export const SideBadge: React.FC<{ side: TradeSide }> = ({ side }) => {
  if (side === 'LONG') {
    return (
      <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[11px] font-semibold bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
        <ArrowUpRight className="w-3 h-3" />
        LONG
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[11px] font-semibold bg-rose-500/10 text-rose-400 border border-rose-500/20">
      <ArrowDownRight className="w-3 h-3" />
      SHORT
    </span>
  );
};

export const StatusBadge: React.FC<{ status: TradeStatus }> = ({ status }) => {
  const styles: Record<TradeStatus, string> = {
    OPEN: 'bg-zinc-800/90 text-zinc-100 border-zinc-700',
    PLANNED: 'bg-zinc-900 text-zinc-300 border-zinc-800',
    CLOSED: 'bg-zinc-900/70 text-zinc-500 border-zinc-800/80',
    CANCELLED: 'bg-zinc-900/70 text-zinc-500 border-zinc-800/80 line-through',
  };
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-1.5 py-0.5 rounded text-[10px] font-medium uppercase tracking-wider border ${styles[status]}`}
    >
      {status === 'OPEN' && <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />}
      {status}
    </span>
  );
};

export const AssetBadge: React.FC<{ assetClass: AssetClass }> = ({ assetClass }) => (
  <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-medium uppercase tracking-wider bg-zinc-900 text-zinc-400 border border-zinc-800">
    {assetClass}
  </span>
);

export const SentimentBadge: React.FC<{ sentiment: Sentiment }> = ({ sentiment }) => {
  if (!sentiment) return null;
  if (sentiment === 'BULLISH') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
        <TrendingUp className="w-3 h-3" />
        Bullish
      </span>
    );
  }
  if (sentiment === 'BEARISH') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-rose-500/10 text-rose-400 border border-rose-500/20">
        <TrendingDown className="w-3 h-3" />
        Bearish
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-zinc-800/80 text-zinc-400 border border-zinc-700/70">
      <Minus className="w-3 h-3" />
      Neutral
    </span>
  );
};

export const YahooChartLink: React.FC<{
  symbol: string;
  assetClass?: AssetClass | null;
  size?: 'xs' | 'sm' | 'md';
  showLabel?: boolean;
}> = ({ symbol, assetClass, size = 'xs', showLabel = false }) => {
  const clean = symbol.trim().replace(/^\$/, '').toUpperCase();
  if (!clean) return null;
  const href = getYahooChartUrl(clean, assetClass);
  const sizeCls =
    size === 'md'
      ? 'px-2 py-1 text-xs gap-1.5'
      : size === 'sm'
        ? 'px-1.5 py-0.5 text-[11px] gap-1'
        : 'px-1 py-0.5 text-[10px] gap-0.5';
  const iconCls = size === 'md' ? 'w-3.5 h-3.5' : 'w-3 h-3';

  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      onClick={(e) => e.stopPropagation()}
      className={`inline-flex items-center rounded font-medium bg-zinc-900 text-zinc-400 border border-zinc-800 hover:bg-zinc-800 hover:text-zinc-100 hover:border-zinc-600 transition-colors shrink-0 ${sizeCls}`}
      title={`Open ${clean} chart on Yahoo Finance`}
      aria-label={`Open ${clean} chart on Yahoo Finance`}
    >
      <LineChart className={iconCls} />
      {showLabel && <span>Yahoo Chart</span>}
      {showLabel && <ExternalLink className="w-2.5 h-2.5 opacity-70" />}
    </a>
  );
};

export const TickerPill: React.FC<{
  symbol: string;
  assetClass?: AssetClass | null;
  onClick?: (symbol: string) => void;
  size?: 'sm' | 'md';
  showChartLink?: boolean;
}> = ({ symbol, assetClass, onClick, size = 'sm', showChartLink = true }) => {
  const cls =
    size === 'md'
      ? 'px-2.5 py-1 text-xs font-semibold'
      : 'px-2 py-0.5 text-[11px] font-semibold';
  return (
    <span className="inline-flex items-center gap-1">
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onClick?.(symbol);
        }}
        className={`inline-flex items-center font-num rounded-md bg-zinc-800/90 text-zinc-100 border border-zinc-700/80 hover:bg-zinc-700/80 hover:border-zinc-500 transition-colors ${cls}`}
        title={`Open ${symbol} Research Hub`}
      >
        ${symbol}
      </button>
      {showChartLink && (
        <YahooChartLink
          symbol={symbol}
          assetClass={assetClass}
          size={size === 'md' ? 'sm' : 'xs'}
        />
      )}
    </span>
  );
};

export const TagPill: React.FC<{
  tag: string;
  onClick?: (tag: string) => void;
  active?: boolean;
}> = ({ tag, onClick, active }) => (
  <button
    type="button"
    onClick={(e) => {
      e.stopPropagation();
      onClick?.(tag);
    }}
    className={`inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-medium border transition-colors ${
      active
        ? 'bg-zinc-100 text-zinc-950 border-zinc-100'
        : 'bg-zinc-900 text-zinc-400 border-zinc-800 hover:bg-zinc-800 hover:text-zinc-200'
    }`}
  >
    #{tag}
  </button>
);

export const RichTickerText: React.FC<{
  text: string;
  onOpenTicker?: (symbol: string) => void;
  onSelectTag?: (tag: string) => void;
}> = ({ text, onOpenTicker, onSelectTag }) => {
  const tokenRegex = /(\$[A-Za-z][A-Za-z0-9._-]{0,14}\b|#[A-Za-z][A-Za-z0-9_-]{0,31}\b)/g;
  const parts = text.split(tokenRegex);
  return (
    <>
      {parts.map((part, idx) => {
        if (part.startsWith('$') && part.length > 1) {
          const sym = part.slice(1).toUpperCase();
          return (
            <span key={idx} className="inline-flex items-center gap-0.5 align-baseline">
              {onOpenTicker ? (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onOpenTicker(sym);
                  }}
                  className="font-num font-semibold text-zinc-100 hover:underline decoration-zinc-500 underline-offset-2"
                >
                  {part}
                </button>
              ) : (
                <span className="font-num font-semibold text-zinc-100">{part}</span>
              )}
              <YahooChartLink symbol={sym} size="xs" />
            </span>
          );
        }
        if (part.startsWith('#') && part.length > 1) {
          const tag = part.slice(1).toLowerCase();
          return onSelectTag ? (
            <button
              key={idx}
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onSelectTag(tag);
              }}
              className="font-medium text-zinc-400 hover:text-zinc-200 hover:underline"
            >
              {part}
            </button>
          ) : (
            <span key={idx} className="font-medium text-zinc-400">
              {part}
            </span>
          );
        }
        return <React.Fragment key={idx}>{part}</React.Fragment>;
      })}
    </>
  );
};
