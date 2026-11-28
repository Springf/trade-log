import React, { useMemo, useState } from 'react';
import {
  Activity,
  Check,
  Edit3,
  ExternalLink,
  FlaskConical,
  Search,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { api } from '../api/client';
import type { AttachmentOut, MessageOut, TradeKind } from '../types/api';
import { formatDateTime, formatRelativeTime, getAttachmentUrl } from '../utils/format';
import {
  MarketNoteBadge,
  SentimentBadge,
  SideBadge,
  StatusBadge,
  TagPill,
  TickerPill,
  TradeKindBadge,
  YahooChartLink,
} from './Badges';

export type StreamFilterTab = 'ALL' | 'MARKET_NOTE' | 'PSEUDO' | 'REAL';

interface StreamFeedProps {
  messages: MessageOut[];
  loading: boolean;
  filterTab: StreamFilterTab;
  onFilterTabChange: (tab: StreamFilterTab) => void;
  searchQuery: string;
  onSearchQueryChange: (q: string) => void;
  activeTicker: string | null;
  onClearTicker: () => void;
  activeTag: string | null;
  onSelectTag: (tag: string | null) => void;
  onOpenTicker: (symbol: string) => void;
  onOpenTrade: (tradeId: number) => void;
  onSpawnTrade: (msg: MessageOut, kind: TradeKind) => void;
  onPreviewImage: (att: AttachmentOut) => void;
  onMessageUpdated: (msg: MessageOut) => void;
  onMessageDeleted: (id: number) => void;
  onToast: (type: 'success' | 'error' | 'info', message: string) => void;
}

function renderFormattedText(
  text: string,
  onOpenTicker: (symbol: string) => void,
  onSelectTag: (tag: string) => void,
) {
  const tokenRegex = /(\$[A-Za-z][A-Za-z0-9._-]{0,14}\b|#[A-Za-z][A-Za-z0-9_-]{0,31}\b)/g;
  const parts = text.split(tokenRegex);
  return parts.map((part, idx) => {
    if (part.startsWith('$') && part.length > 1) {
      const sym = part.slice(1).toUpperCase();
      return (
        <span key={idx} className="inline-flex items-center gap-0.5 align-baseline">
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
          <YahooChartLink symbol={sym} size="xs" />
        </span>
      );
    }
    if (part.startsWith('#') && part.length > 1) {
      const tag = part.slice(1).toLowerCase();
      return (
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
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

function getMessageTradeInfo(msg: MessageOut) {
  if (msg.trade_summary) {
    return {
      id: msg.trade_summary.id,
      trade_kind: msg.trade_summary.trade_kind,
      symbol: msg.trade_summary.symbol,
      side: msg.trade_summary.side,
      status: msg.trade_summary.status,
    };
  }
  if (msg.trade_id && msg.trade_kind && msg.trade_symbol) {
    return {
      id: msg.trade_id,
      trade_kind: msg.trade_kind,
      symbol: msg.trade_symbol,
      side: null as 'LONG' | 'SHORT' | null,
      status: msg.trade_status ?? null,
    };
  }
  return null;
}

export const StreamFeed: React.FC<StreamFeedProps> = ({
  messages,
  loading,
  filterTab,
  onFilterTabChange,
  searchQuery,
  onSearchQueryChange,
  activeTicker,
  onClearTicker,
  activeTag,
  onSelectTag,
  onOpenTicker,
  onOpenTrade,
  onSpawnTrade,
  onPreviewImage,
  onMessageUpdated,
  onMessageDeleted,
  onToast,
}) => {
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editContent, setEditContent] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  const counts = useMemo(() => {
    let notes = 0;
    let pseudo = 0;
    let real = 0;
    for (const m of messages) {
      const tInfo = getMessageTradeInfo(m);
      if (m.message_type === 'MARKET_NOTE' && !m.trade_id) notes++;
      else if (tInfo?.trade_kind === 'PSEUDO') pseudo++;
      else if (tInfo?.trade_kind === 'REAL') real++;
    }
    return { total: messages.length, notes, pseudo, real };
  }, [messages]);

  const startEdit = (msg: MessageOut) => {
    setEditingId(msg.id);
    setEditContent(msg.content);
  };

  const saveEdit = async (id: number) => {
    if (!editContent.trim()) return;
    setSavingEdit(true);
    try {
      const updated = await api.updateMessage(id, { content: editContent.trim() });
      onMessageUpdated(updated);
      setEditingId(null);
      onToast('success', 'Note updated');
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Failed to update note');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleDelete = async (id: number) => {
    if (!window.confirm('Delete this message from the stream?')) return;
    try {
      await api.deleteMessage(id);
      onMessageDeleted(id);
      onToast('info', 'Message deleted');
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Failed to delete message');
    }
  };

  const tabs: Array<{ key: StreamFilterTab; label: string; activeCls: string }> = [
    { key: 'ALL', label: 'All Stream', activeCls: 'bg-zinc-800 text-white border-zinc-700' },
    {
      key: 'MARKET_NOTE',
      label: 'Market Notes',
      activeCls: 'bg-zinc-800 text-zinc-100 border-zinc-700',
    },
    {
      key: 'PSEUDO',
      label: 'Pseudo Logs',
      activeCls: 'bg-amber-500/10 text-amber-200 border-dashed border-amber-500/50',
    },
    {
      key: 'REAL',
      label: 'Real Logs',
      activeCls: 'bg-emerald-500/10 text-emerald-200 border-emerald-500/35',
    },
  ];

  return (
    <div className="space-y-3">
      {/* Filter bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 bg-[#111114]/80 border border-zinc-800/80 rounded-xl p-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          {tabs.map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => onFilterTabChange(t.key)}
              className={`px-2.5 py-1 rounded-lg text-xs font-semibold border transition-colors ${
                filterTab === t.key
                  ? t.activeCls
                  : 'bg-transparent text-zinc-400 border-transparent hover:text-zinc-200 hover:bg-zinc-800/60'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="relative flex-1 sm:max-w-xs">
          <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-1/2 -tranzinc-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => onSearchQueryChange(e.target.value)}
            placeholder="Search notes, tickers, setups..."
            className="input-desk w-full pl-8 py-1.5 text-xs"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => onSearchQueryChange('')}
              className="absolute right-2.5 top-1/2 -tranzinc-y-1/2 text-zinc-500 hover:text-zinc-200"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Active filter chips */}
      {(activeTicker || activeTag) && (
        <div className="flex flex-wrap items-center gap-2 px-1 text-xs">
          <span className="text-zinc-400">Filtered by:</span>
          {activeTicker && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-zinc-800 text-zinc-100 border border-zinc-700 font-num">
              ${activeTicker}
              <YahooChartLink symbol={activeTicker} size="xs" />
              <button type="button" onClick={onClearTicker} className="hover:text-white">
                <X className="w-3 h-3" />
              </button>
            </span>
          )}
          {activeTag && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-zinc-800 text-zinc-200 border border-zinc-700">
              #{activeTag}
              <button type="button" onClick={() => onSelectTag(null)} className="hover:text-white">
                <X className="w-3 h-3" />
              </button>
            </span>
          )}
        </div>
      )}

      {/* Feed list */}
      {loading ? (
        <div className="space-y-3">
          {[1, 2, 3].map((n) => (
            <div
              key={n}
              className="h-28 rounded-xl bg-[#111114] border border-zinc-800/80 animate-pulse"
            />
          ))}
        </div>
      ) : messages.length === 0 ? (
        <div className="card-surface p-10 text-center">
          <p className="text-sm font-medium text-zinc-300">No stream entries match your filters.</p>
          <p className="text-xs text-zinc-500 mt-1">
            Use the Quick Composer above to log a market observation, open a Pseudo paper idea, or record a Real trade.
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {messages.map((msg) => {
            const isMarketNote = msg.message_type === 'MARKET_NOTE' && !msg.trade_id;
            const isSystem = msg.message_type === 'SYSTEM_EVENT';
            const tradeInfo = getMessageTradeInfo(msg);
            const tradeKind = tradeInfo?.trade_kind;

            const cardCls = isMarketNote
              ? 'card-note hover:border-zinc-700'
              : tradeKind === 'PSEUDO'
                ? 'card-pseudo hover:border-amber-400/65'
                : tradeKind === 'REAL'
                  ? 'card-real hover:border-zinc-700'
                  : 'card-surface hover:border-zinc-700';

            return (
              <article
                key={msg.id}
                className={`p-4 transition-colors ${cardCls} ${isSystem ? 'bg-[#0e0e11]' : ''}`}
              >
                {/* Header row */}
                <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                  <div className="flex flex-wrap items-center gap-2">
                    {isMarketNote ? (
                      <MarketNoteBadge />
                    ) : tradeInfo ? (
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => onOpenTrade(tradeInfo.id)}
                          className="inline-flex items-center gap-1.5 group"
                          title="Open Trade Detail Drawer"
                        >
                          <TradeKindBadge kind={tradeInfo.trade_kind} />
                          <span className="font-num text-xs font-bold text-zinc-100 group-hover:underline transition-colors">
                            ${tradeInfo.symbol}
                          </span>
                        </button>
                        <YahooChartLink symbol={tradeInfo.symbol} size="xs" />
                        {tradeInfo.side && <SideBadge side={tradeInfo.side} />}
                        {tradeInfo.status && <StatusBadge status={tradeInfo.status} />}
                        <button
                          type="button"
                          onClick={() => onOpenTrade(tradeInfo.id)}
                          className="text-zinc-500 hover:text-zinc-200 transition-colors"
                          title="Open Trade Detail Drawer"
                        >
                          <ExternalLink className="w-3 h-3" />
                        </button>
                      </div>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-zinc-800 text-zinc-300 border border-zinc-700">
                        <Activity className="w-3 h-3" />
                        LOG
                      </span>
                    )}

                    {isSystem && (
                      <span className="text-[10px] font-semibold uppercase tracking-wider px-1.5 py-0.5 rounded bg-zinc-800/90 text-zinc-400 border border-zinc-700/70">
                        SYSTEM
                      </span>
                    )}

                    <SentimentBadge sentiment={msg.sentiment} />
                  </div>

                  <div className="flex items-center gap-2">
                    <span
                      className="text-[11px] text-zinc-500 font-num"
                      title={formatDateTime(msg.created_at)}
                    >
                      {formatRelativeTime(msg.created_at)}
                    </span>
                    {!isSystem && (
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => startEdit(msg)}
                          className="p-1 rounded text-zinc-500 hover:text-zinc-200 hover:bg-zinc-800 transition-colors"
                          title="Edit note"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDelete(msg.id)}
                          className="p-1 rounded text-zinc-500 hover:text-rose-400 hover:bg-zinc-800 transition-colors"
                          title="Delete message"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                {/* Body */}
                {editingId === msg.id ? (
                  <div className="space-y-2 my-2">
                    <textarea
                      rows={3}
                      value={editContent}
                      onChange={(e) => setEditContent(e.target.value)}
                      className="input-desk w-full text-sm"
                      autoFocus
                    />
                    <div className="flex items-center gap-2 justify-end">
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        className="px-2.5 py-1 rounded-lg text-xs text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={savingEdit}
                        onClick={() => void saveEdit(msg.id)}
                        className="inline-flex items-center gap-1 px-3 py-1 rounded-lg text-xs font-semibold bg-zinc-100 hover:bg-white text-zinc-950"
                      >
                        <Check className="w-3.5 h-3.5" />
                        Save
                      </button>
                    </div>
                  </div>
                ) : (
                  <p
                    className={`text-sm whitespace-pre-wrap leading-relaxed ${
                      isSystem ? 'text-zinc-400 font-num text-xs' : 'text-zinc-200'
                    }`}
                  >
                    {renderFormattedText(msg.content, onOpenTicker, (tag) => onSelectTag(tag))}
                  </p>
                )}

                {/* Attachments */}
                {msg.attachments && msg.attachments.length > 0 && (
                  <div className="flex flex-wrap gap-2 mt-3">
                    {msg.attachments.map((att) => (
                      <button
                        key={att.id}
                        type="button"
                        onClick={() => onPreviewImage(att)}
                        className="group relative rounded-lg overflow-hidden border border-zinc-800 bg-[#09090b] hover:border-zinc-600 transition-colors"
                      >
                        <img
                          src={getAttachmentUrl(att)}
                          alt={att.original_name}
                          className="h-28 max-w-[240px] object-cover group-hover:scale-[1.02] transition-transform"
                        />
                      </button>
                    ))}
                  </div>
                )}

                {/* Footer: tickers, tags, and 1-click spawn trade buttons on Market Notes */}
                <div className="flex flex-wrap items-center justify-between gap-2 mt-3 pt-2.5 border-t border-zinc-800/70">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {msg.tickers.map((tk) => (
                      <TickerPill key={tk} symbol={tk} onClick={onOpenTicker} />
                    ))}
                    {msg.tags.map((tg) => (
                      <TagPill
                        key={tg}
                        tag={tg}
                        active={activeTag === tg}
                        onClick={(t) => onSelectTag(activeTag === t ? null : t)}
                      />
                    ))}
                    {msg.tickers.length === 0 && msg.tags.length === 0 && (
                      <span className="text-[11px] text-zinc-600">No tickers or tags</span>
                    )}
                  </div>

                  {isMarketNote && (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => onSpawnTrade(msg, 'PSEUDO')}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-amber-500/10 hover:bg-amber-500/20 text-amber-300 border border-dashed border-amber-500/50 transition-colors"
                      >
                        <FlaskConical className="w-3 h-3" />
                        Start Pseudo
                      </button>
                      <button
                        type="button"
                        onClick={() => onSpawnTrade(msg, 'REAL')}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-emerald-500/12 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/40 transition-colors"
                      >
                        <ShieldCheck className="w-3 h-3" />
                        Start Real
                      </button>
                    </div>
                  )}
                </div>
              </article>
            );
          })}
          <div className="text-center text-[11px] text-zinc-600 py-2 font-num">
            Showing {counts.total} entries ({counts.notes} notes · {counts.pseudo} pseudo · {counts.real} real)
          </div>
        </div>
      )}
    </div>
  );
};
