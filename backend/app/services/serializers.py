"""Shared ORM-to-Pydantic serialization helpers."""

from __future__ import annotations

from decimal import Decimal
from typing import Optional

from sqlalchemy.orm import Session

from app.models import Attachment, Execution, Message, PriceQuote, Trade
from app.schemas import (
    AttachmentOut,
    ExecutionOut,
    MessageOut,
    PriceQuoteOut,
    TradeDetailOut,
    TradeOut,
    TradeSummaryOut,
)
from app.services.pnl import calculate_trade_metrics


def _opt_float(val: Optional[Decimal]) -> Optional[float]:
    return float(val) if val is not None else None


def serialize_attachment(att: Attachment) -> AttachmentOut:
    return AttachmentOut(
        id=att.id,
        message_id=att.message_id,
        trade_id=att.trade_id,
        file_path=att.file_path,
        original_name=att.original_name,
        mime_type=att.mime_type,
        created_at=att.created_at,
    )


def serialize_execution(ex: Execution) -> ExecutionOut:
    return ExecutionOut(
        id=ex.id,
        trade_id=ex.trade_id,
        action=ex.action,  # type: ignore[arg-type]
        quantity=float(ex.quantity),
        price=float(ex.price),
        fee=float(ex.fee or Decimal("0")),
        executed_at=ex.executed_at,
        notes=ex.notes,
        created_at=ex.created_at,
    )


def serialize_quote(q: PriceQuote) -> PriceQuoteOut:
    return PriceQuoteOut(
        symbol=q.symbol,
        asset_class=q.asset_class,  # type: ignore[arg-type]
        price=float(q.price),
        change_pct_24h=_opt_float(q.change_pct_24h),
        source=q.source,
        updated_at=q.updated_at,
    )


def serialize_message(msg: Message) -> MessageOut:
    trade = msg.trade
    return MessageOut(
        id=msg.id,
        message_type=msg.message_type,  # type: ignore[arg-type]
        trade_id=msg.trade_id,
        trade_kind=trade.trade_kind if trade else None,  # type: ignore[arg-type]
        trade_symbol=trade.symbol if trade else None,
        trade_status=trade.status if trade else None,  # type: ignore[arg-type]
        content=msg.content,
        tickers=msg.tickers,
        tags=msg.tags,
        sentiment=msg.sentiment,  # type: ignore[arg-type]
        attachments=[serialize_attachment(a) for a in (msg.attachments or [])],
        created_at=msg.created_at,
        updated_at=msg.updated_at,
    )


def get_quote_map(db: Session, symbols: Optional[set[str]] = None) -> dict[str, Decimal]:
    query = db.query(PriceQuote)
    if symbols is not None:
        if not symbols:
            return {}
        query = query.filter(PriceQuote.symbol.in_(symbols))
    return {row.symbol: row.price for row in query.all()}


def serialize_trade_summary(
    trade: Trade,
    live_price: Optional[Decimal] = None,
) -> TradeSummaryOut:
    metrics = calculate_trade_metrics(trade, live_price=live_price).to_schema()
    return TradeSummaryOut(
        id=trade.id,
        trade_kind=trade.trade_kind,  # type: ignore[arg-type]
        asset_class=trade.asset_class,  # type: ignore[arg-type]
        symbol=trade.symbol,
        side=trade.side,  # type: ignore[arg-type]
        status=trade.status,  # type: ignore[arg-type]
        planned_entry=_opt_float(trade.planned_entry),
        stop_loss=_opt_float(trade.stop_loss),
        target_price=_opt_float(trade.target_price),
        pseudo_exit_price=_opt_float(trade.pseudo_exit_price),
        opened_at=trade.opened_at,
        closed_at=trade.closed_at,
        metrics=metrics,
    )


def serialize_trade(
    trade: Trade,
    live_price: Optional[Decimal] = None,
) -> TradeOut:
    metrics = calculate_trade_metrics(trade, live_price=live_price).to_schema()
    sorted_execs = sorted(trade.executions or [], key=lambda e: (e.executed_at, e.id or 0))
    return TradeOut(
        id=trade.id,
        trade_kind=trade.trade_kind,  # type: ignore[arg-type]
        asset_class=trade.asset_class,  # type: ignore[arg-type]
        symbol=trade.symbol,
        side=trade.side,  # type: ignore[arg-type]
        status=trade.status,  # type: ignore[arg-type]
        planned_entry=_opt_float(trade.planned_entry),
        stop_loss=_opt_float(trade.stop_loss),
        target_price=_opt_float(trade.target_price),
        pseudo_exit_price=_opt_float(trade.pseudo_exit_price),
        thesis=trade.thesis or "",
        tags=trade.tags,
        origin_message_id=trade.origin_message_id,
        linked_trade_id=trade.linked_trade_id,
        opened_at=trade.opened_at,
        closed_at=trade.closed_at,
        created_at=trade.created_at,
        updated_at=trade.updated_at,
        metrics=metrics,
        executions=[serialize_execution(e) for e in sorted_execs],
        attachments=[serialize_attachment(a) for a in (trade.attachments or [])],
    )


def serialize_trade_detail(
    trade: Trade,
    live_price: Optional[Decimal] = None,
    linked_live_price: Optional[Decimal] = None,
) -> TradeDetailOut:
    base = serialize_trade(trade, live_price=live_price)
    sorted_msgs = sorted(trade.messages or [], key=lambda m: (m.created_at, m.id or 0))
    origin = serialize_message(trade.origin_message) if trade.origin_message else None
    linked = (
        serialize_trade_summary(trade.linked_trade, live_price=linked_live_price)
        if trade.linked_trade
        else None
    )
    return TradeDetailOut(
        **base.model_dump(),
        messages=[serialize_message(m) for m in sorted_msgs],
        origin_message=origin,
        linked_trade=linked,
    )
