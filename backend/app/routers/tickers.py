"""Ticker Research Hub aggregation router."""

from __future__ import annotations

from datetime import datetime
from typing import Optional

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session, joinedload

from app.database import get_db
from app.models import Message, PriceQuote, Trade
from app.schemas import AssetClass, TickerDetailOut, TickerSummaryOut
from app.services.parser import normalize_symbol
from app.services.serializers import (
    serialize_message,
    serialize_quote,
    serialize_trade,
)

router = APIRouter(prefix="/tickers", tags=["tickers"])


@router.get("", response_model=list[TickerSummaryOut])
def list_tickers(db: Session = Depends(get_db)) -> list[TickerSummaryOut]:
    messages = db.query(Message).all()
    trades = db.query(Trade).order_by(Trade.created_at.desc(), Trade.id.desc()).all()
    quotes = {q.symbol: q for q in db.query(PriceQuote).all()}

    agg: dict[str, dict] = {}

    def _ensure(sym: str, ts: datetime) -> dict:
        entry = agg.get(sym)
        if entry is None:
            entry = {
                "symbol": sym,
                "note_count": 0,
                "pseudo_count": 0,
                "real_count": 0,
                "open_count": 0,
                "latest_activity_at": ts,
                "asset_class": None,
            }
            agg[sym] = entry
        elif ts > entry["latest_activity_at"]:
            entry["latest_activity_at"] = ts
        return entry

    for msg in messages:
        for sym in msg.tickers:
            entry = _ensure(sym, msg.created_at)
            if msg.message_type == "MARKET_NOTE":
                entry["note_count"] += 1

    for trade in trades:
        ts = trade.updated_at or trade.created_at
        entry = _ensure(trade.symbol, ts)
        if trade.trade_kind == "PSEUDO":
            entry["pseudo_count"] += 1
        elif trade.trade_kind == "REAL":
            entry["real_count"] += 1
        if trade.status == "OPEN":
            entry["open_count"] += 1
        if entry["asset_class"] is None:
            entry["asset_class"] = trade.asset_class

    results: list[TickerSummaryOut] = []
    for sym, data in agg.items():
        q = quotes.get(sym)
        asset_class: Optional[AssetClass] = data["asset_class"] or (
            q.asset_class if q else None  # type: ignore[assignment]
        )
        results.append(
            TickerSummaryOut(
                symbol=sym,
                note_count=data["note_count"],
                pseudo_count=data["pseudo_count"],
                real_count=data["real_count"],
                open_count=data["open_count"],
                latest_activity_at=data["latest_activity_at"],
                live_price=float(q.price) if q else None,
                asset_class=asset_class,
            )
        )

    results.sort(key=lambda item: item.latest_activity_at, reverse=True)
    return results


@router.get("/{symbol}", response_model=TickerDetailOut)
def get_ticker_detail(
    symbol: str,
    db: Session = Depends(get_db),
) -> TickerDetailOut:
    norm_sym = normalize_symbol(symbol)
    quote = db.get(PriceQuote, norm_sym)
    live_price = quote.price if quote else None

    trades = (
        db.query(Trade)
        .options(joinedload(Trade.executions), joinedload(Trade.attachments))
        .filter(Trade.symbol == norm_sym)
        .order_by(Trade.created_at.desc(), Trade.id.desc())
        .all()
    )
    trade_ids = {t.id for t in trades}

    all_messages = (
        db.query(Message)
        .options(joinedload(Message.attachments), joinedload(Message.trade))
        .order_by(Message.created_at.desc(), Message.id.desc())
        .all()
    )
    matching_messages = [
        m
        for m in all_messages
        if norm_sym in m.tickers or (m.trade_id is not None and m.trade_id in trade_ids)
    ]

    pseudo_trades = [
        serialize_trade(t, live_price=live_price)
        for t in trades
        if t.trade_kind == "PSEUDO"
    ]
    real_trades = [
        serialize_trade(t, live_price=live_price)
        for t in trades
        if t.trade_kind == "REAL"
    ]

    return TickerDetailOut(
        symbol=norm_sym,
        live_quote=serialize_quote(quote) if quote else None,
        messages=[serialize_message(m) for m in matching_messages],
        pseudo_trades=pseudo_trades,
        real_trades=real_trades,
    )
