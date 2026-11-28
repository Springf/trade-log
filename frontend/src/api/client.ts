import type {
  AnalyticsResponse,
  AssetClass,
  AttachmentOut,
  ExecutionCreatePayload,
  ManualQuotePayload,
  MessageCreatePayload,
  MessageOut,
  MessageType,
  MessageUpdatePayload,
  PortfolioSettings,
  PortfolioSettingsUpdatePayload,
  PriceQuoteOut,
  QuoteRefreshPayload,
  QuoteRefreshResponse,
  TickerDetailOut,
  TickerSummary,
  TradeClosePayload,
  TradeCreatePayload,
  TradeDetailOut,
  TradeKind,
  TradeOut,
  TradePromotePayload,
  TradeStatus,
  TradeUpdatePayload,
} from '../types/api';

class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

async function request<T>(url: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers);
  if (!(options.body instanceof FormData) && options.body !== undefined && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(url, {
    ...options,
    headers,
  });

  if (!res.ok) {
    let detail = `Request failed (${res.status})`;
    try {
      const data = await res.json();
      if (typeof data?.detail === 'string') {
        detail = data.detail;
      } else if (Array.isArray(data?.detail)) {
        detail = data.detail.map((d: { msg?: string }) => d.msg || JSON.stringify(d)).join('; ');
      }
    } catch {
      const text = await res.text().catch(() => '');
      if (text) detail = text;
    }
    throw new ApiError(detail, res.status);
  }

  if (res.status === 204) {
    return undefined as T;
  }

  const contentType = res.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    return (await res.json()) as T;
  }
  return undefined as T;
}

function buildQuery(params: Record<string, string | number | undefined | null>): string {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== '') {
      sp.set(k, String(v));
    }
  }
  const str = sp.toString();
  return str ? `?${str}` : '';
}

export const api = {
  // Messages
  getMessages(params: {
    message_type?: MessageType;
    trade_kind?: TradeKind;
    trade_id?: number;
    ticker?: string;
    tag?: string;
    q?: string;
  } = {}): Promise<MessageOut[]> {
    return request<MessageOut[]>(`/api/messages${buildQuery(params)}`);
  },

  createMessage(payload: MessageCreatePayload): Promise<MessageOut> {
    return request<MessageOut>('/api/messages', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  updateMessage(id: number, payload: MessageUpdatePayload): Promise<MessageOut> {
    return request<MessageOut>(`/api/messages/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },

  deleteMessage(id: number): Promise<void> {
    return request<void>(`/api/messages/${id}`, { method: 'DELETE' });
  },

  // Trades
  getTrades(params: {
    trade_kind?: TradeKind;
    status?: TradeStatus;
    asset_class?: AssetClass;
    symbol?: string;
    tag?: string;
    q?: string;
  } = {}): Promise<TradeOut[]> {
    return request<TradeOut[]>(`/api/trades${buildQuery(params)}`);
  },

  createTrade(payload: TradeCreatePayload): Promise<TradeOut> {
    return request<TradeOut>('/api/trades', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  getTradeDetail(id: number): Promise<TradeDetailOut> {
    return request<TradeDetailOut>(`/api/trades/${id}`);
  },

  updateTrade(id: number, payload: TradeUpdatePayload): Promise<TradeOut> {
    return request<TradeOut>(`/api/trades/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },

  deleteTrade(id: number): Promise<void> {
    return request<void>(`/api/trades/${id}`, { method: 'DELETE' });
  },

  addExecution(tradeId: number, payload: ExecutionCreatePayload): Promise<TradeOut> {
    return request<TradeOut>(`/api/trades/${tradeId}/executions`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  deleteExecution(tradeId: number, execId: number): Promise<TradeOut> {
    return request<TradeOut>(`/api/trades/${tradeId}/executions/${execId}`, {
      method: 'DELETE',
    });
  },

  closeTrade(tradeId: number, payload: TradeClosePayload): Promise<TradeOut> {
    return request<TradeOut>(`/api/trades/${tradeId}/close`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  promoteTrade(tradeId: number, payload: TradePromotePayload = {}): Promise<TradeOut> {
    return request<TradeOut>(`/api/trades/${tradeId}/promote`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  // Tickers
  getTickers(): Promise<TickerSummary[]> {
    return request<TickerSummary[]>('/api/tickers');
  },

  getTickerDetail(symbol: string): Promise<TickerDetailOut> {
    return request<TickerDetailOut>(`/api/tickers/${encodeURIComponent(symbol)}`);
  },

  // Attachments
  uploadAttachment(file: File, opts?: { message_id?: number; trade_id?: number }): Promise<AttachmentOut> {
    const fd = new FormData();
    fd.append('file', file);
    if (opts?.message_id !== undefined) fd.append('message_id', String(opts.message_id));
    if (opts?.trade_id !== undefined) fd.append('trade_id', String(opts.trade_id));
    return request<AttachmentOut>('/api/attachments', {
      method: 'POST',
      body: fd,
    });
  },

  deleteAttachment(id: number): Promise<void> {
    return request<void>(`/api/attachments/${id}`, { method: 'DELETE' });
  },

  // Quotes
  getQuotes(): Promise<PriceQuoteOut[]> {
    return request<PriceQuoteOut[]>('/api/quotes');
  },

  refreshQuotes(payload: QuoteRefreshPayload = {}): Promise<QuoteRefreshResponse> {
    return request<QuoteRefreshResponse>('/api/quotes/refresh', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  setManualQuote(payload: ManualQuotePayload): Promise<PriceQuoteOut> {
    return request<PriceQuoteOut>('/api/quotes/manual', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  // Analytics
  getAnalytics(): Promise<AnalyticsResponse> {
    return request<AnalyticsResponse>('/api/analytics');
  },

  // Settings (Total AUM per book)
  getSettings(): Promise<PortfolioSettings> {
    return request<PortfolioSettings>('/api/settings');
  },

  updateSettings(payload: PortfolioSettingsUpdatePayload): Promise<PortfolioSettings> {
    return request<PortfolioSettings>('/api/settings', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },

  // Export URLs
  exportUrls: {
    json: '/api/export/json',
    tradesCsv: '/api/export/csv?entity=trades',
    executionsCsv: '/api/export/csv?entity=executions',
    messagesCsv: '/api/export/csv?entity=messages',
  },
};
