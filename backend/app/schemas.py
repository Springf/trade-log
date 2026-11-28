"""Pydantic v2 request and response schemas for the Trade Log System."""

from __future__ import annotations

from datetime import datetime
from decimal import Decimal
from typing import Literal, Optional

from pydantic import BaseModel, ConfigDict, Field


TradeKind = Literal["PSEUDO", "REAL"]
AssetClass = Literal["STOCK", "ETF", "CRYPTO"]
TradeSide = Literal["LONG", "SHORT"]
TradeStatus = Literal["PLANNED", "OPEN", "CLOSED", "CANCELLED"]
MessageType = Literal["MARKET_NOTE", "TRADE_UPDATE", "SYSTEM_EVENT"]
SentimentType = Literal["BULLISH", "BEARISH", "NEUTRAL"]
ExecutionAction = Literal["ENTRY", "EXIT"]
QuoteSource = Literal["YAHOO", "COINBASE", "BINANCE", "MANUAL"]


# --- Attachments ---


class AttachmentOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    message_id: Optional[int] = None
    trade_id: Optional[int] = None
    file_path: str
    original_name: str
    mime_type: str
    created_at: datetime


# --- Messages ---


class MessageCreate(BaseModel):
    content: str = Field(..., min_length=1)
    message_type: Optional[MessageType] = None
    trade_id: Optional[int] = None
    tickers: Optional[list[str]] = None
    tags: Optional[list[str]] = None
    sentiment: Optional[SentimentType] = None
    attachment_ids: Optional[list[int]] = None


class MessageUpdate(BaseModel):
    content: Optional[str] = Field(default=None, min_length=1)
    tickers: Optional[list[str]] = None
    tags: Optional[list[str]] = None
    sentiment: Optional[SentimentType] = None


class MessageOut(BaseModel):
    id: int
    message_type: MessageType
    trade_id: Optional[int] = None
    trade_kind: Optional[TradeKind] = None
    trade_symbol: Optional[str] = None
    trade_status: Optional[TradeStatus] = None
    content: str
    tickers: list[str]
    tags: list[str]
    sentiment: Optional[SentimentType] = None
    attachments: list[AttachmentOut] = Field(default_factory=list)
    created_at: datetime
    updated_at: datetime


# --- Executions ---


class InitialExecutionIn(BaseModel):
    quantity: Decimal
    price: Decimal
    fee: Decimal = Decimal("0")
    executed_at: Optional[datetime] = None
    notes: Optional[str] = None


class ExecutionCreate(BaseModel):
    action: ExecutionAction
    quantity: Decimal
    price: Decimal
    fee: Decimal = Decimal("0")
    executed_at: Optional[datetime] = None
    notes: Optional[str] = None


class ExecutionOut(BaseModel):
    id: int
    trade_id: int
    action: ExecutionAction
    quantity: float
    price: float
    fee: float
    executed_at: datetime
    notes: Optional[str] = None
    created_at: datetime


# --- Trade Metrics & Trades ---


class TradeMetricsOut(BaseModel):
    is_sizeless: bool = False
    open_qty: float = 0.0
    total_entry_qty: float = 0.0
    total_exit_qty: float = 0.0
    avg_entry_price: Optional[float] = None
    avg_exit_price: Optional[float] = None
    live_price: Optional[float] = None
    realized_pnl_gross: float = 0.0
    realized_pnl_net: float = 0.0
    unrealized_pnl: Optional[float] = None
    total_pnl_net: Optional[float] = None
    total_fees: float = 0.0
    return_pct: Optional[float] = None
    realized_r: Optional[float] = None
    total_r: Optional[float] = None
    planned_rr: Optional[float] = None
    cost_basis_open: float = 0.0
    market_value_open: Optional[float] = None


class TradeCreate(BaseModel):
    trade_kind: TradeKind
    asset_class: AssetClass = "STOCK"
    symbol: str = Field(..., min_length=1)
    side: TradeSide = "LONG"
    status: Optional[TradeStatus] = None
    planned_entry: Optional[Decimal] = None
    stop_loss: Optional[Decimal] = None
    target_price: Optional[Decimal] = None
    pseudo_exit_price: Optional[Decimal] = None
    thesis: Optional[str] = ""
    tags: Optional[list[str]] = None
    origin_message_id: Optional[int] = None
    linked_trade_id: Optional[int] = None
    initial_execution: Optional[InitialExecutionIn] = None
    attachment_ids: Optional[list[int]] = None


class TradeUpdate(BaseModel):
    stop_loss: Optional[Decimal] = None
    target_price: Optional[Decimal] = None
    planned_entry: Optional[Decimal] = None
    pseudo_exit_price: Optional[Decimal] = None
    thesis: Optional[str] = None
    tags: Optional[list[str]] = None
    status: Optional[TradeStatus] = None
    linked_trade_id: Optional[int] = None
    asset_class: Optional[AssetClass] = None
    side: Optional[TradeSide] = None


class TradeCloseIn(BaseModel):
    price: Decimal
    fee: Decimal = Decimal("0")
    notes: Optional[str] = None
    executed_at: Optional[datetime] = None


class TradePromoteIn(BaseModel):
    status: Optional[TradeStatus] = None
    planned_entry: Optional[Decimal] = None
    stop_loss: Optional[Decimal] = None
    target_price: Optional[Decimal] = None
    thesis: Optional[str] = None
    initial_execution: Optional[InitialExecutionIn] = None


class TradeSummaryOut(BaseModel):
    """Shallow trade representation used for linked_trade to prevent infinite recursion."""

    id: int
    trade_kind: TradeKind
    asset_class: AssetClass
    symbol: str
    side: TradeSide
    status: TradeStatus
    planned_entry: Optional[float] = None
    stop_loss: Optional[float] = None
    target_price: Optional[float] = None
    pseudo_exit_price: Optional[float] = None
    opened_at: Optional[datetime] = None
    closed_at: Optional[datetime] = None
    metrics: TradeMetricsOut


class TradeOut(BaseModel):
    id: int
    trade_kind: TradeKind
    asset_class: AssetClass
    symbol: str
    side: TradeSide
    status: TradeStatus
    planned_entry: Optional[float] = None
    stop_loss: Optional[float] = None
    target_price: Optional[float] = None
    pseudo_exit_price: Optional[float] = None
    thesis: str
    tags: list[str]
    origin_message_id: Optional[int] = None
    linked_trade_id: Optional[int] = None
    opened_at: Optional[datetime] = None
    closed_at: Optional[datetime] = None
    created_at: datetime
    updated_at: datetime
    metrics: TradeMetricsOut
    executions: list[ExecutionOut] = Field(default_factory=list)
    attachments: list[AttachmentOut] = Field(default_factory=list)


class TradeDetailOut(TradeOut):
    messages: list[MessageOut] = Field(default_factory=list)
    origin_message: Optional[MessageOut] = None
    linked_trade: Optional[TradeSummaryOut] = None


# --- Quotes ---


class PriceQuoteOut(BaseModel):
    symbol: str
    asset_class: AssetClass
    price: float
    change_pct_24h: Optional[float] = None
    source: str
    updated_at: datetime


class QuoteRefreshItem(BaseModel):
    symbol: str
    asset_class: AssetClass = "STOCK"


class QuoteRefreshRequest(BaseModel):
    items: Optional[list[QuoteRefreshItem]] = None
    force: bool = False


class QuoteRefreshResponse(BaseModel):
    quotes: list[PriceQuoteOut] = Field(default_factory=list)
    errors: dict[str, str] = Field(default_factory=dict)


class ManualQuoteIn(BaseModel):
    symbol: str = Field(..., min_length=1)
    asset_class: AssetClass = "STOCK"
    price: Decimal


# --- Tickers ---


class TickerSummaryOut(BaseModel):
    symbol: str
    note_count: int
    pseudo_count: int
    real_count: int
    open_count: int
    latest_activity_at: datetime
    live_price: Optional[float] = None
    asset_class: Optional[AssetClass] = None


class TickerDetailOut(BaseModel):
    symbol: str
    live_quote: Optional[PriceQuoteOut] = None
    messages: list[MessageOut] = Field(default_factory=list)
    pseudo_trades: list[TradeOut] = Field(default_factory=list)
    real_trades: list[TradeOut] = Field(default_factory=list)


# --- Analytics ---


class EquityCurvePointOut(BaseModel):
    trade_id: int
    symbol: str
    closed_at: datetime
    pnl: float
    cumulative_pnl: float
    return_pct: Optional[float] = None
    r_multiple: Optional[float] = None


class TickerPerformanceOut(BaseModel):
    symbol: str
    trade_count: int
    closed_count: int
    win_rate: float
    net_realized_pnl: float
    unrealized_pnl: float
    avg_return_pct: Optional[float] = None
    avg_r: Optional[float] = None


class TagPerformanceOut(BaseModel):
    tag: str
    trade_count: int
    closed_count: int
    win_rate: float
    net_realized_pnl: float
    avg_return_pct: Optional[float] = None
    avg_r: Optional[float] = None


class PortfolioStatsOut(BaseModel):
    total_trades: int = 0
    open_trades: int = 0
    closed_trades: int = 0
    winning_trades: int = 0
    losing_trades: int = 0
    breakeven_trades: int = 0
    win_rate: float = 0.0
    net_realized_pnl: float = 0.0
    gross_realized_pnl: float = 0.0
    unrealized_pnl: float = 0.0
    total_fees: float = 0.0
    profit_factor: Optional[float] = None
    expectancy: float = 0.0
    avg_win: float = 0.0
    avg_loss: float = 0.0
    avg_r: Optional[float] = None
    avg_return_pct: Optional[float] = None
    equity_curve: list[EquityCurvePointOut] = Field(default_factory=list)
    by_ticker: list[TickerPerformanceOut] = Field(default_factory=list)
    by_tag: list[TagPerformanceOut] = Field(default_factory=list)


class LinkedPairOut(BaseModel):
    pseudo_trade: TradeOut
    real_trade: TradeOut
    return_pct_diff: Optional[float] = None
    r_diff: Optional[float] = None


class AnalyticsResponse(BaseModel):
    real: PortfolioStatsOut
    pseudo: PortfolioStatsOut
    linked_pairs: list[LinkedPairOut] = Field(default_factory=list)


# --- Portfolio Settings (AUM) ---


class PortfolioSettingsOut(BaseModel):
    real_aum: Optional[float] = None
    pseudo_aum: Optional[float] = None


class PortfolioSettingsUpdate(BaseModel):
    real_aum: Optional[Decimal] = None
    pseudo_aum: Optional[Decimal] = None
