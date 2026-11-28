"""Live market quote fetching (Yahoo Finance, Coinbase, Binance) with SQLite caching."""

from __future__ import annotations

import asyncio
from decimal import Decimal, InvalidOperation
from typing import Optional

import httpx
from sqlalchemy.orm import Session

from app.models import PriceQuote, utcnow
from app.services.parser import normalize_symbol

QUOTE_TTL_SECONDS = 30
HTTP_TIMEOUT = 6.0
DEFAULT_HEADERS = {
    "User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) TradeLog/1.0"
}


def extract_crypto_base(symbol: str) -> str:
    s = normalize_symbol(symbol)
    for suffix in ("-USDT", "-USD", "/USDT", "/USD"):
        if s.endswith(suffix) and len(s) > len(suffix):
            return s[: -len(suffix)]
    if s.endswith("USDT") and len(s) > 4:
        return s[:-4]
    if s.endswith("USD") and len(s) > 3:
        return s[:-3]
    return s


async def _fetch_coinbase(client: httpx.AsyncClient, base: str) -> tuple[Decimal, Optional[Decimal], str]:
    url = f"https://api.coinbase.com/v2/prices/{base}-USD/spot"
    resp = await client.get(url)
    resp.raise_for_status()
    payload = resp.json()
    amount = payload["data"]["amount"]
    return Decimal(str(amount)), None, "COINBASE"


async def _fetch_binance(client: httpx.AsyncClient, base: str) -> tuple[Decimal, Optional[Decimal], str]:
    url = f"https://api.binance.com/api/v3/ticker/price?symbol={base}USDT"
    resp = await client.get(url)
    resp.raise_for_status()
    payload = resp.json()
    price = payload["price"]
    return Decimal(str(price)), None, "BINANCE"


async def _fetch_yahoo(client: httpx.AsyncClient, symbol: str) -> tuple[Decimal, Optional[Decimal], str]:
    url = f"https://query1.finance.yahoo.com/v8/finance/chart/{symbol}?interval=1d&range=2d"
    resp = await client.get(url)
    resp.raise_for_status()
    payload = resp.json()
    results = payload.get("chart", {}).get("result")
    if not results:
        raise ValueError(f"No chart result from Yahoo for {symbol}")
    meta = results[0].get("meta", {})
    raw_price = meta.get("regularMarketPrice")
    if raw_price is None:
        raise ValueError(f"Missing regularMarketPrice for {symbol}")
    price = Decimal(str(raw_price))
    prev_close = meta.get("chartPreviousClose") or meta.get("previousClose")
    change_pct: Optional[Decimal] = None
    if prev_close is not None:
        try:
            prev_dec = Decimal(str(prev_close))
            if prev_dec > Decimal("0"):
                change_pct = ((price - prev_dec) / prev_dec) * Decimal("100")
        except InvalidOperation:
            change_pct = None
    return price, change_pct, "YAHOO"


async def fetch_live_quote(
    client: httpx.AsyncClient,
    symbol: str,
    asset_class: str,
) -> tuple[Decimal, Optional[Decimal], str]:
    norm_symbol = normalize_symbol(symbol)
    if asset_class == "CRYPTO":
        base = extract_crypto_base(norm_symbol)
        try:
            return await _fetch_coinbase(client, base)
        except Exception as cb_err:
            try:
                return await _fetch_binance(client, base)
            except Exception as bn_err:
                raise RuntimeError(f"Coinbase failed ({cb_err}); Binance failed ({bn_err})")
    return await _fetch_yahoo(client, norm_symbol)


async def refresh_quotes(
    db: Session,
    items: list[tuple[str, str]],
    force: bool = False,
) -> tuple[list[PriceQuote], dict[str, str]]:
    """Refresh quotes for given (symbol, asset_class) pairs respecting 30s TTL."""
    # Deduplicate requested items preserving order
    unique_items: list[tuple[str, str]] = []
    seen: set[str] = set()
    for raw_sym, asset_class in items:
        sym = normalize_symbol(raw_sym)
        if sym and sym not in seen:
            seen.add(sym)
            unique_items.append((sym, asset_class))

    if not unique_items:
        return [], {}

    now = utcnow()
    existing_map: dict[str, PriceQuote] = {
        q.symbol: q
        for q in db.query(PriceQuote).filter(PriceQuote.symbol.in_([s for s, _ in unique_items])).all()
    }

    to_fetch: list[tuple[str, str]] = []
    results_by_symbol: dict[str, PriceQuote] = {}

    for sym, asset_class in unique_items:
        cached = existing_map.get(sym)
        if cached and not force:
            age_seconds = (now - cached.updated_at).total_seconds()
            if age_seconds < QUOTE_TTL_SECONDS:
                results_by_symbol[sym] = cached
                continue
        to_fetch.append((sym, asset_class))

    errors: dict[str, str] = {}

    if to_fetch:
        async with httpx.AsyncClient(timeout=HTTP_TIMEOUT, headers=DEFAULT_HEADERS) as client:
            tasks = [fetch_live_quote(client, sym, ac) for sym, ac in to_fetch]
            fetched = await asyncio.gather(*tasks, return_exceptions=True)

        fetch_time = utcnow()
        for (sym, asset_class), outcome in zip(to_fetch, fetched):
            if isinstance(outcome, Exception):
                errors[sym] = str(outcome)
                if sym in existing_map:
                    results_by_symbol[sym] = existing_map[sym]
                continue

            price, change_pct, source = outcome
            row = existing_map.get(sym)
            if row is None:
                row = PriceQuote(
                    symbol=sym,
                    asset_class=asset_class,
                    price=price,
                    change_pct_24h=change_pct,
                    source=source,
                    updated_at=fetch_time,
                )
                db.add(row)
            else:
                row.asset_class = asset_class
                row.price = price
                row.change_pct_24h = change_pct
                row.source = source
                row.updated_at = fetch_time
            results_by_symbol[sym] = row

        db.commit()
        for row in results_by_symbol.values():
            db.refresh(row)

    ordered_quotes = [results_by_symbol[sym] for sym, _ in unique_items if sym in results_by_symbol]
    return ordered_quotes, errors


def upsert_manual_quote(
    db: Session,
    symbol: str,
    asset_class: str,
    price: Decimal,
) -> PriceQuote:
    sym = normalize_symbol(symbol)
    now = utcnow()
    row = db.get(PriceQuote, sym)
    if row is None:
        row = PriceQuote(
            symbol=sym,
            asset_class=asset_class,
            price=price,
            change_pct_24h=None,
            source="MANUAL",
            updated_at=now,
        )
        db.add(row)
    else:
        row.asset_class = asset_class
        row.price = price
        row.change_pct_24h = None
        row.source = "MANUAL"
        row.updated_at = now
    db.commit()
    db.refresh(row)
    return row
