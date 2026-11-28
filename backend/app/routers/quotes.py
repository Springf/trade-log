"""Live & manual market quotes router."""

from __future__ import annotations

from decimal import Decimal
from typing import Optional

from fastapi import APIRouter, Body, Depends, HTTPException
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import PriceQuote, Trade
from app.schemas import (
    ManualQuoteIn,
    PriceQuoteOut,
    QuoteRefreshRequest,
    QuoteRefreshResponse,
)
from app.services.parser import normalize_symbol
from app.services.quotes import refresh_quotes, upsert_manual_quote
from app.services.serializers import serialize_quote

router = APIRouter(prefix="/quotes", tags=["quotes"])


@router.get("", response_model=list[PriceQuoteOut])
def list_quotes(db: Session = Depends(get_db)) -> list[PriceQuoteOut]:
    rows = db.query(PriceQuote).order_by(PriceQuote.symbol.asc()).all()
    return [serialize_quote(q) for q in rows]


@router.post("/refresh", response_model=QuoteRefreshResponse)
async def refresh_live_quotes(
    payload: Optional[QuoteRefreshRequest] = Body(default=None),
    db: Session = Depends(get_db),
) -> QuoteRefreshResponse:
    req = payload or QuoteRefreshRequest()
    if req.items:
        targets = [(item.symbol, item.asset_class) for item in req.items]
    else:
        open_trades = db.query(Trade.symbol, Trade.asset_class).filter(Trade.status == "OPEN").all()
        targets = [(sym, ac) for sym, ac in open_trades]

    quotes, errors = await refresh_quotes(db, targets, force=req.force)
    return QuoteRefreshResponse(
        quotes=[serialize_quote(q) for q in quotes],
        errors=errors,
    )


@router.post("/manual", response_model=PriceQuoteOut)
def set_manual_quote(
    payload: ManualQuoteIn,
    db: Session = Depends(get_db),
) -> PriceQuoteOut:
    sym = normalize_symbol(payload.symbol)
    if not sym:
        raise HTTPException(status_code=400, detail="Symbol cannot be empty")
    if payload.price <= Decimal("0"):
        raise HTTPException(status_code=400, detail="Price must be > 0")

    row = upsert_manual_quote(db, sym, payload.asset_class, payload.price)
    return serialize_quote(row)
