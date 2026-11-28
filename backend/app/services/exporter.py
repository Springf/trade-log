"""JSON and CSV data export services."""

from __future__ import annotations

import csv
import io
import json
from typing import Any

from sqlalchemy.orm import Session, joinedload

from app.models import Attachment, Execution, Message, PriceQuote, Trade, utcnow
from app.services.serializers import (
    get_quote_map,
    serialize_attachment,
    serialize_message,
    serialize_quote,
    serialize_trade,
)


def build_json_export(db: Session) -> str:
    quote_map = get_quote_map(db)
    trades = (
        db.query(Trade)
        .options(joinedload(Trade.executions), joinedload(Trade.attachments))
        .order_by(Trade.created_at.asc(), Trade.id.asc())
        .all()
    )
    messages = (
        db.query(Message)
        .options(joinedload(Message.attachments), joinedload(Message.trade))
        .order_by(Message.created_at.asc(), Message.id.asc())
        .all()
    )
    attachments = db.query(Attachment).order_by(Attachment.id.asc()).all()
    quotes = db.query(PriceQuote).order_by(PriceQuote.symbol.asc()).all()

    payload: dict[str, Any] = {
        "exported_at": utcnow().isoformat() + "Z",
        "trades": [
            serialize_trade(t, live_price=quote_map.get(t.symbol)).model_dump(mode="json")
            for t in trades
        ],
        "messages": [serialize_message(m).model_dump(mode="json") for m in messages],
        "attachments": [serialize_attachment(a).model_dump(mode="json") for a in attachments],
        "quotes": [serialize_quote(q).model_dump(mode="json") for q in quotes],
    }
    return json.dumps(payload, indent=2)


def build_csv_export(db: Session, entity: str) -> str:
    buf = io.StringIO()
    writer = csv.writer(buf)

    if entity == "trades":
        quote_map = get_quote_map(db)
        trades = (
            db.query(Trade)
            .options(joinedload(Trade.executions), joinedload(Trade.attachments))
            .order_by(Trade.created_at.asc(), Trade.id.asc())
            .all()
        )
        writer.writerow(
            [
                "id",
                "trade_kind",
                "asset_class",
                "symbol",
                "side",
                "status",
                "is_sizeless",
                "open_qty",
                "total_entry_qty",
                "total_exit_qty",
                "planned_entry",
                "avg_entry_price",
                "avg_exit_price",
                "stop_loss",
                "target_price",
                "realized_pnl_gross",
                "realized_pnl_net",
                "unrealized_pnl",
                "total_pnl_net",
                "total_fees",
                "return_pct",
                "realized_r",
                "total_r",
                "tags",
                "thesis",
                "origin_message_id",
                "linked_trade_id",
                "opened_at",
                "closed_at",
                "created_at",
            ]
        )
        for t in trades:
            out = serialize_trade(t, live_price=quote_map.get(t.symbol))
            m = out.metrics
            writer.writerow(
                [
                    out.id,
                    out.trade_kind,
                    out.asset_class,
                    out.symbol,
                    out.side,
                    out.status,
                    m.is_sizeless,
                    m.open_qty,
                    m.total_entry_qty,
                    m.total_exit_qty,
                    out.planned_entry,
                    m.avg_entry_price,
                    m.avg_exit_price,
                    out.stop_loss,
                    out.target_price,
                    m.realized_pnl_gross,
                    m.realized_pnl_net,
                    m.unrealized_pnl,
                    m.total_pnl_net,
                    m.total_fees,
                    m.return_pct,
                    m.realized_r,
                    m.total_r,
                    ",".join(out.tags),
                    out.thesis,
                    out.origin_message_id,
                    out.linked_trade_id,
                    out.opened_at.isoformat() if out.opened_at else "",
                    out.closed_at.isoformat() if out.closed_at else "",
                    out.created_at.isoformat(),
                ]
            )
    elif entity == "executions":
        executions = (
            db.query(Execution)
            .options(joinedload(Execution.trade))
            .order_by(Execution.executed_at.asc(), Execution.id.asc())
            .all()
        )
        writer.writerow(
            [
                "id",
                "trade_id",
                "trade_kind",
                "symbol",
                "side",
                "action",
                "quantity",
                "price",
                "fee",
                "executed_at",
                "notes",
            ]
        )
        for ex in executions:
            t = ex.trade
            writer.writerow(
                [
                    ex.id,
                    ex.trade_id,
                    t.trade_kind if t else "",
                    t.symbol if t else "",
                    t.side if t else "",
                    ex.action,
                    str(ex.quantity),
                    str(ex.price),
                    str(ex.fee),
                    ex.executed_at.isoformat(),
                    ex.notes or "",
                ]
            )
    elif entity == "messages":
        messages = (
            db.query(Message)
            .options(joinedload(Message.trade))
            .order_by(Message.created_at.asc(), Message.id.asc())
            .all()
        )
        writer.writerow(
            [
                "id",
                "message_type",
                "trade_id",
                "trade_kind",
                "tickers",
                "tags",
                "sentiment",
                "content",
                "created_at",
                "updated_at",
            ]
        )
        for msg in messages:
            writer.writerow(
                [
                    msg.id,
                    msg.message_type,
                    msg.trade_id or "",
                    msg.trade.trade_kind if msg.trade else "",
                    ",".join(msg.tickers),
                    ",".join(msg.tags),
                    msg.sentiment or "",
                    msg.content,
                    msg.created_at.isoformat(),
                    msg.updated_at.isoformat(),
                ]
            )
    else:
        raise ValueError(f"Unsupported export entity: {entity}")

    return buf.getvalue()
