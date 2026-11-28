import React, { useEffect, useMemo, useState } from 'react';
import { ArrowRight, CheckCircle2, Loader2, MinusCircle, PlusCircle, ShieldCheck, X } from 'lucide-react';
import { api } from '../api/client';
import type { TradeOut, TradeStatus } from '../types/api';
import {
  formatCurrency,
  formatPrice,
  formatQty,
  parseNumberInput,
  pnlTextColor,
} from '../utils/format';
import { SideBadge, TradeKindBadge, YahooChartLink } from './Badges';

export type ExecutionModalMode = 'SCALE_IN' | 'SCALE_OUT' | 'CLOSE' | 'PROMOTE';

interface ExecutionModalProps {
  trade: TradeOut | null;
  mode: ExecutionModalMode | null;
  onClose: () => void;
  onSuccess: (updatedOrNewTrade: TradeOut, mode: ExecutionModalMode) => void;
  onToast: (type: 'success' | 'error' | 'info', message: string) => void;
}

export const ExecutionModal: React.FC<ExecutionModalProps> = ({
  trade,
  mode,
  onClose,
  onSuccess,
  onToast,
}) => {
  const [quantity, setQuantity] = useState('');
  const [price, setPrice] = useState('');
  const [fee, setFee] = useState('0');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Promote-specific state
  const [promoteStatus, setPromoteStatus] = useState<TradeStatus>('OPEN');
  const [stopLoss, setStopLoss] = useState('');
  const [targetPrice, setTargetPrice] = useState('');
  const [thesis, setThesis] = useState('');

  useEffect(() => {
    if (!trade || !mode) return;
    const defaultPrice =
      trade.metrics.live_price ?? trade.metrics.avg_entry_price ?? trade.planned_entry ?? null;
    setPrice(defaultPrice !== null ? String(defaultPrice) : '');
    setFee('0');
    setNotes('');

    if (mode === 'SCALE_OUT') {
      const half = trade.metrics.open_qty > 0 ? Number((trade.metrics.open_qty / 2).toFixed(6)) : '';
      setQuantity(String(half));
    } else if (mode === 'SCALE_IN') {
      setQuantity(trade.metrics.open_qty > 0 ? String(trade.metrics.open_qty) : '');
    } else if (mode === 'PROMOTE') {
      setPromoteStatus('OPEN');
      setQuantity(trade.metrics.open_qty > 0 ? String(trade.metrics.open_qty) : '');
      setStopLoss(trade.stop_loss !== null ? String(trade.stop_loss) : '');
      setTargetPrice(trade.target_price !== null ? String(trade.target_price) : '');
      setThesis(trade.thesis ?? '');
    } else {
      setQuantity(String(trade.metrics.open_qty || ''));
    }
  }, [trade, mode]);

  useEffect(() => {
    if (!trade || !mode) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [trade, mode, onClose]);

  const preview = useMemo(() => {
    if (!trade || !mode) return null;
    const p = parseNumberInput(price);
    const q = parseNumberInput(quantity);
    const f = parseNumberInput(fee) ?? 0;
    const avg = trade.metrics.avg_entry_price ?? trade.planned_entry;

    if (mode === 'SCALE_IN' && p !== null && q !== null && q > 0) {
      const curQty = trade.metrics.open_qty;
      const curAvg = trade.metrics.avg_entry_price ?? 0;
      const newQty = curQty + q;
      const newAvg = newQty > 0 ? (curQty * curAvg + q * p) / newQty : p;
      return { label: 'New Avg Entry / Open Qty', value: `${formatPrice(newAvg)} · ${formatQty(newQty)}` };
    }

    if ((mode === 'SCALE_OUT' || mode === 'CLOSE') && p !== null && avg !== null) {
      const exitQty = mode === 'CLOSE' ? trade.metrics.open_qty : q ?? 0;
      if (exitQty > 0 && !trade.metrics.is_sizeless) {
        const gross = trade.side === 'LONG' ? (p - avg) * exitQty : (avg - p) * exitQty;
        const net = gross - f;
        return { label: 'Est. Net Realized PnL', value: formatCurrency(net, true), num: net };
      }
      if (trade.metrics.is_sizeless && avg > 0) {
        const pct = trade.side === 'LONG' ? ((p - avg) / avg) * 100 : ((avg - p) / avg) * 100;
        return { label: 'Est. Return %', value: `${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%`, num: pct };
      }
    }
    return null;
  }, [trade, mode, price, quantity, fee]);

  if (!trade || !mode) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    const p = parseNumberInput(price);
    const q = parseNumberInput(quantity);
    const f = parseNumberInput(fee) ?? 0;

    setSubmitting(true);
    try {
      if (mode === 'SCALE_IN' || mode === 'SCALE_OUT') {
        if (p === null || p <= 0 || q === null || q <= 0) {
          onToast('error', 'Enter valid positive Quantity and Price.');
          setSubmitting(false);
          return;
        }
        if (mode === 'SCALE_OUT' && q > trade.metrics.open_qty + 1e-9) {
          onToast('error', `Exit quantity cannot exceed open quantity (${formatQty(trade.metrics.open_qty)}).`);
          setSubmitting(false);
          return;
        }
        const updated = await api.addExecution(trade.id, {
          action: mode === 'SCALE_IN' ? 'ENTRY' : 'EXIT',
          quantity: q,
          price: p,
          fee: f,
          notes: notes.trim() || undefined,
        });
        onSuccess(updated, mode);
        onToast(
          'success',
          `${mode === 'SCALE_IN' ? 'Scaled into' : 'Scaled out of'} $${trade.symbol} (${formatQty(q)} @ ${formatPrice(p)})`,
        );
        onClose();
      } else if (mode === 'CLOSE') {
        if (p === null || p <= 0) {
          onToast('error', 'Enter a valid exit price.');
          setSubmitting(false);
          return;
        }
        const updated = await api.closeTrade(trade.id, {
          price: p,
          fee: f,
          notes: notes.trim() || undefined,
        });
        onSuccess(updated, mode);
        onToast('success', `Closed $${trade.symbol} @ ${formatPrice(p)}`);
        onClose();
      } else if (mode === 'PROMOTE') {
        if (promoteStatus === 'OPEN' && (p === null || p <= 0 || q === null || q <= 0)) {
          onToast('error', 'Real OPEN trades require initial Entry Price and Quantity (or pick PLANNED).');
          setSubmitting(false);
          return;
        }
        const realTrade = await api.promoteTrade(trade.id, {
          status: promoteStatus,
          planned_entry: p,
          stop_loss: parseNumberInput(stopLoss),
          target_price: parseNumberInput(targetPrice),
          thesis: thesis.trim() || null,
          initial_execution:
            promoteStatus === 'OPEN' && p !== null && q !== null && q > 0
              ? { quantity: q, price: p, fee: f, notes: notes.trim() || undefined }
              : null,
        });
        onSuccess(realTrade, mode);
        onToast('success', `Promoted Pseudo $${trade.symbol} -> Real Trade #${realTrade.id}`);
        onClose();
      }
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Action failed');
    } finally {
      setSubmitting(false);
    }
  };

  const titleConfig: Record<ExecutionModalMode, { title: string; icon: React.FC<{ className?: string }>; accent: string; btnCls: string; btnLabel: string }> = {
    SCALE_IN: {
      title: 'Scale In — Add Entry Fill',
      icon: PlusCircle,
      accent: 'text-emerald-400',
      btnCls: 'bg-zinc-100 hover:bg-white text-zinc-950',
      btnLabel: 'Confirm Scale In',
    },
    SCALE_OUT: {
      title: 'Scale Out — Partial Exit Fill',
      icon: MinusCircle,
      accent: 'text-amber-400',
      btnCls: 'bg-zinc-100 hover:bg-white text-zinc-950',
      btnLabel: 'Confirm Scale Out',
    },
    CLOSE: {
      title: 'Close Position',
      icon: CheckCircle2,
      accent: 'text-zinc-200',
      btnCls: 'bg-zinc-100 hover:bg-white text-zinc-950',
      btnLabel: 'Close Trade',
    },
    PROMOTE: {
      title: 'Promote Pseudo Trade to Real Live Trade',
      icon: ShieldCheck,
      accent: 'text-emerald-400',
      btnCls: 'bg-zinc-100 hover:bg-white text-zinc-950',
      btnLabel: 'Create Linked Real Trade',
    },
  };

  const cfg = titleConfig[mode];
  const HeaderIcon = cfg.icon;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md bg-[#111114] border border-zinc-700/90 rounded-2xl shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-zinc-800">
          <div className="flex items-center gap-2">
            <HeaderIcon className={`w-4 h-4 ${cfg.accent}`} />
            <h3 className="text-sm font-semibold text-zinc-100">{cfg.title}</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Context strip */}
        <div className="px-5 py-3 bg-[#09090b] border-b border-zinc-800/80 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2">
            <TradeKindBadge kind={trade.trade_kind} compact />
            <span className="font-num font-bold text-zinc-100">${trade.symbol}</span>
            <YahooChartLink symbol={trade.symbol} assetClass={trade.asset_class} size="xs" showLabel />
            <SideBadge side={trade.side} />
            {mode === 'PROMOTE' && (
              <>
                <ArrowRight className="w-3.5 h-3.5 text-zinc-500" />
                <TradeKindBadge kind="REAL" compact />
              </>
            )}
          </div>
          <div className="font-num text-zinc-400">
            {trade.metrics.is_sizeless ? (
              <span>Sizeless · Entry {formatPrice(trade.planned_entry)}</span>
            ) : (
              <span>
                Open: <strong className="text-zinc-200">{formatQty(trade.metrics.open_qty)}</strong> @{' '}
                <strong className="text-zinc-200">{formatPrice(trade.metrics.avg_entry_price)}</strong>
              </span>
            )}
          </div>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="p-5 space-y-3.5">
          {mode === 'PROMOTE' && (
            <div>
              <label className="block text-[11px] font-medium text-zinc-400 mb-1">Real Trade Status</label>
              <div className="grid grid-cols-2 gap-2">
                {(['OPEN', 'PLANNED'] as const).map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setPromoteStatus(s)}
                    className={`py-2 rounded-lg text-xs font-semibold border transition-colors ${
                      promoteStatus === s
                        ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/50'
                        : 'bg-[#09090b] text-zinc-400 border-zinc-700'
                    }`}
                  >
                    {s === 'OPEN' ? 'OPEN (With Live Fill)' : 'PLANNED (Watchlist)'}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            {mode !== 'CLOSE' && (mode !== 'PROMOTE' || promoteStatus === 'OPEN') && (
              <div>
                <label className="block text-[11px] font-medium text-zinc-400 mb-1">
                  Quantity *
                </label>
                <input
                  type="number"
                  step="any"
                  required
                  value={quantity}
                  onChange={(e) => setQuantity(e.target.value)}
                  placeholder="0"
                  className="input-desk w-full font-num"
                  autoFocus={mode === 'SCALE_IN'}
                />
              </div>
            )}

            <div className={mode === 'CLOSE' || (mode === 'PROMOTE' && promoteStatus === 'PLANNED') ? 'col-span-2' : ''}>
              <label className="block text-[11px] font-medium text-zinc-400 mb-1">
                {mode === 'CLOSE'
                  ? 'Exit Price *'
                  : mode === 'PROMOTE' && promoteStatus === 'PLANNED'
                    ? 'Planned Entry Price'
                    : 'Fill Price *'}
              </label>
              <input
                type="number"
                step="any"
                required={mode !== 'PROMOTE' || promoteStatus === 'OPEN'}
                value={price}
                onChange={(e) => setPrice(e.target.value)}
                placeholder="0.00"
                className="input-desk w-full font-num"
                autoFocus={mode === 'CLOSE'}
              />
            </div>
          </div>

          {/* Quick percentage scale-out buttons */}
          {mode === 'SCALE_OUT' && trade.metrics.open_qty > 0 && (
            <div className="flex items-center gap-1.5">
              <span className="text-[11px] text-zinc-500 mr-1">Quick size:</span>
              {[0.25, 0.5, 0.75, 1].map((pct) => (
                <button
                  key={pct}
                  type="button"
                  onClick={() =>
                    setQuantity(String(Number((trade.metrics.open_qty * pct).toFixed(6))))
                  }
                  className="px-2 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-[11px] font-num text-zinc-300 border border-zinc-700 transition-colors"
                >
                  {Math.round(pct * 100)}%
                </button>
              ))}
            </div>
          )}

          {mode === 'PROMOTE' && (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-medium text-rose-400/90 mb-1">Stop Loss</label>
                <input
                  type="number"
                  step="any"
                  value={stopLoss}
                  onChange={(e) => setStopLoss(e.target.value)}
                  className="input-desk w-full font-num"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-emerald-400/90 mb-1">Target Price</label>
                <input
                  type="number"
                  step="any"
                  value={targetPrice}
                  onChange={(e) => setTargetPrice(e.target.value)}
                  className="input-desk w-full font-num"
                />
              </div>
            </div>
          )}

          {(mode !== 'PROMOTE' || promoteStatus === 'OPEN') && (
            <div>
              <label className="block text-[11px] font-medium text-zinc-400 mb-1">Fee / Commission ($)</label>
              <input
                type="number"
                step="any"
                value={fee}
                onChange={(e) => setFee(e.target.value)}
                placeholder="0.00"
                className="input-desk w-full font-num"
              />
            </div>
          )}

          {mode === 'PROMOTE' ? (
            <div>
              <label className="block text-[11px] font-medium text-zinc-400 mb-1">Live Thesis</label>
              <textarea
                rows={2}
                value={thesis}
                onChange={(e) => setThesis(e.target.value)}
                className="input-desk w-full text-xs"
              />
            </div>
          ) : (
            <div>
              <label className="block text-[11px] font-medium text-zinc-400 mb-1">Execution Note (optional)</label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder={
                  mode === 'SCALE_IN'
                    ? 'e.g. Adding on higher low pullback'
                    : mode === 'SCALE_OUT'
                      ? 'e.g. Trimmed 1/2 at 2R target'
                      : 'e.g. Stopped out / hit target'
                }
                className="input-desk w-full"
              />
            </div>
          )}

          {preview && (
            <div className="px-3 py-2 rounded-lg bg-[#09090b] border border-zinc-800 flex items-center justify-between text-xs">
              <span className="text-zinc-400">{preview.label}</span>
              <span
                className={`font-num font-semibold ${
                  preview.num !== undefined ? pnlTextColor(preview.num) : 'text-zinc-100'
                }`}
              >
                {preview.value}
              </span>
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 rounded-lg text-xs font-medium text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800 transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold transition-colors disabled:opacity-50 ${cfg.btnCls}`}
            >
              {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              {cfg.btnLabel}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
