"""Strictly separated Real vs. Pseudo portfolio analytics and twin comparison router."""

from __future__ import annotations

from collections import defaultdict
from decimal import Decimal
from typing import Optional

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session, joinedload

from app.database import get_db
from app.models import Trade
from app.schemas import (
    AnalyticsResponse,
    EquityCurvePointOut,
    LinkedPairOut,
    PortfolioStatsOut,
    TagPerformanceOut,
    TickerPerformanceOut,
)
from app.services.pnl import ZERO, TradeMetricsDecimal, calculate_trade_metrics
from app.services.serializers import get_quote_map, serialize_trade

router = APIRouter(prefix="/analytics", tags=["analytics"])


def _trade_outcome_sign(metrics: TradeMetricsDecimal) -> Optional[int]:
    """Return +1 (win), -1 (loss), 0 (breakeven), or None if indeterminable."""
    if metrics.is_sizeless:
        if metrics.return_pct is None:
            return None
        if metrics.return_pct > ZERO:
            return 1
        if metrics.return_pct < ZERO:
            return -1
        return 0
    if metrics.realized_pnl_net > ZERO:
        return 1
    if metrics.realized_pnl_net < ZERO:
        return -1
    return 0


def _avg_decimal(values: list[Decimal]) -> Optional[float]:
    if not values:
        return None
    return float(sum(values, ZERO) / Decimal(len(values)))


def _compute_portfolio_stats(
    trades_with_metrics: list[tuple[Trade, TradeMetricsDecimal]],
) -> PortfolioStatsOut:
    total_trades = len(trades_with_metrics)
    open_trades = sum(1 for t, _ in trades_with_metrics if t.status == "OPEN")
    closed_pairs = [(t, m) for t, m in trades_with_metrics if t.status == "CLOSED"]
    closed_trades = len(closed_pairs)

    winning = 0
    losing = 0
    breakeven = 0

    closed_win_pnls: list[Decimal] = []
    closed_loss_pnls: list[Decimal] = []
    closed_sized_pnls: list[Decimal] = []
    closed_r_values: list[Decimal] = []
    closed_return_pcts: list[Decimal] = []

    for _t, m in closed_pairs:
        sign = _trade_outcome_sign(m)
        if sign == 1:
            winning += 1
        elif sign == -1:
            losing += 1
        elif sign == 0:
            breakeven += 1

        if not m.is_sizeless:
            closed_sized_pnls.append(m.realized_pnl_net)
            if m.realized_pnl_net > ZERO:
                closed_win_pnls.append(m.realized_pnl_net)
            elif m.realized_pnl_net < ZERO:
                closed_loss_pnls.append(m.realized_pnl_net)

        if m.realized_r is not None:
            closed_r_values.append(m.realized_r)
        if m.return_pct is not None:
            closed_return_pcts.append(m.return_pct)

    win_rate = round((winning / closed_trades) * 100.0, 2) if closed_trades > 0 else 0.0

    net_realized_pnl = sum((m.realized_pnl_net for _, m in trades_with_metrics), ZERO)
    gross_realized_pnl = sum((m.realized_pnl_gross for _, m in trades_with_metrics), ZERO)
    unrealized_pnl = sum(
        (m.unrealized_pnl for t, m in trades_with_metrics if t.status == "OPEN" and m.unrealized_pnl is not None),
        ZERO,
    )
    total_fees = sum((m.total_fees for _, m in trades_with_metrics), ZERO)

    gross_profit = sum(closed_win_pnls, ZERO)
    gross_loss = abs(sum(closed_loss_pnls, ZERO))
    profit_factor: Optional[float] = (
        float(gross_profit / gross_loss) if gross_loss > ZERO else None
    )

    avg_win = float(sum(closed_win_pnls, ZERO) / Decimal(len(closed_win_pnls))) if closed_win_pnls else 0.0
    avg_loss = float(sum(closed_loss_pnls, ZERO) / Decimal(len(closed_loss_pnls))) if closed_loss_pnls else 0.0
    expectancy = (
        float(sum(closed_sized_pnls, ZERO) / Decimal(len(closed_sized_pnls)))
        if closed_sized_pnls
        else 0.0
    )

    # Chronological equity curve across closed trades
    sorted_closed = sorted(
        closed_pairs,
        key=lambda item: (item[0].closed_at or item[0].updated_at or item[0].created_at, item[0].id),
    )
    cumulative = ZERO
    equity_curve: list[EquityCurvePointOut] = []
    for t, m in sorted_closed:
        pnl_val = m.realized_pnl_net if not m.is_sizeless else ZERO
        cumulative += pnl_val
        equity_curve.append(
            EquityCurvePointOut(
                trade_id=t.id,
                symbol=t.symbol,
                closed_at=t.closed_at or t.updated_at or t.created_at,
                pnl=float(pnl_val),
                cumulative_pnl=float(cumulative),
                return_pct=float(m.return_pct) if m.return_pct is not None else None,
                r_multiple=float(m.realized_r) if m.realized_r is not None else None,
            )
        )

    # Breakdown by ticker
    ticker_groups: dict[str, list[tuple[Trade, TradeMetricsDecimal]]] = defaultdict(list)
    for pair in trades_with_metrics:
        ticker_groups[pair[0].symbol].append(pair)

    by_ticker: list[TickerPerformanceOut] = []
    for sym, group in ticker_groups.items():
        g_closed = [(t, m) for t, m in group if t.status == "CLOSED"]
        g_wins = sum(1 for _, m in g_closed if _trade_outcome_sign(m) == 1)
        g_win_rate = round((g_wins / len(g_closed)) * 100.0, 2) if g_closed else 0.0
        g_net = sum((m.realized_pnl_net for _, m in group), ZERO)
        g_unreal = sum(
            (m.unrealized_pnl for t, m in group if t.status == "OPEN" and m.unrealized_pnl is not None),
            ZERO,
        )
        g_returns = [m.return_pct for _, m in g_closed if m.return_pct is not None]
        g_rs = [m.realized_r for _, m in g_closed if m.realized_r is not None]
        by_ticker.append(
            TickerPerformanceOut(
                symbol=sym,
                trade_count=len(group),
                closed_count=len(g_closed),
                win_rate=g_win_rate,
                net_realized_pnl=float(g_net),
                unrealized_pnl=float(g_unreal),
                avg_return_pct=_avg_decimal(g_returns),
                avg_r=_avg_decimal(g_rs),
            )
        )
    by_ticker.sort(key=lambda x: (-x.net_realized_pnl, x.symbol))

    # Breakdown by tag
    tag_groups: dict[str, list[tuple[Trade, TradeMetricsDecimal]]] = defaultdict(list)
    for pair in trades_with_metrics:
        for tg in pair[0].tags:
            tag_groups[tg].append(pair)

    by_tag: list[TagPerformanceOut] = []
    for tg, group in tag_groups.items():
        g_closed = [(t, m) for t, m in group if t.status == "CLOSED"]
        g_wins = sum(1 for _, m in g_closed if _trade_outcome_sign(m) == 1)
        g_win_rate = round((g_wins / len(g_closed)) * 100.0, 2) if g_closed else 0.0
        g_net = sum((m.realized_pnl_net for _, m in group), ZERO)
        g_returns = [m.return_pct for _, m in g_closed if m.return_pct is not None]
        g_rs = [m.realized_r for _, m in g_closed if m.realized_r is not None]
        by_tag.append(
            TagPerformanceOut(
                tag=tg,
                trade_count=len(group),
                closed_count=len(g_closed),
                win_rate=g_win_rate,
                net_realized_pnl=float(g_net),
                avg_return_pct=_avg_decimal(g_returns),
                avg_r=_avg_decimal(g_rs),
            )
        )
    by_tag.sort(key=lambda x: (-x.net_realized_pnl, x.tag))

    return PortfolioStatsOut(
        total_trades=total_trades,
        open_trades=open_trades,
        closed_trades=closed_trades,
        winning_trades=winning,
        losing_trades=losing,
        breakeven_trades=breakeven,
        win_rate=win_rate,
        net_realized_pnl=float(net_realized_pnl),
        gross_realized_pnl=float(gross_realized_pnl),
        unrealized_pnl=float(unrealized_pnl),
        total_fees=float(total_fees),
        profit_factor=profit_factor,
        expectancy=expectancy,
        avg_win=avg_win,
        avg_loss=avg_loss,
        avg_r=_avg_decimal(closed_r_values),
        avg_return_pct=_avg_decimal(closed_return_pcts),
        equity_curve=equity_curve,
        by_ticker=by_ticker,
        by_tag=by_tag,
    )


@router.get("", response_model=AnalyticsResponse)
def get_analytics(db: Session = Depends(get_db)) -> AnalyticsResponse:
    trades = (
        db.query(Trade)
        .options(joinedload(Trade.executions), joinedload(Trade.attachments))
        .all()
    )
    quote_map = get_quote_map(db, {t.symbol for t in trades})

    trades_by_id: dict[int, Trade] = {t.id: t for t in trades}
    metrics_by_id: dict[int, TradeMetricsDecimal] = {
        t.id: calculate_trade_metrics(t, live_price=quote_map.get(t.symbol))
        for t in trades
    }

    real_pairs = [(t, metrics_by_id[t.id]) for t in trades if t.trade_kind == "REAL"]
    pseudo_pairs = [(t, metrics_by_id[t.id]) for t in trades if t.trade_kind == "PSEUDO"]

    real_stats = _compute_portfolio_stats(real_pairs)
    pseudo_stats = _compute_portfolio_stats(pseudo_pairs)

    # Deduplicated Pseudo <-> Real linked pairs
    seen_pairs: set[tuple[int, int]] = set()
    linked_pairs: list[LinkedPairOut] = []

    for t in trades:
        if t.linked_trade_id is None:
            continue
        other = trades_by_id.get(t.linked_trade_id)
        if other is None:
            continue
        if t.trade_kind == "PSEUDO" and other.trade_kind == "REAL":
            pseudo_t, real_t = t, other
        elif t.trade_kind == "REAL" and other.trade_kind == "PSEUDO":
            pseudo_t, real_t = other, t
        else:
            continue

        key = (pseudo_t.id, real_t.id)
        if key in seen_pairs:
            continue
        seen_pairs.add(key)

        pm = metrics_by_id[pseudo_t.id]
        rm = metrics_by_id[real_t.id]

        return_pct_diff: Optional[float] = None
        if rm.return_pct is not None and pm.return_pct is not None:
            return_pct_diff = float(rm.return_pct - pm.return_pct)

        p_r = pm.realized_r if pseudo_t.status == "CLOSED" else pm.total_r
        r_r = rm.realized_r if real_t.status == "CLOSED" else rm.total_r
        r_diff: Optional[float] = None
        if r_r is not None and p_r is not None:
            r_diff = float(r_r - p_r)

        linked_pairs.append(
            LinkedPairOut(
                pseudo_trade=serialize_trade(pseudo_t, live_price=quote_map.get(pseudo_t.symbol)),
                real_trade=serialize_trade(real_t, live_price=quote_map.get(real_t.symbol)),
                return_pct_diff=return_pct_diff,
                r_diff=r_diff,
            )
        )

    linked_pairs.sort(key=lambda pair: pair.real_trade.created_at, reverse=True)

    return AnalyticsResponse(
        real=real_stats,
        pseudo=pseudo_stats,
        linked_pairs=linked_pairs,
    )
