export type MessageType = 'MARKET_NOTE' | 'TRADE_UPDATE' | 'SYSTEM_EVENT';
export type Sentiment = 'BULLISH' | 'BEARISH' | 'NEUTRAL' | null;
export type TradeKind = 'PSEUDO' | 'REAL';
export type AssetClass = 'STOCK' | 'ETF' | 'CRYPTO';
export type TradeSide = 'LONG' | 'SHORT';
export type TradeStatus = 'PLANNED' | 'OPEN' | 'CLOSED' | 'CANCELLED';
export type ExecutionAction = 'ENTRY' | 'EXIT';

export interface AttachmentOut {
  id: number;
  file_path: string;
  original_name: string;
  mime_type: string;
  created_at: string;
  message_id?: number | null;
  trade_id?: number | null;
}

export interface ExecutionOut {
  id: number;
  trade_id?: number;
  action: ExecutionAction;
  quantity: number;
  price: number;
  fee: number;
  executed_at: string;
  notes?: string | null;
}

export interface TradeMetrics {
  open_qty: number;
  total_entry_qty: number;
  total_exit_qty: number;
  avg_entry_price: number | null;
  avg_exit_price: number | null;
  total_fees: number;
  realized_pnl_gross: number;
  realized_pnl_net: number;
  live_price: number | null;
  live_price_source?: string | null;
  live_price_updated_at?: string | null;
  unrealized_pnl: number | null;
  total_pnl_net: number | null;
  return_pct: number | null;
  realized_r: number | null;
  unrealized_r?: number | null;
  total_r: number | null;
  planned_rr?: number | null;
  cost_basis_open?: number;
  market_value_open?: number | null;
  is_sizeless: boolean;
}

export interface TradeOut {
  id: number;
  trade_kind: TradeKind;
  asset_class: AssetClass;
  symbol: string;
  side: TradeSide;
  status: TradeStatus;
  planned_entry: number | null;
  stop_loss: number | null;
  target_price: number | null;
  pseudo_exit_price: number | null;
  thesis: string | null;
  tags: string[];
  origin_message_id: number | null;
  linked_trade_id: number | null;
  opened_at: string | null;
  closed_at: string | null;
  created_at: string;
  executions: ExecutionOut[];
  attachments: AttachmentOut[];
  metrics: TradeMetrics;
}

export interface TradeSummary {
  id: number;
  trade_kind: TradeKind;
  symbol: string;
  side: TradeSide;
  status: TradeStatus;
  asset_class: AssetClass;
}

export interface MessageOut {
  id: number;
  message_type: MessageType;
  trade_id: number | null;
  trade_kind?: TradeKind | null;
  trade_symbol?: string | null;
  trade_status?: TradeStatus | null;
  trade_summary?: TradeSummary | null;
  content: string;
  tickers: string[];
  tags: string[];
  sentiment: Sentiment;
  attachments: AttachmentOut[];
  created_at: string;
  updated_at: string;
}

export interface LinkedTradeSummary {
  id: number;
  trade_kind: TradeKind;
  asset_class: AssetClass;
  symbol: string;
  side: TradeSide;
  status: TradeStatus;
  planned_entry: number | null;
  stop_loss: number | null;
  target_price: number | null;
  pseudo_exit_price: number | null;
  opened_at: string | null;
  closed_at: string | null;
  metrics: TradeMetrics;
}

export interface TradeDetailOut extends TradeOut {
  messages: MessageOut[];
  origin_message: MessageOut | null;
  linked_trade: LinkedTradeSummary | null;
}

export interface PriceQuoteOut {
  symbol: string;
  asset_class: AssetClass;
  price: number;
  change_pct_24h?: number | null;
  source: string;
  updated_at: string;
}

export interface QuoteRefreshResponse {
  quotes: PriceQuoteOut[];
  errors: Record<string, string>;
}

export interface TickerSummary {
  symbol: string;
  note_count: number;
  pseudo_count: number;
  real_count: number;
  open_count: number;
  latest_activity_at: string | null;
  live_price: number | null;
  asset_class: AssetClass | null;
}

export interface TickerDetailOut {
  symbol: string;
  live_quote: PriceQuoteOut | null;
  messages: MessageOut[];
  pseudo_trades: TradeOut[];
  real_trades: TradeOut[];
}

export interface EquityCurvePoint {
  date?: string;
  closed_at?: string;
  trade_id: number;
  symbol: string;
  pnl: number;
  cumulative_pnl: number;
  return_pct?: number | null;
  r_multiple?: number | null;
}

export interface TickerStat {
  symbol: string;
  trades?: number;
  trade_count?: number;
  closed_count?: number;
  wins?: number;
  win_rate: number;
  net_pnl?: number;
  net_realized_pnl?: number;
  unrealized_pnl?: number;
  avg_return_pct?: number | null;
  avg_r: number | null;
}

export interface TagStat {
  tag: string;
  trades?: number;
  trade_count?: number;
  closed_count?: number;
  wins?: number;
  win_rate: number;
  net_pnl?: number;
  net_realized_pnl?: number;
  avg_return_pct?: number | null;
  avg_r: number | null;
}

export interface PortfolioStats {
  total_trades: number;
  open_trades: number;
  closed_trades: number;
  winning_trades: number;
  losing_trades: number;
  breakeven_trades: number;
  win_rate: number;
  net_realized_pnl: number;
  gross_realized_pnl: number;
  unrealized_pnl: number;
  total_fees: number;
  profit_factor: number | null;
  expectancy: number | null;
  avg_win: number | null;
  avg_loss: number | null;
  avg_r: number | null;
  avg_return_pct: number | null;
  equity_curve: EquityCurvePoint[];
  by_ticker: TickerStat[];
  by_tag: TagStat[];
}

export interface LinkedPair {
  symbol?: string;
  side?: TradeSide;
  pseudo_trade_id?: number;
  real_trade_id?: number;
  pseudo_trade?: TradeOut;
  real_trade?: TradeOut;
  pseudo_status?: TradeStatus;
  real_status?: TradeStatus;
  pseudo_entry?: number | null;
  real_entry?: number | null;
  pseudo_return_pct?: number | null;
  real_return_pct?: number | null;
  pseudo_r?: number | null;
  real_r?: number | null;
  pseudo_pnl?: number | null;
  real_pnl?: number | null;
  return_pct_diff?: number | null;
  r_diff?: number | null;
  pnl_diff?: number | null;
}

export interface AnalyticsResponse {
  real: PortfolioStats;
  pseudo: PortfolioStats;
  linked_pairs: LinkedPair[];
}

// Request payloads
export interface MessageCreatePayload {
  content: string;
  message_type?: MessageType;
  trade_id?: number | null;
  tickers?: string[];
  tags?: string[];
  sentiment?: Sentiment;
  attachment_ids?: number[];
}

export interface MessageUpdatePayload {
  content?: string;
  tickers?: string[];
  tags?: string[];
  sentiment?: Sentiment;
}

export interface InitialExecutionPayload {
  quantity: number;
  price: number;
  fee?: number;
  executed_at?: string;
  notes?: string;
}

export interface TradeCreatePayload {
  trade_kind: TradeKind;
  asset_class: AssetClass;
  symbol: string;
  side: TradeSide;
  status?: TradeStatus;
  planned_entry?: number | null;
  stop_loss?: number | null;
  target_price?: number | null;
  thesis?: string | null;
  tags?: string[];
  origin_message_id?: number | null;
  linked_trade_id?: number | null;
  initial_execution?: InitialExecutionPayload | null;
  attachment_ids?: number[];
}

export interface TradeUpdatePayload {
  asset_class?: AssetClass;
  symbol?: string;
  side?: TradeSide;
  status?: TradeStatus;
  planned_entry?: number | null;
  stop_loss?: number | null;
  target_price?: number | null;
  pseudo_exit_price?: number | null;
  thesis?: string | null;
  tags?: string[];
  linked_trade_id?: number | null;
}

export interface ExecutionCreatePayload {
  action: ExecutionAction;
  quantity: number;
  price: number;
  fee?: number;
  executed_at?: string;
  notes?: string;
}

export interface TradeClosePayload {
  price: number;
  fee?: number;
  notes?: string;
  executed_at?: string;
}

export interface TradePromotePayload {
  status?: TradeStatus;
  planned_entry?: number | null;
  stop_loss?: number | null;
  target_price?: number | null;
  thesis?: string | null;
  initial_execution?: InitialExecutionPayload | null;
}

export interface QuoteRefreshPayload {
  force?: boolean;
  items?: Array<{ symbol: string; asset_class: AssetClass }>;
}

export interface ManualQuotePayload {
  symbol: string;
  asset_class: AssetClass;
  price: number;
}

export interface PortfolioSettings {
  real_aum: number | null;
  pseudo_aum: number | null;
}

export interface PortfolioSettingsUpdatePayload {
  real_aum?: number | null;
  pseudo_aum?: number | null;
}
