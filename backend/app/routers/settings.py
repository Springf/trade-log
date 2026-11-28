"""Settings router for persisted portfolio configuration (Real & Pseudo AUM)."""

from __future__ import annotations

from decimal import Decimal, InvalidOperation
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import AppSetting
from app.schemas import PortfolioSettingsOut, PortfolioSettingsUpdate

router = APIRouter(prefix="/settings", tags=["settings"])

KEY_REAL_AUM = "real_aum"
KEY_PSEUDO_AUM = "pseudo_aum"


def _read_decimal_setting(db: Session, key: str) -> Optional[float]:
    row = db.get(AppSetting, key)
    if row is None or not row.value.strip():
        return None
    try:
        val = Decimal(row.value)
        return float(val) if val > 0 else None
    except InvalidOperation:
        return None


def _write_decimal_setting(db: Session, key: str, value: Optional[Decimal]) -> None:
    existing = db.get(AppSetting, key)
    if value is None or value == 0:
        if existing is not None:
            db.delete(existing)
        return
    if value < 0:
        raise HTTPException(status_code=400, detail=f"{key} must be a non-negative number.")
    if existing is None:
        db.add(AppSetting(key=key, value=str(value)))
    else:
        existing.value = str(value)


@router.get("", response_model=PortfolioSettingsOut)
def get_settings(db: Session = Depends(get_db)) -> PortfolioSettingsOut:
    return PortfolioSettingsOut(
        real_aum=_read_decimal_setting(db, KEY_REAL_AUM),
        pseudo_aum=_read_decimal_setting(db, KEY_PSEUDO_AUM),
    )


@router.patch("", response_model=PortfolioSettingsOut)
def update_settings(
    payload: PortfolioSettingsUpdate,
    db: Session = Depends(get_db),
) -> PortfolioSettingsOut:
    if "real_aum" in payload.model_fields_set:
        _write_decimal_setting(db, KEY_REAL_AUM, payload.real_aum)
    if "pseudo_aum" in payload.model_fields_set:
        _write_decimal_setting(db, KEY_PSEUDO_AUM, payload.pseudo_aum)
    db.commit()
    return PortfolioSettingsOut(
        real_aum=_read_decimal_setting(db, KEY_REAL_AUM),
        pseudo_aum=_read_decimal_setting(db, KEY_PSEUDO_AUM),
    )
