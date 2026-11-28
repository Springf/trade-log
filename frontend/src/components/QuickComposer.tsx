import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CornerDownLeft,
  FlaskConical,
  Link2,
  Loader2,
  MessageSquarePlus,
  Minus,
  NotebookPen,
  ShieldCheck,
  Sparkles,
  TrendingDown,
  TrendingUp,
  X,
} from 'lucide-react';
import { api } from '../api/client';
import type {
  AssetClass,
  AttachmentOut,
  MessageOut,
  PortfolioSettings,
  Sentiment,
  TradeKind,
  TradeOut,
  TradeSide,
  TradeStatus,
} from '../types/api';
import {
  extractTags,
  extractTickers,
  formatCurrency,
  guessAssetClass,
  parseNumberInput,
  PER_TRADE_RISK_LIMIT_PCT,
} from '../utils/format';
import { YahooChartLink } from './Badges';
import { ImageUploader, uploadImageFiles } from './ImageUploader';

export type ComposerMode = 'MARKET_NOTE' | 'PSEUDO' | 'REAL' | 'TRADE_UPDATE';

export interface ComposerPrefill {
  id: number; // monotonic trigger token
  mode: ComposerMode;
  symbol?: string;
  asset_class?: AssetClass;
  content?: string;
  tags?: string[];
  origin_message_id?: number | null;
  origin_preview?: string | null;
  trade_id?: number | null;
}

interface QuickComposerProps {
  activeTrades: TradeOut[];
  portfolioSettings: PortfolioSettings;
  prefill: ComposerPrefill | null;
  onClearPrefill: () => void;
  onMessageCreated: (msg: MessageOut) => void;
  onTradeCreated: (trade: TradeOut) => void;
  onPreviewImage: (att: AttachmentOut) => void;
  onToast: (type: 'success' | 'error' | 'info', message: string) => void;
}

export const QuickComposer: React.FC<QuickComposerProps> = ({
  activeTrades,
  portfolioSettings,
  prefill,
  onClearPrefill,
  onMessageCreated,
  onTradeCreated,
  onPreviewImage,
  onToast,
}) => {
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const [mode, setMode] = useState<ComposerMode>('MARKET_NOTE');
  const [content, setContent] = useState('');
  const [sentiment, setSentiment] = useState<Sentiment>(null);
  const [attachments, setAttachments] = useState<AttachmentOut[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [pastingImage, setPastingImage] = useState(false);

  // Trade Update mode
  const [selectedTradeId, setSelectedTradeId] = useState<string>('');

  // Trade ticket fields (PSEUDO / REAL)
  const [symbol, setSymbol] = useState('');
  const [symbolTouched, setSymbolTouched] = useState(false);
  const [assetClass, setAssetClass] = useState<AssetClass>('STOCK');
  const [assetTouched, setAssetTouched] = useState(false);
  const [side, setSide] = useState<TradeSide>('LONG');
  const [status, setStatus] = useState<TradeStatus>('OPEN');
  const [entryPrice, setEntryPrice] = useState('');
  const [quantity, setQuantity] = useState('');
  const [fee, setFee] = useState('');
  const [stopLoss, setStopLoss] = useState('');
  const [targetPrice, setTargetPrice] = useState('');
  const [originMessageId, setOriginMessageId] = useState<number | null>(null);
  const [originPreview, setOriginPreview] = useState<string | null>(null);
  const [extraTags, setExtraTags] = useState<string[]>([]);

  const detectedTickers = useMemo(() => extractTickers(content), [content]);
  const detectedTags = useMemo(() => {
    const merged = new Set([...extraTags, ...extractTags(content)]);
    return Array.from(merged);
  }, [content, extraTags]);

  // Apply prefill whenever triggered
  useEffect(() => {
    if (!prefill) return;
    setMode(prefill.mode);
    if (prefill.content !== undefined) setContent(prefill.content);
    if (prefill.symbol) {
      const sym = prefill.symbol.toUpperCase();
      setSymbol(sym);
      setSymbolTouched(true);
      setAssetClass(prefill.asset_class || guessAssetClass(sym));
      setAssetTouched(Boolean(prefill.asset_class));
    }
    if (prefill.tags) {
      setExtraTags(prefill.tags);
    }
    setOriginMessageId(prefill.origin_message_id ?? null);
    setOriginPreview(prefill.origin_preview ?? null);
    if (prefill.trade_id) {
      setSelectedTradeId(String(prefill.trade_id));
    }
    setTimeout(() => {
      textareaRef.current?.focus();
    }, 50);
  }, [prefill]);

  // Auto-sync symbol from first $TICKER in text if user hasn't typed symbol manually
  useEffect(() => {
    if ((mode === 'PSEUDO' || mode === 'REAL') && !symbolTouched && detectedTickers.length > 0) {
      const first = detectedTickers[0];
      setSymbol(first);
      if (!assetTouched) {
        setAssetClass(guessAssetClass(first));
      }
    }
  }, [detectedTickers, mode, symbolTouched, assetTouched]);

  // Default selected trade for Trade Update mode
  useEffect(() => {
    if (mode === 'TRADE_UPDATE' && !selectedTradeId && activeTrades.length > 0) {
      setSelectedTradeId(String(activeTrades[0].id));
    }
  }, [mode, selectedTradeId, activeTrades]);

  const rrPreview = useMemo(() => {
    const e = parseNumberInput(entryPrice);
    const s = parseNumberInput(stopLoss);
    const t = parseNumberInput(targetPrice);
    if (e === null || s === null || t === null) return null;
    const risk = Math.abs(e - s);
    if (risk <= 0) return null;
    const reward = side === 'LONG' ? t - e : e - t;
    if (reward <= 0) return null;
    return reward / risk;
  }, [entryPrice, stopLoss, targetPrice, side]);

  const riskPreview = useMemo(() => {
    if (mode !== 'PSEUDO' && mode !== 'REAL') return null;
    const e = parseNumberInput(entryPrice);
    const q = parseNumberInput(quantity);
    const s = parseNumberInput(stopLoss);
    if (e === null || q === null || q <= 0 || s === null) return null;
    const riskPerUnit = side === 'LONG' ? Math.max(0, e - s) : Math.max(0, s - e);
    const riskUsd = riskPerUnit * q;
    const bookAum = mode === 'REAL' ? portfolioSettings.real_aum : portfolioSettings.pseudo_aum;
    const riskPct = bookAum !== null && bookAum > 0 ? (riskUsd / bookAum) * 100 : null;
    return {
      riskUsd,
      riskPct,
      exceedsLimit: riskPct !== null && riskPct > PER_TRADE_RISK_LIMIT_PCT,
    };
  }, [mode, entryPrice, quantity, stopLoss, side, portfolioSettings]);

  const resetForm = () => {
    setContent('');
    setSentiment(null);
    setAttachments([]);
    setSymbol('');
    setSymbolTouched(false);
    setAssetClass('STOCK');
    setAssetTouched(false);
    setSide('LONG');
    setStatus('OPEN');
    setEntryPrice('');
    setQuantity('');
    setFee('');
    setStopLoss('');
    setTargetPrice('');
    setOriginMessageId(null);
    setOriginPreview(null);
    setExtraTags([]);
    onClearPrefill();
  };

  const handlePaste = async (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    const imageFiles: File[] = [];
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (item.type.startsWith('image/')) {
        const file = item.getAsFile();
        if (file) imageFiles.push(file);
      }
    }
    if (!imageFiles.length) return;
    e.preventDefault();
    setPastingImage(true);
    try {
      const uploaded = await uploadImageFiles(imageFiles);
      setAttachments((prev) => [...prev, ...uploaded]);
      onToast('success', `Attached ${uploaded.length} pasted chart image${uploaded.length > 1 ? 's' : ''}`);
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Failed to upload pasted image');
    } finally {
      setPastingImage(false);
    }
  };

  const handleSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (submitting) return;

    if (mode === 'MARKET_NOTE') {
      if (!content.trim() && attachments.length === 0) {
        onToast('error', 'Write a market note or attach a chart first.');
        return;
      }
      setSubmitting(true);
      try {
        const msg = await api.createMessage({
          content: content.trim() || 'Chart snapshot',
          message_type: 'MARKET_NOTE',
          tickers: detectedTickers,
          tags: detectedTags,
          sentiment,
          attachment_ids: attachments.map((a) => a.id),
        });
        onMessageCreated(msg);
        resetForm();
        onToast('success', 'Market note posted to stream');
      } catch (err) {
        onToast('error', err instanceof Error ? err.message : 'Failed to create note');
      } finally {
        setSubmitting(false);
      }
      return;
    }

    if (mode === 'TRADE_UPDATE') {
      const tradeIdNum = Number(selectedTradeId);
      if (!tradeIdNum) {
        onToast('error', 'Select an active trade to attach this update to.');
        return;
      }
      if (!content.trim() && attachments.length === 0) {
        onToast('error', 'Write an update or attach a chart screenshot.');
        return;
      }
      setSubmitting(true);
      try {
        const msg = await api.createMessage({
          content: content.trim() || 'Chart update',
          message_type: 'TRADE_UPDATE',
          trade_id: tradeIdNum,
          tickers: detectedTickers,
          tags: detectedTags,
          sentiment,
          attachment_ids: attachments.map((a) => a.id),
        });
        onMessageCreated(msg);
        resetForm();
        onToast('success', 'Trade update logged');
      } catch (err) {
        onToast('error', err instanceof Error ? err.message : 'Failed to post trade update');
      } finally {
        setSubmitting(false);
      }
      return;
    }

    // PSEUDO or REAL Trade
    const cleanSymbol = symbol.trim().replace(/^\$/, '').toUpperCase();
    if (!cleanSymbol) {
      onToast('error', 'Enter a ticker symbol (e.g., NVDA, SPY, BTC-USD).');
      return;
    }

    const entryNum = parseNumberInput(entryPrice);
    const qtyNum = parseNumberInput(quantity);
    const feeNum = parseNumberInput(fee) ?? 0;
    const stopNum = parseNumberInput(stopLoss);
    const targetNum = parseNumberInput(targetPrice);

    const isReal = mode === 'REAL';
    if (isReal && status === 'OPEN' && (entryNum === null || qtyNum === null || qtyNum <= 0)) {
      onToast('error', 'Real OPEN trades require both Entry Price and Quantity (or switch status to PLANNED).');
      return;
    }
    if (mode === 'PSEUDO' && status === 'OPEN' && entryNum === null) {
      onToast('error', 'Enter an Entry Price to open a Pseudo trade (or switch status to PLANNED).');
      return;
    }

    const initialExecution =
      status === 'OPEN' && entryNum !== null && qtyNum !== null && qtyNum > 0
        ? {
            quantity: qtyNum,
            price: entryNum,
            fee: feeNum,
          }
        : null;

    setSubmitting(true);
    try {
      const trade = await api.createTrade({
        trade_kind: mode as TradeKind,
        asset_class: assetClass,
        symbol: cleanSymbol,
        side,
        status,
        planned_entry: entryNum,
        stop_loss: stopNum,
        target_price: targetNum,
        thesis: content.trim() || null,
        tags: detectedTags,
        origin_message_id: originMessageId,
        initial_execution: initialExecution,
        attachment_ids: attachments.map((a) => a.id),
      });
      onTradeCreated(trade);
      resetForm();
      onToast(
        'success',
        `${mode === 'PSEUDO' ? 'Pseudo' : 'Real'} ${side} $${cleanSymbol} ${
          status === 'OPEN' ? 'opened' : 'planned'
        }`,
      );
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Failed to create trade');
    } finally {
      setSubmitting(false);
    }
  };

  const containerBorder =
    mode === 'PSEUDO'
      ? 'border-dashed border-amber-500/45'
      : mode === 'REAL'
        ? 'border-zinc-700'
        : 'border-zinc-800';

  const modeTabs: Array<{
    key: ComposerMode;
    label: string;
    icon: React.FC<{ className?: string }>;
    activeCls: string;
  }> = [
    {
      key: 'MARKET_NOTE',
      label: 'Market Note',
      icon: NotebookPen,
      activeCls: 'bg-zinc-800 text-zinc-100 border-zinc-700',
    },
    {
      key: 'PSEUDO',
      label: 'Pseudo Trade',
      icon: FlaskConical,
      activeCls: 'bg-amber-500/10 text-amber-200 border-dashed border-amber-500/50',
    },
    {
      key: 'REAL',
      label: 'Real Trade',
      icon: ShieldCheck,
      activeCls: 'bg-emerald-500/10 text-emerald-200 border-emerald-500/35',
    },
    {
      key: 'TRADE_UPDATE',
      label: 'Trade Update',
      icon: MessageSquarePlus,
      activeCls: 'bg-zinc-800 text-zinc-100 border-zinc-700',
    },
  ];

  const isTradeMode = mode === 'PSEUDO' || mode === 'REAL';

  return (
    <form
      onSubmit={(e) => void handleSubmit(e)}
      className={`bg-[#111114] border rounded-xl p-4 transition-colors ${containerBorder}`}
    >
      {/* Mode switcher */}
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {modeTabs.map((t) => {
            const Icon = t.icon;
            const active = mode === t.key;
            return (
              <button
                key={t.key}
                type="button"
                onClick={() => setMode(t.key)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition-all ${
                  active
                    ? t.activeCls
                    : 'bg-[#09090b] text-zinc-400 border-zinc-800 hover:text-zinc-200 hover:border-zinc-700'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {t.label}
              </button>
            );
          })}
        </div>

        <span className="hidden sm:inline-flex items-center gap-1 text-[11px] text-zinc-500">
          <Sparkles className="w-3 h-3" />
          Use <code className="text-zinc-300 font-num">$TICKER</code> &amp;{' '}
          <code className="text-zinc-300 font-num">#tag</code> · <kbd className="px-1 py-0.5 rounded bg-zinc-800 text-zinc-300 font-num text-[10px]">Ctrl+V</kbd> image
        </span>
      </div>

      {/* Origin Note Link Banner */}
      {isTradeMode && originMessageId && (
        <div className="mb-3 flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-zinc-900 border border-zinc-800 text-xs text-zinc-300">
          <div className="flex items-center gap-2 min-w-0">
            <Link2 className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
            <span className="truncate">
              Spawning from Market Note #{originMessageId}
              {originPreview ? `: “${originPreview}”` : ''}
            </span>
          </div>
          <button
            type="button"
            onClick={() => {
              setOriginMessageId(null);
              setOriginPreview(null);
            }}
            className="text-zinc-400 hover:text-white shrink-0"
            title="Detach origin note"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Trade selector for TRADE_UPDATE mode */}
      {mode === 'TRADE_UPDATE' && (
        <div className="mb-3">
          <div className="flex items-center justify-between gap-2 mb-1">
            <label className="block text-[11px] font-medium text-zinc-400">Attach to Trade</label>
            {(() => {
              const sel = activeTrades.find((t) => String(t.id) === selectedTradeId);
              return sel ? (
                <YahooChartLink symbol={sel.symbol} assetClass={sel.asset_class} size="xs" showLabel />
              ) : null;
            })()}
          </div>
          {activeTrades.length === 0 ? (
            <div className="text-xs text-zinc-400 bg-[#09090b] border border-zinc-800 rounded-lg px-3 py-2">
              No active trades available. Create a Pseudo or Real trade first.
            </div>
          ) : (
            <select
              value={selectedTradeId}
              onChange={(e) => setSelectedTradeId(e.target.value)}
              className="input-desk w-full font-num"
            >
              {activeTrades.map((t) => (
                <option key={t.id} value={t.id}>
                  [{t.trade_kind}] {t.side} ${t.symbol} ({t.status}) — #{t.id}
                </option>
              ))}
            </select>
          )}
        </div>
      )}

      {/* Compact Trade Ticket Fields */}
      {isTradeMode && (
        <div
          className={`mb-3 p-3 rounded-lg border ${
            mode === 'PSEUDO'
              ? 'bg-[#0d0d10] border-dashed border-amber-500/40'
              : 'bg-[#0d0d10] border-zinc-800'
          }`}
        >
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div>
              <div className="flex items-center justify-between gap-1 mb-1">
                <label className="block text-[11px] font-medium text-zinc-400">Symbol *</label>
                {symbol.trim() && (
                  <YahooChartLink symbol={symbol} assetClass={assetClass} size="xs" showLabel />
                )}
              </div>
              <input
                type="text"
                value={symbol}
                onChange={(e) => {
                  const val = e.target.value.toUpperCase();
                  setSymbol(val);
                  setSymbolTouched(true);
                  if (!assetTouched && val.trim()) {
                    setAssetClass(guessAssetClass(val.trim()));
                  }
                }}
                placeholder="NVDA / BTC-USD"
                className="input-desk w-full font-num uppercase"
              />
            </div>

            <div>
              <label className="block text-[11px] font-medium text-zinc-400 mb-1">Asset</label>
              <select
                value={assetClass}
                onChange={(e) => {
                  setAssetClass(e.target.value as AssetClass);
                  setAssetTouched(true);
                }}
                className="input-desk w-full"
              >
                <option value="STOCK">Stock</option>
                <option value="ETF">ETF</option>
                <option value="CRYPTO">Crypto</option>
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-medium text-zinc-400 mb-1">Side</label>
              <div className="grid grid-cols-2 gap-1">
                <button
                  type="button"
                  onClick={() => setSide('LONG')}
                  className={`py-2 rounded-lg text-xs font-semibold border transition-colors ${
                    side === 'LONG'
                      ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/50'
                      : 'bg-[#09090b] text-zinc-400 border-zinc-700/80 hover:text-zinc-200'
                  }`}
                >
                  LONG
                </button>
                <button
                  type="button"
                  onClick={() => setSide('SHORT')}
                  className={`py-2 rounded-lg text-xs font-semibold border transition-colors ${
                    side === 'SHORT'
                      ? 'bg-rose-500/20 text-rose-300 border-rose-500/50'
                      : 'bg-[#09090b] text-zinc-400 border-zinc-700/80 hover:text-zinc-200'
                  }`}
                >
                  SHORT
                </button>
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-medium text-zinc-400 mb-1">Status</label>
              <div className="grid grid-cols-2 gap-1">
                <button
                  type="button"
                  onClick={() => setStatus('OPEN')}
                  className={`py-2 rounded-lg text-xs font-semibold border transition-colors ${
                    status === 'OPEN'
                      ? 'bg-zinc-800 text-zinc-100 border-zinc-600'
                      : 'bg-[#09090b] text-zinc-400 border-zinc-800 hover:text-zinc-200'
                  }`}
                >
                  OPEN
                </button>
                <button
                  type="button"
                  onClick={() => setStatus('PLANNED')}
                  className={`py-2 rounded-lg text-xs font-semibold border transition-colors ${
                    status === 'PLANNED'
                      ? 'bg-zinc-800 text-zinc-100 border-zinc-600'
                      : 'bg-[#09090b] text-zinc-400 border-zinc-800 hover:text-zinc-200'
                  }`}
                >
                  PLANNED
                </button>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 mt-2.5">
            <div>
              <label className="block text-[11px] font-medium text-zinc-400 mb-1">
                {status === 'OPEN' ? 'Entry Price' : 'Planned Entry'}
              </label>
              <input
                type="number"
                step="any"
                value={entryPrice}
                onChange={(e) => setEntryPrice(e.target.value)}
                placeholder="0.00"
                className="input-desk w-full font-num"
              />
            </div>

            <div>
              <label className="block text-[11px] font-medium text-zinc-400 mb-1">
                Quantity{' '}
                {mode === 'PSEUDO' && (
                  <span className="text-amber-400/90 font-normal">(optional)</span>
                )}
              </label>
              <input
                type="number"
                step="any"
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
                placeholder={mode === 'PSEUDO' ? 'Sizeless OK' : 'e.g. 50'}
                className="input-desk w-full font-num"
              />
            </div>

            <div>
              <label className="block text-[11px] font-medium text-zinc-400 mb-1">Fee ($)</label>
              <input
                type="number"
                step="any"
                value={fee}
                onChange={(e) => setFee(e.target.value)}
                placeholder="0.00"
                className="input-desk w-full font-num"
              />
            </div>

            <div>
              <label className="block text-[11px] font-medium text-rose-400/90 mb-1">Stop Loss</label>
              <input
                type="number"
                step="any"
                value={stopLoss}
                onChange={(e) => setStopLoss(e.target.value)}
                placeholder="Risk level"
                className="input-desk w-full font-num"
              />
            </div>

            <div>
              <label className="block text-[11px] font-medium text-emerald-400/90 mb-1 flex items-center justify-between">
                <span>Target</span>
                {rrPreview !== null && (
                  <span className="font-num text-[10px] text-zinc-300">
                    {rrPreview.toFixed(2)}R
                  </span>
                )}
              </label>
              <input
                type="number"
                step="any"
                value={targetPrice}
                onChange={(e) => setTargetPrice(e.target.value)}
                placeholder="Profit target"
                className="input-desk w-full font-num"
              />
            </div>
          </div>

          {riskPreview && (
            <div
              className={`mt-2.5 px-2.5 py-1.5 rounded-lg border flex flex-wrap items-center justify-between gap-2 text-[11px] font-num ${
                riskPreview.exceedsLimit
                  ? 'bg-rose-500/15 border-rose-500/65 text-rose-200'
                  : 'bg-[#09090b]/80 border-zinc-800 text-zinc-300'
              }`}
            >
              <span className="inline-flex items-center gap-1.5">
                {riskPreview.exceedsLimit && <AlertTriangle className="w-3.5 h-3.5 text-rose-400" />}
                <span>
                  Est. Trade Risk: <strong>{formatCurrency(riskPreview.riskUsd)}</strong>
                  {riskPreview.riskPct !== null && (
                    <>
                      {' '}
                      (<strong>{riskPreview.riskPct.toFixed(2)}%</strong> of{' '}
                      {mode === 'REAL' ? 'Real' : 'Pseudo'} AUM)
                    </>
                  )}
                </span>
              </span>
              {riskPreview.exceedsLimit && (
                <span className="px-1.5 py-0.5 rounded bg-rose-500 text-white font-bold text-[10px] uppercase">
                  &gt;{PER_TRADE_RISK_LIMIT_PCT}% Per-Trade Limit
                </span>
              )}
            </div>
          )}

          {mode === 'PSEUDO' && (
            <p className="mt-2 text-[11px] text-amber-300/80">
              Paper/shadow mode — tracked strictly separate from Real PnL. Leave Quantity blank for frictionless{' '}
              <span className="font-semibold">sizeless (% &amp; R-multiple)</span> tracking.
            </p>
          )}
        </div>
      )}

      {/* Main textarea */}
      <div className="relative">
        <textarea
          ref={textareaRef}
          rows={isTradeMode ? 2 : 3}
          value={content}
          onChange={(e) => setContent(e.target.value)}
          onPaste={(e) => void handlePaste(e)}
          onKeyDown={(e) => {
            if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
              e.preventDefault();
              void handleSubmit();
            }
          }}
          placeholder={
            mode === 'MARKET_NOTE'
              ? 'Log a market observation, watchlist level, or catalyst... e.g. "Watching $NVDA reclaim 142 after earnings volume #breakout #semis"'
              : mode === 'PSEUDO'
                ? 'Paper trade thesis & invalidation criteria... e.g. "Testing $SOL breakout retest #momentum #whatif"'
                : mode === 'REAL'
                  ? 'Live execution thesis, sizing rationale, and setup tags... e.g. "Starter tranche on $NVDA reclaim #breakout"'
                  : 'Log a position update, stop adjustment, mental note, or paste a chart screenshot...'
          }
          className="input-desk w-full resize-y min-h-[70px] leading-relaxed"
        />
        {pastingImage && (
          <div className="absolute right-3 bottom-3 inline-flex items-center gap-1.5 text-xs text-zinc-200 bg-zinc-900/95 px-2.5 py-1 rounded-md border border-zinc-700">
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
            Uploading pasted image...
          </div>
        )}
      </div>

      {/* Live detected $TICKER & #tag pills */}
      {(detectedTickers.length > 0 || detectedTags.length > 0) && (
        <div className="flex flex-wrap items-center gap-1.5 mt-2">
          {detectedTickers.map((tk) => (
            <span key={tk} className="inline-flex items-center gap-1">
              <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-num font-semibold bg-zinc-800 text-zinc-100 border border-zinc-700">
                ${tk}
              </span>
              <YahooChartLink symbol={tk} size="xs" />
            </span>
          ))}
          {detectedTags.map((tg) => (
            <span
              key={tg}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium bg-zinc-900 text-zinc-400 border border-zinc-800"
            >
              #{tg}
              {extraTags.includes(tg) && (
                <button
                  type="button"
                  onClick={() => setExtraTags((prev) => prev.filter((t) => t !== tg))}
                  className="hover:text-white"
                >
                  <X className="w-2.5 h-2.5" />
                </button>
              )}
            </span>
          ))}
        </div>
      )}

      {/* Footer toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 mt-3 pt-3 border-t border-zinc-800/80">
        <div className="flex flex-wrap items-center gap-2">
          <ImageUploader
            attachments={attachments}
            onAdd={(att) => setAttachments((prev) => [...prev, att])}
            onRemove={(id) => setAttachments((prev) => prev.filter((a) => a.id !== id))}
            onPreview={onPreviewImage}
            onError={(msg) => onToast('error', msg)}
          />

          {/* Sentiment toggle for Market Notes & Trade Updates */}
          {!isTradeMode && (
            <div className="inline-flex items-center rounded-lg bg-[#09090b] border border-zinc-800 p-0.5">
              {(
                [
                  {
                    val: 'BULLISH' as const,
                    label: 'Bullish',
                    icon: TrendingUp,
                    active: 'bg-emerald-500/20 text-emerald-300',
                  },
                  {
                    val: 'NEUTRAL' as const,
                    label: 'Neutral',
                    icon: Minus,
                    active: 'bg-zinc-700 text-zinc-200',
                  },
                  {
                    val: 'BEARISH' as const,
                    label: 'Bearish',
                    icon: TrendingDown,
                    active: 'bg-rose-500/20 text-rose-300',
                  },
                ] as const
              ).map((s) => {
                const Icon = s.icon;
                const active = sentiment === s.val;
                return (
                  <button
                    key={s.val}
                    type="button"
                    onClick={() => setSentiment(active ? null : s.val)}
                    className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium transition-colors ${
                      active ? s.active : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    <Icon className="w-3 h-3" />
                    <span className="hidden sm:inline">{s.label}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="flex items-center gap-2 ml-auto">
          {(content || symbol || attachments.length > 0 || originMessageId) && (
            <button
              type="button"
              onClick={resetForm}
              className="px-2.5 py-1.5 rounded-lg text-xs text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800 transition-colors"
            >
              Clear
            </button>
          )}
          <button
            type="submit"
            disabled={submitting}
            className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg text-xs font-semibold transition-all disabled:opacity-50 bg-zinc-100 hover:bg-white text-zinc-950"
          >
            {submitting ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <CornerDownLeft className="w-3.5 h-3.5" />
            )}
            <span>
              {mode === 'MARKET_NOTE'
                ? 'Post Note'
                : mode === 'PSEUDO'
                  ? `Log Pseudo ${side}`
                  : mode === 'REAL'
                    ? `Log Real ${side}`
                    : 'Post Update'}
            </span>
          </button>
        </div>
      </div>
    </form>
  );
};
