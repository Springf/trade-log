"""JSON and CSV export router."""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from sqlalchemy.orm import Session

from app.database import get_db
from app.services.exporter import build_csv_export, build_json_export

router = APIRouter(prefix="/export", tags=["export"])


@router.get("/json")
def export_json(db: Session = Depends(get_db)) -> Response:
    payload = build_json_export(db)
    return Response(
        content=payload,
        media_type="application/json",
        headers={
            "Content-Disposition": 'attachment; filename="trade_log_export.json"'
        },
    )


@router.get("/csv")
def export_csv(
    entity: str = Query(..., description="Entity to export: trades | executions | messages"),
    db: Session = Depends(get_db),
) -> Response:
    if entity not in ("trades", "executions", "messages"):
        raise HTTPException(
            status_code=400,
            detail="Invalid entity. Must be one of: trades, executions, messages",
        )
    csv_text = build_csv_export(db, entity)
    return Response(
        content=csv_text,
        media_type="text/csv; charset=utf-8",
        headers={
            "Content-Disposition": f'attachment; filename="trade_log_{entity}.csv"'
        },
    )
