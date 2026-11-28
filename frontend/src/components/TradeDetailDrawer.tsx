import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  CornerDownLeft,
  Edit3,
  Link2,
  Loader2,
  MessageSquare,
  MinusCircle,
  NotebookPen,
  Pencil,
  PlusCircle,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { api } from '../api/client';
import type {
  AttachmentOut,
  PortfolioSettings,
  TradeDetailOut,
  TradeOut,
  TradeStatus,
} from '../types/api';
import {
  calculateTradeRisk,
  formatCurrency,
  formatDateTime,
  formatPercent,
  formatPrice,
  formatQty,
  formatR,
  formatRelativeTime,
  getAttachmentUrl,
  parseNumberInput,
  PER_TRADE_RISK_LIMIT_PCT,
  pnlTextColor,
} from '../utils/format';
import {
  AssetBadge,
  RichTickerText,
  SideBadge,
  StatusBadge,
  TagPill,
  TickerPill,
  TradeKindBadge,
  YahooChartLink,
} from './Badges';
import type { ExecutionModalMode } from './ExecutionModal';
import { ImageUploader, uploadImageFiles } from './ImageUploader';

interface TradeDetailDrawerProps {
  tradeId: number | null;
  portfolioSettings: PortfolioSettings;
  refreshToken: number;
  onClose: () => void;
  onSelectTrade: (id: number) => void;
  onOpenTicker: (symbol: string) => void;
  onTradeAction: (trade: TradeOut, mode: ExecutionModalMode) => void;
  onTradeMutated: () => void;
  onPreviewImage: (att: AttachmentOut) => void;
  onToast: (type: 'success' | 'error' | 'info', message: string) => void;
}

export const TradeDetailDrawer: React.FC<TradeDetailDrawerProps> = ({
  tradeId,
  portfolioSettings,
  refreshToken,
  onClose,
  onSelectTrade,
  onOpenTicker,
  onTradeAction,
  onTradeMutated,
  onPreviewImage,
  onToast,
}) => {
  const [detail, setDetail] = useState<TradeDetailOut | null>(null);
  const [loading, setLoading] = useState(false);

  // Inline edit state for levels & thesis
  const [editing, setEditing] = useState(false);
  const [editPlanned, setEditPlanned] = useState('');
  const [editStop, setEditStop] = useState('');
  const [editTarget, setEditTarget] = useState('');
  const [editStatus, setEditStatus] = useState<TradeStatus>('OPEN');
  const [editThesis, setEditThesis] = useState('');
  const [editTags, setEditTags] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  // Manual quote override
  const [editingPrice, setEditingPrice] = useState(false);
  const [manualPrice, setManualPrice] = useState('');

  // Thread reply composer
  const [replyText, setReplyText] = useState('');
  const [replyAttachments, setReplyAttachments] = useState<AttachmentOut[]>([]);
  const [sendingReply, setSendingReply] = useState(false);
  const [pastingImage, setPastingImage] = useState(false);

  const loadDetail = useCallback(async () => {
    if (!tradeId) return;
    setLoading(true);
    try {
      const data = await api.getTradeDetail(tradeId);
      setDetail(data);
      setEditPlanned(data.planned_entry !== null ? String(data.planned_entry) : '');
      setEditStop(data.stop_loss !== null ? String(data.stop_loss) : '');
      setEditTarget(data.target_price !== null ? String(data.target_price) : '');
      setEditStatus(data.status);
      setEditThesis(data.thesis || '');
      setEditTags(data.tags.join(', '));
      setManualPrice(data.metrics.live_price !== null ? String(data.metrics.live_price) : '');
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Failed to load trade details');
    } finally {
      setLoading(false);
    }
  }, [tradeId, onToast]);

  useEffect(() => {
    if (!tradeId) {
      setDetail(null);
      return;
    }
    setEditing(false);
    setEditingPrice(false);
    void loadDetail();
  }, [tradeId, refreshToken, loadDetail]);

  useEffect(() => {
    if (!tradeId) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [tradeId, onClose]);

  if (!tradeId) return null;

  const handleSaveDetails = async () => {
    if (!detail) return;
    setSavingEdit(true);
    try {
      const parsedTags = editTags
        .split(/[,\s#]+/)
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean);
      await api.updateTrade(detail.id, {
        planned_entry: parseNumberInput(editPlanned),
        stop_loss: parseNumberInput(editStop),
        target_price: parseNumberInput(editTarget),
        status: editStatus,
        thesis: editThesis.trim() || null,
        tags: Array.from(new Set(parsedTags)),
      });
      setEditing(false);
      await loadDetail();
      onTradeMutated();
      onToast('success', 'Trade details updated');
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Failed to update trade');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleSaveManualPrice = async () => {
    if (!detail) return;
    const p = parseNumberInput(manualPrice);
    if (p === null || p <= 0) {
      onToast('error', 'Enter a valid price');
      return;
    }
    try {
      await api.setManualQuote({
        symbol: detail.symbol,
        asset_class: detail.asset_class,
        price: p,
      });
      setEditingPrice(false);
      await loadDetail();
      onTradeMutated();
      onToast('success', `Manual quote saved: ${formatPrice(p)}`);
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Failed to update quote');
    }
  };

  const handleDeleteExecution = async (execId: number) => {
    if (!detail) return;
    if (!window.confirm('Delete this execution fill? Metrics will recalculate.')) return;
    try {
      await api.deleteExecution(detail.id, execId);
      await loadDetail();
      onTradeMutated();
      onToast('info', 'Execution fill deleted');
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Failed to delete fill');
    }
  };

  const handleDeleteTrade = async () => {
    if (!detail) return;
    if (!window.confirm(`Permanently delete ${detail.trade_kind} trade $${detail.symbol} #${detail.id}?`)) {
      return;
    }
    try {
      await api.deleteTrade(detail.id);
      onTradeMutated();
      onClose();
      onToast('info', `Deleted trade $${detail.symbol} #${detail.id}`);
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Failed to delete trade');
    }
  };

  const handleReplyPaste = async (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    const imageFiles: File[] = [];
    for (let i = 0; i < items.length; i++) {
      if (items[i].type.startsWith('image/')) {
        const f = items[i].getAsFile();
        if (f) imageFiles.push(f);
      }
    }
    if (!imageFiles.length) return;
    e.preventDefault();
    setPastingImage(true);
    try {
      const uploaded = await uploadImageFiles(imageFiles);
      setReplyAttachments((prev) => [...prev, ...uploaded]);
      onToast('success', `Pasted ${uploaded.length} chart image${uploaded.length > 1 ? 's' : ''}`);
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Failed to upload pasted image');
    } finally {
      setPastingImage(false);
    }
  };

  const handleSendReply = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!detail || sendingReply) return;
    if (!replyText.trim() && replyAttachments.length === 0) return;

    setSendingReply(true);
    try {
      await api.createMessage({
        content: replyText.trim() || 'Chart update',
        message_type: 'TRADE_UPDATE',
        trade_id: detail.id,
        attachment_ids: replyAttachments.map((a) => a.id),
      });
      setReplyText('');
      setReplyAttachments([]);
      await loadDetail();
      onTradeMutated();
      onToast('success', 'Thread update added');
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Failed to post update');
    } finally {
      setSendingReply(false);
    }
  };

  const isPseudo = detail?.trade_kind === 'PSEUDO';
  const activeAum = detail
    ? detail.trade_kind === 'REAL'
      ? portfolioSettings.real_aum
      : portfolioSettings.pseudo_aum
    : null;
  const tradeRisk = detail ? calculateTradeRisk(detail, activeAum) : null;

  return (
    <div
      className="fixed inset-0 z-40 bg-black/65 backdrop-blur-[2px] flex justify-end"
      onClick={onClose}
    >
      <aside
        className={`w-full max-w-2xl h-full bg-[#0e0e11] border-l shadow-2xl flex flex-col overflow-hidden ${
          isPseudo ? 'border-amber-500/45' : 'border-zinc-800'
        }`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Drawer Header */}
        <div className="px-5 py-4 bg-[#111114] border-b border-zinc-800 flex items-center justify-between gap-3 shrink-0">
          {detail ? (
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <TradeKindBadge kind={detail.trade_kind} />
              <TickerPill
                symbol={detail.symbol}
                assetClass={detail.asset_class}
                size="md"
                onClick={(sym) => {
                  onClose();
                  onOpenTicker(sym);
                }}
              />
              <SideBadge side={detail.side} />
              <StatusBadge status={detail.status} />
              <AssetBadge assetClass={detail.asset_class} />
              <span className="text-[11px] font-num text-zinc-500">#{detail.id}</span>
            </div>
          ) : (
            <div className="text-sm text-zinc-400">Loading Trade #{tradeId}...</div>
          )}

          <div className="flex items-center gap-1.5 shrink-0">
            {detail && (
              <button
                type="button"
                onClick={() => void handleDeleteTrade()}
                className="p-1.5 rounded-lg text-zinc-400 hover:text-rose-400 hover:bg-zinc-800 transition-colors"
                title="Delete trade"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800 transition-colors"
              title="Close drawer (Esc)"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Scrollable Content */}
        {loading && !detail ? (
          <div className="flex-1 flex items-center justify-center text-zinc-400 text-sm gap-2">
            <Loader2 className="w-4 h-4 animate-spin" />
            Loading trade dossier...
          </div>
        ) : detail ? (
          <div className="flex-1 overflow-y-auto p-5 space-y-5">
            {/* Action Bar */}
            <div className="flex flex-wrap items-center gap-2">
              {(detail.status === 'OPEN' || detail.status === 'PLANNED') && (
                <button
                  type="button"
                  onClick={() => onTradeAction(detail, 'SCALE_IN')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/35 transition-colors"
                >
                  <PlusCircle className="w-3.5 h-3.5" />
                  Scale In
                </button>
              )}
              {detail.status === 'OPEN' && !detail.metrics.is_sizeless && detail.metrics.open_qty > 0 && (
                <button
                  type="button"
                  onClick={() => onTradeAction(detail, 'SCALE_OUT')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/35 transition-colors"
                >
                  <MinusCircle className="w-3.5 h-3.5" />
                  Scale Out
                </button>
              )}
              {detail.status === 'OPEN' && (
                <button
                  type="button"
                  onClick={() => onTradeAction(detail, 'CLOSE')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-zinc-800 hover:bg-zinc-700 text-zinc-100 border border-zinc-700 transition-colors"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Quick Close
                </button>
              )}
              {detail.trade_kind === 'PSEUDO' && (
                <button
                  type="button"
                  onClick={() => onTradeAction(detail, 'PROMOTE')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-zinc-100 hover:bg-white text-zinc-950 transition-colors"
                >
                  <ShieldCheck className="w-3.5 h-3.5" />
                  Promote to Real
                </button>
              )}

              <button
                type="button"
                onClick={() => setEditing((v) => !v)}
                className="ml-auto inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-zinc-800 hover:bg-zinc-700 text-zinc-200 border border-zinc-700 transition-colors"
              >
                <Edit3 className="w-3.5 h-3.5" />
                {editing ? 'Cancel Edit' : 'Edit Levels & Thesis'}
              </button>
            </div>

            {/* Key Metrics Grid */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <div className="p-3 rounded-xl bg-[#111114] border border-zinc-800">
                <div className="text-[10px] uppercase tracking-wider text-zinc-400">Avg Entry</div>
                <div className="mt-1 font-num text-sm font-bold text-zinc-100">
                  {formatPrice(detail.metrics.avg_entry_price ?? detail.planned_entry)}
                </div>
                <div className="text-[10px] font-num text-zinc-500 mt-0.5">
                  {detail.metrics.is_sizeless
                    ? 'Sizeless mode'
                    : `Open ${formatQty(detail.metrics.open_qty)} / ${formatQty(detail.metrics.total_entry_qty)}`}
                </div>
              </div>

              <div className="p-3 rounded-xl bg-[#111114] border border-zinc-800">
                <div className="text-[10px] uppercase tracking-wider text-zinc-400 flex items-center justify-between">
                  <span>Live Quote</span>
                  <button
                    type="button"
                    onClick={() => setEditingPrice((v) => !v)}
                    className="text-zinc-500 hover:text-zinc-200"
                    title="Manual price override"
                  >
                    <Pencil className="w-3 h-3" />
                  </button>
                </div>
                {editingPrice ? (
                  <div className="mt-1 flex items-center gap-1">
                    <input
                      type="number"
                      step="any"
                      value={manualPrice}
                      onChange={(e) => setManualPrice(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') void handleSaveManualPrice();
                      }}
                      className="w-full bg-[#09090b] border border-zinc-600 rounded px-1.5 py-0.5 text-xs font-num"
                      autoFocus
                    />
                    <button
                      type="button"
                      onClick={() => void handleSaveManualPrice()}
                      className="p-1 rounded bg-zinc-100 text-zinc-950"
                    >
                      <Check className="w-3 h-3" />
                    </button>
                  </div>
                ) : (
                  <>
                    <div className="mt-1 font-num text-sm font-bold text-zinc-100">
                      {formatPrice(detail.metrics.live_price)}
                    </div>
                    <div className="text-[10px] text-zinc-500 mt-0.5 uppercase">
                      {detail.metrics.live_price_source || 'No quote'}
                    </div>
                  </>
                )}
              </div>

              <div className="p-3 rounded-xl bg-[#111114] border border-zinc-800">
                <div className="text-[10px] uppercase tracking-wider text-zinc-400">
                  {detail.status === 'CLOSED' ? 'Net Realized' : 'Unrealized / Total'}
                </div>
                <div
                  className={`mt-1 font-num text-sm font-bold ${pnlTextColor(
                    detail.metrics.is_sizeless
                      ? detail.metrics.return_pct
                      : detail.status === 'CLOSED'
                        ? detail.metrics.realized_pnl_net
                        : detail.metrics.unrealized_pnl,
                  )}`}
                >
                  {detail.metrics.is_sizeless
                    ? formatPercent(detail.metrics.return_pct)
                    : formatCurrency(
                        detail.status === 'CLOSED'
                          ? detail.metrics.realized_pnl_net
                          : detail.metrics.unrealized_pnl,
                        true,
                      )}
                </div>
                <div className="text-[10px] font-num text-zinc-400 mt-0.5">
                  {!detail.metrics.is_sizeless && (
                    <>
                      Realized {formatCurrency(detail.metrics.realized_pnl_net, true)}
                    </>
                  )}
                </div>
              </div>

              <div className="p-3 rounded-xl bg-[#111114] border border-zinc-800">
                <div className="text-[10px] uppercase tracking-wider text-zinc-400">Return / R-Mult</div>
                <div
                  className={`mt-1 font-num text-sm font-bold ${pnlTextColor(
                    detail.metrics.return_pct,
                  )}`}
                >
                  {formatPercent(detail.metrics.return_pct)}
                </div>
                <div className={`text-[10px] font-num mt-0.5 ${pnlTextColor(detail.metrics.total_r)}`}>
                  {detail.metrics.total_r !== null
                    ? `Total ${formatR(detail.metrics.total_r)}`
                    : `Fees ${formatCurrency(detail.metrics.total_fees)}`}
                </div>
              </div>
            </div>

            {/* Per-Trade Position Risk Strip (Open Positions) */}
            {detail.status === 'OPEN' && tradeRisk && (
              <div
                className={`px-3.5 py-2.5 rounded-xl border flex flex-wrap items-center justify-between gap-2 text-xs ${
                  tradeRisk.exceedsLimit
                    ? 'bg-rose-500/15 border-rose-500/70 text-rose-100'
                    : tradeRisk.missingStop
                      ? 'bg-amber-500/10 border-amber-500/40 text-amber-200'
                      : 'bg-[#111114] border-zinc-800 text-zinc-300'
                }`}
              >
                <div className="flex items-center gap-2">
                  {(tradeRisk.exceedsLimit || tradeRisk.missingStop) && (
                    <AlertTriangle
                      className={`w-4 h-4 shrink-0 ${
                        tradeRisk.exceedsLimit ? 'text-rose-400' : 'text-amber-400'
                      }`}
                    />
                  )}
                  <span className="font-semibold">
                    Position Risk ({isPseudo ? 'Pseudo' : 'Real'} AUM):
                  </span>
                  {tradeRisk.missingStop ? (
                    <span>No stop loss set — risk is uncapped</span>
                  ) : tradeRisk.isProtected ? (
                    <span className="text-emerald-300 font-num font-semibold">
                      0.00% ($0.00 · Protected at/above breakeven)
                    </span>
                  ) : detail.metrics.is_sizeless ? (
                    <span className="font-num text-zinc-300">
                      Sizeless (Stop distance {tradeRisk.stopDistancePct?.toFixed(2) ?? '—'}%)
                    </span>
                  ) : (
                    <span className="font-num font-bold">
                      {tradeRisk.riskPct !== null ? `${tradeRisk.riskPct.toFixed(2)}% ` : ''}
                      ({formatCurrency(tradeRisk.riskUsd)})
                    </span>
                  )}
                </div>

                {tradeRisk.exceedsLimit && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider bg-rose-500 text-white">
                    Exceeds {PER_TRADE_RISK_LIMIT_PCT}% Limit
                  </span>
                )}
                {!tradeRisk.missingStop && !detail.metrics.is_sizeless && activeAum === null && (
                  <span className="text-[11px] text-zinc-400">
                    Set {isPseudo ? 'Pseudo' : 'Real'} AUM on Trades tab to check 2% limit
                  </span>
                )}
              </div>
            )}

            {/* Linked Origin Note & Linked Twin Trade */}
            {(detail.origin_message || detail.linked_trade) && (
              <div className="space-y-2">
                {detail.linked_trade && (
                  <div
                    role="button"
                    tabIndex={0}
                    onClick={() => onSelectTrade(detail.linked_trade!.id)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onSelectTrade(detail.linked_trade!.id);
                      }
                    }}
                    className="w-full cursor-pointer flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-zinc-900 hover:bg-zinc-800/80 border border-zinc-800 text-left transition-colors"
                  >
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <Link2 className="w-4 h-4 text-zinc-400 shrink-0" />
                      <span className="text-zinc-300">Linked Twin Trade:</span>
                      <TradeKindBadge kind={detail.linked_trade.trade_kind} compact />
                      <span className="font-num font-bold text-zinc-100">
                        ${detail.linked_trade.symbol} #{detail.linked_trade.id}
                      </span>
                      <YahooChartLink
                        symbol={detail.linked_trade.symbol}
                        assetClass={detail.linked_trade.asset_class}
                        size="xs"
                      />
                      <StatusBadge status={detail.linked_trade.status} />
                    </div>
                    <span className={`font-num text-xs font-semibold ${pnlTextColor(detail.linked_trade.metrics.return_pct)}`}>
                      {formatPercent(detail.linked_trade.metrics.return_pct)}
                    </span>
                  </div>
                )}

                {detail.origin_message && (
                  <div className="px-3.5 py-2.5 rounded-xl bg-zinc-900/80 border border-zinc-800">
                    <div className="flex items-center gap-1.5 text-[11px] font-semibold text-zinc-300 mb-1">
                      <NotebookPen className="w-3.5 h-3.5" />
                      Origin Market Note #{detail.origin_message.id} ·{' '}
                      <span className="font-normal text-zinc-400">
                        {formatDateTime(detail.origin_message.created_at)}
                      </span>
                    </div>
                    <p className="text-xs text-zinc-300 whitespace-pre-wrap leading-relaxed">
                      <RichTickerText
                        text={detail.origin_message.content}
                        onOpenTicker={(sym) => {
                          onClose();
                          onOpenTicker(sym);
                        }}
                      />
                    </p>
                  </div>
                )}
              </div>
            )}

            {/* Levels & Thesis (View or Inline Edit) */}
            <div className="p-4 rounded-xl bg-[#111114] border border-zinc-800 space-y-3">
              {editing ? (
                <div className="space-y-3">
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    <div>
                      <label className="block text-[11px] text-zinc-400 mb-1">Planned Entry</label>
                      <input
                        type="number"
                        step="any"
                        value={editPlanned}
                        onChange={(e) => setEditPlanned(e.target.value)}
                        className="input-desk w-full font-num text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-rose-400 mb-1">Stop Loss</label>
                      <input
                        type="number"
                        step="any"
                        value={editStop}
                        onChange={(e) => setEditStop(e.target.value)}
                        className="input-desk w-full font-num text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-emerald-400 mb-1">Target Price</label>
                      <input
                        type="number"
                        step="any"
                        value={editTarget}
                        onChange={(e) => setEditTarget(e.target.value)}
                        className="input-desk w-full font-num text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-zinc-400 mb-1">Status</label>
                      <select
                        value={editStatus}
                        onChange={(e) => setEditStatus(e.target.value as TradeStatus)}
                        className="input-desk w-full text-xs"
                      >
                        <option value="PLANNED">PLANNED</option>
                        <option value="OPEN">OPEN</option>
                        <option value="CLOSED">CLOSED</option>
                        <option value="CANCELLED">CANCELLED</option>
                      </select>
                    </div>
                  </div>
                  <div>
                    <label className="block text-[11px] text-zinc-400 mb-1">Thesis</label>
                    <textarea
                      rows={3}
                      value={editThesis}
                      onChange={(e) => setEditThesis(e.target.value)}
                      className="input-desk w-full text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-zinc-400 mb-1">Tags (comma separated)</label>
                    <input
                      type="text"
                      value={editTags}
                      onChange={(e) => setEditTags(e.target.value)}
                      placeholder="breakout, earnings, semis"
                      className="input-desk w-full text-xs"
                    />
                  </div>
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setEditing(false)}
                      className="px-3 py-1.5 rounded-lg text-xs text-zinc-400 hover:bg-zinc-800"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={savingEdit}
                      onClick={() => void handleSaveDetails()}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-zinc-100 hover:bg-white text-zinc-950"
                    >
                      {savingEdit && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                      Save Changes
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-3 gap-3 text-xs">
                    <div>
                      <span className="text-[10px] uppercase tracking-wider text-zinc-500 block">
                        Planned Entry
                      </span>
                      <span className="font-num font-semibold text-zinc-200">
                        {formatPrice(detail.planned_entry)}
                      </span>
                    </div>
                    <div>
                      <span className="text-[10px] uppercase tracking-wider text-rose-400/80 block">
                        Stop Loss
                      </span>
                      <span className="font-num font-semibold text-rose-300">
                        {formatPrice(detail.stop_loss)}
                      </span>
                    </div>
                    <div>
                      <span className="text-[10px] uppercase tracking-wider text-emerald-400/80 block">
                        Target Price
                      </span>
                      <span className="font-num font-semibold text-emerald-300">
                        {formatPrice(detail.target_price)}
                      </span>
                    </div>
                  </div>
                  {detail.thesis && (
                    <div className="pt-2 border-t border-zinc-800/80">
                      <div className="text-[10px] uppercase tracking-wider text-zinc-500 mb-1">
                        Thesis
                      </div>
                      <p className="text-xs text-zinc-200 whitespace-pre-wrap leading-relaxed">
                        {detail.thesis}
                      </p>
                    </div>
                  )}
                  {detail.tags.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {detail.tags.map((tg) => (
                        <TagPill key={tg} tag={tg} />
                      ))}
                    </div>
                  )}
                </>
              )}
            </div>

            {/* Execution Ladder */}
            <div className="rounded-xl bg-[#111114] border border-zinc-800 overflow-hidden">
              <div className="px-4 py-3 border-b border-zinc-800 flex items-center justify-between">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-zinc-300">
                  Execution Ladder ({detail.executions.length})
                </h4>
                <span className="text-[11px] font-num text-zinc-500">
                  Total Fees: {formatCurrency(detail.metrics.total_fees)}
                </span>
              </div>

              {detail.executions.length === 0 ? (
                <div className="p-4 text-xs text-zinc-500 text-center">
                  No fills logged yet. Use <strong className="text-zinc-300">+ Scale In</strong> to record an execution.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-zinc-800/80 bg-[#0d0d10] text-[10px] uppercase tracking-wider text-zinc-500">
                        <th className="py-2 px-3">Action</th>
                        <th className="py-2 px-3 text-right">Qty</th>
                        <th className="py-2 px-3 text-right">Price</th>
                        <th className="py-2 px-3 text-right">Fee</th>
                        <th className="py-2 px-3">Time &amp; Notes</th>
                        <th className="py-2 px-2"></th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-800/60">
                      {detail.executions.map((ex) => (
                        <tr key={ex.id} className="hover:bg-zinc-800/30">
                          <td className="py-2.5 px-3">
                            <span
                              className={`inline-flex px-1.5 py-0.5 rounded text-[10px] font-bold ${
                                ex.action === 'ENTRY'
                                  ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                                  : 'bg-amber-500/15 text-amber-300 border border-amber-500/30'
                              }`}
                            >
                              {ex.action}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 text-right font-num text-zinc-200">
                            {formatQty(ex.quantity)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-num font-medium text-zinc-100">
                            {formatPrice(ex.price)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-num text-zinc-400">
                            {formatCurrency(ex.fee)}
                          </td>
                          <td className="py-2.5 px-3">
                            <div className="text-[11px] font-num text-zinc-400">
                              {formatDateTime(ex.executed_at)}
                            </div>
                            {ex.notes && (
                              <div className="text-[11px] text-zinc-300 mt-0.5">{ex.notes}</div>
                            )}
                          </td>
                          <td className="py-2.5 px-2 text-right">
                            <button
                              type="button"
                              onClick={() => void handleDeleteExecution(ex.id)}
                              className="p-1 rounded text-zinc-500 hover:text-rose-400 hover:bg-zinc-800"
                              title="Delete fill"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Trade Charts Gallery */}
            {detail.attachments.length > 0 && (
              <div className="p-4 rounded-xl bg-[#111114] border border-zinc-800">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-zinc-300 mb-2.5">
                  Trade Charts ({detail.attachments.length})
                </h4>
                <div className="flex flex-wrap gap-2">
                  {detail.attachments.map((att) => (
                    <button
                      key={att.id}
                      type="button"
                      onClick={() => onPreviewImage(att)}
                      className="rounded-lg overflow-hidden border border-zinc-800 hover:border-zinc-600 transition-colors"
                    >
                      <img
                        src={getAttachmentUrl(att)}
                        alt={att.original_name}
                        className="h-24 max-w-[200px] object-cover"
                      />
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Trade Thread */}
            <div className="rounded-xl bg-[#111114] border border-zinc-800 overflow-hidden">
              <div className="px-4 py-3 border-b border-zinc-800 flex items-center gap-2">
                <MessageSquare className="w-3.5 h-3.5 text-zinc-400" />
                <h4 className="text-xs font-semibold uppercase tracking-wider text-zinc-300">
                  Trade Thread ({detail.messages.length})
                </h4>
              </div>

              <div className="divide-y divide-zinc-800/70">
                {detail.messages.length === 0 ? (
                  <div className="p-4 text-xs text-zinc-500 text-center">
                    No updates yet. Log your commentary, stop adjustments, or chart screenshots below.
                  </div>
                ) : (
                  detail.messages.map((m) => {
                    const isSys = m.message_type === 'SYSTEM_EVENT';
                    return (
                      <div key={m.id} className={`p-3.5 ${isSys ? 'bg-[#0d0d10]' : ''}`}>
                        <div className="flex items-center justify-between gap-2 mb-1">
                          <span
                            className={`text-[10px] font-semibold uppercase tracking-wider ${
                              isSys ? 'text-zinc-500' : 'text-zinc-300'
                            }`}
                          >
                            {isSys ? 'System Event' : 'Trade Update'}
                          </span>
                          <span
                            className="text-[10px] font-num text-zinc-500"
                            title={formatDateTime(m.created_at)}
                          >
                            {formatRelativeTime(m.created_at)}
                          </span>
                        </div>
                        <p
                          className={`whitespace-pre-wrap leading-relaxed ${
                            isSys ? 'text-xs font-num text-zinc-400' : 'text-xs text-zinc-200'
                          }`}
                        >
                          <RichTickerText
                            text={m.content}
                            onOpenTicker={(sym) => {
                              onClose();
                              onOpenTicker(sym);
                            }}
                          />
                        </p>
                        {m.attachments.length > 0 && (
                          <div className="flex flex-wrap gap-2 mt-2">
                            {m.attachments.map((att) => (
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
                      </div>
                    );
                  })
                )}
              </div>

              {/* Inline Thread Reply Composer */}
              <form
                onSubmit={(e) => void handleSendReply(e)}
                className="p-3.5 bg-[#09090b] border-t border-zinc-800 space-y-2.5"
              >
                <div className="relative">
                  <textarea
                    rows={2}
                    value={replyText}
                    onChange={(e) => setReplyText(e.target.value)}
                    onPaste={(e) => void handleReplyPaste(e)}
                    onKeyDown={(e) => {
                      if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                        e.preventDefault();
                        void handleSendReply();
                      }
                    }}
                    placeholder="Add a thread update, post-mortem note, or Ctrl+V a chart screenshot..."
                    className="input-desk w-full text-xs resize-y"
                  />
                  {pastingImage && (
                    <span className="absolute right-2.5 bottom-2.5 text-[11px] text-zinc-300 flex items-center gap-1">
                      <Loader2 className="w-3 h-3 animate-spin" />
                      Uploading...
                    </span>
                  )}
                </div>
                <div className="flex items-center justify-between gap-2">
                  <ImageUploader
                    compact
                    attachments={replyAttachments}
                    onAdd={(a) => setReplyAttachments((prev) => [...prev, a])}
                    onRemove={(id) => setReplyAttachments((prev) => prev.filter((x) => x.id !== id))}
                    onPreview={onPreviewImage}
                    onError={(msg) => onToast('error', msg)}
                  />
                  <button
                    type="submit"
                    disabled={sendingReply || (!replyText.trim() && replyAttachments.length === 0)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-zinc-100 hover:bg-white text-zinc-950 disabled:opacity-45 transition-colors"
                  >
                    {sendingReply ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <CornerDownLeft className="w-3.5 h-3.5" />
                    )}
                    Post Update
                  </button>
                </div>
              </form>
            </div>
          </div>
        ) : null}
      </aside>
    </div>
  );
};
