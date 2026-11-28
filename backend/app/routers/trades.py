"""Trades (Pseudo & Real), Executions, Close, and Promote router."""

from __future__ import annotations

from decimal import Decimal
from typing import Optional

from fastapi import APIRouter, Body, Depends, HTTPException, Response, status as http_status
from sqlalchemy.orm import Session, joinedload

from app.database import get_db
from app.models import Attachment, Execution, Message, Trade, to_utc_naive, utcnow
from app.schemas import (
    AssetClass,
    ExecutionCreate,
    TradeCloseIn,
    TradeCreate,
    TradeDetailOut,
    TradeKind,
    TradeOut,
    TradePromoteIn,
    TradeStatus,
    TradeUpdate,
)
from app.services.parser import (
    extract_tags,
    merge_unique,
    normalize_symbol,
    normalize_tag,
    normalize_tags,
)
from app.services.pnl import (
    QTY_TOLERANCE,
    ZERO,
    calculate_trade_metrics,
    validate_execution_sequence,
)
from app.services.serializers import (
    get_quote_map,
    serialize_trade,
    serialize_trade_detail,
)

router = APIRouter(prefix="/trades", tags=["trades"])


def _fmt_qty(val: Decimal) -> str:
    s = format(val.normalize(), "f")
    return s if "." not in s else s.rstrip("0").rstrip(".")


def _fmt_price(val: Decimal) -> str:
    if val >= Decimal("1"):
        return f"{val:.2f}"
    s = format(val.normalize(), "f")
    return s


def _add_system_event(db: Session, trade: Trade, content: str) -> Message:
    now = utcnow()
    msg = Message(
        message_type="SYSTEM_EVENT",
        trade_id=trade.id,
        content=content,
        created_at=now,
        updated_at=now,
    )
    msg.tickers = [trade.symbol]
    msg.tags = []
    db.add(msg)
    return msg


def _load_trade(db: Session, trade_id: int) -> Trade:
    trade = (
        db.query(Trade)
        .options(
            joinedload(Trade.executions),
            joinedload(Trade.attachments),
        )
        .filter(Trade.id == trade_id)
        .first()
    )
    if trade is None:
        raise HTTPException(status_code=404, detail="Trade not found")
    return trade


def _recalculate_trade_status(trade: Trade, executions: list[Execution]) -> None:
    sorted_execs = sorted(executions, key=lambda e: (e.executed_at, e.id or 0))
    if not sorted_execs:
        if trade.trade_kind == "PSEUDO" and trade.planned_entry is not None:
            return
        trade.status = "PLANNED"
        trade.opened_at = None
        trade.closed_at = None
        return

    open_qty = ZERO
    total_exit_qty = ZERO
    first_entry_at = None
    last_exit_at = None

    for ex in sorted_execs:
        qty = Decimal(str(ex.quantity))
        if ex.action == "ENTRY":
            if first_entry_at is None:
                first_entry_at = ex.executed_at
            open_qty += qty
        elif ex.action == "EXIT":
            open_qty -= qty
            if abs(open_qty) <= QTY_TOLERANCE:
                open_qty = ZERO
            total_exit_qty += qty
            last_exit_at = ex.executed_at

    if first_entry_at is not None:
        trade.opened_at = first_entry_at

    if open_qty == ZERO and total_exit_qty > ZERO:
        trade.status = "CLOSED"
        trade.closed_at = last_exit_at or utcnow()
    elif open_qty > ZERO:
        trade.status = "OPEN"
        trade.closed_at = None


@router.get("", response_model=list[TradeOut])
def list_trades(
    trade_kind: Optional[TradeKind] = None,
    status: Optional[TradeStatus] = None,
    asset_class: Optional[AssetClass] = None,
    symbol: Optional[str] = None,
    tag: Optional[str] = None,
    q: Optional[str] = None,
    db: Session = Depends(get_db),
) -> list[TradeOut]:
    query = db.query(Trade).options(
        joinedload(Trade.executions),
        joinedload(Trade.attachments),
    )
    if trade_kind is not None:
        query = query.filter(Trade.trade_kind == trade_kind)
    if status is not None:
        query = query.filter(Trade.status == status)
    if asset_class is not None:
        query = query.filter(Trade.asset_class == asset_class)
    if symbol is not None:
        query = query.filter(Trade.symbol == normalize_symbol(symbol))

    trades = query.order_by(Trade.created_at.desc(), Trade.id.desc()).all()

    norm_tag = normalize_tag(tag) if tag else None
    norm_q = q.strip().lower() if q else None

    filtered: list[Trade] = []
    for t in trades:
        if norm_tag and norm_tag not in t.tags:
            continue
        if norm_q:
            haystack = " ".join([t.symbol, t.thesis or "", " ".join(t.tags)]).lower()
            if norm_q not in haystack:
                continue
        filtered.append(t)

    quote_map = get_quote_map(db, {t.symbol for t in filtered})
    return [serialize_trade(t, live_price=quote_map.get(t.symbol)) for t in filtered]


@router.post("", response_model=TradeOut, status_code=http_status.HTTP_201_CREATED)
def create_trade(
    payload: TradeCreate,
    db: Session = Depends(get_db),
) -> TradeOut:
    norm_symbol = normalize_symbol(payload.symbol)
    if not norm_symbol:
        raise HTTPException(status_code=400, detail="Symbol cannot be empty")

    if payload.origin_message_id is not None:
        if db.get(Message, payload.origin_message_id) is None:
            raise HTTPException(status_code=404, detail="Origin message not found")

    linked_other: Optional[Trade] = None
    if payload.linked_trade_id is not None:
        linked_other = db.get(Trade, payload.linked_trade_id)
        if linked_other is None:
            raise HTTPException(status_code=404, detail="Linked trade not found")

    if payload.initial_execution is not None:
        ie = payload.initial_execution
        if ie.quantity <= ZERO or ie.price <= ZERO or ie.fee < ZERO:
            raise HTTPException(
                status_code=400,
                detail="Execution quantity and price must be > 0, and fee must be >= 0",
            )

    thesis_tags = extract_tags(payload.thesis)
    explicit_tags = normalize_tags(payload.tags)
    tags = merge_unique(thesis_tags, explicit_tags)

    now = utcnow()
    if payload.initial_execution is not None:
        trade_status = "OPEN"
        opened_at = to_utc_naive(payload.initial_execution.executed_at) or now
        closed_at = None
    else:
        trade_status = payload.status or "PLANNED"
        opened_at = now if trade_status in ("OPEN", "CLOSED") else None
        closed_at = now if trade_status == "CLOSED" else None

    trade = Trade(
        trade_kind=payload.trade_kind,
        asset_class=payload.asset_class,
        symbol=norm_symbol,
        side=payload.side,
        status=trade_status,
        planned_entry=payload.planned_entry,
        stop_loss=payload.stop_loss,
        target_price=payload.target_price,
        pseudo_exit_price=payload.pseudo_exit_price,
        thesis=payload.thesis or "",
        origin_message_id=payload.origin_message_id,
        linked_trade_id=payload.linked_trade_id,
        opened_at=opened_at,
        closed_at=closed_at,
        created_at=now,
        updated_at=now,
    )
    trade.tags = tags
    db.add(trade)
    db.flush()

    if linked_other is not None and linked_other.linked_trade_id is None:
        linked_other.linked_trade_id = trade.id

    if payload.initial_execution is not None:
        ie = payload.initial_execution
        exec_time = to_utc_naive(ie.executed_at) or now
        ex = Execution(
            trade_id=trade.id,
            action="ENTRY",
            quantity=ie.quantity,
            price=ie.price,
            fee=ie.fee,
            executed_at=exec_time,
            notes=ie.notes,
            created_at=now,
        )
        db.add(ex)
        note_suffix = f" — {ie.notes}" if ie.notes else ""
        _add_system_event(
            db,
            trade,
            f"Opened {trade.side} position: +{_fmt_qty(ie.quantity)} {trade.symbol} @ ${_fmt_price(ie.price)}{note_suffix}",
        )

    if payload.attachment_ids:
        attachments = (
            db.query(Attachment)
            .filter(Attachment.id.in_(payload.attachment_ids))
            .all()
        )
        for att in attachments:
            att.trade_id = trade.id

    db.commit()
    loaded = _load_trade(db, trade.id)
    quote_map = get_quote_map(db, {loaded.symbol})
    return serialize_trade(loaded, live_price=quote_map.get(loaded.symbol))


@router.get("/{trade_id}", response_model=TradeDetailOut)
def get_trade_detail(
    trade_id: int,
    db: Session = Depends(get_db),
) -> TradeDetailOut:
    trade = (
        db.query(Trade)
        .options(
            joinedload(Trade.executions),
            joinedload(Trade.attachments),
            joinedload(Trade.messages).joinedload(Message.attachments),
            joinedload(Trade.origin_message).joinedload(Message.attachments),
            joinedload(Trade.linked_trade).joinedload(Trade.executions),
        )
        .filter(Trade.id == trade_id)
        .first()
    )
    if trade is None:
        raise HTTPException(status_code=404, detail="Trade not found")

    symbols = {trade.symbol}
    if trade.linked_trade is not None:
        symbols.add(trade.linked_trade.symbol)
    quote_map = get_quote_map(db, symbols)

    return serialize_trade_detail(
        trade,
        live_price=quote_map.get(trade.symbol),
        linked_live_price=(
            quote_map.get(trade.linked_trade.symbol) if trade.linked_trade else None
        ),
    )


@router.patch("/{trade_id}", response_model=TradeOut)
def update_trade(
    trade_id: int,
    payload: TradeUpdate,
    db: Session = Depends(get_db),
) -> TradeOut:
    trade = _load_trade(db, trade_id)
    fields_set = payload.model_fields_set

    if "stop_loss" in fields_set:
        trade.stop_loss = payload.stop_loss
    if "target_price" in fields_set:
        trade.target_price = payload.target_price
    if "planned_entry" in fields_set:
        trade.planned_entry = payload.planned_entry
    if "pseudo_exit_price" in fields_set:
        trade.pseudo_exit_price = payload.pseudo_exit_price
    if "asset_class" in fields_set and payload.asset_class is not None:
        trade.asset_class = payload.asset_class
    if "side" in fields_set and payload.side is not None:
        trade.side = payload.side

    if "thesis" in fields_set and payload.thesis is not None:
        trade.thesis = payload.thesis
        if "tags" not in fields_set:
            trade.tags = merge_unique(trade.tags, extract_tags(payload.thesis))

    if "tags" in fields_set:
        trade.tags = normalize_tags(payload.tags)

    if "status" in fields_set and payload.status is not None:
        trade.status = payload.status
        now = utcnow()
        if payload.status == "OPEN":
            if trade.opened_at is None:
                trade.opened_at = now
            trade.closed_at = None
        elif payload.status == "CLOSED":
            if trade.opened_at is None:
                trade.opened_at = now
            if trade.closed_at is None:
                trade.closed_at = now

    if "linked_trade_id" in fields_set:
        if payload.linked_trade_id == trade.id:
            raise HTTPException(status_code=400, detail="Cannot link a trade to itself")
        old_link_id = trade.linked_trade_id
        if old_link_id is not None and old_link_id != payload.linked_trade_id:
            old_other = db.get(Trade, old_link_id)
            if old_other and old_other.linked_trade_id == trade.id:
                old_other.linked_trade_id = None
        if payload.linked_trade_id is not None:
            new_other = db.get(Trade, payload.linked_trade_id)
            if new_other is None:
                raise HTTPException(status_code=404, detail="Linked trade not found")
            trade.linked_trade_id = new_other.id
            if new_other.linked_trade_id is None:
                new_other.linked_trade_id = trade.id
        else:
            trade.linked_trade_id = None

    trade.updated_at = utcnow()
    db.commit()
    loaded = _load_trade(db, trade.id)
    quote_map = get_quote_map(db, {loaded.symbol})
    return serialize_trade(loaded, live_price=quote_map.get(loaded.symbol))


@router.delete("/{trade_id}", status_code=http_status.HTTP_204_NO_CONTENT)
def delete_trade(
    trade_id: int,
    db: Session = Depends(get_db),
) -> Response:
    trade = db.get(Trade, trade_id)
    if trade is None:
        raise HTTPException(status_code=404, detail="Trade not found")

    db.query(Trade).filter(Trade.linked_trade_id == trade_id).update(
        {Trade.linked_trade_id: None}
    )
    db.delete(trade)
    db.commit()
    return Response(status_code=http_status.HTTP_204_NO_CONTENT)


@router.post("/{trade_id}/executions", response_model=TradeOut, status_code=http_status.HTTP_201_CREATED)
def add_execution(
    trade_id: int,
    payload: ExecutionCreate,
    db: Session = Depends(get_db),
) -> TradeOut:
    trade = _load_trade(db, trade_id)

    if payload.quantity <= ZERO or payload.price <= ZERO or payload.fee < ZERO:
        raise HTTPException(
            status_code=400,
            detail="Execution quantity and price must be > 0, and fee must be >= 0",
        )

    now = utcnow()
    exec_time = to_utc_naive(payload.executed_at) or now

    candidate = Execution(
        id=10**9,  # Temporary high ID for tie-breaking chronological order
        trade_id=trade.id,
        action=payload.action,
        quantity=payload.quantity,
        price=payload.price,
        fee=payload.fee,
        executed_at=exec_time,
        notes=payload.notes,
        created_at=now,
    )

    existing = list(trade.executions or [])
    ok, err_msg = validate_execution_sequence(existing + [candidate])
    if not ok:
        raise HTTPException(status_code=400, detail=err_msg)

    new_exec = Execution(
        trade_id=trade.id,
        action=payload.action,
        quantity=payload.quantity,
        price=payload.price,
        fee=payload.fee,
        executed_at=exec_time,
        notes=payload.notes,
        created_at=now,
    )
    db.add(new_exec)
    db.flush()

    updated_execs = existing + [new_exec]
    _recalculate_trade_status(trade, updated_execs)
    trade.updated_at = now

    note_suffix = f" — {payload.notes}" if payload.notes else ""
    if payload.action == "ENTRY":
        summary = f"Scaled IN: +{_fmt_qty(payload.quantity)} {trade.symbol} @ ${_fmt_price(payload.price)}{note_suffix}"
    else:
        summary = f"Scaled OUT: -{_fmt_qty(payload.quantity)} {trade.symbol} @ ${_fmt_price(payload.price)}{note_suffix}"
    _add_system_event(db, trade, summary)

    db.commit()
    loaded = _load_trade(db, trade.id)
    quote_map = get_quote_map(db, {loaded.symbol})
    return serialize_trade(loaded, live_price=quote_map.get(loaded.symbol))


@router.delete("/{trade_id}/executions/{exec_id}", response_model=TradeOut)
def delete_execution(
    trade_id: int,
    exec_id: int,
    db: Session = Depends(get_db),
) -> TradeOut:
    trade = _load_trade(db, trade_id)
    target = next((e for e in trade.executions if e.id == exec_id), None)
    if target is None:
        raise HTTPException(status_code=404, detail="Execution not found")

    remaining = [e for e in trade.executions if e.id != exec_id]
    ok, err_msg = validate_execution_sequence(remaining)
    if not ok:
        raise HTTPException(
            status_code=400,
            detail=f"Cannot delete execution: {err_msg}",
        )

    db.delete(target)
    db.flush()
    _recalculate_trade_status(trade, remaining)
    trade.updated_at = utcnow()
    db.commit()

    loaded = _load_trade(db, trade.id)
    quote_map = get_quote_map(db, {loaded.symbol})
    return serialize_trade(loaded, live_price=quote_map.get(loaded.symbol))


@router.post("/{trade_id}/close", response_model=TradeOut)
def close_trade(
    trade_id: int,
    payload: TradeCloseIn,
    db: Session = Depends(get_db),
) -> TradeOut:
    trade = _load_trade(db, trade_id)
    if payload.price <= ZERO or payload.fee < ZERO:
        raise HTTPException(status_code=400, detail="Close price must be > 0 and fee >= 0")

    now = utcnow()
    exec_time = to_utc_naive(payload.executed_at) or now
    metrics = calculate_trade_metrics(trade)

    note_suffix = f" — {payload.notes}" if payload.notes else ""
    if metrics.open_qty > ZERO:
        close_exec = Execution(
            trade_id=trade.id,
            action="EXIT",
            quantity=metrics.open_qty,
            price=payload.price,
            fee=payload.fee,
            executed_at=exec_time,
            notes=payload.notes,
            created_at=now,
        )
        db.add(close_exec)
        db.flush()
        _recalculate_trade_status(trade, list(trade.executions) + [close_exec])
        trade.status = "CLOSED"
        trade.closed_at = exec_time
        _add_system_event(
            db,
            trade,
            f"Closed position: -{_fmt_qty(metrics.open_qty)} {trade.symbol} @ ${_fmt_price(payload.price)}{note_suffix}",
        )
    elif trade.trade_kind == "PSEUDO":
        trade.pseudo_exit_price = payload.price
        trade.status = "CLOSED"
        if trade.opened_at is None:
            trade.opened_at = now
        trade.closed_at = exec_time
        _add_system_event(
            db,
            trade,
            f"Closed pseudo trade {trade.symbol} @ ${_fmt_price(payload.price)}{note_suffix}",
        )
    else:
        raise HTTPException(
            status_code=400,
            detail="Trade has no open quantity to close",
        )

    trade.updated_at = now
    db.commit()
    loaded = _load_trade(db, trade.id)
    quote_map = get_quote_map(db, {loaded.symbol})
    return serialize_trade(loaded, live_price=quote_map.get(loaded.symbol))


@router.post("/{trade_id}/promote", response_model=TradeOut, status_code=http_status.HTTP_201_CREATED)
def promote_pseudo_trade(
    trade_id: int,
    payload: Optional[TradePromoteIn] = Body(default=None),
    db: Session = Depends(get_db),
) -> TradeOut:
    pseudo = _load_trade(db, trade_id)
    if pseudo.trade_kind != "PSEUDO":
        raise HTTPException(status_code=400, detail="Only PSEUDO trades can be promoted to REAL")

    body = payload or TradePromoteIn()
    fields_set = body.model_fields_set

    if body.initial_execution is not None:
        ie = body.initial_execution
        if ie.quantity <= ZERO or ie.price <= ZERO or ie.fee < ZERO:
            raise HTTPException(
                status_code=400,
                detail="Execution quantity and price must be > 0, and fee must be >= 0",
            )

    now = utcnow()
    thesis = body.thesis if ("thesis" in fields_set and body.thesis is not None) else (pseudo.thesis or "")
    tags = merge_unique(pseudo.tags, extract_tags(thesis))

    if body.initial_execution is not None:
        new_status = "OPEN"
        opened_at = to_utc_naive(body.initial_execution.executed_at) or now
    else:
        new_status = body.status or "PLANNED"
        opened_at = now if new_status == "OPEN" else None

    new_trade = Trade(
        trade_kind="REAL",
        asset_class=pseudo.asset_class,
        symbol=pseudo.symbol,
        side=pseudo.side,
        status=new_status,
        planned_entry=body.planned_entry if "planned_entry" in fields_set else pseudo.planned_entry,
        stop_loss=body.stop_loss if "stop_loss" in fields_set else pseudo.stop_loss,
        target_price=body.target_price if "target_price" in fields_set else pseudo.target_price,
        thesis=thesis,
        origin_message_id=pseudo.origin_message_id,
        linked_trade_id=pseudo.id,
        opened_at=opened_at,
        closed_at=None,
        created_at=now,
        updated_at=now,
    )
    new_trade.tags = tags
    db.add(new_trade)
    db.flush()

    pseudo.linked_trade_id = new_trade.id
    pseudo.updated_at = now

    if body.initial_execution is not None:
        ie = body.initial_execution
        exec_time = to_utc_naive(ie.executed_at) or now
        db.add(
            Execution(
                trade_id=new_trade.id,
                action="ENTRY",
                quantity=ie.quantity,
                price=ie.price,
                fee=ie.fee,
                executed_at=exec_time,
                notes=ie.notes,
                created_at=now,
            )
        )

    _add_system_event(
        db,
        pseudo,
        f"Promoted to Real Trade #{new_trade.id} ({new_trade.symbol})",
    )
    _add_system_event(
        db,
        new_trade,
        f"Promoted from Pseudo Trade #{pseudo.id} ({pseudo.symbol})",
    )

    db.commit()
    loaded = _load_trade(db, new_trade.id)
    quote_map = get_quote_map(db, {loaded.symbol})
    return serialize_trade(loaded, live_price=quote_map.get(loaded.symbol))
