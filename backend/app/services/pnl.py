"""Decimal-based PnL, scaling in/out, and R-multiple accounting engine.

Fee allocation convention:
- Each EXIT fill's fee is immediately allocated to realized PnL.
- Entry fees are allocated proportionally to the closed fraction of total entry
  quantity (`total_exit_qty / total_entry_qty`).
- Consequently, when a trade is fully closed (`open_qty == 0`), 100% of total
  fees are deducted: `realized_pnl_net = realized_pnl_gross - total_fees`.
- When partially closed (`open_qty > 0`), `realized_pnl_net` reflects realized
  gross PnL minus the exit fees and proportional entry fees, while
  `total_pnl_net = realized_pnl_gross + unrealized_pnl - total_fees` deducts all
  incurred fees across the full position.
"""

from __future__ import annotations

from dataclasses import dataclass
from decimal import Decimal
from typing import Iterable, Optional

from app.models import Execution, Trade
from app.schemas import TradeMetricsOut

ZERO = Decimal("0")
HUNDRED = Decimal("100")
QTY_TOLERANCE = Decimal("1e-9")


@dataclass
class TradeMetricsDecimal:
    is_sizeless: bool = False
    open_qty: Decimal = ZERO
    total_entry_qty: Decimal = ZERO
    total_exit_qty: Decimal = ZERO
    avg_entry_price: Optional[Decimal] = None
    avg_exit_price: Optional[Decimal] = None
    live_price: Optional[Decimal] = None
    realized_pnl_gross: Decimal = ZERO
    realized_pnl_net: Decimal = ZERO
    unrealized_pnl: Optional[Decimal] = None
    total_pnl_net: Optional[Decimal] = None
    total_fees: Decimal = ZERO
    return_pct: Optional[Decimal] = None
    realized_r: Optional[Decimal] = None
    total_r: Optional[Decimal] = None
    planned_rr: Optional[Decimal] = None
    cost_basis_open: Decimal = ZERO
    market_value_open: Optional[Decimal] = None

    def to_schema(self) -> TradeMetricsOut:
        return TradeMetricsOut(
            is_sizeless=self.is_sizeless,
            open_qty=_to_float(self.open_qty) or 0.0,
            total_entry_qty=_to_float(self.total_entry_qty) or 0.0,
            total_exit_qty=_to_float(self.total_exit_qty) or 0.0,
            avg_entry_price=_to_float(self.avg_entry_price),
            avg_exit_price=_to_float(self.avg_exit_price),
            live_price=_to_float(self.live_price),
            realized_pnl_gross=_to_float(self.realized_pnl_gross) or 0.0,
            realized_pnl_net=_to_float(self.realized_pnl_net) or 0.0,
            unrealized_pnl=_to_float(self.unrealized_pnl),
            total_pnl_net=_to_float(self.total_pnl_net),
            total_fees=_to_float(self.total_fees) or 0.0,
            return_pct=_to_float(self.return_pct),
            realized_r=_to_float(self.realized_r),
            total_r=_to_float(self.total_r),
            planned_rr=_to_float(self.planned_rr),
            cost_basis_open=_to_float(self.cost_basis_open) or 0.0,
            market_value_open=_to_float(self.market_value_open),
        )


def _to_float(val: Optional[Decimal]) -> Optional[float]:
    if val is None:
        return None
    return float(val)


def _sorted_executions(executions: Iterable[Execution]) -> list[Execution]:
    return sorted(executions, key=lambda e: (e.executed_at, e.id or 0))


def compute_planned_rr(
    side: str,
    entry: Optional[Decimal],
    stop_loss: Optional[Decimal],
    target_price: Optional[Decimal],
) -> Optional[Decimal]:
    if entry is None or stop_loss is None or target_price is None:
        return None
    risk = abs(entry - stop_loss)
    if risk <= ZERO:
        return None
    reward = (target_price - entry) if side == "LONG" else (entry - target_price)
    return reward / risk


def validate_execution_sequence(executions: Iterable[Execution]) -> tuple[bool, Optional[str]]:
    """Verify that chronological replay never drives open_qty below zero."""
    open_qty = ZERO
    for ex in _sorted_executions(executions):
        qty = Decimal(str(ex.quantity))
        if ex.action == "ENTRY":
            open_qty += qty
        elif ex.action == "EXIT":
            if qty > open_qty + QTY_TOLERANCE:
                return (
                    False,
                    f"Exit quantity ({qty}) exceeds open quantity ({open_qty})",
                )
            open_qty -= qty
            if abs(open_qty) <= QTY_TOLERANCE:
                open_qty = ZERO
    return True, None


def calculate_trade_metrics(
    trade: Trade,
    live_price: Optional[Decimal] = None,
) -> TradeMetricsDecimal:
    """Compute exact Decimal trade metrics for both sized and sizeless pseudo trades."""
    executions = _sorted_executions(trade.executions or [])
    side = trade.side
    live = Decimal(str(live_price)) if live_price is not None else None

    # Sizeless Pseudo Mode
    if trade.trade_kind == "PSEUDO" and len(executions) == 0 and trade.planned_entry is not None:
        entry = Decimal(str(trade.planned_entry))
        stop_loss = Decimal(str(trade.stop_loss)) if trade.stop_loss is not None else None
        target_price = Decimal(str(trade.target_price)) if trade.target_price is not None else None
        pseudo_exit = (
            Decimal(str(trade.pseudo_exit_price)) if trade.pseudo_exit_price is not None else None
        )

        ref_price: Optional[Decimal] = None
        avg_exit_price: Optional[Decimal] = None
        if trade.status == "CLOSED" and pseudo_exit is not None:
            ref_price = pseudo_exit
            avg_exit_price = pseudo_exit
        elif trade.status == "OPEN" and live is not None:
            ref_price = live

        return_pct: Optional[Decimal] = None
        total_r: Optional[Decimal] = None
        realized_r: Optional[Decimal] = None

        if ref_price is not None and entry > ZERO:
            price_diff = (ref_price - entry) if side == "LONG" else (entry - ref_price)
            return_pct = (price_diff / entry) * HUNDRED
            if stop_loss is not None:
                risk_per_unit = abs(entry - stop_loss)
                if risk_per_unit > ZERO:
                    total_r = price_diff / risk_per_unit
                    if trade.status == "CLOSED":
                        realized_r = total_r

        return TradeMetricsDecimal(
            is_sizeless=True,
            open_qty=ZERO,
            total_entry_qty=ZERO,
            total_exit_qty=ZERO,
            avg_entry_price=entry,
            avg_exit_price=avg_exit_price,
            live_price=live,
            realized_pnl_gross=ZERO,
            realized_pnl_net=ZERO,
            unrealized_pnl=None,
            total_pnl_net=None,
            total_fees=ZERO,
            return_pct=return_pct,
            realized_r=realized_r,
            total_r=total_r,
            planned_rr=compute_planned_rr(side, entry, stop_loss, target_price),
            cost_basis_open=ZERO,
            market_value_open=None,
        )

    # Sized Trade / Planned Trade Mode
    open_qty = ZERO
    active_avg_entry: Optional[Decimal] = None
    total_entry_qty = ZERO
    total_entry_cost = ZERO
    total_exit_qty = ZERO
    total_exit_proceeds = ZERO
    realized_pnl_gross = ZERO
    total_fees = ZERO
    entry_fees = ZERO
    exit_fees = ZERO

    for ex in executions:
        qty = Decimal(str(ex.quantity))
        price = Decimal(str(ex.price))
        fee = Decimal(str(ex.fee or ZERO))
        total_fees += fee

        if ex.action == "ENTRY":
            if open_qty <= ZERO or active_avg_entry is None:
                active_avg_entry = price
                open_qty = qty
            else:
                active_avg_entry = ((open_qty * active_avg_entry) + (qty * price)) / (open_qty + qty)
                open_qty += qty
            total_entry_qty += qty
            total_entry_cost += qty * price
            entry_fees += fee
        elif ex.action == "EXIT":
            entry_ref = active_avg_entry if active_avg_entry is not None else ZERO
            if side == "LONG":
                tranche_pnl = (price - entry_ref) * qty
            else:
                tranche_pnl = (entry_ref - price) * qty
            realized_pnl_gross += tranche_pnl
            open_qty -= qty
            if abs(open_qty) <= QTY_TOLERANCE:
                open_qty = ZERO
            total_exit_qty += qty
            total_exit_proceeds += qty * price
            exit_fees += fee

    # Overall weighted entry & exit prices
    overall_avg_entry: Optional[Decimal] = (
        (total_entry_cost / total_entry_qty) if total_entry_qty > ZERO else None
    )
    if open_qty > ZERO and active_avg_entry is not None:
        avg_entry_price: Optional[Decimal] = active_avg_entry
    elif overall_avg_entry is not None:
        avg_entry_price = overall_avg_entry
    else:
        avg_entry_price = (
            Decimal(str(trade.planned_entry)) if trade.planned_entry is not None else None
        )

    avg_exit_price = (total_exit_proceeds / total_exit_qty) if total_exit_qty > ZERO else None

    # Allocated fees for realized PnL
    if total_exit_qty > ZERO and total_entry_qty > ZERO:
        if open_qty == ZERO:
            allocated_fees = total_fees
        else:
            closed_fraction = total_exit_qty / total_entry_qty
            allocated_fees = exit_fees + (entry_fees * closed_fraction)
        realized_pnl_net = realized_pnl_gross - allocated_fees
    else:
        realized_pnl_net = ZERO

    # Unrealized PnL & open cost basis
    cost_basis_open = (open_qty * active_avg_entry) if (open_qty > ZERO and active_avg_entry is not None) else ZERO
    market_value_open: Optional[Decimal] = None
    unrealized_pnl: Optional[Decimal] = None

    if open_qty > ZERO:
        if live is not None and active_avg_entry is not None:
            if side == "LONG":
                unrealized_pnl = (live - active_avg_entry) * open_qty
            else:
                unrealized_pnl = (active_avg_entry - live) * open_qty
            market_value_open = open_qty * live
    else:
        unrealized_pnl = ZERO

    # Total Net PnL
    total_pnl_net: Optional[Decimal]
    if open_qty == ZERO:
        total_pnl_net = realized_pnl_net if total_entry_qty > ZERO else ZERO
    elif unrealized_pnl is not None:
        total_pnl_net = realized_pnl_gross + unrealized_pnl - total_fees
    else:
        total_pnl_net = None

    # Return %
    return_pct: Optional[Decimal] = None
    if total_entry_cost > ZERO and total_pnl_net is not None:
        return_pct = (total_pnl_net / total_entry_cost) * HUNDRED

    # R-Multiples
    realized_r: Optional[Decimal] = None
    total_r: Optional[Decimal] = None
    stop_loss = Decimal(str(trade.stop_loss)) if trade.stop_loss is not None else None
    target_price = Decimal(str(trade.target_price)) if trade.target_price is not None else None

    if stop_loss is not None and overall_avg_entry is not None and total_entry_qty > ZERO:
        risk_per_unit = abs(overall_avg_entry - stop_loss)
        if risk_per_unit > ZERO:
            total_risk = risk_per_unit * total_entry_qty
            if total_exit_qty > ZERO:
                realized_r = realized_pnl_net / total_risk
            if total_pnl_net is not None:
                total_r = total_pnl_net / total_risk

    return TradeMetricsDecimal(
        is_sizeless=False,
        open_qty=open_qty,
        total_entry_qty=total_entry_qty,
        total_exit_qty=total_exit_qty,
        avg_entry_price=avg_entry_price,
        avg_exit_price=avg_exit_price,
        live_price=live,
        realized_pnl_gross=realized_pnl_gross,
        realized_pnl_net=realized_pnl_net,
        unrealized_pnl=unrealized_pnl,
        total_pnl_net=total_pnl_net,
        total_fees=total_fees,
        return_pct=return_pct,
        realized_r=realized_r,
        total_r=total_r,
        planned_rr=compute_planned_rr(side, avg_entry_price, stop_loss, target_price),
        cost_basis_open=cost_basis_open,
        market_value_open=market_value_open,
    )
