import type { AssetClass, AttachmentOut, TradeOut } from '../types/api';

const TICKER_REGEX = /\$([A-Za-z][A-Za-z0-9._-]{0,14})\b/g;
const TAG_REGEX = /(?:^|\s)#([A-Za-z][A-Za-z0-9_-]{0,31})\b/g;

export function extractTickers(text: string): string[] {
  const seen = new Set<string>();
  const matches = text.matchAll(TICKER_REGEX);
  for (const m of matches) {
    if (m[1]) {
      seen.add(m[1].toUpperCase());
    }
  }
  return Array.from(seen);
}

export function extractTags(text: string): string[] {
  const seen = new Set<string>();
  const matches = text.matchAll(TAG_REGEX);
  for (const m of matches) {
    if (m[1]) {
      seen.add(m[1].toLowerCase());
    }
  }
  return Array.from(seen);
}

export function formatCurrency(value: number | null | undefined, showSign = false): string {
  if (value === null || value === undefined || Number.isNaN(value)) return '—';
  const abs = Math.abs(value);
  const decimals = abs > 0 && abs < 1 ? 4 : 2;
  const formatted = abs.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
  if (value < 0) return `-$${formatted}`;
  if (showSign && value > 0) return `+$${formatted}`;
  return `$${formatted}`;
}

export function formatPrice(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return '—';
  const abs = Math.abs(value);
  let maxDecimals = 2;
  let minDecimals = 2;
  if (abs > 0 && abs < 0.01) {
    maxDecimals = 6;
    minDecimals = 4;
  } else if (abs > 0 && abs < 1) {
    maxDecimals = 4;
    minDecimals = 2;
  } else if (abs >= 1000) {
    maxDecimals = 2;
    minDecimals = 2;
  } else if (!Number.isInteger(abs * 100)) {
    maxDecimals = 4;
  }
  return `$${value.toLocaleString('en-US', {
    minimumFractionDigits: minDecimals,
    maximumFractionDigits: maxDecimals,
  })}`;
}

export function formatQty(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return '—';
  if (Number.isInteger(value)) {
    return value.toLocaleString('en-US');
  }
  return value.toLocaleString('en-US', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 6,
  });
}

export function formatPercent(value: number | null | undefined, showSign = true): string {
  if (value === null || value === undefined || Number.isNaN(value)) return '—';
  const sign = showSign && value > 0 ? '+' : '';
  return `${sign}${value.toFixed(2)}%`;
}

export function formatR(value: number | null | undefined, showSign = true): string {
  if (value === null || value === undefined || Number.isNaN(value)) return '—';
  const sign = showSign && value > 0 ? '+' : '';
  return `${sign}${value.toFixed(2)}R`;
}

export function formatRatio(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return '—';
  if (!Number.isFinite(value)) return '∞';
  return value.toFixed(2);
}

export function pnlTextColor(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value) || value === 0) {
    return 'text-zinc-400';
  }
  return value > 0 ? 'text-emerald-400' : 'text-rose-400';
}

export function formatRelativeTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const now = Date.now();
  const diffSec = Math.floor((now - date.getTime()) / 1000);
  if (diffSec < 45) return 'just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  if (diffSec < 86400 * 7) return `${Math.floor(diffSec / 86400)}d ago`;
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function getAttachmentUrl(att: AttachmentOut): string {
  const path = att.file_path || '';
  if (path.startsWith('http://') || path.startsWith('https://') || path.startsWith('/')) {
    return path;
  }
  if (path.startsWith('uploads/')) {
    return `/${path}`;
  }
  return `/uploads/${path}`;
}

export function parseNumberInput(val: string): number | null {
  const trimmed = val.trim();
  if (!trimmed) return null;
  const num = Number(trimmed);
  return Number.isFinite(num) ? num : null;
}

export function guessAssetClass(symbol: string): 'STOCK' | 'ETF' | 'CRYPTO' {
  const upper = symbol.toUpperCase();
  const cryptoRoots = ['BTC', 'ETH', 'SOL', 'DOGE', 'XRP', 'ADA', 'AVAX', 'LINK', 'MATIC', 'ARB', 'OP', 'SUI', 'BNB', 'LTC', 'UNI', 'AAVE', 'PEPE', 'WIF'];
  if (upper.includes('-USD') || upper.endsWith('USDT') || upper.endsWith('USD') && cryptoRoots.some((c) => upper.startsWith(c))) {
    return 'CRYPTO';
  }
  if (cryptoRoots.includes(upper)) {
    return 'CRYPTO';
  }
  const etfs = ['SPY', 'QQQ', 'IWM', 'DIA', 'VOO', 'VTI', 'SMH', 'XLK', 'XLF', 'XLE', 'XLV', 'GLD', 'SLV', 'TLT', 'ARKK', 'IBIT', 'SOXL', 'TQQQ', 'SQQQ'];
  if (etfs.includes(upper)) {
    return 'ETF';
  }
  return 'STOCK';
}

export function getYahooChartUrl(symbol: string, assetClass?: AssetClass | null): string {
  const clean = symbol.trim().replace(/^\$/, '').toUpperCase();
  const resolvedClass = assetClass ?? guessAssetClass(clean);
  let yahooSymbol = clean;
  if (resolvedClass === 'CRYPTO') {
    if (clean.endsWith('USDT') && clean.length > 4) {
      yahooSymbol = `${clean.slice(0, -4)}-USD`;
    } else if (clean.endsWith('USD') && !clean.includes('-') && clean.length > 3) {
      yahooSymbol = `${clean.slice(0, -3)}-USD`;
    } else if (!clean.includes('-')) {
      yahooSymbol = `${clean}-USD`;
    }
  }
  return `https://finance.yahoo.com/chart/${encodeURIComponent(yahooSymbol)}`;
}

export const PER_TRADE_RISK_LIMIT_PCT = 2;
export const TOTAL_POSITION_RISK_LIMIT_PCT = 6;

export interface TradeRiskInfo {
  riskUsd: number | null;
  riskPct: number | null;
  stopDistancePct: number | null;
  missingStop: boolean;
  isProtected: boolean;
  exceedsLimit: boolean;
  countsTowardHeat: boolean;
}

export function calculateTradeRisk(trade: TradeOut, aum: number | null | undefined): TradeRiskInfo {
  const entry = trade.metrics.avg_entry_price ?? trade.planned_entry;
  const stop = trade.stop_loss;

  const stopDistancePct =
    entry !== null && entry > 0 && stop !== null
      ? ((trade.side === 'LONG' ? Math.max(0, entry - stop) : Math.max(0, stop - entry)) / entry) * 100
      : null;

  if (trade.status === 'CLOSED' || trade.status === 'CANCELLED') {
    return {
      riskUsd: null,
      riskPct: null,
      stopDistancePct,
      missingStop: false,
      isProtected: false,
      exceedsLimit: false,
      countsTowardHeat: false,
    };
  }

  if (trade.metrics.is_sizeless) {
    return {
      riskUsd: null,
      riskPct: null,
      stopDistancePct,
      missingStop: trade.status === 'OPEN' && stop === null,
      isProtected: stopDistancePct === 0,
      exceedsLimit: false,
      countsTowardHeat: false,
    };
  }

  const isOpen = trade.status === 'OPEN' && trade.metrics.open_qty > 0;
  if (!isOpen) {
    return {
      riskUsd: null,
      riskPct: null,
      stopDistancePct,
      missingStop: false,
      isProtected: false,
      exceedsLimit: false,
      countsTowardHeat: false,
    };
  }

  if (stop === null || entry === null) {
    return {
      riskUsd: null,
      riskPct: null,
      stopDistancePct: null,
      missingStop: true,
      isProtected: false,
      exceedsLimit: false,
      countsTowardHeat: true,
    };
  }

  const riskPerUnit =
    trade.side === 'LONG' ? Math.max(0, entry - stop) : Math.max(0, stop - entry);
  const riskUsd = riskPerUnit * trade.metrics.open_qty;
  const isProtected = riskUsd === 0;
  const riskPct = aum !== null && aum !== undefined && aum > 0 ? (riskUsd / aum) * 100 : null;
  const exceedsLimit = riskPct !== null && riskPct > PER_TRADE_RISK_LIMIT_PCT;

  return {
    riskUsd,
    riskPct,
    stopDistancePct,
    missingStop: false,
    isProtected,
    exceedsLimit,
    countsTowardHeat: true,
  };
}

export interface BookHeatSummary {
  totalRiskUsd: number;
  totalRiskPct: number | null;
  exceedsLimit: boolean;
  overLimitTradesCount: number;
  unprotectedOpenCount: number;
}

export function calculateBookHeat(trades: TradeOut[], aum: number | null | undefined): BookHeatSummary {
  let totalRiskUsd = 0;
  let overLimitTradesCount = 0;
  let unprotectedOpenCount = 0;

  for (const t of trades) {
    const r = calculateTradeRisk(t, aum);
    if (!r.countsTowardHeat) continue;
    if (r.missingStop) {
      unprotectedOpenCount++;
    } else if (r.riskUsd !== null) {
      totalRiskUsd += r.riskUsd;
    }
    if (r.exceedsLimit) {
      overLimitTradesCount++;
    }
  }

  const totalRiskPct =
    aum !== null && aum !== undefined && aum > 0 ? (totalRiskUsd / aum) * 100 : null;
  const exceedsLimit = totalRiskPct !== null && totalRiskPct > TOTAL_POSITION_RISK_LIMIT_PCT;

  return {
    totalRiskUsd,
    totalRiskPct,
    exceedsLimit,
    overLimitTradesCount,
    unprotectedOpenCount,
  };
}
