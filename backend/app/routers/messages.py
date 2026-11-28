"""Messages / Stream Feed router."""

from __future__ import annotations

from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from sqlalchemy.orm import Session, joinedload

from app.database import get_db
from app.models import Attachment, Message, Trade, utcnow
from app.schemas import MessageCreate, MessageOut, MessageType, MessageUpdate, TradeKind
from app.services.parser import (
    extract_tags,
    extract_tickers,
    merge_unique,
    normalize_symbol,
    normalize_tag,
    normalize_tags,
    normalize_tickers,
)
from app.services.serializers import serialize_message

router = APIRouter(prefix="/messages", tags=["messages"])


@router.get("", response_model=list[MessageOut])
def list_messages(
    message_type: Optional[MessageType] = None,
    trade_kind: Optional[TradeKind] = None,
    trade_id: Optional[int] = None,
    ticker: Optional[str] = None,
    tag: Optional[str] = None,
    q: Optional[str] = None,
    limit: int = Query(default=100, ge=1, le=500),
    offset: int = Query(default=0, ge=0),
    db: Session = Depends(get_db),
) -> list[MessageOut]:
    query = db.query(Message).options(
        joinedload(Message.attachments),
        joinedload(Message.trade),
    )

    if message_type is not None:
        query = query.filter(Message.message_type == message_type)
    if trade_id is not None:
        query = query.filter(Message.trade_id == trade_id)
    if trade_kind is not None:
        query = query.join(Trade, Message.trade_id == Trade.id).filter(
            Trade.trade_kind == trade_kind
        )

    if trade_id is not None:
        query = query.order_by(Message.created_at.asc(), Message.id.asc())
    else:
        query = query.order_by(Message.created_at.desc(), Message.id.desc())

    rows = query.all()

    norm_ticker = normalize_symbol(ticker) if ticker else None
    norm_tag = normalize_tag(tag) if tag else None
    norm_q = q.strip().lower() if q else None

    filtered: list[Message] = []
    for msg in rows:
        if norm_ticker and norm_ticker not in msg.tickers:
            continue
        if norm_tag and norm_tag not in msg.tags:
            continue
        if norm_q:
            haystack = " ".join(
                [msg.content or "", " ".join(msg.tickers), " ".join(msg.tags)]
            ).lower()
            if norm_q not in haystack:
                continue
        filtered.append(msg)

    sliced = filtered[offset : offset + limit]
    return [serialize_message(m) for m in sliced]


@router.post("", response_model=MessageOut, status_code=status.HTTP_201_CREATED)
def create_message(
    payload: MessageCreate,
    db: Session = Depends(get_db),
) -> MessageOut:
    trade: Optional[Trade] = None
    if payload.trade_id is not None:
        trade = db.get(Trade, payload.trade_id)
        if trade is None:
            raise HTTPException(status_code=404, detail="Referenced trade not found")

    extracted_tickers = extract_tickers(payload.content)
    explicit_tickers = normalize_tickers(payload.tickers)
    tickers = merge_unique(extracted_tickers, explicit_tickers)
    if trade is not None and trade.symbol not in tickers:
        tickers = merge_unique(tickers, [trade.symbol])

    extracted_tags = extract_tags(payload.content)
    explicit_tags = normalize_tags(payload.tags)
    tags = merge_unique(extracted_tags, explicit_tags)

    if payload.message_type is not None:
        msg_type = payload.message_type
    elif trade is not None:
        msg_type = "TRADE_UPDATE"
    else:
        msg_type = "MARKET_NOTE"

    now = utcnow()
    msg = Message(
        message_type=msg_type,
        trade_id=payload.trade_id,
        content=payload.content,
        sentiment=payload.sentiment,
        created_at=now,
        updated_at=now,
    )
    msg.tickers = tickers
    msg.tags = tags
    db.add(msg)
    db.flush()

    if payload.attachment_ids:
        attachments = (
            db.query(Attachment)
            .filter(Attachment.id.in_(payload.attachment_ids))
            .all()
        )
        for att in attachments:
            att.message_id = msg.id

    db.commit()
    db.refresh(msg)
    msg = (
        db.query(Message)
        .options(joinedload(Message.attachments), joinedload(Message.trade))
        .filter(Message.id == msg.id)
        .one()
    )
    return serialize_message(msg)


@router.patch("/{message_id}", response_model=MessageOut)
def update_message(
    message_id: int,
    payload: MessageUpdate,
    db: Session = Depends(get_db),
) -> MessageOut:
    msg = (
        db.query(Message)
        .options(joinedload(Message.attachments), joinedload(Message.trade))
        .filter(Message.id == message_id)
        .first()
    )
    if msg is None:
        raise HTTPException(status_code=404, detail="Message not found")

    fields_set = payload.model_fields_set
    content_changed = False

    if "content" in fields_set and payload.content is not None:
        msg.content = payload.content
        content_changed = True

    if "tickers" in fields_set:
        msg.tickers = normalize_tickers(payload.tickers)
    elif content_changed:
        re_tickers = extract_tickers(msg.content)
        if msg.trade is not None and msg.trade.symbol not in re_tickers:
            re_tickers = merge_unique(re_tickers, [msg.trade.symbol])
        msg.tickers = re_tickers

    if "tags" in fields_set:
        msg.tags = normalize_tags(payload.tags)
    elif content_changed:
        msg.tags = extract_tags(msg.content)

    if "sentiment" in fields_set:
        msg.sentiment = payload.sentiment

    msg.updated_at = utcnow()
    db.commit()
    db.refresh(msg)
    return serialize_message(msg)


@router.delete("/{message_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_message(
    message_id: int,
    db: Session = Depends(get_db),
) -> Response:
    msg = db.get(Message, message_id)
    if msg is None:
        raise HTTPException(status_code=404, detail="Message not found")

    # Detach any trades that spawned from this origin message
    db.query(Trade).filter(Trade.origin_message_id == message_id).update(
        {Trade.origin_message_id: None}
    )
    db.delete(msg)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
